
export interface DelegatedThemeState {
  live: boolean
  canYield: boolean
}

export interface DelegatedThemeMarkers {
  bodyAttr: string
  handoffAttr: string
}

export function delegatedThemeState(
  doc: Document,
  markers: DelegatedThemeMarkers,
): DelegatedThemeState {
  const body = doc.body
  if (body === null) return { live: false, canYield: false }
  return {
    live: body.hasAttribute(markers.bodyAttr),
    canYield: body.hasAttribute(markers.handoffAttr),
  }
}

export function watchDelegatedTheme(
  doc: Document,
  markers: DelegatedThemeMarkers,
  listener: (state: DelegatedThemeState) => void,
): () => void {
  let last: DelegatedThemeState | null = null
  let stopped = false

  const report = (): void => {
    if (stopped) return
    const next = delegatedThemeState(doc, markers)
    if (last !== null && next.live === last.live && next.canYield === last.canYield) return
    last = next
    listener(next)
  }

  try {
    last = delegatedThemeState(doc, markers)
    listener(last)
  } catch {
    last = { live: false, canYield: false }
  }

  const win = doc.defaultView
  if (win === null || typeof win.MutationObserver !== 'function') {
    return () => { stopped = true }
  }
  const observer = new win.MutationObserver(report)
  const target = doc.body ?? doc.documentElement
  if (target !== null) {
    observer.observe(target, {
      attributes: true,
      attributeFilter: [markers.bodyAttr, markers.handoffAttr],
    })
  }
  return () => {
    stopped = true
    observer.disconnect()
  }
}
