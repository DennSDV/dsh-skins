
import { createEffectLedger } from './effect-ledger.ts'
import { CLIENT_API_BASE } from '../../core/api-prefix.ts'
import { createSemanticAdapter } from './semantic-adapter.ts'
import type { SemanticAdapter } from './semantic-adapter.ts'
import { installShellRenderingAdapter } from './shell-rendering.ts'
import { setComposerFrostSuppressed } from './backdrop-scene.ts'
import { createSkinController } from './skin-controller.ts'
import type { ControllerSkinEntry, SkinController } from './skin-controller.ts'

export interface CatalogSkin {
  origin: 'builtin' | 'user' | 'delegated'
  warnings: string[]
  manifest: ControllerSkinEntry['manifest'] & {
    name: string
    nameEn: string
    tagline?: string
    description?: string
    descriptionKey?: string
    accent?: string
    order?: number
    author?: string
    license?: string
    attribution?: string
    preview?: { light: string; dark: string }
    tags?: string[]
  }
}

export function isDelegatedCatalogSkin(skin: CatalogSkin): boolean {
  return skin.manifest.delegated !== undefined
}

export interface CatalogDiagnostic {
  subject: string
  origin: string
  errors: string[]
}

export interface SkinRuntimeStore {
  readonly controller: SkinController
  readonly adapter: SemanticAdapter
  readonly doc: Document
  readonly window: Window
  readonly apiBase: string
  readonly fetchImpl: typeof fetch
  catalog(): CatalogSkin[] | null
  diagnostics(): CatalogDiagnostic[]
  refreshCatalog(): Promise<void>
  find(id: string): CatalogSkin | null
  subscribe(listener: () => void): () => void
  shutdown(): void
}

export const DEFAULT_ADOPT_RETRY_DELAYS_MS: readonly number[] = [1000, 3000, 6000]
export const DEFAULT_BOOT_RETRY_DELAYS_MS: readonly number[] = [250, 500, 1000, 2000, 4000, 6000, 8000, 8000]

export interface BootOptions {
  doc?: Document
  apiBase?: string
  fetchImpl?: typeof fetch
  adoptRetryDelaysMs?: readonly number[]
  bootRetryDelaysMs?: readonly number[]
  loadStylesheet?: (href: string) => Promise<void>
  suppressSkin?: () => boolean
  suppressComposerFrost?: () => boolean
}

export function bootSkinRuntime(options: BootOptions = {}): SkinRuntimeStore {
  const doc = options.doc ?? document
  const apiBase = options.apiBase ?? CLIENT_API_BASE
  const fetchImpl = options.fetchImpl ?? fetch.bind(doc.defaultView)

  const ledger = createEffectLedger()
  const controller = createSkinController({
    doc,
    ledger,
    apiBase,
    fetchImpl,
    loadStylesheet: options.loadStylesheet,
    suppressSkin: options.suppressSkin,
    onError: (message, error) => {
      console.error(`[skin-center] ${message}`, error)
    },
  })
  const adapter = createSemanticAdapter(doc)
  adapter.start()
  const disposeShellRendering = installShellRenderingAdapter(doc)
  setComposerFrostSuppressed(doc, options.suppressComposerFrost?.() === true)

  let catalog: CatalogSkin[] | null = null
  let diagnostics: CatalogDiagnostic[] = []
  const listeners = new Set<() => void>()
  const teardowns = new Set<() => void>()
  const emit = (): void => {
    for (const listener of listeners) listener()
  }

  async function refreshCatalog(): Promise<void> {
    const res = await fetchImpl(`${apiBase}/catalog`)
    if (!res.ok) throw new Error(`catalog fetch -> ${res.status}`)
    const payload = (await res.json()) as {
      ok: boolean
      skins?: CatalogSkin[]
      diagnostics?: CatalogDiagnostic[]
    }
    catalog = payload.skins ?? []
    diagnostics = payload.diagnostics ?? []
    emit()
  }

  const store: SkinRuntimeStore = {
    controller,
    adapter,
    doc,
    window: doc.defaultView ?? window,
    apiBase,
    fetchImpl,
    catalog: () => catalog,
    diagnostics: () => diagnostics,
    refreshCatalog,
    find(id) {
      return catalog?.find((s) => s.manifest.id === id) ?? null
    },
    subscribe(listener) {
      const off = controller.subscribe(listener)
      listeners.add(listener)
      return () => {
        off()
        listeners.delete(listener)
      }
    },
    shutdown() {
      disposed = true
      for (const timer of [...retryTimers]) store.window.clearTimeout(timer)
      retryTimers.clear()
      adapter.stop()
      disposeShellRendering()
      controller.shutdown()
      for (const teardown of [...teardowns]) teardown()
      teardowns.clear()
      listeners.clear()
    },
  }

  {
    const root = doc.defaultView as { __skinRuntime?: SkinRuntimeStore } & Window
    root.__skinRuntime = store
  }

  const DEFAULT_SKIN_ID = 'blue-fantasy'

  const retryDelays = options.adoptRetryDelaysMs ?? DEFAULT_ADOPT_RETRY_DELAYS_MS
  const bootRetryDelays = options.bootRetryDelaysMs ?? DEFAULT_BOOT_RETRY_DELAYS_MS
  let disposed = false
  const retryTimers = new Set<number>()

  const waitForRetry = (ms: number): Promise<void> => new Promise((resolve) => {
    const timer = store.window.setTimeout(() => {
      retryTimers.delete(timer)
      resolve()
    }, ms)
    retryTimers.add(timer)
  })

  const pageMovedOn = (baseline: number): boolean =>
    disposed || controller.activationCount !== baseline

  async function adoptPersistedWithRetry(id: string, entry: ControllerSkinEntry): Promise<void> {
    const baseline = controller.activationCount
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      if (pageMovedOn(baseline)) return
      if ((await controller.adopt(id, entry)) === id) return
      if (pageMovedOn(baseline)) return
      if (attempt === retryDelays.length) break
      await waitForRetry(retryDelays[attempt]!)
    }
    if (pageMovedOn(baseline)) return
    await controller.adopt(null, null)
  }

  async function readBootState(): Promise<{ active: string | null }> {
    await refreshCatalog()
    let active = doc.documentElement?.getAttribute('data-dsh-skin') || null
    if (!active) {
      const res = await fetchImpl(`${apiBase}/active`)
      if (!res.ok) throw new Error(`active fetch -> ${res.status}`)
      const payload = (await res.json()) as { ok: boolean; active?: string | null }
      active = payload.ok && typeof payload.active === 'string' ? payload.active : null
    }
    return { active }
  }

  async function readBootStateWithRetry(): Promise<{ active: string | null } | undefined> {
    let lastError: unknown
    for (let attempt = 0; attempt <= bootRetryDelays.length; attempt += 1) {
      if (disposed) return undefined
      try {
        return await readBootState()
      } catch (error) {
        lastError = error
        if (attempt === bootRetryDelays.length || disposed) break
        await waitForRetry(bootRetryDelays[attempt]!)
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError))
  }

  void (async () => {
    try {
      const state = await readBootStateWithRetry()
      if (state === undefined) return
      const active = state.active
      if (active === null) return
      const entry = store.find(active)
      if (entry === null) {
        const defaultEntry = store.find(DEFAULT_SKIN_ID)
        if (defaultEntry !== null) {
          await controller.adopt(DEFAULT_SKIN_ID, defaultEntry as ControllerSkinEntry)
        } else {
          await controller.adopt(null, null)
        }
        return
      }
      await adoptPersistedWithRetry(active, entry as ControllerSkinEntry)
    } catch (error) {
      if (disposed) return
      console.error('[skin-center] boot state stays unavailable after bounded retries; keeping the official default', error)
      await controller.adopt(null, null).catch(() => {})
    }
  })()

  teardowns.add(trackSkinAppliedEvents(store))

  return store
}

export function trackSkinAppliedEvents(store: SkinRuntimeStore): () => void {
  const win = store.window
  const onApplied = (event: Event): void => {
    const detail = (event as CustomEvent<{ id?: unknown }>).detail
    if (detail === null || typeof detail !== 'object') return
    const id = (detail as { id?: unknown }).id
    if (typeof id !== 'string' || id === '') return
    void convergeOnSkin(store, id)
  }
  win.addEventListener('dsh-skin-applied', onApplied)
  return () => { win.removeEventListener('dsh-skin-applied', onApplied) }
}

const SELECTION_POLL_MS = 2000

async function fetchPersistedSelection(store: SkinRuntimeStore): Promise<string | null | undefined> {
  let res: Response
  try {
    res = await store.fetchImpl(`${store.apiBase}/active`)
  } catch {
    return undefined
  }
  if (!res.ok) return undefined
  let payload: { ok?: boolean; active?: unknown }
  try {
    payload = (await res.json()) as { ok?: boolean; active?: unknown }
  } catch {
    return undefined
  }
  if (payload.ok !== true) return undefined
  return typeof payload.active === 'string' && payload.active !== '' ? payload.active : null
}

async function readPersistedSelection(store: SkinRuntimeStore): Promise<string | null | undefined> {
  if (store.controller.isSwitching()) return undefined
  const selection = await fetchPersistedSelection(store)
  if (store.controller.isSwitching()) return undefined
  return selection
}

async function convergeOnSelection(store: SkinRuntimeStore, id: string | null): Promise<void> {
  if (id !== null && store.find(id) === null) {
    try {
      await store.refreshCatalog()
    } catch {
    }
  }
  if (id === null) {
    await store.controller.adopt(null, null)
    return
  }
  const entry = store.find(id)
  if (entry === null) return
  await store.controller.adopt(id, entry as ControllerSkinEntry)
}

async function convergeOnSkin(store: SkinRuntimeStore, id: string): Promise<void> {
  await convergeOnSelection(store, id)
}

export function watchSkinAppliedEvents(store: SkinRuntimeStore): () => void {
  return trackSkinAppliedEvents(store)
}

export function watchPersistedSelection(
  store: SkinRuntimeStore,
  intervalMs: number = SELECTION_POLL_MS,
): () => void {
  let applied: string | null | undefined
  let timer: number | null = null
  let stopped = false

  const tick = async (): Promise<void> => {
    if (stopped) return
    const next = await readPersistedSelection(store)
    if (stopped || next === undefined || next === applied) return
    applied = next
    await convergeOnSelection(store, next)
  }

  const stopTimer = (): void => {
    if (timer !== null) store.window.clearInterval(timer)
    timer = null
  }
  const startTimer = (): void => {
    if (stopped || timer !== null) return
    timer = store.window.setInterval(() => { void tick() }, intervalMs)
  }

  void (async () => {
    const stamp = store.doc.documentElement?.getAttribute('data-dsh-skin') || null
    const persisted = await fetchPersistedSelection(store)
    applied = persisted === undefined
      ? undefined
      : (stamp === null || stamp === persisted ? persisted : undefined)
    if (!stopped) startTimer()
  })()

  const onVisibility = (): void => {
    if (store.doc.visibilityState === 'visible') {
      startTimer()
      void tick()
    } else {
      stopTimer()
    }
  }
  store.doc.addEventListener('visibilitychange', onVisibility)

  return () => {
    stopped = true
    stopTimer()
    store.doc.removeEventListener('visibilitychange', onVisibility)
  }
}
