
export type SkinThemeName = 'light' | 'dark'

export interface SkinHooksContext {
  skinId: string
  scopeAttr: string
  assetBase: string
  layers: {
    background: HTMLElement
    ambient: HTMLElement
    top: HTMLElement
    bottom: HTMLElement
    sidebar: HTMLElement
    foreground: HTMLElement
  }
  theme: {
    get(): SkinThemeName
    subscribe(listener: (theme: SkinThemeName) => void): () => void
  }
  onCleanup(fn: () => void): void
}

export interface SkinHooks {
  apply(ctx: SkinHooksContext): void
  dispose?(): void
}

export default function defineSkinHooks(): SkinHooks
