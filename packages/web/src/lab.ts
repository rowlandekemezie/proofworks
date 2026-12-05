/**
 * The Pipeline Lab on the landing page: the same contract played through the
 * real kernel with every combination of verification stages. A pipeline is a
 * 4-bit mask (Test Rig, Property Lab, Model Checker, Proof Forge); everything
 * here is a pure function of it.
 */
import { DETECTION, init, step, dora, type Command, type State } from "@proofworks/kernel"

export const LAB_SEED = 7
export const LAB_TICKS = 300

export const LAB_STAGES = [
  { type: "unit", bit: 1, short: "Tests" },
  { type: "prop", bit: 2, short: "Properties" },
  { type: "model", bit: 4, short: "Model check" },
  { type: "proof", bit: 8, short: "Proofs" },
] as const

export type LabStage = (typeof LAB_STAGES)[number]["type"]

export const ALL_MASKS: ReadonlyArray<number> = Array.from({ length: 16 }, (_, k) => k)

/** inbox → spec → dev → chosen stages → ship, failures back to dev, gate rejects to Won't Fix. */
export const labScript = (mask: number): ReadonlyArray<Command> => {
  const chosen = LAB_STAGES.filter((s) => (mask & s.bit) !== 0)
  const shipX = 6 + 2 * chosen.length
  const ids = chosen.map((_, k) => 4 + k)
  const trash = 4 + chosen.length
  const line = [0, 3, 1, ...ids, 2]
  return [
    { t: "relocate", id: 0, x: 0, y: 4 },
    { t: "relocate", id: 2, x: shipX, y: 4 },
    { t: "relocate", id: 1, x: 4, y: 4 },
    { t: "build", type: "spec", x: 2, y: 4 },
    ...chosen.map((s, k): Command => ({ t: "build", type: s.type, x: 6 + 2 * k, y: 4 })),
    { t: "build", type: "trash", x: shipX, y: 6 },
    { t: "unlink", from: 0, port: 0 },
    { t: "unlink", from: 1, port: 0 },
    ...line.slice(1).map((to, k): Command => ({ t: "link", from: line[k]!, port: 0, to })),
    ...ids.map((id): Command => ({ t: "link", from: id, port: 1, to: 1 })),
    { t: "link", from: 2, port: 1, to: trash },
    { t: "crew", id: 3, n: 2 },
    { t: "crew", id: 1, n: 3 },
    { t: "crew", id: 2, n: 2 },
    ...ids.map((id): Command => ({ t: "crew", id, n: 2 })),
    { t: "gate", id: 2, mask },
  ]
}

const built = (mask: number): State => labScript(mask).reduce((s, c) => step(s, c).state, init("sandbox", LAB_SEED))

/** Every tick from 0 to `ticks` for one pipeline. */
export const labFrames = (mask: number, ticks = LAB_TICKS): ReadonlyArray<State> => {
  const out: State[] = [built(mask)]
  for (let k = 0; k < ticks; k++) out.push(step(out[k]!, { t: "tick" }).state)
  return out
}

export interface LabResult {
  readonly mask: number
  readonly shipped: number
  readonly incidents: number
  readonly escaped: number
  readonly leadTime: number | null
  readonly reputation: number
}

export const labResult = (mask: number, frames: ReadonlyArray<State> = labFrames(mask)): LabResult => {
  const s = frames.at(-1)!
  return {
    mask,
    shipped: s.stats.shipped,
    incidents: s.stats.incidents,
    escaped: s.stats.escaped.reduce((a, b) => a + b, 0),
    leadTime: dora(s).leadTime,
    reputation: s.reputation,
  }
}

/** A pipeline's name, e.g. "Tests + Properties", or "No verification". */
export const labName = (mask: number): string => {
  const names = LAB_STAGES.filter((s) => (mask & s.bit) !== 0).map((s) => s.short)
  return names.length === 0 ? "No verification" : names.join(" + ")
}

/** Verifier catch rates, in percent, by defect class (shallow, edge case, race, logic). */
export const catchRates = (type: keyof typeof DETECTION): readonly [number, number, number, number] => {
  const d = DETECTION[type]
  return [d[0] / 10, d[1] / 10, d[2] / 10, d[3] / 10]
}

/** The part of the floor a pipeline's line occupies, in tiles. */
export const labFocus = (mask: number): Focus => {
  const n = LAB_STAGES.filter((s) => (mask & s.bit) !== 0).length
  return { x0: -0.7, y0: 3.0, x1: 6 + 2 * n + 1.7, y1: 7.6 }
}

export interface Focus {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** Pipelines that ship at least as much with at most as many incidents, and are strictly better at one. */
export const dominators = (r: LabResult, all: ReadonlyArray<LabResult>): ReadonlyArray<LabResult> =>
  all.filter((o) => o.shipped >= r.shipped && o.incidents <= r.incidents && (o.shipped > r.shipped || o.incidents < r.incidents))

/** The efficient frontier: no other pipeline ships more without more incidents. Sorted by shipped. */
export const frontier = (all: ReadonlyArray<LabResult>): ReadonlyArray<LabResult> =>
  [...all.filter((r) => dominators(r, all).length === 0)].sort((a, b) => a.shipped - b.shipped || b.incidents - a.incidents)

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** One sentence on what a pipeline buys and what it costs, against shipping with no verification. */
export const verdict = (r: LabResult, all: ReadonlyArray<LabResult>): string => {
  const base = all.find((o) => o.mask === 0)
  const better = [...dominators(r, all)].sort((a, b) => b.shipped - a.shipped || a.incidents - b.incidents)[0]
  if (better)
    return `Dominated: ${labName(better.mask)} ships ${better.shipped} with ${plural(better.incidents, "incident")}. Same or better on both counts.`
  if (!base || r.mask === 0) return `Shipping blind: ${r.shipped} features out the door, and production pays for it with ${plural(r.incidents, "incident")} in ${LAB_TICKS} ticks.`
  const fewer = base.incidents - r.incidents
  const lost = base.shipped - r.shipped
  const cost = lost > 0 ? `for ${plural(lost, "fewer feature", "fewer features")}` : lost < 0 ? `and ${plural(-lost, "more feature", "more features")}` : "at the same pace"
  if (r.incidents === 0) return `On the frontier. Zero incidents, ${cost} than shipping blind.`
  if (fewer > 0) return `On the frontier. ${Math.round((100 * fewer) / Math.max(1, base.incidents))}% fewer incidents than shipping blind, ${cost}.`
  return `On the frontier: it ships the most (${r.shipped}), but with ${plural(r.incidents, "incident")}. ${cost === "at the same pace" ? "" : "Speed is all it buys."}`.trim()
}

/**
 * Chance, in percent, that one pass through a pipeline's stages catches a
 * defect of each class. The kernel rolls every hidden defect independently
 * at every stage, so the misses multiply.
 */
export const combinedCatch = (mask: number): readonly [number, number, number, number] => {
  const miss = LAB_STAGES.filter((s) => (mask & s.bit) !== 0).reduce(
    (m, s) => m.map((x, c) => x * (1 - DETECTION[s.type][c]! / 1000)),
    [1, 1, 1, 1],
  )
  return [0, 1, 2, 3].map((c) => 100 * (1 - miss[c]!)) as unknown as readonly [number, number, number, number]
}
