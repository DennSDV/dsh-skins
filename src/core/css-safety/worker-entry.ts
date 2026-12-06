
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { isSkinCssSafetyViolation } from './errors.ts'
import type { SkinCssTransformOptions, SkinCssTransformResult, SkinCssWorkerRequest, SkinCssWorkerResponse } from './types.ts'

type TransformFn = (css: string, options: SkinCssTransformOptions) => SkinCssTransformResult

const CSS_SAFETY_FILE = 'css-safety.js'

interface CssSafetyModule {
  transformSkinCss: TransformFn
}

async function loadCssSafety(): Promise<CssSafetyModule> {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    join(here, CSS_SAFETY_FILE),
    join(here, '..', '..', '..', 'lib', CSS_SAFETY_FILE),
  ]
  let lastError: unknown = null
  for (const candidate of candidates) {
    try {
      const mod = await import(pathToFileURL(candidate).href) as Partial<CssSafetyModule>
      if (typeof mod.transformSkinCss === 'function') return mod as CssSafetyModule
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`${CSS_SAFETY_FILE} not found beside the CSS safety worker`)
}

let cssSafetyPromise: Promise<CssSafetyModule> | null = null

function loadCssSafetyOnce(): Promise<CssSafetyModule> {
  cssSafetyPromise ??= loadCssSafety()
  return cssSafetyPromise
}

async function serve(message: SkinCssWorkerRequest): Promise<void> {
  let response: SkinCssWorkerResponse
  try {
    const { transformSkinCss } = await loadCssSafetyOnce()
    const result = transformSkinCss(message.css, message.options)
    response = { type: 'result', code: result.code, warnings: result.warnings }
  } catch (error) {
    if (isSkinCssSafetyViolation(error)) {
      response = {
        type: 'violation',
        message: error.message,
        violations: error.violations,
      }
    } else {
      response = { type: 'failure', message: error instanceof Error ? error.message : String(error) }
    }
  }
  process.send?.(response, () => { process.exit(0) })
}

process.on('message', (message: SkinCssWorkerRequest) => {
  if (!message || message.type !== 'transform') return
  void serve(message)
})

process.on('disconnect', () => { process.exit(0) })

process.send?.({ type: 'ready' })
