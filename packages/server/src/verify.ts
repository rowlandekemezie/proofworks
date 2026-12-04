/**
 * Submission verification: a pure function. The client sends only its replay
 * (seed + command log). The score is never sent; it is recomputed here by
 * re-running the deterministic kernel, including every `learn` command, whose
 * lesson answer the kernel validates again.
 */
import { CAMPAIGN, dailySeed, replayId, run, score, type Replay, type ScenarioId } from "@proofworks/kernel"
import type { Submission } from "@proofworks/api"
import type { Entry } from "./board.ts"

export type Verdict =
  | { readonly ok: true; readonly entry: Entry; readonly replay: Replay }
  | { readonly ok: false; readonly error: string }

export const boardSlug = (board: string): string => board.replace(":", "_")
export const boardOfRunId = (runId: string): string | null => {
  const m = /^(daily_\d{4}-\d{2}-\d{2}|contract_[a-z-]{3,24})\.([0-9a-z]{6,40})$/.exec(runId)
  return m ? m[1]!.replace("_", ":") : null
}

/** Which replays may be ranked on a board. */
export const boardAccepts = (board: string, r: Replay): string | null => {
  const daily = /^daily:(\d{4}-\d{2}-\d{2})$/.exec(board)
  if (daily) {
    if (r.scenario !== "daily") return "a daily board only ranks Daily Foundry runs"
    if (r.seed !== dailySeed(daily[1]!)) return "that is not this day's seed"
    return null
  }
  const contract = /^contract:([a-z-]+)$/.exec(board)
  if (contract) {
    if (!CAMPAIGN.includes(contract[1] as ScenarioId)) return "unknown contract"
    if (r.scenario !== contract[1]) return "that replay is for a different contract"
    return null
  }
  return "unknown board"
}

export const verify = (s: Submission, at: number): Verdict => {
  const replay: Replay = { v: 1, scenario: s.replay.scenario, seed: s.replay.seed, log: s.replay.log }
  const bad = boardAccepts(s.board, replay)
  if (bad) return { ok: false, error: bad }
  const v = run(replay)
  // The client records only commands the kernel accepted, so a rejected one means a forged or corrupted log.
  if (v.rejected > 0) return { ok: false, error: `replay rejected: ${v.rejected} command(s) are invalid` }
  if (v.state.phase === "running") return { ok: false, error: "the run is not finished" }
  return {
    ok: true,
    replay,
    entry: {
      player: s.player.id,
      name: s.player.name,
      score: score(v.state),
      runId: `${boardSlug(s.board)}.${replayId(replay)}`,
      at,
      shipped: v.state.stats.shipped,
      incidents: v.state.stats.incidents,
      phase: v.state.phase,
    },
  }
}
