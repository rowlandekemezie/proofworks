/**
 * The leaderboard, as a pure state machine. This is the TypeScript image of
 * `Handle` in spec/tla/Leaderboard.tla: the Durable Object only loads this
 * state, applies `handle`, and stores the result.
 *
 *  - a run id already stored  → reply with the stored result, change nothing;
 *  - otherwise store the run; if the player is new or beat their best, set
 *    best[player] and update the public board incrementally
 *    (remove the player's entry, insert at its rank, truncate to K).
 *
 * Ties are broken by player id (lower ranks higher), so the board is a
 * function of `best` alone, whatever order the runs arrived in.
 */

export const K = 100

export type Phase = "running" | "won" | "lost"

/** What the board shows about a player's best run. */
export interface Entry {
  readonly player: string
  readonly name: string
  readonly score: number
  readonly runId: string
  readonly at: number
  readonly shipped: number
  readonly incidents: number
  readonly phase: Phase
}

export interface Stored {
  readonly player: string
  readonly score: number
  /** The player's best right after this run was stored (the reply to every retry). */
  readonly result: number
}

export interface BoardState {
  readonly store: Readonly<Record<string, Stored>>
  readonly best: Readonly<Record<string, number>>
  readonly board: ReadonlyArray<Entry>
}

export const emptyBoard: BoardState = { store: {}, best: {}, board: [] }

export interface Reply {
  readonly runId: string
  readonly best: number
  readonly duplicate: boolean
}

/** x ranks above y. */
export const better = (x: { player: string; score: number }, y: { player: string; score: number }): boolean =>
  x.score > y.score || (x.score === y.score && x.player < y.player)

const insertAt = (b: ReadonlyArray<Entry>, e: Entry): Entry[] => {
  const n = b.filter((x) => better(x, e)).length
  return [...b.slice(0, n), e, ...b.slice(n)]
}

export const updateBoard = (b: ReadonlyArray<Entry>, e: Entry, k = K): ReadonlyArray<Entry> =>
  insertAt(
    b.filter((x) => x.player !== e.player),
    e,
  ).slice(0, k)

/** The request handler: a pure function of the state and a run. */
export const handle = (d: BoardState, run: Entry, k = K): { readonly state: BoardState; readonly reply: Reply } => {
  const prior = Object.hasOwn(d.store, run.runId) ? d.store[run.runId] : undefined
  if (prior) return { state: d, reply: { runId: run.runId, best: prior.result, duplicate: true } }
  const had = Object.hasOwn(d.best, run.player) ? d.best[run.player] : undefined
  const improved = had === undefined || run.score > had
  const nb = improved ? run.score : had
  return {
    state: {
      store: { ...d.store, [run.runId]: { player: run.player, score: run.score, result: nb } },
      best: improved ? { ...d.best, [run.player]: run.score } : d.best,
      board: improved ? updateBoard(d.board, run, k) : d.board,
    },
    reply: { runId: run.runId, best: nb, duplicate: false },
  }
}

/** Declarative top K of the best-score function (TopK in the TLA+ spec), as <<player, score>> pairs. */
export const topK = (best: Readonly<Record<string, number>>, k = K): ReadonlyArray<readonly [string, number]> =>
  Object.entries(best)
    .filter(([p, s]) => Object.entries(best).filter(([q, t]) => better({ player: q, score: t }, { player: p, score: s })).length < k)
    .sort(([p, s], [q, t]) => (better({ player: p, score: s }, { player: q, score: t }) ? -1 : 1))

/** 1-based rank of a player among everyone with a best score. */
export const rankOf = (d: BoardState, player: string): number => {
  const mine = d.best[player]
  if (mine === undefined) return 0
  return 1 + Object.entries(d.best).filter(([q, t]) => better({ player: q, score: t }, { player, score: mine })).length
}
