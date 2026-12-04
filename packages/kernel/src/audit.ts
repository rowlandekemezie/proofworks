/**
 * Game-level invariants on top of the seven flow invariants. The UI shows the
 * live result (a "0 violations" badge) and every property test asserts it.
 */
import { STATIONS, TECH_ORDER } from "./catalog.ts"
import * as F from "./flow.ts"
import { humanSlots } from "./kernel.ts"
import { SCENARIOS } from "./scenarios.ts"
import type { State } from "./types.ts"

export interface Finding {
  readonly invariant: string
  readonly detail: string
}

const isInt = (n: unknown): boolean => typeof n === "number" && Number.isSafeInteger(n)

export const audit = (s: State): ReadonlyArray<Finding> => {
  const out: Finding[] = F.violations(s.flow).map((v) => ({ invariant: `flow.${v.invariant}`, detail: v.detail }))
  const bad = (invariant: string, detail: string) => out.push({ invariant, detail })

  const jobIds = s.jobs.map((j) => j.id).join()
  const itemIds = s.flow.items.map((it) => it.id).join()
  if (jobIds !== itemIds) bad("jobs-match-items", `${jobIds} vs ${itemIds}`)

  const mIds = s.machines.map((m) => m.id).join()
  const stIds = s.flow.stations.map((x) => x.id).join()
  if (mIds !== stIds) bad("machines-match-stations", `${mIds} vs ${stIds}`)
  for (const m of s.machines) {
    const st = F.station(s.flow, m.id)
    const spec = STATIONS[m.type]
    if (st && st.kind !== spec.kind) bad("machine-kind", `#${m.id}`)
    if (st && spec.kind === F.Kind.check && st.param !== spec.bit) bad("machine-bit", `#${m.id}`)
    if (st && st.slots > Math.max(spec.maxSlots, 1)) bad("machine-slots", `#${m.id}`)
    if (m.id >= s.nextStation) bad("fresh-station", `#${m.id}`)
  }
  if (new Set(s.machines.map((m) => `${m.x},${m.y}`)).size !== s.machines.length) bad("one-per-tile", "")

  if (humanSlots(s.flow, s.machines) > s.staff) bad("crew-within-staff", `${humanSlots(s.flow, s.machines)} > ${s.staff}`)

  for (const [k, v] of Object.entries({ cash: s.cash, knowledge: s.knowledge, debt: s.debt, mrr: s.mrr, staff: s.staff, tick: s.tick, reputation: s.reputation }))
    if (!isInt(v)) bad("integers", `${k}=${v}`)
  if (s.reputation < 0 || s.reputation > 100) bad("reputation-range", String(s.reputation))
  if (s.knowledge < 0 || s.debt < 0 || s.staff < 0 || s.mrr < 0) bad("non-negative", "")

  for (const j of s.jobs)
    for (let c = 0; c < 4; c++)
      if (j.known[c]! < 0 || j.known[c]! > j.latent[c]!) bad("known-within-latent", `job ${j.id}`)

  // incident accounting: every open incident is waiting for a hotfix xor has one in the factory
  const pending = new Set(s.pendingHotfix)
  if (pending.size !== s.pendingHotfix.length) bad("hotfix-queue-unique", "")
  for (const inc of s.incidents) {
    const job = inc.hotfix === null ? undefined : s.jobs.find((j) => j.id === inc.hotfix)
    const inFactory = job !== undefined && job.incident === inc.id
    if (pending.has(inc.id) === inFactory) bad("incident-accounting", `incident ${inc.id}`)
    if (inc.hotfix !== null && !inFactory) bad("incident-hotfix-dangling", `incident ${inc.id}`)
  }
  for (const id of s.pendingHotfix) if (!s.incidents.some((i) => i.id === id)) bad("hotfix-queue-open", `incident ${id}`)
  for (const j of s.jobs)
    if (j.incident !== null && !s.incidents.some((i) => i.id === j.incident && i.hotfix === j.id)) bad("hotfix-points-back", `job ${j.id}`)

  if (s.stats.shipped !== s.flow.shipped) bad("stats-shipped", `${s.stats.shipped} vs ${s.flow.shipped}`)
  if (s.stats.scrapped !== s.flow.scrapped) bad("stats-scrapped", `${s.stats.scrapped} vs ${s.flow.scrapped}`)

  const sc = SCENARIOS[s.scenario]
  for (const l of s.lessons) if (!sc.lessons.includes(l)) bad("lessons-in-contract", l)
  if (TECH_ORDER.filter((t) => s.techs.includes(t)).join() !== s.techs.join()) bad("techs-canonical", s.techs.join())
  if ((s.phase === "running") !== (s.outcome === null)) bad("outcome-iff-over", s.phase)
  return out
}
