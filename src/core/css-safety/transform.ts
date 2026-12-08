
import { transform } from 'lightningcss'

import { SkinCssSafetyError } from './errors.ts'
import { deriveFallbackTokens, derivePrimaryActionFallbacks } from './fallback.ts'
import type { SkinCssTransformOptions, SkinCssTransformResult } from './types.ts'

export { SkinCssSafetyError }
export type { SkinCssTransformOptions, SkinCssTransformResult }

interface RuleSpan {
  start: number
  openBrace: number
}

function buildLineStarts(source: string): number[] {
  const starts = [0]
  let offset = 0
  for (;;) {
    const next = source.indexOf('\n', offset)
    if (next === -1) break
    offset = next + 1
    starts.push(offset)
  }
  return starts
}

function locToOffset(lineStarts: readonly number[], sourceLength: number, line: number, column: number): number {
  if (line >= lineStarts.length) return sourceLength
  return lineStarts[line]! + column - 1
}

function findOpenBrace(source: string, start: number): number {
  let parens = 0
  let brackets = 0
  let quote: string | null = null
  let inComment = false
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]
    if (inComment) {
      if (ch === '*' && next === '/') { inComment = false; i += 1 }
      continue
    }
    if (quote !== null) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '/' && next === '*') { inComment = true; i += 1; continue }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '(') parens += 1
    else if (ch === ')') parens -= 1
    else if (ch === '[') brackets += 1
    else if (ch === ']') brackets -= 1
    else if (ch === '{' && parens === 0 && brackets === 0) return i
    else if (ch === ';' && parens === 0 && brackets === 0) return -1
  }
  return -1
}

function splitSelectors(selectorText: string): string[] {
  const parts: string[] = []
  let parens = 0
  let brackets = 0
  let quote: string | null = null
  let inComment = false
  let segStart = 0
  for (let i = 0; i < selectorText.length; i += 1) {
    const ch = selectorText[i]
    const next = selectorText[i + 1]
    if (inComment) {
      if (ch === '*' && next === '/') { inComment = false; i += 1 }
      continue
    }
    if (quote !== null) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '/' && next === '*') { inComment = true; i += 1; continue }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '(') parens += 1
    else if (ch === ')') parens -= 1
    else if (ch === '[') brackets += 1
    else if (ch === ']') brackets -= 1
    if (ch === ',' && parens === 0 && brackets === 0) {
      parts.push(selectorText.slice(segStart, i))
      segStart = i + 1
    }
  }
  parts.push(selectorText.slice(segStart))
  return parts
}

const HEAD_DATA_DS = /^\[data-ds-[a-z0-9-]+/

export function scopeSelectorText(selector: string, skinId: string): string {
  const scope = `html[data-dsh-skin="${skinId}"]`
  const trimmed = selector.trim()
  const leading = selector.slice(0, selector.length - selector.trimStart().length)
  const trailing = selector.slice(leading.length + trimmed.length)

  if (trimmed === ':root' || trimmed.startsWith(':root ') || trimmed.startsWith(':root,')) {
    return leading + scope + trimmed.slice(':root'.length) + trailing
  }
  if (/^html\[data-ds-/.test(trimmed)) {
    const rest = trimmed.slice('html'.length)
    return `${leading}${scope} body${rest}${trailing}`
  }
  if (trimmed === 'html' || trimmed.startsWith('html ')) {
    return leading + scope + trimmed.slice('html'.length) + trailing
  }
  if (trimmed === 'body' || trimmed.startsWith('body ') || trimmed.startsWith('body[') || trimmed.startsWith('body:')) {
    return `${leading}${scope} ${trimmed}${trailing}`
  }
  if (HEAD_DATA_DS.test(trimmed)) {
    return `${leading}${scope} body${trimmed}${trailing}`
  }
  return `${leading}${scope} ${trimmed}${trailing}`
}

export function scopeSelectorList(selectorText: string, skinId: string): string {
  return splitSelectors(selectorText)
    .map((sel) => scopeSelectorText(sel, skinId))
    .join(',')
}

const ROOT_BODY_TOKEN = /^(?:--dsw-alias-|--dsw-specific-)/

interface RootBodyToken {
  name: string
  important: boolean
}

function hasBareRootSelector(selectorText: string): boolean {
  return splitSelectors(selectorText).some((selector) => {
    const trimmed = selector.trim()
    return trimmed === ':root' || trimmed === 'html'
  })
}

function withoutCssComments(value: string): string {
  let out = ''
  let i = 0
  while (i < value.length) {
    const ch = value[i]
    if (ch === '"' || ch === "'") {
      const quote = ch
      let j = i + 1
      while (j < value.length) {
        if (value[j] === '\\') { j += 2; continue }
        if (value[j] === quote) { j += 1; break }
        j += 1
      }
      out += value.slice(i, j)
      i = j
      continue
    }
    if (ch === '/' && value[i + 1] === '*') {
      const end = value.indexOf('*/', i + 2)
      i = end === -1 ? value.length : end + 2
      continue
    }
    out += ch
    i += 1
  }
  return out
}

function rootBodyTokens(block: string): RootBodyToken[] {
  const tokens = new Map<string, boolean>()
  const declarations = withoutCssComments(block)
  for (const match of declarations.matchAll(/(?:^|[;{])\s*(--[\w-]+)\s*:\s*([^;}]*)/gm)) {
    const name = match[1]
    if (name !== undefined && ROOT_BODY_TOKEN.test(name)) {
      tokens.set(name, /!\s*important\s*$/i.test(match[2] ?? ''))
    }
  }
  return [...tokens].map(([name, important]) => ({ name, important }))
}

function bodyCloneProperty(line: string): string | null {
  const custom = line.match(/^(--[\w-]+)\s*:/)
  if (custom !== null) {
    const name = custom[1] ?? ''
    return ROOT_BODY_TOKEN.test(name)
      ? line.replace(/\s*!important(?=\s*;?\s*$)/i, '')
      : line
  }
  return /^background-(color|image)\s*:/.test(line) ? line : null
}

function unescapeCssString(raw: string): string {
  return raw.replace(/\\([0-9a-fA-F]{1,6})\s?|\\([\s\S])/g, (_m, hex: string | undefined, ch: string | undefined) => {
    if (hex !== undefined) {
      const cp = Number.parseInt(hex, 16)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    return ch ?? ''
  })
}

function checkUrl(raw: string, context: string, violations: string[], warnings: string[]): void {
  const url = raw.trim().replace(/^["']|["']$/g, '').trim()
  const normalized = url.replace(/[\u0000-\u001f\u007f]/g, '')
  if (/^https?:\/\//i.test(normalized)) {
    violations.push(`${context}: remote URL "${url}" is not allowed; ship the asset in the skin directory`)
  } else if (normalized.startsWith('//')) {
    violations.push(`${context}: protocol-relative URL "${url}" is not allowed`)
  } else if (/^data:/i.test(normalized)) {
    warnings.push(`${context}: inline data: URL — prefer a file under assets/`)
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(normalized)) {
    violations.push(`${context}: URL scheme "${url}" is not allowed; ship the asset in the skin directory`)
  } else if (normalized.startsWith('/') || normalized.includes('\\')) {
    violations.push(`${context}: absolute path "${url}" escapes the skin directory`)
  } else {
    const pathPart = normalized.split(/[?#]/, 1)[0] ?? ''
    if (pathPart.split('/').some((seg) => seg === '..')) {
      violations.push(`${context}: path "${url}" escapes the skin directory`)
    }
  }
}

function isCssIdentChar(code: number): boolean {
  return (code >= 0x30 && code <= 0x39)
    || (code >= 0x41 && code <= 0x5a)
    || (code >= 0x61 && code <= 0x7a)
    || code === 0x2d
    || code === 0x5f
    || code >= 0x80
}

function readCssQuotedStringEnd(css: string, start: number): number {
  const quote = css[start]
  let j = start + 1
  while (j < css.length) {
    if (css[j] === '\\') { j += 2; continue }
    if (css[j] === quote) return j
    j += 1
  }
  return css.length
}

function skipCssWsAndComments(css: string, start: number): number {
  let i = start
  while (i < css.length) {
    const ch = css[i]
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      i += 1
      continue
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end === -1 ? css.length : end + 2
      continue
    }
    break
  }
  return i
}

// lightningcss does not invoke the Url visitor for bare string candidates in image-set("...").
function scanImageSetStrings(css: string, filename: string, violations: string[], warnings: string[]): void {
  let i = 0
  while (i < css.length) {
    const ch = css[i]
    if (ch === '"' || ch === "'") {
      i = readCssQuotedStringEnd(css, i) + 1
      continue
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end === -1 ? css.length : end + 2
      continue
    }
    const code = css.charCodeAt(i)
    if (!isCssIdentChar(code) && ch !== '\\') {
      i += 1
      continue
    }
    const identStart = i
    while (i < css.length) {
      const cur = css[i]
      if (cur === '\\') {
        i += 1
        let hexCount = 0
        while (i < css.length && hexCount < 6 && /[0-9a-fA-F]/.test(css[i] ?? '')) {
          i += 1
          hexCount += 1
        }
        if (hexCount > 0) {
          if (css[i] === '\r' && css[i + 1] === '\n') i += 2
          else if (css[i] === ' ' || css[i] === '\t' || css[i] === '\n' || css[i] === '\r' || css[i] === '\f') i += 1
        } else if (i < css.length) {
          i += 1
        }
        continue
      }
      if (!isCssIdentChar(css.charCodeAt(i))) break
      i += 1
    }
    const ident = unescapeCssString(css.slice(identStart, i)).toLowerCase()
    if (ident !== 'image-set' && ident !== '-webkit-image-set') continue
    const openIdx = skipCssWsAndComments(css, i)
    if (css[openIdx] !== '(') continue
    i = openIdx + 1
    let depth = 1
    while (i < css.length && depth > 0) {
      const inner = css[i]
      if (inner === '/' && css[i + 1] === '*') {
        const end = css.indexOf('*/', i + 2)
        i = end === -1 ? css.length : end + 2
        continue
      }
      if (inner === '"' || inner === "'") {
        const endQuote = readCssQuotedStringEnd(css, i)
        if (depth === 1) {
          const literal = unescapeCssString(css.slice(i + 1, endQuote))
          checkUrl(literal, filename, violations, warnings)
        }
        i = endQuote + 1
        continue
      }
      if (inner === '(') depth += 1
      else if (inner === ')') depth -= 1
      i += 1
    }
  }
}

const GENERIC_KEYFRAMES = new Set([
  'spin', 'pulse', 'fade', 'fadein', 'fade-in', 'fadeout', 'fade-out',
  'slide', 'slidein', 'slide-in', 'bounce', 'glow', 'blink', 'shake', 'float',
])

export function transformSkinCss(css: string, options: SkinCssTransformOptions): SkinCssTransformResult {
  const { skinId } = options
  const filename = options.filename ?? 'skin.css'
  const violations: string[] = []
  const warnings: string[] = []
  const spans: RuleSpan[] = []
  const defined: Set<string> = new Set()
  const lineStarts = buildLineStarts(css)
  if (/["\\\]\r\n]/.test(skinId)) {
    violations.push(`${filename}: invalid skinId "${skinId}"`)
  }

  transform({
    filename,
    code: Buffer.from(css),
    visitor: {
      Rule: {
        import(rule) {
          violations.push(`${filename}: @import "${rule.value.url}" is not allowed; skins are single-file stylesheets`)
        },
        keyframes(rule) {
          const name = rule.value.name
          const value = typeof name === 'string' ? name : (name as { value?: unknown })?.value
          if (typeof value === 'string' && GENERIC_KEYFRAMES.has(value.toLowerCase())) {
            warnings.push(`${filename}: generic @keyframes name "${value}" may collide across skins; prefix it (e.g. ${skinId}-${value})`)
          }
        },
        style(rule) {
          const loc = rule.value.loc
          if (loc) {
            const start = locToOffset(lineStarts, css.length, loc.line, loc.column)
            const openBrace = findOpenBrace(css, start)
            if (openBrace !== -1) spans.push({ start, openBrace })
          }
          for (const sel of rule.value.selectors) {
            for (const c of sel as Array<Record<string, any>>) {
              if (
                c.type === 'attribute' && c.name === 'class'
                && ['substring', 'prefix', 'suffix'].includes(c.operation?.operator)
              ) {
                warnings.push(`${filename}: [class*=...]-style attribute matching relies on CSS-Modules hash class names and may break on any official rebuild`)
              }
            }
          }
        },
      },
      Declaration: {
        custom(property) {
          defined.add(property.name)
        },
      },
      Url(url) {
        checkUrl(url.url, filename, violations, warnings)
      },
    },
  })

  scanImageSetStrings(css, filename, violations, warnings)

  if (violations.length > 0) {
    throw new SkinCssSafetyError(
      `skin CSS violates the whitelist:\n - ${violations.join('\n - ')}`,
      violations,
    )
  }

  const sorted = [...spans].sort((a, b) => a.start - b.start)
  const scope = `html[data-dsh-skin="${skinId}"]`
  const chunks: string[] = []
  let cursor = 0
  for (const span of sorted) {
    // Nested CSS style rules fall inside their enclosing rule block, which is already scoped.
    if (span.start < cursor) continue
    const selectorText = css.slice(span.start, span.openBrace)
    const close = findCloseBrace(css, span.openBrace)
    chunks.push(css.slice(cursor, span.start))
    const scoped = scopeSelectorList(selectorText, skinId)
    const block = close === -1 ? css.slice(span.openBrace) : css.slice(span.openBrace, close + 1)
    chunks.push(scoped, block)
    const bareRoot = close !== -1 && hasBareRootSelector(selectorText)
    if (bareRoot) {
      const tokens = rootBodyTokens(block)
      if (tokens.length > 0) {
        chunks.push(`\n${scope} {\n  ${tokens.map(({ name, important }) => `${name}: initial${important ? ' !important' : ''};`).join('\n  ')}\n}\n`)
      }
      const body = css.slice(span.openBrace + 1, close)
      const props = withoutCssComments(body)
        .split('\n')
        .map((line) => bodyCloneProperty(line.trim()))
        .filter((line): line is string => line !== null)
      if (props.length > 0) {
        chunks.push(`\n${scope} body {\n  ${props.join('\n  ')}\n}\n`)
      }
    }
    cursor = close === -1 ? span.openBrace : close + 1
  }
  chunks.push(css.slice(cursor))
  chunks.push(`\n${scope} [id="root"] { background: transparent; }\n`)
  chunks.push(`\n${scope} body { --shiki-background: var(--dsw-alias-markdown-code-block); }\n`)
  if (options.deriveFallbacks === true) {
    const fallbacks = [...deriveFallbackTokens(defined), ...derivePrimaryActionFallbacks(defined)]
    if (fallbacks.length > 0) {
      chunks.push(`\n${scope} body {\n  ${fallbacks.join('\n  ')}\n}\n`)
    }
  }
  return { code: chunks.join(''), warnings }
}

function findCloseBrace(css: string, openBrace: number): number {
  let depth = 0
  let i = openBrace
  let inString: string | null = null
  let inComment = false
  for (; i < css.length; i++) {
    const ch = css[i]
    const next = css[i + 1]
    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false
        i++
      }
      continue
    }
    if (inString !== null) {
      if (ch === '\\') {
        i++
      } else if (ch === inString) {
        inString = null
      }
      continue
    }
    if (ch === '/' && next === '*') {
      inComment = true
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      inString = ch
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}
