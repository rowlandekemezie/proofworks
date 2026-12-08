/**
 * The Cloudflare Worker: static assets (the game) plus /api/*. Effect-native,
 * deployed by Alchemy. Real time enters here, once per request, as data.
 */
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import Leaderboard from "./Leaderboard.ts"
import { route } from "./http.ts"
import { isPosthogPath, proxyPosthog } from "./posthog.ts"

const json = (status: number, body: unknown) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } })

export default Cloudflare.Worker(
  "Proofworks",
  {
    main: import.meta.url,
    assets: { directory: "packages/web/dist", runWorkerFirst: ["/api/*", "/ph/*"], notFoundHandling: "single-page-application" },
    // Custom domain (its zone must be on the same Cloudflare account). Set PW_DOMAIN=play.swfactory.org
    // at deploy time; leave it unset to deploy to workers.dev only.
    ...(globalThis.process?.env?.PW_DOMAIN ? { domain: globalThis.process.env.PW_DOMAIN } : {}),
  },
  Effect.gen(function* () {
    const boards = yield* Leaderboard
    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest
        const url = new URL(request.url, "http://local")
        // Analytics, forwarded as is: any method, never cached.
        if (isPosthogPath(url.pathname) && request.source instanceof Request) {
          const req = request.source
          return HttpServerResponse.fromWeb(yield* Effect.promise(() => proxyPosthog(req)))
        }
        const body = request.method === "POST" ? yield* request.json.pipe(Effect.orElseSucceed(() => null)) : null
        const plan = route(request.method, url.pathname, body, Date.now())
        switch (plan.t) {
          case "json":
            return json(plan.status, plan.body)
          case "submit": {
            const r = yield* boards.getByName(plan.board).submit(plan.entry, plan.replay)
            return json(200, { runId: r.runId, score: r.score, rank: r.rank, best: r.best, duplicate: r.duplicate, verified: true, phase: r.phase })
          }
          case "view": {
            const v = yield* boards.getByName(plan.board).view()
            const entries = v.entries.slice(0, 50).map((e, k) => ({
              rank: k + 1, player: e.name, playerId: e.player, score: e.score, runId: e.runId, at: e.at, shipped: e.shipped, incidents: e.incidents, phase: e.phase,
            }))
            return json(200, { board: plan.board, entries, runs: v.runs })
          }
          case "replay": {
            const r = yield* boards.getByName(plan.board).replay(plan.runId)
            return r ? json(200, r) : json(404, { error: "no such run" })
          }
        }
      }).pipe(Effect.catchCause(() => Effect.succeed(json(500, { error: "internal error" })))),
    }
  }),
)
