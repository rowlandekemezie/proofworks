/**
 * The 3D floor's math, as properties. The camera is plain data and every
 * gesture is a pure function of it, so we can say exactly what each gesture
 * promises (the floor point under your finger stays under your finger) and
 * check it for arbitrary poses, screens and touches. The scene builder is
 * checked against real kernel runs.
 */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { GRID_H, GRID_W, type State } from "@proofworks/kernel"
import {
  LIMITS,
  autoFocus,
  clampPose,
  fitPose,
  floorAt,
  gamePose,
  orbitBy,
  panBy,
  pinch,
  project,
  rotateAt,
  zoomAt,
  type Pose,
  type V2,
  type Viewport,
} from "../src/camera.ts"
import { buildScene, inputPos, pick, portPos, restPos, locations, type ItemSpec } from "../src/scene.ts"
import { demoFrames } from "../src/demo.ts"
import { labFrames } from "../src/lab.ts"
import type { View } from "../src/render.ts"

const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol

const pose: fc.Arbitrary<Pose> = fc.record({
  tx: fc.double({ min: 0, max: GRID_W, noNaN: true }),
  tz: fc.double({ min: 0, max: GRID_H, noNaN: true }),
  yaw: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  pitch: fc.double({ min: LIMITS.pitchMin, max: LIMITS.pitchMax, noNaN: true }),
  dist: fc.double({ min: LIMITS.distMin, max: 30, noNaN: true }),
})
const viewport: fc.Arbitrary<Viewport> = fc.record({ w: fc.integer({ min: 240, max: 2000 }), h: fc.integer({ min: 240, max: 1400 }) })
/** A point on screen, as fractions of the viewport (kept off the very edge and away from the horizon). */
const spot = fc.tuple(fc.double({ min: 0.05, max: 0.95, noNaN: true }), fc.double({ min: 0.35, max: 0.95, noNaN: true }))
const at = (vp: Viewport, s: readonly [number, number]): V2 => [s[0] * vp.w, s[1] * vp.h]
/** The target stayed strictly inside the clamp box, so no clamp altered the gesture. */
const unclamped = (p: Pose) => p.tx > -LIMITS.margin + 1e-6 && p.tx < GRID_W + LIMITS.margin - 1e-6 && p.tz > -LIMITS.margin + 1e-6 && p.tz < GRID_H + LIMITS.margin - 1e-6

describe("camera", () => {
  it("projecting the floor point under a pixel lands back on that pixel", () => {
    fc.assert(
      fc.property(pose, viewport, spot, (p, vp, s) => {
        const [sx, sy] = at(vp, s)
        const f = floorAt(p, vp, sx, sy)
        fc.pre(f !== null)
        const back = project(p, vp, [f![0], 0, f![1]])
        expect(back).not.toBeNull()
        expect(close(back![0], sx, 1e-6 * vp.w) && close(back![1], sy, 1e-6 * vp.h)).toBe(true)
      }),
    )
  })

  it("panning keeps the floor point under the finger under the finger", () => {
    fc.assert(
      fc.property(pose, viewport, spot, spot, (p, vp, s0, s1) => {
        const from = at(vp, s0)
        const to = at(vp, s1)
        const a = floorAt(p, vp, from[0], from[1])
        const q = panBy(p, vp, from, to)
        fc.pre(a !== null && unclamped(q) && q !== p)
        const b = floorAt(q, vp, to[0], to[1])!
        expect(close(a![0], b[0], 1e-6 * p.dist) && close(a![1], b[1], 1e-6 * p.dist)).toBe(true)
      }),
    )
  })

  it("zooming and turning keep the point under the gesture fixed", () => {
    fc.assert(
      fc.property(pose, viewport, spot, fc.double({ min: 0.5, max: 2, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (p, vp, s, factor, turn) => {
        const c = at(vp, s)
        const a = floorAt(p, vp, c[0], c[1])
        fc.pre(a !== null)
        for (const q of [zoomAt(p, vp, factor, c), rotateAt(p, vp, turn, c)]) {
          if (!unclamped(q) || q.dist <= LIMITS.distMin || q.dist >= LIMITS.distMax) continue
          const b = floorAt(q, vp, c[0], c[1])
          expect(b).not.toBeNull()
          expect(close(a![0], b![0], 1e-6 * p.dist) && close(a![1], b![1], 1e-6 * p.dist)).toBe(true)
        }
      }),
    )
  })

  it("no gesture sequence, however wild, leaves the limits or produces a non-number", () => {
    const gesture = fc.oneof(
      fc.tuple(fc.constant("pan" as const), spot, spot),
      fc.tuple(fc.constant("zoom" as const), spot, fc.double({ min: 0.01, max: 100, noNaN: true })),
      fc.tuple(fc.constant("turn" as const), spot, fc.double({ min: -10, max: 10, noNaN: true })),
      fc.tuple(fc.constant("orbit" as const), fc.double({ min: -5, max: 5, noNaN: true }), fc.double({ min: -5, max: 5, noNaN: true })),
      fc.tuple(fc.constant("pinch" as const), fc.tuple(spot, spot), fc.tuple(spot, spot)),
    )
    fc.assert(
      fc.property(pose, viewport, fc.array(gesture, { maxLength: 30 }), (p0, vp, gs) => {
        let p = clampPose(p0)
        for (const g of gs) {
          p =
            g[0] === "pan" ? panBy(p, vp, at(vp, g[1]), at(vp, g[2]))
            : g[0] === "zoom" ? zoomAt(p, vp, g[2], at(vp, g[1]))
            : g[0] === "turn" ? rotateAt(p, vp, g[2], at(vp, g[1]))
            : g[0] === "orbit" ? orbitBy(p, g[1], g[2])
            : pinch(p, vp, at(vp, g[1][0]), at(vp, g[1][1]), at(vp, g[2][0]), at(vp, g[2][1]))
          expect(Object.values(p).every(Number.isFinite)).toBe(true)
          expect(clampPose(p)).toEqual(p)
        }
      }),
    )
  })

  it("two fingers that do not move leave the camera where it is", () => {
    fc.assert(
      fc.property(pose, viewport, spot, spot, (p, vp, a, b) => {
        const q = pinch(p, vp, at(vp, a), at(vp, b), at(vp, a), at(vp, b))
        for (const k of ["tx", "tz", "pitch", "dist"] as const) expect(close(q[k], p[k], 1e-9)).toBe(true)
        // the same heading, whichever way round it is written (π and -π)
        expect(close(Math.cos(q.yaw), Math.cos(p.yaw), 1e-9) && close(Math.sin(q.yaw), Math.sin(p.yaw), 1e-9)).toBe(true)
      }),
    )
  })

  it("the fitted camera shows the whole focus, machine tops included, on any screen", () => {
    const focus = fc
      .tuple(fc.double({ min: 0, max: 12, noNaN: true }), fc.double({ min: 0, max: 7, noNaN: true }), fc.double({ min: 2, max: 16, noNaN: true }), fc.double({ min: 2, max: 10, noNaN: true }))
      .map(([x0, y0, w, h]) => ({ x0, y0, x1: Math.min(GRID_W, x0 + w), y1: Math.min(GRID_H, y0 + h) }))
    fc.assert(
      fc.property(focus, viewport, fc.option(fc.double({ min: -Math.PI, max: Math.PI, noNaN: true })), fc.double({ min: 0.5, max: 1.4, noNaN: true }), (f, vp, yaw, pitch) => {
        const p = fitPose(f, vp, { yaw: yaw ?? undefined, pitch })
        for (const y of [0, 0.5])
          for (const [x, z] of [[f.x0, f.y0], [f.x1, f.y0], [f.x0, f.y1], [f.x1, f.y1]] as const) {
            const s = project(p, vp, [x, y, z])
            expect(s).not.toBeNull()
            expect(s![0] >= -0.5 && s![0] <= vp.w + 0.5 && s![1] >= -0.5 && s![1] <= vp.h + 0.5).toBe(true)
          }
      }),
      { numRuns: 60 },
    )
  })

  it("the default frame holds every machine and stays on the grid", () => {
    const tiles = fc.array(fc.record({ x: fc.nat({ max: GRID_W - 1 }), y: fc.nat({ max: GRID_H - 1 }) }), { maxLength: 20 })
    fc.assert(
      fc.property(tiles, (ms) => {
        const f = autoFocus(ms)
        expect(f.x0 >= 0 && f.y0 >= 0 && f.x1 <= GRID_W && f.y1 <= GRID_H).toBe(true)
        expect(f.x1 - f.x0 >= Math.min(8, GRID_W) - 1e-9 && f.y1 - f.y0 >= Math.min(6, GRID_H) - 1e-9).toBe(true)
        for (const m of ms) expect(m.x >= f.x0 && m.x + 1 <= f.x1 && m.y >= f.y0 && m.y + 1 <= f.y1).toBe(true)
      }),
    )
  })
})

// ---------------------------------------------------------------- scene

const RUNS: ReadonlyArray<ReadonlyArray<State>> = [demoFrames(0, 160), labFrames(15, 120), labFrames(3, 120)]
const frame = fc.nat({ max: RUNS.length - 1 }).chain((r) => fc.tuple(fc.constant(r), fc.integer({ min: 1, max: RUNS[r]!.length - 1 })))
const viewAt = (r: number, i: number, alpha: number): View => ({
  game: RUNS[r]![i]!,
  prev: RUNS[r]![i - 1]!,
  alpha,
  time: 0,
  tool: { kind: "select" },
  hover: null,
  selected: null,
  drag: null,
  ghost: null,
})
const byItem = (items: ReadonlyArray<ItemSpec>) => new Map(items.filter((it) => it.scale > 0).map((it) => [it.id, it]))
const near = (a: readonly number[], b: readonly number[]) => a.every((x, k) => close(x, b[k]!, 1e-9))

describe("scene", () => {
  it("between ticks, every item starts where it was and ends where it is, and nothing is drawn twice", () => {
    fc.assert(
      fc.property(frame, ([r, i]) => {
        const s = RUNS[r]![i]!
        const prev = RUNS[r]![i - 1]!
        const machines = new Map(s.machines.map((m) => [m.id, m]))
        const now = locations(s.flow)
        const before = locations(prev.flow)
        const start = byItem(buildScene(viewAt(r, i, 0), true).items)
        const end = buildScene(viewAt(r, i, 1), true)
        const ids = end.items.filter((it) => it.scale > 0).map((it) => it.id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(new Set(ids)).toEqual(new Set(now.keys()))
        for (const [id, loc] of now) {
          const m = machines.get(loc.st)!
          const it = byItem(end.items).get(id)!
          expect(near(it.p, restPos(s.flow, m, loc))).toBe(true)
          // resting inside its own station's tile
          expect(it.p[0] >= m.x && it.p[0] <= m.x + 1 && it.p[2] >= m.y && it.p[2] <= m.y + 1).toBe(true)
          const old = before.get(id)
          if (old) expect(near(start.get(id)!.p, restPos(prev.flow, machines.get(old.st)!, old))).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })

  it("every position is a finite point at any moment between ticks", () => {
    fc.assert(
      fc.property(frame, fc.double({ min: 0, max: 1, noNaN: true }), ([r, i], a) => {
        for (const it of buildScene(viewAt(r, i, a)).items) expect(it.p.every(Number.isFinite) && it.scale >= 0 && it.scale <= 1).toBe(true)
      }),
      { numRuns: 200 },
    )
  })

  it("one belt per link, from the sending port to the receiving intake", () => {
    fc.assert(
      fc.property(frame, ([r, i]) => {
        const s = RUNS[r]![i]!
        const scene = buildScene(viewAt(r, i, 1), true)
        const machines = new Map(s.machines.map((m) => [m.id, m]))
        expect(scene.belts.length).toBe(s.flow.links.length)
        for (const l of s.flow.links) {
          const b = scene.belts.find((x) => x.key === `${l.from}:${l.port}:${l.to}`)!
          expect(near(b.c[0], portPos(machines.get(l.from)!, l.port)) && near(b.c[3], inputPos(machines.get(l.to)!))).toBe(true)
          expect(b.fail).toBe(l.port === 1)
        }
      }),
      { numRuns: 60 },
    )
  })

  it("tapping a machine's top picks that machine, and tapping a port picks that port", () => {
    fc.assert(
      fc.property(frame, viewport, ([r, i], vp) => {
        const s = RUNS[r]![i]!
        const scene = buildScene(viewAt(r, i, 1), true)
        const p = gamePose(s.machines, vp)
        for (const m of scene.machines) {
          const top = project(p, vp, [m.x + 0.5, m.h, m.y + 0.5])!
          expect(pick(p, vp, top[0], top[1], scene.machines, 0)).toEqual({ kind: "machine", id: m.id, tile: { x: m.x, y: m.y } })
          for (const port of m.ports) {
            const sp = project(p, vp, port.p)!
            expect(pick(p, vp, sp[0], sp[1], scene.machines)).toEqual({ kind: "port", id: m.id, port: port.port })
          }
        }
      }),
      { numRuns: 40 },
    )
  })
})
