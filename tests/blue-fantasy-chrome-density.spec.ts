import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const DIR = resolve(__dirname, '../skins/blue-fantasy')
const SKIN = readFileSync(resolve(DIR, 'skin.css'), 'utf8')
const PATCHES = readFileSync(resolve(DIR, 'patches.css'), 'utf8')

function chromeSection(): string {
  const start = PATCHES.indexOf('/* --- chrome: the top bar and the right sidebar')
  const end = PATCHES.indexOf('/* --- tool-call rows', start)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return PATCHES.slice(start, end)
}

const CHROME = chromeSection().replace(/\/\*[\s\S]*?\*\//g, '')

describe('blue-fantasy chrome density (issue #1579)', () => {
  it('defines the left pane fill as a scrim-tracking token', () => {
    expect(SKIN).toContain('--dsw-specific-sidebar-fill: rgba(242, 245, 250, calc(1 - var(--dsw-skin-scrim, 0) * .5))')
    expect(SKIN).toContain('--dsw-specific-sidebar-fill: rgba(29, 37, 57, calc(1 - var(--dsw-skin-scrim, 0) * .45))')
  })

  it('gives the top bar and right sidebar the same scrim-tracking token', () => {
    const fills = CHROME.match(/background: var\(--dsw-specific-sidebar-fill\);/g) ?? []
    expect(fills).toHaveLength(2)
  })

  it('never re-pins the chrome to the old fixed fill', () => {
    expect(CHROME).not.toContain('rgba(242, 245, 250, 0.75)')
    expect(CHROME).not.toContain('rgba(16, 22, 42, 0.75)')
    expect(CHROME).not.toMatch(/background:\s*rgba\(/)
  })

  it('keeps the chrome off the bubble opacity slider', () => {
    expect(CHROME).not.toContain('--dsh-skin-bubble-alpha')
  })
})
