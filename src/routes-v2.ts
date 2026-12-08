
import { closeSync, createReadStream, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, extname, join } from 'node:path'

import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'

import { writeJson, requireSameOrigin } from './http-utils.ts'
import { fetchMarketVersions, planVersionRows } from './bulk.ts'
import { readJsonBody } from './http.ts'
import { defaultActiveStatePath, readActiveState, writeActiveState } from './active-state.ts'
import { sanitizeSkinBackground, type SkinBackgroundConfig } from './core/background.ts'
import { SkinCssOverloadedError, SkinCssSafetyError } from './core/css-safety/errors.ts'
import { defaultSkinCssTransform } from './core/css-safety/host-transform.ts'
import type { SkinCssTransformOptions, SkinCssTransformResult } from './core/css-safety/types.ts'
import { canServeSkinHooks, findSkin, loadSkinCatalog, repairSkin, resolveInsideSkin, shippedSkinIds, uninstallUserSkin, verifyAllSkinsIntegrity, verifyAndRepairAllSkins } from './skin-repo.ts'
import { MARKET_PROVENANCE_FILENAME } from './provenance.ts'
import { detectExternalWallpaperEngine, type ExternalWallpaperReport } from './external-wallpaper.ts'
import { delegatedSkinRows, findDelegatedSkin, type DelegatedSkinRow } from './core/delegated-skins.ts'
import type { SkinCatalog, SkinCatalogEntry } from './skin-repo.ts'
import { SKIN_CENTER_V2_PREFIX } from './core/api-prefix.ts'

export { SKIN_CENTER_V2_PREFIX }

export type SkinCenterWebRoute = WebRoute & { auth: 'anonymous' }

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
}

export interface RoutesV2Deps {
  loadCatalog?: () => SkinCatalog
  shippedSkinIds?: () => Set<string>
  activeStatePath?: string
  userDir?: string
  now?: () => number
  fetchImpl?: typeof fetch
  localSourceDir?: string
  detectExternalWallpaper?: () => ExternalWallpaperReport
  listDelegatedSkins?: () => DelegatedSkinRow[]
  transformCss?: (css: string, options: SkinCssTransformOptions) => Promise<SkinCssTransformResult>
}

function selectionResolves(catalog: SkinCatalog, id: string): boolean {
  return findDelegatedSkin(id) !== null || findSkin(catalog, id) !== null
}

function sendCss(res: ServerResponse, status: number, code: string): void {
  res.writeHead(status, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-store' })
  res.end(code)
}

interface CachedStylesheet {
  readonly mtimeMs: number
  readonly size: number
  readonly skinId: string
  readonly deriveFallbacks: boolean
  readonly code: string
}

const STYLESHEET_CACHE_MAX = 64

function getCachedStylesheet(
  cache: Map<string, CachedStylesheet>,
  key: string,
  mtimeMs: number,
  size: number,
  skinId: string,
  deriveFallbacks: boolean,
): string | undefined {
  const hit = cache.get(key)
  if (
    hit === undefined
    || hit.mtimeMs !== mtimeMs
    || hit.size !== size
    || hit.skinId !== skinId
    || hit.deriveFallbacks !== deriveFallbacks
  ) {
    return undefined
  }
  cache.delete(key)
  cache.set(key, hit)
  return hit.code
}

function setCachedStylesheet(cache: Map<string, CachedStylesheet>, key: string, entry: CachedStylesheet): void {
  if (cache.has(key)) cache.delete(key)
  else if (cache.size >= STYLESHEET_CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, entry)
}

async function serveStylesheet(
  res: ServerResponse,
  entry: SkinCatalogEntry,
  relPath: string,
  filename: string,
  transformCss: (css: string, options: SkinCssTransformOptions) => Promise<SkinCssTransformResult>,
  cache?: Map<string, CachedStylesheet>,
): Promise<void> {
  const abs = resolveInsideSkin(entry, relPath)
  if (!abs) {
    writeJson(res, 404, { ok: false, error: 'stylesheet-not-found' })
    return
  }
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(abs)
    if (!stat.isFile()) {
      writeJson(res, 404, { ok: false, error: 'stylesheet-not-found' })
      return
    }
  } catch {
    writeJson(res, 404, { ok: false, error: 'stylesheet-not-found' })
    return
  }
  const skinId = entry.manifest.id
  const deriveFallbacks = filename === 'skin.css'
  const cacheKey = `${abs}\0${skinId}\0${filename}`
  if (cache !== undefined) {
    const cached = getCachedStylesheet(cache, cacheKey, stat.mtimeMs, stat.size, skinId, deriveFallbacks)
    if (cached !== undefined) {
      sendCss(res, 200, cached)
      return
    }
  }
  try {
    const { code } = await transformCss(readFileSync(abs, 'utf8'), {
      skinId,
      filename,
      deriveFallbacks,
    })
    if (cache !== undefined) {
      setCachedStylesheet(cache, cacheKey, { mtimeMs: stat.mtimeMs, size: stat.size, skinId, deriveFallbacks, code })
    }
    sendCss(res, 200, code)
  } catch (error) {
    if (error instanceof SkinCssSafetyError) {
      writeJson(res, 422, { ok: false, error: 'css-whitelist-violation', violations: error.violations })
      return
    }
    if (error instanceof SkinCssOverloadedError) {
      writeJson(res, 503, { ok: false, error: 'css-transform-overloaded', detail: (error as Error)?.message ?? String(error) })
      return
    }
    writeJson(res, 500, { ok: false, error: 'css-transform-failed', detail: (error as Error)?.message ?? String(error) })
  }
}

function ifNoneMatchMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false
  const target = etag.replace(/^W\//, '')
  return header.split(',').some((candidate) => {
    const trimmed = candidate.trim()
    return trimmed === '*' || trimmed === etag || trimmed.replace(/^W\//, '') === target
  })
}

function readSliceSync(abs: string, start: number, end: number): Buffer {
  const length = end - start + 1
  if (length <= 0) return Buffer.alloc(0)
  const buf = Buffer.allocUnsafe(length)
  const fd = openSync(abs, 'r')
  try {
    let offset = 0
    while (offset < length) {
      const read = readSync(fd, buf, offset, length - offset, start + offset)
      if (read === 0) return buf.subarray(0, offset)
      offset += read
    }
    return buf
  } finally {
    closeSync(fd)
  }
}

function sendFileRange(res: ServerResponse, abs: string, start: number, end: number): Promise<void> {
  if (end < start) {
    res.end()
    return Promise.resolve()
  }
  const streamable = typeof (res as { write?: unknown }).write === 'function'
    && typeof (res as { on?: unknown }).on === 'function'
    && typeof (res as { once?: unknown }).once === 'function'
    && typeof (res as { emit?: unknown }).emit === 'function'
  if (!streamable) {
    res.end(readSliceSync(abs, start, end))
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    const stream = createReadStream(abs, { start, end })
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      res.off?.('close', onClose)
      res.off?.('error', onClose)
      resolve()
    }
    const onClose = (): void => {
      if (!stream.destroyed) stream.destroy()
      done()
    }
    stream.on('error', () => {
      if (!res.writableEnded) res.destroy()
      done()
    })
    stream.on('close', done)
    res.on('close', onClose)
    res.on('error', onClose)
    stream.pipe(res)
  })
}

async function serveAsset(req: IncomingMessage, res: ServerResponse, entry: SkinCatalogEntry, relPath: string): Promise<void> {
  const abs = resolveInsideSkin(entry, relPath)
  if (!abs) {
    writeJson(res, 404, { ok: false, error: 'asset-not-found' })
    return
  }
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(abs)
    if (!stat.isFile()) {
      writeJson(res, 404, { ok: false, error: 'asset-not-found' })
      return
    }
  } catch {
    writeJson(res, 404, { ok: false, error: 'asset-not-found' })
    return
  }
  const etag = `W/"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`
  if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, { etag, 'cache-control': 'no-cache' })
    res.end()
    return
  }
  const mime = MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream'
  const size = stat.size
  const headers = { 'content-type': mime, 'cache-control': 'no-cache', etag, 'accept-ranges': 'bytes' }
  const range = req.headers.range
  if (range !== undefined) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    let start = match?.[1] ? Number(match[1]) : 0
    let end = match?.[2] ? Number(match[2]) : size - 1
    if (match && !match[1] && match[2]) {
      start = Math.max(0, size - Number(match[2]))
      end = size - 1
    }
    if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end || size === 0) {
      res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` })
      res.end()
      return
    }
    end = Math.min(end, size - 1)
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    await sendFileRange(res, abs, start, end)
    return
  }
  res.writeHead(200, { ...headers, 'content-length': size })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  await sendFileRange(res, abs, 0, size - 1)
}

export function makeSkinCenterV2Routes(deps: RoutesV2Deps = {}): SkinCenterWebRoute[] {
  const loadCatalog = deps.loadCatalog ?? (() => loadSkinCatalog())
  const transformCss = deps.transformCss ?? defaultSkinCssTransform
  const stylesheetCache = deps.transformCss === undefined ? new Map<string, CachedStylesheet>() : undefined
  const activeStatePath = deps.activeStatePath ?? defaultActiveStatePath()
  const shippedSet = (deps.shippedSkinIds ?? shippedSkinIds)()

  const listDelegatedSkins = deps.listDelegatedSkins ?? (() => delegatedSkinRows())

  const delegatedCatalogRows = (): Array<Record<string, unknown>> => listDelegatedSkins().map((row) => ({
    origin: 'delegated',
    warnings: row.descriptorMatches === false
      ? ['delegated-descriptor-mismatch']
      : [],
    manifest: {
      id: row.descriptor.id,
      name: row.descriptor.name,
      nameEn: row.descriptor.nameEn,
      tagline: row.descriptor.tagline,
      descriptionKey: row.descriptor.descriptionKey,
      accent: row.descriptor.accent,
      delegated: {
        package: row.descriptor.package,
        repository: row.descriptor.repository,
        installCommand: row.descriptor.installCommand,
        bodyAttr: row.descriptor.bodyAttr,
        handoffAttr: row.descriptor.handoffAttr,
        wiringId: row.descriptor.wiringId,
        installed: row.installed,
        signals: row.signals,
        descriptorMatches: row.descriptorMatches,
      },
    },
  }))

  const catalogHandler: WebRoute['handler'] = (_req, res) => {
    const catalog = loadCatalog()
    writeJson(res, 200, {
      ok: true,
      capturedAt: catalog.capturedAt,
      skins: [
        ...catalog.skins
          .filter((s) => s.origin === 'user' || shippedSet.has(s.manifest.id))
          .map((s) => ({
            origin: s.origin,
            warnings: s.warnings,
            manifest: s.manifest,
            channel: s.origin === 'user'
              ? (existsSync(join(s.dir, MARKET_PROVENANCE_FILENAME)) ? 'market' : 'unknown')
              : 'npm',
          })),
        ...delegatedCatalogRows(),
      ],
      diagnostics: catalog.diagnostics,
    })
  }

  const versionsHandler: WebRoute['handler'] = async (_req, res) => {
    const catalog = loadCatalog()
    const { versions, error } = await fetchMarketVersions({ fetchImpl: deps.fetchImpl })
    if (error !== null) {
      writeJson(res, 200, { ok: false, error, rows: [] })
      return
    }
    const rows = planVersionRows(catalog, versions)
    writeJson(res, 200, {
      ok: true,
      rows,
      outdated: rows.filter((row) => row.outdated).length,
      total: rows.length,
    })
  }

  const detectExternalWallpaper = deps.detectExternalWallpaper ?? (() => detectExternalWallpaperEngine())
  const externalWallpaperHandler: WebRoute['handler'] = (_req, res) => {
    const report = detectExternalWallpaper()
    writeJson(res, 200, { ok: true, ...report })
  }

  const verifyHandler: WebRoute['handler'] = async (req, res) => {
    if (!requireSameOrigin(req, res)) return
    if (req.method !== 'POST') {
      writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      return
    }
    let body: { autoRepair?: boolean } | null = null
    try {
      body = (await readJsonBody(req, { maxBytes: 16 * 1024 })) as { autoRepair?: boolean } | null
    } catch {
      body = null
    }
    const autoRepair = body?.autoRepair !== false
    const result = await verifyAndRepairAllSkins(loadCatalog, {
      userDir: deps.userDir,
      fetchImpl: deps.fetchImpl,
      localSourceDir: deps.localSourceDir,
      autoRepair,
    })
    writeJson(res, 200, { ok: true, ...result })
  }

  const skinPrefix = `${SKIN_CENTER_V2_PREFIX}/skins/`

  const skinsHandler: WebRoute['handler'] = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const rest = url.pathname.slice(skinPrefix.length)
    const [id, ...tail] = rest.split('/')
    const sub = tail.join('/')
    const catalog = loadCatalog()
    const entry = id ? findSkin(catalog, id) : null

    if (sub === 'uninstall') {
      if (!requireSameOrigin(req, res)) return
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      if (!entry) {
        writeJson(res, 404, { ok: false, error: 'skin-not-found' })
        return
      }
      if (entry.origin === 'builtin') {
        writeJson(res, 400, { ok: false, error: 'cannot-uninstall-builtin' })
        return
      }
      const userDir = deps.userDir ?? (entry.dir ? dirname(entry.dir) : undefined)
      const uninstallRes = uninstallUserSkin(id, { userDir })
      if (!uninstallRes.ok) {
        const status = uninstallRes.error === 'skin-not-found' ? 404 : 500
        writeJson(res, status, { ok: false, error: uninstallRes.error, detail: uninstallRes.detail })
        return
      }
      const currentActive = readActiveState(activeStatePath).active
      if (currentActive === id) {
        writeActiveState(activeStatePath, { active: null })
      }
      writeJson(res, 200, { ok: true, id })
      return
    }

    if (sub === 'repair') {
      if (!requireSameOrigin(req, res)) return
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      if (!entry) {
        writeJson(res, 404, { ok: false, error: 'skin-not-found' })
        return
      }
      if (entry.origin === 'builtin') {
        writeJson(res, 400, { ok: false, error: 'cannot-repair-builtin' })
        return
      }
      const userDir = deps.userDir ?? (entry.dir ? dirname(entry.dir) : undefined)
      const repairRes = await repairSkin(id, {
        userDir,
        fetchImpl: deps.fetchImpl,
        localSourceDir: deps.localSourceDir,
      })
      writeJson(res, repairRes.ok ? 200 : 500, repairRes)
      return
    }

    if (!entry) {
      writeJson(res, 404, { ok: false, error: 'skin-not-found' })
      return
    }
    if (sub === 'stylesheet') {
      await serveStylesheet(res, entry, entry.manifest.contributes.stylesheet, 'skin.css', transformCss, stylesheetCache)
      return
    }
    if (sub === 'patches') {
      const patches = entry.manifest.contributes.patches
      if (!patches) {
        writeJson(res, 404, { ok: false, error: 'no-patches' })
        return
      }
      await serveStylesheet(res, entry, patches, 'patches.css', transformCss, stylesheetCache)
      return
    }
    if (sub === 'hooks.mjs') {
      const facet = entry.manifest.facets?.client
      if (!facet) {
        writeJson(res, 404, { ok: false, error: 'no-hooks' })
        return
      }
      if (!canServeSkinHooks(entry)) {
        writeJson(res, 403, { ok: false, error: 'hooks-require-review', origin: entry.origin })
        return
      }
      const abs = resolveInsideSkin(entry, facet.entry)
      if (!abs || !existsSync(abs)) {
        writeJson(res, 404, { ok: false, error: 'hooks-not-found' })
        return
      }
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
      res.end(readFileSync(abs))
      return
    }
    if (sub.startsWith('assets/') || sub.startsWith('preview/')) {
      await serveAsset(req, res, entry, sub)
      return
    }
    writeJson(res, 404, { ok: false, error: 'unknown-skin-resource' })
  }

  const activeGetHandler: WebRoute['handler'] = (_req, res) => {
    const state = readActiveState(activeStatePath)
    const catalog = loadCatalog()
    const effectiveActive = state.active !== null && !selectionResolves(catalog, state.active)
      ? null
      : state.active
    writeJson(res, 200, { ok: true, active: effectiveActive, background: state.background })
  }

  const activePostHandler: WebRoute['handler'] = async (req, res) => {
    if (!requireSameOrigin(req, res)) return
    let body: unknown
    try {
      body = await readJsonBody(req, { maxBytes: 16 * 1024 })
    } catch {
      writeJson(res, 400, { ok: false, error: 'invalid-body' })
      return
    }
    if (body === null) {
      writeJson(res, 400, { ok: false, error: 'invalid-body' })
      return
    }
    const hasActive = typeof body === 'object' && body !== null && 'active' in body
    const hasBackground = typeof body === 'object' && body !== null && 'background' in body
    if (!hasActive && !hasBackground) {
      writeJson(res, 400, { ok: false, error: 'nothing-to-update' })
      return
    }
    const active = (body as { active?: unknown }).active
    if (hasActive && active !== null && typeof active !== 'string') {
      writeJson(res, 400, { ok: false, error: 'active-must-be-string-or-null' })
      return
    }
    if (typeof active === 'string' && !selectionResolves(loadCatalog(), active)) {
      writeJson(res, 404, { ok: false, error: 'skin-not-found' })
      return
    }
    const update: { active?: string | null; background?: SkinBackgroundConfig | null } = {}
    if (hasActive) update.active = active as string | null
    if (hasBackground) {
      const background = sanitizeSkinBackground((body as { background?: unknown }).background)
      if (background === null) {
        writeJson(res, 400, { ok: false, error: 'invalid-background' })
        return
      }
      update.background = background
    }
    writeActiveState(activeStatePath, update)
    const state = readActiveState(activeStatePath)
    writeJson(res, 200, { ok: true, active: state.active, background: state.background })
  }

  return [
    { kind: 'exact', path: `${SKIN_CENTER_V2_PREFIX}/catalog`, auth: 'anonymous', handler: catalogHandler },
    { kind: 'exact', path: `${SKIN_CENTER_V2_PREFIX}/external-wallpaper`, auth: 'anonymous', handler: externalWallpaperHandler },
    { kind: 'exact', path: `${SKIN_CENTER_V2_PREFIX}/verify`, auth: 'anonymous', handler: verifyHandler },
    { kind: 'exact', path: `${SKIN_CENTER_V2_PREFIX}/skins/versions`, auth: 'anonymous', handler: versionsHandler },
    { kind: 'prefix', path: skinPrefix.replace(/\/$/, ''), auth: 'anonymous', handler: skinsHandler },
    { kind: 'exact', path: `${SKIN_CENTER_V2_PREFIX}/active`, auth: 'anonymous', handler: (req, res) => {
      if (req.method === 'GET') return activeGetHandler(req, res)
      if (req.method === 'POST') return activePostHandler(req, res)
      writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
    } },
  ]
}
