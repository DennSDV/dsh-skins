import type { ConfigForm, ConfigFormSnapshot, ConfigForms } from '@deepseek-ai/dsh-client-ui-settings/client'

const AGGREGATE_ENTRY_ID = 'web-ui-skin-center'

const OWN_ENTRY_ID = 'ui-skin-center'

const SKIN_CENTER_ENTRY_IDS: readonly string[] = [OWN_ENTRY_ID, AGGREGATE_ENTRY_ID, 'skin-background']

export function servedEntryId(forms: ConfigForms, candidates: readonly string[] = SKIN_CENTER_ENTRY_IDS): string | null {
  let served: readonly string[] | undefined
  try {
    served = forms.describe().getSnapshot().view?.namespaces.map(view => view.ns)
  } catch {
    served = undefined
  }
  if (served === undefined) return null
  return candidates.find(id => served.includes(id)) ?? null
}

export function boundEntryId(forms: ConfigForms): string {
  return servedEntryId(forms) ?? OWN_ENTRY_ID
}

function unavailableSnapshot<T>(): ConfigFormSnapshot<T> {
  return {
    status: 'unavailable',
    value: undefined,
    base: undefined,
    user: undefined,
    revision: undefined,
    writable: false,
  }
}

export function boundConfigForm<T>(
  forms: ConfigForms,
  candidates: readonly string[] = SKIN_CENTER_ENTRY_IDS,
): ConfigForm<T> {
  const listeners = new Set<() => void>()
  let bound: ConfigForm<T> | undefined
  let boundId: string | undefined
  let offBound: (() => void) | undefined
  let subscribedToMirror = false
  let binding = false

  const resolve = (): string | null => {
    return servedEntryId(forms, candidates)
  }

  const publish = (): void => {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  const bind = (): void => {
    if (binding) return
    binding = true
    try {
      ensureMirrorSubscription()
      const target = resolve()
      if (target === boundId) return
      offBound?.()
      offBound = undefined
      if (target === null) {
        const hadBinding = bound !== undefined
        boundId = undefined
        bound = undefined
        if (hadBinding) publish()
        return
      }
      let form: ConfigForm<T>
      try {
        form = forms.get<T>(target)
      } catch {
        const hadBinding = bound !== undefined
        boundId = undefined
        bound = undefined
        if (hadBinding) publish()
        return
      }
      boundId = target
      bound = form
      offBound = form.subscribe(() => { publish() })
      publish()
    } finally {
      binding = false
    }
  }

  const ensureMirrorSubscription = (): void => {
    if (subscribedToMirror) return
    try {
      const describeFace = forms.describe()
      if (typeof describeFace?.subscribe === 'function') {
        describeFace.subscribe(() => { bind() })
        subscribedToMirror = true
      }
      if (typeof describeFace?.ensure === 'function') {
        void describeFace.ensure()
      }
    } catch {
    }
  }

  bind()

  return {
    getSnapshot: () => {
      if (bound === undefined) {
        bind()
      }
      return bound?.getSnapshot() ?? unavailableSnapshot<T>()
    },
    subscribe: (listener) => {
      ensureMirrorSubscription()
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (field, value) => {
      if (bound === undefined) {
        bind()
      }
      return bound?.set(field, value) ?? Promise.resolve(false)
    },
    unset: (field) => {
      if (bound === undefined) {
        bind()
      }
      return bound?.unset(field) ?? Promise.resolve(false)
    },
    mutate: (ops, expectedRevision) => {
      if (bound === undefined) {
        bind()
      }
      return bound?.mutate(ops, expectedRevision) ?? Promise.resolve(false)
    },
  }
}
