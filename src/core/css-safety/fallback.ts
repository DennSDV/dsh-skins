
import { OFFICIAL_TOKENS } from './official-tokens.generated.ts'

interface FallbackGroup {
  skip: RegExp
  anchors: string[]
  alpha: number
}

const EXCLUDED =
  /(^|-)(mask|shadow|button|state|error|warning|success|danger|info|caution|brand|scrollbar|foreground|inverted|dimmed)(-|$)|-font-|linear-|ease|duration|transition/

const GROUPS: FallbackGroup[] = [
  { skip: /-bg-/, anchors: ['--dsw-alias-bg-layer-1', '--dsw-alias-bg-base'], alpha: 65 },
  { skip: /-label-/, anchors: ['--dsw-alias-label-primary'], alpha: 70 },
  { skip: /-border-/, anchors: ['--dsw-alias-border-l2', '--dsw-alias-border-l1'], alpha: 55 },
  { skip: /-interactive-/, anchors: ['--dsw-alias-bg-layer-1'], alpha: 50 },
  { skip: /-specific-/, anchors: ['--dsw-alias-bg-layer-1', '--dsw-alias-bg-base'], alpha: 60 },
]

function groupFor(token: string): FallbackGroup | null {
  if (EXCLUDED.test(token)) return null
  for (const group of GROUPS) {
    if (group.skip.test(token)) return group
  }
  return null
}

const CLASSIFIED_TOKENS: ReadonlyArray<{ readonly token: string; readonly group: FallbackGroup }> = OFFICIAL_TOKENS
  .map((token) => {
    const group = groupFor(token)
    return group === null ? null : { token, group }
  })
  .filter((entry): entry is { readonly token: string; readonly group: FallbackGroup } => entry !== null)

export function deriveFallbackTokens(defined: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const { token, group } of CLASSIFIED_TOKENS) {
    if (defined.has(token)) continue
    const anchor = group.anchors.find((candidate) => defined.has(candidate))
    if (anchor === undefined) continue
    out.push(`${token}: color-mix(in srgb, var(${anchor}) ${group.alpha}%, transparent);`)
  }
  return out
}

export const PRIMARY_ACTION_FILL = '--dsw-alias-button-primary-fill'
export const PRIMARY_ACTION_HOVER = '--dsw-alias-button-primary-hover'
export const PRIMARY_ACTION_DIMMED = '--dsw-alias-button-primary-dimmed'
export const PRIMARY_ACTION_FOREGROUND = '--dsw-alias-label-primary-foreground'
export const PRIMARY_ACTION_BRAND = '--dsw-alias-brand-primary'
export const PRIMARY_ACTION_BRAND_INVERT = '--dsw-alias-brand-primary-invert'

export function derivePrimaryActionFallbacks(defined: ReadonlySet<string>): string[] {
  const out: string[] = []
  const hasBrand = defined.has(PRIMARY_ACTION_BRAND)
  const branded = hasBrand || defined.has(PRIMARY_ACTION_FILL)
  if (!hasBrand && !defined.has(PRIMARY_ACTION_FILL)) return out
  if (!defined.has(PRIMARY_ACTION_FILL) && hasBrand) {
    out.push(`${PRIMARY_ACTION_FILL}: var(${PRIMARY_ACTION_BRAND});`)
  }
  if (branded && !defined.has(PRIMARY_ACTION_HOVER)) {
    out.push(
      `${PRIMARY_ACTION_HOVER}: color-mix(in srgb, var(${PRIMARY_ACTION_FILL}) 82%, var(--dsw-alias-bg-layer-1));`,
    )
  }
  if (branded && !defined.has(PRIMARY_ACTION_DIMMED)) {
    out.push(
      `${PRIMARY_ACTION_DIMMED}: color-mix(in srgb, var(${PRIMARY_ACTION_FILL}) 60%, var(--dsw-alias-bg-layer-1));`,
    )
  }
  if (!defined.has(PRIMARY_ACTION_FOREGROUND) && hasBrand && defined.has(PRIMARY_ACTION_BRAND_INVERT)) {
    out.push(`${PRIMARY_ACTION_FOREGROUND}: var(${PRIMARY_ACTION_BRAND_INVERT});`)
  }
  return out
}
