/**
 * The analytics edge. PostHog runs only on the production host, loads once the page is idle, and
 * sends through the game's own /ph proxy (packages/server/src/posthog.ts). No cookies: a visit is a
 * session and ends with the tab. Events come from the pure `trackOf` (telemetry.ts), observed through
 * the app machine's inspection stream, so the machine itself knows nothing about analytics.
 */
import type { InspectionEvent } from "xstate"
import { whenIdle } from "./effects.ts"
import { observe, type Track } from "./telemetry.ts"

/** The swfactory PostHog project (EU). The key is public by design: it ships in every page. */
const POSTHOG = { key: "phc_pizXMBEAeRwaeJxosjXnTrRncbY7ZiSGy3rG6Y5t7Fpa", ui: "https://eu.posthog.com" }
/** Local dev, previews, workers.dev and forks send nothing. */
const HOST = "play.swfactory.org"

interface Capture {
  capture(event: string, props?: Track["props"]): unknown
}

/** Returns the machine's inspect callback, or undefined when analytics is off for this page. */
export const startAnalytics = (hostname: string): ((e: InspectionEvent) => void) | undefined => {
  if (hostname !== HOST) return undefined
  const queue: Track[] = []
  const sink: { ph: Capture | null } = { ph: null }
  const send = (t: Track) => (sink.ph ? sink.ph.capture(t.event, t.props) : queue.length < 50 && queue.push(t))
  whenIdle(() =>
    void import("./posthog.ts").then(({ start }) => {
      sink.ph = start(POSTHOG.key, POSTHOG.ui)
      for (const t of queue.splice(0)) sink.ph.capture(t.event, t.props)
    }),
  )
  return observe(send)
}
