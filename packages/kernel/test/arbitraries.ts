/** fast-check generators shared by the property suites. */
import fc from "fast-check"
import { STATION_TYPES, TECH_ORDER } from "../src/catalog.ts"
import type { Micro } from "../src/flow.ts"
import { LESSON_ORDER } from "../src/lessons.ts"
import { SCENARIOS } from "../src/scenarios.ts"
import type { Command, ScenarioId } from "../src/types.ts"
import { ANSWERS } from "./answers.ts"

const small = fc.nat({ max: 7 })
const tiny = fc.nat({ max: 3 })

/** Any micro-step, valid or not, with small arguments so guards are hit often. */
export const micro: fc.Arbitrary<Micro> = fc.oneof(
  fc.record({ op: fc.constant("build" as const), s: small, kind: fc.nat({ max: 6 }), cap: fc.oneof(tiny, fc.constant(65)), slots: fc.oneof(tiny, fc.constant(17)), param: fc.oneof(fc.constantFrom(0, 1, 2, 4, 8, 16, 3, 31), fc.constant(32)) }),
  fc.record({ op: fc.constant("demolish" as const), s: small }),
  fc.record({ op: fc.constant("link" as const), a: small, p: fc.nat({ max: 2 }), b: small }),
  fc.record({ op: fc.constant("unlink" as const), a: small, p: fc.nat({ max: 1 }) }),
  fc.record({ op: fc.constant("setcap" as const), s: small, cap: fc.nat({ max: 5 }) }),
  fc.record({ op: fc.constant("setslots" as const), s: small, n: fc.nat({ max: 3 }) }),
  fc.record({ op: fc.constant("setparam" as const), s: small, v: fc.constantFrom(0, 1, 2, 3, 4, 8, 16, 31, 32) }),
  fc.record({ op: fc.constant("create" as const), s: small }),
  fc.record({ op: fc.constant("move" as const), s: small }),
  fc.record({ op: fc.constant("start" as const), s: small }),
  fc.record({ op: fc.constant("finish" as const), s: small, i: fc.nat({ max: 12 }), p: fc.nat({ max: 2 }) }),
  fc.record({ op: fc.constant("ship" as const), s: small, i: fc.nat({ max: 12 }) }),
  fc.record({ op: fc.constant("reject" as const), s: small, i: fc.nat({ max: 12 }) }),
  fc.record({ op: fc.constant("scrap" as const), s: small, i: fc.nat({ max: 12 }) }),
)

/** Garbage numbers: negative, fractional, huge. */
export const hostileNumber = fc.oneof(fc.integer(), fc.double(), fc.constantFrom(-1, 0.5, Number.MAX_SAFE_INTEGER + 2, NaN, Infinity))

export const scenarioId: fc.Arbitrary<ScenarioId> = fc.constantFrom(...(Object.keys(SCENARIOS) as ScenarioId[]))
export const seed = fc.nat({ max: 0xffffffff })

const coord = fc.record({ x: fc.integer({ min: -1, max: 16 }), y: fc.integer({ min: -1, max: 10 }) })
const sid = fc.nat({ max: 12 })

/** Player commands: plausible most of the time, nonsense some of the time. */
export const command: fc.Arbitrary<Command> = fc.oneof(
  { weight: 30, arbitrary: fc.constant({ t: "tick" } as const) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("build" as const), type: fc.constantFrom(...STATION_TYPES) }).chain((b) => coord.map((c) => ({ ...b, ...c }))) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("demolish" as const), id: sid }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("relocate" as const), id: sid, x: fc.integer({ min: -1, max: 16 }), y: fc.integer({ min: -1, max: 10 }) }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant("link" as const), from: sid, port: fc.nat({ max: 2 }), to: sid }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("unlink" as const), from: sid, port: fc.nat({ max: 1 }) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("wip" as const), id: sid, cap: fc.integer({ min: -1, max: 9 }) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant("crew" as const), id: sid, n: fc.integer({ min: -1, max: 5 }) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("gate" as const), id: sid, mask: fc.integer({ min: -1, max: 33 }) }) },
  { weight: 2, arbitrary: fc.constant({ t: "hire" } as const) },
  { weight: 1, arbitrary: fc.constant({ t: "fire" } as const) },
  { weight: 1, arbitrary: fc.constant({ t: "refactor" } as const) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("research" as const), tech: fc.constantFrom(...TECH_ORDER) }) },
  {
    weight: 2,
    arbitrary: fc.record({
      t: fc.constant("learn" as const),
      lesson: fc.constantFrom(...LESSON_ORDER),
      answer: fc.oneof(fc.string({ maxLength: 20 }), fc.constantFrom(...Object.values(ANSWERS))),
    }),
  },
)

/** A batch of ticks, so runs reach the interesting middle game. */
export const commands = fc.array(fc.oneof({ weight: 4, arbitrary: command }, { weight: 1, arbitrary: fc.nat({ max: 40 }) }), { maxLength: 120 })
