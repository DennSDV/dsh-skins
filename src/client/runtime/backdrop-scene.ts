
export const BACKDROP_ACTIVE_ATTR = 'data-dsh-backdrop-active'

export const SCENE_NEUTRALIZER_ATTR = 'data-dsh-scene-neutralizer'

export const COMPOSER_FROST_ATTR = 'data-dsh-composer-frost'

const COMPOSER_FROST_Z_INDEX = '-1'

export const CONVERSATION_CONTENT_ATTR = 'data-dsh-conversation-content'

const ACTIVE_CONVERSATION_CONTENT_SELECTOR = [
  '[data-conversation-scroll] [data-chat-anchor-key]',
  '[data-conversation-scroll] [class*="_userRow"]',
  '[data-conversation-scroll] [class*="_compactionRow"]',
  '[data-conversation-scroll] [class*="_contextRow"]',
  '[data-conversation-scroll] [class*="_turnErrorRow"]',
].join(', ')

export type BackdropSource = 'skin' | 'wallpaper'

const frostSuppressed = new WeakSet<Document>()

export function setComposerFrostSuppressed(doc: Document, suppressed: boolean): void {
  if (suppressed) frostSuppressed.add(doc)
  else frostSuppressed.delete(doc)
  syncComposerFrost(doc)
}

export const INPUT_FROST_BLUR_PX = 10

const sourceSets = new WeakMap<Document, Set<BackdropSource>>()
const contentObservers = new WeakMap<Document, MutationObserver>()
const contentFrames = new WeakMap<Document, number>()

function applyMarker(el: Element | null, attr: string, active: boolean): void {
  if (el === null) return
  if (active) {
    if (el.getAttribute(attr) !== 'true') el.setAttribute(attr, 'true')
    return
  }
  if (el.hasAttribute(attr)) el.removeAttribute(attr)
}

export function setSceneBackdropActive(doc: Document, source: BackdropSource, active: boolean): void {
  let sources = sourceSets.get(doc)
  if (sources === undefined) {
    sources = new Set()
    sourceSets.set(doc, sources)
  }
  if (active) sources.add(source)
  else sources.delete(source)
  syncMarker(doc, sources)
}

function syncMarker(doc: Document, sources: Set<BackdropSource>): void {
  const active = sources.size > 0
  applyMarker(doc.body, BACKDROP_ACTIVE_ATTR, active)
  applyMarker(doc.documentElement, BACKDROP_ACTIVE_ATTR, active)
  if (active) {
    ensureSceneNeutralizer(doc)
    startContentObserver(doc)
  } else {
    stopContentObserver(doc)
  }
  syncComposerFrost(doc)
}

function updateConversationContent(doc: Document): void {
  const has = doc.body !== null && doc.body.querySelector(ACTIVE_CONVERSATION_CONTENT_SELECTOR) !== null
  applyMarker(doc.body, CONVERSATION_CONTENT_ATTR, has)
  applyMarker(doc.documentElement, CONVERSATION_CONTENT_ATTR, has)
  syncComposerFrost(doc)
}

function scheduleConversationContent(doc: Document): void {
  if (contentFrames.has(doc)) return
  const win = doc.defaultView
  if (win === null || typeof win.requestAnimationFrame !== 'function') {
    updateConversationContent(doc)
    return
  }
  contentFrames.set(doc, win.requestAnimationFrame(() => {
    contentFrames.delete(doc)
    if (!contentObservers.has(doc)) return
    updateConversationContent(doc)
  }))
}

function startContentObserver(doc: Document): void {
  if (contentObservers.has(doc)) return
  updateConversationContent(doc)
  const win = doc.defaultView
  if (win === null || typeof win.MutationObserver !== 'function') return
  const observer = new win.MutationObserver(() => scheduleConversationContent(doc))
  observer.observe(doc.body ?? doc.documentElement, { childList: true, subtree: true })
  contentObservers.set(doc, observer)
}

function stopContentObserver(doc: Document): void {
  const frame = contentFrames.get(doc)
  if (frame !== undefined) {
    const win = doc.defaultView
    if (win !== null && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(frame)
    contentFrames.delete(doc)
  }
  const observer = contentObservers.get(doc)
  if (observer !== undefined) {
    observer.disconnect()
    contentObservers.delete(doc)
  }
  applyMarker(doc.body, CONVERSATION_CONTENT_ATTR, false)
  applyMarker(doc.documentElement, CONVERSATION_CONTENT_ATTR, false)
  syncComposerFrost(doc)
}

export function ensureSceneNeutralizer(doc: Document): void {
  if (doc.head === null) return
  if (doc.head.querySelector(`style[${SCENE_NEUTRALIZER_ATTR}]`) !== null) return
  const style = doc.createElement('style')
  style.setAttribute(SCENE_NEUTRALIZER_ATTR, '')
  style.textContent = `
    html[data-dsh-backdrop-active] [data-composer-seat],
    html[data-dsh-backdrop-active] [data-composer-seat]::before {
      background: none !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    html[data-dsh-backdrop-active][data-dsh-conversation-content] [${COMPOSER_FROST_ATTR}] {
      backdrop-filter: blur(var(--dsh-input-card-blur, ${INPUT_FROST_BLUR_PX}px)) !important;
      -webkit-backdrop-filter: blur(var(--dsh-input-card-blur, ${INPUT_FROST_BLUR_PX}px)) !important;
    }
  `
  doc.head.appendChild(style)
}

interface FrostFollower {
  el: HTMLElement
  resizeObserver: ResizeObserver | null
  observed: Element | null
  onResize: (() => void) | null
  frame: number | null
  applied: string
}

const frostFollowers = new WeakMap<Document, FrostFollower>()

function composerCardOf(doc: Document): HTMLElement | null {
  return doc.body === null ? null : doc.body.querySelector<HTMLElement>('[data-composer-card]')
}

function syncFrostFollower(doc: Document): void {
  const follower = frostFollowers.get(doc)
  if (follower === undefined) return
  const card = composerCardOf(doc)
  if (card === null) return
  if (follower.observed !== card) {
    if (follower.observed !== null) follower.resizeObserver?.unobserve(follower.observed)
    follower.observed = card
    follower.resizeObserver?.observe(card)
    follower.applied = ''
  }
  const rect = card.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const radius = doc.defaultView?.getComputedStyle(card).borderRadius ?? ''
  const box = [rect.top, rect.left, rect.width, rect.height, radius]
    .map((value) => typeof value === 'number' ? Math.round(value) : value)
    .join('|')
  if (box === follower.applied) return
  follower.applied = box
  const style = follower.el.style
  style.top = `${Math.round(rect.top)}px`
  style.left = `${Math.round(rect.left)}px`
  style.width = `${Math.round(rect.width)}px`
  style.height = `${Math.round(rect.height)}px`
  style.borderRadius = radius
}

function scheduleFrostSync(doc: Document): void {
  const follower = frostFollowers.get(doc)
  if (follower === undefined || follower.frame !== null) return
  const win = doc.defaultView
  if (win === null || typeof win.requestAnimationFrame !== 'function') {
    syncFrostFollower(doc)
    return
  }
  follower.frame = win.requestAnimationFrame(() => {
    follower.frame = null
    if (!frostFollowers.has(doc)) return
    syncFrostFollower(doc)
  })
}

function startFrostFollower(doc: Document): void {
  if (frostFollowers.has(doc) || doc.body === null) return
  const el = doc.createElement('div')
  el.setAttribute(COMPOSER_FROST_ATTR, '')
  el.setAttribute('aria-hidden', 'true')
  const style = el.style
  style.position = 'fixed'
  style.pointerEvents = 'none'
  style.zIndex = COMPOSER_FROST_Z_INDEX
  style.borderRadius = 'inherit'
  const follower: FrostFollower = { el, resizeObserver: null, observed: null, onResize: null, frame: null, applied: '' }
  doc.body.appendChild(el)
  frostFollowers.set(doc, follower)
  const win = doc.defaultView
  if (win !== null && typeof win.ResizeObserver === 'function') {
    follower.resizeObserver = new win.ResizeObserver(() => scheduleFrostSync(doc))
  }
  if (win !== null && typeof win.addEventListener === 'function') {
    follower.onResize = () => scheduleFrostSync(doc)
    win.addEventListener('resize', follower.onResize)
  }
  syncFrostFollower(doc)
}

function stopFrostFollower(doc: Document): void {
  const follower = frostFollowers.get(doc)
  if (follower === undefined) return
  frostFollowers.delete(doc)
  const win = doc.defaultView
  if (follower.frame !== null && win !== null && typeof win.cancelAnimationFrame === 'function') {
    win.cancelAnimationFrame(follower.frame)
    follower.frame = null
  }
  follower.resizeObserver?.disconnect()
  follower.resizeObserver = null
  if (follower.onResize !== null) {
    win?.removeEventListener('resize', follower.onResize)
    follower.onResize = null
  }
  follower.el.remove()
}

export function syncComposerFrost(doc: Document): void {
  const wanted = doc.body !== null && doc.body.hasAttribute(BACKDROP_ACTIVE_ATTR)
    && doc.body.hasAttribute(CONVERSATION_CONTENT_ATTR)
  if (!wanted || frostSuppressed.has(doc)) {
    stopFrostFollower(doc)
    return
  }
  startFrostFollower(doc)
}
