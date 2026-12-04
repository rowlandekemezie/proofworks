/**
 * HTTP client for the worker, written with Effect: every response is decoded
 * against the shared schema, and failures are typed until the edge, where
 * they become rejected promises for the state machine.
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { BoardView, Daily, Replay, SubmitResult, type Submission } from "@proofworks/api"

class ApiFailure extends Error {
  readonly _tag = "ApiFailure"
}

const request = <S extends Schema.Top>(schema: S, path: string, init?: RequestInit) =>
  Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      try: () => fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } }),
      catch: () => new ApiFailure("network error"),
    })
    const body = yield* Effect.tryPromise({ try: () => res.json() as Promise<unknown>, catch: () => new ApiFailure(`bad response (${res.status})`) })
    if (!res.ok) {
      const msg = typeof body === "object" && body !== null && "error" in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`
      return yield* Effect.fail(new ApiFailure(msg))
    }
    return yield* Schema.decodeUnknownEffect(schema)(body).pipe(Effect.mapError(() => new ApiFailure("unexpected response shape")))
  })

const run = <A>(eff: Effect.Effect<A, ApiFailure, never>): Promise<A> =>
  Effect.runPromise(eff.pipe(Effect.timeout("8 seconds"), Effect.mapError((e) => (e instanceof ApiFailure ? e : new ApiFailure("timed out")))))

export const api = {
  daily: () => run(request(Daily, "/api/daily")),
  board: (board: string) => run(request(BoardView, `/api/boards/${encodeURIComponent(board)}`)),
  replay: (runId: string) => run(request(Replay, `/api/runs/${encodeURIComponent(runId)}`)),
  submit: (s: Submission) => run(request(SubmitResult, "/api/runs", { method: "POST", body: JSON.stringify(s) })),
}
