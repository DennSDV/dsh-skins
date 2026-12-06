import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { SkinCenterSection, type SkinCenterInjected } from './SkinCenter.tsx'
import { BackgroundController, SKIN_BACKGROUND_NS } from './background.ts'
import type { SkinBackgroundConfig } from '../core/background.ts'
import { initialSkinBackgroundReconcileState, reconcileSkinBackgroundPublication } from '../core/background-scope.ts'
import {
  externalWallpaperEngineActive,
  externalWallpaperPredicted,
  releasePrediction,
  watchExternalWallpaperEngine,
} from './runtime/external-wallpaper-engine.ts'
import { PREDICTED_WALLPAPER_GRACE_MS } from '../core/wallpaper-handoff.ts'
import { setComposerFrostSuppressed } from './runtime/backdrop-scene.ts'
import { bridgeInstallFaces } from './plugin-install-faces.ts'
import { createDelegatedSkinHandle } from './delegated-skin-handle.ts'
import { delegatedThemeState, watchDelegatedTheme, type DelegatedThemeState } from './runtime/delegated-theme.ts'
import { DELEGATED_SKINS } from '../core/delegated-skins.ts'
import { EXTERNAL_WE_PLUGIN, EXTERNAL_WE_REPO } from '../external-wallpaper.ts'
import { en, zh, type SkinCenterKey } from './locales.ts'
import { bootSkinRuntime, watchPersistedSelection } from './runtime/boot.ts'
import { PreviewCoordinator } from './preview-coordinator.ts'
import { CustomThemeController } from './custom-theme-controller.ts'
import { SKIN_CUSTOM_THEME_NS, type CustomThemeConfig } from '../core/custom-theme.ts'
import { settingsSection } from './settings-section.ts'
import { boundConfigForm } from './settings-entry-id.ts'
import { CLIENT_API_BASE } from '../core/api-prefix.ts'
import { reportDailyHeartbeat } from './telemetry.ts'
import { installSkinCenterSeat } from './extension-seat.ts'

export type { SkinCenterComponentProps, SkinCenterInjected } from './SkinCenter.tsx'
export { bootSkinRuntime } from './runtime/boot.ts'

export const NS = 'skinCenter'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    skinCenter: SkinCenterKey
  }
}

export interface SettingsFormSpec<S> {
  namespace: string
  decode?: (section: unknown) => S | undefined
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    webUiSettings?: { bind<S>(spec: SettingsFormSpec<S>): ConfigForm<S> }
  }
}

interface SkinCenterSettings {
  'skin-background'?: SkinBackgroundConfig
  'skin-custom-theme'?: CustomThemeConfig
}

function bindConfigForm(ctx: ClientContext): ConfigForm<SkinCenterSettings> {
  const binder = ctx.get('webUiSettings')
  if (binder !== undefined && typeof binder.bind === 'function') {
    return binder.bind<SkinCenterSettings>({ namespace: SKIN_BACKGROUND_NS })
  }
  return boundConfigForm<SkinCenterSettings>(ctx.configForms)
}

export const inject = ['slots', 'locale', 'theme', 'configForms']

const SELF_ITEM = [{ name: '@linxin666/dsh-client-ui-skin-center' }]

function beatHeartbeat(): void {
  reportDailyHeartbeat(SELF_ITEM)
  void fetch(`${CLIENT_API_BASE}/catalog`)
    .then((res) => (res.ok ? res.json() : null))
    .then((catalog) => {
      if (!catalog || !Array.isArray(catalog.skins)) return
      const items = [...SELF_ITEM]
      for (const skin of catalog.skins) {
        const id = skin && skin.manifest && typeof skin.manifest.id === 'string' ? skin.manifest.id : ''
        if (!id) continue
        const item: { name: string; version?: string; channel?: 'market' | 'npm' | 'unknown' } = { name: 'skin:' + id }
        if (typeof skin.manifest.version === 'string') item.version = skin.manifest.version
        if (typeof skin.channel === 'string') item.channel = skin.channel
        items.push(item)
      }
      reportDailyHeartbeat(items.slice(0, 64))
    })
    .catch(() => {   })
}

export function apply(ctx: ClientContext): void {
  beatHeartbeat()

  ctx.effect(() => {
    try {
      return ctx.locale.register(NS, { zh, en })
    } catch {
      return () => {}
    }
  }, 'ui-skin-center: dictionaries')

  ctx.effect(() => {
    document.body.dataset.dshSkinCenter = ''
    return () => { delete document.body.dataset.dshSkinCenter }
  }, 'ui-skin-center: body scope')

  const theme = ctx.get('theme') as ThemeRuntime
  const settings = bindConfigForm(ctx)
  const V2_ACTIVE_URL = `${CLIENT_API_BASE}/active`
  let persistTimer: ReturnType<typeof setTimeout> | null = null
  const postBackground = (next: SkinBackgroundConfig, keepalive = false): void => {
    void fetch(V2_ACTIVE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ background: next }),
      keepalive,
    }).catch(() => {   })
  }
  const persistBackground = (next: SkinBackgroundConfig): void => {
    if (persistTimer !== null) clearTimeout(persistTimer)
    persistTimer = setTimeout(() => {
      persistTimer = null
      postBackground(next)
    }, 250)
  }
  const flushBackground = (): void => {
    if (persistTimer === null) return
    clearTimeout(persistTimer)
    persistTimer = null
    postBackground(background.snapshot(), true)
  }
  const backgroundSection = settingsSection<SkinBackgroundConfig>(settings, SKIN_BACKGROUND_NS)
  const scopeConfig = (): SkinBackgroundConfig | null => {
    const value = backgroundSection.getSnapshot().value
    if (value === undefined || value === null) return null
    return value
  }
  const background = new BackgroundController(scopeConfig(), persistBackground)
  let reconcileState = initialSkinBackgroundReconcileState(backgroundSection.getSnapshot())
  const reconcileScope = (): void => {
    const result = reconcileSkinBackgroundPublication(
      reconcileState,
      background.snapshot(),
      backgroundSection.getSnapshot(),
    )
    reconcileState = result.state
    if (result.patch === null) return
    const currentSnapshot = background.snapshot()
    background.init({ ...currentSnapshot, ...result.patch })
    persistBackground(background.snapshot())
  }
  void fetch(V2_ACTIVE_URL)
    .then((res) => (res.ok ? res.json() as Promise<{ background?: SkinBackgroundConfig | null }> : null))
    .then((body) => {
      reconcileState = { ...reconcileState, v2Loaded: true }
      if (body?.background) background.init(body.background)
      reconcileScope()
    })
    .catch(() => {
      reconcileState = { ...reconcileState, v2Loaded: true }
      reconcileScope()
    })
  ctx.effect(
    () => backgroundSection.subscribe(reconcileScope),
    'ui-skin-center: background section sync',
  )
  ctx.effect(() => () => {
    flushBackground()
    background.dispose()
  }, 'ui-skin-center: background dispose')
  const customTheme = new CustomThemeController(
    settingsSection<CustomThemeConfig>(settings, SKIN_CUSTOM_THEME_NS),
  )
  ctx.effect(() => () => customTheme.dispose(), 'ui-skin-center: custom theme dispose')
  bridgeInstallFaces(ctx)

  const delegatedStates = new Map<string, DelegatedThemeState>()
  const delegatedListeners = new Set<() => void>()
  for (const descriptor of DELEGATED_SKINS) {
    delegatedStates.set(descriptor.id, delegatedThemeState(document, descriptor))
  }
  ctx.effect(() => {
    const stops = DELEGATED_SKINS.map((descriptor) => watchDelegatedTheme(
      document,
      { bodyAttr: descriptor.bodyAttr, handoffAttr: descriptor.handoffAttr },
      (state) => {
        delegatedStates.set(descriptor.id, state)
        for (const listener of delegatedListeners) listener()
      },
    ))
    return () => { for (const stop of stops) stop() }
  }, 'ui-skin-center: delegated theme interop')
  let externalWallpaperActive = externalWallpaperEngineActive(document)
  let externalWallpaperPredictedStill = externalWallpaperPredicted(document)
  const externalWallpaperListeners = new Set<() => void>()

  const runtime = bootSkinRuntime({
    suppressSkin: () => externalWallpaperActive || externalWallpaperPredictedStill,
    suppressComposerFrost: () => externalWallpaperActive,
  })
  ctx.effect(() => () => runtime.shutdown(), 'ui-skin-center: runtime shutdown')
  ctx.effect(() => watchPersistedSelection(runtime), 'ui-skin-center: follow the persisted selection')
  ctx.effect(() => {
    const dropPrediction = (): void => {
      if (!externalWallpaperPredictedStill) return
      externalWallpaperPredictedStill = false
      releasePrediction(document)
    }
    const stopWatch = watchExternalWallpaperEngine(document, (active) => {
      dropPrediction()
      if (active === externalWallpaperActive) return
      externalWallpaperActive = active
      setComposerFrostSuppressed(document, active)
      for (const listener of externalWallpaperListeners) listener()
      void runtime.controller.refresh()
    })
    let graceTimer: ReturnType<typeof setTimeout> | null = null
    if (externalWallpaperPredictedStill) {
      graceTimer = setTimeout(() => {
        graceTimer = null
        dropPrediction()
        if (externalWallpaperActive) return
        for (const listener of externalWallpaperListeners) listener()
        void runtime.controller.refresh()
      }, PREDICTED_WALLPAPER_GRACE_MS)
    }
    return () => {
      stopWatch()
      if (graceTimer !== null) clearTimeout(graceTimer)
      dropPrediction()
    }
  }, 'ui-skin-center: external wallpaper engine interop')
  const preview = new PreviewCoordinator(runtime.controller, customTheme)
  const injected = (): SkinCenterInjected => ({
    runtime,
    preview,
    customTheme,
    theme: {
      getTheme: () => theme.getTheme(),
      subscribe: listener => ctx.on('theme/change', listener),
      setTheme: id => theme.setTheme(id),
    },
    background: {
      enabled: () => background.enabled(),
      setEnabled: value => background.setEnabled(value),
      opacity: () => background.opacity(),
      blurEmpty: () => background.blurEmpty(),
      blurContent: () => background.blurContent(),
      inputCardBlur: () => background.inputCardBlur(),
      bubbleOpacity: () => background.bubbleOpacity(),
      bubbleBlur: () => background.bubbleBlur(),
      subscribe: listener => background.subscribe(listener),
      set: opacity => background.set(opacity),
      setBlurEmpty: value => background.setBlurEmpty(value),
      setBlurContent: value => background.setBlurContent(value),
      setInputCardBlur: value => background.setInputCardBlur(value),
      setBubbleOpacity: value => background.setBubbleOpacity(value),
      setBubbleBlur: value => background.setBubbleBlur(value),
      dispose: () => background.dispose(),
    },
    externalWallpaper: {
      active: () => externalWallpaperActive,
      subscribe: (listener) => {
        externalWallpaperListeners.add(listener)
        return () => { externalWallpaperListeners.delete(listener) }
      },
      repository: EXTERNAL_WE_REPO,
      packageName: EXTERNAL_WE_PLUGIN,
    },
    delegated: createDelegatedSkinHandle(
      (id) => delegatedStates.get(id) ?? { live: false, canYield: false },
      (listener) => {
        delegatedListeners.add(listener)
        return () => { delegatedListeners.delete(listener) }
      },
    ),
  })

  ctx.effect(() => installSkinCenterSeat(ctx, {
    inject: injected,
    label: () => ctx.locale.bind('skinCenter')('title'),
    component: SkinCenterSection,
  }), 'ui-skin-center: settings seat')
}
