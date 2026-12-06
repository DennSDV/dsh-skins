
export type SemanticAttr = 'data-dsh-surface' | 'data-dsh-part' | 'data-dsh-plugin'

export interface SemanticRule {
  selector: string
  attrs: readonly (readonly [SemanticAttr, string])[]
  note: string
}

export const SEMANTIC_RULES_V1: readonly SemanticRule[] = [
  { selector: '[data-slot="root"]', attrs: [['data-dsh-surface', 'root']], note: 'ui-renderer root outlet' },
  { selector: '[data-slot="sidebar"]', attrs: [['data-dsh-surface', 'sidebar']], note: 'layout sidebar outlet' },
  {
    selector: '[data-slot="conversation"], [class*="centerCol"]',
    attrs: [['data-dsh-surface', 'conversation']],
    note: 'conversation column: legacy conversation outlet; since dsh 0.1.7 the column carries no data hook, so the css-module suffix (hash prefix varies, suffix stable) is the anchor',
  },
  { selector: '[data-slot="conversation.session.header"]', attrs: [['data-dsh-surface', 'session-header']], note: 'conversation header outlet' },
  { selector: '[data-slot="conversation.composer"]', attrs: [['data-dsh-surface', 'composer']], note: 'composer chain outlet' },
  {
    selector: '[data-slot="details"], [data-rightbar-col]',
    attrs: [['data-dsh-surface', 'details']],
    note: 'details column: legacy details outlet; since dsh 0.1.7 the right sidebar column carries the official data-rightbar-col hook (0-width while collapsed, so stamping it paints nothing when closed)',
  },
  { selector: '[data-shell-overlay]', attrs: [['data-dsh-surface', 'overlay']], note: 'frame overlay attribute' },
  { selector: '[data-slot="shell.overlay"]', attrs: [['data-dsh-surface', 'overlay']], note: 'shell overlay outlet' },
  {
    selector: '[role="dialog"]:has([data-slot="settings.section"])',
    attrs: [['data-dsh-surface', 'settings']],
    note: 'settings dialog (composite: dialog containing the section outlet)',
  },
  { selector: '[data-chat-flow-kind]', attrs: [['data-dsh-part', 'message-row']], note: 'chat flow item' },
  { selector: '[data-streaming]', attrs: [['data-dsh-part', 'message-body']], note: 'assistant markdown root' },
  { selector: '[data-conversation-scroll]', attrs: [['data-dsh-part', 'scrollport']], note: 'conversation scrollport' },
  {
    selector: 'textarea[data-phase], [data-composer-input]',
    attrs: [['data-dsh-part', 'composer-input']],
    note: 'composer input: legacy textarea; current shells render a Lexical contenteditable carrying data-composer-input',
  },
  { selector: '[data-decoration="chip"]', attrs: [['data-dsh-part', 'composer-chip']], note: 'composer reference chip' },
  { selector: '[data-queue-dock]', attrs: [['data-dsh-part', 'queue-dock']], note: 'queued turns dock' },
  { selector: '[data-turn-tail]', attrs: [['data-dsh-part', 'turn-tail']], note: 'turn tail row' },
  { selector: '[data-side]', attrs: [['data-dsh-part', 'resize-handle']], note: 'column resize handle' },
  {
    selector: 'button[class*="newSession"]',
    attrs: [['data-dsh-part', 'new-session']],
    note: 'sidebar new-session action (compat seam shields skins from localized labels)',
  },
  {
    selector: '[data-dsh-taskboard-view], [data-dsh-taskboard-board]',
    attrs: [['data-dsh-plugin', 'task-board']],
    note: 'task-board panel/board (the sidebar row is shell-owned: its glyph carries data-dsh-panel-entry and the family rule below stamps the row)',
  },
  {
    selector: '[data-dsh-ssh-view]',
    attrs: [['data-dsh-plugin', 'ssh']],
    note: 'ssh panel (the sidebar row is shell-owned: its glyph carries data-dsh-panel-entry and the family rule below stamps the row)',
  },
  {
    selector: '[data-dsh-pet-root]',
    attrs: [['data-dsh-plugin', 'pet']],
    note: 'pet global root',
  },
  {
    selector: '[class*="panelRow"]:has([data-dsh-panel-entry])',
    attrs: [['data-dsh-part', 'sidebar-entry']],
    note: 'a plugin-registered sidebar row (sidebar.panellist): the shell owns the row box and stamps no hook of its own, so the row is recognised by its css-module class plus the glyph identity the registering plugin outputs — same compat technique as newSession',
  },
]

const ANCHOR_ATTRIBUTES: readonly string[] = [
  'data-dsh-panel-entry',
  'data-dsh-surface',
  'data-dsh-part',
  'data-dsh-plugin',
  'data-slot',
  'data-chat-flow-kind',
  'data-conversation-scroll',
  'data-turn-tail',
  'data-composer-input',
  'data-queue-dock',
  'data-rightbar-col',
  'data-shell-overlay',
  'data-dsh-taskboard-view',
  'data-dsh-taskboard-board',
  'data-dsh-ssh-view',
  'data-dsh-pet-root',
  'data-decoration',
  'data-streaming',
  'data-side',
  'data-phase',
]

const DESCENDANT_SENSITIVE_PSEUDO = /:has\(|:empty|:first-child|:last-child|:only-child|:first-of-type|:last-of-type|:only-of-type|:nth-/

const SELECTOR_ATTRIBUTE = /\[([A-Za-z0-9_-]+)/g

const attributeReferences = (selector: string): ReadonlySet<string> => {
  const names = new Set<string>()
  for (const found of selector.matchAll(SELECTOR_ATTRIBUTE)) names.add(found[1])
  return names
}

interface RuleTraits {
  readonly descendantSensitive: boolean
  readonly attributes: ReadonlySet<string>
}

const RULE_TRAITS: readonly RuleTraits[] = SEMANTIC_RULES_V1.map((rule) => ({
  descendantSensitive: DESCENDANT_SENSITIVE_PSEUDO.test(rule.selector),
  attributes: attributeReferences(rule.selector),
}))

const ANCESTOR_HOPS = 24

export interface SemanticAdapterDiagnostics {
  invalidRules: string[]
  unmatchedRules: string[]
  stamped: number
}

export interface SemanticAdapter {
  start(): void
  stop(): void
  diagnostics(): SemanticAdapterDiagnostics
  readonly running: boolean
}

interface LiveRule extends RuleTraits {
  rule: SemanticRule
  usable: boolean
  matchedInPass: number
}

export function createSemanticAdapter(doc: Document): SemanticAdapter {
  const rules: LiveRule[] = SEMANTIC_RULES_V1.map((rule, index) => ({
    rule,
    usable: true,
    matchedInPass: 0,
    descendantSensitive: RULE_TRAITS[index].descendantSensitive,
    attributes: RULE_TRAITS[index].attributes,
  }))
  const descendantSensitiveRules: readonly LiveRule[] = rules.filter((live) => live.descendantSensitive)
  let observer: MutationObserver | null = null
  let stamped = 0
  let running = false

  const applyRule = (live: LiveRule, el: Element): void => {
    if (!live.usable) return
    let hit = false
    try {
      hit = el.matches(live.rule.selector)
    } catch {
      live.usable = false
      return
    }
    if (!hit) return
    live.matchedInPass += 1
    for (const [name, value] of live.rule.attrs) {
      if (el.getAttribute(name) !== value) {
        el.setAttribute(name, value)
        stamped += 1
      }
    }
  }

  const applyToTree = (rootEl: Element): void => {
    for (const live of rules) {
      if (!live.usable) continue
      applyRule(live, rootEl)
      let matches: Element[] = []
      try {
        matches = Array.from(rootEl.querySelectorAll(live.rule.selector))
      } catch {
        live.usable = false
        continue
      }
      for (const el of matches) applyRule(live, el)
    }
  }

  const fullPass = (): void => {
    for (const live of rules) live.matchedInPass = 0
    if (doc.documentElement) applyToTree(doc.documentElement)
  }

  const reanchorAncestors = (node: Element, subset: readonly LiveRule[]): void => {
    if (subset.length === 0) return
    const root = doc.body ?? doc.documentElement
    let current: Element | null = node
    for (let hop = 0; current !== null && hop <= ANCESTOR_HOPS; hop += 1) {
      for (const live of subset) {
        if (live.usable) applyRule(live, current)
      }
      if (current === root || current === doc.documentElement) return
      current = current.parentElement
    }
  }

  const topmostRoots = (roots: ReadonlySet<Element>): Element[] => {
    const kept: Element[] = []
    for (const candidate of roots) {
      let parent = candidate.parentElement
      let nested = false
      while (parent !== null) {
        if (roots.has(parent)) {
          nested = true
          break
        }
        if (parent === doc.documentElement) break
        parent = parent.parentElement
      }
      if (!nested) kept.push(candidate)
    }
    return kept
  }

  return {
    get running() {
      return running
    },

    start() {
      if (running) return
      running = true
      fullPass()
      observer = new doc.defaultView!.MutationObserver((records) => {
        try {
          const roots = new Set<Element>()
          const byAttribute = new Map<string, Set<Element>>()
          for (const record of records) {
            if (record.type === 'attributes') {
              const target = record.target.nodeType === 1 ? record.target as Element : null
              const name = record.attributeName
              if (target === null || name === null) continue
              const seen = byAttribute.get(name)
              if (seen === undefined) byAttribute.set(name, new Set([target]))
              else seen.add(target)
              continue
            }
            if (record.type !== 'childList') continue
            for (const node of Array.from(record.addedNodes)) {
              if (node.nodeType !== 1) continue
              roots.add(node as Element)
            }
          }

          for (const root of topmostRoots(roots)) {
            applyToTree(root)
            reanchorAncestors(root.parentElement ?? root, descendantSensitiveRules)
          }

          for (const [name, targets] of byAttribute) {
            const onTarget: LiveRule[] = []
            const onAncestors: LiveRule[] = []
            for (const live of rules) {
              if (!live.attributes.has(name)) continue
              onTarget.push(live)
              if (live.descendantSensitive) onAncestors.push(live)
            }
            if (onTarget.length === 0) continue
            for (const target of targets) {
              for (const live of onTarget) applyRule(live, target)
              reanchorAncestors(target.parentElement ?? target, onAncestors)
            }
          }
        } catch {
        }
      })
      observer.observe(doc.body ?? doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [...ANCHOR_ATTRIBUTES],
      })
    },

    stop() {
      running = false
      observer?.disconnect()
      observer = null
    },

    diagnostics() {
      return {
        invalidRules: rules.filter((r) => !r.usable).map((r) => r.rule.selector),
        unmatchedRules: rules.filter((r) => r.usable && r.matchedInPass === 0).map((r) => r.rule.selector),
        stamped,
      }
    },
  }
}
