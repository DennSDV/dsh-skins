
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const REPO = fileURLToPath(new URL('..', import.meta.url))

const SKINS = ['whale-fantasy', 'rainy-night', 'shuimo-danqing', 'xinghai-heart'] as const

const EXCLUSION = ":not([data-slot='conversation.input.attachments'] *)"

function patchesOf(skin: string): string {
  return readFileSync(join(REPO, 'skins', skin, 'patches.css'), 'utf8')
}

function sendKeySelectors(css: string): string[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return stripped
    .split('}')
    .map(rule => (rule.split('{')[0] ?? '').trim())
    .filter(head => head.includes('[data-composer-card] button:not([aria-haspopup])'))
}

describe('composer send-key selectors exclude the attachment rail', () => {
  for (const skin of SKINS) {
    it(skin + ' excludes the attachments slot on every send-key selector', () => {
      const heads = sendKeySelectors(patchesOf(skin))
      expect(heads.length).toBeGreaterThan(0)
      const missing = heads.filter(head => !head.includes(EXCLUSION))
      expect(missing).toEqual([])
    })
  }

  it('the exclusion is what a plain send-key selector would miss', () => {
    const official =
      '<div data-composer-card><div data-slot="conversation.input.attachments">' +
      '<div class="X_imageItem"><button class="X_thumbnail"></button>' +
      '<button class="X_remove"></button></div></div></div>'
    expect(official).toContain('data-slot="conversation.input.attachments"')
    const heads = sendKeySelectors(patchesOf('whale-fantasy'))
    expect(heads.some(head => head.includes(':not([aria-haspopup]):not('))).toBe(true)
  })
})
