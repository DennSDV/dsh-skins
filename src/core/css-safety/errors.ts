
/**
 * The worker and the transform live in different bundles, so `instanceof`
 * cannot compare class identities; this string is the shared classification.
 */
export const SKIN_CSS_SAFETY_ERROR_KIND = 'SkinCssSafetyError'

export class SkinCssSafetyError extends Error {
  override readonly name = SKIN_CSS_SAFETY_ERROR_KIND
  readonly kind = SKIN_CSS_SAFETY_ERROR_KIND
  readonly violations: string[]
  constructor(message: string, violations: string[]) {
    super(message)
    this.violations = violations
  }
}

export class SkinCssTransformFailureError extends Error {
  override readonly name: string = 'SkinCssTransformFailureError'
  readonly kind: string = 'SkinCssTransformFailureError'
}

export class SkinCssOverloadedError extends SkinCssTransformFailureError {
  override readonly name: string = 'SkinCssOverloadedError'
  override readonly kind = 'SkinCssOverloadedError'
}

export class SkinCssTransformTimeoutError extends SkinCssTransformFailureError {
  override readonly name: string = 'SkinCssTransformTimeoutError'
  override readonly kind = 'SkinCssTransformTimeoutError'
}

export class SkinCssWorkerDisposedError extends SkinCssTransformFailureError {
  override readonly name: string = 'SkinCssWorkerDisposedError'
  override readonly kind = 'SkinCssWorkerDisposedError'
}

export function isSkinCssSafetyViolation(error: unknown): error is SkinCssSafetyError {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { kind?: unknown; violations?: unknown }
  if (candidate.kind !== SKIN_CSS_SAFETY_ERROR_KIND) return false
  return Array.isArray(candidate.violations)
}
