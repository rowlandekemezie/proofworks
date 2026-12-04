import { Bit, Kind } from "./flow.ts"
import type { Defects, Job, LessonId, StationType, Tech } from "./types.ts"

export interface StationSpec {
  readonly type: StationType
  readonly name: string
  readonly blurb: string
  readonly kind: Kind
  /** Verification bit granted (check stations only). */
  readonly bit: number
  readonly cost: number
  /** Human stations draw crew from staff; machine stations pay upkeep per slot. */
  readonly crew: "human" | "machine" | "none"
  readonly upkeep: number
  readonly slotPrice: number
  readonly defaultCap: number
  readonly maxSlots: number
  readonly tech: Tech | null
  readonly glyph: string
  readonly color: string
}

export const STATIONS: Readonly<Record<StationType, StationSpec>> = {
  inbox: {
    type: "inbox", name: "Inbox", kind: Kind.intake, bit: 0, cost: 60, crew: "none", upkeep: 0, slotPrice: 0,
    defaultCap: 0, maxSlots: 0, tech: null, glyph: "IN", color: "#7dd3fc",
    blurb: "Customer requests and hotfixes arrive here. Demand grows with your reputation.",
  },
  spec: {
    type: "spec", name: "Spec Desk", kind: Kind.spec, bit: 0, cost: 90, crew: "human", upkeep: 0, slotPrice: 0,
    defaultCap: 4, maxSlots: 4, tech: "spec", glyph: "SP", color: "#c4b5fd",
    blurb: "Write down what 'correct' means before building. Cuts logic defects at the Dev Bench by 80%.",
  },
  dev: {
    type: "dev", name: "Dev Bench", kind: Kind.dev, bit: 0, cost: 100, crew: "human", upkeep: 0, slotPrice: 0,
    defaultCap: 4, maxSlots: 6, tech: null, glyph: "DV", color: "#fbbf24",
    blurb: "Turns requests into code. Code has defects. Reworks fix defects that verifiers found. Finishing here resets an item's verification: changed code needs re-checking.",
  },
  unit: {
    type: "unit", name: "Test Rig", kind: Kind.check, bit: Bit.unit, cost: 70, crew: "machine", upkeep: 2, slotPrice: 40,
    defaultCap: 4, maxSlots: 4, tech: "unit", glyph: "UT", color: "#86efac",
    blurb: "Example-based tests on CI. Fast and cheap; great at shallow bugs, weak at edge cases, blind to races.",
  },
  prop: {
    type: "prop", name: "Property Lab", kind: Kind.check, bit: Bit.property, cost: 130, crew: "machine", upkeep: 3, slotPrice: 70,
    defaultCap: 4, maxSlots: 4, tech: "prop", glyph: "PB", color: "#34d399",
    blurb: "Generates thousands of inputs and shrinks failures to a minimal counterexample. Edge cases don't stand a chance.",
  },
  model: {
    type: "model", name: "Model Checker", kind: Kind.check, bit: Bit.model, cost: 200, crew: "machine", upkeep: 5, slotPrice: 120,
    defaultCap: 3, maxSlots: 3, tech: "model", glyph: "MC", color: "#22d3ee",
    blurb: "Explores every interleaving of a design (TLA+/TLC). Finds races nothing else will — but state spaces explode with size.",
  },
  proof: {
    type: "proof", name: "Proof Forge", kind: Kind.check, bit: Bit.proof, cost: 300, crew: "human", upkeep: 0, slotPrice: 0,
    defaultCap: 3, maxSlots: 3, tech: "proof", glyph: "PF", color: "#f472b6",
    blurb: "Machine-checked proofs (Lean 4). Eliminates every defect the spec can see. Cannot catch a wrong spec.",
  },
  review: {
    type: "review", name: "Code Review", kind: Kind.check, bit: Bit.review, cost: 60, crew: "human", upkeep: 0, slotPrice: 0,
    defaultCap: 4, maxSlots: 4, tech: "review", glyph: "CR", color: "#fda4af",
    blurb: "A second pair of eyes. Catches a little of everything, and is the best tool for 'this isn't what the customer asked for'.",
  },
  ship: {
    type: "ship", name: "Ship Gate", kind: Kind.deploy, bit: 0, cost: 100, crew: "machine", upkeep: 0, slotPrice: 50,
    defaultCap: 4, maxSlots: 3, tech: null, glyph: "SH", color: "#a5b4fc",
    blurb: "Deploys to production. Its gate policy rejects items missing required verification (proved: nothing ungated ever ships).",
  },
  trash: {
    type: "trash", name: "Won't Fix", kind: Kind.discard, bit: 0, cost: 20, crew: "none", upkeep: 0, slotPrice: 0,
    defaultCap: 8, maxSlots: 1, tech: null, glyph: "WF", color: "#94a3b8",
    blurb: "Close tickets without doing them. Keeps the line moving; customers notice.",
  },
}

export const STATION_TYPES = Object.keys(STATIONS) as ReadonlyArray<StationType>

/** Per-mille chance that a verifier detects one defect, by class [shallow, edge, race, logic]. */
export const DETECTION: Readonly<Record<"unit" | "prop" | "model" | "proof" | "review", Defects>> = {
  unit: [850, 300, 50, 100],
  prop: [750, 900, 150, 150],
  model: [100, 300, 950, 200],
  proof: [990, 990, 990, 0],
  review: [400, 250, 200, 500],
}

/** Per-mille chance per size unit that the Dev Bench injects a defect, by class. */
export const INJECTION: Defects = [120, 70, 30, 60]

/** Per-mille chance per tick that a production bug triggers an incident, by class. */
export const TRIGGER: Defects = [30, 15, 22, 12]

/** Reputation lost when an incident opens, by class. */
export const SEVERITY: Defects = [3, 4, 6, 5]

export const DEFECT_NAMES: readonly [string, string, string, string] = ["shallow", "edge case", "race", "logic"]

/** Paid every PAYDAY ticks, per engineer. */
export const SALARY = 5
export const PAYDAY = 4
export const HIRE_FEE = 60
export const REFACTOR_COST = 150
export const MAX_STAFF = 24
export const GRID_W = 16
export const GRID_H = 10

export const bitIndex = (bit: number): number => [1, 2, 4, 8, 16].indexOf(bit)

/** Work units an item needs at a station; each slot does one unit per tick. */
export const workFor = (type: StationType, job: Job, techs: ReadonlyArray<Tech>): number =>
  WORK_SCALE * baseWork(type, job, techs)

/** Ticks per work unit: one tick is a short slice of a working day. */
export const WORK_SCALE = 2

const baseWork = (type: StationType, job: Job, techs: ReadonlyArray<Tech>): number => {
  const has = (t: Tech) => techs.includes(t)
  const s = job.size
  switch (type) {
    case "inbox":
      return 0
    case "spec":
      return 1 + s
    case "dev": {
      const known = job.known[0] + job.known[1] + job.known[2] + job.known[3]
      const base = job.devs > 0 ? 1 + known * 2 : 2 * s + 1
      return has("kanban") ? Math.max(1, base - 1) : base
    }
    case "unit":
      return has("ci") ? 1 : 1 + (s >> 1)
    case "prop":
      return has("ci") ? 1 + (s >> 1) : 2 + s
    case "model":
      // state explosion: exponential in size, unless symmetry reduction is researched
      return has("symmetry") ? 1 + s : 1 + (1 << (s - 1))
    case "proof":
      return has("tactics") ? 2 * s : 4 * s
    case "review":
      return 1 + s
    case "ship":
      return 1
    case "trash":
      return 1
  }
}

export interface TechSpec {
  readonly tech: Tech
  readonly name: string
  readonly blurb: string
  /** KP cost to research; 0 = unlocked by its lesson instead. */
  readonly kp: number
  readonly lesson: LessonId | null
  readonly requires: Tech | null
}

export const TECHS: Readonly<Record<Tech, TechSpec>> = {
  unit: { tech: "unit", name: "Test Rig", kp: 0, lesson: "examples", requires: null, blurb: "Unlocks the Test Rig station." },
  prop: { tech: "prop", name: "Property Lab", kp: 0, lesson: "properties", requires: null, blurb: "Unlocks the Property Lab station." },
  model: { tech: "model", name: "Model Checker", kp: 0, lesson: "interleavings", requires: null, blurb: "Unlocks the Model Checker station and the Verify Factory tool." },
  proof: { tech: "proof", name: "Proof Forge", kp: 0, lesson: "proofs", requires: null, blurb: "Unlocks the Proof Forge station." },
  spec: { tech: "spec", name: "Spec Desk", kp: 0, lesson: "specs", requires: null, blurb: "Unlocks the Spec Desk station." },
  kanban: { tech: "kanban", name: "Kanban", kp: 0, lesson: "flow", requires: null, blurb: "Smaller batches: rework and dev work take 1 less unit." },
  review: { tech: "review", name: "Code Review", kp: 10, lesson: null, requires: null, blurb: "Unlocks the Code Review station." },
  ci: { tech: "ci", name: "CI Cache", kp: 30, lesson: null, requires: "unit", blurb: "Test Rig and Property Lab run much faster." },
  symmetry: { tech: "symmetry", name: "Symmetry Reduction", kp: 40, lesson: null, requires: "model", blurb: "Model checking cost grows linearly, not exponentially." },
  tactics: { tech: "tactics", name: "Tactic Library", kp: 50, lesson: null, requires: "proof", blurb: "Proofs take half the time." },
  pairing: { tech: "pairing", name: "Pair Programming", kp: 25, lesson: null, requires: null, blurb: "Dev Bench injects 30% fewer defects." },
  canary: { tech: "canary", name: "Canary Deploys", kp: 30, lesson: null, requires: null, blurb: "Incidents hurt half as much: you roll back before most users notice." },
  observability: { tech: "observability", name: "Observability", kp: 25, lesson: null, requires: null, blurb: "Open incidents stop draining reputation; production bugs surface as incidents sooner." },
}

export const TECH_ORDER: ReadonlyArray<Tech> = [
  "review", "unit", "prop", "model", "proof", "spec", "kanban", "ci", "symmetry", "tactics", "pairing", "canary", "observability",
]
