// @vitest-environment jsdom


import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bootSkinRuntime,
  DEFAULT_ADOPT_RETRY_DELAYS_MS,
  type CatalogSkin,
  type SkinRuntimeStore,
} from '../src/client/runtime/boot.ts'

const API = '/api/skin-center/v2'
const PERSISTED = 'mint'
const DEFAULT_SKIN = 'blue-fantasy'

function catalogSkin(id: string): CatalogSkin {
  return {
    origin: 'builtin',
    warnings: [],
    manifest: { id, name: id, nameEn: id, contributes: { stylesheet: 'skin.css' } },
  } as CatalogSkin
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 100; i += 1) await Promise.resolve()
}

interface Harness {
  store: SkinRuntimeStore
  loadCalls: string[]
  errorMessages(): string[]
}

function harness(options: {
  failTimes: number
  retryDelaysMs?: readonly number[]
  catalogFailures?: number
  activeFailures?: number
  bootRetryDelaysMs?: readonly number[]
}): Harness {
  const loadCalls: string[] = []
  let remainingFailures = options.failTimes
  let remainingCatalogFailures = options.catalogFailures ?? 0
  let remainingActiveFailures = options.activeFailures ?? 0
  const loadStylesheet = async (href: string): Promise<void> => {
    loadCalls.push(href)
    if (href.endsWith(`/skins/${PERSISTED}/stylesheet`) && remainingFailures > 0) {
      remainingFailures -= 1
      throw new Error(`stylesheet load failed: ${href}`)
    }
  }
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST') return jsonResponse({ ok: true })
    if (url.endsWith('/catalog')) {
      if (remainingCatalogFailures > 0) {
        remainingCatalogFailures -= 1
        return new Response('', { status: 401 })
      }
      return jsonResponse({ ok: true, skins: [catalogSkin(PERSISTED), catalogSkin(DEFAULT_SKIN)], diagnostics: [] })
    }
    if (url.endsWith('/active')) {
      if (remainingActiveFailures > 0) {
        remainingActiveFailures -= 1
        return new Response('', { status: 401 })
      }
      return jsonResponse({ ok: true, active: PERSISTED })
    }
    return new Response('{}', { status: 404 })
  }) as unknown as typeof fetch
  const store = bootSkinRuntime({
    apiBase: API,
    fetchImpl,
    loadStylesheet,
    adoptRetryDelaysMs: options.retryDelaysMs ?? DEFAULT_ADOPT_RETRY_DELAYS_MS,
    bootRetryDelaysMs: options.bootRetryDelaysMs ?? [250, 500],
  })
  const errorMessages = (): string[] => errorSpy.mock.calls.map((call) => String(call[0]))
  return { store, loadCalls, errorMessages }
}

let errorSpy: ReturnType<typeof vi.spyOn>

const persistedLoads = (h: Harness): string[] =>
  h.loadCalls.filter((href) => href.endsWith(`/skins/${PERSISTED}/stylesheet`))

beforeEach(() => {
  vi.useFakeTimers()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-dsh-skin')
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('cold-start boot adopt retries (issue #2085)', () => {
  it('applies the persisted skin on a retry after the first cold-start miss', async () => {
    // Given a cold start whose first stylesheet request fails once
    const h = harness({ failTimes: 1, retryDelaysMs: [1000, 3000, 6000] })
    await flushMicrotasks()

    expect(persistedLoads(h)).toHaveLength(1)
    expect(h.store.controller.active).toBeNull()
    expect(h.errorMessages().some((m) => m.includes('official default'))).toBe(true)

    // When the backoff elapses the retry re-adopts the persisted skin
    await vi.advanceTimersByTimeAsync(1000)
    await flushMicrotasks()

    // Then the persisted skin is active and stamped, without the fallback
    expect(persistedLoads(h)).toHaveLength(2)
    expect(h.store.controller.active).toBe(PERSISTED)
    expect(document.documentElement.getAttribute('data-dsh-skin')).toBe(PERSISTED)
    h.store.shutdown()
  })

  it('falls back to the official default only after every retry fails, and logs the truth', async () => {
    // Given a cold start whose stylesheet request keeps failing
    const h = harness({ failTimes: 10, retryDelaysMs: [1000, 3000, 6000] })
    await flushMicrotasks()

    // When every backoff elapses (1s + 3s + 6s) and every retry has failed
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(3000)
    await vi.advanceTimersByTimeAsync(6000)
    await flushMicrotasks()

    // Then the persisted skin was tried four times (the initial attempt plus
    expect(persistedLoads(h)).toHaveLength(4)
    expect(h.store.controller.active).toBeNull()
    expect(document.documentElement.hasAttribute('data-dsh-skin')).toBe(false)
    const messages = h.errorMessages()
    expect(messages.some((m) => m.includes('stays on the official default'))).toBe(true)
    expect(messages.some((m) => m.includes('previous skin intact'))).toBe(false)
    h.store.shutdown()
  })

  it('cancels the retries when the user selects a skin during the retry window', async () => {
    // Given a cold start whose persisted skin keeps failing (waiting on a retry)
    const h = harness({ failTimes: 10, retryDelaysMs: [1000, 3000, 6000] })
    await flushMicrotasks()
    expect(persistedLoads(h)).toHaveLength(1)
    const before = persistedLoads(h).length

    // When the user picks a different skin while the retry backoff is pending
    await h.store.controller.switchTo('harbor', catalogSkin('harbor'))
    await flushMicrotasks()
    expect(h.store.controller.active).toBe('harbor')

    // Then the pending and later retries stand down: the persisted skin is
    await vi.advanceTimersByTimeAsync(10_000)
    await flushMicrotasks()
    expect(persistedLoads(h)).toHaveLength(before)
    expect(h.store.controller.active).toBe('harbor')
    expect(document.documentElement.getAttribute('data-dsh-skin')).toBe('harbor')
    h.store.shutdown()
  })

  it('cancels the retries when the runtime is disposed during the retry window', async () => {
    // Given a cold start waiting on a retry
    const h = harness({ failTimes: 10, retryDelaysMs: [1000, 3000, 6000] })
    await flushMicrotasks()
    const before = persistedLoads(h).length
    expect(before).toBe(1)

    // When the runtime is disposed and time passes
    h.store.shutdown()
    await vi.advanceTimersByTimeAsync(20_000)
    await flushMicrotasks()

    // Then no further attempt is made for the persisted skin.
    expect(persistedLoads(h)).toHaveLength(before)
  })
})

describe('cold-start route readiness (issue #115)', () => {
  it('waits for the catalog route instead of falling back on the first 401', async () => {
    // Given a cold start whose catalog route is not mounted for two attempts
    const h = harness({ failTimes: 0, catalogFailures: 2, bootRetryDelaysMs: [250, 500] })
    await flushMicrotasks()

    expect(h.store.catalog()).toBeNull()
    expect(h.store.controller.active).toBeNull()
    expect(h.errorMessages().some((m) => m.includes('boot state stays unavailable'))).toBe(false)

    // When the route mounts and the backoffs elapse
    await vi.advanceTimersByTimeAsync(250)
    await vi.advanceTimersByTimeAsync(500)
    await flushMicrotasks()

    // Then the persisted skin is adopted without a reload
    expect(h.store.catalog()?.map((skin) => skin.manifest.id)).toContain(PERSISTED)
    expect(h.store.controller.active).toBe(PERSISTED)
    expect(document.documentElement.getAttribute('data-dsh-skin')).toBe(PERSISTED)
    h.store.shutdown()
  })

  it('retries a 401 from the active route after the catalog is already available', async () => {
    // Given a catalog route that is ready while the active route is still behind the auth gate
    const h = harness({ failTimes: 0, activeFailures: 1, bootRetryDelaysMs: [250] })
    await flushMicrotasks()
    expect(h.store.controller.active).toBeNull()

    // When the active route mounts
    await vi.advanceTimersByTimeAsync(250)
    await flushMicrotasks()

    // Then the persisted selection is applied
    expect(h.store.controller.active).toBe(PERSISTED)
    h.store.shutdown()
  })

  it('stops after the bounded boot window and reports the failure', async () => {
    // Given a route that never becomes available
    const h = harness({ failTimes: 0, catalogFailures: 99, bootRetryDelaysMs: [250, 500] })
    await flushMicrotasks()

    // When the bounded boot window elapses
    await vi.advanceTimersByTimeAsync(250)
    await vi.advanceTimersByTimeAsync(500)
    await flushMicrotasks()

    // Then the page stays stock and the failure is visible instead of silent
    expect(h.store.controller.active).toBeNull()
    expect(document.documentElement.hasAttribute('data-dsh-skin')).toBe(false)
    expect(h.errorMessages().some((m) => m.includes('boot state stays unavailable'))).toBe(true)
    h.store.shutdown()
  })
})
