import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../src/client/skin-center.module.css', import.meta.url), 'utf8')

describe('skin-center background slider track', () => {
  it('outlines the range track with the border token so it stays visible on same-color layer tokens', () => {
    const block = css.match(/.backgroundRange\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(block).toContain('box-shadow: 0 0 0 1px var(--dsw-alias-border-l3, #cbd5e1)')
  })

  it('lifts the webkit thumb onto the 4px track so its center stays aligned (#725)', () => {
    const block = css.match(/.backgroundRange::-webkit-slider-thumb\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(block).toContain('margin-top: -5px')
  })

  it('styles the webkit runnable track explicitly', () => {
    const block = css.match(/.backgroundRange::-webkit-slider-runnable-track\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(block).toContain('height: 4px')
    expect(block).toContain('background: var(--dsw-alias-bg-layer-3, #e2e8f0)')
  })

  it('styles the moz range track explicitly', () => {
    const block = css.match(/.backgroundRange::-moz-range-track\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(block).toContain('height: 4px')
    expect(block).toContain('background: var(--dsw-alias-bg-layer-3, #e2e8f0)')
  })
})