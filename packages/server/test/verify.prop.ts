/**
 * Server-side replay verification and the HTTP contract.
 */
import fc from "fast-check"
import * as Schema from "effect/Schema"
import { describe, expect, it } from "vitest"
import { Submission } from "@proofworks/api"
import { CAMPAIGN, dailySeed, init, record, run, score, step, type Command, type Replay, type ScenarioId } from "@proofworks/kernel"
import { playBot } from "../../kernel/test/bot.ts"
import { command, commands, seed } from "../../kernel/test/arbitraries.ts"
import { route } from "../src/http.ts"
import { boardAccepts, boardOfRunId, verify } from "../src/verify.ts"

/** Play like a client: record only the commands the kernel accepted. */
const clientReplay = (scenario: ScenarioId, sd: number, cmds: ReadonlyArray<number | Command>): Replay => {
  let s = init(scenario, sd)
  let log: ReadonlyArray<number | Command> = []
  for (const c of cmds) {
    for (const x of typeof c === "number" ? Array.from({ length: c }, () => ({ t: "tick" }) as Command) : [c]) {
      const r = step(s, x)
      if (r.ok) {
        s = r.state
        log = record(log, x)
      }
    }
  }
  return { v: 1, scenario, seed: sd, log }
}

const botReplay = (scenario: ScenarioId, sd: number): Replay => {
  const { log } = playBot(init(scenario, sd), 3000, { checks: ["unit", "prop"] })
  return clientReplay(scenario, sd, log)
}

const PLAYER = { id: "abcdefgh12", name: "Pure Lemma" }
const decodes = Schema.is(Submission)

describe("replay verification", () => {
  it("genuine finished runs verify, and the score is the kernel's own recomputation", () => {
    for (const scenario of CAMPAIGN.slice(0, 3)) {
      for (const sd of [1, 2]) {
        const replay = botReplay(scenario, sd)
        const v = verify({ board: `contract:${scenario}`, player: PLAYER, replay }, 42)
        expect(v.ok, scenario).toBe(true)
        if (v.ok) {
          expect(v.entry.score).toBe(score(run(replay).state))
          expect(boardOfRunId(v.entry.runId)).toBe(`contract:${scenario}`)
        }
      }
    }
  })

  it("is deterministic: the same submission always yields the same entry", () => {
    const replay = botReplay("first-ship", 7)
    const sub = { board: "contract:first-ship", player: PLAYER, replay }
    expect(verify(sub, 1)).toEqual(verify(sub, 1))
  })

  it("rejects a log containing any command the kernel refuses (forged or corrupted logs)", () => {
    const replay = botReplay("first-ship", 3)
    fc.assert(
      fc.property(fc.nat({ max: replay.log.length - 1 }), command, (at, c) => {
        const log = [...replay.log.slice(0, at), c, ...replay.log.slice(at)]
        const forged = { ...replay, log }
        const v = verify({ board: "contract:first-ship", player: PLAYER, replay: forged }, 0)
        // Either the inserted command was legal at that point (a different, genuine game),
        // or verification refuses the whole replay.
        if (v.ok) expect(run(forged).rejected).toBe(0)
        else expect(v.error).toMatch(/invalid|not finished/)
      }),
      { numRuns: 60 },
    )
  })

  it("rejects unfinished runs and runs on the wrong board", () => {
    fc.assert(
      fc.property(seed, commands, (sd, cmds) => {
        const replay = clientReplay("first-ship", sd, cmds)
        const v = verify({ board: "contract:first-ship", player: PLAYER, replay }, 0)
        if (run(replay).state.phase === "running") expect(v.ok).toBe(false)
        expect(verify({ board: "contract:race-day", player: PLAYER, replay }, 0).ok).toBe(false)
        expect(verify({ board: "daily:2026-12-04", player: PLAYER, replay }, 0).ok).toBe(false)
      }),
      { numRuns: 40 },
    )
  })

  it("a daily board accepts only that day's seed", () => {
    fc.assert(
      fc.property(fc.date({ min: new Date("2025-01-01"), max: new Date("2030-12-31"), noInvalidDate: true }), seed, (d, sd) => {
        const date = d.toISOString().slice(0, 10)
        const r: Replay = { v: 1, scenario: "daily", seed: sd, log: [] }
        expect(boardAccepts(`daily:${date}`, r) === null).toBe(sd === dailySeed(date))
        expect(boardAccepts(`daily:${date}`, { ...r, seed: dailySeed(date) })).toBeNull()
      }),
    )
  })
})

describe("client ↔ server contract", () => {
  it("every replay a client can record passes the server's wire schema", () => {
    fc.assert(
      fc.property(fc.constantFrom(...CAMPAIGN), seed, commands, (scenario, sd, cmds) => {
        const replay = clientReplay(scenario, sd, cmds)
        const wire = JSON.parse(JSON.stringify({ board: `contract:${scenario}`, player: PLAYER, replay }))
        expect(decodes(wire)).toBe(true)
      }),
      { numRuns: 200 },
    )
  })

  it("the router is total: any method, path and body yields a plan, never an exception", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("GET", "POST", "PUT", "DELETE"),
        fc.oneof(fc.constantFrom("/api/runs", "/api/daily", "/api/health", "/api/boards/daily:2026-12-04", "/api/runs/x.y"), fc.string().map((s) => `/api/${s}`), fc.webPath()),
        fc.jsonValue(),
        fc.integer({ min: 0, max: 4_102_444_800_000 }),
        (method, path, body, now) => {
          const plan = route(method, path, body, now)
          expect(["json", "submit", "view", "replay"]).toContain(plan.t)
          if (plan.t === "json") expect(plan.status).toBeGreaterThanOrEqual(200)
        },
      ),
      { numRuns: 500 },
    )
  })

  it("only a verified submission ever reaches the Durable Object", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (body) => {
        const plan = route("POST", "/api/runs", body, 0)
        if (plan.t === "submit") expect(decodes(body)).toBe(true)
      }),
      { numRuns: 300 },
    )
  })
})
