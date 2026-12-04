/**
 * React binding for the app machine. Components read slices of the snapshot
 * and send events; they hold no state of their own.
 */
import { createActorContext } from "@xstate/react"
import { appMachine, type Ev } from "../machine.ts"

export const AppCtx = createActorContext(appMachine)
export const useSel = AppCtx.useSelector
export const useSend = (): ((e: Ev) => void) => {
  const ref = AppCtx.useActorRef()
  return ref.send
}
