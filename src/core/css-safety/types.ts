
export interface SkinCssTransformOptions {
  skinId: string
  filename?: string
  deriveFallbacks?: boolean
}

export interface SkinCssTransformResult {
  code: string
  warnings: string[]
}

export interface SkinCssWorkerRequest {
  type: 'transform'
  css: string
  options: SkinCssTransformOptions
}

export type SkinCssWorkerResponse =
  | { type: 'result'; code: string; warnings: string[] }
  | { type: 'violation'; message: string; violations: string[] }
  | { type: 'failure'; message: string }

export interface SkinCssWorkerReady {
  type: 'ready'
}

export type SkinCssWorkerMessage = SkinCssWorkerReady | SkinCssWorkerResponse
