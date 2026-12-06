
import { Context } from '@deepseek-ai/cordis'
import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { makeSkinCenterV2Routes } from './routes-v2.ts'
import { makeSkinIndexRows, makeSkinIndexTap } from './tap-index-adapter.ts'
import { defaultActiveStatePath, readActiveSelection, seedDefaultActiveSkin } from './active-state.ts'
import { migrateBackgroundFromSettings } from './background-migration.ts'
import { migrateLegacySelection } from './legacy-bridge.ts'
import { SKIN_BACKGROUND_DEFAULTS, type SkinBackgroundConfig } from './core/background.ts'
import { findSkin, loadSkinCatalog } from './skin-repo.ts'
import { mountOnce } from './mount-once.ts'
import { persistedExternalWallpaperActive } from './external-wallpaper.ts'
import { SkinCssScheduler } from './core/css-safety/host-transform.ts'
import {
  CUSTOM_THEME_DEFAULTS,
  CUSTOM_THEME_VERSION,
  SKIN_CUSTOM_THEME_NS,
  type CustomThemeConfig,
} from './core/custom-theme.ts'

export { makeSkinCenterV2Routes, SKIN_CENTER_V2_PREFIX } from './routes-v2.ts'
export { validateSkinManifestV2 } from './core/manifest-v2/validate.ts'
export type { SkinManifestV2, SkinManifestValidation } from './core/manifest-v2/types.ts'
export { SkinCssSafetyError, SkinCssOverloadedError, SkinCssTransformFailureError, SkinCssTransformTimeoutError, SkinCssWorkerDisposedError } from './core/css-safety/errors.ts'
export { SkinCssScheduler, SKIN_CSS_MAX_OUTSTANDING, SKIN_CSS_REQUEST_TIMEOUT_MS } from './core/css-safety/host-transform.ts'
export type { SkinCssTransformOptions, SkinCssTransformResult } from './core/css-safety/types.ts'
export { auditTokenContract } from './core/css-safety/token-audit.ts'
export type { TokenAuditStylesheet, TokenAuditResult } from './core/css-safety/token-audit.ts'
export { loadSkinCatalog, findSkin, resolveInsideSkin, userSkinsDir, builtinSkinsDir, canServeSkinHooks } from './skin-repo.ts'
export type { SkinCatalog, SkinCatalogEntry } from './skin-repo.ts'
export { defaultActiveStatePath, readActiveSelection, writeActiveSelection } from './active-state.ts'

export const name = 'ui-skin-center'

export const inject = ['webServer']

/**
 * The settings namespace shared with the browser half; the family binder also
 * resolves this plugin's profile entry id from it, so the string is stable.
 */
export const SKIN_BACKGROUND_NAMESPACE = 'skin-background'

export const SKIN_CUSTOM_THEME_NAMESPACE = SKIN_CUSTOM_THEME_NS

export type SkinCustomThemeConfig = CustomThemeConfig

const CustomThemeProfileSchema = z.object({
  accent: z.string().default(CUSTOM_THEME_DEFAULTS.light.accent),
  background: z.string().default(CUSTOM_THEME_DEFAULTS.light.background),
  foreground: z.string().default(CUSTOM_THEME_DEFAULTS.light.foreground),
  contrast: z.number().min(0).max(100).step(1).default(50),
})

export const SkinCustomThemeConfigSchema = z.object({
  version: z.number().min(CUSTOM_THEME_VERSION).max(CUSTOM_THEME_VERSION).step(1).default(CUSTOM_THEME_VERSION).volatile(),
  applied: z.boolean().default(false).volatile(),
  light: CustomThemeProfileSchema.default(CUSTOM_THEME_DEFAULTS.light).volatile(),
  dark: z.object({
    accent: z.string().default(CUSTOM_THEME_DEFAULTS.dark.accent),
    background: z.string().default(CUSTOM_THEME_DEFAULTS.dark.background),
    foreground: z.string().default(CUSTOM_THEME_DEFAULTS.dark.foreground),
    contrast: z.number().min(0).max(100).step(1).default(50),
  }).default(CUSTOM_THEME_DEFAULTS.dark).volatile(),
})

export type { SkinBackgroundConfig } from './core/background.ts'

export const SkinBackgroundConfigSchema = z.object({
  enabled: z.boolean().default(SKIN_BACKGROUND_DEFAULTS.enabled).volatile(),
  backgroundOpacity: z.number().min(0).max(100).step(5).default(SKIN_BACKGROUND_DEFAULTS.backgroundOpacity).volatile(),
  backgroundBlurEmpty: z.number().min(0).max(20).step(1).default(SKIN_BACKGROUND_DEFAULTS.backgroundBlurEmpty).volatile(),
  backgroundBlurContent: z.number().min(0).max(20).step(1).default(SKIN_BACKGROUND_DEFAULTS.backgroundBlurContent).volatile(),
  inputCardBlur: z.number().min(0).max(20).step(1).default(SKIN_BACKGROUND_DEFAULTS.inputCardBlur).volatile(),
  bubbleOpacity: z.number().min(0).max(100).step(5).default(SKIN_BACKGROUND_DEFAULTS.bubbleOpacity).volatile(),
  bubbleBlur: z.number().min(0).max(20).step(1).default(SKIN_BACKGROUND_DEFAULTS.bubbleBlur).volatile(),
})

type ConfigField<T> = Volatile<T> | T

export interface SkinBackgroundFields {
  enabled?: ConfigField<boolean>
  backgroundOpacity?: ConfigField<number>
  backgroundBlurEmpty?: ConfigField<number>
  backgroundBlurContent?: ConfigField<number>
  inputCardBlur?: ConfigField<number>
  bubbleOpacity?: ConfigField<number>
  bubbleBlur?: ConfigField<number>
}

export interface SkinCustomThemeFields {
  version?: ConfigField<number>
  applied?: ConfigField<boolean>
  light?: ConfigField<CustomThemeConfig['light']>
  dark?: ConfigField<CustomThemeConfig['dark']>
}

export interface SkinCenterConfig {
  'skin-background'?: SkinBackgroundFields
  'skin-custom-theme'?: SkinCustomThemeFields
}

export const Config = z.object({
  'skin-background': SkinBackgroundConfigSchema,
  'skin-custom-theme': SkinCustomThemeConfigSchema,
})

function readField<T>(field: ConfigField<T> | undefined, fallback: T): T {
  if (field === undefined) return fallback
  const ref = field as Volatile<T>
  if (typeof ref === 'object' && ref !== null && typeof ref.get === 'function') {
    const value = ref.get() as T | undefined
    return value === undefined ? fallback : value
  }
  return field as T
}

function readBackgroundSection(section: SkinBackgroundFields | undefined): SkinBackgroundConfig {
  return {
    enabled: readField(section?.enabled, SKIN_BACKGROUND_DEFAULTS.enabled),
    backgroundOpacity: readField(section?.backgroundOpacity, SKIN_BACKGROUND_DEFAULTS.backgroundOpacity),
    backgroundBlurEmpty: readField(section?.backgroundBlurEmpty, SKIN_BACKGROUND_DEFAULTS.backgroundBlurEmpty),
    backgroundBlurContent: readField(section?.backgroundBlurContent, SKIN_BACKGROUND_DEFAULTS.backgroundBlurContent),
    inputCardBlur: readField(section?.inputCardBlur, SKIN_BACKGROUND_DEFAULTS.inputCardBlur),
    bubbleOpacity: readField(section?.bubbleOpacity, SKIN_BACKGROUND_DEFAULTS.bubbleOpacity),
    bubbleBlur: readField(section?.bubbleBlur, SKIN_BACKGROUND_DEFAULTS.bubbleBlur),
  }
}

export const apply = mountOnce('@linxin666/dsh-client-ui-skin-center', applyImpl)

function applyImpl(ctx: Context, config?: SkinCenterConfig): void {
  try {
    const migration = migrateBackgroundFromSettings({
      activeStatePath: defaultActiveStatePath(),
      readSettings: () => readBackgroundSection(config?.['skin-background']),
    })
    for (const note of migration.notes) {
      if (migration.migrated) console.info(`[ui-skin-center] background migration: ${note}`)
      else console.error(`[ui-skin-center] background migration: ${note}`)
    }
  } catch (error) {
    console.error('[ui-skin-center] background migration failed:', error)
  }

  const cssScheduler = new SkinCssScheduler()
  const routes = [...makeSkinCenterV2Routes({
    transformCss: (css, options) => cssScheduler.transform(css, options),
  })]
  try {
    ctx.effect(() => {
      const disposers: Array<() => void> = []
      try {
        for (const route of routes) disposers.push(ctx.webServer.register(route))
        const statePath = defaultActiveStatePath()
        const indexDeps = {
          readActiveId: () => readActiveSelection(statePath),
          readWallpaperOnStage: () => persistedExternalWallpaperActive(),
        }
        const collectSkinRows = makeSkinIndexRows(indexDeps)
        disposers.push(ctx.on('webserver/index-inject', (table) => {
          table.push(...collectSkinRows())
        }))
        disposers.push(ctx.webServer.tapIndex(makeSkinIndexTap(indexDeps)))
      } catch (error) {
        for (const dispose of disposers) dispose()
        throw error
      }
      return async () => {
        for (const dispose of disposers) dispose()
        await cssScheduler.dispose()
      }
    }, 'ui-skin-center: routes')
  } catch (error) {
    console.error('[ui-skin-center] route registration failed:', error)
    void cssScheduler.dispose()
  }

  try {
    const statePath = defaultActiveStatePath()
    seedDefaultActiveSkin(statePath, (id) => findSkin(loadSkinCatalog(), id) !== null)
  } catch (error) {
    console.error('[ui-skin-center] default-skin seed failed:', error)
  }

  try {
    const statePath = defaultActiveStatePath()
    const knownIds = loadSkinCatalog().skins.map((s) => s.manifest.id)
    const migration = migrateLegacySelection({ knownIds, activeStatePath: statePath })
    if (migration.failed) {
      for (const note of migration.notes) console.error(`[ui-skin-center] legacy bridge: ${note}`)
    } else if (migration.migrated !== null || migration.patchCleaned) {
      for (const note of migration.notes) console.info(`[ui-skin-center] legacy bridge: ${note}`)
    }
  } catch (error) {
    console.error('[ui-skin-center] legacy bridge failed:', error)
  }
}
