/**
 * The landing page's showcase factory: a fixed build script played through
 * the real kernel. Pure data in, frames out; the page picks a frame from the
 * clock at paint time.
 */
import { init, step, type Command, type State } from "@proofworks/kernel"

const SEED = 7

/** A six-stage pipeline: spec → dev → unit → property → model → ship, with rework loops back to dev. */
export const DEMO_SCRIPT: ReadonlyArray<Command> = [
  { t: "relocate", id: 0, x: 1, y: 4 },
  { t: "relocate", id: 2, x: 13, y: 4 },
  { t: "relocate", id: 1, x: 5, y: 4 },
  { t: "build", type: "spec", x: 3, y: 4 },
  { t: "build", type: "unit", x: 7, y: 4 },
  { t: "build", type: "prop", x: 9, y: 4 },
  { t: "build", type: "model", x: 11, y: 4 },
  { t: "build", type: "trash", x: 13, y: 7 },
  { t: "unlink", from: 0, port: 0 },
  { t: "unlink", from: 1, port: 0 },
  { t: "link", from: 0, port: 0, to: 3 },
  { t: "link", from: 3, port: 0, to: 1 },
  { t: "link", from: 1, port: 0, to: 4 },
  { t: "link", from: 4, port: 0, to: 5 },
  { t: "link", from: 4, port: 1, to: 1 },
  { t: "link", from: 5, port: 0, to: 6 },
  { t: "link", from: 5, port: 1, to: 1 },
  { t: "link", from: 6, port: 0, to: 2 },
  { t: "link", from: 6, port: 1, to: 1 },
  { t: "link", from: 2, port: 1, to: 7 },
  { t: "crew", id: 3, n: 2 },
  { t: "crew", id: 1, n: 3 },
  { t: "crew", id: 4, n: 2 },
  { t: "crew", id: 5, n: 2 },
  { t: "crew", id: 6, n: 2 },
  { t: "crew", id: 2, n: 2 },
  { t: "gate", id: 2, mask: 7 },
]

/** The part of the floor the demo uses, in tiles. */
export const DEMO_FOCUS = { x0: 0.2, y0: 3.0, x1: 14.8, y1: 6.9 } as const

/** Milliseconds per demo tick. */
export const DEMO_TICK_MS = 420

/** States from tick `from` to tick `to`, after the build script. */
export const demoFrames = (from = 60, to = 200): ReadonlyArray<State> => {
  const built = DEMO_SCRIPT.reduce((s, c) => step(s, c).state, init("sandbox", SEED))
  const frames: State[] = []
  let s = built
  for (let k = 0; k <= to; k++) {
    if (k >= from) frames.push(s)
    s = step(s, { t: "tick" }).state
  }
  return frames
}

/** Which frame to show at time `ms`, and how far into it (0..1). */
export const demoAt = (ms: number, count: number): { readonly index: number; readonly alpha: number } => {
  const t = Math.max(0, ms) / DEMO_TICK_MS
  return { index: Math.floor(t) % count, alpha: t - Math.floor(t) }
}

/**
 * Which of `count` frames to show `ms` after a run started, playing one per
 * `tickMs` and holding the last for `holdMs` before looping.
 */
export const playhead = (ms: number, count: number, tickMs: number, holdMs = 0): { readonly index: number; readonly alpha: number } => {
  const span = count * tickMs + holdMs
  const t = (Math.max(0, ms) % span) / tickMs
  return t >= count - 1 ? { index: count - 1, alpha: 1 } : { index: Math.floor(t), alpha: t - Math.floor(t) }
}
