/**
 * The leaderboard against its TLA+ specification (spec/tla/Leaderboard.tla).
 *
 * The network may drop, duplicate and reorder requests; clients retry. We
 * generate a set of distinct runs and an arbitrary delivery schedule over
 * them (with duplicates, in any order), run the pure handler, and check the
 * spec's invariants plus refinement of the declarative top-K.
 */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { better, emptyBoard, handle, rankOf, topK, type BoardState, type Entry, type Reply } from "../src/board.ts"

const entry = (runId: string, player: string, score: number): Entry => ({
  player, name: `p${player}`, score, runId, at: 0, shipped: 0, incidents: 0, phase: "won",
})

/** Distinct runs (ids unique, like content hashes) over a few players and scores, then a delivery schedule. */
const scenario = fc
  .uniqueArray(fc.record({ id: fc.integer({ min: 0, max: 60 }), player: fc.constantFrom("a", "b", "c", "d", "e", "f"), score: fc.integer({ min: 0, max: 6 }) }), {
    selector: (r) => r.id,
    minLength: 1,
    maxLength: 25,
  })
  .chain((runs) =>
    fc.record({
      runs: fc.constant(runs.map((r) => entry(`r${r.id}`, r.player, r.score))),
      // each index refers to a run; repeats are retries/duplicates, order is arbitrary
      schedule: fc.array(fc.nat({ max: runs.length - 1 }), { minLength: 1, maxLength: 60 }),
      k: fc.integer({ min: 1, max: 5 }),
    }),
  )

const deliver = (runs: ReadonlyArray<Entry>, schedule: ReadonlyArray<number>, k: number) => {
  let d: BoardState = emptyBoard
  const replies: Array<readonly [Entry, Reply]> = []
  const history: BoardState[] = [d]
  for (const i of schedule) {
    const r = handle(d, runs[i]!, k)
    d = r.state
    replies.push([runs[i]!, r.reply])
    history.push(d)
  }
  return { d, replies, history }
}

describe("leaderboard (Durable Object handler) refines Leaderboard.tla", () => {
  it("Idempotent: every retry of a run gets exactly the first reply", () => {
    fc.assert(
      fc.property(scenario, ({ runs, schedule, k }) => {
        const { replies } = deliver(runs, schedule, k)
        const first = new Map<string, Reply>()
        for (const [run, reply] of replies) {
          const f = first.get(run.runId)
          if (f) {
            expect(reply.duplicate).toBe(true)
            expect(reply.best).toBe(f.best)
          } else {
            expect(reply.duplicate).toBe(false)
            first.set(run.runId, reply)
          }
        }
      }),
    )
  })

  it("BestIsMax: best[p] is the maximum score over p's stored runs", () => {
    fc.assert(
      fc.property(scenario, ({ runs, schedule, k }) => {
        const { d } = deliver(runs, schedule, k)
        const delivered = new Set(schedule.map((i) => runs[i]!.runId))
        const want: Record<string, number> = {}
        for (const r of runs) if (delivered.has(r.runId)) want[r.player] = Math.max(want[r.player] ?? -1, r.score)
        expect(d.best).toEqual(want)
        expect(Object.keys(d.store).sort()).toEqual([...delivered].sort())
      }),
    )
  })

  it("BoardIsTopK: the incrementally maintained board is exactly the declarative top K, in rank order", () => {
    fc.assert(
      fc.property(scenario, ({ runs, schedule, k }) => {
        for (const st of deliver(runs, schedule, k).history) {
          expect(st.board.map((e) => [e.player, e.score])).toEqual(topK(st.best, k))
          expect(st.board.length).toBeLessThanOrEqual(k)
          expect(new Set(st.board.map((e) => e.player)).size).toBe(st.board.length)
          for (let j = 1; j < st.board.length; j++) expect(better(st.board[j - 1]!, st.board[j]!)).toBe(true)
        }
      }),
    )
  })

  it("StoreImmutable: once stored, a run's record never changes", () => {
    fc.assert(
      fc.property(scenario, ({ runs, schedule, k }) => {
        const { history } = deliver(runs, schedule, k)
        for (let j = 1; j < history.length; j++)
          for (const [id, rec] of Object.entries(history[j - 1]!.store)) expect(history[j]!.store[id]).toEqual(rec)
      }),
    )
  })

  it("order independence: any delivery order of the same runs yields the same best scores and board", () => {
    fc.assert(
      fc.property(scenario, fc.integer(), ({ runs, schedule, k }, salt) => {
        const shuffled = [...schedule].sort((x, y) => ((x * 7919 + salt) % 97) - ((y * 7919 + salt) % 97))
        const a = deliver(runs, schedule, k).d
        const b = deliver(runs, shuffled, k).d
        expect(b.best).toEqual(a.best)
        expect(b.board.map((e) => [e.player, e.score])).toEqual(a.board.map((e) => [e.player, e.score]))
      }),
    )
  })

  it("rank is 1 + the number of players strictly ahead", () => {
    fc.assert(
      fc.property(scenario, ({ runs, schedule }) => {
        const { d } = deliver(runs, schedule, 100)
        d.board.forEach((e, j) => expect(rankOf(d, e.player)).toBe(j + 1))
      }),
    )
  })
})
