/**
 * The legacy `skin-background` namespace is an input face only; the v2 active
 * state is authoritative because remote pairing fences settings writes. The
 * boot copy is one-shot and never throws.
 */

import { hasCustomSkinBackground, normalizeSkinBackground } from './core/background.ts'
import { readActiveState, writeActiveState } from './active-state.ts'

export interface BackgroundMigrationResult {
  migrated: boolean
  notes: string[]
}

export function migrateBackgroundFromSettings(options: {
  activeStatePath: string
  readSettings: () => unknown
}): BackgroundMigrationResult {
  const notes: string[] = []
  const result: BackgroundMigrationResult = { migrated: false, notes }
  try {
    if (readActiveState(options.activeStatePath).background !== null) return result
    const legacy = normalizeSkinBackground(options.readSettings())
    if (!hasCustomSkinBackground(legacy)) return result
    writeActiveState(options.activeStatePath, { background: legacy })
    result.migrated = true
    notes.push('migrated the skin-background settings section into the v2 active state')
    return result
  } catch (error) {
    notes.push(`background migration failed closed: ${(error as Error)?.message ?? error}`)
    return result
  }
}
