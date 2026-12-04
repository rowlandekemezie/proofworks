/**
 * Generate random micro-step traces with their TS results.
 * Output: one trace per file, lines `<micro>\t<result>` where result is
 * `ok <canonical>` or `err <guard>`.
 *
 *   node scripts/gen-flow-traces.mts <outDir> <count> <steps> [seed]
 *
 * Mostly enabled dynamic steps, plus a mix of reconfiguration steps and
 * deliberately invalid steps so that guards get exercised too.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { apply, canonical, empty, enabledDynamics, showMicro, type Flow, type Micro } from "../packages/kernel/src/flow.ts"
import { below, seedRng, type Rng } from "../packages/kernel/src/rng.ts"

const [outDir = "traces", countS = "20", stepsS = "200", seedS = "1"] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })

const pick = <T,>(r: Rng, xs: ReadonlyArray<T>): readonly [T, Rng] => {
  const [k, r2] = below(r, xs.length)
  return [xs[k]!, r2]
}

const randomMicro = (r0: Rng, f: Flow): readonly [Micro, Rng] => {
  let r = r0
  const n = (k: number) => {
    const [x, r2] = below(r, k)
    r = r2
    return x
  }
  const ids = f.stations.map((s) => s.id)
  const sid = () => (ids.length > 0 && n(5) > 0 ? ids[n(ids.length)]! : n(8))
  const item = () => (f.items.length > 0 && n(4) > 0 ? f.items[n(f.items.length)]!.id : n(10))
  const ops = ["build", "build", "link", "link", "unlink", "setcap", "setslots", "setparam", "demolish",
    "create", "move", "start", "finish", "ship", "reject", "scrap"] as const
  const op = ops[n(ops.length)]!
  let m: Micro
  switch (op) {
    case "build": {
      const kind = n(7)
      const param = kind === 3 ? [1, 2, 4, 8, 16, 3][n(6)]! : kind === 4 ? n(32) : n(3)
      m = { op, s: n(8), kind, cap: [0, 1, 2, 3, 65][n(5)]!, slots: [0, 1, 2, 17][n(4)]!, param }
      break
    }
    case "link": m = { op, a: sid(), p: n(3), b: sid() }; break
    case "unlink": m = { op, a: sid(), p: n(2) }; break
    case "setcap": m = { op, s: sid(), cap: n(5) }; break
    case "setslots": m = { op, s: sid(), n: n(4) }; break
    case "setparam": m = { op, s: sid(), v: [0, 1, 2, 3, 4, 8, 16, 31, 32][n(9)]! }; break
    case "demolish": m = { op, s: sid() }; break
    case "finish": m = { op, s: sid(), i: item(), p: n(3) }; break
    case "ship": case "reject": case "scrap": m = { op, s: sid(), i: item() }; break
    default: m = { op, s: sid() }
  }
  return [m, r]
}

let rng = seedRng(Number(seedS))
for (let t = 0; t < Number(countS); t++) {
  let f = empty
  const lines: string[] = []
  // scaffold: a plausible pipeline with randomised capacities, so the random
  // walk spends its time in interesting states
  const r = (k: number) => {
    const [x, r2] = below(rng, k)
    rng = r2
    return x
  }
  const bit = [1, 2, 4, 8, 16][r(5)]!
  const scaffold: Micro[] = [
    { op: "build", s: 0, kind: 0, cap: 0, slots: 0, param: 0 },
    { op: "build", s: 1, kind: 2, cap: 1 + r(3), slots: 1 + r(2), param: 0 },
    { op: "build", s: 2, kind: 3, cap: 1 + r(3), slots: 1 + r(2), param: bit },
    { op: "build", s: 3, kind: 4, cap: 1 + r(3), slots: 1 + r(2), param: r(2) === 0 ? bit : 0 },
    { op: "build", s: 4, kind: 5, cap: 1 + r(3), slots: 1, param: 0 },
    { op: "link", a: 0, p: 0, b: 1 },
    { op: "link", a: 1, p: 0, b: 2 },
    { op: "link", a: 2, p: 0, b: 3 },
    { op: "link", a: 2, p: 1, b: r(2) === 0 ? 1 : 4 },
    { op: "link", a: 3, p: 1, b: 1 },
  ]
  for (const m of scaffold) {
    const res = apply(f, m)
    if (res.ok) f = res.flow
    lines.push(`${showMicro(m)}\t${res.ok ? `ok ${canonical(f)}` : `err ${res.guard}`}`)
  }
  for (let k = 0; k < Number(stepsS); k++) {
    let m: Micro
    const [roll, r1] = below(rng, 10)
    rng = r1
    const dyn = enabledDynamics(f)
    if (roll < 8 && dyn.length > 0) [m, rng] = pick(rng, dyn)
    else [m, rng] = randomMicro(rng, f)
    const res = apply(f, m)
    if (res.ok) f = res.flow
    lines.push(`${showMicro(m)}\t${res.ok ? `ok ${canonical(f)}` : `err ${res.guard}`}`)
  }
  writeFileSync(join(outDir, `trace-${String(t).padStart(4, "0")}.txt`), lines.join("\n") + "\n")
}
console.log(`wrote ${countS} traces to ${outDir}`)
