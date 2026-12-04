/** Properties of the lesson engines: the prover, the model checker, the validators. */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { explore } from "../src/explore.ts"
import * as L from "../src/lessons.ts"
import * as P from "../src/prover.ts"
import type { LessonId } from "../src/types.ts"
import { ANSWERS } from "./answers.ts"

const prop: fc.Arbitrary<P.Prop> = fc.letrec<{ p: P.Prop }>((tie) => ({
  p: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    fc.constantFrom(P.V("p"), P.V("q"), P.V("r"), P.T, P.F),
    tie("p").map(P.Not),
    fc.tuple(tie("p"), tie("p")).map(([a, b]) => P.And(a, b)),
    fc.tuple(tie("p"), tie("p")).map(([a, b]) => P.Or(a, b)),
    fc.tuple(tie("p"), tie("p")).map(([a, b]) => P.Imp(a, b)),
  ),
})).p

/** Guided random proof search: pick among tactics that make sense for the current goal. */
const randomProof = (theorem: P.Prop, picks: ReadonlyArray<number>): { script: string[]; closed: boolean } => {
  let state: P.ProofState = [{ hyps: [], target: theorem }]
  const script: string[] = []
  let n = 0
  for (const k of picks) {
    const g = state[0]
    if (!g) break
    const names = g.hyps.map((h) => h.name)
    const cands = [
      `intro h${n}`,
      "constructor",
      "left",
      "right",
      "assumption",
      "trivial",
      "contradiction",
      "exfalso",
      ...names.flatMap((h) => [`exact ${h}`, `apply ${h}`, `cases ${h} with h${n}a h${n}b`, ...names.map((h2) => `exact ${h} ${h2}`)]),
      ...names.flatMap((a) => names.map((b) => `exact ⟨${a}, ${b}⟩`)),
    ]
    const t = cands[k % cands.length]!
    const r = P.runTactic(state, t)
    n++
    if (!r.ok) continue
    state = r.state
    script.push(t)
  }
  return { script, closed: state.length === 0 }
}

describe("tactic prover (Proof Forge)", () => {
  it("soundness: every formula it proves is a tautology", () => {
    let proved = 0
    fc.assert(
      fc.property(prop, fc.array(fc.nat(), { minLength: 1, maxLength: 40 }), (theorem, picks) => {
        const { script, closed } = randomProof(theorem, picks)
        if (closed) {
          proved++
          expect(P.tautology(theorem), `${P.show(theorem)} by ${script.join("; ")}`).toBe(true)
          // and the recorded script replays to completion
          expect(P.runScript(theorem, script.join("\n")).complete).toBe(true)
        }
      }),
      { numRuns: 4000 },
    )
    expect(proved).toBeGreaterThan(50)
  })

  it("printing and parsing formulas round-trips", () => {
    fc.assert(
      fc.property(prop, (p) => {
        const back = P.parseProp(P.show(p))
        expect(back && P.equal(back, p)).toBe(true)
      }),
    )
  })

  it("dropping the last tactic of an accepted proof leaves it unfinished", () => {
    const scripts = ANSWERS.proofs.split("\n---\n")
    L.THEOREMS.forEach((t, k) => {
      const steps = P.splitScript(scripts[k]!)
      expect(P.runScript(t.statement, steps.join("\n")).complete).toBe(true)
      expect(P.runScript(t.statement, steps.slice(0, -1).join("\n")).complete).toBe(false)
    })
  })
})

describe("lesson validators", () => {
  it("accept the reference answers", () => {
    for (const [id, a] of Object.entries(ANSWERS)) expect(L.checkLesson(id as LessonId, a), id).toBeNull()
  })

  it("reject arbitrary strings (with overwhelming probability)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...L.LESSON_ORDER), fc.string({ maxLength: 40 }), (id, a) => {
        expect(L.checkLesson(id, a)).not.toBeNull()
      }),
    )
  })

  it("clamp's bug only shows above hi, and every accepted example is above hi", () => {
    fc.assert(
      fc.property(fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }), fc.integer({ min: 0, max: 500 }), (x, lo, w) => {
        const hi = lo + w
        expect(L.clampBuggy(x, lo, hi) !== L.clampSpec(x, lo, hi)).toBe(x > hi && hi !== lo)
        if (L.checkExamples(`${x},${lo},${hi}|2000`) === null) expect(x).toBeGreaterThan(hi)
      }),
    )
  })

  it("the leap-year bug is exactly the 400-year rule", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9999 }), (y) => {
        expect(L.leapBuggy(y) !== L.leapSpec(y)).toBe(y % 400 === 0)
      }),
    )
  })

  it("RLE: the reference encoder round-trips every string", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", "b", "c"), maxLength: 80 }), (s) => {
        expect(L.rleDecode(L.rleEncodeSpec(s))).toBe(s)
      }),
    )
  })

  it("RLE: the buggy encoder fails exactly when some run is 10 or longer", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", "b", "c"), maxLength: 40 }), fc.nat({ max: 25 }), (s, run) => {
        const t = s + "a".repeat(run)
        const longRun = /(.)\1{9}/.test(t)
        expect(L.rleDecode(L.rleEncodeBuggy(t)) !== t).toBe(longRun)
      }),
    )
  })

  it("RLE: generators matter — uniform letters miss the bug, runs of letters find and shrink it", () => {
    const roundtrip = L.RLE_PROPERTIES.find((p) => p.id === "roundtrip")!
    const holds = (s: string) => roundtrip.holds(L.rleEncodeBuggy, s)
    const letters = fc.string({ unit: fc.constantFrom("a", "b", "c"), maxLength: 30 })
    const runs = fc
      .array(fc.record({ c: fc.constantFrom("a", "b", "c"), n: fc.integer({ min: 1, max: 20 }) }), { maxLength: 6 })
      .map((rs) => rs.map((r) => r.c.repeat(r.n)).join(""))
    expect(fc.check(fc.property(letters, holds), { numRuns: 100, seed: 7 }).failed).toBe(false)
    for (const sd of [1, 2, 3, 4, 5]) {
      const out = fc.check(fc.property(runs, holds), { numRuns: 100, seed: sd })
      expect(out.failed).toBe(true)
      expect(L.checkProperties(`roundtrip:${out.counterexample![0]}`)).toBeNull()
    }
  })

  it("interleavings: only the real fixes survive the model checker", () => {
    expect(L.rmwCheck("none").violation?.kind).toBe("invariant")
    expect(L.rmwCheck("sleep").violation?.kind).toBe("invariant")
    expect(L.rmwCheck("lock").violation).toBeNull()
    expect(L.rmwCheck("cas").violation).toBeNull()
  })

  it("interleavings: BFS counterexamples are shortest — no random schedule breaks it faster", () => {
    const shortest = L.rmwCheck("none").violation!.trace.length - 1
    fc.assert(
      fc.property(fc.array(fc.constantFrom(0, 1), { minLength: 1, maxLength: 8 }), (sched) => {
        let s = L.rmwInit
        let steps = 0
        for (const p of sched) {
          const s2 = L.rmwStep("none", s, p)
          if (!s2) continue
          s = s2
          steps++
          if (L.rmwBad("none", s)) {
            expect(steps).toBeGreaterThanOrEqual(shortest)
            return
          }
        }
      }),
    )
  })

  it("invariants: mutual exclusion holds for test-and-set and fails for check-then-set", () => {
    expect(L.lockInvariants("atomic")).toContain("mutex")
    expect(L.lockInvariants("naive")).not.toContain("mutex")
    const naive = explore(L.lockSystem("naive"), { invariant: (s) => (L.LOCK_PREDICATES[0]!.holds(s) ? null : "mutex") })
    expect(naive.violation?.trace.length).toBeGreaterThan(2)
  })
})
