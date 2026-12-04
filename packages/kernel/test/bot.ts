/**
 * A reference player. Used to check that every contract is winnable and as a
 * source of realistic command streams for the property tests.
 */
import { STATIONS, TECHS, GRID_W, GRID_H } from "../src/catalog.ts"
import * as F from "../src/flow.ts"
import { humanSlots, step } from "../src/kernel.ts"
import { SCENARIOS } from "../src/scenarios.ts"
import type { Command, Machine, State, StationType, Tech } from "../src/types.ts"
import { ANSWERS } from "./answers.ts"

const CHECK_ORDER: ReadonlyArray<StationType> = ["unit", "prop", "model", "review", "proof"]
const RESEARCH: ReadonlyArray<Tech> = ["ci", "pairing", "symmetry", "observability", "canary", "tactics"]

const first = (s: State, t: StationType): Machine | undefined => s.machines.find((m) => m.type === t)
const freeTile = (s: State, x0: number, y0: number): readonly [number, number] => {
  for (let r = 0; r < 8; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = x0 + dx
        const y = y0 + dy
        if (x >= 0 && y >= 0 && x < GRID_W && y < GRID_H && !s.machines.some((m) => m.x === x && m.y === y)) return [x, y]
      }
  return [0, 0]
}

export interface BotOptions {
  /** Which verifier stations the bot is willing to build. */
  readonly checks?: ReadonlyArray<StationType>
  readonly maxStaff?: number
  readonly devCrew?: number
  /** WIP limit to apply to every station queue. */
  readonly wip?: number
}

/** Commands the bot wants to issue in this state (before the next tick). */
export const botCommands = (s: State, opts: BotOptions = {}): ReadonlyArray<Command> => {
  const sc = SCENARIOS[s.scenario]
  const wantChecks = opts.checks ?? CHECK_ORDER
  for (const l of sc.lessons) if (!s.lessons.includes(l)) return [{ t: "learn", lesson: l, answer: ANSWERS[l] }]
  for (const t of RESEARCH) {
    const spec = TECHS[t]
    if (!s.techs.includes(t) && s.knowledge >= spec.kp + 5 && (!spec.requires || s.techs.includes(spec.requires)))
      return [{ t: "research", tech: t }]
  }
  const inbox = first(s, "inbox")
  const dev = first(s, "dev")
  const ship = first(s, "ship")
  if (!inbox || !dev || !ship) return []

  // build missing verifiers (and a spec desk) when affordable
  const reserve = 500 + 60 * s.staff
  const missing = wantChecks.filter((t) => {
    const tech = STATIONS[t].tech
    return (!tech || s.techs.includes(tech)) && !first(s, t)
  })
  for (const t of missing) {
    if (s.cash < STATIONS[t].cost + reserve) break
    const [x, y] = freeTile(s, dev.x + 2 + CHECK_ORDER.indexOf(t) * 2, dev.y)
    return [{ t: "build", type: t, x, y }]
  }
  if (s.techs.includes("spec") && !first(s, "spec") && s.cash > STATIONS.spec.cost + reserve) {
    const [x, y] = freeTile(s, inbox.x + 1, inbox.y - 2)
    return [{ t: "build", type: "spec", x, y }]
  }

  // wiring: inbox -> [spec] -> dev -> checks... -> ship; failures back to dev
  const spec = first(s, "spec")
  const checks = CHECK_ORDER.map((t) => first(s, t)).filter((m): m is Machine => m !== undefined)
  const chain: Machine[] = [inbox, ...(spec ? [spec] : []), dev, ...checks, ship]
  const want: Array<readonly [number, 0 | 1, number]> = []
  for (let k = 0; k + 1 < chain.length; k++) want.push([chain[k]!.id, 0, chain[k + 1]!.id])
  for (const c of checks) want.push([c.id, 1, dev.id])
  want.push([ship.id, 1, dev.id])
  for (const [a, p, b] of want) {
    const l = F.linkAt(s.flow, a, p)
    if (l && l.to === b) continue
    if (l) return [{ t: "unlink", from: a, port: p }]
    return [{ t: "link", from: a, port: p, to: b }]
  }
  const gate = checks.reduce((m, c) => m | STATIONS[c.type].bit, 0)
  if (F.station(s.flow, ship.id)!.param !== gate) return [{ t: "gate", id: ship.id, mask: gate }]

  // staffing
  const used = humanSlots(s.flow, s.machines)
  const maxStaff = opts.maxStaff ?? 7
  const humans = chain.filter((m) => STATIONS[m.type].crew === "human")
  for (const m of humans) {
    const st = F.station(s.flow, m.id)!
    const target = m.type === "dev" ? (opts.devCrew ?? 3) : 1
    if (st.slots < target) {
      if (used < s.staff) return [{ t: "crew", id: m.id, n: st.slots + 1 }]
      if (s.staff < maxStaff && s.cash > 500) return [{ t: "hire" }]
    }
  }
  if (opts.wip !== undefined)
    for (const m of [dev]) {
      const st = F.station(s.flow, m.id)!
      if (st.cap !== opts.wip && st.queue.length <= opts.wip) return [{ t: "wip", id: m.id, cap: opts.wip }]
    }
  if (s.debt > 20 && s.cash > 900) return [{ t: "refactor" }]
  return []
}

export interface PlayResult {
  readonly state: State
  readonly log: ReadonlyArray<Command>
}

export const playBot = (s0: State, maxTicks = 3000, opts: BotOptions = {}): PlayResult => {
  let s = s0
  const log: Command[] = []
  while (s.phase === "running" && s.tick < maxTicks) {
    for (let k = 0; k < 4; k++) {
      const cs = botCommands(s, opts)
      if (cs.length === 0) break
      for (const c of cs) {
        const r = step(s, c)
        log.push(c)
        s = r.state
      }
    }
    s = step(s, { t: "tick" }).state
    log.push({ t: "tick" })
  }
  return { state: s, log }
}
