
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { normalizeSkinBackground, type SkinBackgroundConfig } from './core/background.ts'
import { userSkinsDir } from './skin-repo.ts'

export const DEFAULT_SKIN_ID = 'blue-fantasy'

export function defaultActiveStatePath(): string {
  return join(userSkinsDir(), '..', 'skin-center-active.json')
}

export interface ActiveStateFile {
  active: string | null
  background: SkinBackgroundConfig | null
  initialized: boolean
}

export interface ActiveStateUpdate {
  active?: string | null
  background?: SkinBackgroundConfig | null
}

export function readActiveState(path: string): ActiveStateFile {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { active?: unknown; background?: unknown; initialized?: unknown }
    const hasInitialized = typeof parsed.initialized === 'boolean'
      ? parsed.initialized
      : (typeof parsed === 'object' && parsed !== null && ('active' in parsed || 'background' in parsed))
    return {
      active: typeof parsed.active === 'string' ? parsed.active : null,
      background: parsed.background === undefined || parsed.background === null
        ? null
        : normalizeSkinBackground(parsed.background),
      initialized: hasInitialized,
    }
  } catch {
    return { active: null, background: null, initialized: false }
  }
}

export function readActiveSelection(path: string): string | null {
  return readActiveState(path).active
}

/**
 * Merge by top-level key: omitted keys keep their stored value, so selection
 * and background writes cannot erase each other. A null background is not stored.
 */
export function writeActiveState(path: string, update: ActiveStateUpdate): void {
  const current = readActiveState(path)
  const active = update.active === undefined ? current.active : update.active
  const background = update.background === undefined ? current.background : update.background
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true })
  const tmpDir = mkdtempSync(join(dir, `${basename(path)}.tmp-`))
  const tmp = join(tmpDir, basename(path))
  const document: { active: string | null; background?: SkinBackgroundConfig; initialized: boolean } = {
    active,
    initialized: true,
  }
  if (background !== null) document.background = background
  try {
    writeFileSync(tmp, JSON.stringify(document, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    renameSync(tmp, path)
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

export function writeActiveSelection(path: string, id: string | null): void {
  writeActiveState(path, { active: id })
}

export function seedDefaultActiveSkin(path: string, find: (id: string) => boolean): boolean {
  const state = readActiveState(path)
  if (state.initialized || state.active !== null) return false
  if (!find(DEFAULT_SKIN_ID)) return false
  writeActiveSelection(path, DEFAULT_SKIN_ID)
  return true
}
