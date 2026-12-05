/**
 * Canvas renderer. `draw` is a pure function of a View (plain data) onto a
 * 2D context: the same snapshot always paints the same picture.
 */
import { Flow, GRID_H, GRID_W, STATIONS, workFor, type Job, type Machine, type State, type Tech } from "@proofworks/kernel"
import type { Drag, Tool } from "./machine.ts"
import { COLORS, FONT_MONO, FONT_SANS, tint } from "./theme.ts"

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

/** Fit the tile rectangle [x0, x1) × [y0, y1) into the canvas: a cropped view for showcases. */
export const focusGeometry = (width: number, height: number, x0: number, y0: number, x1: number, y1: number): Geometry => {
  const tile = Math.min(width / (x1 - x0), height / (y1 - y0))
  return { tile, ox: (width - tile * (x1 - x0)) / 2 - x0 * tile, oy: (height - tile * (y1 - y0)) / 2 - y0 * tile, width, height }
}

/**
 * Fit a window of the floor, but never below `minTile` pixels per tile. On a
 * narrow screen the camera instead pans slowly across the window and back,
 * as a pure function of `t` (seconds), so it can be repainted at any time.
 */
export const panGeometry = (
  width: number,
  height: number,
  f: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
  t: number,
  minTile = 30,
  period = 18,
): Geometry => {
  const fw = f.x1 - f.x0
  const fh = f.y1 - f.y0
  if (Math.min(width / fw, height / fh) >= minTile) return focusGeometry(width, height, f.x0, f.y0, f.x1, f.y1)
  const tile = Math.min(minTile, height / fh)
  const vw = Math.min(fw, width / tile)
  const p = (1 - Math.cos((2 * Math.PI * t) / period)) / 2
  const x0 = f.x0 + p * (fw - vw)
  return focusGeometry(width, height, x0, f.y0, x0 + vw, f.y1)
}

/** A pixel as a fractional position on the grid, in tiles. */
export const toTiles = (g: Geometry, px: number, py: number): { x: number; y: number } => ({ x: (px - g.ox) / g.tile, y: (py - g.oy) / g.tile })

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

export { COLORS }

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


const portsOf = (kind: number): ReadonlyArray<0 | 1> =>
  kind === Flow.Kind.check ? [0, 1] : kind === Flow.Kind.deploy ? [1] : kind === Flow.Kind.discard ? [] : [0]

export const draw = (ctx: CanvasRenderingContext2D, g: Geometry, v: View): void => {
  const flow = v.ghost ?? v.game.flow
  const prevFlow = v.ghost ? null : (v.prev?.flow ?? null)
  const machines = v.game.machines
  const boxes = new Map(machines.map((m) => [m.id, boxOf(g, m)]))
  const jobs = new Map(v.game.jobs.map((j) => [j.id, j]))
  const prevJobs = new Map((v.prev?.jobs ?? []).map((j) => [j.id, j]))
  const T = g.tile
  const R = Math.max(5, T * 0.13)

  // floor: flat surface with a dot grid at tile corners
  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, g.width, g.height)
  const dot = Math.max(1, T * 0.022)
  for (let x = 0; x <= GRID_W; x++)
    for (let y = 0; y <= GRID_H; y++) {
      ctx.fillStyle = x % 4 === 0 && y % 4 === 0 ? COLORS.dotMajor : COLORS.dot
      ctx.fillRect(g.ox + x * T - dot / 2, g.oy + y * T - dot / 2, dot, dot)
    }
  if (v.ghost) {
    ctx.strokeStyle = tint(COLORS.warn, 0.35)
    ctx.setLineDash([6, 5])
    ctx.lineWidth = 1
    roundRect(ctx, g.ox + 0.5, g.oy + 0.5, GRID_W * T - 1, GRID_H * T - 1, 10)
    ctx.stroke()
    ctx.setLineDash([])
  }

  // belts
  ctx.lineWidth = Math.max(1.5, T * 0.032)
  ctx.lineCap = "round"
  for (const l of flow.links) {
    const a = boxes.get(l.from)
    const b = boxes.get(l.to)
    if (!a || !b) continue
    ctx.strokeStyle = l.port === 0 ? COLORS.belt : COLORS.beltFail
    ctx.setLineDash([T * 0.07, T * 0.11])
    ctx.lineDashOffset = -v.time * T * 0.55
    belt(ctx, portPoint(a, l.port), l.port, inputPoint(b), T)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.lineCap = "butt"

  // stations
  for (const m of machines) {
    const st = Flow.station(flow, m.id)
    const b = boxes.get(m.id)!
    if (!st) continue
    const spec = STATIONS[m.type]
    const sel = v.selected === m.id
    const blocked =
      st.out !== null &&
      (() => {
        const l = Flow.linkAt(flow, st.id, st.out!.port)
        if (!l) return true
        const t = Flow.station(flow, l.to)
        return !t || t.queue.length >= t.cap
      })()
    const needsCrew = spec.crew !== "none" && st.slots === 0
    const busy = st.proc.length > 0

    // body
    if (sel) {
      ctx.shadowColor = tint("#5e6ad2", 0.55)
      ctx.shadowBlur = T * 0.35
    }
    ctx.fillStyle = sel ? COLORS.cardHi : COLORS.card
    roundRect(ctx, b.x, b.y, b.w, b.h, R)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.shadowColor = "transparent"
    // top sheen
    const sheen = ctx.createLinearGradient(0, b.y, 0, b.y + b.h)
    sheen.addColorStop(0, "rgba(255,255,255,0.045)")
    sheen.addColorStop(0.5, "rgba(255,255,255,0)")
    ctx.fillStyle = sheen
    roundRect(ctx, b.x, b.y, b.w, b.h, R)
    ctx.fill()
    // activity tint
    if (busy) {
      const glow = ctx.createRadialGradient(b.cx, b.y + b.h, 0, b.cx, b.y + b.h, b.w * 0.9)
      glow.addColorStop(0, tint(spec.color, 0.16))
      glow.addColorStop(1, tint(spec.color, 0))
      ctx.fillStyle = glow
      roundRect(ctx, b.x, b.y, b.w, b.h, R)
      ctx.fill()
    }
    ctx.lineWidth = sel ? 1.5 : 1
    ctx.strokeStyle = sel ? COLORS.select : blocked ? tint(COLORS.warn, 0.7) : needsCrew ? tint(COLORS.fail, 0.55) : COLORS.edge
    if (blocked && !sel) ctx.setLineDash([4, 3])
    roundRect(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, R)
    ctx.stroke()
    ctx.setLineDash([])

    // glyph chip
    const cs = Math.round(T * 0.27)
    const cx0 = b.x + T * 0.08
    const cy0 = b.y + T * 0.08
    ctx.fillStyle = tint(spec.color, 0.15)
    roundRect(ctx, cx0, cy0, cs, cs, Math.max(3, cs * 0.24))
    ctx.fill()
    ctx.fillStyle = spec.color
    ctx.font = `650 ${Math.max(8, Math.round(T * 0.11))}px ${FONT_MONO}`
    ctx.textBaseline = "middle"
    ctx.textAlign = "center"
    ctx.fillText(spec.glyph, cx0 + cs / 2, cy0 + cs / 2 + 0.5)
    ctx.textAlign = "left"

    // slot pips (top right)
    if (spec.crew !== "none" || m.type === "ship") {
      const r = Math.max(1.8, T * 0.028)
      for (let k = 0; k < st.slots; k++) {
        ctx.beginPath()
        ctx.arc(b.x + b.w - T * 0.1 - k * r * 2.8, cy0 + cs / 2, r, 0, Math.PI * 2)
        ctx.fillStyle = k < st.proc.length ? spec.color : "rgba(255,255,255,0.16)"
        ctx.fill()
      }
    }
    // queue gauge (bottom)
    if (m.type !== "inbox") {
      const gw = b.w - T * 0.16
      const gx = b.x + T * 0.08
      const gh = Math.max(2, T * 0.026)
      const gy = b.y + b.h - T * 0.08 - gh
      ctx.fillStyle = "rgba(255,255,255,0.07)"
      roundRect(ctx, gx, gy, gw, gh, gh / 2)
      ctx.fill()
      const full = st.cap > 0 && st.queue.length >= st.cap
      const w = st.cap === 0 ? 0 : (gw * st.queue.length) / st.cap
      if (w > 0) {
        ctx.fillStyle = full ? COLORS.warn : "rgba(255,255,255,0.42)"
        roundRect(ctx, gx, gy, w, gh, gh / 2)
        ctx.fill()
      }
    }
    // ship gate policy pips
    if (m.type === "ship" && st.param !== 0) {
      const order = ["unit", "prop", "model", "proof", "review"] as const
      const bits = [1, 2, 4, 8, 16]
      let k = 0
      bits.forEach((bit, i) => {
        if (!(st.param & bit)) return
        ctx.fillStyle = STATIONS[order[i]!].color
        roundRect(ctx, b.x + T * 0.08 + k * T * 0.095, b.y + T * 0.42, T * 0.065, T * 0.065, 2)
        ctx.fill()
        k++
      })
    }
    if (needsCrew) {
      ctx.fillStyle = COLORS.fail
      ctx.font = `560 ${Math.max(8, Math.round(T * 0.105))}px ${FONT_SANS}`
      ctx.textBaseline = "alphabetic"
      ctx.fillText("no crew", b.x + T * 0.08, b.y + T * 0.55)
    }
    // ports
    for (const p of portsOf(st.kind)) {
      const [x, y] = portPoint(b, p)
      const pr = Math.max(3.2, T * 0.052)
      ctx.beginPath()
      ctx.arc(x, y, pr + 2, 0, Math.PI * 2)
      ctx.fillStyle = COLORS.bg
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, pr, 0, Math.PI * 2)
      ctx.fillStyle = tint(p === 0 ? COLORS.pass : COLORS.fail, 0.18)
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = p === 0 ? COLORS.pass : COLORS.fail
      ctx.stroke()
    }
    if (m.type !== "inbox") {
      const [x, y] = inputPoint(b)
      ctx.beginPath()
      ctx.moveTo(x - 1, y - T * 0.045)
      ctx.lineTo(x + T * 0.04, y)
      ctx.lineTo(x - 1, y + T * 0.045)
      ctx.fillStyle = COLORS.faint
      ctx.fill()
    }
  }

  // items
  const now = locations(flow)
  const before = prevFlow ? locations(prevFlow) : new Map<number, Loc>()
  const a = ease(Math.max(0, Math.min(1, v.alpha)))
  const r = Math.max(2.8, T * 0.048)
  const typeOf = new Map(machines.map((m) => [m.id, m.type]))
  const drawItem = (x: number, y: number, j: Job | undefined, passed: number, alpha: number, scale: number) => {
    ctx.globalAlpha = alpha
    const c = kindColor(j)
    ctx.beginPath()
    ctx.arc(x, y, r * scale + 2.5, 0, Math.PI * 2)
    ctx.fillStyle = tint(c, 0.16)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, y, r * scale, 0, Math.PI * 2)
    ctx.fillStyle = c
    ctx.fill()
    const known = j ? j.known[0] + j.known[1] + j.known[2] + j.known[3] : 0
    if (known > 0 || passed > 0) {
      ctx.beginPath()
      ctx.arc(x, y, r * scale + 2.2, 0, Math.PI * 2)
      ctx.lineWidth = 1.5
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
        ctx.arc(x1, y1, r + 4.5, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2)
        ctx.strokeStyle = "rgba(247,248,248,0.75)"
        ctx.lineWidth = 1.4
        ctx.lineCap = "round"
        ctx.stroke()
        ctx.lineCap = "butt"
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
    const c = free ? STATIONS[v.tool.type].color : COLORS.fail
    ctx.fillStyle = tint(c, 0.1)
    roundRect(ctx, b.x, b.y, b.w, b.h, R)
    ctx.fill()
    ctx.strokeStyle = tint(c, 0.7)
    ctx.lineWidth = 1.2
    ctx.setLineDash([5, 4])
    roundRect(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, R)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = c
    ctx.font = `650 ${Math.round(T * 0.16)}px ${FONT_MONO}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(free ? STATIONS[v.tool.type].glyph : "×", b.cx, b.cy)
    ctx.textAlign = "left"
  }

  // link being dragged
  if (v.drag) {
    const a0 = boxes.get(v.drag.from)
    if (a0) {
      const c = v.drag.port === 0 ? COLORS.pass : COLORS.fail
      ctx.strokeStyle = c
      ctx.lineWidth = 2
      ctx.lineCap = "round"
      ctx.setLineDash([5, 5])
      const end = [g.ox + v.drag.x * T, g.oy + v.drag.y * T] as const
      belt(ctx, portPoint(a0, v.drag.port), v.drag.port, end, T)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(end[0], end[1], 4, 0, Math.PI * 2)
      ctx.fillStyle = c
      ctx.fill()
      ctx.lineCap = "butt"
    }
  }
}
