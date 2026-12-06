// @vitest-environment jsdom


import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { transformSkinCss } from '../src/core/css-safety/transform.ts'

const SKIN_ID = 'blue-fantasy'
const SCOPE = `html[data-dsh-skin="${SKIN_ID}"]`
const DIR = resolve(__dirname, '../skins/blue-fantasy')
const PATCHES = readFileSync(resolve(DIR, 'patches.css'), 'utf8')
const TRANSFORMED = transformSkinCss(PATCHES, { skinId: SKIN_ID, filename: 'patches.css' })

function block(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+$^{}()|[\]\\]/g, '\\$&')
  const match = new RegExp('^' + escaped + ' \\{', 'm').exec(css)
  expect(match, 'rule not found: ' + selector).not.toBeNull()
  const start = css.indexOf('{', match!.index)
  return css.slice(start + 1, css.indexOf('}', start))
}

describe('blue-fantasy Windows frame transparency (#1803)', () => {
  it('clears the whole-window frame the desktop shell paints opaque', () => {
    // Given the Windows shell paints --dsw-specific-sidebar-fill, fully opaque
    // When the skin's patch stylesheet is read
    // Then the frame is forced transparent, so the -2 illustration shows
    const declarations = block(PATCHES, '[class*="_frame"]')
    expect(declarations).toContain('background: transparent !important')
  })

  it('anchors on the hashed class suffix the host actually emits', () => {
    expect(PATCHES).toContain('[class*="_frame"]')
  })

  it('keeps the scrim-tracking sidebar fill the frame rule must not neutralize', () => {
    // Given the fix targets only the frame
    // When the token definitions are read
    // Then the sidebar token still rides the scrim (the slider keeps working
    const skin = readFileSync(resolve(DIR, 'skin.css'), 'utf8')
    expect(skin).toContain('--dsw-specific-sidebar-fill: rgba(242, 245, 250, calc(1 - var(--dsw-skin-scrim, 0) * .5))')
    expect(skin).toContain('--dsw-specific-sidebar-fill: rgba(29, 37, 57, calc(1 - var(--dsw-skin-scrim, 0) * .45))')
    expect(block(PATCHES, '[class*="_frame"]')).not.toContain('--dsw-specific-sidebar-fill')
  })
})

describe('blue-fantasy frame fix as the skin-center serves it', () => {
  it('scopes the frame rule into a selector that can match the shell frame', () => {
    // Then the attribute selector survives the prefixing intact, unquoted-value
    expect(TRANSFORMED.code).toContain(`${SCOPE} [class*="_frame"]`)
  })

  it('reports no scoping or whitelist diagnostics for the added rule', () => {
    expect(TRANSFORMED.warnings.filter((w) => w.includes('_frame'))).toEqual([])
  })
})

const WINDOWS_SHELL = '<div class="BynINW_frame">'
  + '<div class="sidebarCol"></div>'
  + '<div data-dsh-skin-layer="background" style="position:absolute;inset:0;z-index:-2"></div>'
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

describe('blue-fantasy under the Windows shell', () => {
  it('wins the cascade against the shell frame fill at scrim 0', () => {
    // Given the shell's own opaque frame background, a normal declaration
    // When the frame's computed background-color is read
    // Then the skin's !important transparency wins, so the frame stops
    const shell = '.BynINW_frame { background: rgb(29, 37, 57); }'
    expect(computedUnder('.BynINW_frame', shell).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('leaves the sidebar element the token is used on untouched', () => {
    // Given the same shell and the sidebar column inside the frame
    // When the sidebar's computed background-color is read
    // Then it keeps the host's fill, because the fix targets the frame only
    const shell = '.BynINW_frame { background: rgb(29, 37, 57); }'
      + ' .sidebarCol { background: rgb(29, 37, 57); }'
    expect(computedUnder('.sidebarCol', shell).backgroundColor).toBe('rgb(29, 37, 57)')
  })
})
