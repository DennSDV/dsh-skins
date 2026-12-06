
export const DECORATION_LAYER_NAMES = [
  'background',
  'ambient',
  'top',
  'bottom',
  'sidebar',
  'foreground',
] as const

export type DecorationLayerName = (typeof DECORATION_LAYER_NAMES)[number]

export type DecorationLayers = Record<DecorationLayerName, HTMLElement>

const LAYER_ATTR = 'data-dsh-skin-layer'

const LAYER_STYLE: Record<DecorationLayerName, string> = {
  background: 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:-2;pointer-events:none;will-change:transform;',
  ambient: 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:30;pointer-events:none;',
  top: 'position:fixed;top:0;left:0;right:0;z-index:40;pointer-events:none;',
  bottom: 'position:fixed;bottom:0;left:0;right:0;z-index:40;pointer-events:none;',
  sidebar: 'position:fixed;top:0;bottom:0;left:0;z-index:40;pointer-events:none;',
  foreground: 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:41;pointer-events:none;',
}

function ensureOne(doc: Document, name: DecorationLayerName): HTMLElement {
  const existing = doc.querySelector<HTMLElement>(`[${LAYER_ATTR}="${name}"]`)
  if (existing) {
    existing.style.cssText = LAYER_STYLE[name]
    return existing
  }
  const el = doc.createElement('div')
  el.setAttribute(LAYER_ATTR, name)
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText = LAYER_STYLE[name]
  doc.body.appendChild(el)
  return el
}

export function ensureDecorationLayers(doc: Document): DecorationLayers {
  return {
    background: ensureOne(doc, 'background'),
    ambient: ensureOne(doc, 'ambient'),
    top: ensureOne(doc, 'top'),
    bottom: ensureOne(doc, 'bottom'),
    sidebar: ensureOne(doc, 'sidebar'),
    foreground: ensureOne(doc, 'foreground'),
  }
}

export function setLayerContent(
  layer: HTMLElement,
  nodes: Iterable<Node>,
): () => void {
  const added = [...nodes]
  for (const node of added) layer.appendChild(node)
  let done = false
  return () => {
    if (done) return
    done = true
    for (const node of added) node.parentNode?.removeChild(node)
  }
}

export function clearLayer(layer: HTMLElement): void {
  while (layer.firstChild) layer.removeChild(layer.firstChild)
}

export function buildBackgroundMedia(
  doc: Document,
  layer: { type: 'image' | 'video'; src: string; scrim?: string },
  assetBase: string,
): HTMLElement[] {
  const nodes: HTMLElement[] = []
  const fullBleed = 'position:absolute;top:0;right:0;bottom:0;left:0;width:100%;height:100%;object-fit:cover;'
  if (layer.type === 'image') {
    const img = doc.createElement('img')
    img.src = `${assetBase}/${layer.src}`
    img.alt = ''
    img.setAttribute('aria-hidden', 'true')
    img.style.cssText = fullBleed
    nodes.push(img)
  } else {
    const video = doc.createElement('video')
    video.src = `${assetBase}/${layer.src}`
    video.muted = true
    video.loop = true
    video.autoplay = true
    video.playsInline = true
    video.setAttribute('aria-hidden', 'true')
    video.style.cssText = fullBleed
    nodes.push(video)
  }
  if (layer.scrim) {
    const scrim = doc.createElement('div')
    scrim.setAttribute('aria-hidden', 'true')
    scrim.style.cssText = `position:absolute;inset:0;background:${layer.scrim};`
    nodes.push(scrim)
  }
  return nodes
}
