import { DELEGATED_SKINS } from '../core/delegated-skins.ts'
import type { DelegatedThemeState } from './runtime/delegated-theme.ts'

export interface DelegatedSkinHandle {
  ids(): string[]
  state(id: string): DelegatedThemeState
  subscribe(listener: () => void): () => void
}

export function createDelegatedSkinHandle(
  read: (id: string) => DelegatedThemeState,
  subscribe: (listener: () => void) => () => void,
): DelegatedSkinHandle {
  return {
    ids: () => DELEGATED_SKINS.map((skin) => skin.id),
    state: read,
    subscribe,
  }
}
