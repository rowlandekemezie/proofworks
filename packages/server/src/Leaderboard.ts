/**
 * One Durable Object per board ("daily:2026-12-04", "contract:race-day", …).
 * It is a thin shell around the pure `handle` from board.ts: load the state it
 * needs, apply, store — inside one storage transaction, on a single-threaded
 * object, so each request is one atomic step exactly as in Leaderboard.tla.
 */
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"
import type { Replay } from "@proofworks/kernel"
import { K, emptyBoard, handle, rankOf, type BoardState, type Entry, type Stored } from "./board.ts"

interface RunRow {
  readonly stored: Stored
  readonly entry: Entry
  readonly replay: Replay
}

export interface SubmitReply {
  readonly runId: string
  readonly best: number
  readonly rank: number
  readonly duplicate: boolean
  readonly score: number
  readonly phase: Entry["phase"]
}

export interface BoardSnapshot {
  readonly entries: ReadonlyArray<Entry>
  readonly runs: number
}

export default class Leaderboard extends Cloudflare.DurableObject<Leaderboard>()(
  "Leaderboard",
  Effect.gen(function* () {
    const state = yield* Cloudflare.DurableObjectState
    return Effect.gen(function* () {
      const storage = state.storage
      const load = Effect.gen(function* () {
        const best = (yield* storage.get<Record<string, number>>("best")) ?? emptyBoard.best
        const board = (yield* storage.get<ReadonlyArray<Entry>>("board")) ?? emptyBoard.board
        const runs = (yield* storage.get<number>("runs")) ?? 0
        return { best, board, runs }
      })

      return {
        /** Store a verified run (verification happened in the Worker). Idempotent by run id. */
        submit: (entry: Entry, replay: Replay) =>
          storage.transaction(
            Effect.gen(function* () {
              const { best, board, runs } = yield* load
              const prior = yield* storage.get<RunRow>(`run:${entry.runId}`)
              // `handle` only reads store[entry.runId], so this slice of the store is enough.
              const d: BoardState = { store: prior ? { [entry.runId]: prior.stored } : {}, best, board }
              const { state: next, reply } = handle(d, entry, K)
              if (!reply.duplicate) {
                yield* storage.put({
                  [`run:${entry.runId}`]: { stored: next.store[entry.runId]!, entry, replay } satisfies RunRow,
                  best: next.best,
                  board: next.board,
                  runs: runs + 1,
                })
              }
              const shown = prior?.entry ?? entry
              return {
                runId: reply.runId,
                best: reply.best,
                rank: rankOf(next, shown.player),
                duplicate: reply.duplicate,
                score: shown.score,
                phase: shown.phase,
              } satisfies SubmitReply
            }),
          ),

        view: () =>
          Effect.gen(function* () {
            const { board, runs } = yield* load
            return { entries: board, runs } satisfies BoardSnapshot
          }),

        replay: (runId: string) =>
          Effect.gen(function* () {
            const row = yield* storage.get<RunRow>(`run:${runId}`)
            return row?.replay ?? null
          }),
      }
    })
  }),
) {}
