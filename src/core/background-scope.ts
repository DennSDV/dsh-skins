import {
  normalizeSkinBackground,
  SKIN_BACKGROUND_FIELDS,
  type SkinBackgroundConfig,
} from './background.ts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function extractSkinBackgroundUserLayer(value: unknown): SkinBackgroundConfig | null {
  if (!isRecord(value)) return null
  const normalized = normalizeSkinBackground(value)
  const knownFields = Object.keys(normalized) as Array<keyof SkinBackgroundConfig>
  if (knownFields.length === 0) return null
  const owned: SkinBackgroundConfig = {}
  for (const field of knownFields) {
    ;(owned as Record<string, unknown>)[field] = normalized[field]
  }
  return owned
}

export function skinBackgroundUserPatch(current: SkinBackgroundConfig, user: unknown): SkinBackgroundConfig | null {
  const userConfig = extractSkinBackgroundUserLayer(user)
  if (userConfig === null) return null
  const patch: SkinBackgroundConfig = {}
  for (const field of SKIN_BACKGROUND_FIELDS) {
    if (!Object.hasOwn(userConfig, field)) continue
    const value = userConfig[field]
    if (value === undefined || value === current[field]) continue
    ;(patch as Record<string, unknown>)[field] = value
  }
  return Object.keys(patch).length === 0 ? null : patch
}

export interface SkinBackgroundScopeSnapshot {
  revision: number | undefined
  user: unknown
}

export interface SkinBackgroundScopeReconcileResult {
  accepted: boolean
  revision: number | undefined
  lastUserJson: string
  patch: SkinBackgroundConfig | null
}

export function serializeSkinBackgroundUserLayer(user: unknown): string {
  const extracted = extractSkinBackgroundUserLayer(user)
  return extracted === null ? '' : JSON.stringify(extracted)
}

export interface SkinBackgroundReconcileState {
  v2Loaded: boolean
  bootSyncSeen: boolean
  lastRevision: number | undefined
  lastUserJson: string
}

export function initialSkinBackgroundReconcileState(
  snapshot: SkinBackgroundScopeSnapshot,
): SkinBackgroundReconcileState {
  return {
    v2Loaded: false,
    bootSyncSeen: false,
    lastRevision: snapshot.revision,
    lastUserJson: serializeSkinBackgroundUserLayer(snapshot.user),
  }
}

export function reconcileSkinBackgroundPublication(
  state: SkinBackgroundReconcileState,
  current: SkinBackgroundConfig,
  snapshot: SkinBackgroundScopeSnapshot,
): { state: SkinBackgroundReconcileState; patch: SkinBackgroundConfig | null } {
  const seen: SkinBackgroundReconcileState = {
    ...state,
    lastRevision: snapshot.revision ?? state.lastRevision,
    lastUserJson: serializeSkinBackgroundUserLayer(snapshot.user),
  }
  if (!state.v2Loaded) return { state: seen, patch: null }
  if (!state.bootSyncSeen) {
    return {
      state: snapshot.revision === undefined ? seen : { ...seen, bootSyncSeen: true },
      patch: null,
    }
  }
  const result = reconcileSkinBackgroundScope(current, snapshot, state.lastRevision, state.lastUserJson)
  return { state: seen, patch: result.patch }
}

export function reconcileSkinBackgroundScope(
  current: SkinBackgroundConfig,
  snapshot: SkinBackgroundScopeSnapshot,
  lastRevision: number | undefined,
  lastUserJson: string | undefined,
): SkinBackgroundScopeReconcileResult {
  const currentUserJson = serializeSkinBackgroundUserLayer(snapshot.user)
  if (
    snapshot.revision === undefined
    || snapshot.revision === lastRevision
    || currentUserJson === lastUserJson
    || currentUserJson === ''
  ) {
    return {
      accepted: false,
      revision: snapshot.revision ?? lastRevision,
      lastUserJson: currentUserJson,
      patch: null,
    }
  }
  return {
    accepted: true,
    revision: snapshot.revision,
    lastUserJson: currentUserJson,
    patch: skinBackgroundUserPatch(current, snapshot.user),
  }
}
