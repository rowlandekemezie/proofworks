/**
 * The app machine under arbitrary user behaviour. Side-effecting actors
 * (clock, storage, network, worker) are replaced with inert or synchronous
 * versions; everything else is the real machine.
 */
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { createActor, fromCallback, fromPromise, waitFor } from "xstate"
import { audit, fingerprint, run, verifyFactory, type Replay, type ScenarioId, type State } from "@proofworks/kernel"
import { appMachine, type Ev } from "../src/machine.ts"
import { commandsFor, filterCommands, fuzzy, situationOf } from "../src/commands.ts"
import type { Profile } from "../src/storage.ts"
import type { BoardView, SubmitResult } from "@proofworks/api"
import type { VerifyResult } from "../src/verify.ts"
import type { LabResult } from "../src/lab.ts"
import { observe, type Track } from "../src/telemetry.ts"
import { LIMITS } from "../src/camera.ts"
import { ANSWERS } from "../../kernel/test/answers.ts"
import { command, seed } from "../../kernel/test/arbitraries.ts"

const PROFILE: Profile = { id: "testplayer1", name: "Tester", completed: [], best: {} }

const testMachine = appMachine.provide({
  actors: {
    ticker: fromCallback(() => () => {}),
    toastClock: fromCallback(() => () => {}),
    loadProfile: fromPromise(async (): Promise<Profile> => PROFILE),
    saveProfile: fromPromise(async () => {}),
    fetchDaily: fromPromise(async () => ({ date: "2026-12-04", seed: 99, board: "daily:2026-12-04" })),
    fetchBoard: fromPromise(async (): Promise<BoardView> => ({ board: "x", entries: [], runs: 0 })),
    fetchReplay: fromPromise(async (): Promise<Replay> => ({ v: 1, scenario: "first-ship", seed: 1, log: [] })),
    submitRun: fromPromise(async (): Promise<SubmitResult> => ({ runId: "r", score: 1, rank: 1, best: 1, duplicate: false, verified: true as const, phase: "won" as const })),
    // the real lab runs 16 × 300 ticks; its own property below checks it on a sample
    labAll: fromPromise(async (): Promise<ReadonlyArray<LabResult>> => []),
    verify: fromPromise(async ({ input }: { input: { state: State; items: number } }): Promise<VerifyResult> => {
      const r = verifyFactory(input.state.flow, input.items, 5_000)
      const v = r.report.violation
      return {
        items: r.items, states: r.report.states, transitions: r.report.transitions, depth: r.report.depth,
        complete: r.report.complete, shipsPossible: r.shipsPossible, ms: 0,
        violation: v ? { kind: v.kind, name: v.name, trace: v.trace } : null,
      }
    }),
  },
})

const scenario: fc.Arbitrary<ScenarioId> = fc.constantFrom("first-ship", "bugs-bite", "edge-cases", "race-day", "flight-software", "flow-state", "sandbox")
const lesson = fc.constantFrom(...(Object.keys(ANSWERS) as Array<keyof typeof ANSWERS>))

let clock = 0
const at = () => (clock += 37)

/** Arbitrary UI events after a game has started. */
const event: fc.Arbitrary<Ev> = fc.oneof(
  { weight: 6, arbitrary: fc.constant(null).map((): Ev => ({ type: "STEP", at: at() })) },
  { weight: 6, arbitrary: command.map((cmd): Ev => ({ type: "CMD", cmd, at: at() })) },
  { weight: 2, arbitrary: fc.array(command, { maxLength: 4 }).map((cmds): Ev => ({ type: "CMDS", cmds, at: at() })) },
  { weight: 2, arbitrary: fc.constantFrom<Ev>({ type: "PAUSE" }, { type: "RESUME" }, { type: "BEGIN" }) },
  { weight: 1, arbitrary: fc.constantFrom<Ev>({ type: "SPEED", speed: 1 }, { type: "SPEED", speed: 8 }) },
  { weight: 2, arbitrary: fc.constant(null).map((): Ev => ({ type: "TICK", at: at() })) },
  { weight: 1, arbitrary: fc.option(fc.nat({ max: 12 }), { nil: null }).map((id): Ev => ({ type: "SELECT", id })) },
  { weight: 1, arbitrary: fc.option(fc.record({ x: fc.nat({ max: 15 }), y: fc.nat({ max: 9 }) }), { nil: null }).map((tile): Ev => ({ type: "HOVER", tile })) },
  { weight: 1, arbitrary: fc.constantFrom<Ev>({ type: "TOOL", tool: { kind: "select" } }, { type: "TOOL", tool: { kind: "build", type: "unit" } }) },
  { weight: 1, arbitrary: fc.constantFrom<Ev>({ type: "PANEL", panel: "metrics" }, { type: "PANEL", panel: "research" }) },
  { weight: 2, arbitrary: lesson.map((id): Ev => ({ type: "LESSON.OPEN", id })) },
  { weight: 1, arbitrary: fc.tuple(fc.string({ maxLength: 4 }), fc.jsonValue()).map(([key, value]): Ev => ({ type: "LESSON.SET", key, value })) },
  { weight: 2, arbitrary: fc.boolean().map((good): Ev => ({ type: "LESSON.SUBMIT", answer: good ? "__ANSWER__" : "wrong", at: at() })) },
  { weight: 2, arbitrary: fc.constant<Ev>({ type: "LESSON.CLOSE" }) },
  { weight: 1, arbitrary: fc.constant<Ev>({ type: "TOAST.EXPIRE", now: 1e12 }) },
  { weight: 1, arbitrary: paletteEvent() },
  { weight: 1, arbitrary: uiEvent() },
)

/** Layout-only events: bottom sheets on phones, the landing page's Pipeline Lab. */
function uiEvent(): fc.Arbitrary<Ev> {
  return fc.oneof(
    fc.constantFrom<Ev>({ type: "SHEET", sheet: "build" }, { type: "SHEET", sheet: "activity" }, { type: "SHEET", sheet: "panel" }, { type: "SHEET", sheet: null }),
    fc.integer({ min: -3, max: 40 }).map((mask): Ev => ({ type: "LAB.SET", mask })),
    fc.constantFrom<Ev>({ type: "VIEW", view: "2d" }, { type: "VIEW", view: "3d" }),
    fc.option(fc.record({ tx: fc.double(), tz: fc.double(), yaw: fc.double(), pitch: fc.double(), dist: fc.double() }), { nil: null }).map((pose): Ev => ({ type: "CAMERA", pose })),
    fc.option(fc.record({ from: fc.nat({ max: 12 }), port: fc.constantFrom<0 | 1>(0, 1), x: fc.double({ min: -2, max: 18, noNaN: true }).map((v) => v + 0), y: fc.double({ min: -2, max: 12, noNaN: true }).map((v) => v + 0) }), { nil: null }).map((drag): Ev => ({ type: "DRAG", drag })),
  )
}

/** Command palette events: open, close, type, move the highlight. */
function paletteEvent(): fc.Arbitrary<Ev> {
  return fc.oneof(
    fc.constantFrom<Ev>({ type: "PALETTE.OPEN" }, { type: "PALETTE.CLOSE" }),
    fc.string({ maxLength: 100 }).map((query): Ev => ({ type: "PALETTE.QUERY", query })),
    fc.double({ min: -5, max: 500, noNaN: true }).map((index): Ev => ({ type: "PALETTE.MOVE", index })),
  )
}

const play = async (sc: ScenarioId, sd: number, events: ReadonlyArray<Ev>) => {
  const actor = createActor(testMachine).start()
  await waitFor(actor, (s) => s.matches("menu"))
  actor.send(sc === "sandbox" ? { type: "SANDBOX", seed: sd, at: at() } : { type: "PLAY", scenario: sc, seed: sd, at: at() })
  actor.send({ type: "BEGIN" })
  for (const e of events) {
    const snap = actor.getSnapshot()
    // Fill in the right answer for whichever lesson is open.
    if (e.type === "LESSON.SUBMIT" && e.answer === "__ANSWER__") {
      const id = snap.context.lesson?.id
      actor.send({ ...e, answer: id ? ANSWERS[id] : "" })
    } else actor.send(e)
  }
  return actor
}

describe("app machine", () => {
  it("whatever the player does, the recorded replay reproduces exactly the game on screen", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, seed, fc.array(event, { maxLength: 80 }), async (sc, sd, events) => {
        const actor = await play(sc, sd, events)
        const c = actor.getSnapshot().context
        expect(c.game).not.toBeNull()
        const replayed = run({ v: 1, scenario: c.game!.scenario, seed: c.game!.seed, log: c.log })
        expect(replayed.rejected).toBe(0)
        expect(fingerprint(replayed.state)).toBe(fingerprint(c.game!))
        actor.stop()
      }),
      { numRuns: 150 },
    )
  })

  it("kernel invariants hold in every state the UI can reach", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, seed, fc.array(event, { maxLength: 60 }), async (sc, sd, events) => {
        const actor = createActor(testMachine).start()
        await waitFor(actor, (s) => s.matches("menu"))
        actor.send({ type: "PLAY", scenario: sc === "sandbox" ? "first-ship" : sc, seed: sd, at: at() })
        actor.send({ type: "BEGIN" })
        for (const e of events) {
          actor.send(e.type === "LESSON.SUBMIT" ? { ...e, answer: "wrong" } : e)
          const c = actor.getSnapshot().context
          if (c.game) expect(audit(c.game)).toEqual([])
          expect(c.toasts.length).toBeLessThanOrEqual(4)
          expect(c.feed.length).toBeLessThanOrEqual(80)
        }
        actor.stop()
      }),
      { numRuns: 100 },
    )
  })

  it("is deterministic: the same events produce the same context (no hidden inputs)", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, seed, fc.array(event, { maxLength: 50 }), async (sc, sd, events) => {
        const t0 = clock
        const a = await play(sc, sd, events)
        clock = t0
        const b = await play(sc, sd, events)
        expect(JSON.stringify(b.getSnapshot().context)).toBe(JSON.stringify(a.getSnapshot().context))
        a.stop()
        b.stop()
      }),
      { numRuns: 60 },
    )
  })

  it("the whole UI state is plain data: it survives a JSON round trip", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, seed, fc.array(event, { maxLength: 40 }), async (sc, sd, events) => {
        const actor = await play(sc, sd, events)
        const c = actor.getSnapshot().context
        expect(JSON.parse(JSON.stringify(c))).toEqual(c)
        actor.stop()
      }),
      { numRuns: 60 },
    )
  })

  it("palette, sheet, lab, camera and view events are pure UI: they change nothing but their own slice", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, seed, fc.array(event, { maxLength: 30 }), fc.array(fc.oneof(paletteEvent(), uiEvent()), { minLength: 1, maxLength: 20 }), async (sc, sd, events, pal) => {
        const actor = await play(sc, sd, events)
        const before = actor.getSnapshot()
        for (const e of pal) actor.send(e)
        const after = actor.getSnapshot()
        expect(after.value).toEqual(before.value)
        const ui = { palette: null, sheet: null, lab: null, camera: null, view: null, drag: null }
        expect({ ...after.context, ...ui }).toEqual({ ...before.context, ...ui })
        const cam = after.context.camera
        if (cam) {
          expect(Object.values(cam).every(Number.isFinite)).toBe(true)
          expect(cam.pitch >= LIMITS.pitchMin && cam.pitch <= LIMITS.pitchMax && cam.dist >= LIMITS.distMin && cam.dist <= LIMITS.distMax).toBe(true)
        }
        expect(after.context.lab.mask >= 0 && after.context.lab.mask <= 15 && Number.isInteger(after.context.lab.mask)).toBe(true)
        expect(after.context.palette.query.length).toBeLessThanOrEqual(80)
        expect(Number.isInteger(after.context.palette.index) && after.context.palette.index >= 0).toBe(true)
        actor.stop()
      }),
      { numRuns: 80 },
    )
  })

  it("every command the palette offers can be run from where it is offered, and play stays replayable", async () => {
    const settle = () => new Promise((r) => setTimeout(r, 0))
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(fc.nat(), seed), { minLength: 1, maxLength: 40 }), async (picks) => {
        const actor = createActor(testMachine).start()
        await waitFor(actor, (s) => s.matches("menu"))
        for (const [pick, sd] of picks) {
          const snap = actor.getSnapshot()
          const cmds = commandsFor(situationOf(snap.value, snap.context))
          expect(new Set(cmds.map((c) => c.id)).size).toBe(cmds.length)
          if (cmds.length === 0) {
            await settle()
            continue
          }
          const cmd = cmds[pick % cmds.length]!
          actor.send({ type: "PALETTE.OPEN" })
          actor.send({ type: "PALETTE.CLOSE" })
          for (const e of cmd.run({ seed: sd, at: at(), date: "2026-12-04" })) actor.send(e)
          await settle()
          const c = actor.getSnapshot().context
          if (c.game) {
            expect(audit(c.game)).toEqual([])
            if (actor.getSnapshot().matches("game")) {
              const replayed = run({ v: 1, scenario: c.game.scenario, seed: c.game.seed, log: c.log })
              expect(replayed.rejected).toBe(0)
              expect(fingerprint(replayed.state)).toBe(fingerprint(c.game))
            }
          }
        }
        actor.stop()
      }),
      { numRuns: 60 },
    )
  })

  it("palette search: hits point at matching characters in order, and an empty query keeps every command", () => {
    const labels = fc.string({ maxLength: 40 })
    fc.assert(
      fc.property(fc.string({ maxLength: 8 }), labels, (q, label) => {
        const m = fuzzy(q, label)
        const chars = [...q.toLowerCase()].filter((ch) => ch !== " " && q.trim() !== "")
        if (m === null) return
        expect(m.hits.length).toBe(chars.length)
        m.hits.forEach((h, k) => {
          expect(label.toLowerCase()[h]).toBe(chars[k])
          if (k > 0) expect(h).toBeGreaterThan(m.hits[k - 1]!)
        })
      }),
    )
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 6 }), labels, labels, (q, pre, post) => {
        fc.pre(q.trim() !== "" && !q.includes(" "))
        const label = pre + q + post
        const m = fuzzy(q, label)!
        expect(m).not.toBeNull()
        // contiguous: the hits are one run of consecutive indices
        m.hits.forEach((h, k) => k > 0 && expect(h).toBe(m.hits[k - 1]! + 1))
        // and it outranks every label that only matches as a scattered subsequence
        const scattered = [...q].join("_")
        if (q.length > 1 && !scattered.toLowerCase().includes(q.trim().toLowerCase())) expect(m.score).toBeGreaterThan(fuzzy(q, scattered)!.score)
      }),
    )
    fc.assert(
      fc.property(fc.string({ maxLength: 6 }), (q) => {
        const all = commandsFor({ where: "menu", sub: "", ctx: appMachine.config.context as never })
        const ranked = filterCommands(all, q)
        if (q.trim() === "") expect(ranked.map((r) => r.cmd.id)).toEqual(all.map((c) => c.id))
        for (const r of ranked) expect(fuzzy(q, r.cmd.label)).not.toBeNull()
      }),
    )
  })
})

describe("analytics", () => {
  const EVENTS = new Set(["game_started", "game_finished", "factory_verified", "lesson_opened", "lesson_answered", "run_submitted", "leaderboard_opened", "replay_watched"])
  const WORDS = new Set([...Object.keys(ANSWERS), "first-ship", "bugs-bite", "edge-cases", "race-day", "flight-software", "flow-state", "daily", "sandbox", "none", "won", "lost", "running", "menu", "next", "retry", "other", "contract"])

  it("reports only known events, carrying ids and numbers, never what the player typed", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, seed, fc.array(event, { maxLength: 60 }), async (sc, sd, events) => {
        const sent: Track[] = []
        const actor = createActor(testMachine, { inspect: observe((t) => sent.push(t)) }).start()
        await waitFor(actor, (s) => s.matches("menu"))
        actor.send(sc === "sandbox" ? { type: "SANDBOX", seed: sd, at: at() } : { type: "PLAY", scenario: sc, seed: sd, at: at() })
        actor.send({ type: "BEGIN" })
        for (const e of events) {
          const id = actor.getSnapshot().context.lesson?.id
          actor.send(e.type === "LESSON.SUBMIT" && e.answer === "__ANSWER__" ? { ...e, answer: id ? ANSWERS[id] : "" } : e)
        }
        expect(sent[0]).toEqual({ event: "game_started", props: { scenario: sc, via: sc === "sandbox" ? "sandbox" : "menu" } })
        for (const t of sent) {
          expect(EVENTS.has(t.event)).toBe(true)
          for (const v of Object.values(t.props)) if (typeof v === "string") expect(WORDS.has(v)).toBe(true)
        }
        // A finished game is reported once, with the outcome the player saw.
        const finished = sent.filter((t) => t.event === "game_finished")
        expect(finished.length).toBeLessThanOrEqual(1)
        if (actor.getSnapshot().matches({ game: "debrief" })) expect(finished[0]?.props.outcome).toBe(actor.getSnapshot().context.game!.phase)
        actor.stop()
      }),
      { numRuns: 100 },
    )
  })
})
