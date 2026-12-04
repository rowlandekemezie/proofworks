/**
 * Lessons: short interactive exercises that unlock verification techniques.
 *
 * Each lesson's answer is checked by a pure validator in the kernel, so a
 * `learn` command is proof-carrying: the server re-checks your proof script,
 * counterexample or invariant when it re-simulates a leaderboard run.
 */
import { explore, reachable, type System } from "./explore.ts"
import { And, Imp, Not, Or, V, runScript, type Prop } from "./prover.ts"
import type { LessonId, Tech } from "./types.ts"

export interface LessonSpec {
  readonly id: LessonId
  readonly title: string
  readonly technique: string
  readonly kp: number
  readonly tech: Tech
  readonly summary: string
  readonly learnMore: ReadonlyArray<readonly [label: string, url: string]>
}

export const LESSONS: Readonly<Record<LessonId, LessonSpec>> = {
  examples: {
    id: "examples", title: "Example Tests", technique: "Example-based testing", kp: 15, tech: "unit",
    summary: "Tests are examples. They catch exactly the bugs you thought to look for.",
    learnMore: [["Kent Beck — Test-Driven Development", "https://www.oreilly.com/library/view/test-driven-development/0321146530/"]],
  },
  properties: {
    id: "properties", title: "Property Hunt", technique: "Property-based testing (fast-check)", kp: 25, tech: "prop",
    summary: "State what must always be true; let the machine search for inputs that break it, then shrink them.",
    learnMore: [["fast-check documentation", "https://fast-check.dev/"], ["Hughes — QuickCheck testing for fun and profit", "https://www.cs.tufts.edu/~nr/cs257/archive/john-hughes/quick.pdf"]],
  },
  interleavings: {
    id: "interleavings", title: "Interleaving Hunt", technique: "Model checking (TLA+ / TLC)", kp: 30, tech: "model",
    summary: "Explore every interleaving of a concurrent design, not just the ones your test happened to schedule.",
    learnMore: [["Learn TLA+", "https://learntla.com/"], ["Lamport — Specifying Systems", "https://lamport.azurewebsites.net/tla/book.html"]],
  },
  specs: {
    id: "specs", title: "Invariants", technique: "Specification (TLA+ invariants)", kp: 25, tech: "spec",
    summary: "An invariant is a predicate true in every reachable state. Writing one down is how you find out your design is wrong.",
    learnMore: [["Lamport — Thinking Above the Code", "https://www.youtube.com/watch?v=-4Yp3j_jk8Q"], ["Learn TLA+: invariants", "https://learntla.com/core/invariants.html"]],
  },
  proofs: {
    id: "proofs", title: "Proof Forge", technique: "Interactive theorem proving (Lean 4)", kp: 40, tech: "proof",
    summary: "A proof is a program the computer checks. If it compiles, the theorem holds — for the spec you wrote.",
    learnMore: [["Theorem Proving in Lean 4", "https://lean-lang.org/theorem_proving_in_lean4/"], ["Lean 4 tactic reference", "https://lean-lang.org/doc/reference/latest/Tactic-Proofs/"]],
  },
  flow: {
    id: "flow", title: "Little's Law", technique: "Flow (queueing theory, WIP limits)", kp: 20, tech: "kanban",
    summary: "Work in progress = throughput × lead time. To cut lead time without hiring, cut WIP.",
    learnMore: [["Little's law", "https://en.wikipedia.org/wiki/Little%27s_law"], ["Reinertsen — The Principles of Product Development Flow", "https://www.goodreads.com/book/show/6278270"]],
  },
}

export const LESSON_ORDER: ReadonlyArray<LessonId> = ["examples", "properties", "interleavings", "specs", "proofs", "flow"]

// =================================================== L1 example tests

export const clampSpec = (x: number, lo: number, hi: number): number => Math.min(Math.max(x, lo), hi)
export const clampBuggy = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? lo : x)
export const CLAMP_SOURCE = `function clamp(x, lo, hi) {
  if (x < lo) return lo
  if (x > hi) return lo
  return x
}`
export const CLAMP_PASSING: ReadonlyArray<readonly [number, number, number]> = [
  [5, 0, 10],
  [-3, 0, 10],
  [0, 0, 10],
]

export const leapSpec = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
export const leapBuggy = (y: number): boolean => y % 4 === 0 && y % 100 !== 0
export const LEAP_SOURCE = `function isLeapYear(y) {
  return y % 4 === 0 && y % 100 !== 0
}`
export const LEAP_PASSING: ReadonlyArray<number> = [2024, 2023, 1900]

const intIn = (s: string, lo: number, hi: number): number | null => {
  if (!/^-?\d{1,6}$/.test(s.trim())) return null
  const n = Number(s.trim())
  return n >= lo && n <= hi ? n : null
}

/** Answer: `x,lo,hi|year` — one failing example for each function. */
export const checkExamples = (answer: string): string | null => {
  const [c = "", y = ""] = answer.split("|")
  const [xs = "", los = "", his = ""] = c.split(",")
  const x = intIn(xs, -99999, 99999)
  const lo = intIn(los, -99999, 99999)
  const hi = intIn(his, -99999, 99999)
  if (x === null || lo === null || hi === null) return "clamp: give three integers x,lo,hi"
  if (lo > hi) return "clamp: lo must be ≤ hi"
  if (clampBuggy(x, lo, hi) === clampSpec(x, lo, hi)) return "clamp: that example passes — the bug is still hiding"
  const year = intIn(y, 1, 9999)
  if (year === null) return "isLeapYear: give a year"
  if (leapBuggy(year) === leapSpec(year)) return "isLeapYear: that example passes — the bug is still hiding"
  return null
}

// ================================================ L2 property hunt (RLE)

/** Run-length encoding: "aaab" -> "3a1b". */
export const rleEncodeSpec = (s: string): string => {
  let out = ""
  for (let k = 0; k < s.length; ) {
    let j = k
    while (j < s.length && s[j] === s[k]) j++
    out += `${j - k}${s[k]}`
    k = j
  }
  return out
}
/** The bug: counts are written with a single digit. */
export const rleEncodeBuggy = (s: string): string => {
  let out = ""
  for (let k = 0; k < s.length; ) {
    let j = k
    while (j < s.length && s[j] === s[k]) j++
    out += `${String(j - k).slice(-1)}${s[k]}`
    k = j
  }
  return out
}
export const rleDecode = (e: string): string => {
  let out = ""
  for (const m of e.matchAll(/(\d+)(\D)/g)) out += m[2]!.repeat(Number(m[1]))
  return out
}
export const RLE_SOURCE = `function encode(s) {
  let out = ""
  for (let i = 0; i < s.length; ) {
    let j = i
    while (j < s.length && s[j] === s[i]) j++
    out += String(j - i).slice(-1) + s[i]
    i = j
  }
  return out
}

function decode(e) {
  let out = ""
  for (const [, n, c] of e.matchAll(/(\\d+)(\\D)/g)) out += c.repeat(+n)
  return out
}`

export interface RleProperty {
  readonly id: string
  readonly label: string
  readonly code: string
  readonly holds: (encode: (s: string) => string, s: string) => boolean
}

export const RLE_PROPERTIES: ReadonlyArray<RleProperty> = [
  {
    id: "empty",
    label: "Encoding the empty string gives the empty string",
    code: `encode("") === ""`,
    holds: (encode) => encode("") === "",
  },
  {
    id: "bounded",
    label: "Output is never more than twice as long as the input",
    code: `encode(s).length <= 2 * s.length`,
    holds: (encode, s) => encode(s).length <= 2 * s.length,
  },
  {
    id: "shape",
    label: "Output alternates digit, letter, digit, letter…",
    code: `/^(\\d\\D)*$/.test(encode(s))`,
    holds: (encode, s) => /^(\d\D)*$/.test(encode(s)),
  },
  {
    id: "roundtrip",
    label: "Decoding the encoding gives back the input",
    code: `decode(encode(s)) === s`,
    holds: (encode, s) => rleDecode(encode(s)) === s,
  },
]

/** Answer: `<propertyId>:<shrunk counterexample>`. Must be the minimal failing input. */
export const checkProperties = (answer: string): string | null => {
  const k = answer.indexOf(":")
  const id = k < 0 ? answer : answer.slice(0, k)
  const cx = k < 0 ? "" : answer.slice(k + 1)
  const prop = RLE_PROPERTIES.find((p) => p.id === id)
  if (!prop) return "unknown property"
  if (!/^[a-c]{0,64}$/.test(cx)) return "the counterexample must be a string over a, b, c"
  if (prop.holds(rleEncodeBuggy, cx)) return "that input satisfies the property — it is not a counterexample"
  if (!prop.holds(rleEncodeSpec, cx)) return "that input breaks the property even for a correct encoder"
  if (cx.length !== 10 || new Set(cx).size !== 1) return "not minimal yet — shrink it: what is the smallest failing input?"
  return null
}

// ========================================== L3 interleavings (RMW race)

export type Fix = "none" | "sleep" | "lock" | "cas"

/** Two deploy workers each bump a shared version counter. */
export interface RmwState {
  readonly x: number
  readonly pc: readonly [number, number]
  readonly tmp: readonly [number, number]
  readonly lock: number
}

const DONE: Readonly<Record<Fix, number>> = { none: 2, sleep: 3, lock: 4, cas: 2 }

export const RMW_CODE: Readonly<Record<Fix, ReadonlyArray<string>>> = {
  none: ["tmp := version", "version := tmp + 1"],
  sleep: ["tmp := version", "sleep(100ms)", "version := tmp + 1"],
  lock: ["acquire(lock)", "tmp := version", "version := tmp + 1", "release(lock)"],
  cas: ["tmp := version", "if version = tmp then version := tmp + 1 else goto 1"],
}

export const rmwInit: RmwState = { x: 0, pc: [0, 0], tmp: [0, 0], lock: 0 }

const setAt = <T,>(xs: readonly [T, T], p: number, v: T): readonly [T, T] => (p === 0 ? [v, xs[1]] : [xs[0], v])

/** Successor of process p (0 or 1) under a fix, or null if it cannot move. */
export const rmwStep = (fix: Fix, s: RmwState, p: number): RmwState | null => {
  const pc = s.pc[p]!
  if (pc >= DONE[fix]) return null
  const go = (patch: Partial<RmwState>, nextPc: number): RmwState => ({ ...s, ...patch, pc: setAt(s.pc, p, nextPc) })
  switch (fix) {
    case "none":
      return pc === 0 ? go({ tmp: setAt(s.tmp, p, s.x) }, 1) : go({ x: s.tmp[p]! + 1 }, 2)
    case "sleep":
      return pc === 0 ? go({ tmp: setAt(s.tmp, p, s.x) }, 1) : pc === 1 ? go({}, 2) : go({ x: s.tmp[p]! + 1 }, 3)
    case "lock":
      if (pc === 0) return s.lock === 0 ? go({ lock: p + 1 }, 1) : null
      if (pc === 1) return go({ tmp: setAt(s.tmp, p, s.x) }, 2)
      if (pc === 2) return go({ x: s.tmp[p]! + 1 }, 3)
      return go({ lock: 0 }, 4)
    case "cas":
      if (pc === 0) return go({ tmp: setAt(s.tmp, p, s.x) }, 1)
      return s.x === s.tmp[p] ? go({ x: s.x + 1 }, 2) : go({}, 0)
  }
}

export const rmwDone = (fix: Fix, s: RmwState): boolean => s.pc[0] === DONE[fix] && s.pc[1] === DONE[fix]
/** The safety property: once both workers finished, the version went up by exactly two. */
export const rmwBad = (fix: Fix, s: RmwState): boolean => rmwDone(fix, s) && s.x !== 2

export const rmwSystem = (fix: Fix): System<RmwState> => ({
  init: [rmwInit],
  next: (s) =>
    [0, 1].flatMap((p) => {
      const s2 = rmwStep(fix, s, p)
      return s2 ? [[`P${p + 1}: ${RMW_CODE[fix][s.pc[p]!]}`, s2] as const] : []
    }),
  key: (s) => `${s.x}|${s.pc.join(",")}|${s.tmp.join(",")}|${s.lock}`,
})

export const rmwCheck = (fix: Fix) =>
  explore(rmwSystem(fix), {
    invariant: (s) => (rmwBad(fix, s) ? "VersionBumpedTwice" : null),
    terminal: (s) => rmwDone(fix, s),
  })

/** Answer: `<schedule>|<fix>` where schedule is a list of process numbers, e.g. `1 2 1 2|cas`. */
export const checkInterleavings = (answer: string): string | null => {
  const [sched = "", fix = ""] = answer.split("|")
  const steps = sched.trim().split(/[\s,]+/).filter((t) => t.length > 0)
  if (steps.length === 0 || steps.length > 12 || !steps.every((t) => t === "1" || t === "2"))
    return "schedule: list which worker moves at each step, e.g. 1 2 1 2"
  let s = rmwInit
  for (const t of steps) {
    const s2 = rmwStep("none", s, Number(t) - 1)
    if (!s2) return `worker ${t} has already finished`
    s = s2
  }
  if (!rmwBad("none", s)) return "that schedule does not break the invariant — both bumps landed"
  if (fix !== "lock" && fix !== "cas" && fix !== "sleep") return "pick a fix"
  const r = rmwCheck(fix as Fix)
  if (r.violation) return `the model checker still finds a counterexample with '${fix}'`
  return null
}

// ============================================ L4 specs (invariants)

export type LockKind = "atomic" | "naive"

/** Two workers sharing a deploy lock. pc: 0 idle, 1 checked (naive only), 2 deploying. */
export interface LockState {
  readonly pc: readonly [number, number]
  readonly lock: number
}

export const lockSystem = (kind: LockKind): System<LockState> => ({
  init: [{ pc: [0, 0], lock: 0 }],
  next: (s) =>
    [0, 1].flatMap((p) => {
      const pc = s.pc[p]!
      const me = p + 1
      const go = (nextPc: number, lock: number) => [[`W${me}`, { pc: setAt(s.pc, p, nextPc), lock }] as const]
      if (kind === "atomic") {
        if (pc === 0 && s.lock === 0) return go(2, me)
        if (pc === 2) return go(0, 0)
        return []
      }
      if (pc === 0 && s.lock === 0) return go(1, s.lock) // saw the lock free…
      if (pc === 1) return go(2, me) // …and takes it, without re-checking
      if (pc === 2) return go(0, 0)
      return []
    }),
  key: (s) => `${s.pc.join(",")}|${s.lock}`,
})

export interface LockPredicate {
  readonly id: string
  readonly tla: string
  readonly english: string
  readonly holds: (s: LockState) => boolean
}

export const LOCK_PREDICATES: ReadonlyArray<LockPredicate> = [
  {
    id: "mutex",
    tla: `~(pc[1] = "deploy" /\\ pc[2] = "deploy")`,
    english: "Never two deploys at once",
    holds: (s) => !(s.pc[0] === 2 && s.pc[1] === 2),
  },
  {
    id: "owner",
    tla: `\\A w \\in W : pc[w] = "deploy" => lock = w`,
    english: "A deploying worker holds the lock",
    holds: (s) => [0, 1].every((p) => s.pc[p] !== 2 || s.lock === p + 1),
  },
  {
    id: "free",
    tla: `lock = 0`,
    english: "The lock is free",
    holds: (s) => s.lock === 0,
  },
  {
    id: "held",
    tla: `lock # 0 => \\E w \\in W : pc[w] = "deploy"`,
    english: "If the lock is held, someone is deploying",
    holds: (s) => s.lock === 0 || s.pc.some((x) => x === 2),
  },
  {
    id: "busy",
    tla: `\\E w \\in W : pc[w] = "deploy"`,
    english: "Someone is deploying",
    holds: (s) => s.pc.some((x) => x === 2),
  },
]

/** Which predicates hold in every reachable state of a lock design (computed, not hard-coded). */
export const lockInvariants = (kind: LockKind): ReadonlyArray<string> => {
  const states = reachable(lockSystem(kind))
  return LOCK_PREDICATES.filter((p) => states.every(p.holds)).map((p) => p.id)
}

export const PROPERTY_KINDS: ReadonlyArray<readonly [statement: string, kind: "S" | "L"]> = [
  ["Every deploy request is eventually served", "L"],
  ["The version number never decreases", "S"],
  ["No customer sees an unverified build", "S"],
  ["The incident queue is eventually empty", "L"],
]

/** Answer: `<atomic ids>|<naive ids>|<S/L string>`, e.g. `mutex,owner|held|LSSL`. */
export const checkSpecs = (answer: string): string | null => {
  const [a = "", n = "", kinds = ""] = answer.split("|")
  const norm = (s: string) => s.split(",").map((t) => t.trim()).filter((t) => t.length > 0).sort().join(",")
  if (norm(a) !== [...lockInvariants("atomic")].sort().join(",")) return "test-and-set lock: that is not exactly the set of invariants"
  if (norm(n) !== [...lockInvariants("naive")].sort().join(",")) return "check-then-set lock: that is not exactly the set of invariants"
  if (kinds.trim().toUpperCase() !== PROPERTY_KINDS.map(([, k]) => k).join("")) return "safety vs liveness: not quite"
  return null
}

// ================================================= L5 proofs (tactics)

export interface Theorem {
  readonly name: string
  readonly statement: Prop
  readonly hint: string
}

const p = V("p")
const q = V("q")
const r = V("r")

export const THEOREMS: ReadonlyArray<Theorem> = [
  { name: "and_swap", statement: Imp(And(p, q), And(q, p)), hint: "intro h, then split h into its parts, then build the pair." },
  { name: "imp_trans", statement: Imp(Imp(p, q), Imp(Imp(q, r), Imp(p, r))), hint: "intro three hypotheses, then apply them backwards from the goal." },
  { name: "or_swap", statement: Imp(Or(p, q), Or(q, p)), hint: "case-split the disjunction; in each case pick a side." },
  { name: "modus_tollens", statement: Imp(Imp(p, q), Imp(Not(q), Not(p))), hint: "¬p means p → False. intro everything, then apply the negation." },
]

/** Answer: one script per theorem, separated by a line containing only `---`. */
export const checkProofs = (answer: string): string | null => {
  const scripts = answer.split(/\n?^---$\n?/m)
  if (scripts.length !== THEOREMS.length) return `expected ${THEOREMS.length} proofs`
  for (let k = 0; k < THEOREMS.length; k++) {
    const t = THEOREMS[k]!
    const run = runScript(t.statement, scripts[k]!)
    if (run.error) return `${t.name}: step ${run.error.step + 1}: ${run.error.message}`
    if (!run.complete) return `${t.name}: unsolved goals remain`
  }
  return null
}

// ======================================================= L6 Little's law

export const FLOW_QUESTIONS: ReadonlyArray<{ readonly q: string; readonly options?: ReadonlyArray<string>; readonly a: string }> = [
  { q: "Your Dev Bench holds 12 items on average and finishes 3 per day. What is the average lead time, in days?", a: "4" },
  { q: "Throughput is 3 items per day and you promise customers a 2-day lead time. What is the most work you can have in progress on average?", a: "6" },
  {
    q: "Demand just doubled. Which keeps lead time stable without hiring?",
    options: ["Raise WIP limits so more work can start", "Keep WIP limits and say no to some work (Won't Fix)", "Skip verification to go faster"],
    a: "b",
  },
]

/** Answer: comma-separated answers, e.g. `4,6,b`. */
export const checkFlow = (answer: string): string | null => {
  const parts = answer.split(",").map((s) => s.trim().toLowerCase())
  for (let k = 0; k < FLOW_QUESTIONS.length; k++) if (parts[k] !== FLOW_QUESTIONS[k]!.a) return `question ${k + 1}: not quite`
  return null
}

// ================================================================ all

export const VALIDATORS: Readonly<Record<LessonId, (answer: string) => string | null>> = {
  examples: checkExamples,
  properties: checkProperties,
  interleavings: checkInterleavings,
  specs: checkSpecs,
  proofs: checkProofs,
  flow: checkFlow,
}

/** null when the answer is accepted, otherwise feedback for the player. */
export const checkLesson = (lesson: LessonId, answer: string): string | null =>
  answer.length > 4000 ? "answer too long" : VALIDATORS[lesson](answer)
