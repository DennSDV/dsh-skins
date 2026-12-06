
import type { IndexInjection } from '@deepseek-ai/dsh-host-webserver'
import { findSkin, loadSkinCatalog } from './skin-repo.ts'
import type { SkinCatalog } from './skin-repo.ts'
import { CLIENT_API_BASE } from './core/api-prefix.ts'
import { WALLPAPER_EXPECTED_ATTR } from './core/wallpaper-handoff.ts'
import { isDelegatedSkinId } from './core/delegated-skins.ts'

export interface SkinIndexTapDeps {
  readActiveId: () => string | null
  /**
 * True when a delegated wallpaper is predicted to render: the first screen must
 * omit both the skin stamp and stylesheet so a skin frame is never painted first.
 */
  readWallpaperOnStage?: () => boolean
  loadCatalog?: () => SkinCatalog
  warn?: (message: string) => void
}

const HTML_TAG = /<html(\s[^>]*)?>/i
const HEAD_CLOSE = /<\/head>/i
const SKIN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function stampHtmlAttribute(html: string, name: string, value: string): string {
  return html.replace(HTML_TAG, (match, attrs: string | undefined) => {
    const rest = attrs ?? ''
    const quoted = ` ${name}="${value}"`
    if (new RegExp(`\\s${name}=`).test(rest)) {
      return match.replace(new RegExp(`\\s${name}=("[^"]*"|'[^']*'|[^\\s>]+)`), quoted)
    }
    return `<html${rest}${quoted}>`
  })
}

export function stampWallpaperExpected(html: string): string {
  return stampHtmlAttribute(html, WALLPAPER_EXPECTED_ATTR, '')
}

export function stampSkinAttribute(html: string, skinId: string): string {
  return html.replace(HTML_TAG, (match, attrs: string | undefined) => {
    const rest = attrs ?? ''
    if (/\sdata-dsh-skin=/.test(rest)) {
      return match.replace(/\sdata-dsh-skin=("[^"]*"|'[^']*'|[^\s>]+)/, ` data-dsh-skin="${skinId}"`)
    }
    return `<html${rest} data-dsh-skin="${skinId}">`
  })
}

export function skinLinkTags(skinId: string, hasPatches: boolean): string {
  if (!SKIN_ID.test(skinId)) throw new TypeError(`invalid skin id: ${skinId}`)
  const base = `${CLIENT_API_BASE}/skins/${skinId}`
  const links = [
    `<link rel="stylesheet" href="${base}/stylesheet" data-dsh-skin-link="stylesheet">`,
  ]
  if (hasPatches) {
    links.push(`<link rel="stylesheet" href="${base}/patches" data-dsh-skin-link="patches">`)
  }
  return links.join('')
}

export function makeSkinIndexRows(deps: SkinIndexTapDeps): () => IndexInjection[] {
  const loadCatalog = deps.loadCatalog ?? (() => loadSkinCatalog())
  const warn = deps.warn ?? ((message: string) => console.warn(`[skin-center] ${message}`))
  const wallpaperOnStage = deps.readWallpaperOnStage ?? (() => false)
  const warned = new Set<string>()
  const warnOnce = (reason: string, message: string) => {
    if (warned.has(reason)) return
    warned.add(reason)
    warn(message)
  }

  return (): IndexInjection[] => {
    try {
      const active = deps.readActiveId()
      if (!active) return []
      if (isDelegatedSkinId(active)) return []
      if (wallpaperOnStage()) return []
      const entry = findSkin(loadCatalog(), active)
      if (!entry) {
        warnOnce(`missing:${active}`, `active skin "${active}" not in catalog; serving stock look`)
        return []
      }
      return [{
        kind: 'html',
        placement: 'head',
        html: skinLinkTags(active, entry.manifest.contributes.patches !== undefined),
      }]
    } catch (error) {
      warnOnce('row-error', `skin index rows failed closed: ${(error as Error)?.message ?? error}`)
      return []
    }
  }
}

export function makeSkinIndexTap(deps: SkinIndexTapDeps): (html: string) => string {
  const loadCatalog = deps.loadCatalog ?? (() => loadSkinCatalog())
  const warn = deps.warn ?? ((message: string) => console.warn(`[skin-center] ${message}`))
  const wallpaperOnStage = deps.readWallpaperOnStage ?? (() => false)
  const warned = new Set<string>()
  const warnOnce = (reason: string, message: string) => {
    if (warned.has(reason)) return
    warned.add(reason)
    warn(message)
  }

  return (html: string): string => {
    try {
      const active = deps.readActiveId()
      if (!active) return html
      if (isDelegatedSkinId(active)) return html
      if (wallpaperOnStage()) return stampWallpaperExpected(html)
      const catalog = loadCatalog()
      const entry = findSkin(catalog, active)
      if (!entry) {
        warnOnce(`missing:${active}`, `active skin "${active}" not in catalog; serving stock look`)
        return html
      }
      if (!HTML_TAG.test(html) || !HEAD_CLOSE.test(html)) {
        warnOnce('malformed-html', 'index.html has no <html>/</head> anchors; skipping skin injection')
        return html
      }
      const stamped = stampSkinAttribute(html, active)
      if (stamped.includes('data-dsh-skin-link=')) return stamped
      const links = skinLinkTags(active, entry.manifest.contributes.patches !== undefined)
      return stamped.replace(HEAD_CLOSE, `${links}</head>`)
    } catch (error) {
      warnOnce('tap-error', `skin index tap failed closed: ${(error as Error)?.message ?? error}`)
      return html
    }
  }
}
