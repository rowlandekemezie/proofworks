/**
 * The game kernel: `init` and `step`. Pure functions of explicit state.
 *
 * All flow changes go through `flow.apply` as micro-steps (see SEMANTICS.md),
 * which is what lets us check the kernel against the Lean model and the TLA+
 * spec. Inside `step` we use a local working copy for speed; nothing escapes
 * except the returned value, so the function is referentially transparent.
 */
import * as F from "./flow.ts"
import {
  DETECTION,
  GRID_H,
  GRID_W,
  HIRE_FEE,
  INJECTION,
  MAX_STAFF,
  REFACTOR_COST,
  PAYDAY,
  SALARY,
  SEVERITY,
  STATIONS,
  TECHS,
  TECH_ORDER,
  TRIGGER,
  bitIndex,
  workFor,
} from "./catalog.ts"
import { LESSONS, checkLesson } from "./lessons.ts"
import { below, chance, seedRng } from "./rng.ts"
import { SCENARIOS, type Goal, type Scenario } from "./scenarios.ts"
import type {
  Command,
  Defects,
  GameEvent,
  Incident,
  Job,
  Machine,
  ProdBug,
  Sample,
  ScenarioId,
  State,
  Stats,
  StepResult,
  Tech,
  TraceLine,
} from "./types.ts"

const RECENT = 30
const HISTORY = 300
const SAMPLE_EVERY = 8

const emptyStats: Stats = {
  shipped: 0,
  shippedValue: 0,
  features: 0,
  caught: [0, 0, 0, 0, 0],
  escaped: [0, 0, 0, 0],
  incidents: 0,
  resolved: 0,
  mttrSum: 0,
  failedChanges: 0,
  leadSum: 0,
  recentShips: [],
  recentLeads: [],
  scrapped: 0,
}

export const scenarioOf = (s: State): Scenario => SCENARIOS[s.scenario]
export const machineOf = (s: State, id: number): Machine | undefined => s.machines.find((m) => m.id === id)
export const jobOf = (s: State, id: number): Job | undefined => s.jobs.find((j) => j.id === id)

export const humanSlots = (flow: F.Flow, machines: ReadonlyArray<Machine>): number =>
  machines.reduce((n, m) => (STATIONS[m.type].crew === "human" ? n + (F.station(flow, m.id)?.slots ?? 0) : n), 0)

const sortTechs = (ts: ReadonlyArray<Tech>): ReadonlyArray<Tech> => TECH_ORDER.filter((t) => ts.includes(t))

// ================================================================ init

export const init = (scenarioId: ScenarioId, seed: number): State => {
  const sc = SCENARIOS[scenarioId]
  let flow = F.empty
  const machines: Machine[] = []
  let staffLeft = sc.staff
  sc.layout.forEach((l, k) => {
    const spec = STATIONS[l.type]
    let slots = spec.crew === "none" ? (l.type === "trash" ? 1 : 0) : 1
    if (spec.crew === "human") {
      slots = Math.min(l.slots ?? 1, staffLeft)
      staffLeft -= slots
    }
    const r = F.apply(flow, { op: "build", s: k, kind: spec.kind, cap: spec.defaultCap, slots, param: spec.bit })
    if (!r.ok) throw new Error(`scenario ${scenarioId}: layout ${k}: ${r.guard}`)
    flow = r.flow
    machines.push({ id: k, type: l.type, x: l.x, y: l.y })
  })
  for (const [a, p, b] of sc.wires) {
    const r = F.apply(flow, { op: "link", a, p, b })
    if (!r.ok) throw new Error(`scenario ${scenarioId}: wire ${a}/${p}>${b}: ${r.guard}`)
    flow = r.flow
  }
  for (const [k, mask] of sc.gates ?? []) {
    const r = F.apply(flow, { op: "setparam", s: k, v: mask })
    if (!r.ok) throw new Error(`scenario ${scenarioId}: gate ${k}: ${r.guard}`)
    flow = r.flow
  }
  return {
    v: 1,
    scenario: scenarioId,
    seed: seed >>> 0,
    rng: seedRng(seed),
    tick: 0,
    phase: "running",
    outcome: null,
    flow,
    machines,
    jobs: [],
    nextStation: sc.layout.length,
    cash: sc.cash,
    reputation: sc.reputation,
    staff: sc.staff,
    debt: 0,
    knowledge: 0,
    mrr: 0,
    techs: sortTechs(sc.techs),
    lessons: [],
    bugs: [],
    incidents: [],
    pendingHotfix: [],
    nextBug: 0,
    nextIncident: 0,
    stats: emptyStats,
    history: [{ t: 0, wip: 0, shipped: 0, cash: sc.cash, rep: sc.reputation, incidents: 0 }],
  }
}

// ======================================================== working copy

/** Mutable scratch space local to one `step` call. Never escapes. */
interface Work {
  s: State
  flow: F.Flow
  jobs: Map<number, Job>
  rng: number
  events: GameEvent[]
  trace: TraceLine[] | null
}

const begin = (s: State, trace: boolean): Work => ({
  s,
  flow: s.flow,
  jobs: new Map(s.jobs.map((j) => [j.id, j])),
  rng: s.rng,
  events: [],
  trace: trace ? [] : null,
})

const micro = (w: Work, m: F.Micro): boolean => {
  const r = F.apply(w.flow, m)
  w.trace?.push([m, r.ok ? { ok: true } : { ok: false, guard: r.guard }])
  if (r.ok) w.flow = r.flow
  return r.ok
}

const roll = (w: Work, perMille: number): boolean => {
  const [b, r] = chance(w.rng, perMille)
  w.rng = r
  return b
}

const pickBelow = (w: Work, n: number): number => {
  const [x, r] = below(w.rng, n)
  w.rng = r
  return x
}

const finishWork = (w: Work): State => ({
  ...w.s,
  flow: w.flow,
  rng: w.rng,
  jobs: [...w.jobs.values()].sort((a, b) => a.id - b.id),
})

const ok = (w: Work): StepResult => ({ ok: true, state: finishWork(w), events: w.events, trace: w.trace ?? [] })
const no = (s: State, reason: string, w?: Work): StepResult => ({ ok: false, state: s, reason, trace: w?.trace ?? [] })

const clampRep = (r: number): number => Math.max(0, Math.min(100, r))
const sum4 = (d: Defects): number => d[0] + d[1] + d[2] + d[3]
const pushBounded = <T,>(xs: ReadonlyArray<T>, x: T, n: number): ReadonlyArray<T> =>
  xs.length >= n ? [...xs.slice(xs.length - n + 1), x] : [...xs, x]

const GUARD_TEXT: Partial<Record<F.Guard, string>> = {
  self: "a station cannot feed itself",
  noout: "this station has no output on that port",
  portkind: "only verifiers and the Ship Gate have a fail port",
  sink: "nothing can flow into an Inbox",
  taken: "that port is already connected — disconnect it first",
  nolink: "that port is not connected",
  shrink: "finish the work in progress first",
  cap: "capacity must be between 0 and 64",
  slots: "too many slots",
  param: "invalid gate policy",
  nostation: "no such station",
}
const explain = (g: F.Guard): string => GUARD_TEXT[g] ?? g

// ================================================================ step

export interface StepOptions {
  /** Record every micro-step attempted, with its result (for refinement checking). */
  readonly trace?: boolean
}

export const step = (s: State, c: Command, opts: StepOptions = {}): StepResult => {
  if (s.phase !== "running") return no(s, "the contract is over")
  const w = begin(s, opts.trace ?? false)
  const sc = SCENARIOS[s.scenario]
  switch (c.t) {
    case "tick":
      return tick(w, sc)

    case "build": {
      const spec = STATIONS[c.type]
      if (!spec) return no(s, "unknown station type")
      if (spec.tech && !s.techs.includes(spec.tech)) return no(s, `${spec.name} is locked — complete its lesson first`)
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y) || c.x < 0 || c.y < 0 || c.x >= GRID_W || c.y >= GRID_H)
        return no(s, "outside the factory floor")
      if (s.machines.some((m) => m.x === c.x && m.y === c.y)) return no(s, "that tile is taken")
      if (s.cash < spec.cost) return no(s, `need $${spec.cost}`)
      const free = s.staff - humanSlots(s.flow, s.machines)
      const slots = spec.crew === "human" ? Math.min(1, free) : spec.crew === "machine" ? 1 : c.type === "trash" ? 1 : 0
      const id = s.nextStation
      if (!micro(w, { op: "build", s: id, kind: spec.kind, cap: spec.defaultCap, slots, param: spec.bit })) return no(s, "cannot build", w)
      w.s = {
        ...w.s,
        machines: [...s.machines, { id, type: c.type, x: c.x, y: c.y }],
        nextStation: id + 1,
        cash: s.cash - spec.cost,
      }
      return ok(w)
    }

    case "demolish": {
      const m = machineOf(s, c.id)
      if (!m) return no(s, "no such station")
      if (!micro(w, { op: "demolish", s: c.id })) return no(s, "cannot demolish", w)
      const alive = new Set(w.flow.items.map((it) => it.id))
      const reopened: number[] = []
      let scrappedJobs = 0
      for (const j of [...w.jobs.values()]) {
        if (alive.has(j.id)) continue
        w.jobs.delete(j.id)
        scrappedJobs++
        if (j.incident !== null) reopened.push(j.incident)
      }
      w.s = {
        ...w.s,
        machines: s.machines.filter((x) => x.id !== c.id),
        cash: s.cash + Math.floor(STATIONS[m.type].cost / 2),
        incidents: s.incidents.map((i) => (reopened.includes(i.id) ? { ...i, hotfix: null } : i)),
        pendingHotfix: [...s.pendingHotfix, ...reopened],
        stats: { ...s.stats, scrapped: s.stats.scrapped + scrappedJobs },
      }
      return ok(w)
    }

    case "relocate": {
      const m = machineOf(s, c.id)
      if (!m) return no(s, "no such station")
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y) || c.x < 0 || c.y < 0 || c.x >= GRID_W || c.y >= GRID_H)
        return no(s, "outside the factory floor")
      if (s.machines.some((x) => x.id !== c.id && x.x === c.x && x.y === c.y)) return no(s, "that tile is taken")
      w.s = { ...s, machines: s.machines.map((x) => (x.id === c.id ? { ...x, x: c.x, y: c.y } : x)) }
      return ok(w)
    }

    case "link": {
      const r = F.apply(s.flow, { op: "link", a: c.from, p: c.port, b: c.to })
      micro(w, { op: "link", a: c.from, p: c.port, b: c.to })
      return r.ok ? ok(w) : no(s, explain(r.guard), w)
    }

    case "unlink": {
      const r = F.apply(s.flow, { op: "unlink", a: c.from, p: c.port })
      micro(w, { op: "unlink", a: c.from, p: c.port })
      return r.ok ? ok(w) : no(s, explain(r.guard), w)
    }

    case "wip": {
      const m = machineOf(s, c.id)
      if (!m) return no(s, "no such station")
      if (m.type === "inbox") return no(s, "the Inbox has no queue")
      const r = F.apply(s.flow, { op: "setcap", s: c.id, cap: c.cap })
      micro(w, { op: "setcap", s: c.id, cap: c.cap })
      return r.ok ? ok(w) : no(s, r.guard === "shrink" ? "the queue already holds more than that" : explain(r.guard), w)
    }

    case "crew": {
      const m = machineOf(s, c.id)
      if (!m) return no(s, "no such station")
      const spec = STATIONS[m.type]
      if (spec.crew === "none") return no(s, `the ${spec.name} needs no crew`)
      if (!Number.isInteger(c.n) || c.n < 0 || c.n > spec.maxSlots) return no(s, `between 0 and ${spec.maxSlots} slots`)
      const cur = F.station(s.flow, c.id)!.slots
      let cash = s.cash
      if (spec.crew === "human") {
        if (humanSlots(s.flow, s.machines) - cur + c.n > s.staff) return no(s, "not enough engineers — hire more")
      } else if (c.n > cur) {
        const price = (c.n - cur) * spec.slotPrice
        if (cash < price) return no(s, `need $${price}`)
        cash -= price
      }
      const r = F.apply(s.flow, { op: "setslots", s: c.id, n: c.n })
      micro(w, { op: "setslots", s: c.id, n: c.n })
      if (!r.ok) return no(s, explain(r.guard), w)
      w.s = { ...w.s, cash }
      return ok(w)
    }

    case "gate": {
      const m = machineOf(s, c.id)
      if (!m || m.type !== "ship") return no(s, "gate policies live on Ship Gates")
      if (!Number.isInteger(c.mask) || c.mask < 0 || c.mask > F.MAXPARAM) return no(s, "invalid gate policy")
      const r = F.apply(s.flow, { op: "setparam", s: c.id, v: c.mask })
      micro(w, { op: "setparam", s: c.id, v: c.mask })
      return r.ok ? ok(w) : no(s, explain(r.guard), w)
    }

    case "hire": {
      if (s.staff >= MAX_STAFF) return no(s, "the office is full")
      if (s.cash < HIRE_FEE) return no(s, `hiring costs $${HIRE_FEE}`)
      w.s = { ...s, staff: s.staff + 1, cash: s.cash - HIRE_FEE }
      return ok(w)
    }

    case "fire": {
      if (s.staff - humanSlots(s.flow, s.machines) < 1) return no(s, "everyone is assigned — free up a slot first")
      w.s = { ...s, staff: s.staff - 1 }
      return ok(w)
    }

    case "refactor": {
      if (s.debt <= 0) return no(s, "no tech debt to pay down")
      if (s.cash < REFACTOR_COST) return no(s, `refactoring costs $${REFACTOR_COST}`)
      w.s = { ...s, debt: Math.max(0, s.debt - 15), cash: s.cash - REFACTOR_COST }
      return ok(w)
    }

    case "research": {
      const t = TECHS[c.tech]
      if (!t) return no(s, "unknown tech")
      if (s.techs.includes(c.tech)) return no(s, "already researched")
      if (t.lesson) return no(s, `unlocked by the ${LESSONS[t.lesson].title} lesson`)
      if (t.requires && !s.techs.includes(t.requires)) return no(s, `requires ${TECHS[t.requires].name}`)
      if (s.knowledge < t.kp) return no(s, `need ${t.kp} KP`)
      w.s = { ...s, techs: sortTechs([...s.techs, c.tech]), knowledge: s.knowledge - t.kp }
      w.events.push({ e: "researched", tech: c.tech })
      return ok(w)
    }

    case "learn": {
      const l = LESSONS[c.lesson]
      if (!l) return no(s, "unknown lesson")
      if (!sc.lessons.includes(c.lesson)) return no(s, "this lesson is not part of this contract")
      if (s.lessons.includes(c.lesson)) return no(s, "already completed")
      if (typeof c.answer !== "string") return no(s, "missing answer")
      const feedback = checkLesson(c.lesson, c.answer)
      if (feedback) return no(s, feedback)
      w.s = {
        ...s,
        lessons: [...s.lessons, c.lesson].sort(),
        techs: sortTechs([...s.techs, l.tech]),
        knowledge: s.knowledge + l.kp,
      }
      w.events.push({ e: "learned", lesson: c.lesson, kp: l.kp })
      return evaluate(w, sc, true)
    }
  }
}

// ================================================================ tick

const newJob = (w: Work, id: number, tick: number, sc: Scenario): Job => {
  const isBug = roll(w, sc.bugShare)
  const size = [1, 2, 2, 3, 3, 3, 4, 4, 5][pickBelow(w, 9)]!
  const value = isBug ? 6 + size * 2 : size * 12 + pickBelow(w, 12)
  return {
    id,
    kind: isBug ? "bug" : "feature",
    size,
    value,
    born: tick,
    latent: [0, 0, 0, 0],
    known: [0, 0, 0, 0],
    work: 0,
    specd: false,
    devs: 0,
    incident: null,
    caughtBy: 0,
  }
}

const inject = (w: Work, job: Job, sc: Scenario, rate: number): Defects => {
  const techs = w.s.techs
  const out = [...job.latent] as [number, number, number, number]
  for (let c = 0; c < 4; c++) {
    let pm = INJECTION[c]! * job.size
    pm = Math.floor((pm * sc.defectMix[c]!) / 100)
    pm = Math.floor((pm * (100 + w.s.debt)) / 100)
    pm = Math.floor((pm * rate) / 100)
    if (c === 3 && job.specd) pm = Math.floor(pm / 5)
    if (techs.includes("pairing")) pm = Math.floor((pm * 7) / 10)
    let n = Math.floor(pm / 1000)
    if (roll(w, pm % 1000)) n++
    out[c] = out[c]! + n
  }
  return out
}

const tick = (w: Work, sc: Scenario): StepResult => {
  const now = w.s.tick
  let { reputation: rep, cash, knowledge, mrr, debt, stats } = w.s
  let incidents: Incident[] = [...w.s.incidents]
  let pending: number[] = [...w.s.pendingHotfix]
  let bugs: ProdBug[] = [...w.s.bugs]
  let nextBug = w.s.nextBug
  let nextIncident = w.s.nextIncident
  const techs = w.s.techs
  const typeOf = new Map(w.s.machines.map((m) => [m.id, m.type]))

  // 1. arrivals -----------------------------------------------------
  for (const m of w.s.machines) {
    if (m.type !== "inbox") continue
    const st = F.station(w.flow, m.id)
    if (!st || st.out) continue
    const id = w.flow.created
    if (pending.length > 0) {
      const inc = pending[0]!
      if (!micro(w, { op: "create", s: m.id })) continue
      pending = pending.slice(1)
      incidents = incidents.map((i) => (i.id === inc ? { ...i, hotfix: id } : i))
      w.jobs.set(id, {
        id, kind: "hotfix", size: 1, value: 0, born: now, latent: [0, 0, 0, 0], known: [0, 0, 0, 0],
        work: 0, specd: false, devs: 0, incident: inc, caughtBy: 0,
      })
    } else if (roll(w, Math.floor((sc.demand * (60 + rep)) / 110))) {
      if (!micro(w, { op: "create", s: m.id })) continue
      w.jobs.set(id, newJob(w, id, now, sc))
    }
  }

  // 2. work ---------------------------------------------------------
  for (const st of w.flow.stations)
    for (const i of st.proc) {
      const j = w.jobs.get(i)!
      if (j.work > 0) w.jobs.set(i, { ...j, work: j.work - 1 })
    }

  // 3. completions --------------------------------------------------
  for (const st0 of w.flow.stations) {
    const type = typeOf.get(st0.id)!
    for (const i of st0.proc) {
      const j = w.jobs.get(i)!
      if (j.work > 0) continue
      const st = F.station(w.flow, st0.id)!
      switch (type) {
        case "spec": {
          if (st.out) break
          if (micro(w, { op: "finish", s: st.id, i, p: 0 })) w.jobs.set(i, { ...j, specd: true })
          break
        }
        case "dev": {
          if (st.out) break
          if (!micro(w, { op: "finish", s: st.id, i, p: 0 })) break
          const fixed: Job =
            j.devs === 0
              ? j
              : {
                  ...j,
                  latent: [
                    j.latent[0] - j.known[0],
                    j.latent[1] - j.known[1],
                    j.latent[2] - j.known[2],
                    j.latent[3] - j.known[3],
                  ],
                  known: [0, 0, 0, 0],
                }
          const latent = inject(w, fixed, sc, j.devs === 0 ? 100 : 40)
          w.jobs.set(i, { ...fixed, latent, devs: j.devs + 1 })
          break
        }
        case "unit":
        case "prop":
        case "model":
        case "proof":
        case "review": {
          if (st.out) break
          const det = DETECTION[type]
          const known = [...j.known] as [number, number, number, number]
          let found = 0
          for (let c = 0; c < 4; c++) {
            const hidden = j.latent[c]! - j.known[c]!
            for (let k = 0; k < hidden; k++)
              if (roll(w, det[c]!)) {
                known[c] = known[c]! + 1
                found++
              }
          }
          const port = sum4(known) > 0 ? 1 : 0
          if (!micro(w, { op: "finish", s: st.id, i, p: port })) break
          const bit = STATIONS[type].bit
          w.jobs.set(i, { ...j, known, caughtBy: found > 0 ? j.caughtBy | bit : j.caughtBy })
          if (found > 0) {
            const caught = [...stats.caught] as [number, number, number, number, number]
            const bi = bitIndex(bit)
            caught[bi] = caught[bi]! + found
            stats = { ...stats, caught }
            knowledge += 2 * found
            w.events.push({ e: "caught", job: i, station: st.id, defects: found })
          }
          break
        }
        case "ship": {
          const passed = F.passedOf(w.flow, i)
          if ((st.param & passed) !== st.param) {
            if (!st.out) micro(w, { op: "reject", s: st.id, i })
            break
          }
          if (!micro(w, { op: "ship", s: st.id, i })) break
          w.jobs.delete(i)
          const escaped = sum4(j.latent)
          for (let c = 0; c < 4; c++)
            for (let k = 0; k < j.latent[c]!; k++) bugs.push({ id: nextBug++, cls: c as 0 | 1 | 2 | 3, shippedAt: now })
          const lead = now - j.born
          stats = {
            ...stats,
            shipped: stats.shipped + 1,
            shippedValue: stats.shippedValue + j.value,
            features: stats.features + (j.kind === "feature" ? 1 : 0),
            escaped: [
              stats.escaped[0] + j.latent[0],
              stats.escaped[1] + j.latent[1],
              stats.escaped[2] + j.latent[2],
              stats.escaped[3] + j.latent[3],
            ],
            failedChanges: stats.failedChanges + (escaped > 0 ? 1 : 0),
            leadSum: stats.leadSum + lead,
            recentShips: pushBounded(stats.recentShips, now, RECENT),
            recentLeads: pushBounded(stats.recentLeads, lead, RECENT),
          }
          knowledge += 1
          debt += escaped
          if (j.kind === "feature") {
            mrr += j.value
            rep += 1
          } else if (j.kind === "bug") {
            mrr += Math.floor(j.value / 2)
            rep += 1
          } else if (j.incident !== null) {
            const inc = incidents.find((x) => x.id === j.incident)
            if (inc) {
              incidents = incidents.filter((x) => x.id !== inc.id)
              stats = { ...stats, resolved: stats.resolved + 1, mttrSum: stats.mttrSum + (now - inc.openedAt) }
              rep += 2
              w.events.push({ e: "resolved", id: inc.id, ttr: now - inc.openedAt })
            }
          }
          w.events.push({ e: "shipped", job: i, kind: j.kind, value: j.value, escaped })
          break
        }
        case "trash": {
          if (!micro(w, { op: "scrap", s: st.id, i })) break
          w.jobs.delete(i)
          stats = { ...stats, scrapped: stats.scrapped + 1 }
          if (j.incident !== null) {
            incidents = incidents.map((x) => (x.id === j.incident ? { ...x, hotfix: null } : x))
            pending = [...pending, j.incident]
          } else rep -= 1
          w.events.push({ e: "scrapped", job: i })
          break
        }
        default:
          break
      }
    }
  }

  // 4. moves: work already in the factory first, new intake last
  //    ("stop starting, start finishing" — rework is never starved by arrivals)
  for (const intakePass of [false, true])
    for (const st of w.flow.stations) {
      if ((st.kind === F.Kind.intake) !== intakePass) continue
      const cur = F.station(w.flow, st.id)!
      if (cur.out && F.linkAt(w.flow, cur.id, cur.out.port)) micro(w, { op: "move", s: cur.id })
    }

  // 5. starts -------------------------------------------------------
  for (const st0 of w.flow.stations) {
    const type = typeOf.get(st0.id)!
    if (type === "inbox") continue
    for (;;) {
      const st = F.station(w.flow, st0.id)!
      if (st.queue.length === 0 || st.proc.length >= st.slots) break
      const i = st.queue[0]!
      if (!micro(w, { op: "start", s: st.id })) break
      const j = w.jobs.get(i)!
      w.jobs.set(i, { ...j, work: workFor(type, j, techs) })
    }
  }

  // 6. production and money ----------------------------------------
  const keep: ProdBug[] = []
  for (const b of bugs) {
    const pm = techs.includes("observability") ? Math.floor((TRIGGER[b.cls]! * 3) / 2) : TRIGGER[b.cls]!
    if (!roll(w, pm)) {
      keep.push(b)
      continue
    }
    const sev = techs.includes("canary") ? Math.ceil(SEVERITY[b.cls]! / 2) : SEVERITY[b.cls]!
    const id = nextIncident++
    incidents.push({ id, cls: b.cls, openedAt: now, hotfix: null })
    pending.push(id)
    rep -= sev
    cash -= 15 * sev
    mrr = Math.floor((mrr * 97) / 100)
    stats = { ...stats, incidents: stats.incidents + 1 }
    w.events.push({ e: "incident", id, cls: b.cls })
  }
  bugs = keep
  if (!techs.includes("observability") && now % 24 === 23) rep -= incidents.length

  cash += Math.floor((mrr * (50 + clampRep(rep))) / 4000)
  if (now % PAYDAY === PAYDAY - 1) {
    cash -= w.s.staff * SALARY
    for (const m of w.s.machines) {
      const spec = STATIONS[m.type]
      if (spec.crew === "machine") cash -= spec.upkeep * (F.station(w.flow, m.id)?.slots ?? 0)
    }
  }
  rep = clampRep(rep)

  const t = now + 1
  const wip = w.flow.items.length
  const history: ReadonlyArray<Sample> =
    t % SAMPLE_EVERY === 0
      ? pushBounded(w.s.history, { t, wip, shipped: stats.shipped, cash, rep, incidents: incidents.length }, HISTORY)
      : w.s.history

  w.s = {
    ...w.s,
    tick: t,
    reputation: rep,
    cash,
    knowledge,
    mrr,
    debt,
    stats,
    incidents,
    pendingHotfix: pending,
    bugs,
    nextBug,
    nextIncident,
    history,
  }
  return evaluate(w, sc, false)
}

// ============================================================ outcome

export const meanLead = (s: State): number | null =>
  s.stats.recentLeads.length === 0 ? null : s.stats.recentLeads.reduce((a, b) => a + b, 0) / s.stats.recentLeads.length

export interface GoalProgress {
  readonly label: string
  readonly done: boolean
  readonly failed: boolean
}

export const goalProgress = (s: State, g: Goal = SCENARIOS[s.scenario].goal): ReadonlyArray<GoalProgress> => {
  const out: GoalProgress[] = []
  if (g.shipped !== undefined)
    out.push({ label: `Ship ${g.shipped} items (${Math.min(s.stats.shipped, g.shipped)}/${g.shipped})`, done: s.stats.shipped >= g.shipped, failed: false })
  if (g.maxIncidents !== undefined)
    out.push({ label: `At most ${g.maxIncidents} incidents (${s.stats.incidents} so far)`, done: s.stats.incidents <= g.maxIncidents, failed: s.stats.incidents > g.maxIncidents })
  if (g.minReputation !== undefined)
    out.push({ label: `Reputation ≥ ${g.minReputation} (now ${s.reputation})`, done: s.reputation >= g.minReputation, failed: false })
  if (g.minCash !== undefined) out.push({ label: `Cash ≥ $${g.minCash}`, done: s.cash >= g.minCash, failed: false })
  if (g.maxLead !== undefined) {
    const ml = meanLead(s)
    out.push({
      label: `Mean lead time ≤ ${g.maxLead} ticks over the last ${RECENT} ships (${ml === null ? "–" : ml.toFixed(1)})`,
      done: ml !== null && s.stats.recentLeads.length >= Math.min(RECENT, g.shipped ?? RECENT) && ml <= g.maxLead,
      failed: false,
    })
  }
  for (const l of g.lessons ?? []) out.push({ label: `Complete the ${LESSONS[l].title} lesson`, done: s.lessons.includes(l), failed: false })
  return out
}

const evaluate = (w: Work, sc: Scenario, lessonOnly: boolean): StepResult => {
  const s = w.s
  const end = (phase: "won" | "lost", reason: string) => {
    w.s = { ...s, phase, outcome: reason }
    w.events.push({ e: "phase", phase, reason })
  }
  if (!lessonOnly) {
    if (s.reputation <= 0) end("lost", "Your customers lost faith and left.")
    else if (s.cash < -500) end("lost", "The money ran out.")
  }
  if (w.s.phase === "running") {
    const goals = goalProgress(s, sc.goal)
    if (goals.some((g) => g.failed)) end("lost", "Too many incidents: the client cancelled the contract.")
    else if (!sc.survival && goals.length > 0 && goals.every((g) => g.done)) end("won", "Contract fulfilled.")
    else if (!lessonOnly && sc.duration > 0 && s.tick >= sc.duration)
      sc.survival ? end("won", "You made it to the end of the quarter.") : end("lost", "Out of time: the contract deadline passed.")
  }
  return ok(w)
}

/** Final score: a pure function of the state (the server recomputes it from the replay). */
export const score = (s: State): number => {
  const st = s.stats
  return Math.max(
    0,
    st.shippedValue * 4 +
      st.features * 10 +
      Math.floor(Math.max(0, s.cash) / 20) +
      s.reputation * 10 +
      s.lessons.length * 150 -
      st.incidents * 40 +
      (s.phase === "won" ? 500 : 0),
  )
}
