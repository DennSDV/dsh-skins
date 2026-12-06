import {
  resolveSkinBackground,
  SKIN_BACKGROUND_DEFAULTS,
  type SkinBackgroundConfig,
} from '../core/background.ts'

export const SKIN_BACKGROUND_NS = 'skin-background'

export const OPACITY_FIELD = 'backgroundOpacity'

export const BLUR_EMPTY_FIELD = 'backgroundBlurEmpty'

export const BLUR_CONTENT_FIELD = 'backgroundBlurContent'

export const INPUT_CARD_BLUR_FIELD = 'inputCardBlur'

export const SCRIM_VAR = '--dsw-skin-scrim'

export const BUBBLE_OPACITY_FIELD = 'bubbleOpacity'

export const BUBBLE_ALPHA_VAR = '--dsh-skin-bubble-alpha'

export const BUBBLE_BLUR_FIELD = 'bubbleBlur'

export const BUBBLE_BLUR_VAR = '--dsh-skin-bubble-blur'

export const INPUT_CARD_BLUR_VAR = '--dsh-input-card-blur'

export const DEFAULT_OPACITY = SKIN_BACKGROUND_DEFAULTS.backgroundOpacity

export const DEFAULT_BUBBLE_OPACITY = SKIN_BACKGROUND_DEFAULTS.bubbleOpacity

export const DEFAULT_BUBBLE_BLUR = SKIN_BACKGROUND_DEFAULTS.bubbleBlur

export const DEFAULT_BLUR = SKIN_BACKGROUND_DEFAULTS.backgroundBlurEmpty

export interface SkinBackgroundHandle {
  enabled(): boolean
  setEnabled(value: boolean): void
  opacity(): number
  blurEmpty(): number
  blurContent(): number
  inputCardBlur(): number
  bubbleOpacity(): number
  bubbleBlur(): number
  subscribe(listener: () => void): () => void
  set(opacity: number): void
  setBlurEmpty(value: number): void
  setBlurContent(value: number): void
  setInputCardBlur(value: number): void
  setBubbleOpacity(value: number): void
  setBubbleBlur(value: number): void
  dispose(): void
}

const CONVERSATION_CONTENT_SELECTOR = [
  '[data-chat-anchor-key]',
  '[data-pane="conversation"] [class*="_userRow"]',
  '[data-pane="conversation"] [class*="_compactionRow"]',
  '[data-pane="conversation"] [class*="_contextRow"]',
  '[data-pane="conversation"] [class*="_turnErrorRow"]',
].join(', ')

export class BackgroundController implements SkinBackgroundHandle {
  private enabledValue = SKIN_BACKGROUND_DEFAULTS.enabled
  private opacityValue = SKIN_BACKGROUND_DEFAULTS.backgroundOpacity
  private blurEmptyValue = SKIN_BACKGROUND_DEFAULTS.backgroundBlurEmpty
  private blurContentValue = SKIN_BACKGROUND_DEFAULTS.backgroundBlurContent
  private inputCardBlurValue = SKIN_BACKGROUND_DEFAULTS.inputCardBlur
  private bubbleOpacityValue = SKIN_BACKGROUND_DEFAULTS.bubbleOpacity
  private bubbleBlurValue = SKIN_BACKGROUND_DEFAULTS.bubbleBlur
  private readonly listeners = new Set<() => void>()
  private readonly persist: (next: SkinBackgroundConfig) => void
  private blurElement: HTMLDivElement | null = null
  private appliedBlur: number | null = null
  private observer: MutationObserver | null = null
  private rafId: number | null = null
  private disposed = false

  constructor(initial: SkinBackgroundConfig | null, persist: (next: SkinBackgroundConfig) => void) {
    this.persist = persist
    if (initial !== null) this.assign(initial)
    this.applyOcclusion()
    this.applyInputCardBlur()
    this.applyBubbleOpacity()
    this.applyBubbleBlur()
    this.syncBlur()
  }

  init(next: SkinBackgroundConfig | null): void {
    if (this.disposed) return
    this.assign(next ?? {})
    this.applyOcclusion()
    this.applyInputCardBlur()
    this.applyBubbleOpacity()
    this.applyBubbleBlur()
    this.syncBlur()
    this.publish()
  }

  snapshot(): SkinBackgroundConfig {
    return {
      enabled: this.enabledValue,
      backgroundOpacity: this.opacityValue,
      backgroundBlurEmpty: this.blurEmptyValue,
      backgroundBlurContent: this.blurContentValue,
      inputCardBlur: this.inputCardBlurValue,
      bubbleOpacity: this.bubbleOpacityValue,
      bubbleBlur: this.bubbleBlurValue,
    }
  }

  enabled = (): boolean => this.enabledValue

  setEnabled(value: boolean): void {
    this.enabledValue = value
    this.applyOcclusion()
    this.applyInputCardBlur()
    this.applyBubbleOpacity()
    this.applyBubbleBlur()
    this.syncBlur()
    this.publish()
    this.persist(this.snapshot())
  }

  opacity = (): number => this.opacityValue

  blurEmpty = (): number => this.blurEmptyValue

  blurContent = (): number => this.blurContentValue

  inputCardBlur = (): number => this.inputCardBlurValue

  bubbleOpacity = (): number => this.bubbleOpacityValue

  bubbleBlur = (): number => this.bubbleBlurValue

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  set(opacity: number): void {
    this.opacityValue = this.clampPercent(opacity)
    this.applyOcclusion()
    this.publish()
    this.persist(this.snapshot())
  }

  setBlurEmpty(value: number): void {
    this.blurEmptyValue = this.clampBlur(value)
    this.ensureObserver()
    this.syncBlur()
    this.publish()
    this.persist(this.snapshot())
  }

  setBlurContent(value: number): void {
    this.blurContentValue = this.clampBlur(value)
    this.ensureObserver()
    this.syncBlur()
    this.publish()
    this.persist(this.snapshot())
  }

  setInputCardBlur(value: number): void {
    this.inputCardBlurValue = this.clampBlur(value)
    this.applyInputCardBlur()
    this.publish()
    this.persist(this.snapshot())
  }

  setBubbleOpacity(value: number): void {
    this.bubbleOpacityValue = this.clampPercent(value)
    this.applyBubbleOpacity()
    this.publish()
    this.persist(this.snapshot())
  }

  setBubbleBlur(value: number): void {
    this.bubbleBlurValue = this.clampBlur(value)
    this.applyBubbleBlur()
    this.publish()
    this.persist(this.snapshot())
  }

  dispose(): void {
    this.disposed = true
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.removeBlurElement()
    document.body.style.removeProperty(INPUT_CARD_BLUR_VAR)
    document.body.style.removeProperty(BUBBLE_ALPHA_VAR)
    document.body.style.removeProperty(BUBBLE_BLUR_VAR)
    if (this.observer !== null) {
      this.observer.disconnect()
      this.observer = null
    }
  }

  private assign(config: SkinBackgroundConfig): void {
    const resolved = resolveSkinBackground(config)
    this.enabledValue = resolved.enabled
    this.opacityValue = resolved.backgroundOpacity
    this.blurEmptyValue = resolved.backgroundBlurEmpty
    this.blurContentValue = resolved.backgroundBlurContent
    this.inputCardBlurValue = resolved.inputCardBlur
    this.bubbleOpacityValue = resolved.bubbleOpacity
    this.bubbleBlurValue = resolved.bubbleBlur
  }

  private clampBlur(value: number): number {
    return Math.max(0, Math.min(20, Math.round(value)))
  }

  private clampPercent(value: number): number {
    return Math.max(0, Math.min(100, Math.round(value)))
  }

  private applyInputCardBlur(): void {
    if (!this.enabledValue) {
      document.body.style.removeProperty(INPUT_CARD_BLUR_VAR)
      return
    }
    document.body.style.setProperty(INPUT_CARD_BLUR_VAR, this.inputCardBlurValue + 'px')
  }

  private applyBubbleOpacity(): void {
    if (!this.enabledValue) {
      document.body.style.removeProperty(BUBBLE_ALPHA_VAR)
      return
    }
    document.body.style.setProperty(BUBBLE_ALPHA_VAR, String(this.bubbleOpacityValue / 100))
  }

  private applyBubbleBlur(): void {
    if (!this.enabledValue) {
      document.body.style.removeProperty(BUBBLE_BLUR_VAR)
      return
    }
    document.body.style.setProperty(BUBBLE_BLUR_VAR, this.bubbleBlurValue + 'px')
  }

  private applyOcclusion(): void {
    if (!this.enabledValue) {
      document.body.style.removeProperty(SCRIM_VAR)
      return
    }
    document.body.style.setProperty(SCRIM_VAR, String(this.opacityValue / 100))
  }

  private syncBlur(): void {
    if (this.disposed) return
    if (this.hasExternalWallpaper()) {
      this.removeBlurElement()
      return
    }
    if (!this.enabledValue) {
      this.removeBlurElement()
      return
    }
    this.ensureObserver()
    const active = this.hasConversationContent() ? this.blurContentValue : this.blurEmptyValue
    if (active > 0) this.ensureBlurElement(active)
    else this.removeBlurElement()
  }

  private hasConversationContent(): boolean {
    return document.querySelector(CONVERSATION_CONTENT_SELECTOR) !== null
  }

  private hasExternalWallpaper(): boolean {
    return document.body?.hasAttribute('data-we-wallpaper') === true
  }

  private ensureBlurElement(active: number): void {
    if (this.blurElement === null) {
      const element = document.createElement('div')
      element.style.position = 'fixed'
      element.style.inset = '0'
      element.style.zIndex = '-1'
      element.style.pointerEvents = 'none'
      element.setAttribute('aria-hidden', 'true')
      this.blurElement = element
      document.body.appendChild(element)
      this.appliedBlur = null
    }
    if (this.appliedBlur === active) return
    this.appliedBlur = active
    const blur = 'blur(' + active + 'px)'
    this.blurElement.style.backdropFilter = blur
    this.blurElement.style.setProperty('-webkit-backdrop-filter', blur)
  }

  private removeBlurElement(): void {
    if (this.blurElement === null) return
    this.blurElement.remove()
    this.blurElement = null
    this.appliedBlur = null
  }

  private ensureObserver(): void {
    if (this.disposed || this.observer !== null) return
    if (this.blurEmptyValue <= 0 && this.blurContentValue <= 0) return
    this.observer = new MutationObserver(() => this.scheduleRecheck())
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-we-wallpaper'],
    })
  }

  private scheduleRecheck(): void {
    if (this.disposed || this.rafId !== null) return
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null
      if (this.disposed) return
      this.syncBlur()
    })
  }

  private publish(): void {
    for (const listener of this.listeners) listener()
  }
}
