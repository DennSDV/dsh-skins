
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
  SIGNAL_CORDIS_ROW,
  SIGNAL_PROFILE_DEPENDENCY,
  detectProfilePlugin,
  manifestNamesPlugin,
  patchNamesPlugin,
  profilePluginPaths,
  readJsonIfFile,
  type ProfilePluginPaths,
} from './core/profile-plugin-probe.ts'
import { firstNonBlank } from './harness-home.ts'

export const EXTERNAL_WE_PLUGIN = 'dsh-plugin-wallpaper-engine'

export const EXTERNAL_WE_REPO = 'https://github.com/elysia395/dsh-wallpaper-engine'

export const EXTERNAL_WE_INSTALL_COMMAND = 'dsh plugin --profile web add ' + EXTERNAL_WE_PLUGIN

export interface ExternalWallpaperReport {
  installed: boolean
  signals: string[]
  packageName: string
  repository: string
  installCommand: string
  npm: string
}

export { SIGNAL_CORDIS_ROW, SIGNAL_PROFILE_DEPENDENCY }

export function manifestNamesExternalWallpaper(
  manifest: Record<string, unknown> | null,
  packageName: string = EXTERNAL_WE_PLUGIN,
): boolean {
  return manifestNamesPlugin(manifest, packageName)
}

export function patchNamesExternalWallpaper(
  patch: string | null,
  packageName: string = EXTERNAL_WE_PLUGIN,
): boolean {
  return patchNamesPlugin(patch, packageName)
}

export type ExternalWallpaperPaths = ProfilePluginPaths

export function externalWallpaperPaths(
  options: { home?: string; profile?: string } = {},
): ExternalWallpaperPaths {
  return profilePluginPaths(options)
}

export function detectExternalWallpaperEngine(
  options: { home?: string; profile?: string } = {},
): ExternalWallpaperReport {
  const probe = detectProfilePlugin(EXTERNAL_WE_PLUGIN, options)
  return {
    installed: probe.installed,
    signals: probe.signals,
    packageName: EXTERNAL_WE_PLUGIN,
    repository: EXTERNAL_WE_REPO,
    installCommand: EXTERNAL_WE_INSTALL_COMMAND,
    npm: EXTERNAL_WE_PLUGIN,
  }
}

export const EXTERNAL_WE_DATA_DIR_ENV = 'DSH_WE_DATA_DIR'

export const EXTERNAL_WE_DEFAULT_DATA_DIR = '.dsh-wallpaper-engine'

export const EXTERNAL_WE_CONFIG_FILE = 'config.json'

export function externalWallpaperDataDir(env: NodeJS.ProcessEnv = process.env): string {
  return firstNonBlank(env[EXTERNAL_WE_DATA_DIR_ENV]) ?? join(homedir(), EXTERNAL_WE_DEFAULT_DATA_DIR)
}

export function externalWallpaperConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(externalWallpaperDataDir(env), EXTERNAL_WE_CONFIG_FILE)
}

export function persistedExternalWallpaperActive(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    const config = readJsonIfFile(externalWallpaperConfigPath(env))
    if (config === null) return false
    const settings = config.settings
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return false
    const id = (settings as Record<string, unknown>).id
    return typeof id === 'string' && id.trim() !== ''
  } catch {
    return false
  }
}
