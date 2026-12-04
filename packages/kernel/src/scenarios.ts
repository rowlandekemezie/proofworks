import type { Defects, LessonId, ScenarioId, StationType, Tech } from "./types.ts"

/** A goal is data, not a function, so it can be displayed, serialised and checked identically everywhere. */
export interface Goal {
  readonly shipped?: number
  readonly maxIncidents?: number
  readonly minReputation?: number
  readonly minCash?: number
  /** Mean lead time (ticks) over the most recent ships must be at most this. */
  readonly maxLead?: number
  /** Each of these lessons must be completed. */
  readonly lessons?: ReadonlyArray<LessonId>
}

export interface Scenario {
  readonly id: ScenarioId
  readonly title: string
  readonly tagline: string
  readonly brief: ReadonlyArray<string>
  /** Ticks until the contract ends; reaching it without meeting the goal loses (unless `survival`). */
  readonly duration: number
  /** Reaching `duration` alive is a win (score attack). */
  readonly survival: boolean
  readonly cash: number
  readonly staff: number
  readonly reputation: number
  /** Per-mille chance per tick that an inbox receives a request (scaled by reputation). */
  readonly demand: number
  /** Per-mille share of requests that are bug reports rather than features. */
  readonly bugShare: number
  /** Percent multipliers on defect injection by class. */
  readonly defectMix: Defects
  readonly techs: ReadonlyArray<Tech>
  readonly lessons: ReadonlyArray<LessonId>
  readonly layout: ReadonlyArray<{ readonly type: StationType; readonly x: number; readonly y: number; readonly slots?: number }>
  /** Links between layout entries, by index into `layout`. */
  readonly wires: ReadonlyArray<readonly [from: number, port: 0 | 1, to: number]>
  readonly gates?: ReadonlyArray<readonly [index: number, mask: number]>
  readonly goal: Goal
  readonly next: ScenarioId | null
}

const basicLine = [
  { type: "inbox", x: 1, y: 5 },
  { type: "dev", x: 5, y: 5, slots: 1 },
  { type: "ship", x: 10, y: 5 },
] as const

export const SCENARIOS: Readonly<Record<ScenarioId, Scenario>> = {
  "first-ship": {
    id: "first-ship",
    title: "Hello, Ship",
    tagline: "Your first contract: get features to customers.",
    brief: [
      "Requests arrive at the Inbox, get built at the Dev Bench, and go live through the Ship Gate.",
      "Press ▶ to run the clock. Click a station to inspect it; drag from a station's port to another station to connect them.",
      "Hire a second engineer and give the Dev Bench another slot to double throughput.",
    ],
    duration: 480,
    survival: false,
    cash: 600,
    staff: 1,
    reputation: 50,
    demand: 90,
    bugShare: 150,
    defectMix: [40, 0, 0, 0],
    techs: [],
    lessons: [],
    layout: basicLine,
    wires: [
      [0, 0, 1],
      [1, 0, 2],
    ],
    goal: { shipped: 14 },
    next: "bugs-bite",
  },
  "bugs-bite": {
    id: "bugs-bite",
    title: "Bugs Bite Back",
    tagline: "Shipping fast is easy. Shipping fast without fires is the job.",
    brief: [
      "Every defect that reaches production may become an incident: reputation drops and a hotfix lands in your Inbox.",
      "Complete the Example Tests lesson to unlock the Test Rig. Put it between Dev and Ship.",
      "A verifier has two ports: pass (green) and fail (red). Route failures back to the Dev Bench for rework.",
    ],
    duration: 720,
    survival: false,
    cash: 700,
    staff: 2,
    reputation: 50,
    demand: 80,
    bugShare: 200,
    defectMix: [120, 30, 0, 20],
    techs: ["review"],
    lessons: ["examples"],
    layout: [...basicLine.slice(0, 2), { type: "ship", x: 13, y: 5 }],
    wires: [
      [0, 0, 1],
      [1, 0, 2],
    ],
    goal: { shipped: 15, minReputation: 40, lessons: ["examples"] },
    next: "edge-cases",
  },
  "edge-cases": {
    id: "edge-cases",
    title: "Edge of the Map",
    tagline: "A fintech client. Their users type the strangest things.",
    brief: [
      "This client's requests are full of edge cases: empty lists, max values, unicode, leap years.",
      "Example tests catch what you thought of. Property-based tests catch what you didn't.",
      "Complete the Property Hunt lesson to unlock the Property Lab, then make the Ship Gate require it.",
    ],
    duration: 900,
    survival: false,
    cash: 900,
    staff: 3,
    reputation: 50,
    demand: 80,
    bugShare: 200,
    defectMix: [80, 260, 10, 30],
    techs: ["review", "unit"],
    lessons: ["examples", "properties"],
    layout: [
      { type: "inbox", x: 1, y: 5 },
      { type: "dev", x: 4, y: 5, slots: 2 },
      { type: "unit", x: 8, y: 5 },
      { type: "ship", x: 13, y: 5 },
    ],
    wires: [
      [0, 0, 1],
      [1, 0, 2],
      [2, 0, 3],
      [2, 1, 1],
    ],
    goal: { shipped: 20, maxIncidents: 5, lessons: ["properties"] },
    next: "race-day",
  },
  "race-day": {
    id: "race-day",
    title: "Race Day",
    tagline: "A payments platform. Everything happens twice, at the same time.",
    brief: [
      "Distributed systems fail in interleavings no test will ever schedule.",
      "Complete the Interleaving Hunt to unlock the Model Checker (and the Verify Factory tool).",
      "Model checking cost explodes with item size. Research Symmetry Reduction when you can.",
    ],
    duration: 1000,
    survival: false,
    cash: 1100,
    staff: 3,
    reputation: 50,
    demand: 75,
    bugShare: 150,
    defectMix: [60, 60, 320, 30],
    techs: ["review", "unit", "prop"],
    lessons: ["examples", "properties", "interleavings"],
    layout: [
      { type: "inbox", x: 1, y: 5 },
      { type: "dev", x: 4, y: 5, slots: 2 },
      { type: "unit", x: 7, y: 5 },
      { type: "ship", x: 14, y: 5 },
    ],
    wires: [
      [0, 0, 1],
      [1, 0, 2],
      [2, 0, 3],
      [2, 1, 1],
    ],
    goal: { shipped: 22, maxIncidents: 4, lessons: ["interleavings"] },
    next: "flight-software",
  },
  "flight-software": {
    id: "flight-software",
    title: "Flight Software",
    tagline: "An avionics contract. Zero incidents. Not 'few'. Zero.",
    brief: [
      "Proofs eliminate every defect the specification can describe — and nothing else.",
      "Unlock the Spec Desk (TLA+ invariants lesson) to stop building the wrong thing, and the Proof Forge (Lean tactics lesson) to stop building it wrong.",
      "The Ship Gate's policy is your safety case: what must every shipped item have passed?",
    ],
    duration: 1200,
    survival: false,
    cash: 2600,
    staff: 4,
    reputation: 60,
    demand: 55,
    bugShare: 100,
    defectMix: [100, 120, 150, 220],
    techs: ["review", "unit", "prop", "model"],
    lessons: ["examples", "properties", "interleavings", "specs", "proofs"],
    layout: [
      { type: "inbox", x: 1, y: 5 },
      { type: "dev", x: 5, y: 5, slots: 2 },
      { type: "ship", x: 15, y: 5 },
    ],
    wires: [[0, 0, 1]],
    goal: { shipped: 12, maxIncidents: 0, lessons: ["specs", "proofs"] },
    next: "flow-state",
  },
  "flow-state": {
    id: "flow-state",
    title: "Flow State",
    tagline: "Everything is urgent. So nothing moves.",
    brief: [
      "Little's Law: average items in progress = throughput × average lead time.",
      "Piling more work into the factory does not make it come out faster. It makes it come out later.",
      "Use WIP limits (station capacity) to keep lead time low while shipping steadily.",
    ],
    duration: 1000,
    survival: false,
    cash: 1400,
    staff: 4,
    reputation: 55,
    demand: 230,
    bugShare: 150,
    defectMix: [100, 80, 40, 40],
    techs: ["review", "unit", "prop"],
    lessons: ["examples", "properties", "flow"],
    layout: [
      { type: "inbox", x: 1, y: 5 },
      { type: "dev", x: 4, y: 5, slots: 3 },
      { type: "unit", x: 8, y: 5 },
      { type: "prop", x: 11, y: 5 },
      { type: "ship", x: 15, y: 5 },
      { type: "trash", x: 4, y: 9 },
    ],
    wires: [
      [0, 0, 1],
      [1, 0, 2],
      [2, 0, 3],
      [2, 1, 1],
      [3, 0, 4],
      [3, 1, 1],
    ],
    goal: { shipped: 30, maxLead: 34, lessons: ["flow"] },
    next: null,
  },
  daily: {
    id: "daily",
    title: "Daily Foundry",
    tagline: "Same seed for everyone today. Survive 960 ticks; best score wins.",
    brief: [
      "Every lesson is available. Every tech can be researched.",
      "Your run is a replay: the server re-simulates every command to verify your score.",
    ],
    duration: 960,
    survival: true,
    cash: 1200,
    staff: 3,
    reputation: 50,
    demand: 90,
    bugShare: 180,
    defectMix: [100, 120, 120, 80],
    techs: ["review"],
    lessons: ["examples", "properties", "interleavings", "specs", "proofs", "flow"],
    layout: [
      { type: "inbox", x: 1, y: 5 },
      { type: "dev", x: 4, y: 5, slots: 2 },
      { type: "ship", x: 14, y: 5 },
    ],
    wires: [[0, 0, 1]],
    goal: {},
    next: null,
  },
  sandbox: {
    id: "sandbox",
    title: "Sandbox",
    tagline: "Unlimited time, lots of cash. Build the factory of your dreams.",
    brief: ["Everything is unlocked. Experiment, then use Verify Factory to model-check your design."],
    duration: 0,
    survival: true,
    cash: 20000,
    staff: 10,
    reputation: 70,
    demand: 100,
    bugShare: 150,
    defectMix: [100, 100, 100, 100],
    techs: ["review", "unit", "prop", "model", "proof", "spec", "kanban"],
    lessons: ["examples", "properties", "interleavings", "specs", "proofs", "flow"],
    layout: basicLine,
    wires: [
      [0, 0, 1],
      [1, 0, 2],
    ],
    goal: {},
    next: null,
  },
}

export const CAMPAIGN: ReadonlyArray<ScenarioId> = [
  "first-ship",
  "bugs-bite",
  "edge-cases",
  "race-day",
  "flight-software",
  "flow-state",
]

/** The daily challenge seed: a pure function of the UTC date string (YYYY-MM-DD). */
export const dailySeed = (isoDate: string): number => {
  let h = 0x811c9dc5
  const s = `proofworks/daily/${isoDate}`
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
