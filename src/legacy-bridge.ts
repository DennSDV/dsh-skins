
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { readActiveSelection, writeActiveSelection } from './active-state.ts'
import { resolveHarnessPaths } from './harness-home.ts'

/**
 * Atomic replace: a sibling temp file renamed over the target keeps a crash
 * from leaving a partial patch for the config watcher.
 */
export function writePatchAtomic(filePath: string, next: string): void {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  let previousMode: number | undefined
  try {
    previousMode = statSync(filePath).mode & 0o777
  } catch {
    previousMode = undefined
  }
  const tmpDir = mkdtempSync(join(dir, `${basename(filePath)}.tmp-`))
  const tmp = join(tmpDir, basename(filePath))
  try {
    writeFileSync(tmp, next, { flag: 'wx' })
    chmodSync(tmp, previousMode ?? 0o600)
    renameSync(tmp, filePath)
  } catch (error) {
    try {
      rmSync(tmpDir, { recursive: true, force: true })
    } catch {
    }
    throw error
  }
  try {
    rmSync(tmpDir, { recursive: true, force: true })
  } catch {
  }
}

export const MANAGED_START = '# --- dsh-skin managed (auto-generated; do not edit) ---'
export const MANAGED_END = '# --- end dsh-skin managed ---'

export function stripManaged(patch: string): string {
  let out = patch
  while (true) {
    const start = out.indexOf(MANAGED_START)
    if (start === -1) return out
    const end = out.indexOf(MANAGED_END, start)
    if (end === -1) throw new Error('managed skin section is unterminated; fix the harness cordis.patch.yml')
    out = out.slice(0, start) + out.slice(end + MANAGED_END.length)
  }
}

function dropEmptyInserts(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (/^-\s*insert:\s*(?:\[\s*\])?\s*$/.exec(trimmed) === null) {
      out.push(line)
      i += 1
      continue
    }
    const indent = line.length - trimmed.length
    let j = i + 1
    let hasRow = false
    while (j < lines.length) {
      const t = lines[j].trim()
      if (t === '') { j += 1; continue }
      const ind = lines[j].length - t.length
      if (ind <= indent) break
      if (!t.startsWith('#') && /^- id:/.test(t)) hasRow = true
      j += 1
    }
    if (hasRow) {
      for (let k = i; k < j; k += 1) out.push(lines[k])
    }
    i = j
  }
  return out.join('\n')
}

export function stripLegacySkinRows(patch: string): string {
  const lines = patch.split(/\r?\n/)
  const kept: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const idMatch = /^(\s*)- id:\s*(ui-skin-[a-z0-9-]+)\s*$/.exec(line)
    if (idMatch !== null) {
      const next = lines[i + 1]
      const insertName = next === undefined
        ? null
        : /^\s*name:\s*['"]?@[a-z0-9][a-z0-9._-]*\/dsh-client-ui-skin-(?!center['"]?\s*$)[^'"]*['"]?\s*$/.exec(next)
      if (insertName !== null) {
        if (i > 0 && /^\s*#[^\n]*$/.test(lines[i - 1]) && kept[kept.length - 1] === lines[i - 1]) kept.pop()
        const indent = idMatch[1].length
        i += 1
        while (i + 1 < lines.length) {
          let next = i + 1
          while (next < lines.length && lines[next].trim() === '') next += 1
          if (next >= lines.length) break
          const candidate = lines[next]
          if (candidate.length - candidate.trimStart().length <= indent) break
          i = next
        }
        continue
      }
    }
    kept.push(line)
  }
  let text = kept.join('\n').replace(/^# \(touch\)[^\n]*\n?/gm, '')
  text = dropEmptyInserts(text)
  return text.replace(/\n{3,}/g, '\n\n')
}

export function stripEmptyPatchList(patch: string): string {
  return patch.replace(/^[ \t]*\[\s*\][ \t]*\r?\n?/gm, '')
}

export function stripLegacySkinState(patch: string): string {
  return stripEmptyPatchList(stripLegacySkinRows(stripManaged(patch)))
}

export function readLegacyActiveId(patch: string, knownIds: readonly string[]): string | null {
  for (const m of patch.matchAll(/name:\s*['"]?@linxin666\/dsh-client-ui-skin-([a-z0-9-]+)['"]?/g)) {
    if (m[1] !== 'center') return m[1]
  }
  if (!patch.includes(MANAGED_START)) return null
  const disabled = new Set<string>()
  for (const m of patch.matchAll(/^- id: (ui-skin-[a-z0-9-]+)\r?\n  disabled: true/gm)) {
    disabled.add(m[1].replace('ui-skin-', ''))
  }
  const candidates = knownIds.filter((id) => !disabled.has(id))
  return candidates.length === 1 ? candidates[0] : null
}

export interface LegacyMigrationResult {
  migrated: string | null
  patchCleaned: boolean
  failed: boolean
  notes: string[]
}

function candidatePatchPaths(options: { patchPath?: string }): string[] {
  if (options.patchPath !== undefined) return [options.patchPath]
  const paths = resolveHarnessPaths()
  return [paths.legacyPatchPath, paths.patchPath]
}

export function migrateLegacySelection(options: {
  knownIds: readonly string[]
  activeStatePath: string
  patchPath?: string
  writePatch?: (path: string, next: string) => void
}): LegacyMigrationResult {
  const notes: string[] = []
  const result: LegacyMigrationResult = { migrated: null, patchCleaned: false, failed: false, notes }
  try {
    let sawLegacyState = false
    let readablePatch = false
    let idMigrationDone = false
    for (const patchPath of candidatePatchPaths(options)) {
      let patch: string
      try {
        patch = readFileSync(patchPath, 'utf8')
        readablePatch = true
      } catch {
        continue
      }
      const hasLegacyState = patch.includes(MANAGED_START)
        || /name:\s*['"]?@linxin666\/dsh-client-ui-skin-/.test(patch)
      if (!hasLegacyState) continue
      sawLegacyState = true

      if (!idMigrationDone) {
        if (readActiveSelection(options.activeStatePath) !== null) {
          notes.push('v2 selection already present; skipped id migration')
        } else {
          const active = readLegacyActiveId(patch, options.knownIds)
          if (active !== null) {
            writeActiveSelection(options.activeStatePath, active)
            result.migrated = active
            notes.push(`migrated active skin "${active}" to the v2 selection store`)
          } else {
            notes.push('legacy state resolves to the stock look; selection store left unset')
          }
        }
        idMigrationDone = true
      }

      let cleaned = stripLegacySkinState(patch)
      const isCommentOnly = cleaned.split(/\r?\n/)
        .every(line => line.trim() === '' || line.trimStart().startsWith('#'))
      if (isCommentOnly) cleaned = '[]\n'
      if (cleaned !== patch) {
        const write = options.writePatch ?? writePatchAtomic
        write(patchPath, cleaned)
        result.patchCleaned = true
        notes.push('stripped the legacy managed skin rows from cordis.patch.yml')
      }
    }
    if (!sawLegacyState) {
      notes.push(readablePatch
        ? 'no legacy managed skin state; nothing to migrate'
        : 'no readable cordis.patch.yml; nothing to migrate')
    }
    return result
  } catch (error) {
    result.failed = true
    notes.push(`legacy migration failed closed: ${(error as Error)?.message ?? error}`)
    return result
  }
}
