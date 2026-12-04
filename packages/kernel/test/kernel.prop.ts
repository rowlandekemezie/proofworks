/**
 * Properties of the game kernel: invariants under arbitrary play,
 * determinism, replay fidelity, and refinement of the flow core.
 */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { audit } from "../src/audit.ts"
import * as F from "../src/flow.ts"
import { init, score, step } from "../src/kernel.ts"
import { expand, fingerprint, record, run, type Replay } from "../src/replay.ts"
import type { Command, ScenarioId, State } from "../src/types.ts"
import { commands, scenarioId, seed } from "./arbitraries.ts"
import { playBot } from "./bot.ts"

type Entry = number | Command

const play = (sc: ScenarioId, sd: number, log: ReadonlyArray<Entry>, each?: (s: State, c: Command, ok: boolean, prev: State) => void) => {
  let s = init(sc, sd)
  for (const c of expand(log)) {
    const prev = s
    const r = step(s, c, { trace: true })
    s = r.state
    each?.(s, c, r.ok, prev)
  }
  return s
}

describe("game kernel", () => {
  it("audit finds nothing, after every command of arbitrary play", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        play(sc, sd, log, (s) => {
          expect(audit(s)).toEqual([])
        })
      }),
      { numRuns: 250 },
    )
  })

  it("rejected commands are no-ops", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        play(sc, sd, log, (s, _c, ok, prev) => {
          if (!ok) expect(s).toBe(prev)
        })
      }),
      { numRuns: 150 },
    )
  })

  it("determinism: same seed and commands, same game, bit for bit", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        expect(fingerprint(play(sc, sd, log))).toBe(fingerprint(play(sc, sd, log)))
      }),
      { numRuns: 100 },
    )
  })

  it("state is plain data: a JSON round trip is the identity", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        const s = play(sc, sd, log)
        expect(JSON.parse(JSON.stringify(s))).toEqual(s)
      }),
      { numRuns: 100 },
    )
  })

  it("replays reproduce live play exactly (the server's verification)", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        const live = play(sc, sd, log)
        let compressed: ReadonlyArray<Entry> = []
        for (const c of expand(log)) compressed = record(compressed, c)
        const replay: Replay = { v: 1, scenario: sc, seed: sd, log: compressed }
        const verified = run(JSON.parse(JSON.stringify(replay)) as Replay)
        if (live.phase === "running") expect(fingerprint(verified.state)).toBe(fingerprint(live))
        else expect(verified.score).toBe(score(live))
      }),
      { numRuns: 100 },
    )
  })

  it("refinement: the kernel changes flow state only through recorded micro-steps", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        let s = init(sc, sd)
        for (const c of expand(log)) {
          const r = step(s, c, { trace: true })
          let f = s.flow
          for (const [m, res] of r.trace) {
            const again = F.apply(f, m)
            expect(again.ok).toBe(res.ok)
            if (!again.ok && !res.ok) expect(again.guard).toBe(res.guard)
            if (again.ok) f = again.flow
          }
          expect(F.canonical(r.state.flow)).toBe(F.canonical(r.ok ? f : s.flow))
          s = r.state
        }
      }),
      { numRuns: 120 },
    )
  })

  it("time only moves forward, one tick at a time", () => {
    fc.assert(
      fc.property(scenarioId, seed, commands, (sc, sd, log) => {
        play(sc, sd, log, (s, c, ok, prev) => {
          expect(s.tick).toBe(prev.tick + (ok && c.t === "tick" ? 1 : 0))
          expect(s.flow.created).toBeGreaterThanOrEqual(prev.flow.created)
          expect(s.stats.shipped).toBeGreaterThanOrEqual(prev.stats.shipped)
        })
      }),
      { numRuns: 100 },
    )
  })

  it("a finished contract accepts no further commands", () => {
    fc.assert(
      fc.property(fc.constantFrom<ScenarioId>("first-ship", "bugs-bite"), seed, (sc, sd) => {
        const { state } = playBot(init(sc, sd), 3000)
        expect(state.phase).not.toBe("running")
        expect(step(state, { t: "tick" }).ok).toBe(false)
        expect(score(state)).toBeGreaterThanOrEqual(0)
      }),
      { numRuns: 10 },
    )
  })

  it("the reference player wins the early contracts on almost every seed", () => {
    for (const sc of ["first-ship", "bugs-bite", "edge-cases"] as const) {
      let wins = 0
      const seeds = fc.sample(seed, { numRuns: 12, seed: 42 })
      for (const sd of seeds) if (playBot(init(sc, sd), 3000).state.phase === "won") wins++
      expect(wins / seeds.length, sc).toBeGreaterThanOrEqual(0.8)
    }
  })

  it("bot play satisfies every invariant at every tick", () => {
    fc.assert(
      fc.property(scenarioId, seed, (sc, sd) => {
        const { log } = playBot(init(sc, sd), 400)
        let s = init(sc, sd)
        for (const c of log) {
          s = step(s, c).state
          expect(audit(s)).toEqual([])
        }
      }),
      { numRuns: 20 },
    )
  })
})
