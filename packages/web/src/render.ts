/**
 * Canvas renderer. `draw` is a pure function of a View (plain data) onto a
 * 2D context: the same snapshot always paints the same picture.
 */
import { Flow, GRID_H, GRID_W, STATIONS, workFor, type Job, type Machine, type State, type Tech } from "@proofworks/kernel"
import type { Drag, Tool } from "./machine.ts"

type FlowT = Flow.Flow

export interface Geometry {
  readonly tile: number
  readonly ox: number
  readonly oy: number
  readonly width: number
  readonly height: number
}

export const geometry = (width: number, height: number): Geometry => {
  const tile = Math.max(28, Math.floor(Math.min(width / GRID_W, height / GRID_H)))
  return { tile, ox: Math.floor((width - tile * GRID_W) / 2), oy: Math.floor((height - tile * GRID_H) / 2), width, height }
}

export const tileAt = (g: Geometry, px: number, py: number): { x: number; y: number } | null => {
  const x = Math.floor((px - g.ox) / g.tile)
  const y = Math.floor((py - g.oy) / g.tile)
  return x >= 0 && y >= 0 && x < GRID_W && y < GRID_H ? { x, y } : null
}

export interface Box {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly cx: number
  readonly cy: number
}

export const boxOf = (g: Geometry, m: { x: number; y: number }): Box => {
  const pad = Math.round(g.tile * 0.09)
  const x = g.ox + m.x * g.tile + pad
  const y = g.oy + m.y * g.tile + pad
  const w = g.tile - 2 * pad
  return { x, y, w, h: w, cx: x + w / 2, cy: y + w / 2 }
}

export const portPoint = (b: Box, port: 0 | 1): readonly [number, number] => (port === 0 ? [b.x + b.w, b.cy] : [b.cx, b.y + b.h])
export const inputPoint = (b: Box): readonly [number, number] => [b.x, b.cy]

/** Which port handle (if any) is under the pointer. */
export const portHit = (g: Geometry, machines: ReadonlyArray<Machine>, flow: FlowT, px: number, py: number): { id: number; port: 0 | 1 } | null => {
  const r = Math.max(7, g.tile * 0.13)
  for (const m of machines) {
    const st = Flow.station(flow, m.id)
    if (!st || st.kind === Flow.Kind.discard) continue
    const ports: ReadonlyArray<0 | 1> = st.kind === Flow.Kind.check ? [0, 1] : st.kind === Flow.Kind.deploy ? [1] : [0]
    for (const p of ports) {
      const [x, y] = portPoint(boxOf(g, m), p)
      if ((px - x) ** 2 + (py - y) ** 2 <= r * r) return { id: m.id, port: p }
    }
  }
  return null
}

export const machineAt = (machines: ReadonlyArray<Machine>, tile: { x: number; y: number } | null): Machine | undefined =>
  tile ? machines.find((m) => m.x === tile.x && m.y === tile.y) : undefined

// ------------------------------------------------------------- palette

export const COLORS = {
  bg: "#0b1020",
  grid: "rgba(148,163,184,0.07)",
  gridMajor: "rgba(148,163,184,0.12)",
  card: "#151c33",
  cardHi: "#1c2545",
  edge: "rgba(148,163,184,0.25)",
  text: "#e2e8f0",
  dim: "#8592ad",
  pass: "#4ade80",
  fail: "#f87171",
  belt: "rgba(203,213,225,0.45)",
  feature: "#fbbf24",
  bug: "#38bdf8",
  hotfix: "#fb7185",
  select: "#a78bfa",
  warn: "#f59e0b",
} as const

const kindColor = (j: Job | undefined): string => (j?.kind === "bug" ? COLORS.bug : j?.kind === "hotfix" ? COLORS.hotfix : COLORS.feature)

// --------------------------------------------------------------- items

type Loc = { readonly st: number; readonly where: "queue" | "proc" | "out"; readonly k: number; readonly port: 0 | 1 }

const locations = (f: FlowT): Map<number, Loc> => {
  const m = new Map<number, Loc>()
  for (const s of f.stations) {
    s.queue.forEach((i, k) => m.set(i, { st: s.id, where: "queue", k, port: 0 }))
    s.proc.forEach((i, k) => m.set(i, { st: s.id, where: "proc", k, port: 0 }))
    if (s.out) m.set(s.out.item, { st: s.id, where: "out", k: 0, port: s.out.port })
  }
  return m
}

const itemPos = (g: Geometry, f: FlowT, boxes: ReadonlyMap<number, Box>, loc: Loc): readonly [number, number] => {
  const b = boxes.get(loc.st)
  if (!b) return [0, 0]
  const c = g.tile * 0.13
  switch (loc.where) {
    case "queue": {
      const col = Math.floor(loc.k / 5)
      return [b.x + c * 0.75 + col * c * 0.95, b.y + b.h - c * 0.8 - (loc.k % 5) * c * 0.95]
    }
    case "proc": {
      const n = Flow.station(f, loc.st)?.proc.length ?? 1
      return [b.cx + c * 0.6 + (loc.k - (n - 1) / 2) * c * 1.25, b.cy + c * 0.55]
    }
    case "out":
      return portPoint(b, loc.port)
  }
}

const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

// ---------------------------------------------------------------- view

export interface View {
  readonly game: State
  readonly prev: State | null
  /** 0..1: how far we are between the previous tick and the current one. */
  readonly alpha: number
  /** Seconds, for belt animation. */
  readonly time: number
  readonly tool: Tool
  readonly hover: { x: number; y: number } | null
  readonly selected: number | null
  readonly drag: Drag
  /** When set, draw this flow (a model-checker counterexample frame) instead of the live one. */
  readonly ghost: FlowT | null
}

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

const belt = (ctx: CanvasRenderingContext2D, a: readonly [number, number], port: 0 | 1, b: readonly [number, number], tile: number) => {
  const d = tile * 0.6
  ctx.beginPath()
  ctx.moveTo(a[0], a[1])
  const c1 = port === 0 ? [a[0] + d, a[1]] : [a[0], a[1] + d]
  ctx.bezierCurveTo(c1[0]!, c1[1]!, b[0] - d, b[1], b[0], b[1])
}

export const draw = (ctx: CanvasRenderingContext2D, g: Geometry, v: View): void => {
  const flow = v.ghost ?? v.game.flow
  const prevFlow = v.ghost ? null : (v.prev?.flow ?? null)
  const machines = v.game.machines
  const boxes = new Map(machines.map((m) => [m.id, boxOf(g, m)]))
  const jobs = new Map(v.game.jobs.map((j) => [j.id, j]))
  const prevJobs = new Map((v.prev?.jobs ?? []).map((j) => [j.id, j]))
  const T = g.tile

  // floor
  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, g.width, g.height)
  for (let x = 0; x <= GRID_W; x++) {
    ctx.strokeStyle = x % 4 === 0 ? COLORS.gridMajor : COLORS.grid
    ctx.beginPath()
    ctx.moveTo(g.ox + x * T + 0.5, g.oy)
    ctx.lineTo(g.ox + x * T + 0.5, g.oy + GRID_H * T)
    ctx.stroke()
  }
  for (let y = 0; y <= GRID_H; y++) {
    ctx.strokeStyle = y % 4 === 0 ? COLORS.gridMajor : COLORS.grid
    ctx.beginPath()
    ctx.moveTo(g.ox, g.oy + y * T + 0.5)
    ctx.lineTo(g.ox + GRID_W * T, g.oy + y * T + 0.5)
    ctx.stroke()
  }

  // belts
  ctx.lineWidth = Math.max(2, T * 0.045)
  for (const l of flow.links) {
    const a = boxes.get(l.from)
    const b = boxes.get(l.to)
    if (!a || !b) continue
    ctx.strokeStyle = l.port === 0 ? COLORS.belt : "rgba(248,113,113,0.55)"
    ctx.setLineDash([T * 0.12, T * 0.1])
    ctx.lineDashOffset = -v.time * T * 0.6
    belt(ctx, portPoint(a, l.port), l.port, inputPoint(b), T)
    ctx.stroke()
  }
  ctx.setLineDash([])

  // stations
  for (const m of machines) {
    const st = Flow.station(flow, m.id)
    const b = boxes.get(m.id)!
    if (!st) continue
    const spec = STATIONS[m.type]
    const sel = v.selected === m.id
    const blocked = st.out !== null && (() => {
      const l = Flow.linkAt(flow, st.id, st.out!.port)
      if (!l) return true
      const t = Flow.station(flow, l.to)
      return !t || t.queue.length >= t.cap
    })()
    const needsCrew = spec.crew !== "none" && st.slots === 0
    ctx.fillStyle = sel ? COLORS.cardHi : COLORS.card
    roundRect(ctx, b.x, b.y, b.w, b.h, T * 0.12)
    ctx.fill()
    ctx.lineWidth = sel ? 2.5 : 1.25
    ctx.strokeStyle = sel ? COLORS.select : blocked ? COLORS.warn : COLORS.edge
    if (blocked && !sel) ctx.setLineDash([4, 3])
    ctx.stroke()
    ctx.setLineDash([])
    // accent stripe
    ctx.fillStyle = spec.color
    roundRect(ctx, b.x, b.y, b.w, Math.max(3, T * 0.06), 2)
    ctx.fill()
    // glyph
    ctx.fillStyle = spec.color
    ctx.font = `700 ${Math.round(T * 0.2)}px "JetBrains Mono", ui-monospace, monospace`
    ctx.textBaseline = "top"
    ctx.textAlign = "left"
    ctx.fillText(spec.glyph, b.x + T * 0.08, b.y + T * 0.1)
    // slot pips (top right)
    if (spec.crew !== "none" || m.type === "ship") {
      const r = Math.max(2, T * 0.035)
      for (let k = 0; k < st.slots; k++) {
        ctx.beginPath()
        ctx.arc(b.x + b.w - T * 0.08 - k * r * 2.6, b.y + T * 0.15, r, 0, Math.PI * 2)
        ctx.fillStyle = k < st.proc.length ? spec.color : "rgba(148,163,184,0.35)"
        ctx.fill()
      }
    }
    // queue gauge (bottom)
    if (m.type !== "inbox") {
      const gw = b.w - T * 0.16
      const gx = b.x + T * 0.08
      const gy = b.y + b.h - T * 0.09
      ctx.fillStyle = "rgba(148,163,184,0.18)"
      ctx.fillRect(gx, gy, gw, Math.max(2, T * 0.035))
      ctx.fillStyle = st.cap > 0 && st.queue.length >= st.cap ? COLORS.warn : "rgba(148,163,184,0.7)"
      ctx.fillRect(gx, gy, st.cap === 0 ? 0 : (gw * st.queue.length) / st.cap, Math.max(2, T * 0.035))
    }
    // ship gate policy pips
    if (m.type === "ship" && st.param !== 0) {
      const bits = [1, 2, 4, 8, 16].filter((x) => st.param & x)
      const order = ["unit", "prop", "model", "proof", "review"] as const
      bits.forEach((bit, k) => {
        ctx.fillStyle = STATIONS[order[[1, 2, 4, 8, 16].indexOf(bit)]!].color
        ctx.fillRect(b.x + T * 0.08 + k * T * 0.1, b.y + T * 0.36, T * 0.07, T * 0.07)
      })
    }
    if (needsCrew) {
      ctx.fillStyle = COLORS.fail
      ctx.font = `600 ${Math.round(T * 0.13)}px system-ui, sans-serif`
      ctx.fillText("no crew", b.x + T * 0.08, b.y + T * 0.38)
    }
    // ports
    const ports: ReadonlyArray<0 | 1> = st.kind === Flow.Kind.check ? [0, 1] : st.kind === Flow.Kind.deploy ? [1] : st.kind === Flow.Kind.discard ? [] : [0]
    for (const p of ports) {
      const [x, y] = portPoint(b, p)
      ctx.beginPath()
      ctx.arc(x, y, Math.max(3, T * 0.06), 0, Math.PI * 2)
      ctx.fillStyle = COLORS.bg
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = p === 0 ? COLORS.pass : COLORS.fail
      ctx.stroke()
    }
    if (m.type !== "inbox") {
      const [x, y] = inputPoint(b)
      ctx.beginPath()
      ctx.moveTo(x - 1, y - T * 0.06)
      ctx.lineTo(x + T * 0.05, y)
      ctx.lineTo(x - 1, y + T * 0.06)
      ctx.fillStyle = COLORS.dim
      ctx.fill()
    }
  }

  // items
  const now = locations(flow)
  const before = prevFlow ? locations(prevFlow) : new Map<number, Loc>()
  const a = ease(Math.max(0, Math.min(1, v.alpha)))
  const r = Math.max(3, T * 0.055)
  const typeOf = new Map(machines.map((m) => [m.id, m.type]))
  const drawItem = (x: number, y: number, j: Job | undefined, passed: number, alpha: number, scale: number) => {
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(x, y, r * scale, 0, Math.PI * 2)
    ctx.fillStyle = kindColor(j)
    ctx.fill()
    const known = j ? j.known[0] + j.known[1] + j.known[2] + j.known[3] : 0
    if (known > 0 || passed > 0) {
      ctx.lineWidth = 2
      ctx.strokeStyle = known > 0 ? COLORS.fail : COLORS.pass
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }
  for (const [id, loc] of now) {
    const j = jobs.get(id)
    const passed = Flow.passedOf(flow, id)
    const [x1, y1] = itemPos(g, flow, boxes, loc)
    const old = before.get(id)
    if (old && prevFlow) {
      const [x0, y0] = itemPos(g, prevFlow, boxes, old)
      drawItem(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, j, passed, 1, 1)
    } else drawItem(x1, y1, j, passed, prevFlow ? a : 1, prevFlow ? 0.4 + 0.6 * a : 1)
    // progress ring for work in progress
    if (loc.where === "proc" && j && !v.ghost) {
      const type = typeOf.get(loc.st)
      if (type) {
        const total = Math.max(1, workFor(type, j, v.game.techs as ReadonlyArray<Tech>))
        const done = 1 - Math.min(1, j.work / total)
        ctx.beginPath()
        ctx.arc(x1, y1, r + 3, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2)
        ctx.strokeStyle = "rgba(226,232,240,0.8)"
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }
  }
  // departures: shipped items fly off to the right, scrapped ones fade
  if (prevFlow)
    for (const [id, old] of before) {
      if (now.has(id)) continue
      const [x0, y0] = itemPos(g, prevFlow, boxes, old)
      const shipped = typeOf.get(old.st) === "ship"
      drawItem(x0 + (shipped ? a * T * 0.9 : 0), y0 - (shipped ? a * T * 0.3 : 0), prevJobs.get(id), 0, 1 - a, 1)
    }

  // build ghost
  if (v.tool.kind === "build" && v.hover) {
    const b = boxOf(g, v.hover)
    const free = !machines.some((m) => m.x === v.hover!.x && m.y === v.hover!.y)
    ctx.globalAlpha = 0.55
    ctx.fillStyle = free ? STATIONS[v.tool.type].color : COLORS.fail
    roundRect(ctx, b.x, b.y, b.w, b.h, T * 0.12)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = COLORS.bg
    ctx.font = `700 ${Math.round(T * 0.22)}px "JetBrains Mono", ui-monospace, monospace`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(STATIONS[v.tool.type].glyph, b.cx, b.cy)
    ctx.textAlign = "left"
  }

  // link being dragged
  if (v.drag) {
    const a0 = boxes.get(v.drag.from)
    if (a0) {
      ctx.strokeStyle = v.drag.port === 0 ? COLORS.pass : COLORS.fail
      ctx.lineWidth = 2.5
      ctx.setLineDash([6, 4])
      belt(ctx, portPoint(a0, v.drag.port), v.drag.port, [v.drag.px, v.drag.py], T)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
}
