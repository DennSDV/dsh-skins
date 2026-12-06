
import { fork } from 'node:child_process'
import type { ChildProcess, ForkOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  SkinCssSafetyError,
  SkinCssTransformFailureError,
  SkinCssTransformTimeoutError,
  SkinCssOverloadedError,
  SkinCssWorkerDisposedError,
} from './errors.ts'
import type {
  SkinCssTransformOptions,
  SkinCssTransformResult,
  SkinCssWorkerMessage,
  SkinCssWorkerRequest,
  SkinCssWorkerResponse,
} from './types.ts'

export const SKIN_CSS_MAX_OUTSTANDING = 8

export const SKIN_CSS_REQUEST_TIMEOUT_MS = 10_000

export const SKIN_CSS_KILL_ESCALATION_MS = 500

export const SKIN_CSS_FORCE_SETTLE_MS = 1_500

const WORKER_FILE = 'css-safety-worker.js'

export type SkinCssFork = (modulePath: string, options: ForkOptions) => ChildProcess

interface QueuedRequest {
  css: string
  options: SkinCssTransformOptions
  resolve: (result: SkinCssTransformResult) => void
  reject: (error: unknown) => void
  timer: ReturnType<typeof setTimeout> | null
  settled: boolean
}

interface ActiveRun {
  child: ChildProcess
  request: QueuedRequest
  response: SkinCssWorkerResponse | null
  spawnError: Error | null
  timedOut: boolean
  disposed: boolean
  exited: boolean
  finished: boolean
  killTimer: ReturnType<typeof setTimeout> | null
  forceTimer: ReturnType<typeof setTimeout> | null
  exitWaiters: Array<() => void>
}

export interface SkinCssSchedulerOptions {
  workerPath?: string
  timeoutMs?: number
  maxOutstanding?: number
  forkImpl?: SkinCssFork
}

export interface SkinCssSchedulerStats {
  active: number
  pending: number
  held: number
  maxOutstanding: number
  rejected: number
  peakOutstanding: number
  lastWorkerPid: number | null
  lastWorkerExited: boolean
}

const liveSchedulers = new Set<SkinCssScheduler>()
let exitHookInstalled = false

function killLiveSchedulers(): void {
  for (const scheduler of liveSchedulers) scheduler.killActiveSync()
}

function registerScheduler(scheduler: SkinCssScheduler): void {
  liveSchedulers.add(scheduler)
  if (exitHookInstalled) return
  exitHookInstalled = true
  process.on('exit', killLiveSchedulers)
}

function unregisterScheduler(scheduler: SkinCssScheduler): void {
  liveSchedulers.delete(scheduler)
  if (liveSchedulers.size > 0 || !exitHookInstalled) return
  exitHookInstalled = false
  process.removeListener('exit', killLiveSchedulers)
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  const handle = timer as unknown as { unref?: () => void }
  handle.unref?.()
}

export function resolveSkinCssWorkerPath(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    join(here, WORKER_FILE),
    join(here, '..', '..', '..', 'lib', WORKER_FILE),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new SkinCssTransformFailureError(
    `skin CSS safety worker not found (${WORKER_FILE} beside the skin-center module)`,
  )
}

export class SkinCssScheduler {
  private readonly workerPath: string | null
  private readonly timeoutMs: number
  private readonly maxOutstanding: number
  private readonly forkImpl: SkinCssFork
  private readonly pending: QueuedRequest[] = []
  private active: ActiveRun | null = null
  private disposed = false
  private peakOutstanding = 0
  private rejected = 0
  private lastWorkerPid: number | null = null
  private lastWorkerExited = true

  constructor(options: SkinCssSchedulerOptions = {}) {
    this.workerPath = options.workerPath ?? null
    this.timeoutMs = options.timeoutMs ?? SKIN_CSS_REQUEST_TIMEOUT_MS
    this.maxOutstanding = options.maxOutstanding ?? SKIN_CSS_MAX_OUTSTANDING
    this.forkImpl = options.forkImpl ?? ((modulePath, forkOptions) => fork(modulePath, forkOptions))
  }

  transform(css: string, options: SkinCssTransformOptions): Promise<SkinCssTransformResult> {
    if (this.disposed) {
      return Promise.reject(new SkinCssWorkerDisposedError('skin CSS safety worker was disposed'))
    }
    if (this.heldCount() >= this.maxOutstanding) {
      this.rejected += 1
      return Promise.reject(new SkinCssOverloadedError(
        `skin CSS safety pipeline is full (${this.maxOutstanding} requests held)`,
      ))
    }
    return new Promise<SkinCssTransformResult>((resolve, reject) => {
      const request: QueuedRequest = { css, options, resolve, reject, timer: null, settled: false }
      request.timer = setTimeout(() => { this.onTimeout(request) }, this.timeoutMs)
      unrefTimer(request.timer)
      this.pending.push(request)
      this.peakOutstanding = Math.max(this.peakOutstanding, this.heldCount())
      this.pump()
    })
  }

  stats(): SkinCssSchedulerStats {
    return {
      active: this.active ? 1 : 0,
      pending: this.pending.length,
      held: this.heldCount(),
      maxOutstanding: this.maxOutstanding,
      rejected: this.rejected,
      peakOutstanding: this.peakOutstanding,
      lastWorkerPid: this.lastWorkerPid,
      lastWorkerExited: this.lastWorkerExited,
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    const error = new SkinCssWorkerDisposedError('skin CSS safety worker was disposed')
    for (const request of this.pending.splice(0)) this.settle(request, error)
    const run = this.active
    if (run) {
      run.disposed = true
      this.terminate(run)
      await this.waitForExit(run)
      this.finish(run, error)
    }
    unregisterScheduler(this)
  }

  killActiveSync(): void {
    if (this.active) this.terminate(this.active)
  }

  private heldCount(): number {
    return this.pending.length + (this.active ? 1 : 0)
  }

  private pump(): void {
    if (this.disposed) return
    while (this.active === null && this.pending.length > 0) {
      const request = this.pending.shift() as QueuedRequest
      this.start(request)
    }
  }

  private start(request: QueuedRequest): void {
    let workerPath: string
    try {
      workerPath = this.workerPath ?? resolveSkinCssWorkerPath()
    } catch (error) {
      this.settle(request, error)
      return
    }
    let child: ChildProcess
    try {
      child = this.forkImpl(workerPath, {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        execArgv: [],
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      this.settle(request, new SkinCssTransformFailureError(
        `skin CSS safety worker could not start: ${detail}`,
      ))
      return
    }
    const run: ActiveRun = {
      child,
      request,
      response: null,
      spawnError: null,
      timedOut: false,
      disposed: false,
      exited: false,
      finished: false,
      killTimer: null,
      forceTimer: null,
      exitWaiters: [],
    }
    this.active = run
    this.lastWorkerPid = child.pid ?? null
    this.lastWorkerExited = false
    registerScheduler(this)
    child.on('message', (message: SkinCssWorkerMessage) => { this.onMessage(run, message) })
    child.on('error', (error: Error) => { this.onError(run, error) })
    child.on('disconnect', () => { this.onDisconnect(run) })
    child.on('exit', () => { this.onExit(run) })
  }

  private onMessage(run: ActiveRun, message: SkinCssWorkerMessage): void {
    if (message && message.type === 'ready') {
      try {
        run.child.send({ type: 'transform', css: run.request.css, options: run.request.options } satisfies SkinCssWorkerRequest)
      } catch (error) {
        run.spawnError = error instanceof Error ? error : new Error(String(error))
        this.terminate(run)
      }
      return
    }
    run.response = message as SkinCssWorkerResponse
    this.terminate(run)
  }

  private onError(run: ActiveRun, error: Error): void {
    run.spawnError = error
    if (run.child.pid === undefined) {
      this.finish(run, new SkinCssTransformFailureError(
        `skin CSS safety worker could not start: ${error.message}`,
      ))
      return
    }
    this.terminate(run)
  }

  private onDisconnect(run: ActiveRun): void {
    if (run.exited) return
    this.terminate(run)
  }

  private terminate(run: ActiveRun): void {
    if (run.exited) return
    if (run.child.exitCode !== null || run.child.signalCode !== null) return
    try {
      run.child.kill()
    } catch {
    }
    if (run.killTimer !== null) return
    run.killTimer = setTimeout(() => {
      run.killTimer = null
      if (run.exited) return
      try {
        run.child.kill('SIGKILL')
      } catch {
      }
    }, SKIN_CSS_KILL_ESCALATION_MS)
    unrefTimer(run.killTimer)
  }

  private onExit(run: ActiveRun): void {
    run.exited = true
    this.lastWorkerExited = true
    for (const waiter of run.exitWaiters.splice(0)) waiter()
    if (run.disposed) {
      this.finish(run, new SkinCssWorkerDisposedError('skin CSS safety worker was disposed'))
      return
    }
    if (run.timedOut) {
      this.finish(run, new SkinCssTransformTimeoutError(
        `skin CSS safety transform timed out after ${this.timeoutMs}ms`,
      ))
      return
    }
    if (run.response === null) {
      const detail = run.spawnError?.message ?? 'worker exited without a result'
      this.finish(run, new SkinCssTransformFailureError(`skin CSS safety worker failed: ${detail}`))
      return
    }
    try {
      this.finish(run, undefined, this.toResult(run.response))
    } catch (error) {
      this.finish(run, error)
    }
  }

  private finish(run: ActiveRun, error?: unknown, result?: SkinCssTransformResult): void {
    if (run.finished) return
    run.finished = true
    if (run.killTimer !== null) {
      clearTimeout(run.killTimer)
      run.killTimer = null
    }
    if (run.forceTimer !== null) {
      clearTimeout(run.forceTimer)
      run.forceTimer = null
    }
    if (this.active === run) this.active = null
    if (!run.request.settled) {
      if (error !== undefined) this.settle(run.request, error)
      else this.settle(run.request, undefined, result)
    }
    this.pump()
  }

  private toResult(response: SkinCssWorkerResponse | null | undefined): SkinCssTransformResult {
    if (!response || typeof response !== 'object') {
      throw new SkinCssTransformFailureError('skin CSS safety worker sent a malformed answer')
    }
    if (response.type === 'result') {
      return { code: response.code, warnings: response.warnings ?? [] }
    }
    if (response.type === 'violation') {
      throw new SkinCssSafetyError(response.message, response.violations ?? [])
    }
    throw new SkinCssTransformFailureError(response.message)
  }

  private onTimeout(request: QueuedRequest): void {
    if (request.settled) return
    const run = this.active
    if (run && run.request === request) {
      if (run.timedOut) return
      run.timedOut = true
      this.terminate(run)
      run.forceTimer = setTimeout(() => {
        run.forceTimer = null
        if (request.settled) return
        this.settle(request, new SkinCssTransformTimeoutError(
          `skin CSS safety transform timed out after ${this.timeoutMs}ms`,
        ))
      }, SKIN_CSS_FORCE_SETTLE_MS)
      unrefTimer(run.forceTimer)
      return
    }
    this.removeQueued(request)
    this.settle(request, new SkinCssTransformTimeoutError(
      `skin CSS safety transform timed out after ${this.timeoutMs}ms`,
    ))
    this.pump()
  }

  private removeQueued(request: QueuedRequest): void {
    const index = this.pending.indexOf(request)
    if (index !== -1) this.pending.splice(index, 1)
  }

  private settle(request: QueuedRequest, error?: unknown, result?: SkinCssTransformResult): void {
    if (request.settled) return
    request.settled = true
    if (request.timer) {
      clearTimeout(request.timer)
      request.timer = null
    }
    if (error !== undefined) request.reject(error)
    else request.resolve(result as SkinCssTransformResult)
  }

  private waitForExit(run: ActiveRun): Promise<void> {
    if (run.exited) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let done = false
      const settle = (): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(settle, SKIN_CSS_FORCE_SETTLE_MS)
      unrefTimer(timer)
      run.exitWaiters.push(settle)
    })
  }
}

let defaultScheduler: SkinCssScheduler | null = null

export function defaultSkinCssTransform(
  css: string,
  options: SkinCssTransformOptions,
): Promise<SkinCssTransformResult> {
  defaultScheduler ??= new SkinCssScheduler()
  return defaultScheduler.transform(css, options)
}

export async function disposeDefaultSkinCssWorkers(): Promise<void> {
  const scheduler = defaultScheduler
  defaultScheduler = null
  if (scheduler) await scheduler.dispose()
}
