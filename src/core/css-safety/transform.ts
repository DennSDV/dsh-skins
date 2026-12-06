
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

function locToOffset(source: string, line: number, column: number): number {
  let offset = 0
  let currentLine = 0
  while (currentLine < line) {
    const next = source.indexOf('\n', offset)
    if (next === -1) return source.length
    offset = next + 1
    currentLine += 1
  }
  return offset + column - 1
}

function findOpenBrace(source: string, start: number): number {
  let parens = 0
  let brackets = 0
  let quote: string | null = null
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i]
    if (quote !== null) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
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
  let current = ''
  for (let i = 0; i < selectorText.length; i += 1) {
    const ch = selectorText[i]
    if (quote !== null) {
      current += ch
      if (ch === '\\') { current += selectorText[i + 1] ?? ''; i += 1 }
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue }
    if (ch === '(') parens += 1
    else if (ch === ')') parens -= 1
    else if (ch === '[') brackets += 1
    else if (ch === ']') brackets -= 1
    if (ch === ',' && parens === 0 && brackets === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += ch
  }
  parts.push(current)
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
  return value.replace(/\/\*[\s\S]*?\*\//g, '')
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

function checkUrl(raw: string, context: string, violations: string[], warnings: string[]): void {
  const url = raw.trim().replace(/^["']|["']$/g, '')
  if (/^https?:\/\//i.test(url)) {
    violations.push(`${context}: remote URL "${url}" is not allowed; ship the asset in the skin directory`)
  } else if (url.startsWith('//')) {
    violations.push(`${context}: protocol-relative URL "${url}" is not allowed`)
  } else if (url.startsWith('/')) {
    violations.push(`${context}: absolute path "${url}" escapes the skin directory`)
  } else if (/^(?:\.\.\/)/.test(url)) {
    violations.push(`${context}: path "${url}" escapes the skin directory`)
  } else if (/^data:/i.test(url)) {
    warnings.push(`${context}: inline data: URL — prefer a file under assets/`)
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
            const start = locToOffset(css, loc.line, loc.column)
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

  if (violations.length > 0) {
    throw new SkinCssSafetyError(
      `skin CSS violates the whitelist:\n - ${violations.join('\n - ')}`,
      violations,
    )
  }

  const sorted = [...spans].sort((a, b) => a.start - b.start)
  const scope = `html[data-dsh-skin="${skinId}"]`
  let out = ''
  let cursor = 0
  for (const span of sorted) {
    const selectorText = css.slice(span.start, span.openBrace)
    const close = findCloseBrace(css, span.openBrace)
    out += css.slice(cursor, span.start)
    const scoped = scopeSelectorList(selectorText, skinId)
    const block = close === -1 ? css.slice(span.openBrace) : css.slice(span.openBrace, close + 1)
    out += scoped + block
    if (close !== -1 && hasBareRootSelector(selectorText)) {
      const tokens = rootBodyTokens(block)
      if (tokens.length > 0) {
        out += `\n${scope} {\n  ${tokens.map(({ name, important }) => `${name}: initial${important ? ' !important' : ''};`).join('\n  ')}\n}\n`
      }
    }
    if (hasBareRootSelector(selectorText) && close !== -1) {
      const body = css.slice(span.openBrace + 1, close)
      const props = withoutCssComments(body)
        .split('\n')
        .map((line) => bodyCloneProperty(line.trim()))
        .filter((line): line is string => line !== null)
      if (props.length > 0) {
        out += `\n${scope} body {\n  ${props.join('\n  ')}\n}\n`
      }
    }
    cursor = close === -1 ? span.openBrace : close + 1
  }
  out += css.slice(cursor)
  out += `\n${scope} [id="root"] { background: transparent; }\n`
  out += `\n${scope} body { --shiki-background: var(--dsw-alias-markdown-code-block); }\n`
  if (options.deriveFallbacks === true) {
    const fallbacks = [...deriveFallbackTokens(defined), ...derivePrimaryActionFallbacks(defined)]
    if (fallbacks.length > 0) {
      out += `\n${scope} body {\n  ${fallbacks.join('\n  ')}\n}\n`
    }
  }
  return { code: out, warnings }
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
