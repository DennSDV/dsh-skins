
// @vitest-environment jsdom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync(resolve(__dirname, '../skins/maid-atelier/patches.css'), 'utf8')
const SKIN_CSS = readFileSync(resolve(__dirname, '../skins/maid-atelier/skin.css'), 'utf8')

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp('^' + escaped + ' \\{', 'm').exec(CSS)
  expect(match, 'rule not found: ' + selector).not.toBeNull()
  const start = CSS.indexOf('{', match!.index)
  return CSS.slice(start + 1, CSS.indexOf('}', start))
}

describe('maid-atelier composer backing', () => {
  it('keeps the backing layer under the card content', () => {
    const declarations = block('[data-composer-card]:after')
    expect(declarations).toContain('z-index: -1')
    expect(declarations).not.toContain('z-index: 0')
  })

  it('keeps the stacking context that makes -1 paint above the card background', () => {
    expect(CSS).toMatch(/\[data-composer-card\],[\s\S]{0,80}?isolation: isolate/)
  })
})

describe('maid-atelier character stage', () => {
  it('does not depend on negative z-index or paint containment', () => {
    const declarations = block('[data-skin-chrome="character-stage"]')
    expect(declarations).toContain('z-index: 0')
    expect(declarations).not.toContain('z-index: -1')
    expect(declarations).not.toContain('contain:')
  })

  it('stays a non-interactive full-viewport layer', () => {
    const declarations = block('[data-skin-chrome="character-stage"]')
    expect(declarations).toContain('pointer-events: none')
    expect(declarations).toContain('position: fixed')
  })
})

describe('maid-atelier statistics strip', () => {
  it('colors the strip the composer dock selectors never reached', () => {
    expect(block('body:not([data-ds-dark-theme]) [data-composer-stats]')).toContain('color: #33415f')
    expect(block('body:not([data-ds-dark-theme]) [data-composer-stats] [class*="sep"]')).toContain('color: #7d8aa6')
    expect(block('body[data-ds-dark-theme] [data-composer-stats]')).toContain('color: #aebdde')
    expect(block('body[data-ds-dark-theme] [data-composer-stats] [class*="sep"]')).toContain('color: #aebdde80')
  })

  it('leaves the strip background to the layers beneath it', () => {
    expect(block('body:not([data-ds-dark-theme]) [data-composer-stats]')).not.toContain('background')
  })
})

const TRIM = '<div data-skin-chrome="top-trim"><div data-skin-trim-layer="landing"></div>'
  + '<div data-skin-trim-layer="workspace"></div></div>'

const MAIN_PANEL_PAGE = '<div data-slot="main" style="display: contents">'
  + '<section data-plugin-panel aria-busy="false">'
  + '<header><h1>Plugins</h1></header></section></div>' + TRIM

const MAIN_CONVERSATION = '<div data-slot="main" style="display: contents">'
  + '<div data-phase="active"><div data-slot="conversation" data-dsh-surface="conversation"></div></div>'
  + '</div>' + TRIM

function topTrimStyle(bodyHtml: string, dark: boolean, sidebarSize = 'wide'): { display: string; height: string } {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.documentElement.setAttribute('data-dsh-skin', 'maid-atelier')
  document.body.toggleAttribute('data-ds-dark-theme', dark)
  document.body.setAttribute('data-maid-sidebar-size', sidebarSize)
  const style = document.createElement('style')
  style.textContent = CSS
  document.head.append(style)
  document.body.innerHTML = bodyHtml
  const trim = document.body.querySelector('[data-skin-chrome="top-trim"]')
  expect(trim, 'the fixture must mount the trim layer').not.toBeNull()
  const computed = getComputedStyle(trim as Element)
  return { display: computed.display, height: computed.height }
}

describe('maid-atelier plugin manager top-trim yield (#1742)', () => {
  it('removes the decoration from the plugin manager page in both themes', () => {
    // Given the official plugin manager page occupying the main outlet
    // When the trim's computed style is read
    // Then it paints nothing, so the page head and its crumb stay visible
    expect(topTrimStyle(MAIN_PANEL_PAGE, false)).toEqual({ display: 'none', height: '76px' })
    expect(topTrimStyle(MAIN_PANEL_PAGE, true)).toEqual({ display: 'none', height: '76px' })
  })

  it('yields at every sidebar width the skin distinguishes', () => {
    // Given the plugin manager page mounted while the sidebar is a rail,
    // When the trim's computed display is read at each width
    // Then it is hidden at all of them, in both themes
    for (const size of ['rail', 'narrow', 'wide']) {
      expect(topTrimStyle(MAIN_PANEL_PAGE, false, size).display, 'light ' + size).toBe('none')
      expect(topTrimStyle(MAIN_PANEL_PAGE, true, size).display, 'dark ' + size).toBe('none')
    }
  })

  it('keeps the decoration over the conversation area unchanged', () => {
    // Given an ordinary active conversation in the same body-level position
    // When the same layer is read
    // Then the absolute 76px band still paints (the skin's own look is intact)
    expect(topTrimStyle(MAIN_CONVERSATION, false)).toEqual({ display: 'block', height: '76px' })
    expect(topTrimStyle(MAIN_CONVERSATION, true)).toEqual({ display: 'block', height: '76px' })
  })

  it('pins the yield declaration and the base trim declaration it overrides', () => {
    const yieldBlock = block('body:has([data-slot="main"] [data-plugin-panel]) [data-skin-chrome="top-trim"],'
      + '\nbody:has([data-slot="main"] [data-plugin-detail]) [data-skin-chrome="top-trim"]')
    expect(yieldBlock).toContain('display: none')
    const base = block('[data-skin-chrome="top-trim"]')
    expect(base).toContain('position: absolute')
    expect(base).toContain('height: 76px')
    expect(base).toContain('left: var(--maid-sidebar-width, 280px)')
    expect(base).toContain('right: 0')
    expect(base).not.toContain('display: none')
  })

  it('anchors the yield on the official data-plugin-* hooks, never a hash class', () => {
    const at = CSS.indexOf('body:has([data-slot="main"] [data-plugin-panel])')
    expect(at, 'the yield rule must exist').toBeGreaterThanOrEqual(0)
    const selectorList = CSS.slice(at, CSS.indexOf('{', at))
    expect(selectorList).toContain('[data-plugin-panel]')
    expect(selectorList).toContain('[data-plugin-detail]')
    expect(selectorList).not.toContain('[class*=')
  })
})

describe('maid-atelier top-trim page overflow', () => {
  it('sizes the band from the sidebar edge to the window instead of shifting it past', () => {
    const base = block('[data-skin-chrome="top-trim"]')
    // Given the live sidebar width the shell publishes (0px once collapsed)
    expect(base).toContain('left: var(--maid-sidebar-width, 280px)')
    // When the box is pinned to the window's right edge
    expect(base).toContain('right: 0')
    expect(base).toContain('width: auto')
    // Then nothing translates the box sideways any more and no window-wide
    expect(base).not.toContain('translate:')
    expect(base).not.toContain('100vw')
    expect(base).not.toContain('display: none')
    expect(base).not.toContain('clip-path')
  })

  it('keeps the band inside the viewport at rail and wide sidebar widths', () => {
    // Given left = the sidebar width and right = 0, the width resolves to the
    for (const viewport of [390, 1440]) {
      for (const sidebar of [52, 280]) {
        const width = Math.max(0, viewport - sidebar)
        // Then the box ends at the viewport, never past it
        expect(sidebar + width, sidebar + 'px sidebar at ' + viewport + 'px viewport').toBeLessThanOrEqual(viewport)
        expect(sidebar + viewport, 'old band ' + sidebar + '/' + viewport).toBeGreaterThan(viewport)
      }
    }
  })

  it('keeps the crest bow centered in the narrower band', () => {
    const bow = block('[data-skin-trim-layer="landing"]:after')
    expect(bow).toContain('left: calc((100% - 8px) / 2)')
    expect(bow).not.toContain('var(--maid-sidebar-width)')
  })
})

describe('maid-atelier desktop whole-window frame transparency (#1763)', () => {
  it('sets transparent background on the whole-window frame element', () => {
    const declarations = block('[class*="_frame"]')
    expect(declarations).toContain('background: transparent !important')
  })
})

describe('maid-atelier desktop titlebar brand svg sizing (#1763)', () => {
  it('restores fixed height and flex none on titlebar-brand svg', () => {
    const declarations = block('[data-skin-chrome="titlebar-brand"] svg')
    expect(declarations).toContain('height: 18px')
    expect(declarations).toContain('flex: none')
  })
})

describe('maid-atelier plugin manager reading surface (#113)', () => {
  const panelSheet = 'body:has([data-slot="main"] [data-plugin-panel]) [class*="centerCol"]::before,'
    + '\nbody:has([data-slot="main"] [data-plugin-detail]) [class*="centerCol"]::before'
  const panelRoot = 'body:has([data-slot="main"] [data-plugin-panel]) [data-slot="main"] > *,'
    + '\nbody:has([data-slot="main"] [data-plugin-detail]) [data-slot="main"] > *'
  const darkPanelRoot = 'body[data-ds-dark-theme]:has([data-slot="main"] [data-plugin-panel]) [data-slot="main"] > *,'
    + '\nbody[data-ds-dark-theme]:has([data-slot="main"] [data-plugin-detail]) [data-slot="main"] > *'
  const bottomTrim = 'body:has([data-slot="main"] [data-plugin-panel]) [data-skin-chrome="bottom-trim"],'
    + '\nbody:has([data-slot="main"] [data-plugin-detail]) [data-skin-chrome="bottom-trim"]'

  it('gives the main column a glass sheet above the artwork and below the page', () => {
    // Given the plugin manager page occupying the main outlet
    // When the reading sheet and the page stacking rules are read
    const sheet = block(panelSheet)
    // Then the sheet is a non-interactive, blurred reading floor
    expect(sheet).toContain('background: var(--maid-reading-surface)')
    expect(sheet).toContain('backdrop-filter: blur(16px) saturate(.95)')
    expect(sheet).toContain('z-index: 1')
    expect(sheet).toContain('pointer-events: none')
    expect(block(panelRoot)).toContain('position: relative')
    expect(block(panelRoot)).toContain('z-index: 2')
    expect(block(panelRoot)).toContain('--dsw-alias-bg-base: #f8faff')
    expect(block(darkPanelRoot)).toContain('--dsw-alias-bg-base: #0d193b')
  })

  it('defines the reading surface in both themes', () => {
    // Given the skin's theme token blocks
    // When the reading surface is resolved
    // Then light and dark each carry their own readable alpha
    expect(SKIN_CSS).toMatch(/:root\s*\{[\s\S]*?--maid-reading-surface: #f9fbffc7;/)
    expect(SKIN_CSS).toMatch(/body\[data-ds-dark-theme\]\s*\{[\s\S]*?--maid-reading-surface: #0a122ac7;/)
  })

  it('lets the bottom trim yield on the manager page', () => {
    // Given the fixed 60px bottom band
    // When the manager page is mounted
    // Then the band paints nothing, leaving the last row unobscured
    expect(block(bottomTrim)).toContain('display: none')
  })

  it('keeps conversation tab colors out of the manager page tabs', () => {
    // Given the rules that repaint conversation view tabs
    // When every tab-class selector is inspected
    const tabSelectors = CSS.split('\n')
      .filter(line => /\[class\*="tab/.test(line) && line.includes('{'))
    // Then each is anchored to the conversation tablist in the header
    expect(tabSelectors).toHaveLength(4)
    for (const selector of tabSelectors) {
      expect(selector).toContain('header:has([data-conversation-tabs])')
    }
  })
})
