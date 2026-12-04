/**
 * Replays: a run is (scenario, seed, commands). Because the kernel is pure
 * and all state is explicit, replaying the commands reproduces the run
 * exactly, which is how the server verifies leaderboard scores.
 */
import { init, score, step } from "./kernel.ts"
import { hashString } from "./rng.ts"
import type { Command, ScenarioId, State } from "./types.ts"

export interface Replay {
  readonly v: 1
  readonly scenario: ScenarioId
  readonly seed: number
  /**
   * Commands in order. A number n stands for n consecutive ticks, which keeps
   * a 1000-tick run with a few dozen decisions small.
   */
  readonly log: ReadonlyArray<number | Command>
}

/** Append a command to a compressed log (merging tick runs). */
export const record = (log: ReadonlyArray<number | Command>, c: Command): ReadonlyArray<number | Command> => {
  if (c.t !== "tick") return [...log, c]
  const last = log[log.length - 1]
  return typeof last === "number" ? [...log.slice(0, -1), last + 1] : [...log, 1]
}

export const expand = (log: ReadonlyArray<number | Command>): ReadonlyArray<Command> =>
  log.flatMap((x) => (typeof x === "number" ? Array.from({ length: x }, () => ({ t: "tick" }) as const) : [x]))

export const MAX_REPLAY_TICKS = 20_000
export const MAX_REPLAY_COMMANDS = 5_000

export interface Verified {
  readonly state: State
  readonly score: number
  readonly ticks: number
  readonly commands: number
  readonly rejected: number
}

/** Re-simulate a replay. Rejected commands are no-ops, exactly as in the client. */
export const run = (r: Replay): Verified => {
  let s = init(r.scenario, r.seed)
  let ticks = 0
  let commands = 0
  let rejected = 0
  for (const x of r.log) {
    if (typeof x === "number") {
      for (let k = 0; k < x && s.phase === "running"; k++) {
        s = step(s, { t: "tick" }).state
        ticks++
      }
      continue
    }
    commands++
    const res = step(s, x)
    if (!res.ok) rejected++
    s = res.state
  }
  return { state: s, score: score(s), ticks, commands, rejected }
}

export const replayId = (r: Replay): string => {
  const body = JSON.stringify(r)
  return `${hashString(body).toString(36)}${hashString(`salt:${body}`).toString(36)}`
}

/** Hash of the whole state: two runs are identical iff their fingerprints match. */
export const fingerprint = (s: State): string => {
  const body = JSON.stringify(s)
  return `${hashString(body).toString(16).padStart(8, "0")}${hashString(`${body.length}:${body}`).toString(16).padStart(8, "0")}`
}
