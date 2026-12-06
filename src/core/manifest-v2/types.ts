
export type SkinContractApiVersion = `x-org.linxin666.skin-center/${string}`

export type SkinRelPath = string

export interface SkinContractRequirement {
  apiVersion: SkinContractApiVersion
  kind: 'SkinRuntime' | 'SkinHooks'
  optional?: boolean
}

export interface SkinBackgroundLayer {
  type: 'image' | 'video'
  src: SkinRelPath
  scrim?: string
}

export interface SkinManifestV2 {
  $schema?: string
  skinManifestVersion: 2
  id: string
  name: string
  nameEn: string
  version: string
  author: string
  tagline?: string
  description?: string
  tags?: string[]
  accent?: string
  order?: number
  license?: string
  licenseUrl?: string
  noticeUrl?: string
  sourceUrl?: string
  attribution?: string
  preview?: { light: SkinRelPath; dark: SkinRelPath }
  requires?: { contracts?: SkinContractRequirement[] }
  contributes: {
    stylesheet: SkinRelPath
    patches?: SkinRelPath
    backgroundMedia?: { light?: SkinBackgroundLayer; dark?: SkinBackgroundLayer }
  }
  facets?: {
    client?: {
      entry: SkinRelPath
      apiVersion: SkinContractApiVersion
    }
  }
}

export const DEPRECATED_V1_FIELDS = ['package', 'wiring', 'bodyAttr'] as const

export interface SkinManifestValidation {
  ok: boolean
  errors: string[]
  warnings: string[]
  manifest?: SkinManifestV2
}
