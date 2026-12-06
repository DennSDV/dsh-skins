
import type { EffectLedger } from './effect-ledger.ts'
import { CLIENT_API_BASE } from '../../core/api-prefix.ts'
import { buildBackgroundMedia, clearLayer, ensureDecorationLayers } from './decoration-layers.ts'
import type { DecorationLayers } from './decoration-layers.ts'
import { setSceneBackdropActive } from './backdrop-scene.ts'

export interface DelegatedSkinPayload {
  package: string
  repository: string
  bodyAttr: string
  handoffAttr: string
  installed: boolean
}

export interface ControllerSkinEntry {
  manifest: {
    id: string
    contributes?: {
      stylesheet: string
      patches?: string
      backgroundMedia?: {
        light?: { type: 'image' | 'video'; src: string; scrim?: string }
        dark?: { type: 'image' | 'video'; src: string; scrim?: string }
      }
    }
    delegated?: DelegatedSkinPayload
    facets?: { client?: { entry: string; apiVersion: string } }
  }
}

export function isDelegatedEntry(entry: ControllerSkinEntry | null): boolean {
  return entry?.manifest.delegated !== undefined
}

export interface SkinControllerDeps {
  doc: Document
  ledger: EffectLedger
  apiBase?: string
  fetchImpl?: typeof fetch
  persist?: (id: string | null) => Promise<void>
  themeGet?: () => 'light' | 'dark'
  themeSubscribe?: (listener: (theme: 'light' | 'dark') => void) => () => void
  loadStylesheet?: (href: string) => Promise<void>
  importHooks?: (url: string) => Promise<unknown>
  suppressSkin?: () => boolean
  onError?: (message: string, error: unknown) => void
}

export const USER_INITIATED_YIELD_GRACE_MS = 1500

export interface SkinActivationOptions {
  userInitiated?: boolean
}

export type SkinActivationMode = 'commit' | 'preview' | 'adopt'

export interface SkinControllerState {
  active: string | null
  stoodDown: boolean
  trying: string | null
  previewing: boolean
}

export interface SkinController {
  readonly active: string | null
  readonly activationCount: number
  readonly layers: DecorationLayers
  switchTo(id: string | null, entry: ControllerSkinEntry | null, options?: SkinActivationOptions): Promise<string | null>
  tryOn(id: string | null, entry: ControllerSkinEntry | null, options?: SkinActivationOptions): Promise<string | null>
  adopt(id: string | null, entry: ControllerSkinEntry | null, options?: SkinActivationOptions): Promise<string | null>
  exitTryOn(): Promise<string | null>
  subscribe(listener: () => void): () => void
  getState(): SkinControllerState
  refresh(): Promise<string | null>
  isSwitching(): boolean
  shutdown(): void
}

interface HooksModule {
  default?: () => { apply(ctx: unknown): void; dispose?: () => void }
}

export function createSkinController(deps: SkinControllerDeps): SkinController {
  const doc = deps.doc
  const ledger = deps.ledger
  const apiBase = deps.apiBase ?? CLIENT_API_BASE
  const fetchImpl = deps.fetchImpl ?? fetch.bind(doc.defaultView)
  const layers = ensureDecorationLayers(doc)
  const onError = deps.onError ?? (() => {})

  const themeGet = deps.themeGet ?? (() =>
    (doc.body?.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'))
  const themeSubscribe = deps.themeSubscribe ?? ((listener) => {
    let last = themeGet()
    const observer = new doc.defaultView!.MutationObserver(() => {
      const next = themeGet()
      if (next !== last) {
        last = next
        listener(next)
      }
    })
    if (doc.body) observer.observe(doc.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
    return () => observer.disconnect()
  })
  function repaintBackgroundForTheme(): void {
    if (active === null || currentActivation === null || lastEntry === null) return
    if (stoodDown) return
    const media = lastEntry.manifest.contributes?.backgroundMedia
    if (!media) return
    const variant = themeGet() === 'dark' ? (media.dark ?? media.light) : (media.light ?? media.dark)
    if (!variant) return
    const assetBase = `${apiBase}/skins/${lastEntry.manifest.id}`
    setBackgroundLayer(currentActivation, buildBackgroundMedia(doc, variant, assetBase))
  }
  const unsubscribeTheme = themeSubscribe(() => repaintBackgroundForTheme())
  const loadStylesheet = deps.loadStylesheet ?? ((href: string) => new Promise<void>((resolveLink, rejectLink) => {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    const timer = setTimeout(() => rejectLink(new Error(`stylesheet load timeout: ${href}`)), 15000)
    link.onload = () => { clearTimeout(timer); resolveLink() }
    link.onerror = () => { clearTimeout(timer); rejectLink(new Error(`stylesheet load failed: ${href}`)) }
    doc.head.appendChild(link)
  }))

  let latestRequest = 0
  let activationCount = 0
  let switching = false
  let refreshQueued = false
  let currentActivation: number | null = null
  const initialSkinId = doc.documentElement?.getAttribute('data-dsh-skin') || null
  let active: string | null = initialSkinId
  let committed: { id: string | null; entry: ControllerSkinEntry | null } = { id: initialSkinId, entry: null }
  let lastEntry: ControllerSkinEntry | null = null
  let lastSuppressed: boolean | null = deps.suppressSkin?.() === true
  let trying: string | null = null
  let previewing = false
  const listeners = new Set<() => void>()
  let stoodDown = lastSuppressed === true
  let stateSnapshot: SkinControllerState = { active: initialSkinId, stoodDown, trying: null, previewing: false }
  const emit = (): void => {
    stateSnapshot = { active, stoodDown, trying, previewing }
    for (const listener of listeners) listener()
  }

  function trackStylesheet(activation: number, label: string, href: string): void {
    const link = doc.head.querySelector<HTMLLinkElement>(`link[href="${href}"]`)
    ledger.record(activation, `style:${label}`, () => link?.remove())
  }

  function setBackgroundLayer(activation: number, nodes: HTMLElement[]): void {
    const style = doc.body.style
    const previousBackgroundColor = style.getPropertyValue('background-color')
    const previousBackgroundImage = style.getPropertyValue('background-image')
    const restore = (): void => {
      if (currentActivation !== activation) return
      clearLayer(layers.background)
      setSceneBackdropActive(doc, 'skin', false)
      if (previousBackgroundColor === '') style.removeProperty('background-color')
      else style.setProperty('background-color', previousBackgroundColor)
      if (previousBackgroundImage === '') style.removeProperty('background-image')
      else style.setProperty('background-image', previousBackgroundImage)
    }
    clearLayer(layers.background)
    if (nodes.length > 0) {
      for (const node of nodes) layers.background.appendChild(node)
      style.setProperty('background-color', 'transparent')
      style.setProperty('background-image', 'none')
      setSceneBackdropActive(doc, 'skin', true)
    } else {
      setSceneBackdropActive(doc, 'skin', false)
      if (previousBackgroundColor === '') style.removeProperty('background-color')
      else style.setProperty('background-color', previousBackgroundColor)
      if (previousBackgroundImage === '') style.removeProperty('background-image')
      else style.setProperty('background-image', previousBackgroundImage)
    }
    ledger.record(activation, 'background:layer', restore)
  }

  function installBackground(
    activation: number,
    entry: ControllerSkinEntry,
  ): void {
    const media = entry.manifest.contributes?.backgroundMedia
    if (!media) {
      setBackgroundLayer(activation, [])
      return
    }
    const variant = themeGet() === 'dark' ? (media.dark ?? media.light) : (media.light ?? media.dark)
    if (!variant) {
      setBackgroundLayer(activation, [])
      return
    }
    const assetBase = `${apiBase}/skins/${entry.manifest.id}`
    setBackgroundLayer(activation, buildBackgroundMedia(doc, variant, assetBase))
  }

  async function installHooks(activation: number, entry: ControllerSkinEntry): Promise<void> {
    const facet = entry.manifest.facets?.client
    if (!facet) return
    const importHooks = deps.importHooks ?? ((url: string) => import(/* @vite-ignore */ url))
    try {
      const hooksUrl = new URL(`${apiBase}/skins/${entry.manifest.id}/hooks.mjs`, doc.baseURI).href
      const mod = (await importHooks(hooksUrl)) as HooksModule
      const factory = mod?.default
      if (typeof factory !== 'function') throw new Error('hooks.mjs must default-export defineSkinHooks()')
      const hooks = factory()
      if (typeof hooks?.apply !== 'function') throw new Error('defineSkinHooks() must return { apply }')
      const cleanups: Array<() => void> = []
      const ctx = {
        skinId: entry.manifest.id,
        scopeAttr: entry.manifest.id,
        assetBase: `${apiBase}/skins/${entry.manifest.id}`,
        layers,
        theme: {
          get: themeGet,
          subscribe: themeSubscribe,
        },
        onCleanup: (fn: () => void) => {
          cleanups.push(fn)
        },
      }
      hooks.apply(ctx)
      ledger.record(activation, 'hooks', () => {
        try {
          hooks.dispose?.()
        } catch (error) {
          onError(`hooks dispose failed for ${entry.manifest.id}`, error)
        }
        for (const cleanup of cleanups.reverse()) {
          try {
            cleanup()
          } catch (error) {
            onError(`hooks cleanup failed for ${entry.manifest.id}`, error)
          }
        }
      })
    } catch (error) {
      onError(`hooks failed for ${entry.manifest.id}; static skin stays active`, error)
    }
  }

  async function persist(id: string | null): Promise<void> {
    if (deps.persist) {
      await deps.persist(id)
      return
    }
    await fetchImpl(`${apiBase}/active`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ active: id }),
    })
  }

  async function switchInternal(
    id: string | null,
    entry: ControllerSkinEntry | null,
    mode: SkinActivationMode,
    options?: SkinActivationOptions,
  ): Promise<string | null> {
    const seq = ++latestRequest
    switching = true
    const activation = ledger.beginActivation()
    const suppressed = deps.suppressSkin?.() === true
    const delegated = isDelegatedEntry(entry)
    const claimsStage = options?.userInitiated === true && id !== null && entry !== null && !delegated
    const withheld = suppressed && !claimsStage
    try {
      if (!withheld && !delegated && id !== null && entry !== null) {
        const stylesheetHref = `${apiBase}/skins/${id}/stylesheet`
        const patchesHref = entry.manifest.contributes?.patches !== undefined
          ? `${apiBase}/skins/${id}/patches`
          : null
        await loadStylesheet(stylesheetHref)
        trackStylesheet(activation, 'stylesheet', stylesheetHref)
        if (patchesHref !== null) {
          await loadStylesheet(patchesHref).catch(() => {})
          trackStylesheet(activation, 'patches', patchesHref)
        }
        if (seq !== latestRequest) throw new StaleSwitch()
        installBackground(activation, entry)
        await installHooks(activation, entry)
      } else {
        setBackgroundLayer(activation, [])
      }
      if (seq !== latestRequest) throw new StaleSwitch()

      if (id === null || withheld || delegated) doc.documentElement.removeAttribute('data-dsh-skin')
      else doc.documentElement.setAttribute('data-dsh-skin', id)
      const previous = currentActivation
      currentActivation = activation
      active = id
      activationCount += 1
      stoodDown = withheld
      lastSuppressed = withheld
      if (entry !== null) lastEntry = entry
      if (mode === 'preview') {
        previewing = id !== committed.id
        trying = previewing ? id : null
      } else {
        committed = { id, entry }
        trying = null
        previewing = false
      }
      emit()
      if (previous !== null) ledger.disposeActivation(previous)
      if (claimsStage && suppressed) scheduleYieldCheck(activation)
      settleSwitch(seq)
      if (mode === 'commit') {
        await persist(id).catch((error) => onError('failed to persist the skin selection', error))
      }
      return active
    } catch (error) {
      ledger.disposeActivation(activation)
      if (error instanceof StaleSwitch) return active
      const hadPrevious = currentActivation !== null
      if (currentActivation === null) {
        active = null
        stoodDown = false
        committed = { id: null, entry: null }
        doc.documentElement.removeAttribute('data-dsh-skin')
        emit()
      }
      onError(
        hadPrevious
          ? `switch to ${id ?? 'stock'} failed; previous skin intact`
          : `switch to ${id ?? 'stock'} failed; no previous skin to keep, the page stays on the official default`,
        error,
      )
      return active
    } finally {
      settleSwitch(seq)
    }
  }

  function settleSwitch(seq: number): void {
    if (seq !== latestRequest) return
    if (!switching && !refreshQueued) return
    switching = false
    if (refreshQueued) {
      refreshQueued = false
      void refresh()
    }
  }

  function scheduleYieldCheck(activation: number): void {
    const timer = setTimeout(() => {
      if (activation !== currentActivation) return
      if (switching) return
      if (deps.suppressSkin?.() !== true) return
      void switchInternal(active, active === null ? null : lastEntry, 'preview')
    }, USER_INITIATED_YIELD_GRACE_MS)
    ledger.record(activation, 'yield:claim-window', () => clearTimeout(timer))
  }

  async function refresh(): Promise<string | null> {
    const suppressed = deps.suppressSkin?.() === true
    if (suppressed === lastSuppressed) return active
    if (switching) {
      refreshQueued = true
      return active
    }
    lastSuppressed = suppressed
    if (active !== null && lastEntry === null) return active
    return await switchInternal(active, active === null ? null : lastEntry, 'preview')
  }

  return {
    get active() {
      return active
    },
    get activationCount() {
      return activationCount
    },
    get layers() {
      return layers
    },

    async switchTo(id, entry, options) {
      return await switchInternal(id, entry, 'commit', options)
    },

    async tryOn(id, entry, options) {
      return await switchInternal(id, entry, 'preview', options)
    },

    async adopt(id, entry, options) {
      return await switchInternal(id, entry, 'adopt', options)
    },

    async exitTryOn() {
      const result = await switchInternal(committed.id, committed.entry, 'preview')
      return result
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    getState() {
      return stateSnapshot
    },

    isSwitching() {
      return switching
    },

    refresh,

    shutdown() {
      latestRequest += 1
      unsubscribeTheme()
      if (currentActivation !== null) {
        ledger.disposeActivation(currentActivation)
        currentActivation = null
      }
      active = null
      stoodDown = false
      trying = null
      previewing = false
      committed = { id: null, entry: null }
      emit()
      doc.documentElement.removeAttribute('data-dsh-skin')
    },
  }
}

class StaleSwitch extends Error {
  constructor() {
    super('superseded by a newer switch')
  }
}
