// @vitest-environment jsdom


import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { transformSkinCss } from '../src/core/css-safety/transform.ts'

const SKIN_ID = 'furina'
const SCOPE = `html[data-dsh-skin="${SKIN_ID}"]`
const FRAME_RULE = '[class*="_frame"]'
const DIR = resolve(__dirname, '../skins/furina')
const PATCHES = readFileSync(resolve(DIR, 'patches.css'), 'utf8')
const SKIN = readFileSync(resolve(DIR, 'skin.css'), 'utf8')
const TRANSFORMED = transformSkinCss(PATCHES, { skinId: SKIN_ID, filename: 'patches.css' })

function block(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+$^{}()|[\]\\]/g, '\\$&')
  const match = new RegExp('^' + escaped + ' \\{', 'm').exec(css)
  expect(match, 'rule not found: ' + selector).not.toBeNull()
  const start = css.indexOf('{', match!.index)
  return css.slice(start + 1, css.indexOf('}', start))
}

describe('furina Windows frame transparency (#78)', () => {
  it('clears the whole-window frame the desktop shell paints opaque', () => {
    // Given the Windows shell paints --dsw-specific-sidebar-fill, alpha .902 in
    // When the skin's patch stylesheet is read
    // Then the frame is forced transparent, so the -2 illustration shows
    expect(block(PATCHES, FRAME_RULE)).toContain('background: transparent !important')
  })

  it('anchors on the hashed class suffix the host actually emits', () => {
    expect(PATCHES).toContain(FRAME_RULE)
  })

  it('touches paint only, never the frame geometry the host owns', () => {
    // Given the frame is the shell's own box
    // When the rule's declarations are read
    // Then nothing but the background is cleared: no height, no position, no
    const declarations = block(PATCHES, FRAME_RULE)
      .split(';')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    expect(declarations).toEqual(['background: transparent !important'])
  })

  it('keeps the sidebar fill the frame rule must not neutralize', () => {
    // Given the fix targets only the frame
    // When the token definitions are read
    // Then the sidebar token still holds its near-opaque value (the columns
    expect(SKIN).toContain('--dsw-specific-sidebar-fill: #f2f5fae6')
    expect(SKIN).toContain('--dsw-specific-sidebar-fill: #1d2539e6')
    expect(block(PATCHES, FRAME_RULE)).not.toContain('--dsw-specific-sidebar-fill')
  })
})

describe('furina frame fix as the skin-center serves it', () => {
  it('scopes the frame rule into a selector that can match the shell frame', () => {
    // Then the attribute selector survives the prefixing intact, so a hashed
    expect(TRANSFORMED.code).toContain(`${SCOPE} ${FRAME_RULE}`)
  })

  it('reports no fatal diagnostic for the added rule', () => {
    expect(TRANSFORMED.warnings.filter((w) => w.includes('_frame'))).toEqual([])
  })
})

const WINDOWS_SHELL = '<div data-dsh-skin-layer="background" '
  + 'style="position:absolute;inset:0;z-index:-2"></div>'
  + '<div id="root">'
  + '<div class="BynINW_frame">'
  + '<div class="sidebarCol"></div>'
  + '<div class="conversationCol"></div>'
  + '</div>'
  + '</div>'

function computedUnder(selector: string, hostCss: string): CSSStyleDeclaration {
  document.head.innerHTML = ''
  document.body.innerHTML = WINDOWS_SHELL
  document.documentElement.setAttribute('data-dsh-skin', SKIN_ID)
  document.body.setAttribute('data-ds-dark-theme', '')
  const host = document.createElement('style')
  host.textContent = hostCss
  document.head.append(host)
  const style = document.createElement('style')
  style.textContent = TRANSFORMED.code
  document.head.append(style)
  const element = document.body.querySelector(selector)
  expect(element, 'the fixture must mount ' + selector).not.toBeNull()
  return getComputedStyle(element as Element)
}

describe('furina under the Windows shell', () => {
  it('wins the cascade against the shell frame fill', () => {
    // Given the shell's own near-opaque frame background (the token this skin
    // When the frame's computed background-color is read
    // Then the skin's !important transparency wins, so the frame stops
    const shell = '.BynINW_frame { background: rgb(242, 245, 250); }'
    expect(computedUnder('.BynINW_frame', shell).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('leaves the sidebar element the token is used on untouched', () => {
    // Given the same shell and the sidebar column inside the frame
    // When the sidebar's computed background-color is read
    // Then it keeps the host's fill, because the fix targets the frame only
    const shell = '.BynINW_frame { background: rgb(242, 245, 250); }'
      + ' .sidebarCol { background: rgb(242, 245, 250); }'
    expect(computedUnder('.sidebarCol', shell).backgroundColor).toBe('rgb(242, 245, 250)')
  })

  it('leaves the illustration layer itself unpainted by the skin', () => {
    // Given the host's own -2 background layer
    // When its computed style is read
    // Then the skin declares no background for it: the artwork is the host's
    const shell = '.BynINW_frame { background: rgb(242, 245, 250); }'
    expect(computedUnder('[data-dsh-skin-layer="background"]', shell).backgroundColor)
      .toBe('rgba(0, 0, 0, 0)')
  })
})
