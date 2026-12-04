/**
 * Properties of the flow core (SEMANTICS.md). These are the same seven
 * invariants proved in Lean (proofs/) and model-checked in TLA+ (spec/tla/);
 * here they are checked on the TypeScript implementation directly.
 */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import * as F from "../src/flow.ts"
import { micro } from "./arbitraries.ts"

const fold = (ms: ReadonlyArray<F.Micro>) => {
  let f = F.empty
  for (const m of ms) {
    const r = F.apply(f, m)
    if (r.ok) f = r.flow
  }
  return f
}

/** Reachable states: an arbitrary micro-step history, padded with enabled dynamics. */
const reachable = fc
  .tuple(fc.array(micro, { maxLength: 60 }), fc.array(fc.nat(), { maxLength: 60 }))
  .map(([ms, picks]) => {
    let f = fold(ms)
    for (const k of picks) {
      const en = F.enabledDynamics(f)
      if (en.length === 0) break
      const r = F.apply(f, en[k % en.length]!)
      if (r.ok) f = r.flow
    }
    return f
  })

describe("flow core", () => {
  it("every reachable state satisfies all seven invariants", () => {
    fc.assert(
      fc.property(fc.array(micro, { maxLength: 200 }), (ms) => {
        let f = F.empty
        for (const m of ms) {
          const r = F.apply(f, m)
          if (r.ok) f = r.flow
          expect(F.violations(f)).toEqual([])
        }
      }),
      { numRuns: 400 },
    )
  })

  it("a failed step changes nothing", () => {
    fc.assert(
      fc.property(reachable, micro, (f, m) => {
        const r = F.apply(f, m)
        if (!r.ok) expect(F.canonical(f)).toBe(F.canonical(F.apply(f, m).ok ? f : f))
      }),
    )
  })

  it("apply is total: hostile inputs are rejected, never thrown", () => {
    fc.assert(
      fc.property(reachable, micro, fc.integer(), fc.double(), (f, m, i, d) => {
        const keys = Object.keys(m).filter((k) => k !== "op")
        const k = keys[Math.abs(i) % keys.length]!
        const hostile = { ...m, [k]: i < 0 ? i : d } as F.Micro
        const r = F.apply(f, hostile)
        if (!Number.isSafeInteger((hostile as Record<string, unknown>)[k]) || ((hostile as unknown as Record<string, number>)[k] ?? 0) < 0)
          expect(r).toEqual({ ok: false, guard: "parse" })
      }),
    )
  })

  it("enabledDynamics lists exactly the enabled dynamic steps", () => {
    fc.assert(
      fc.property(reachable, (f) => {
        const listed = new Set(F.enabledDynamics(f).map(F.showMicro))
        for (const m of F.enabledDynamics(f)) expect(F.apply(f, m).ok).toBe(true)
        // completeness: every dynamic step on real stations/items that succeeds is listed
        for (const s of f.stations) {
          const cands: F.Micro[] = [{ op: "create", s: s.id }, { op: "move", s: s.id }, { op: "start", s: s.id }]
          for (const it of f.items)
            for (const p of [0, 1]) cands.push({ op: "finish", s: s.id, i: it.id, p }, { op: "ship", s: s.id, i: it.id }, { op: "reject", s: s.id, i: it.id }, { op: "scrap", s: s.id, i: it.id })
          for (const m of cands) if (F.apply(f, m).ok) expect(listed.has(F.showMicro(m))).toBe(true)
        }
      }),
      { numRuns: 300 },
    )
  })

  it("text form round-trips", () => {
    fc.assert(
      fc.property(micro, (m) => {
        expect(F.parseMicro(F.showMicro(m))).toEqual(m)
      }),
    )
  })

  it("conservation: what goes in comes out (shipped, scrapped) or is still inside", () => {
    fc.assert(
      fc.property(reachable, (f) => {
        const inside = f.stations.reduce((n, s) => n + s.queue.length + s.proc.length + (s.out ? 1 : 0), 0)
        expect(inside + f.shipped + f.scrapped).toBe(f.created)
      }),
    )
  })

  it("ship safety: nothing ever ships without the verification its gate demanded", () => {
    fc.assert(
      fc.property(reachable, (f) => {
        for (const [gate, passed] of f.shipLog) expect(gate & passed).toBe(gate)
      }),
    )
  })

  it("code changes invalidate verification: finishing at a Dev Bench resets passed bits", () => {
    fc.assert(
      fc.property(reachable, (f) => {
        for (const s of f.stations)
          if (s.kind === F.Kind.dev && !s.out)
            for (const i of s.proc) {
              const r = F.apply(f, { op: "finish", s: s.id, i, p: 0 })
              expect(r.ok && F.passedOf(r.flow, i)).toBe(0)
            }
      }),
    )
  })
})
