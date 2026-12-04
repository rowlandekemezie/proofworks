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
import type { Profile } from "../src/storage.ts"
import type { BoardView, SubmitResult } from "@proofworks/api"
import type { VerifyResult } from "../src/verify.ts"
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
)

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
})
