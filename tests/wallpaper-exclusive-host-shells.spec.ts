import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SHELLS = ['[data-dsh-better-sidebar]', '[data-dsh-panel-host]']

const FORBIDDEN = [
  /-webkit-backdrop-filter\s*:/,
  /(?:^|[\s;{])backdrop-filter\s*:/,
  /(?:^|[\s;{])transform\s*:/,
  /(?:^|[\s;{])filter\s*:/,
  /(?:^|[\s;{])perspective\s*:/,
  /(?:^|[\s;{])will-change\s*:/,
  /(?:^|[\s;{])contain\s*:/,
]

const paintsShell = (selector: string): boolean =>
  selector.split(',').some((part) => {
    const subject = part.trim().split(/\s+|>/).filter(Boolean).pop() ?? ''
    return SHELLS.includes(subject)
  })

describe('wallpaper-exclusive better-sidebar host shells', () => {
  const sheets: Array<[string, string]> = [
    ['skin.css', resolve(__dirname, '../skins/wallpaper-exclusive/skin.css')],
    ['patches.css', resolve(__dirname, '../skins/wallpaper-exclusive/patches.css')],
  ]

  it('user opening the sidebar gets no host shell painted as a containing block', () => {
    // Given the wallpaper-exclusive sheets that style the plugin host shells
    const offenders: string[] = []

    // When every rule whose subject is a shell is scanned for the declarations
    for (const [filename, file] of sheets) {
      const stripped = readFileSync(file, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
      const rules = stripped.match(/[^{}]+\{[^{}]*\}/g) ?? []
      for (const rule of rules) {
        const brace = rule.indexOf('{')
        const selector = rule.slice(0, brace)
        const body = rule.slice(brace)
        if (paintsShell(selector) && FORBIDDEN.some((pattern) => pattern.test(body))) {
          offenders.push(filename + ': ' + selector.trim())
        }
      }
    }

    // Then no host shell is painted
    expect(offenders).toEqual([])
  })
})
