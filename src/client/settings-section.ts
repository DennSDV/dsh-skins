
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'

type WireValue = Extract<SettingsPathOpView, { op: 'set' }>['value']

function layerOf(layer: unknown, key: string): unknown {
  return typeof layer === 'object' && layer !== null ? (layer as Record<string, unknown>)[key] : undefined
}

export function settingsSection<T>(parent: ConfigForm<unknown>, key: string): ConfigForm<T> {
  let source: ConfigFormSnapshot<unknown> | undefined
  let projected: ConfigFormSnapshot<T> | undefined
  const project = (): ConfigFormSnapshot<T> => {
    const snapshot = parent.getSnapshot()
    if (projected !== undefined && source === snapshot) return projected
    source = snapshot
    projected = {
      status: snapshot.status,
      value: layerOf(snapshot.value, key) as T | undefined,
      base: layerOf(snapshot.base, key),
      user: layerOf(snapshot.user, key),
      revision: snapshot.revision,
      writable: snapshot.writable,
    }
    return projected
  }
  return {
    getSnapshot: project,
    subscribe: listener => parent.subscribe(listener),
    set: (field, value) => parent.mutate([{ op: 'set', path: [key, field], value: value as WireValue }]),
    unset: field => parent.mutate([{ op: 'unset', path: [key, field] }]),
    mutate: (ops, expectedRevision) => parent.mutate(ops.map(op => 'value' in op
      ? { op: 'set', path: [key, ...op.path], value: op.value }
      : { op: 'unset', path: [key, ...op.path] }), expectedRevision),
  }
}
