
import { WALLPAPER_EXPECTED_ATTR } from '../../core/wallpaper-handoff.ts'

export const EXTERNAL_WE_ACTIVE_ATTR = 'data-we-wallpaper'

export const EXTERNAL_WE_ACTIVE_TARGET = 'body'

export function externalWallpaperEngineActive(doc: Document): boolean {
  return doc.body?.hasAttribute(EXTERNAL_WE_ACTIVE_ATTR) === true
}

export function externalWallpaperPredicted(doc: Document): boolean {
  return doc.documentElement?.hasAttribute(WALLPAPER_EXPECTED_ATTR) === true
}

export function releasePrediction(doc: Document): void {
  doc.documentElement?.removeAttribute(WALLPAPER_EXPECTED_ATTR)
}

export function watchExternalWallpaperEngine(
  doc: Document,
  listener: (active: boolean) => void,
): () => void {
  let last = false
  let stopped = false

  const read = (): boolean => externalWallpaperEngineActive(doc)

  const report = (): void => {
    if (stopped) return
    const next = read()
    if (next === last) return
    last = next
    listener(next)
  }

  try {
    last = read()
    listener(last)
  } catch {
  }

  const win = doc.defaultView
  if (win === null || typeof win.MutationObserver !== 'function') {
    return () => { stopped = true }
  }
  const observer = new win.MutationObserver(report)
  observer.observe(doc.body ?? doc.documentElement, {
    attributes: true,
    attributeFilter: [EXTERNAL_WE_ACTIVE_ATTR],
  })
  return () => {
    stopped = true
    observer.disconnect()
  }
}
