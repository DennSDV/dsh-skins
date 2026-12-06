export interface ExternalWallpaperHandle {
  active(): boolean
  subscribe(listener: () => void): () => void
  readonly packageName: string
  readonly repository: string
}
