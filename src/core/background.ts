
export interface SkinBackgroundConfig {
  enabled?: boolean
  backgroundOpacity?: number
  backgroundBlurEmpty?: number
  backgroundBlurContent?: number
  inputCardBlur?: number
  bubbleOpacity?: number
  bubbleBlur?: number
}

export const SKIN_BACKGROUND_DEFAULTS: Readonly<Required<SkinBackgroundConfig>> = {
  enabled: true,
  backgroundOpacity: 0,
  backgroundBlurEmpty: 0,
  backgroundBlurContent: 0,
  inputCardBlur: 10,
  bubbleOpacity: 50,
  bubbleBlur: 10,
}

export const SKIN_BACKGROUND_FIELDS = Object.keys(SKIN_BACKGROUND_DEFAULTS) as Array<keyof SkinBackgroundConfig>

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

const RANGES: Record<Exclude<keyof SkinBackgroundConfig, 'enabled'>, [number, number]> = {
  backgroundOpacity: [0, 100],
  backgroundBlurEmpty: [0, 20],
  backgroundBlurContent: [0, 20],
  inputCardBlur: [0, 20],
  bubbleOpacity: [0, 100],
  bubbleBlur: [0, 20],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function normalizeSkinBackground(value: unknown): SkinBackgroundConfig {
  if (!isRecord(value)) return {}
  const out: SkinBackgroundConfig = {}
  if (typeof value.enabled === 'boolean') out.enabled = value.enabled
  for (const field of Object.keys(RANGES) as Array<keyof typeof RANGES>) {
    const raw = value[field]
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue
    const [min, max] = RANGES[field]
    out[field] = clampInt(raw, min, max)
  }
  return out
}

export function sanitizeSkinBackground(value: unknown): SkinBackgroundConfig | null {
  if (!isRecord(value)) return null
  if (value.enabled !== undefined && typeof value.enabled !== 'boolean') return null
  for (const field of Object.keys(RANGES) as Array<keyof typeof RANGES>) {
    const raw = value[field]
    if (raw !== undefined && (typeof raw !== 'number' || !Number.isFinite(raw))) return null
  }
  return normalizeSkinBackground(value)
}

export function resolveSkinBackground(value: SkinBackgroundConfig | null | undefined): Required<SkinBackgroundConfig> {
  return { ...SKIN_BACKGROUND_DEFAULTS, ...(value ?? {}) }
}

export function hasCustomSkinBackground(value: SkinBackgroundConfig): boolean {
  return SKIN_BACKGROUND_FIELDS.some((field) => value[field] !== undefined && value[field] !== SKIN_BACKGROUND_DEFAULTS[field])
}
