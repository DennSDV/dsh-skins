
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve as resolvePath, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { validateSkinManifestV2 } from './core/manifest-v2/validate.ts'
import type { SkinManifestV2 } from './core/manifest-v2/types.ts'
import { auditTokenContract, type TokenAuditStylesheet } from './core/css-safety/token-audit.ts'
import { resolveHarnessHome } from './harness-home.ts'
import {
  repairSkinFromMarket,
  verifyMarketProvenance,
  verifyReviewedLegacyHooks,
  verifySkinIntegrity,
  type SkinIntegrityReport,
  type SkinRepairOptions,
  type SkinRepairResult,
} from './provenance.ts'

export type SkinOrigin = 'builtin' | 'user'

export interface SkinCatalogEntry {
  manifest: SkinManifestV2
  origin: SkinOrigin
  dir: string
  warnings: string[]
  /**
 * True only when a user skin's hooks identity matched market provenance or the
 * reviewed legacy registry at snapshot time; serving re-verifies current bytes.
 */
  hooksTrusted?: boolean
}

export interface SkinCatalogDiagnostic {
  subject: string
  origin: SkinOrigin
  errors: string[]
}

function stylesheetEntries(manifest: SkinManifestV2, dir: string): TokenAuditStylesheet[] {
  const entries: TokenAuditStylesheet[] = []
  const rels = [manifest.contributes.stylesheet, manifest.contributes.patches ?? null]
  for (const rel of rels) {
    if (!rel) continue
    const abs = join(dir, rel)
    if (existsSync(abs)) entries.push({ filename: rel, css: readFileSync(abs, 'utf8') })
  }
  return entries
}

export interface SkinCatalog {
  skins: SkinCatalogEntry[]
  diagnostics: SkinCatalogDiagnostic[]
  capturedAt: number
}

export function builtinSkinsDir(fromUrl: string = import.meta.url): string {
  return join(dirname(fileURLToPath(fromUrl)), '..', 'skins')
}

export function shippedSkinIds(fromUrl: string = import.meta.url): Set<string> {
  try {
    const pkgPath = join(dirname(fileURLToPath(fromUrl)), '..', 'package.json')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { files?: unknown }
    const ids = new Set<string>()
    for (const f of Array.isArray(pkg.files) ? pkg.files : []) {
      if (typeof f !== 'string' || !f.startsWith('skins/')) continue
      const id = f.slice('skins/'.length).split('/')[0]
      if (id !== undefined && id !== '' && id !== '.') ids.add(id)
    }
    return ids
  } catch {
    return new Set<string>()
  }
}

export function userSkinsDir(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.DSH_SKINS_HOME
  if (home && home.trim() !== '') return resolvePath(home)
  const dir = env.DSH_SKINS_DIR
  if (dir && dir.trim() !== '') return resolvePath(dir)
  return join(resolveHarnessHome(undefined, env), 'skins')
}

function readManifest(dir: string): unknown | null {
  const manifestPath = join(dir, 'skin.json')
  if (!existsSync(manifestPath)) return null
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    return null
  }
}

interface SourceSpec {
  origin: SkinOrigin
  root: string
}

function marketHooksTrust(manifest: SkinManifestV2, dir: string): { trusted: boolean; warning: string | null } {
  const facet = manifest.facets?.client
  if (!facet) return { trusted: false, warning: null }
  if (verifyMarketProvenance(dir, manifest.id, facet.entry)
    || verifyReviewedLegacyHooks(dir, manifest.id, facet.entry)) {
    return { trusted: true, warning: null }
  }
  return {
    trusted: false,
    warning: 'declares hooks.mjs, but hooks only run for built-in or byte-verified official-market (same-review) skins; the hooks facet will be refused',
  }
}

export function canServeSkinHooks(entry: SkinCatalogEntry): boolean {
  if (entry.manifest.facets?.client === undefined) return false
  return entry.origin === 'builtin' || marketHooksTrust(entry.manifest, entry.dir).trusted
}

function collectSource(spec: SourceSpec, catalog: SkinCatalog, claimed: Map<string, SkinCatalogEntry>): void {
  if (!existsSync(spec.root)) return
  let dirNames: string[]
  try {
    dirNames = readdirSync(spec.root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
  } catch {
    return
  }
  for (const dirName of dirNames) {
    const dir = join(spec.root, dirName)
    const raw = readManifest(dir)
    if (raw === null) {
      catalog.diagnostics.push({
        subject: dirName,
        origin: spec.origin,
        errors: ['skin.json missing or not valid JSON'],
      })
      continue
    }
    const result = validateSkinManifestV2(raw)
    if (!result.ok || !result.manifest) {
      catalog.diagnostics.push({ subject: dirName, origin: spec.origin, errors: result.errors })
      continue
    }
    const manifest = result.manifest
    if (manifest.id !== dirName) {
      catalog.diagnostics.push({
        subject: dirName,
        origin: spec.origin,
        errors: [`manifest id "${manifest.id}" must equal the directory name "${dirName}"`],
      })
      continue
    }
    const existing = claimed.get(manifest.id)
    if (existing) {
      if (spec.origin === 'user' && existing.origin === 'builtin') {
        const winnerWarnings = [...result.warnings, `shadows the built-in "${manifest.id}" skin`]
        const trust = marketHooksTrust(manifest, dir)
        if (trust.warning !== null) winnerWarnings.push(trust.warning)
        const winner: SkinCatalogEntry = {
          manifest,
          origin: 'user',
          dir,
          warnings: winnerWarnings,
          ...(trust.trusted ? { hooksTrusted: true } : {}),
        }
        claimed.set(manifest.id, winner)
      } else {
        existing.warnings.push(`duplicate ${spec.origin} id "${manifest.id}" ignored from ${dir}`)
      }
      continue
    }
    const warnings = [...result.warnings]
    const trust = spec.origin === 'user'
      ? marketHooksTrust(manifest, dir)
      : { trusted: false, warning: null }
    if (trust.warning !== null) warnings.push(trust.warning)
    const contractWarnings = auditTokenContract(stylesheetEntries(manifest, dir))
    warnings.push(...contractWarnings.warnings)
    const entry: SkinCatalogEntry = { manifest, origin: spec.origin, dir, warnings, ...(trust.trusted ? { hooksTrusted: true } : {}) }
    claimed.set(manifest.id, entry)
  }
}

export interface CatalogCacheEntry {
  fingerprint: string
  catalog: SkinCatalog
}

const DEFAULT_CATALOG_CACHE = new Map<string, CatalogCacheEntry>()

const CATALOG_CACHE_MAX_ENTRIES = 16

function rootFingerprint(root: string): string {
  let dirNames: string[]
  try {
    dirNames = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
  } catch {
    return ''
  }
  const lines: string[] = []
  for (const dirName of dirNames) {
    const manifestPath = join(root, dirName, 'skin.json')
    try {
      const st = statSync(manifestPath)
      lines.push(JSON.stringify([dirName, st.mtimeMs, st.size, st.mode]))
    } catch {
      lines.push(JSON.stringify([dirName]))
    }
  }
  return lines.join('\n')
}

export function loadSkinCatalog(options: {
  builtinDir?: string
  userDir?: string
  now?: () => number
  catalogCache?: Map<string, CatalogCacheEntry>
} = {}): SkinCatalog {
  const builtinDir = options.builtinDir ?? builtinSkinsDir()
  const userDir = options.userDir ?? userSkinsDir()
  const cache = options.catalogCache ?? DEFAULT_CATALOG_CACHE
  const cacheKey = builtinDir + '\u0000' + userDir
  const fingerprint = JSON.stringify([rootFingerprint(builtinDir), rootFingerprint(userDir)])
  const hit = cache.get(cacheKey)
  if (hit && hit.fingerprint === fingerprint) {
    cache.delete(cacheKey)
    cache.set(cacheKey, hit)
    return { ...hit.catalog, capturedAt: (options.now ?? Date.now)() }
  }
  const catalog: SkinCatalog = { skins: [], diagnostics: [], capturedAt: (options.now ?? Date.now)() }
  const claimed = new Map<string, SkinCatalogEntry>()
  collectSource({ origin: 'builtin', root: builtinDir }, catalog, claimed)
  collectSource({ origin: 'user', root: userDir }, catalog, claimed)
  catalog.skins = [...claimed.values()]
  catalog.skins.sort((a, b) => (a.manifest.order ?? Number.MAX_SAFE_INTEGER)
    - (b.manifest.order ?? Number.MAX_SAFE_INTEGER)
    || a.manifest.id.localeCompare(b.manifest.id))
  if (cache.has(cacheKey)) cache.delete(cacheKey)
  else if (cache.size >= CATALOG_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(cacheKey, { fingerprint, catalog })
  return catalog
}

export function findSkin(catalog: SkinCatalog, id: string): SkinCatalogEntry | null {
  return catalog.skins.find((s) => s.manifest.id === id) ?? null
}

/**
 * Resolve a path inside the skin directory, or null when it escapes that root.
 */
export function resolveInsideSkin(entry: SkinCatalogEntry, relPath: string): string | null {
  const abs = resolvePath(entry.dir, relPath)
  const root = resolvePath(entry.dir)
  const rootWithSep = root.endsWith(sep) ? root : root + sep
  if (abs !== root && !abs.startsWith(rootWithSep)) return null
  if (existsSync(abs)) {
    try {
      const realRoot = realpathSync(root)
      const realAbs = realpathSync(abs)
      const realRootWithSep = realRoot.endsWith(sep) ? realRoot : realRoot + sep
      if (realAbs !== realRoot && !realAbs.startsWith(realRootWithSep)) return null
    } catch {
      return null
    }
  }
  return abs
}

export interface UninstallSkinResult {
  ok: boolean
  error?: 'invalid-id' | 'skin-not-found' | 'cannot-uninstall-builtin' | 'write-error'
  detail?: string
}

export function uninstallUserSkin(
  skinId: string,
  options: { userDir?: string; catalogCache?: Map<string, CatalogCacheEntry> } = {},
): UninstallSkinResult {
  if (!skinId || typeof skinId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(skinId)) {
    return { ok: false, error: 'invalid-id' }
  }
  const userDir = options.userDir ?? userSkinsDir()
  const target = resolvePath(userDir, skinId)
  const userRoot = resolvePath(userDir)
  const userRootWithSep = userRoot.endsWith(sep) ? userRoot : userRoot + sep
  if (!target.startsWith(userRootWithSep)) {
    return { ok: false, error: 'invalid-id' }
  }

  if (!existsSync(target)) {
    return { ok: false, error: 'skin-not-found' }
  }

  try {
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
  } catch (error) {
    return { ok: false, error: 'write-error', detail: error instanceof Error ? error.message : String(error) }
  }

  const cache = options.catalogCache ?? DEFAULT_CATALOG_CACHE
  cache.clear()

  return { ok: true }
}

export interface SkinIntegritySummary {
  total: number
  valid: number
  issues: number
  details: SkinIntegrityReport[]
}

export function verifyAllSkinsIntegrity(catalog: SkinCatalog): SkinIntegritySummary {
  const details: SkinIntegrityReport[] = []
  let validCount = 0
  let issuesCount = 0

  for (const entry of catalog.skins) {
    const isBuiltin = entry.origin === 'builtin'
    const hooksEntry = entry.manifest.facets?.client?.entry ?? null
    const report = verifySkinIntegrity(entry.dir, entry.manifest.id, {
      isBuiltin,
      hooksEntry,
    })
    details.push(report)
    if (report.status === 'valid') {
      validCount++
    } else {
      issuesCount++
    }
  }

  return {
    total: details.length,
    valid: validCount,
    issues: issuesCount,
    details,
  }
}

export interface RepairAllSummary extends SkinIntegritySummary {
  repaired: string[]
  repairFailed: Array<{ id: string; error: string }>
}

export async function repairSkin(
  skinId: string,
  options: {
    userDir?: string
    catalogCache?: Map<string, unknown>
    fetchImpl?: typeof fetch
    timeoutMs?: number
    localSourceDir?: string
  } = {},
): Promise<SkinRepairResult> {
  const userDir = options.userDir ?? userSkinsDir()
  const destDir = join(userDir, skinId)
  const res = await repairSkinFromMarket(destDir, skinId, {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    localSourceDir: options.localSourceDir,
  })
  if (res.ok) {
    const cache = options.catalogCache ?? DEFAULT_CATALOG_CACHE
    cache.clear()
  }
  return res
}

export async function verifyAndRepairAllSkins(
  catalogGetter: () => SkinCatalog,
  options: {
    userDir?: string
    catalogCache?: Map<string, unknown>
    fetchImpl?: typeof fetch
    timeoutMs?: number
    localSourceDir?: string
    autoRepair?: boolean
  } = {},
): Promise<RepairAllSummary> {
  const initialCatalog = catalogGetter()
  const initialSummary = verifyAllSkinsIntegrity(initialCatalog)

  if (options.autoRepair === false || initialSummary.issues === 0) {
    return {
      ...initialSummary,
      repaired: [],
      repairFailed: [],
    }
  }

  const repaired: string[] = []
  const repairFailed: Array<{ id: string; error: string }> = []

  for (const report of initialSummary.details) {
    if (report.status !== 'valid') {
      const skinEntry = findSkin(initialCatalog, report.id)
      if (skinEntry && skinEntry.origin === 'user') {
        const res = await repairSkin(report.id, options)
        if (res.ok) {
          repaired.push(report.id)
        } else {
          repairFailed.push({ id: report.id, error: res.error ?? 'unknown-error' })
        }
      }
    }
  }

  const freshCatalog = catalogGetter()
  const freshSummary = verifyAllSkinsIntegrity(freshCatalog)

  return {
    ...freshSummary,
    repaired,
    repairFailed,
  }
}
