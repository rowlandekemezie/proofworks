/**
 * Refinement, checked against the Lean oracle: everything the game kernel does
 * to the factory floor goes through the 14 micro-steps of SEMANTICS.md, and
 * the Lean model (whose invariants are proved) agrees with it on every one.
 *
 * We play real games — the bot on every campaign contract and arbitrary
 * command sequences — with tracing on, and replay each accepted step's
 * micro-steps through `proofs/.lake/build/bin/flowcheck`. Lean must give the
 * same guard outcome on every line, and the same canonical floor after every
 * step. (Rejected commands are no-ops in the kernel and are not replayed.)
 */
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import * as F from "../packages/kernel/src/flow.ts"
import { init, step } from "../packages/kernel/src/kernel.ts"
import { SCENARIOS, CAMPAIGN } from "../packages/kernel/src/scenarios.ts"
import { STATIONS } from "../packages/kernel/src/catalog.ts"
import type { Command, ScenarioId, State } from "../packages/kernel/src/types.ts"
import { botCommands } from "../packages/kernel/test/bot.ts"
import { commands, seed } from "../packages/kernel/test/arbitraries.ts"

const FLOWCHECK = join(import.meta.dirname, "..", "proofs", ".lake", "build", "bin", "flowcheck")

/** The micro-steps `init` performs to lay out a scenario's floor. */
const initMicros = (id: ScenarioId): F.Micro[] => {
  const sc = SCENARIOS[id]
  let staffLeft = sc.staff
  const out: F.Micro[] = sc.layout.map((l, k) => {
    const spec = STATIONS[l.type]
    let slots = spec.crew === "none" ? (l.type === "trash" ? 1 : 0) : 1
    if (spec.crew === "human") {
      slots = Math.min(l.slots ?? 1, staffLeft)
      staffLeft -= slots
    }
    return { op: "build", s: k, kind: spec.kind, cap: spec.defaultCap, slots, param: spec.bit }
  })
  for (const [a, p, b] of sc.wires) out.push({ op: "link", a, p, b })
  for (const [k, v] of sc.gates ?? []) out.push({ op: "setparam", s: k, v })
  return out
}

interface Recorded {
  readonly lines: string[]
  readonly expect: string[]
  /** After line index i (exclusive end), the floor must be this canonical string. */
  readonly checkpoints: Array<readonly [end: number, canonical: string]>
}

const recordGame = (id: ScenarioId, s0: State, feed: (s: State) => ReadonlyArray<Command>, maxSteps: number): Recorded => {
  const rec: Recorded = { lines: [], expect: [], checkpoints: [] }
  for (const m of initMicros(id)) {
    rec.lines.push(F.showMicro(m))
    rec.expect.push("ok")
  }
  rec.checkpoints.push([rec.lines.length, F.canonical(s0.flow)])
  let s = s0
  for (let n = 0; n < maxSteps && s.phase === "running"; n++) {
    for (const c of [...feed(s), { t: "tick" } as Command]) {
      const r = step(s, c, { trace: true })
      if (!r.ok) continue
      for (const [m, res] of r.trace) {
        rec.lines.push(F.showMicro(m))
        rec.expect.push(res.ok ? "ok" : `err ${res.guard}`)
      }
      s = r.state
      rec.checkpoints.push([rec.lines.length, F.canonical(s.flow)])
    }
  }
  return rec
}

const lean = (lines: ReadonlyArray<string>): string[] =>
  execFileSync(FLOWCHECK, { input: lines.join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 30 }).split("\n").filter((l) => l.length > 0)

const agree = (rec: Recorded): void => {
  const out = lean(rec.lines)
  expect(out.length).toBe(rec.lines.length)
  let current = F.canonical(F.empty)
  let cp = 0
  for (let i = 0; i <= out.length; i++) {
    while (cp < rec.checkpoints.length && rec.checkpoints[cp]![0] === i) {
      if (current !== rec.checkpoints[cp]![1]) expect.fail(`floor diverged before line ${i}:\n kernel ${rec.checkpoints[cp]![1]}\n lean   ${current}`)
      cp++
    }
    if (i === out.length) break
    const line = out[i]!
    const status = line.startsWith("ok ") ? "ok" : line
    if (status !== rec.expect[i]) expect.fail(`line ${i} (${rec.lines[i]}): kernel ${rec.expect[i]}, lean ${line.slice(0, 80)}`)
    if (line.startsWith("ok ")) current = line.slice(3)
  }
  expect(cp).toBe(rec.checkpoints.length)
}

describe.skipIf(!existsSync(FLOWCHECK))("game kernel ⊑ Lean flow model", () => {
  it("bot playthroughs of every contract and the daily replay identically in Lean", () => {
    let total = 0
    for (const id of [...CAMPAIGN, "daily" as const]) {
      for (const sd of [1, 2, 3]) {
        const opts = { checks: ["unit", "prop"] as const, wip: id === "flow-state" ? 1 : undefined }
        const rec = recordGame(id, init(id, sd), (s) => botCommands(s, { ...opts, checks: [...opts.checks] }), 3000)
        agree(rec)
        total += rec.lines.length
      }
    }
    console.log(`replayed ${total} micro-steps through Lean`)
    expect(total).toBeGreaterThan(12_000)
  })

  it("arbitrary player commands replay identically in Lean", () => {
    fc.assert(
      fc.property(fc.constantFrom(...CAMPAIGN, "sandbox" as const), seed, commands, (id, sd, cmds) => {
        const queue = [...cmds]
        const rec = recordGame(id, init(id, sd), () => {
          const out: Command[] = []
          while (queue.length > 0 && typeof queue[0] !== "number") out.push(queue.shift() as Command)
          const head = queue[0]
          if (typeof head === "number") head > 1 ? (queue[0] = head - 1) : queue.shift()
          return out
        }, 200)
        agree(rec)
      }),
      { numRuns: 150 },
    )
  })
})
