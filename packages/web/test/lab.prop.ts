/**
 * The landing page's Pipeline Lab shows numbers from the real kernel. These
 * properties keep it honest: what it animates is exactly what a replay of
 * the same commands produces in the game, and the server would score it
 * the same way.
 */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { audit, fingerprint, run } from "@proofworks/kernel"
import { playhead } from "../src/demo.ts"
import { ALL_MASKS, LAB_SEED, LAB_STAGES, catchRates, combinedCatch, dominators, frontier, labFocus, labFrames, labName, labResult, labScript, verdict } from "../src/lab.ts"
import { panGeometry } from "../src/render.ts"

const mask = fc.integer({ min: 0, max: 15 })

describe("pipeline lab", () => {
  it("every pipeline's build script is accepted by the kernel, and every frame keeps the invariants", () => {
    fc.assert(
      fc.property(mask, fc.integer({ min: 0, max: 120 }), (m, ticks) => {
        const replay = run({ v: 1, scenario: "sandbox", seed: LAB_SEED, log: [...labScript(m), ticks] })
        expect(replay.rejected).toBe(0)
        const frames = labFrames(m, ticks)
        expect(fingerprint(frames.at(-1)!)).toBe(fingerprint(replay.state))
        for (const f of frames) expect(audit(f)).toEqual([])
      }),
      { numRuns: 40 },
    )
  })

  it("a pipeline's gate demands exactly its chosen stages, and nothing ships without them", () => {
    fc.assert(
      fc.property(mask, (m) => {
        const last = labFrames(m, 150).at(-1)!
        for (const [gate, passed] of last.flow.shipLog) {
          expect(gate).toBe(m)
          expect(gate & passed).toBe(gate)
        }
      }),
      { numRuns: 16 },
    )
  })

  it("results summarise the final frame, and every pipeline has its own name", () => {
    const names = new Set(ALL_MASKS.map(labName))
    expect(names.size).toBe(16)
    fc.assert(
      fc.property(mask, (m) => {
        const frames = labFrames(m, 80)
        const r = labResult(m, frames)
        const s = frames.at(-1)!
        expect(r.shipped).toBe(s.stats.shipped)
        expect(r.incidents).toBe(s.stats.incidents)
        expect(LAB_STAGES.every((st) => labName(m).includes(st.short) === ((m & st.bit) !== 0))).toBe(true)
      }),
      { numRuns: 16 },
    )
  })
})

const result = (m: number) =>
  fc.record({
    mask: fc.constant(m),
    shipped: fc.integer({ min: 0, max: 60 }),
    incidents: fc.integer({ min: 0, max: 20 }),
    escaped: fc.integer({ min: 0, max: 20 }),
    leadTime: fc.option(fc.integer({ min: 1, max: 200 }), { nil: null }),
    reputation: fc.integer({ min: 0, max: 100 }),
  })
const resultSet = fc.uniqueArray(fc.integer({ min: 0, max: 15 }), { minLength: 1, maxLength: 16 }).chain((ms) => fc.tuple(...ms.map(result)))

describe("pipeline lab: comparing pipelines", () => {
  it("the frontier is never dominated, and everything off it is dominated by something on it", () => {
    fc.assert(
      fc.property(resultSet, (all) => {
        const front = frontier(all)
        expect(front.length).toBeGreaterThan(0)
        for (const f of front) expect(dominators(f, all)).toEqual([])
        for (const r of all)
          if (!front.includes(r)) expect(front.some((f) => dominators(r, all).includes(f))).toBe(true)
      }),
    )
  })

  it("the verdict calls a pipeline dominated exactly when another beats it", () => {
    fc.assert(
      fc.property(resultSet, (all) => {
        for (const r of all) expect(verdict(r, all).startsWith("Dominated")).toBe(dominators(r, all).length > 0)
      }),
    )
  })

  it("adding a stage never lowers the chance of catching any class of defect", () => {
    fc.assert(
      fc.property(mask, fc.constantFrom(...LAB_STAGES), (m, st) => {
        const before = combinedCatch(m)
        const after = combinedCatch(m | st.bit)
        for (let c = 0; c < 4; c++) expect(after[c]!).toBeGreaterThanOrEqual(before[c]!)
        combinedCatch(st.bit).forEach((v, c) => expect(v).toBeCloseTo(catchRates(st.type)[c]!, 9))
      }),
    )
    expect(combinedCatch(0)).toEqual([0, 0, 0, 0])
  })
})

describe("landing canvases", () => {
  it("the pan camera keeps tiles legible and never leaves the window it was given", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 120, max: 1600 }),
        fc.integer({ min: 90, max: 900 }),
        mask,
        fc.double({ min: 0, max: 1e5, noNaN: true }),
        fc.integer({ min: 12, max: 48 }),
        (w, h, m, t, minTile) => {
          const f = labFocus(m)
          const g = panGeometry(w, h, f, t, minTile)
          const fit = Math.min(w / (f.x1 - f.x0), h / (f.y1 - f.y0))
          expect(g.tile).toBeCloseTo(fit >= minTile ? fit : Math.max(fit, Math.min(minTile, h / (f.y1 - f.y0))), 6)
          if (fit < minTile && g.tile > fit + 1e-9) {
            // panning: the screen spans tiles [left, right] inside the window
            const left = -g.ox / g.tile
            const right = (w - g.ox) / g.tile
            expect(left).toBeGreaterThanOrEqual(f.x0 - 1e-6)
            expect(right).toBeLessThanOrEqual(f.x1 + 1e-6)
          }
        },
      ),
    )
  })

  it("the playhead plays every frame in order, then holds the last one", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 400 }), fc.integer({ min: 10, max: 500 }), fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 1e7 }), (count, tickMs, holdMs, ms) => {
        const { index, alpha } = playhead(ms, count, tickMs, holdMs)
        expect(Number.isInteger(index) && index >= 0 && index < count).toBe(true)
        expect(alpha >= 0 && alpha <= 1).toBe(true)
        const into = ms % (count * tickMs + holdMs)
        expect(index).toBe(Math.min(count - 1, Math.floor(into / tickMs)))
      }),
    )
  })
})
