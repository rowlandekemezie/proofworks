/**
 * The HTTP API as a pure router: (method, path, body, now) → a description
 * of what to do. The Worker interprets it against the Durable Objects.
 * Everything the outside world sends is decoded with the Effect Schemas in
 * @proofworks/api before it is used.
 */
import * as Schema from "effect/Schema"
import { Board, Submission } from "@proofworks/api"
import { dailySeed } from "@proofworks/kernel"
import { boardOfRunId, verify } from "./verify.ts"
import type { Entry } from "./board.ts"
import type { Replay } from "@proofworks/kernel"

export type Plan =
  | { readonly t: "json"; readonly status: number; readonly body: unknown }
  | { readonly t: "submit"; readonly board: string; readonly entry: Entry; readonly replay: Replay }
  | { readonly t: "view"; readonly board: string }
  | { readonly t: "replay"; readonly board: string; readonly runId: string }

const err = (status: number, error: string, detail?: string): Plan => ({ t: "json", status, body: detail ? { error, detail } : { error } })

export const todayUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

const decodeSubmission = Schema.decodeUnknownExit(Submission)
const isBoard = Schema.is(Board)

export const route = (method: string, path: string, body: unknown, now: number): Plan => {
  if (method === "GET" && path === "/api/health") return { t: "json", status: 200, body: { ok: true } }

  if (method === "GET" && path === "/api/daily") {
    const date = todayUtc(now)
    return { t: "json", status: 200, body: { date, seed: dailySeed(date), board: `daily:${date}` } }
  }

  if (path === "/api/runs" && method === "POST") {
    const decoded = decodeSubmission(body)
    if (decoded._tag === "Failure") return err(400, "invalid submission", String(decoded.cause).slice(0, 400))
    const v = verify(decoded.value, now)
    if (!v.ok) return err(422, "replay did not verify", v.error)
    return { t: "submit", board: decoded.value.board, entry: v.entry, replay: v.replay }
  }

  const board = /^\/api\/boards\/([^/]+)$/.exec(path)
  if (board && method === "GET") {
    const name = decodeURIComponent(board[1]!)
    return isBoard(name) ? { t: "view", board: name } : err(404, "no such board")
  }

  const runId = /^\/api\/runs\/([^/]+)$/.exec(path)
  if (runId && method === "GET") {
    const id = decodeURIComponent(runId[1]!)
    const b = boardOfRunId(id)
    return b ? { t: "replay", board: b, runId: id } : err(404, "no such run")
  }

  return path.startsWith("/api/") ? err(404, "not found") : err(405, "method not allowed")
}
