
import type { IncomingMessage, ServerResponse } from 'node:http'

import { writeJson } from './http.ts'

function hasForeignOrigin(req: IncomingMessage, allowOpaque = false): boolean {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return false
  if (origin === 'null') return !allowOpaque
  const host = req.headers.host
  if (typeof host !== 'string' || host === '') return true
  try {
    return new URL(origin).host !== host
  } catch {
    return true
  }
}

function isSameOriginRequest(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string' && site === 'cross-site') return false
  return !hasForeignOrigin(req, false)
}

export function requireSameOrigin(req: IncomingMessage, res: ServerResponse): boolean {
  if (isSameOriginRequest(req)) return true
  writeJson(res, 403, { ok: false, error: 'cross-site-request-rejected' })
  return false
}

/**
 * The wallpaper iframes run with opaque origins, so every asset load they make
 * arrives cross-site. These token-gated, side-effect-free GETs therefore keep
 * only the foreign-origin check.
 */
export function requireContentOrigin(req: IncomingMessage, res: ServerResponse): boolean {
  if (hasForeignOrigin(req, true)) {
    writeJson(res, 403, { ok: false, error: 'cross-site-request-rejected' })
    return false
  }
  return true
}

export { readJsonBody } from './http.ts'

export { writeJson }
