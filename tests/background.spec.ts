// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import type { SkinBackgroundConfig } from '../src/core/background.ts'
import {
  BackgroundController,
  BUBBLE_ALPHA_VAR,
  BUBBLE_BLUR_VAR,
  SCRIM_VAR,
  INPUT_CARD_BLUR_VAR,
} from '../src/client/background.ts'

function rig(initial: SkinBackgroundConfig | null = null): {
  controller: BackgroundController
  writes: SkinBackgroundConfig[]
} {
  const writes: SkinBackgroundConfig[] = []
  const controller = new BackgroundController(initial, (next) => { writes.push(next) })
  return { controller, writes }
}

function blurElement(): HTMLElement | null {
  const element = document.body.querySelector<HTMLElement>('div[aria-hidden="true"]')
  return element?.style.position === 'fixed' ? element : null
}

async function flush(): Promise<void> {
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}

function addConversationRow(): void {
  const pane = document.createElement('div')
  pane.setAttribute('data-pane', 'conversation')
  const row = document.createElement('div')
  row.className = 'somehash_userRow'
  pane.appendChild(row)
  document.body.appendChild(pane)
}

function addOfficialConversationRow(): void {
  const row = document.createElement('div')
  row.setAttribute('data-chat-anchor-key', 'turn-1')
  document.body.appendChild(row)
}

function removeConversationRow(): void {
  document.body.querySelectorAll('[data-pane="conversation"]').forEach(node => node.remove())
  document.body.querySelectorAll('[data-chat-anchor-key]').forEach(node => node.remove())
}

describe('BackgroundController', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    document.body.removeAttribute('data-we-wallpaper')
  })

  it('defaults: no blur element and the occlusion var is still set', () => {
    const { controller } = rig()
    expect(blurElement()).toBeNull()
    expect(document.body.style.getPropertyValue(SCRIM_VAR)).toBe('0')
    controller.dispose()
  })

  it('setBlurEmpty(6) creates a fixed element and persists the whole snapshot', () => {
    const { controller, writes } = rig()
    controller.setBlurEmpty(6)
    const element = blurElement()
    expect(element).not.toBeNull()
    expect(element!.style.backdropFilter).toContain('blur(6px)')
    expect(element!.style.pointerEvents).toBe('none')
    expect(writes).toHaveLength(1)
    expect(writes[0].backgroundBlurEmpty).toBe(6)
    controller.dispose()
  })

  it('switches blur strength between empty and content states', async () => {
    const { controller } = rig({ backgroundBlurEmpty: 2, backgroundBlurContent: 10 })
    expect(blurElement()!.style.backdropFilter).toContain('blur(2px)')
    addConversationRow()
    await flush()
    expect(blurElement()!.style.backdropFilter).toContain('blur(10px)')
    removeConversationRow()
    await flush()
    expect(blurElement()!.style.backdropFilter).toContain('blur(2px)')
    controller.dispose()
  })

  it('detects official shell message rows without the compat data-pane shim', async () => {
    const { controller } = rig({ backgroundBlurEmpty: 2, backgroundBlurContent: 10 })
    expect(blurElement()!.style.backdropFilter).toContain('blur(2px)')
    addOfficialConversationRow()
    await flush()
    expect(blurElement()!.style.backdropFilter).toContain('blur(10px)')
    controller.dispose()
  })

  it('removes the element when the active value becomes 0, and dispose leaves nothing', () => {
    const { controller } = rig({ backgroundBlurEmpty: 4 })
    expect(blurElement()).not.toBeNull()
    controller.setBlurEmpty(0)
    expect(blurElement()).toBeNull()
    controller.dispose()
    addConversationRow()
    expect(blurElement()).toBeNull()
  })

  it('clamps setBlurEmpty(99) to 20', () => {
    const { controller, writes } = rig()
    controller.setBlurEmpty(99)
    expect(controller.blurEmpty()).toBe(20)
    expect(blurElement()!.style.backdropFilter).toContain('blur(20px)')
    expect(writes[0].backgroundBlurEmpty).toBe(20)
    controller.dispose()
  })

  it('absent blur fields behave as 0 while occlusion reads its own field', () => {
    const { controller } = rig({ backgroundOpacity: 42 })
    expect(controller.blurEmpty()).toBe(0)
    expect(controller.blurContent()).toBe(0)
    expect(blurElement()).toBeNull()
    expect(document.body.style.getPropertyValue(SCRIM_VAR)).toBe('0.42')
    controller.dispose()
  })

  it('disabled config (enabled=false) applies no scrim var and no blur element even with nonzero values', () => {
    const { controller } = rig({ enabled: false, backgroundOpacity: 60, backgroundBlurEmpty: 8 })
    expect(controller.enabled()).toBe(false)
    expect(document.body.style.getPropertyValue(SCRIM_VAR)).toBe('')
    expect(blurElement()).toBeNull()
    controller.dispose()
  })

  it('the delegated wallpaper plugin suppresses the blur layer while it renders (issue #39)', () => {
    // Given the external plugin is rendering a wallpaper
    document.body.setAttribute('data-we-wallpaper', '')
    const { controller } = rig({ backgroundBlurEmpty: 6 })

    // When a nonzero blur is applied
    controller.setBlurEmpty(10)

    // Then the skin side's blur layer stays off: that plugin paints its own
    expect(blurElement()).toBeNull()

    // When the wallpaper stops
    document.body.removeAttribute('data-we-wallpaper')
    controller.setBlurEmpty(10)

    // Then the layer is allowed again
    expect(blurElement()).not.toBeNull()
    expect(blurElement()!.style.backdropFilter).toContain('blur(10px)')
    controller.dispose()
  })

  it('setEnabled(true) restores occlusion application and persists', () => {
    const { controller, writes } = rig({ enabled: false, backgroundOpacity: 60 })
    expect(document.body.style.getPropertyValue(SCRIM_VAR)).toBe('')
    controller.setEnabled(true)
    expect(controller.enabled()).toBe(true)
    expect(document.body.style.getPropertyValue(SCRIM_VAR)).toBe('0.6')
    expect(writes).toHaveLength(1)
    expect(writes[0].enabled).toBe(true)
    expect(writes[0].backgroundOpacity).toBe(60)
    controller.dispose()
  })

  it('applies, persists, and cleans up input-card blur', () => {
    const { controller, writes } = rig({ inputCardBlur: 6 })
    expect(controller.inputCardBlur()).toBe(6)
    expect(document.body.style.getPropertyValue(INPUT_CARD_BLUR_VAR)).toBe('6px')
    controller.setInputCardBlur(99)
    expect(controller.inputCardBlur()).toBe(20)
    expect(writes[0].inputCardBlur).toBe(20)
    controller.dispose()
    expect(document.body.style.getPropertyValue(INPUT_CARD_BLUR_VAR)).toBe('')
  })

  it('applies, persists, and cleans up message bubble opacity', () => {
    const { controller, writes } = rig({ bubbleOpacity: 35 })
    expect(controller.bubbleOpacity()).toBe(35)
    expect(document.body.style.getPropertyValue(BUBBLE_ALPHA_VAR)).toBe('0.35')
    controller.setBubbleOpacity(105)
    expect(controller.bubbleOpacity()).toBe(100)
    expect(document.body.style.getPropertyValue(BUBBLE_ALPHA_VAR)).toBe('1')
    expect(writes[0].bubbleOpacity).toBe(100)
    controller.dispose()
    expect(document.body.style.getPropertyValue(BUBBLE_ALPHA_VAR)).toBe('')
  })

  it('applies, persists, and cleans up message bubble blur', () => {
    const { controller, writes } = rig({ bubbleBlur: 6 })
    expect(controller.bubbleBlur()).toBe(6)
    expect(document.body.style.getPropertyValue(BUBBLE_BLUR_VAR)).toBe('6px')
    controller.setBubbleBlur(99)
    expect(controller.bubbleBlur()).toBe(20)
    expect(document.body.style.getPropertyValue(BUBBLE_BLUR_VAR)).toBe('20px')
    expect(writes[0].bubbleBlur).toBe(20)
    controller.dispose()
    expect(document.body.style.getPropertyValue(BUBBLE_BLUR_VAR)).toBe('')
  })

  it('setEnabled(false) persists the master switch', () => {
    const { controller, writes } = rig()
    controller.setEnabled(false)
    expect(controller.enabled()).toBe(false)
    expect(writes[0].enabled).toBe(false)
    controller.dispose()
  })

  it('init() replaces every value without persisting (issue #996 backfill)', () => {
    const { controller, writes } = rig({ backgroundOpacity: 10 })
    expect(controller.opacity()).toBe(10)
    controller.init({ backgroundOpacity: 100, backgroundBlurEmpty: 4, backgroundBlurContent: 5 })
    expect(controller.opacity()).toBe(100)
    expect(controller.blurEmpty()).toBe(4)
    expect(controller.blurContent()).toBe(5)
    expect(controller.inputCardBlur()).toBe(10)
    expect(controller.bubbleOpacity()).toBe(50)
    expect(controller.bubbleBlur()).toBe(10)
    expect(document.body.style.getPropertyValue(SCRIM_VAR)).toBe('1')
    expect(writes).toHaveLength(0)
    controller.dispose()
  })

  it('init(null) resets to defaults', () => {
    const { controller } = rig({ backgroundOpacity: 80, backgroundBlurEmpty: 6 })
    controller.init(null)
    expect(controller.opacity()).toBe(0)
    expect(controller.blurEmpty()).toBe(0)
    expect(blurElement()).toBeNull()
    controller.dispose()
  })

  it('snapshot() carries every field so one POST replaces the section', () => {
    const { controller } = rig({ backgroundOpacity: 30, backgroundBlurEmpty: 2 })
    expect(controller.snapshot()).toEqual({
      enabled: true,
      backgroundOpacity: 30,
      backgroundBlurEmpty: 2,
      backgroundBlurContent: 0,
      inputCardBlur: 10,
      bubbleOpacity: 50,
      bubbleBlur: 10,
    })
    controller.dispose()
  })
})
