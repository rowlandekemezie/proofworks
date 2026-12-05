/**
 * The 3D camera as plain data. A Pose says which floor point the camera looks
 * at, from which direction, and from how far; projection, picking and every
 * gesture are pure functions of it. The renderer copies a Pose onto its
 * camera each frame and keeps nothing of its own.
 *
 * World axes: x is the grid's x, z is the grid's y, y points up. One unit is
 * one tile, so a machine at tile (3, 4) stands on the square [3, 4] × [4, 5].
 */
import { GRID_H, GRID_W } from "@proofworks/kernel"

export type V3 = readonly [number, number, number]
export type V2 = readonly [number, number]

export interface Pose {
  /** The floor point the camera looks at. */
  readonly tx: number
  readonly tz: number
  /** Radians about the vertical axis. 0 looks toward -z: grid y = 0 at the top of the screen. */
  readonly yaw: number
  /** Radians above the horizon. */
  readonly pitch: number
  /** Distance from the camera to the target, in tiles. */
  readonly dist: number
}

export interface Viewport {
  readonly w: number
  readonly h: number
}

/** A rectangle of the floor, in tiles: [x0, x1] × [y0, y1] on the grid. */
export interface Focus {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** Vertical field of view. */
export const FOV_DEG = 34
const K = Math.tan((FOV_DEG * Math.PI) / 360)

export const LIMITS = {
  pitchMin: 0.38,
  pitchMax: 1.48,
  distMin: 2.5,
  distMax: 70,
  /** How far past the grid's edge the target may wander, in tiles. */
  margin: 3,
} as const

export const GRID_FOCUS: Focus = { x0: 0, y0: 0, x1: GRID_W, y1: GRID_H }

// ------------------------------------------------------------- vectors

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => mul(a, 1 / Math.hypot(a[0], a[1], a[2]))
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x)
const UP: V3 = [0, 1, 0]

// --------------------------------------------------------------- frame

export interface Basis {
  readonly eye: V3
  /** Forward, right and up, all unit length. */
  readonly f: V3
  readonly r: V3
  readonly u: V3
}

export const targetOf = (p: Pose): V3 => [p.tx, 0, p.tz]

export const eyeOf = (p: Pose): V3 => {
  const c = Math.cos(p.pitch)
  return [p.tx + p.dist * c * Math.sin(p.yaw), p.dist * Math.sin(p.pitch), p.tz + p.dist * c * Math.cos(p.yaw)]
}

/** The same basis three.js derives from `camera.lookAt(target)` with +y up. */
export const basis = (p: Pose): Basis => {
  const eye = eyeOf(p)
  const f = norm(sub(targetOf(p), eye))
  const r = norm(cross(f, UP))
  return { eye, f, r, u: cross(r, f) }
}

/** World point to screen pixels (and depth along the view axis); null when behind the camera. */
export const project = (p: Pose, vp: Viewport, pt: V3): V3 | null => {
  const { eye, f, r, u } = basis(p)
  const v = sub(pt, eye)
  const z = dot(v, f)
  if (z <= 1e-6) return null
  const nx = dot(v, r) / (z * K * (vp.w / vp.h))
  const ny = dot(v, u) / (z * K)
  return [((nx + 1) / 2) * vp.w, ((1 - ny) / 2) * vp.h, z]
}

/** The ray from the eye through a screen pixel. */
export const rayAt = (p: Pose, vp: Viewport, sx: number, sy: number): { readonly o: V3; readonly d: V3 } => {
  const { eye, f, r, u } = basis(p)
  const nx = (2 * sx) / vp.w - 1
  const ny = 1 - (2 * sy) / vp.h
  return { o: eye, d: norm(add(f, add(mul(r, nx * K * (vp.w / vp.h)), mul(u, ny * K)))) }
}

/** Where the ray through a pixel meets the horizontal plane at height `y`, as (x, z). */
export const floorAt = (p: Pose, vp: Viewport, sx: number, sy: number, y = 0): V2 | null => {
  const { o, d } = rayAt(p, vp, sx, sy)
  if (d[1] > -1e-4) return null
  const t = (y - o[1]) / d[1]
  return t > 0 ? [o[0] + d[0] * t, o[2] + d[2] * t] : null
}

/** Roughly how many pixels one tile spans at the target. */
export const pxPerTile = (p: Pose, vp: Viewport): number => vp.h / (2 * p.dist * K)

// ------------------------------------------------------------- clamps

const wrap = (a: number): number => {
  const t = (a + Math.PI) % (2 * Math.PI)
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI
}

/** Clamp every field into range; `+ 0` turns -0 into 0 so a pose survives JSON unchanged. */
export const clampPose = (p: Pose): Pose => ({
  tx: clamp(p.tx, -LIMITS.margin, GRID_W + LIMITS.margin) + 0,
  tz: clamp(p.tz, -LIMITS.margin, GRID_H + LIMITS.margin) + 0,
  yaw: wrap(p.yaw) + 0,
  pitch: clamp(p.pitch, LIMITS.pitchMin, LIMITS.pitchMax),
  dist: clamp(p.dist, LIMITS.distMin, LIMITS.distMax),
})

/** A pose arriving as event data must be made of finite numbers; `clampPose` does the rest. */
export const validPose = (p: Pose): boolean =>
  [p.tx, p.tz, p.yaw, p.pitch, p.dist].every(Number.isFinite)

// ------------------------------------------------------------ gestures

/** Drag the floor: the point under `from` ends up under `to`. */
export const panBy = (p: Pose, vp: Viewport, from: V2, to: V2): Pose => {
  const a = floorAt(p, vp, from[0], from[1])
  const b = floorAt(p, vp, to[0], to[1])
  if (!a || !b) return p
  return clampPose({ ...p, tx: p.tx + a[0] - b[0], tz: p.tz + a[1] - b[1] })
}

/** Zoom by `factor` (> 1 is closer), keeping the floor point under `at` in place. */
export const zoomAt = (p: Pose, vp: Viewport, factor: number, at: V2): Pose => {
  const q = clampPose({ ...p, dist: p.dist / factor })
  const a = floorAt(p, vp, at[0], at[1])
  const b = floorAt(q, vp, at[0], at[1])
  if (!a || !b) return q
  return clampPose({ ...q, tx: q.tx + a[0] - b[0], tz: q.tz + a[1] - b[1] })
}

/** Turn the whole rig by `delta` radians about the vertical line through the floor point under `at`. */
export const rotateAt = (p: Pose, vp: Viewport, delta: number, at: V2): Pose => {
  const a = floorAt(p, vp, at[0], at[1]) ?? [p.tx, p.tz]
  const dx = p.tx - a[0]
  const dz = p.tz - a[1]
  const c = Math.cos(delta)
  const s = Math.sin(delta)
  return clampPose({ ...p, tx: a[0] + dx * c + dz * s, tz: a[1] - dx * s + dz * c, yaw: p.yaw + delta })
}

/** Orbit about the target: mouse right-drag. */
export const orbitBy = (p: Pose, dyaw: number, dpitch: number): Pose => clampPose({ ...p, yaw: p.yaw + dyaw, pitch: p.pitch + dpitch })

/**
 * Two fingers moved from (a0, b0) to (a1, b1): pan with their midpoint, zoom
 * with their spread, turn with their twist.
 */
export const pinch = (p: Pose, vp: Viewport, a0: V2, b0: V2, a1: V2, b1: V2): Pose => {
  const m0: V2 = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2]
  const m1: V2 = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2]
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1])
  const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1])
  const t0 = Math.atan2(b0[1] - a0[1], b0[0] - a0[0])
  const t1 = Math.atan2(b1[1] - a1[1], b1[0] - a1[0])
  const panned = panBy(p, vp, m0, m1)
  const zoomed = d0 > 4 && d1 > 4 ? zoomAt(panned, vp, d1 / d0, m1) : panned
  return d0 > 24 && d1 > 24 ? rotateAt(zoomed, vp, wrap(t1 - t0), m1) : zoomed
}

// ----------------------------------------------------------------- fit

const corners = (f: Focus, top: number): ReadonlyArray<V3> =>
  [0, top].flatMap((y) => [[f.x0, y, f.y0], [f.x1, y, f.y0], [f.x0, y, f.y1], [f.x1, y, f.y1]] as V3[])

/** Screen-space bounds of some points, or null if any is behind the camera. */
const bounds = (p: Pose, vp: Viewport, pts: ReadonlyArray<V3>): { x0: number; y0: number; x1: number; y1: number } | null => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const pt of pts) {
    const s = project(p, vp, pt)
    if (!s) return null
    b.x0 = Math.min(b.x0, s[0])
    b.y0 = Math.min(b.y0, s[1])
    b.x1 = Math.max(b.x1, s[0])
    b.y1 = Math.max(b.y1, s[1])
  }
  return b
}

/**
 * What the game camera frames by default: the built factory plus room to
 * grow (at least `minW` × `minH` tiles), kept on the grid.
 */
export const autoFocus = (machines: ReadonlyArray<{ readonly x: number; readonly y: number }>, minW = 8, minH = 6, margin = 1.5): Focus => {
  if (machines.length === 0) return GRID_FOCUS
  const span = (lo: number, hi: number, min: number, size: number): readonly [number, number] => {
    const len = Math.min(size, Math.max(min, hi - lo + 2 * margin))
    const mid = (lo + hi) / 2
    const a = clamp(mid - len / 2, 0, size - len)
    return [a, a + len]
  }
  const [x0, x1] = span(Math.min(...machines.map((m) => m.x)), Math.max(...machines.map((m) => m.x)) + 1, minW, GRID_W)
  const [y0, y1] = span(Math.min(...machines.map((m) => m.y)), Math.max(...machines.map((m) => m.y)) + 1, minH, GRID_H)
  return { x0, y0, x1, y1 }
}

/** Phones held upright see the grid with its long axis running up the screen. */
export const portrait = (vp: Viewport): boolean => vp.w / vp.h < 0.82
export const defaultYaw = (vp: Viewport): number => (portrait(vp) ? -Math.PI / 2 : 0)

/** The game's default camera: the factory, seen down the line on a phone and from above-front elsewhere. */
export const gamePose = (machines: ReadonlyArray<{ readonly x: number; readonly y: number }>, vp: Viewport): Pose =>
  fitPose(autoFocus(machines), vp, { pitch: portrait(vp) ? 0.86 : 0.98, margin: 0.04 })

/**
 * The closest pose, at a given yaw and pitch, that shows the whole focus
 * (machine tops included) inside the viewport with a margin, centred.
 */
export const fitPose = (focus: Focus, vp: Viewport, opts: { yaw?: number; pitch?: number; margin?: number } = {}): Pose => {
  const yaw = opts.yaw ?? defaultYaw(vp)
  const pitch = clamp(opts.pitch ?? 0.98, LIMITS.pitchMin, LIMITS.pitchMax)
  const m = (opts.margin ?? 0.05) * Math.min(vp.w, vp.h)
  const pts = corners(focus, 0.5)
  const inside = (q: Pose) => {
    const b = bounds(q, vp, pts)
    return b !== null && b.x0 >= m && b.y0 >= m && b.x1 <= vp.w - m && b.y1 <= vp.h - m
  }
  let pose: Pose = { tx: (focus.x0 + focus.x1) / 2, tz: (focus.y0 + focus.y1) / 2, yaw, pitch, dist: 20 }
  for (let round = 0; round < 4; round++) {
    let lo = 0.5
    let hi = 400
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2
      if (inside({ ...pose, dist: mid })) hi = mid
      else lo = mid
    }
    pose = { ...pose, dist: hi }
    // centre the picture: move the target so the bounds' centre lands mid-screen
    const b = bounds(pose, vp, pts)
    if (!b) break
    const a = floorAt(pose, vp, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2)
    const c = floorAt(pose, vp, vp.w / 2, vp.h / 2)
    if (!a || !c) break
    pose = { ...pose, tx: pose.tx + a[0] - c[0], tz: pose.tz + a[1] - c[1] }
  }
  return { ...pose, yaw: wrap(yaw), dist: Math.min(pose.dist, 400) }
}

/**
 * A showcase camera as a pure function of time (seconds): the fitted pose,
 * swaying gently. When the fit would make tiles smaller than `minTile`
 * pixels the camera moves in and tracks slowly along the focus instead.
 */
export const showcasePose = (focus: Focus, vp: Viewport, t: number, opts: { yaw?: number; pitch?: number; minTile?: number; sway?: number; period?: number } = {}): Pose => {
  const base = fitPose(focus, vp, { yaw: opts.yaw ?? 0, pitch: opts.pitch ?? 0.9, margin: 0.03 })
  const period = opts.period ?? 22
  const phase = (2 * Math.PI * t) / period
  const yaw = base.yaw + (opts.sway ?? 0.14) * Math.sin(phase)
  const minTile = opts.minTile ?? 0
  if (pxPerTile(base, vp) >= minTile) return { ...base, yaw }
  const dist = vp.h / (2 * minTile * K)
  const span = (focus.x1 - focus.x0) / 2
  const reach = Math.max(0, span - (vp.w / minTile) * 0.42)
  const cx = (focus.x0 + focus.x1) / 2
  return { ...base, dist, yaw, tx: cx - reach * Math.cos(phase / 1.7) }
}
