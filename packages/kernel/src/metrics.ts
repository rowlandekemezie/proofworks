/** Derived metrics. Pure functions of state; nothing here is stored. */
import { meanLead } from "./kernel.ts"
import type { State } from "./types.ts"

export interface Dora {
  /** Deploys per 100 ticks, over the recent window. */
  readonly deployFrequency: number | null
  /** Mean ticks from request to production, recent window. */
  readonly leadTime: number | null
  /** Share of shipped changes that carried a defect into production. */
  readonly changeFailureRate: number | null
  /** Mean ticks to restore service after an incident. */
  readonly mttr: number | null
}

export const dora = (s: State): Dora => {
  const ships = s.stats.recentShips
  const span = ships.length >= 2 ? Math.max(1, s.tick - ships[0]!) : null
  return {
    deployFrequency: span === null ? null : (ships.length * 100) / span,
    leadTime: meanLead(s),
    changeFailureRate: s.stats.shipped === 0 ? null : s.stats.failedChanges / s.stats.shipped,
    mttr: s.stats.resolved === 0 ? null : s.stats.mttrSum / s.stats.resolved,
  }
}

export interface Little {
  /** Items currently in the factory (L). */
  readonly wip: number
  /** Ships per tick over the recent window (λ). */
  readonly throughput: number | null
  /** Mean lead time over the recent window (W). */
  readonly leadTime: number | null
  /** λ·W — Little's law predicts this equals the long-run average WIP. */
  readonly predictedWip: number | null
}

export const little = (s: State): Little => {
  const d = dora(s)
  const throughput = d.deployFrequency === null ? null : d.deployFrequency / 100
  return {
    wip: s.flow.items.length,
    throughput,
    leadTime: d.leadTime,
    predictedWip: throughput === null || d.leadTime === null ? null : throughput * d.leadTime,
  }
}

/** Average WIP over the sampled history (for comparing with λ·W). */
export const averageWip = (s: State, window = 30): number | null => {
  const h = s.history.slice(-window)
  return h.length === 0 ? null : h.reduce((a, x) => a + x.wip, 0) / h.length
}
