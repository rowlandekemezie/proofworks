/** Verify Factory: run the model checker in a Web Worker so the UI stays live. */
import type { Flow as FlowNs } from "@proofworks/kernel"
type Flow = FlowNs.Flow

export interface VerifyResult {
  readonly items: number
  readonly states: number
  readonly transitions: number
  readonly depth: number
  readonly complete: boolean
  readonly shipsPossible: boolean
  readonly ms: number
  readonly violation: null | {
    readonly kind: "invariant" | "deadlock"
    readonly name: string
    readonly trace: ReadonlyArray<readonly [label: string, flow: Flow]>
  }
}

export const runVerify = (flow: Flow, items: number): Promise<VerifyResult> =>
  new Promise((resolve, reject) => {
    const w = new Worker(new URL("./verify.worker.ts", import.meta.url), { type: "module" })
    w.onmessage = (e: MessageEvent<VerifyResult>) => {
      resolve(e.data)
      w.terminate()
    }
    w.onerror = (e) => {
      reject(new Error(e.message))
      w.terminate()
    }
    w.postMessage({ flow, items })
  })
