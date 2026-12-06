
export type EffectKind = 'create' | 'bind' | 'replace' | 'release' | 'cleanup-failed'

export interface EffectLedgerEntry {
  seq: number
  activationId: number
  kind: EffectKind
  label: string
  replacesSeq?: number
  at: number
}

interface LiveEffect {
  seq: number
  label: string
  teardown: () => void
  released: boolean
}

export interface EffectLedger {
  beginActivation(): number
  record(activationId: number, label: string, teardown: () => void): number
  replace(activationId: number, label: string, previousSeq: number | undefined, teardown: () => void): number
  disposeActivation(activationId: number): void
  isDisposed(activationId: number): boolean
  entries(): readonly EffectLedgerEntry[]
}

export function createEffectLedger(now: () => number = () => Date.now()): EffectLedger {
  let seq = 0
  let nextActivation = 1
  const log: EffectLedgerEntry[] = []
  const live = new Map<number, LiveEffect[]>()
  const disposed = new Set<number>()

  function push(activationId: number, kind: EffectKind, label: string, replacesSeq?: number): number {
    seq += 1
    log.push({ seq, activationId, kind, label, replacesSeq, at: now() })
    return seq
  }

  function release(effect: LiveEffect, activationId: number): void {
    if (effect.released) return
    effect.released = true
    push(activationId, 'release', effect.label)
    try {
      effect.teardown()
    } catch {
      push(activationId, 'cleanup-failed', effect.label)
    }
  }

  return {
    beginActivation() {
      const id = nextActivation++
      live.set(id, [])
      push(id, 'create', 'activation')
      return id
    },

    record(activationId, label, teardown) {
      const bucket = live.get(activationId)
      if (!bucket || disposed.has(activationId)) {
        throw new Error(`effect "${label}" recorded on disposed/unknown activation ${activationId}`)
      }
      const entrySeq = push(activationId, 'create', label)
      bucket.push({ seq: entrySeq, label, teardown, released: false })
      return entrySeq
    },

    replace(activationId, label, previousSeq, teardown) {
      const bucket = live.get(activationId)
      if (!bucket || disposed.has(activationId)) {
        throw new Error(`effect "${label}" replaced on disposed/unknown activation ${activationId}`)
      }
      if (previousSeq !== undefined) {
        const previous = bucket.find((e) => e.seq === previousSeq)
        if (previous) release(previous, activationId)
      }
      const entrySeq = push(activationId, 'replace', label, previousSeq)
      bucket.push({ seq: entrySeq, label, teardown, released: false })
      return entrySeq
    },

    disposeActivation(activationId) {
      if (disposed.has(activationId)) return
      disposed.add(activationId)
      const bucket = live.get(activationId) ?? []
      for (const effect of [...bucket].reverse()) release(effect, activationId)
    },

    isDisposed(activationId) {
      return disposed.has(activationId)
    },

    entries() {
      return log
    },
  }
}
