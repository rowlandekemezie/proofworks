/**
 * The whole client, as one XState machine. Every piece of UI state lives in
 * this context (game, previous frame, selection, tool, lesson progress,
 * toasts…). React components are pure views of the snapshot. Side effects
 * (the clock, storage, network, the model-checking worker) are actors at the
 * edge; they only ever talk to the machine through events.
 */
import { assign, fromCallback, fromPromise, setup } from "xstate"
import {
  init,
  record,
  step,
  SCENARIOS,
  CAMPAIGN,
  dailySeed,
  expand,
  type Command,
  type GameEvent,
  type LessonId,
  type Replay,
  type ScenarioId,
  type StationType,
  type State,
} from "@proofworks/kernel"
import type { BoardView, Daily, SubmitResult } from "@proofworks/api"
import { api } from "./api.ts"
import { clampPose, validPose, type Pose } from "./camera.ts"
import { clockEffect, yieldToBrowser } from "./effects.ts"
import { ALL_MASKS, labResult, type LabResult } from "./lab.ts"
import { loadProfile, saveProfile, type Profile } from "./storage.ts"
import type { VerifyResult } from "./verify.ts"
import { runVerify } from "./verify.ts"

export type Tool = { readonly kind: "select" } | { readonly kind: "build"; readonly type: StationType }
/** A link being dragged out of a port; (x, y) is the free end on the floor, in tiles. */
export type Drag = { readonly from: number; readonly port: 0 | 1; readonly x: number; readonly y: number } | null
/** How the floor is drawn. */
export type ViewMode = "3d" | "2d"
export type Tone = "info" | "good" | "bad"
export interface Toast {
  readonly id: number
  readonly text: string
  readonly tone: Tone
  readonly at: number
}
export interface FeedEntry {
  readonly id: number
  readonly tick: number
  readonly event: GameEvent
}
export type Panel = "contract" | "metrics" | "research"
export type Speed = 1 | 2 | 4 | 8

export interface LessonCtx {
  readonly id: LessonId
  readonly data: Readonly<Record<string, unknown>>
  readonly feedback: string | null
  readonly done: boolean
}

/** The ⌘K command palette: open flag, the typed query, the highlighted row. */
export interface PaletteCtx {
  readonly open: boolean
  readonly query: string
  readonly index: number
}

/** Which bottom sheet is open on small screens (ignored by the desktop layout). */
export type Sheet = "build" | "activity" | "panel"

export interface LabCtx {
  /** The pipeline chosen in the landing page's Pipeline Lab (a 4-bit stage mask). */
  readonly mask: number
  /** All 16 pipelines' results, once computed. */
  readonly results: ReadonlyArray<LabResult> | null
}

export interface WatchCtx {
  readonly title: string
  readonly queue: ReadonlyArray<number | Command>
}

export interface Ctx {
  readonly profile: Profile
  readonly game: State | null
  readonly prev: State | null
  readonly log: ReadonlyArray<number | Command>
  readonly lastTickAt: number
  readonly speed: Speed
  readonly tool: Tool
  readonly selected: number | null
  readonly hover: { readonly x: number; readonly y: number } | null
  readonly drag: Drag
  readonly feed: ReadonlyArray<FeedEntry>
  readonly toasts: ReadonlyArray<Toast>
  readonly nextId: number
  readonly panel: Panel
  readonly lesson: LessonCtx | null
  readonly verify: VerifyResult | null
  readonly verifyFrame: number
  readonly daily: Daily | null
  readonly board: BoardView | null
  readonly boardName: string
  readonly submit: { readonly status: "idle" | "sending" | "done" | "error"; readonly result: SubmitResult | null; readonly error: string | null }
  readonly watch: WatchCtx | null
  /** Title for the replay being fetched, from the WATCH event. */
  readonly watchTitle: string
  readonly error: string | null
  readonly palette: PaletteCtx
  readonly sheet: Sheet | null
  readonly lab: LabCtx
  /** The 3D floor camera; null means "fit the floor to the screen". */
  readonly camera: Pose | null
  readonly view: ViewMode
}

export type Ev =
  | { type: "PLAY"; scenario: ScenarioId; seed: number; at: number }
  | { type: "DAILY"; date: string; at: number }
  | { type: "SANDBOX"; seed: number; at: number }
  | { type: "BOARD"; board: string }
  | { type: "WATCH"; runId: string; title: string }
  | { type: "BACK" }
  | { type: "BEGIN" }
  | { type: "TICK"; at: number }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "STEP"; at: number }
  | { type: "SPEED"; speed: Speed }
  | { type: "CMD"; cmd: Command; at: number }
  | { type: "CMDS"; cmds: ReadonlyArray<Command>; at: number }
  | { type: "TOOL"; tool: Tool }
  | { type: "SELECT"; id: number | null }
  | { type: "HOVER"; tile: { x: number; y: number } | null }
  | { type: "DRAG"; drag: Drag }
  | { type: "CAMERA"; pose: Pose | null }
  | { type: "VIEW"; view: ViewMode }
  | { type: "PANEL"; panel: Panel }
  | { type: "TOAST.DISMISS"; id: number }
  | { type: "TOAST.EXPIRE"; now: number }
  | { type: "LESSON.OPEN"; id: LessonId }
  | { type: "LESSON.SET"; key: string; value: unknown }
  | { type: "LESSON.SUBMIT"; answer: string; at: number }
  | { type: "LESSON.CLOSE" }
  | { type: "VERIFY"; items: number }
  | { type: "VERIFY.FRAME"; frame: number }
  | { type: "VERIFY.CLOSE" }
  | { type: "SUBMIT" }
  | { type: "NEXT"; seed: number; at: number }
  | { type: "RETRY"; seed: number; at: number }
  | { type: "MENU" }
  | { type: "RENAME"; name: string }
  | { type: "PALETTE.OPEN" }
  | { type: "PALETTE.CLOSE" }
  | { type: "PALETTE.QUERY"; query: string }
  | { type: "PALETTE.MOVE"; index: number }
  | { type: "SHEET"; sheet: Sheet | null }
  | { type: "LAB.SET"; mask: number }

const FEED = 80
const TOAST_MS = 4200

export const TICK_MS: Readonly<Record<Speed, number>> = { 1: 420, 2: 210, 4: 105, 8: 50 }

// ------------------------------------------------------------- reducers

const pushToast = (c: Ctx, text: string, tone: Tone, at: number): Pick<Ctx, "toasts" | "nextId"> => ({
  toasts: [...c.toasts.slice(-3), { id: c.nextId, text, tone, at }],
  nextId: c.nextId + 1,
})

const toastFor = (e: GameEvent): readonly [string, Tone] | null => {
  switch (e.e) {
    case "incident":
      return [`Incident #${e.id + 1}: a ${["shallow", "edge-case", "race", "logic"][e.cls]} bug hit production. A hotfix is on its way to the Inbox.`, "bad"]
    case "resolved":
      return [`Incident #${e.id + 1} resolved in ${e.ttr} ticks.`, "good"]
    case "learned":
      return [`Lesson complete: +${e.kp} KP`, "good"]
    case "researched":
      return [`Researched ${e.tech}.`, "good"]
    case "phase":
      return [e.reason, e.phase === "won" ? "good" : "bad"]
    default:
      return null
  }
}

/** Apply a list of commands to the game; record accepted ones; surface events. */
const applyCommands = (c: Ctx, cmds: ReadonlyArray<Command>, at: number, recordLog = true): Partial<Ctx> => {
  if (!c.game) return {}
  let game = c.game
  let log = c.log
  let feed = c.feed
  let nextId = c.nextId
  let toasts = c.toasts
  let prev = c.prev
  let lastTickAt = c.lastTickAt
  for (const cmd of cmds) {
    const r = step(game, cmd)
    if (!r.ok) {
      if (cmd.t !== "tick") {
        toasts = [...toasts.slice(-3), { id: nextId++, text: r.reason, tone: "bad", at }]
      }
      continue
    }
    if (cmd.t === "tick") {
      prev = game
      lastTickAt = at
    }
    game = r.state
    if (recordLog) log = record(log, cmd)
    for (const e of r.events) {
      feed = [...feed.slice(-(FEED - 1)), { id: nextId++, tick: game.tick, event: e }]
      const t = toastFor(e)
      if (t) toasts = [...toasts.slice(-3), { id: nextId++, text: t[0], tone: t[1], at }]
    }
  }
  return { game, log, feed, nextId, toasts, prev, lastTickAt }
}

const freshGame = (scenario: ScenarioId, seed: number, at: number): Partial<Ctx> => ({
  game: init(scenario, seed),
  prev: null,
  log: [],
  lastTickAt: at,
  tool: { kind: "select" },
  selected: null,
  hover: null,
  drag: null,
  feed: [],
  toasts: [],
  panel: "contract",
  lesson: null,
  verify: null,
  verifyFrame: 0,
  submit: { status: "idle", result: null, error: null },
  watch: null,
  sheet: null,
  camera: null,
})

const replayOf = (c: Ctx): Replay => ({ v: 1, scenario: c.game!.scenario, seed: c.game!.seed, log: c.log })

const boardFor = (c: Ctx): string =>
  c.game?.scenario === "daily" && c.daily ? c.daily.board : `contract:${c.game?.scenario ?? "sandbox"}`

// ---------------------------------------------------------------- actors

const ticker = fromCallback<Ev, { interval: number }>(({ sendBack, input }) => clockEffect(input.interval, (at) => sendBack({ type: "TICK", at })))
const toastClock = fromCallback<Ev>(({ sendBack }) => clockEffect(500, (now) => sendBack({ type: "TOAST.EXPIRE", now })))

export const appMachine = setup({
  types: { context: {} as Ctx, events: {} as Ev },
  actors: {
    ticker,
    toastClock,
    loadProfile: fromPromise(async () => loadProfile()),
    saveProfile: fromPromise(async ({ input }: { input: Profile }) => saveProfile(input)),
    // offline fallback: the daily seed is a pure function of the date, so the run is still playable
    fetchDaily: fromPromise(async ({ input }: { input: string }): Promise<Daily> =>
      api.daily().catch(() => ({ date: input, seed: dailySeed(input), board: `daily:${input}` })),
    ),
    fetchBoard: fromPromise(async ({ input }: { input: string }) => api.board(input)),
    fetchReplay: fromPromise(async ({ input }: { input: string }) => api.replay(input)),
    submitRun: fromPromise(async ({ input }: { input: { board: string; profile: Profile; replay: Replay } }) =>
      api.submit({ board: input.board, player: { id: input.profile.id, name: input.profile.name }, replay: input.replay }),
    ),
    verify: fromPromise(async ({ input }: { input: { state: State; items: number } }) => runVerify(input.state.flow, input.items)),
    // 16 short kernel runs; yield between them so the page stays responsive
    labAll: fromPromise(async (): Promise<ReadonlyArray<LabResult>> => {
      const out: LabResult[] = []
      for (const mask of ALL_MASKS) {
        await yieldToBrowser()
        out.push(labResult(mask))
      }
      return out
    }),
  },
  guards: {
    gameOver: ({ context }) => context.game !== null && context.game.phase !== "running",
    watchDone: ({ context }) => context.watch !== null && context.watch.queue.length === 0,
    labMissing: ({ context }) => context.lab.results === null,
  },
}).createMachine({
  id: "app",
  initial: "boot",
  context: {
    profile: { id: "", name: "", completed: [], best: {} },
    game: null,
    prev: null,
    log: [],
    lastTickAt: 0,
    speed: 1,
    tool: { kind: "select" },
    selected: null,
    hover: null,
    drag: null,
    feed: [],
    toasts: [],
    nextId: 1,
    panel: "contract",
    lesson: null,
    verify: null,
    verifyFrame: 0,
    daily: null,
    board: null,
    boardName: "",
    submit: { status: "idle", result: null, error: null },
    watch: null,
    watchTitle: "",
    error: null,
    palette: { open: false, query: "", index: 0 },
    sheet: null,
    lab: { mask: 7, results: null },
    camera: null,
    view: "3d",
  },
  invoke: { src: "toastClock" },
  on: {
    "TOAST.DISMISS": { actions: assign({ toasts: ({ context, event }) => context.toasts.filter((t) => t.id !== event.id) }) },
    "TOAST.EXPIRE": { actions: assign({ toasts: ({ context, event }) => context.toasts.filter((t) => event.now - t.at < TOAST_MS) }) },
    "PALETTE.OPEN": { actions: assign({ palette: { open: true, query: "", index: 0 } }) },
    "PALETTE.CLOSE": { actions: assign({ palette: { open: false, query: "", index: 0 } }) },
    "PALETTE.QUERY": { actions: assign({ palette: ({ context, event }) => ({ ...context.palette, query: event.query.slice(0, 80), index: 0 }) }) },
    SHEET: { actions: assign({ sheet: ({ event }) => event.sheet }) },
    CAMERA: { actions: assign({ camera: ({ context, event }) => (event.pose === null ? null : validPose(event.pose) ? clampPose(event.pose) : context.camera) }) },
    VIEW: { actions: assign({ view: ({ event }) => (event.view === "2d" ? "2d" : "3d"), camera: null, drag: null }) },
    "LAB.SET": { actions: assign({ lab: ({ context, event }) => ({ ...context.lab, mask: Math.max(0, Math.min(15, Math.floor(event.mask))) }) }) },
    "PALETTE.MOVE": { actions: assign({ palette: ({ context, event }) => ({ ...context.palette, index: Math.max(0, Math.floor(event.index)) }) }) },
    RENAME: {
      actions: [
        assign({ profile: ({ context, event }) => ({ ...context.profile, name: event.name.slice(0, 24) }) }),
        ({ context }) => void saveProfile(context.profile),
      ],
    },
  },
  states: {
    boot: {
      invoke: {
        src: "loadProfile",
        onDone: { target: "menu", actions: assign({ profile: ({ event }) => event.output }) },
        onError: { target: "menu" },
      },
    },

    menu: {
      on: {
        PLAY: {
          target: "game",
          actions: assign(({ event }) => freshGame(event.scenario, event.seed, event.at)),
        },
        SANDBOX: { target: "game", actions: assign(({ event }) => freshGame("sandbox", event.seed, event.at)) },
        DAILY: { target: "loadingDaily", actions: assign({ lastTickAt: ({ event }) => event.at, boardName: ({ event }) => event.date }) },
        BOARD: { target: "board", actions: assign({ boardName: ({ event }) => event.board, board: null }) },
      },
      // The landing page's Pipeline Lab: simulate all 16 pipelines once, while the page is open.
      initial: "idle",
      states: {
        idle: { always: { guard: "labMissing", target: "simulating" } },
        simulating: {
          invoke: {
            src: "labAll",
            onDone: { target: "idle", actions: assign({ lab: ({ context, event }) => ({ ...context.lab, results: event.output }) }) },
            onError: { target: "done" },
          },
        },
        done: {},
      },
    },

    loadingDaily: {
      invoke: {
        src: "fetchDaily",
        input: ({ context }) => context.boardName,
        onDone: {
          target: "game",
          actions: assign(({ context, event }) => ({ daily: event.output, ...freshGame("daily", event.output.seed, context.lastTickAt) })),
        },
        onError: { target: "menu" },
      },
    },

    board: {
      initial: "loading",
      on: { BACK: "#app.menu", WATCH: { target: ".watchLoading", actions: assign({ watchTitle: ({ event }) => event.title.slice(0, 40), error: null }) }, BOARD: { target: ".loading", actions: assign({ boardName: ({ event }) => event.board, board: null }) } },
      states: {
        loading: {
          invoke: {
            src: "fetchBoard",
            input: ({ context }) => context.boardName,
            onDone: { target: "ready", actions: assign({ board: ({ event }) => event.output, error: null }) },
            onError: { target: "ready", actions: assign({ error: () => "Could not reach the leaderboard." }) },
          },
        },
        ready: {},
        watchLoading: {
          invoke: {
            src: "fetchReplay",
            input: ({ event }) => (event as Extract<Ev, { type: "WATCH" }>).runId,
            onDone: {
              target: "#app.watching",
              actions: assign(({ context, event }) => ({
                ...freshGame(event.output.scenario, event.output.seed, 0),
                watch: { title: context.watchTitle, queue: event.output.log },
              })),
            },
            onError: { target: "ready", actions: assign({ error: () => "Could not load that replay." }) },
          },
        },
      },
    },

    watching: {
      initial: "running",
      on: {
        BACK: "#app.board",
        SELECT: { actions: assign({ selected: ({ event }) => event.id }) },
        SPEED: { target: ".running", reenter: true, actions: assign({ speed: ({ event }) => event.speed }) },
        PANEL: { actions: assign({ panel: ({ event }) => event.panel }) },
      },
      states: {
        running: {
          invoke: { src: "ticker", input: ({ context }) => ({ interval: TICK_MS[context.speed] }) },
          always: { guard: "watchDone", target: "ended" },
          on: {
            PAUSE: "paused",
            TICK: {
              actions: assign(({ context, event }) => {
                // feed queued commands up to and including the next tick
                const q = [...(context.watch?.queue ?? [])]
                const cmds: Command[] = []
                while (q.length > 0) {
                  const head = q[0]!
                  if (typeof head === "number") {
                    if (head > 1) q[0] = head - 1
                    else q.shift()
                    cmds.push({ t: "tick" })
                    break
                  }
                  cmds.push(head)
                  q.shift()
                }
                return { ...applyCommands(context, cmds, event.at, false), watch: context.watch ? { ...context.watch, queue: q } : null }
              }),
            },
          },
        },
        paused: { on: { RESUME: "running" } },
        ended: {},
      },
    },

    game: {
      initial: "briefing",
      on: {
        MENU: "#app.menu",
        TOOL: { actions: assign({ tool: ({ event }) => event.tool, drag: null, sheet: null }) },
        SELECT: { actions: assign({ selected: ({ event }) => event.id }) },
        HOVER: { actions: assign({ hover: ({ event }) => event.tile }) },
        DRAG: { actions: assign({ drag: ({ event }) => event.drag }) },
        PANEL: { actions: assign({ panel: ({ event }) => event.panel }) },
        CMD: { actions: assign(({ context, event }) => applyCommands(context, [event.cmd], event.at)) },
        CMDS: { actions: assign(({ context, event }) => applyCommands(context, event.cmds, event.at)) },
        SPEED: { actions: assign({ speed: ({ event }) => event.speed }) },
      },
      states: {
        briefing: { on: { BEGIN: "paused" } },
        running: {
          invoke: { src: "ticker", input: ({ context }) => ({ interval: TICK_MS[context.speed] }) },
          always: { guard: "gameOver", target: "debrief" },
          on: {
            TICK: { actions: assign(({ context, event }) => applyCommands(context, [{ t: "tick" }], event.at)) },
            PAUSE: "paused",
            SPEED: { target: "running", reenter: true, actions: assign({ speed: ({ event }) => event.speed }) },
            "LESSON.OPEN": { target: "lesson", actions: assign({ lesson: ({ event }) => ({ id: event.id, data: {}, feedback: null, done: false }) }) },
            VERIFY: "verifying",
          },
        },
        paused: {
          always: { guard: "gameOver", target: "debrief" },
          on: {
            RESUME: "running",
            STEP: { actions: assign(({ context, event }) => applyCommands(context, [{ t: "tick" }], event.at)) },
            "LESSON.OPEN": { target: "lesson", actions: assign({ lesson: ({ event }) => ({ id: event.id, data: {}, feedback: null, done: false }) }) },
            VERIFY: "verifying",
          },
        },
        lesson: {
          on: {
            "LESSON.SET": {
              actions: assign({
                lesson: ({ context, event }) =>
                  context.lesson ? { ...context.lesson, feedback: null, data: { ...context.lesson.data, [event.key]: event.value } } : null,
              }),
            },
            "LESSON.SUBMIT": {
              actions: assign(({ context, event }) => {
                if (!context.game || !context.lesson) return {}
                const cmd: Command = { t: "learn", lesson: context.lesson.id, answer: event.answer }
                const r = step(context.game, cmd)
                if (!r.ok) return { lesson: { ...context.lesson, feedback: r.reason } }
                return { ...applyCommands(context, [cmd], event.at), lesson: { ...context.lesson, feedback: null, done: true } }
              }),
            },
            "LESSON.CLOSE": [
              { guard: "gameOver", target: "debrief", actions: assign({ lesson: null }) },
              { target: "paused", actions: assign({ lesson: null }) },
            ],
          },
        },
        verifying: {
          invoke: {
            src: "verify",
            input: ({ context, event }) => ({ state: context.game!, items: (event as Extract<Ev, { type: "VERIFY" }>).items }),
            onDone: { target: "verified", actions: assign({ verify: ({ event }) => event.output, verifyFrame: 0 }) },
            onError: { target: "paused", actions: assign(({ context }) => pushToast(context, "Verification crashed.", "bad", context.lastTickAt)) },
          },
        },
        verified: {
          on: {
            "VERIFY.FRAME": { actions: assign({ verifyFrame: ({ event }) => event.frame }) },
            "VERIFY.CLOSE": { target: "paused", actions: assign({ verify: null }) },
            VERIFY: "verifying",
          },
        },
        debrief: {
          entry: [
            assign({
              profile: ({ context }) => {
                const g = context.game!
                const done = g.phase === "won" && !context.profile.completed.includes(g.scenario)
                return {
                  ...context.profile,
                  completed: done ? [...context.profile.completed, g.scenario] : context.profile.completed,
                }
              },
            }),
            ({ context }) => void saveProfile(context.profile),
          ],
          initial: "idle",
          on: {
            NEXT: {
              target: "#app.game",
              guard: ({ context }) => context.game !== null && SCENARIOS[context.game.scenario].next !== null,
              actions: assign(({ context, event }) => freshGame(SCENARIOS[context.game!.scenario].next!, event.seed, event.at)),
            },
            RETRY: {
              target: "#app.game",
              actions: assign(({ context, event }) => freshGame(context.game!.scenario, context.game!.scenario === "daily" ? context.game!.seed : event.seed, event.at)),
            },
          },
          states: {
            idle: { on: { SUBMIT: "sending" } },
            sending: {
              entry: assign({ submit: { status: "sending", result: null, error: null } }),
              invoke: {
                src: "submitRun",
                input: ({ context }) => ({ board: boardFor(context), profile: context.profile, replay: replayOf(context) }),
                onDone: {
                  target: "idle",
                  actions: assign(({ context, event }) => ({
                    submit: { status: "done" as const, result: event.output, error: null },
                    profile: {
                      ...context.profile,
                      best: { ...context.profile.best, [boardFor(context)]: Math.max(context.profile.best[boardFor(context)] ?? 0, event.output.score) },
                    },
                  })),
                },
                onError: { target: "idle", actions: assign({ submit: ({ event }) => ({ status: "error" as const, result: null, error: String(event.error) }) }) },
              },
            },
          },
        },
      },
    },
  },
})

export const nextUnplayed = (p: Profile): ScenarioId => CAMPAIGN.find((s) => !p.completed.includes(s)) ?? "daily"
export const replayLength = (log: ReadonlyArray<number | Command>): number => expand(log).length
