
import { MARKET_PROVENANCE_SOURCE } from './provenance.ts'
import type { SkinCatalog } from './skin-repo.ts'

export const MARKET_SKINS_MANIFEST_URL = `${MARKET_PROVENANCE_SOURCE}/manifest/skins.json`

const DEFAULT_TIMEOUT_MS = 15_000

export interface SkinVersionRow {
  id: string
  origin: 'builtin' | 'user'
  installed: string | null
  latest: string | null
  outdated: boolean
}

export interface MarketVersions {
  versions: Map<string, string>
  error: string | null
}

export interface FetchMarketVersionsOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export function compareVersions(a: string, b: string): number {
  const left = a.split('.')
  const right = b.split('.')
  const length = Math.max(left.length, right.length, 3)
  for (let index = 0; index < length; index++) {
    const l = Number.parseInt(left[index] ?? '0', 10)
    const r = Number.parseInt(right[index] ?? '0', 10)
    const lv = Number.isNaN(l) ? 0 : l
    const rv = Number.isNaN(r) ? 0 : r
    if (lv !== rv) return lv < rv ? -1 : 1
  }
  return 0
}

export async function fetchMarketVersions(
  options: FetchMarketVersionsOptions = {},
): Promise<MarketVersions> {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let payload: unknown
  try {
    const res = await fetchImpl(MARKET_SKINS_MANIFEST_URL, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) {
      return { versions: new Map(), error: `manifest-fetch-failed: ${res.status}` }
    }
    payload = await res.json()
  } catch (error) {
    return { versions: new Map(), error: `manifest-fetch-failed: ${(error as Error)?.message ?? 'network'}` }
  }
  if (typeof payload !== 'object' || payload === null) {
    return { versions: new Map(), error: 'manifest-malformed' }
  }
  const items = (payload as { items?: unknown }).items
  if (!Array.isArray(items)) {
    return { versions: new Map(), error: 'manifest-malformed' }
  }
  const versions = new Map<string, string>()
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as { id?: unknown; version?: unknown }
    if (typeof record.id !== 'string' || record.id === '') continue
    if (typeof record.version !== 'string' || record.version === '') continue
    if (!versions.has(record.id)) versions.set(record.id, record.version)
  }
  return { versions, error: null }
}

export function planVersionRows(catalog: SkinCatalog, versions: Map<string, string>): SkinVersionRow[] {
  return catalog.skins.map((entry) => {
    const id = entry.manifest.id
    const installed = entry.manifest.version
    const latest = versions.get(id) ?? null
    return {
      id,
      origin: entry.origin,
      installed,
      latest,
      outdated: entry.origin === 'user' && latest !== null && compareVersions(installed, latest) < 0,
    }
  })
}

export function outdatedIds(rows: readonly SkinVersionRow[]): string[] {
  return rows.filter((row) => row.outdated).map((row) => row.id)
}
