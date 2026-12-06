/**
 * One-click install of a plugin this package points at, through the host.
 *
 * Two of this package's surfaces are delegated to other plugins rather than
 * implemented here — wallpapers to `dsh-plugin-wallpaper-engine` (issue #39)
 * and a whole-GUI theme to `dsh-claude-style` (see
 * core/delegated-skins.ts) — and a pointer is only useful if the user can act
 * on it. Both install through whichever plugin-management face the running host
 * publishes: the same call the official Plugins page and the Workshop store
 * make, rather than a writer of this package's own.
 *
 * Two faces are bridged, each OPTIONAL and each resolved through
 * `ctx.inject` (never the module-level inject array, which would park this
 * plugin on hosts that publish neither):
 *
 *  - `remote.pluginManager` — the official in-process manager's client remote
 *    namespace. The API gateway registers every namespace as the service
 *    `remote.<namespace>`, and `installBundle` is the very call the official
 *    Plugins page makes, so this works on the packaged Desktop client too,
 *    where the CLI refuses the application-owned profile.
 *  - `pluginManager` — the family face published by
 *    `@linxin666/dsh-client-ui-plugin-manager`, kept as the fallback for hosts
 *    that publish no official remote.
 *
 * When neither face is present the caller keeps its read-only copy-command
 * fallback.
 *
 * CONTRACT OBSERVATION: repository rules forbid cross-package value imports, so
 * the members this module calls are re-declared here. Both sides must stay
 * compatible on the wire.
 * @module @linxin666/dsh-client-ui-skin-center/plugin-install-faces
 */

import type { Context } from '@deepseek-ai/cordis'

export type NativeRemoteResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code?: string; message?: string } }

export interface NativePluginManagerService {
  installBundle(spec: string, options?: { enabled?: boolean; requestId?: string }): Promise<NativeRemoteResult<unknown>>
}

export interface FamilyPluginManagerService {
  readonly isLoopback: boolean
  install(spec: string): Promise<unknown>
}

export interface PluginNavigationService {
  openBundle(packageName: string): void
}

export interface InstallFaces {
  readonly native: NativePluginManagerService | null
  readonly family: FamilyPluginManagerService | null
  readonly navigation: PluginNavigationService | null
}

let faces: InstallFaces = { native: null, family: null, navigation: null }
const listeners = new Set<() => void>()

export function getInstallFaces(): InstallFaces {
  return faces
}

export function subscribeInstallFaces(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function patchFaces(patch: Partial<InstallFaces>): void {
  faces = { ...faces, ...patch }
  for (const listener of listeners) listener()
}

const NPM_SPEC = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:@[0-9A-Za-z][0-9A-Za-z._-]*)?$/

export function isInstallSpecValid(spec: string): boolean {
  return NPM_SPEC.test(spec)
}

export function bridgeInstallFaces(ctx: Context): void {
  ctx.inject(['remote.pluginManager'], (inner) => {
    inner.effect(() => {
      patchFaces({ native: (inner.get('remote.pluginManager') as NativePluginManagerService | undefined) ?? null })
      return () => { patchFaces({ native: null }) }
    }, 'ui-skin-center: official pluginManager bridge')
  })
  ctx.inject(['pluginManager'], (inner) => {
    inner.effect(() => {
      patchFaces({ family: (inner.get('pluginManager') as FamilyPluginManagerService | undefined) ?? null })
      return () => { patchFaces({ family: null }) }
    }, 'ui-skin-center: family pluginManager bridge')
  })
  ctx.inject(['pluginNavigation'], (inner) => {
    inner.effect(() => {
      patchFaces({ navigation: (inner.get('pluginNavigation') as PluginNavigationService | undefined) ?? null })
      return () => { patchFaces({ navigation: null }) }
    }, 'ui-skin-center: official pluginNavigation bridge')
  })
}

export type InstallOutcome =
  | { kind: 'installed' }
  | { kind: 'no-manager' }
  | { kind: 'failed'; message: string }

export async function installPluginSpec(spec: string, requestId: string): Promise<InstallOutcome> {
  const useNative = faces.native !== null && typeof faces.native.installBundle === 'function'
  const useFamily = faces.family !== null && typeof faces.family.install === 'function'
  if (!isInstallSpecValid(spec)) {
    return { kind: 'failed', message: 'invalid install spec' }
  }
  if (!useNative && !useFamily) return { kind: 'no-manager' }
  try {
    if (useNative) {
      const result = await faces.native!.installBundle(spec, { enabled: true, requestId })
      if (result !== null && typeof result === 'object' && result.ok === false) {
        const error = (result as { error?: { code?: string; message?: string } }).error
        return { kind: 'failed', message: error?.message ?? error?.code ?? 'install failed' }
      }
      return { kind: 'installed' }
    }
    await faces.family!.install(spec)
    return { kind: 'installed' }
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}
