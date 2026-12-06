
export interface TokenAuditStylesheet {
  filename: string
  css: string
}

export interface TokenAuditResult {
  warnings: string[]
}

export const PRIMARY_ACTION_FILL = '--dsw-alias-button-primary-fill'
export const PRIMARY_ACTION_HOVER = '--dsw-alias-button-primary-hover'
export const PRIMARY_ACTION_DIMMED = '--dsw-alias-button-primary-dimmed'
export const PRIMARY_ACTION_FOREGROUND = '--dsw-alias-label-primary-foreground'
export const BRAND_PRIMARY = '--dsw-alias-brand-primary'
export const BRAND_PRIMARY_INVERT = '--dsw-alias-brand-primary-invert'

export const PRIMARY_ACTION_CONTRAST_WARNING = 3

const SHELL_CTA: Record<Theme, { fill: string; foreground: string }> = {
  light: { fill: '#0f1115', foreground: '#ffffff' },
  dark: { fill: '#f9fafb', foreground: '#0f1115' },
}

const STATIC_PALETTE: Record<string, string> = {
  '--dsw-static-amber-400': '#f7ad31',
  '--dsw-static-amber-500': '#f59e0b',
  '--dsw-static-blue-100': '#dbeafe',
  '--dsw-static-blue-300': '#93c5fd',
  '--dsw-static-blue-400': '#60a5fa',
  '--dsw-static-blue-450': '#4d93f8',
  '--dsw-static-blue-500': '#3b82f6',
  '--dsw-static-blue-600': '#2563eb',
  '--dsw-static-blue-800': '#1e40af',
  '--dsw-static-green-400': '#4ed17e',
  '--dsw-static-green-500': '#22c55e',
  '--dsw-static-neutral-bluish-00': '#fff',
  '--dsw-static-neutral-bluish-1000': '#0f1115',
  '--dsw-static-neutral-bluish-200': '#e1e5ee',
  '--dsw-static-neutral-bluish-300': '#cfd3d6',
  '--dsw-static-neutral-bluish-400': '#adb2b8',
  '--dsw-static-neutral-bluish-500': '#979da6',
  '--dsw-static-neutral-bluish-600': '#81858c',
  '--dsw-static-neutral-bluish-700': '#61666b',
  '--dsw-static-neutral-bluish-750': '#43454a',
  '--dsw-static-neutral-bluish-800': '#353638',
  '--dsw-static-neutral-bluish-950': '#151517',
}

type Theme = 'light' | 'dark'

interface ParsedTokens {
  defined: Set<string>
  byTheme: Record<Theme, Map<string, string>>
}

function matchClose(css: string, open: number): number {
  let depth = 0
  for (let i = open; i < css.length; i += 1) {
    const ch = css[i]
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function parseDefinitions(css: string): ParsedTokens {
  const defined = new Set<string>()
  const light = new Map<string, string>()
  const dark = new Map<string, string>()
  const source = withoutComments(css)

  const visit = (start: number, limit: number, parentDark: boolean): void => {
    let i = start
    for (;;) {
      const open = source.indexOf('{', i)
      if (open === -1 || open >= limit) return
      const rawClose = matchClose(source, open)
      const close = rawClose === -1 || rawClose >= limit ? -1 : rawClose
      const head = source.slice(i, open)
      const atRule = head.trimStart().startsWith('@')
      const darkHere = parentDark
        || /data-ds-dark-theme/.test(head)
        || /prefers-color-scheme\s*:\s*dark/i.test(head)
      if (atRule) {
        visit(open + 1, close === -1 ? limit : close, darkHere)
        i = close === -1 ? source.length : close + 1
      } else {
        const end = close === -1 ? source.length : close
        const body = source.slice(open + 1, end)
        const target = darkHere ? dark : light
        for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
          const name = match[1]
          const value = match[2]
          if (name === undefined || value === undefined) continue
          defined.add(name)
          target.set(name, value.trim())
        }
        i = end + 1
      }
    }
  }
  visit(0, source.length, false)
  return { defined, byTheme: { light, dark } }
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function normalizeHex(v: string): string | null {
  const m = /^#([0-9a-f]{3,8})$/i.exec(v)
  if (m === null) return null
  const h = m[1] ?? ''
  if (h.length === 3) return '#' + h.split('').map((c) => c + c).join('')
  if (h.length >= 6) return '#' + h.slice(0, 6)
  return null
}

function resolveColor(value: string, theme: Theme, parsed: ParsedTokens, depth = 0): string | null {
  const v = value.trim()
  const hex = normalizeHex(v)
  if (hex !== null) return hex
  const viaVar = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\s*\)$/.exec(v)
  if (viaVar === null || depth >= 4) return null
  const name = viaVar[1]
  if (name !== undefined && STATIC_PALETTE[name] !== undefined) return STATIC_PALETTE[name]
  const own = name !== undefined ? parsed.byTheme[theme].get(name) ?? parsed.byTheme[theme === 'light' ? 'dark' : 'light'].get(name) : undefined
  if (own !== undefined) return resolveColor(own, theme, parsed, depth + 1)
  const fallback = viaVar[2]
  return fallback !== undefined ? resolveColor(fallback, theme, parsed, depth + 1) : null
}

function rgbOf(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (m === null) return null
  const h = m[1] ?? ''
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function luminance(hex: string): number | null {
  const rgb = rgbOf(hex)
  if (rgb === null) return null
  const [r, g, b] = rgb
  const linear = (c: number): number => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function contrastRatio(fg: string, bg: string): number | null {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  if (l1 === null || l2 === null) return null
  const high = Math.max(l1, l2)
  const low = Math.min(l1, l2)
  return (high + 0.05) / (low + 0.05)
}

function anchorDefined(defined: ReadonlySet<string>): boolean {
  return [...ANCHOR_TOKENS].some((token) => defined.has(token))
}

const ANCHOR_TOKENS = [
  PRIMARY_ACTION_FILL,
  PRIMARY_ACTION_HOVER,
  PRIMARY_ACTION_DIMMED,
  PRIMARY_ACTION_FOREGROUND,
  BRAND_PRIMARY,
  BRAND_PRIMARY_INVERT,
]

export function auditTokenContract(stylesheets: readonly TokenAuditStylesheet[]): TokenAuditResult {
  const warnings: string[] = []
  if (stylesheets.length === 0) return { warnings }
  const parsed = mergeTokens(stylesheets)
  const { defined, byTheme } = parsed
  if (!anchorDefined(defined)) return { warnings }

  const fillDefined = defined.has(PRIMARY_ACTION_FILL) || defined.has(BRAND_PRIMARY)
  const hoverDefined = defined.has(PRIMARY_ACTION_HOVER) || fillDefined
  const foregroundDefined = defined.has(PRIMARY_ACTION_FOREGROUND)
    || (defined.has(BRAND_PRIMARY) && defined.has(BRAND_PRIMARY_INVERT))
  if (!fillDefined) {
    warnings.push('primary action contract: "button-primary-fill" is not defined and "brand-primary" is not an anchor; buttons render the official shell CTA — define button-primary-fill (with button-primary-hover and label-primary-foreground) to adopt the skin palette')
  }
  if (!hoverDefined) {
    warnings.push('primary action contract: "button-primary-hover" is not defined; the loader derives it from the button fill (color-mix toward the surface) — define it explicitly for the exact hover look')
  }
  if (!foregroundDefined) {
    warnings.push('primary action contract: "label-primary-foreground" is not defined; the loader keeps the official shell foreground (#fff light / #0f1115 dark) — pair it with the fill, or declare the matched pair brand-primary + brand-primary-invert (legacy convention)')
  }

  for (const theme of ['light', 'dark'] as const) {
    const map = byTheme[theme]
    const fill = map.get(PRIMARY_ACTION_FILL) ?? map.get(BRAND_PRIMARY) ?? SHELL_CTA[theme].fill
    const brandInvert = map.get(BRAND_PRIMARY_INVERT)
    const foreground = map.get(PRIMARY_ACTION_FOREGROUND)
      ?? (map.get(BRAND_PRIMARY) !== undefined && brandInvert !== undefined ? brandInvert : SHELL_CTA[theme].foreground)
    const fillResolved = resolveColor(fill, theme, parsed)
    const foregroundResolved = resolveColor(foreground, theme, parsed)
    if (fillResolved === null || foregroundResolved === null) {
      continue
    }
    const ratio = contrastRatio(foregroundResolved, fillResolved)
    if (ratio !== null && ratio < PRIMARY_ACTION_CONTRAST_WARNING) {
      warnings.push(
        `primary action contrast: ${foregroundResolved} on ${fillResolved} is ${ratio.toFixed(2)}:1 (${theme} theme) — below the ${PRIMARY_ACTION_CONTRAST_WARNING}:1 UI gate; pick a foreground that pairs with the fill`,
      )
    }
  }
  return { warnings }
}

function mergeTokens(stylesheets: readonly TokenAuditStylesheet[]): ParsedTokens {
  const defined = new Set<string>()
  const light = new Map<string, string>()
  const dark = new Map<string, string>()
  for (const sheet of stylesheets) {
    const parsed = parseDefinitions(sheet.css)
    for (const name of parsed.defined) defined.add(name)
    for (const [name, value] of parsed.byTheme.light) light.set(name, value)
    for (const [name, value] of parsed.byTheme.dark) dark.set(name, value)
  }
  return { defined, byTheme: { light, dark } }
}
