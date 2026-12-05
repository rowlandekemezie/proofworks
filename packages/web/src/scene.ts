/**
 * What the 3D floor shows, as plain data: `buildScene` turns a View (the
 * same one the 2D renderer paints) into machines, belts and items placed in
 * tile units. The WebGL adapter only copies this onto meshes, so the whole
 * picture, including in-between animation frames, is a pure function of the
 * snapshot, the tick progress and the time.
 */
import { Flow, GRID_H, GRID_W, STATIONS, workFor, type Job, type Machine, type StationType, type Tech } from "@proofworks/kernel"
import { floorAt, project, rayAt, type Pose, type V3, type Viewport } from "./camera.ts"
import type { View } from "./render.ts"
import { COLORS, ITEM } from "./theme.ts"

type FlowT = Flow.Flow

// -------------------------------------------------------------- layout

/** Gap between a machine and its tile's edge. */
export const PAD = 0.1
/** Height of ports, belts and the intake slot. */
export const PORT_Y = 0.13
export const ITEM_SIZE = 0.1

const HEIGHT: Readonly<Record<number, number>> = {
  [Flow.Kind.intake]: 0.26,
  [Flow.Kind.spec]: 0.32,
  [Flow.Kind.dev]: 0.36,
  [Flow.Kind.check]: 0.4,
  [Flow.Kind.deploy]: 0.48,
  [Flow.Kind.discard]: 0.18,
}
export const heightOf = (type: StationType): number => HEIGHT[STATIONS[type].kind] ?? 0.32

export const portsOf = (kind: number): ReadonlyArray<0 | 1> =>
  kind === Flow.Kind.check ? [0, 1] : kind === Flow.Kind.deploy ? [1] : kind === Flow.Kind.discard ? [] : [0]

export const portPos = (m: { x: number; y: number }, port: 0 | 1): V3 =>
  port === 0 ? [m.x + 1 - PAD, PORT_Y, m.y + 0.5] : [m.x + 0.5, PORT_Y, m.y + 1 - PAD]
export const inputPos = (m: { x: number; y: number }): V3 => [m.x + PAD, PORT_Y, m.y + 0.5]

/** Control points of the belt from a port to another machine's intake (a cubic Bézier). */
export const beltCurve = (a: V3, port: 0 | 1, b: V3): readonly [V3, V3, V3, V3] => {
  const d = Math.max(0.35, Math.min(0.9, Math.hypot(b[0] - a[0], b[2] - a[2]) * 0.4))
  const c1: V3 = port === 0 ? [a[0] + d, a[1], a[2]] : [a[0], a[1], a[2] + d]
  return [a, c1, [b[0] - d, b[1], b[2]], b]
}

export const bezier = (c: readonly [V3, V3, V3, V3], t: number): V3 => {
  const s = 1 - t
  const w = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t] as const
  return [0, 1, 2].map((k) => w[0] * c[0][k]! + w[1] * c[1][k]! + w[2] * c[2][k]! + w[3] * c[3][k]!) as unknown as V3
}

// --------------------------------------------------------------- spec

export interface MachineSpec {
  readonly id: number
  readonly type: StationType
  readonly x: number
  readonly y: number
  readonly h: number
  readonly color: string
  readonly glyph: string
  readonly name: string
  readonly selected: boolean
  readonly blocked: boolean
  readonly needsCrew: boolean
  readonly busy: boolean
  readonly slots: number
  readonly used: number
  readonly queue: number
  readonly cap: number
  /** Ship gate: the colours of the checks it requires. */
  readonly gate: ReadonlyArray<string>
  readonly ports: ReadonlyArray<{ readonly port: 0 | 1; readonly p: V3 }>
  readonly input: V3 | null
}

export interface BeltSpec {
  readonly key: string
  readonly fail: boolean
  readonly c: readonly [V3, V3, V3, V3]
}

export interface ItemSpec {
  readonly id: number
  readonly p: V3
  readonly color: string
  /** 0 hides it: items grow in and shrink out rather than fade. */
  readonly scale: number
  readonly ring: "pass" | "fail" | null
  /** Work done, 0..1, for an item being processed. */
  readonly progress: number | null
  /** Turn about the vertical axis, radians. */
  readonly spin: number
}

export interface SceneSpec {
  readonly machines: ReadonlyArray<MachineSpec>
  readonly belts: ReadonlyArray<BeltSpec>
  readonly items: ReadonlyArray<ItemSpec>
  readonly ghost: { readonly x: number; readonly y: number; readonly h: number; readonly color: string; readonly free: boolean } | null
  readonly drag: { readonly c: readonly [V3, V3, V3, V3]; readonly fail: boolean } | null
  /** Showing a model-checker counterexample instead of the live floor. */
  readonly warn: boolean
}

// --------------------------------------------------------------- items

type Loc = { readonly st: number; readonly where: "queue" | "proc" | "out"; readonly k: number; readonly port: 0 | 1 }

export const locations = (f: FlowT): Map<number, Loc> => {
  const m = new Map<number, Loc>()
  for (const s of f.stations) {
    s.queue.forEach((i, k) => m.set(i, { st: s.id, where: "queue", k, port: 0 }))
    s.proc.forEach((i, k) => m.set(i, { st: s.id, where: "proc", k, port: 0 }))
    if (s.out) m.set(s.out.item, { st: s.id, where: "out", k: 0, port: s.out.port })
  }
  return m
}

/** Where an item rests: queued items line up on the machine's top in columns of five, work sits in the middle, output waits at the port. */
export const restPos = (f: FlowT, m: Machine, loc: Loc): V3 => {
  const top = heightOf(m.type) + ITEM_SIZE / 2
  switch (loc.where) {
    case "queue": {
      const col = Math.floor(loc.k / 5)
      return [m.x + PAD + 0.1 + col * 0.13, top, m.y + 1 - PAD - 0.1 - (loc.k % 5) * 0.13]
    }
    case "proc": {
      const n = Flow.station(f, loc.st)?.proc.length ?? 1
      return [m.x + 0.58 + (loc.k - (n - 1) / 2) * 0.16, top + 0.1, m.y + 0.56]
    }
    case "out": {
      const p = portPos(m, loc.port)
      return loc.port === 0 ? [p[0] + 0.09, p[1] - 0.02, p[2]] : [p[0], p[1] - 0.02, p[2] + 0.09]
    }
  }
}

export const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)

// --------------------------------------------------------------- build

const blockedAt = (flow: FlowT, st: NonNullable<ReturnType<typeof Flow.station>>): boolean => {
  if (st.out === null) return false
  const l = Flow.linkAt(flow, st.id, st.out.port)
  if (!l) return true
  const t = Flow.station(flow, l.to)
  return !t || t.queue.length >= t.cap
}

const GATE = ["unit", "prop", "model", "proof", "review"] as const

/** The scene for a view. `still` drops idle motion (spinning, bobbing) for reduced-motion users. */
export const buildScene = (v: View, still = false): SceneSpec => {
  const flow = v.ghost ?? v.game.flow
  const prevFlow = v.ghost ? null : (v.prev?.flow ?? null)
  const byId = new Map(v.game.machines.map((m) => [m.id, m]))
  const jobs = new Map(v.game.jobs.map((j) => [j.id, j]))
  const prevJobs = new Map((v.prev?.jobs ?? []).map((j) => [j.id, j]))

  const machines: MachineSpec[] = []
  for (const m of v.game.machines) {
    const st = Flow.station(flow, m.id)
    if (!st) continue
    const spec = STATIONS[m.type]
    machines.push({
      id: m.id,
      type: m.type,
      x: m.x,
      y: m.y,
      h: heightOf(m.type),
      color: spec.color,
      glyph: spec.glyph,
      name: spec.name,
      selected: v.selected === m.id,
      blocked: blockedAt(flow, st),
      needsCrew: spec.crew !== "none" && st.slots === 0,
      busy: st.proc.length > 0,
      slots: spec.crew !== "none" || m.type === "ship" ? st.slots : 0,
      used: st.proc.length,
      queue: m.type === "inbox" ? 0 : st.queue.length,
      cap: m.type === "inbox" ? 0 : st.cap,
      gate: m.type === "ship" ? GATE.filter((_, i) => (st.param & (1 << i)) !== 0).map((t) => STATIONS[t].color) : [],
      ports: portsOf(st.kind).map((port) => ({ port, p: portPos(m, port) })),
      input: m.type === "inbox" ? null : inputPos(m),
    })
  }

  const belts: BeltSpec[] = []
  for (const l of flow.links) {
    const a = byId.get(l.from)
    const b = byId.get(l.to)
    if (!a || !b) continue
    belts.push({ key: `${l.from}:${l.port}:${l.to}`, fail: l.port === 1, c: beltCurve(portPos(a, l.port), l.port, inputPos(b)) })
  }

  // items: interpolate from where they were at the previous tick
  const now = locations(flow)
  const before = prevFlow ? locations(prevFlow) : new Map<number, Loc>()
  const a = ease(clamp01(v.alpha))
  const items: ItemSpec[] = []
  const colorOf = (j: Job | undefined): string => ITEM[j?.kind ?? "feature"]
  const ringOf = (j: Job | undefined, passed: number): ItemSpec["ring"] =>
    j && j.known[0] + j.known[1] + j.known[2] + j.known[3] > 0 ? "fail" : passed > 0 ? "pass" : null
  const idle = (id: number, k: number): number => (still ? 0 : v.time * k + id * 0.7)

  for (const [id, loc] of now) {
    const m = byId.get(loc.st)
    if (!m) continue
    const j = jobs.get(id)
    const to = restPos(flow, m, loc)
    const old = before.get(id)
    const om = old ? byId.get(old.st) : undefined
    let p: V3 = to
    let scale = 1
    if (old && om && prevFlow) {
      const from = restPos(prevFlow, om, old)
      const link = old.where === "out" && old.st !== loc.st ? Flow.linkAt(prevFlow, old.st, old.port) : null
      if (link && link.to === loc.st) {
        // ride the belt, then hop up onto the next machine
        const c = beltCurve(from, old.port, inputPos(m))
        const ride = 0.78
        p = a < ride ? bezier(c, a / ride) : lerp(c[3], to, (a - ride) / (1 - ride))
        if (a >= ride) p = [p[0], p[1] + Math.sin(((a - ride) / (1 - ride)) * Math.PI) * 0.12, p[2]]
      } else if (from[0] !== to[0] || from[1] !== to[1] || from[2] !== to[2]) {
        p = lerp(from, to, a)
        p = [p[0], p[1] + Math.sin(a * Math.PI) * 0.1, p[2]]
      }
    } else if (prevFlow) {
      // new arrival: drop in from above
      p = [to[0], to[1] + (1 - a) * 0.5, to[2]]
      scale = 0.3 + 0.7 * a
    }
    let progress: number | null = null
    if (loc.where === "proc" && j && !v.ghost) {
      const total = Math.max(1, workFor(m.type, j, v.game.techs as ReadonlyArray<Tech>))
      progress = 1 - Math.min(1, j.work / total)
      if (!still) p = [p[0], p[1] + Math.sin(v.time * 3 + id) * 0.012, p[2]]
    }
    items.push({ id, p, color: colorOf(j), scale, ring: ringOf(j, Flow.passedOf(flow, id)), progress, spin: loc.where === "proc" ? idle(id, 1.4) : 0 })
  }
  // departures: shipped work lifts off, scrapped work sinks into the bin
  if (prevFlow)
    for (const [id, old] of before) {
      if (now.has(id)) continue
      const m = byId.get(old.st)
      if (!m) continue
      const from = restPos(prevFlow, m, old)
      const shipped = m.type === "ship"
      const p: V3 = shipped ? [from[0] + a * 0.5, from[1] + a * 1.1, from[2] - a * 0.2] : [from[0], from[1] - a * 0.25, from[2]]
      items.push({ id, p, color: colorOf(prevJobs.get(id)), scale: 1 - a, ring: shipped ? "pass" : null, progress: null, spin: shipped ? a * 3 : 0 })
    }

  let ghost: SceneSpec["ghost"] = null
  if (v.tool.kind === "build" && v.hover) {
    const free = !v.game.machines.some((m) => m.x === v.hover!.x && m.y === v.hover!.y)
    ghost = { x: v.hover.x, y: v.hover.y, h: heightOf(v.tool.type), color: free ? STATIONS[v.tool.type].color : COLORS.fail, free }
  }

  let drag: SceneSpec["drag"] = null
  if (v.drag) {
    const m = byId.get(v.drag.from)
    if (m) drag = { c: beltCurve(portPos(m, v.drag.port), v.drag.port, [v.drag.x, PORT_Y, v.drag.y]), fail: v.drag.port === 1 }
  }

  return { machines, belts, items, ghost, drag, warn: v.ghost !== null }
}

// ------------------------------------------------------------- picking

export type Pick =
  | { readonly kind: "port"; readonly id: number; readonly port: 0 | 1 }
  | { readonly kind: "machine"; readonly id: number; readonly tile: { readonly x: number; readonly y: number } }
  | { readonly kind: "tile"; readonly tile: { readonly x: number; readonly y: number } }
  | { readonly kind: "none" }

/** Distance along a ray to an axis-aligned box, or null when it misses (slab method). */
const hitBox = (o: V3, d: V3, lo: V3, hi: V3): number | null => {
  let t0 = 0
  let t1 = Infinity
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-9) {
      if (o[k]! < lo[k]! || o[k]! > hi[k]!) return null
      continue
    }
    const a = (lo[k]! - o[k]!) / d[k]!
    const b = (hi[k]! - o[k]!) / d[k]!
    t0 = Math.max(t0, Math.min(a, b))
    t1 = Math.min(t1, Math.max(a, b))
    if (t0 > t1) return null
  }
  return t0
}

/**
 * What is under a screen point: a port handle (within `portRadius` pixels),
 * else the nearest machine the ray hits, else the floor tile.
 */
export const pick = (pose: Pose, vp: Viewport, sx: number, sy: number, machines: ReadonlyArray<MachineSpec>, portRadius = 14): Pick => {
  let best: Pick = { kind: "none" }
  let bestD = portRadius
  for (const m of machines)
    for (const { port, p } of m.ports) {
      const s = project(pose, vp, p)
      if (!s) continue
      const d = Math.hypot(s[0] - sx, s[1] - sy)
      if (d <= bestD) {
        bestD = d
        best = { kind: "port", id: m.id, port }
      }
    }
  if (best.kind === "port") return best
  const { o, d } = rayAt(pose, vp, sx, sy)
  let near = Infinity
  for (const m of machines) {
    const t = hitBox(o, d, [m.x + PAD, 0, m.y + PAD], [m.x + 1 - PAD, m.h, m.y + 1 - PAD])
    if (t !== null && t < near) {
      near = t
      best = { kind: "machine", id: m.id, tile: { x: m.x, y: m.y } }
    }
  }
  if (best.kind === "machine") return best
  const f = floorAt(pose, vp, sx, sy)
  if (!f) return best
  const x = Math.floor(f[0])
  const y = Math.floor(f[1])
  return x >= 0 && y >= 0 && x < GRID_W && y < GRID_H ? { kind: "tile", tile: { x, y } } : best
}

/** The tile a pick lands on, if any. */
export const tileOf = (p: Pick): { readonly x: number; readonly y: number } | null => (p.kind === "machine" || p.kind === "tile" ? p.tile : null)
