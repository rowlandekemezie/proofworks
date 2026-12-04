/**
 * Wire format between the web client and the Cloudflare worker, as Effect
 * Schemas. The worker decodes every request with these before touching it;
 * the client decodes every response.
 */
import * as Schema from "effect/Schema"
import type { Command as KCommand, Replay as KReplay } from "@proofworks/kernel"

const Nat = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const U32 = Nat.check(Schema.isLessThanOrEqualTo(0xffffffff))
const Small = Schema.Int.check(Schema.isBetween({ minimum: -1_000, maximum: 1_000 }))

export const StationType = Schema.Literals(["inbox", "spec", "dev", "unit", "prop", "model", "proof", "review", "ship", "trash"])
export const Tech = Schema.Literals([
  "unit", "prop", "model", "proof", "spec", "review", "ci", "symmetry", "tactics", "pairing", "canary", "observability", "kanban",
])
export const LessonId = Schema.Literals(["examples", "properties", "interleavings", "proofs", "specs", "flow"])
export const ScenarioId = Schema.Literals([
  "first-ship", "bugs-bite", "edge-cases", "race-day", "flight-software", "flow-state", "daily", "sandbox",
])

export const Command = Schema.Union([
  Schema.Struct({ t: Schema.Literal("tick") }),
  Schema.Struct({ t: Schema.Literal("build"), type: StationType, x: Small, y: Small }),
  Schema.Struct({ t: Schema.Literal("demolish"), id: Small }),
  Schema.Struct({ t: Schema.Literal("relocate"), id: Small, x: Small, y: Small }),
  Schema.Struct({ t: Schema.Literal("link"), from: Small, port: Small, to: Small }),
  Schema.Struct({ t: Schema.Literal("unlink"), from: Small, port: Small }),
  Schema.Struct({ t: Schema.Literal("wip"), id: Small, cap: Small }),
  Schema.Struct({ t: Schema.Literal("crew"), id: Small, n: Small }),
  Schema.Struct({ t: Schema.Literal("gate"), id: Small, mask: Small }),
  Schema.Struct({ t: Schema.Literal("hire") }),
  Schema.Struct({ t: Schema.Literal("fire") }),
  Schema.Struct({ t: Schema.Literal("refactor") }),
  Schema.Struct({ t: Schema.Literal("research"), tech: Tech }),
  Schema.Struct({ t: Schema.Literal("learn"), lesson: LessonId, answer: Schema.String.check(Schema.isMaxLength(4000)) }),
])

export const Replay = Schema.Struct({
  v: Schema.Literal(1),
  scenario: ScenarioId,
  seed: U32,
  log: Schema.Array(Schema.Union([Nat.check(Schema.isLessThanOrEqualTo(20_000)), Command])).check(Schema.isMaxLength(5_000)),
})

export const PlayerId = Schema.String.check(Schema.isPattern(/^[a-z0-9]{8,32}$/))
export const PlayerName = Schema.String.check(Schema.isPattern(/^[\p{L}\p{N} _.\-]{1,24}$/u))
export const Board = Schema.String.check(Schema.isPattern(/^(daily:\d{4}-\d{2}-\d{2}|contract:[a-z-]{3,24})$/))

export const Submission = Schema.Struct({
  board: Board,
  player: Schema.Struct({ id: PlayerId, name: PlayerName }),
  replay: Replay,
})

export const SubmitResult = Schema.Struct({
  runId: Schema.String,
  score: Nat,
  rank: Nat,
  best: Nat,
  duplicate: Schema.Boolean,
  verified: Schema.Literal(true),
  phase: Schema.Literals(["running", "won", "lost"]),
})

export const BoardEntry = Schema.Struct({
  rank: Nat,
  player: Schema.String,
  playerId: Schema.String,
  score: Nat,
  runId: Schema.String,
  at: Nat,
  shipped: Nat,
  incidents: Nat,
  phase: Schema.Literals(["running", "won", "lost"]),
})

export const BoardView = Schema.Struct({
  board: Schema.String,
  entries: Schema.Array(BoardEntry),
  runs: Nat,
})

export const Daily = Schema.Struct({ date: Schema.String, seed: U32, board: Schema.String })

export const ApiError = Schema.Struct({ error: Schema.String, detail: Schema.optionalKey(Schema.String) })

export type Submission = typeof Submission.Type
export type SubmitResult = typeof SubmitResult.Type
export type BoardEntry = typeof BoardEntry.Type
export type BoardView = typeof BoardView.Type
export type Daily = typeof Daily.Type

// Compile-time proof that decoded wire values are valid kernel values.
type Assignable<A, B extends A> = B
export type _CommandFits = Assignable<KCommand, typeof Command.Type>
export type _ReplayFits = Assignable<KReplay, typeof Replay.Type>

export const todayUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
export const dailyBoard = (date: string): string => `daily:${date}`
