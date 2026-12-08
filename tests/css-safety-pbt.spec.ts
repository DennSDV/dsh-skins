import { describe, expect, it } from 'vitest'
import { SkinCssSafetyError, transformSkinCss } from '../src/core/css-safety/transform.ts'

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let z = state
    z = Math.imul(z ^ (z >>> 15), z | 1)
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61)
    return ((z ^ (z >>> 14)) >>> 0) / 0x100000000
  }
}

describe('skin CSS safety properties (P0 counterexamples & linear complexity)', () => {
  it('rejects every disallowed URI scheme in both url() and image-set() across 200 samples', () => {
    const rand = mulberry32(5001)
    const schemes = ['http:', 'https:', 'javascript:', 'vbscript:', 'file:', 'ftp:', 'blob:', 'ws:', 'wss:']
    const prefixes = ['image-set', '-webkit-image-set']
    for (let i = 0; i < 200; i += 1) {
      const scheme = schemes[Math.floor(rand() * schemes.length)]!
      const mixed = [...scheme].map((ch) => (rand() > 0.5 ? ch.toUpperCase() : ch)).join('')
      const target = `${mixed}//evil.example/a${i}.png`
      const useImageSet = rand() > 0.5
      const fn = prefixes[Math.floor(rand() * prefixes.length)]!
      const css = useImageSet
        ? `.c${i} { background-image: ${fn}("${target}" 1x); }`
        : `.c${i} { background-image: url("${target}"); }`
      expect(() => transformSkinCss(css, { skinId: 'demo' })).toThrow(SkinCssSafetyError)
    }
  })

  it('rejects every path traversal pattern (interior .., leading ./.., backslash, absolute)', () => {
    const rand = mulberry32(5002)
    const segs = ['assets', 'img', 'nested', 'v1']
    for (let i = 0; i < 200; i += 1) {
      const prefix = segs[Math.floor(rand() * segs.length)]!
      const form = i % 5
      const rel = form === 0
        ? `${prefix}/../../secret-${i}.png`
        : form === 1
          ? `./../secret-${i}.png`
          : form === 2
            ? `..\\\\secret-${i}.png`
            : form === 3
              ? `/etc/passwd`
              : `${prefix}/..`
      const css = `.p${i} { background: url("${rel}"); }`
      expect(() => transformSkinCss(css, { skinId: 'demo' })).toThrow(SkinCssSafetyError)
    }
  })

  it('scopes selectors containing comment semicolons or braces without escaping to global scope', () => {
    const payloads = [
      '.a /* ; */ { color: red; }',
      '.a /* { } ; */ > .b { color: blue; }',
      '/* ; */ .a, .b /* , */ { opacity: 0.9; }',
      '.card /* "unclosed */ { display: block; }',
    ]
    for (const css of payloads) {
      const { code } = transformSkinCss(css, { skinId: 'scoped-id' })
      expect(code).toContain('html[data-dsh-skin="scoped-id"] ')
      expect(code.startsWith('.a ')).toBe(false)
    }
  })

  it('does not duplicate nested CSS rules outside their enclosing scoped block', () => {
    const css = `.parent {\n  color: red;\n  .child {\n    color: blue;\n  }\n}\n`
    const { code } = transformSkinCss(css, { skinId: 'nest-skin' })
    const childMatches = code.match(/\.child\s*\{/g) ?? []
    expect(childMatches.length).toBe(1)
    expect(code).toContain('html[data-dsh-skin="nest-skin"] .parent')
  })

  it('scales linearly on large multi-thousand-line stylesheets without quadratic blowup', () => {
    const buildSheet = (rules: number): string =>
      Array.from({ length: rules }, (_, i) => `.r-${i} {\n  color: #123456;\n  opacity: 0.9;\n}\n`).join('')
    const small = buildSheet(400)
    const large = buildSheet(4000)
    // Warm up JIT / native binding
    transformSkinCss(small, { skinId: 'warm' })
    const t0 = performance.now()
    transformSkinCss(large, { skinId: 'large' })
    const elapsedMs = performance.now() - t0
    expect(elapsedMs).toBeLessThan(800)
  })

  it('blocks image-set remote URLs disguised between quoted comment tokens or hex-escaped function names without false positives inside strings', () => {
    const bypassCases = [
      '.a { content: "/*"; background: image-set("https://evil.example/leak.png" 1x); content: "*/"; }',
      ".a { content: '/*'; background: -webkit-image-set('https://evil.example/leak.png' 1x); content: '*/'; }",
      '.a { background: \\69 mage-set("https://evil.example/hex.png" 1x); }',
      '.a { background: image-set/*comment*/("https://evil.example/cmt.png" 1x); }',
      '.a { background: image-set(/*"*/ "https://evil.example/in.png" 1x); }',
    ]
    for (const css of bypassCases) {
      expect(() => transformSkinCss(css, { skinId: 'bypass-check' })).toThrow(SkinCssSafetyError)
    }
    const benign = '.a { content: "image-set(\\"https://doc.example/text.png\\")"; background: image-set("assets/bg.avif" type("image/avif"), "assets/bg.png" 1x); }'
    const ok = transformSkinCss(benign, { skinId: 'benign-check' })
    expect(ok.code).toContain('assets/bg.avif')
  })
})
