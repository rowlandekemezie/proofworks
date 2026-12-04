/**
 * The ⌘K command palette, as pure data. `commandsFor` lists what can be
 * done from a given machine state; each command turns into ordinary machine
 * events when run. Randomness and time arrive as arguments (`Fx`), so the
 * palette adds no hidden state of its own.
 */
import { CAMPAIGN, HIRE_FEE, Lessons, MAX_STAFF, REFACTOR_COST, SCENARIOS, STATIONS, STATION_TYPES, type State } from "@proofworks/kernel"
import type { Ctx, Ev, Speed } from "./machine.ts"
import type { IconName } from "./ui/icons.tsx"

export type Where = "menu" | "board" | "watching" | "game" | "busy"

export interface Fx {
  readonly seed: number
  readonly at: number
  readonly date: string
}

export interface PaletteCommand {
  readonly id: string
  readonly group: string
  readonly label: string
  readonly icon: IconName
  readonly keys?: ReadonlyArray<string>
  readonly detail?: string
  readonly run: (fx: Fx) => ReadonlyArray<Ev>
}

/** Where the app is, and the game's sub-state when in a game. */
export interface Situation {
  readonly where: Where
  readonly sub: string
  readonly ctx: Ctx
}

const money = (n: number): string => `$${n.toLocaleString("en-US")}`

/** Events that take the app back to the home screen from `where`. */
const home = (where: Where): ReadonlyArray<Ev> =>
  where === "game" ? [{ type: "MENU" }] : where === "board" ? [{ type: "BACK" }] : where === "watching" ? [{ type: "BACK" }, { type: "BACK" }] : []

const navigation = (s: Situation): ReadonlyArray<PaletteCommand> => {
  const back = home(s.where)
  const toBoard = (board: (fx: Fx) => string) => (fx: Fx): ReadonlyArray<Ev> =>
    s.where === "board" ? [{ type: "BOARD", board: board(fx) }] : [...back, { type: "BOARD", board: board(fx) }]
  const out: PaletteCommand[] = []
  if (s.where !== "menu") out.push({ id: "nav.home", group: "Navigate", label: "Go to home", icon: "home", run: () => back })
  out.push(
    { id: "nav.daily", group: "Navigate", label: "Play today's Daily Foundry", icon: "calendar", run: (fx) => [...back, { type: "DAILY", date: fx.date, at: fx.at }] },
    { id: "nav.sandbox", group: "Navigate", label: "Open sandbox", icon: "box", run: (fx) => [...back, { type: "SANDBOX", seed: fx.seed, at: fx.at }] },
  )
  CAMPAIGN.forEach((id, k) =>
    out.push({
      id: `nav.play.${id}`,
      group: "Campaign",
      label: `Play ${SCENARIOS[id].title}`,
      detail: `PW-${k + 1}`,
      icon: s.ctx.profile.completed.includes(id) ? "replay" : "play",
      run: (fx) => [...back, { type: "PLAY", scenario: id, seed: fx.seed, at: fx.at }],
    }),
  )
  out.push({ id: "board.daily", group: "Leaderboards", label: "Daily Foundry leaderboard", icon: "trophy", run: toBoard((fx) => `daily:${fx.date}`) })
  CAMPAIGN.forEach((id) =>
    out.push({ id: `board.${id}`, group: "Leaderboards", label: `${SCENARIOS[id].title} leaderboard`, icon: "trophy", run: toBoard(() => `contract:${id}`) }),
  )
  return out
}

const gameCommands = (s: Situation, g: State): ReadonlyArray<PaletteCommand> => {
  const out: PaletteCommand[] = []
  const live = s.sub === "running" || s.sub === "paused"
  if (s.sub === "briefing") out.push({ id: "game.begin", group: "Contract", label: "Start the contract", icon: "play", keys: ["↵"], run: () => [{ type: "BEGIN" }] })
  if (s.sub === "verified") out.push({ id: "game.verify.close", group: "Verify", label: "Close counterexample", icon: "x", run: () => [{ type: "VERIFY.CLOSE" }] })
  if (s.sub === "debrief") {
    const next = SCENARIOS[g.scenario].next
    if (g.phase === "won" && next) out.push({ id: "game.next", group: "Contract", label: `Next contract: ${SCENARIOS[next].title}`, icon: "arrowRight", run: (fx) => [{ type: "NEXT", seed: fx.seed, at: fx.at }] })
    out.push({ id: "game.retry", group: "Contract", label: "Retry this contract", icon: "replay", run: (fx) => [{ type: "RETRY", seed: fx.seed, at: fx.at }] })
    if (g.scenario !== "sandbox" && s.ctx.submit.status !== "done")
      out.push({ id: "game.submit", group: "Contract", label: "Submit replay to the leaderboard", icon: "trophy", run: () => [{ type: "SUBMIT" }] })
  }
  if (live) {
    out.push(
      s.sub === "running"
        ? { id: "game.pause", group: "Playback", label: "Pause", icon: "pause", keys: ["Space"], run: () => [{ type: "PAUSE" }] }
        : { id: "game.resume", group: "Playback", label: "Resume", icon: "play", keys: ["Space"], run: () => [{ type: "RESUME" }] },
    )
    if (s.sub === "paused") out.push({ id: "game.step", group: "Playback", label: "Advance one tick", icon: "step", keys: ["."], run: (fx) => [{ type: "STEP", at: fx.at }] })
    ;([1, 2, 4, 8] as const).forEach((sp: Speed, k) =>
      out.push({ id: `game.speed.${sp}`, group: "Playback", label: `Speed ${sp}×`, icon: "bolt", keys: [String(k + 1)], run: () => [{ type: "SPEED", speed: sp }] }),
    )
    out.push({ id: "game.tool.select", group: "Build", label: "Select and link", icon: "cursor", keys: ["Esc"], run: () => [{ type: "TOOL", tool: { kind: "select" } }] })
    for (const t of STATION_TYPES) {
      const spec = STATIONS[t]
      if (spec.tech !== null && !g.techs.includes(spec.tech)) continue
      out.push({ id: `game.build.${t}`, group: "Build", label: `Build ${spec.name}`, detail: money(spec.cost), icon: "grid", run: () => [{ type: "TOOL", tool: { kind: "build", type: t } }] })
    }
    for (const l of SCENARIOS[g.scenario].lessons) {
      const meta = Lessons.LESSONS[l]
      out.push({
        id: `game.lesson.${l}`,
        group: "Learn",
        label: `Lesson: ${meta.title}`,
        detail: g.lessons.includes(l) ? "done" : `+${meta.kp} KP`,
        icon: "book",
        run: () => [{ type: "LESSON.OPEN", id: l }],
      })
    }
    if (g.techs.includes("model"))
      ([1, 2, 3] as const).forEach((n) =>
        out.push({ id: `game.verify.${n}`, group: "Verify", label: `Verify factory with ${n} item${n > 1 ? "s" : ""}`, icon: "sparkles", run: () => [{ type: "VERIFY", items: n }] }),
      )
    if (g.staff < MAX_STAFF) out.push({ id: "game.hire", group: "Team", label: "Hire an engineer", detail: money(HIRE_FEE), icon: "users", run: (fx) => [{ type: "CMD", cmd: { t: "hire" }, at: fx.at }] })
    if (g.debt > 0) out.push({ id: "game.refactor", group: "Team", label: "Refactor tech debt", detail: money(REFACTOR_COST), icon: "wrench", run: (fx) => [{ type: "CMD", cmd: { t: "refactor" }, at: fx.at }] })
    ;(["contract", "metrics", "research"] as const).forEach((p) =>
      out.push({ id: `game.panel.${p}`, group: "View", label: `Show ${p} panel`, icon: p === "contract" ? "book" : p === "metrics" ? "chart" : "flask", run: () => [{ type: "PANEL", panel: p }] }),
    )
  }
  return out
}

const watchCommands = (s: Situation): ReadonlyArray<PaletteCommand> => [
  s.sub === "running"
    ? { id: "watch.pause", group: "Playback", label: "Pause replay", icon: "pause", keys: ["Space"], run: () => [{ type: "PAUSE" }] }
    : { id: "watch.resume", group: "Playback", label: "Resume replay", icon: "play", keys: ["Space"], run: () => [{ type: "RESUME" }] },
  ...([1, 2, 4, 8] as const).map(
    (sp: Speed, k): PaletteCommand => ({ id: `watch.speed.${sp}`, group: "Playback", label: `Replay speed ${sp}×`, icon: "bolt", keys: [String(k + 1)], run: () => [{ type: "SPEED", speed: sp }] }),
  ),
  { id: "watch.back", group: "Navigate", label: "Back to leaderboard", icon: "chevronLeft", run: () => [{ type: "BACK" }] },
]

export const commandsFor = (s: Situation): ReadonlyArray<PaletteCommand> => {
  if (s.where === "busy") return []
  const here = s.where === "game" && s.ctx.game ? gameCommands(s, s.ctx.game) : s.where === "watching" ? watchCommands(s) : []
  return [...here, ...navigation(s)]
}

// ---------------------------------------------------------------- search

export interface Match {
  readonly score: number
  /** Indices of matched characters in the label, for highlighting. */
  readonly hits: ReadonlyArray<number>
}

/**
 * Case-insensitive match. A contiguous substring (best at a word start)
 * outranks any scattered subsequence; among subsequences, consecutive
 * characters and word starts score higher. `null` when not a match.
 */
export const fuzzy = (query: string, label: string): Match | null => {
  const q = query.trim().toLowerCase()
  if (q.length === 0) return { score: 0, hits: [] }
  const s = label.toLowerCase()
  // A contiguous match beats any scattered one; at a word start, better still.
  const word = [...s.matchAll(/(?:^|[\s:·-])/g)].map((m) => (m.index === 0 && !/[\s:·-]/.test(s[0] ?? "") ? 0 : m.index + 1)).find((k) => s.startsWith(q, k))
  const at = word ?? s.indexOf(q)
  if (at >= 0) {
    const hits = [...Array(q.length).keys()].filter((k) => q[k] !== " ").map((k) => at + k)
    return { score: 1000 + (word !== undefined ? 200 : 0) + (at === 0 ? 50 : 0), hits }
  }
  const hits: number[] = []
  let score = 0
  let from = 0
  for (const ch of q) {
    if (ch === " ") continue
    const k = s.indexOf(ch, from)
    if (k < 0) return null
    const prev = hits.at(-1)
    score += 1
    if (prev !== undefined && k === prev + 1) score += 6
    if (k === 0 || /[\s:·-]/.test(s[k - 1]!)) score += 8
    score -= Math.min(4, (k - from) * 0.15)
    hits.push(k)
    from = k + 1
  }
  return { score, hits }
}

export interface Ranked {
  readonly cmd: PaletteCommand
  readonly hits: ReadonlyArray<number>
}

/** Matching commands, best first; with an empty query, all of them in order. */
export const filterCommands = (cmds: ReadonlyArray<PaletteCommand>, query: string): ReadonlyArray<Ranked> =>
  cmds
    .map((cmd, k) => ({ cmd, k, m: fuzzy(query, cmd.label) }))
    .filter((x): x is { cmd: PaletteCommand; k: number; m: Match } => x.m !== null)
    .sort((a, b) => b.m.score - a.m.score || a.k - b.k)
    .map(({ cmd, m }) => ({ cmd, hits: m.hits }))

/** Where the machine is, read off a snapshot value. */
export const situationOf = (value: unknown, ctx: Ctx): Situation => {
  const top = typeof value === "string" ? value : Object.keys(value as object)[0]!
  const subValue = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[top] : undefined
  const sub = typeof subValue === "string" ? subValue : subValue && typeof subValue === "object" ? Object.keys(subValue)[0]! : ""
  const where: Where = top === "menu" || top === "board" || top === "watching" || top === "game" ? top : "busy"
  return { where, sub, ctx }
}
