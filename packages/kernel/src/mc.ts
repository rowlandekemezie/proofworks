/**
 * Verify Factory: model-check the player's own factory.
 *
 * Takes the current topology (stations, links, capacities, slots, gates),
 * empties it, and explores every interleaving of the flow micro-steps with a
 * bounded number of items. Verifiers may pass or fail any item: the checker
 * assumes nothing about defects. It reports gridlocks (reachable states where
 * items exist but nothing can ever move) with a shortest counterexample.
 */
import { explore, type Report } from "./explore.ts"
import { apply, canonical, enabledDynamics, showMicro, violations, type Flow } from "./flow.ts"

export const emptied = (f: Flow): Flow => ({
  ...f,
  stations: f.stations.map((s) => ({ ...s, queue: [], proc: [], out: null })),
  items: [],
  created: 0,
  shipped: 0,
  scrapped: 0,
  shipLog: [],
})

export interface FactoryReport {
  readonly report: Report<Flow>
  readonly items: number
  readonly shipsPossible: boolean
}

export const verifyFactory = (f: Flow, items = 2, maxStates = 60_000): FactoryReport => {
  const start = emptied(f)
  let shipsPossible = false
  const report = explore<Flow>(
    {
      init: [start],
      next: (s) =>
        enabledDynamics(s, { maxCreated: items }).flatMap((m) => {
          const r = apply(s, m)
          return r.ok ? [[showMicro(m), r.flow] as const] : []
        }),
      key: canonical,
    },
    {
      invariant: (s) => {
        if (s.shipped > 0) shipsPossible = true
        const v = violations(s)
        return v.length > 0 ? `${v[0]!.invariant}: ${v[0]!.detail}` : null
      },
      // done when every item has left the factory (or nothing was ever let in)
      terminal: (s) => s.items.length === 0,
      maxStates,
    },
  )
  return { report, items, shipsPossible }
}
