import { verifyFactory, type Flow as FlowNs } from "@proofworks/kernel"
type Flow = FlowNs.Flow
import type { VerifyResult } from "./verify.ts"

self.onmessage = (e: MessageEvent<{ flow: Flow; items: number }>) => {
  const t0 = performance.now()
  const { report, items, shipsPossible } = verifyFactory(e.data.flow, e.data.items, 80_000)
  const out: VerifyResult = {
    items,
    states: report.states,
    transitions: report.transitions,
    depth: report.depth,
    complete: report.complete,
    shipsPossible,
    ms: Math.round(performance.now() - t0),
    violation: report.violation,
  }
  ;(self as unknown as Worker).postMessage(out)
}
