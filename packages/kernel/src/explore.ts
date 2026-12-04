/**
 * A small explicit-state model checker (breadth-first, like TLC's default
 * mode). Pure: it takes the system as functions and returns a report.
 *
 * It powers the Interleaving Hunt and Spec lessons and the in-game
 * "Verify Factory" tool, which model-checks the player's own factory using
 * the very same flow semantics that is proved in Lean and specified in TLA+.
 */

export interface System<S> {
  readonly init: ReadonlyArray<S>
  readonly next: (s: S) => ReadonlyArray<readonly [label: string, s: S]>
  readonly key: (s: S) => string
}

export interface Check<S> {
  /** State predicates that must hold everywhere. Returns a violation name, or null. */
  readonly invariant?: (s: S) => string | null
  /** A state with no successors is a deadlock unless this says it is a fine place to stop. */
  readonly terminal?: (s: S) => boolean
  readonly maxStates?: number
}

export interface Report<S> {
  readonly states: number
  readonly transitions: number
  readonly depth: number
  readonly complete: boolean
  readonly violation: null | {
    readonly kind: "invariant" | "deadlock"
    readonly name: string
    readonly trace: ReadonlyArray<readonly [label: string, s: S]>
  }
}

export const explore = <S>(sys: System<S>, chk: Check<S> = {}): Report<S> => {
  const max = chk.maxStates ?? 200_000
  const seen = new Map<string, { readonly parent: string | null; readonly label: string; readonly s: S; readonly depth: number }>()
  const queue: string[] = []
  let transitions = 0
  let depth = 0

  const traceTo = (k: string): ReadonlyArray<readonly [string, S]> => {
    const out: Array<readonly [string, S]> = []
    let cur: string | null = k
    while (cur !== null) {
      const node: { readonly parent: string | null; readonly label: string; readonly s: S } = seen.get(cur)!
      out.push([node.label, node.s])
      cur = node.parent
    }
    return out.reverse()
  }

  for (const s of sys.init) {
    const k = sys.key(s)
    if (seen.has(k)) continue
    seen.set(k, { parent: null, label: "Init", s, depth: 0 })
    const bad = chk.invariant?.(s) ?? null
    if (bad) return { states: seen.size, transitions, depth, complete: false, violation: { kind: "invariant", name: bad, trace: traceTo(k) } }
    queue.push(k)
  }

  let head = 0
  while (head < queue.length) {
    const k = queue[head++]!
    const node = seen.get(k)!
    const succ = sys.next(node.s)
    if (succ.length === 0 && !(chk.terminal?.(node.s) ?? false))
      return { states: seen.size, transitions, depth, complete: false, violation: { kind: "deadlock", name: "deadlock", trace: traceTo(k) } }
    for (const [label, s2] of succ) {
      transitions++
      const k2 = sys.key(s2)
      if (seen.has(k2)) continue
      const d = node.depth + 1
      if (d > depth) depth = d
      seen.set(k2, { parent: k, label, s: s2, depth: d })
      const bad = chk.invariant?.(s2) ?? null
      if (bad) return { states: seen.size, transitions, depth, complete: false, violation: { kind: "invariant", name: bad, trace: traceTo(k2) } }
      if (seen.size >= max) return { states: seen.size, transitions, depth, complete: false, violation: null }
      queue.push(k2)
    }
  }
  return { states: seen.size, transitions, depth, complete: true, violation: null }
}

/** All reachable states (bounded). */
export const reachable = <S>(sys: System<S>, maxStates = 100_000): ReadonlyArray<S> => {
  const seen = new Map<string, S>()
  const queue: S[] = []
  for (const s of sys.init) {
    const k = sys.key(s)
    if (!seen.has(k)) {
      seen.set(k, s)
      queue.push(s)
    }
  }
  for (let h = 0; h < queue.length && seen.size < maxStates; h++) {
    for (const [, s2] of sys.next(queue[h]!)) {
      const k2 = sys.key(s2)
      if (!seen.has(k2)) {
        seen.set(k2, s2)
        queue.push(s2)
      }
    }
  }
  return [...seen.values()]
}
