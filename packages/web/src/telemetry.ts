/**
 * What the game reports to analytics: a pure function of one step of the app machine (the
 * snapshot before, the event, the snapshot after). Only game facts leave the page: scenario and
 * lesson ids, outcomes and counts. Never player names, run ids or free text.
 */
import { score } from "@proofworks/kernel"
import type { InspectionEvent, SnapshotFrom } from "xstate"
import type { appMachine, Ev } from "./machine.ts"

type Snap = SnapshotFrom<typeof appMachine>
export type Props = Readonly<Record<string, string | number | boolean>>
export interface Track {
  readonly event: string
  readonly props: Props
}

/** How a game was started, by the event that started it. */
const VIA: Partial<Record<Ev["type"], string>> = { PLAY: "menu", DAILY: "daily", SANDBOX: "sandbox", NEXT: "next", RETRY: "retry" }

const entered = (prev: Snap, next: Snap, state: "briefing" | "debrief" | "verifying"): boolean =>
  !prev.matches({ game: state }) && next.matches({ game: state })

export const trackOf = (prev: Snap, ev: Ev, next: Snap): Track | null => {
  if (prev === next) return null
  const g = next.context.game
  const scenario = g?.scenario ?? "none"
  if (g && entered(prev, next, "briefing")) return { event: "game_started", props: { scenario, via: VIA[ev.type] ?? "other" } }
  if (g && entered(prev, next, "debrief"))
    return {
      event: "game_finished",
      props: { scenario, outcome: g.phase, ticks: g.tick, shipped: g.stats.shipped, incidents: g.stats.incidents, lessons: g.lessons.length, score: score(g) },
    }
  if (g && entered(prev, next, "verifying")) return { event: "factory_verified", props: { scenario } }
  switch (ev.type) {
    case "LESSON.OPEN":
      return next.context.lesson ? { event: "lesson_opened", props: { lesson: ev.id, scenario } } : null
    case "LESSON.SUBMIT": {
      const l = next.context.lesson
      return l ? { event: "lesson_answered", props: { lesson: l.id, scenario, correct: l.done } } : null
    }
    case "SUBMIT":
      return next.matches({ game: { debrief: "sending" } }) ? { event: "run_submitted", props: { scenario } } : null
    case "BOARD":
      return { event: "leaderboard_opened", props: { board: ev.board.split(":")[0] ?? "unknown" } }
    case "WATCH":
      return { event: "replay_watched", props: {} }
    default:
      return null
  }
}

/**
 * An inspect callback for the app actor: feeds each of its steps through `trackOf` and hands what
 * comes out to `send`. Snapshots of invoked actors (ticker, verifier, lab) are ignored.
 */
export const observe = (send: (t: Track) => void): ((e: InspectionEvent) => void) => {
  const seen: { prev: Snap | null } = { prev: null }
  return (e) => {
    if (e.type !== "@xstate.snapshot" || e.actorRef.sessionId !== e.rootId) return
    const prev = seen.prev
    const next = e.snapshot as Snap
    seen.prev = next
    const t = prev ? trackOf(prev, e.event as Ev, next) : null
    if (t) send(t)
  }
}
