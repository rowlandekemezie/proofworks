import type { Flow, Micro, Guard } from "./flow.ts"

/** What the player can place. Each maps onto a flow `kind` (+ param). */
export type StationType =
  | "inbox"
  | "spec"
  | "dev"
  | "unit"
  | "prop"
  | "model"
  | "proof"
  | "review"
  | "ship"
  | "trash"

/** Defect classes. Index into a `Defects` tuple. */
export const DefectClass = { shallow: 0, edge: 1, race: 2, logic: 3 } as const
export type DefectClass = (typeof DefectClass)[keyof typeof DefectClass]
export type Defects = readonly [shallow: number, edge: number, race: number, logic: number]
export const NO_DEFECTS: Defects = [0, 0, 0, 0]

export type Tech =
  | "unit"
  | "prop"
  | "model"
  | "proof"
  | "spec"
  | "review"
  | "ci"
  | "symmetry"
  | "tactics"
  | "pairing"
  | "canary"
  | "observability"
  | "kanban"

export type LessonId = "examples" | "properties" | "interleavings" | "proofs" | "specs" | "flow"

export type ScenarioId =
  | "first-ship"
  | "bugs-bite"
  | "edge-cases"
  | "race-day"
  | "flight-software"
  | "flow-state"
  | "daily"
  | "sandbox"

/** Game-level metadata for a flow station. */
export interface Machine {
  readonly id: number
  readonly type: StationType
  readonly x: number
  readonly y: number
}

export type JobKind = "feature" | "bug" | "hotfix"

/** Game-level metadata for a flow item. */
export interface Job {
  readonly id: number
  readonly kind: JobKind
  readonly size: number
  readonly value: number
  readonly born: number
  /** Defects present in the code, by class (detected or not). */
  readonly latent: Defects
  /** Defects a verifier has detected and that still await a fix. */
  readonly known: Defects
  /** Remaining work units at the current station. */
  readonly work: number
  readonly specd: boolean
  /** How many times the Dev Bench has finished this job (0 = not built yet). */
  readonly devs: number
  /** For hotfixes: the incident this job resolves. */
  readonly incident: number | null
  /** Bitmask of verifier bits that ever caught a defect in this job. */
  readonly caughtBy: number
}

export interface ProdBug {
  readonly id: number
  readonly cls: DefectClass
  readonly shippedAt: number
}

export interface Incident {
  readonly id: number
  readonly cls: DefectClass
  readonly openedAt: number
  /** The hotfix job currently in the factory, if any. */
  readonly hotfix: number | null
}

export interface Sample {
  readonly t: number
  readonly wip: number
  readonly shipped: number
  readonly cash: number
  readonly rep: number
  readonly incidents: number
}

export interface Stats {
  readonly shipped: number
  readonly shippedValue: number
  readonly features: number
  /** Defects caught, indexed by check bit position (unit, prop, model, proof, review). */
  readonly caught: readonly [number, number, number, number, number]
  /** Defects that reached production, by class. */
  readonly escaped: Defects
  readonly incidents: number
  readonly resolved: number
  readonly mttrSum: number
  /** Shipped items that carried at least one latent defect. */
  readonly failedChanges: number
  readonly leadSum: number
  /** Ticks of the most recent ships (bounded), newest last. */
  readonly recentShips: ReadonlyArray<number>
  /** Lead times of the most recent ships (bounded), newest last. */
  readonly recentLeads: ReadonlyArray<number>
  readonly scrapped: number
}

export type Phase = "running" | "won" | "lost"

/**
 * The entire game. Every field is explicit and serialisable; there is no
 * hidden state anywhere (the RNG state is `rng`, the clock is `tick`).
 */
export interface State {
  readonly v: 1
  readonly scenario: ScenarioId
  readonly seed: number
  readonly rng: number
  readonly tick: number
  readonly phase: Phase
  readonly outcome: string | null
  readonly flow: Flow
  readonly machines: ReadonlyArray<Machine>
  readonly jobs: ReadonlyArray<Job>
  readonly nextStation: number
  readonly cash: number
  readonly reputation: number
  readonly staff: number
  readonly debt: number
  readonly knowledge: number
  readonly mrr: number
  readonly techs: ReadonlyArray<Tech>
  readonly lessons: ReadonlyArray<LessonId>
  readonly bugs: ReadonlyArray<ProdBug>
  readonly incidents: ReadonlyArray<Incident>
  /** Incidents waiting for a hotfix job to be raised at an inbox. */
  readonly pendingHotfix: ReadonlyArray<number>
  readonly nextBug: number
  readonly nextIncident: number
  readonly stats: Stats
  readonly history: ReadonlyArray<Sample>
}

export type Command =
  | { readonly t: "tick" }
  | { readonly t: "build"; readonly type: StationType; readonly x: number; readonly y: number }
  | { readonly t: "demolish"; readonly id: number }
  | { readonly t: "relocate"; readonly id: number; readonly x: number; readonly y: number }
  | { readonly t: "link"; readonly from: number; readonly port: number; readonly to: number }
  | { readonly t: "unlink"; readonly from: number; readonly port: number }
  | { readonly t: "wip"; readonly id: number; readonly cap: number }
  | { readonly t: "crew"; readonly id: number; readonly n: number }
  | { readonly t: "gate"; readonly id: number; readonly mask: number }
  | { readonly t: "hire" }
  | { readonly t: "fire" }
  | { readonly t: "refactor" }
  | { readonly t: "research"; readonly tech: Tech }
  | { readonly t: "learn"; readonly lesson: LessonId; readonly answer: string }

export type GameEvent =
  | { readonly e: "shipped"; readonly job: number; readonly kind: JobKind; readonly value: number; readonly escaped: number }
  | { readonly e: "caught"; readonly job: number; readonly station: number; readonly defects: number }
  | { readonly e: "incident"; readonly id: number; readonly cls: DefectClass }
  | { readonly e: "resolved"; readonly id: number; readonly ttr: number }
  | { readonly e: "scrapped"; readonly job: number }
  | { readonly e: "learned"; readonly lesson: LessonId; readonly kp: number }
  | { readonly e: "researched"; readonly tech: Tech }
  | { readonly e: "phase"; readonly phase: Phase; readonly reason: string }

export type TraceLine = readonly [Micro, { readonly ok: true } | { readonly ok: false; readonly guard: Guard }]

export type StepResult =
  | { readonly ok: true; readonly state: State; readonly events: ReadonlyArray<GameEvent>; readonly trace: ReadonlyArray<TraceLine> }
  | { readonly ok: false; readonly state: State; readonly reason: string; readonly trace: ReadonlyArray<TraceLine> }
