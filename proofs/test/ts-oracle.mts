/**
 * Reference oracle built from flow.ts itself (parseMicro + apply + canonical),
 * used by difftest.sh to compare parser edge cases with flowcheck.
 * Blank lines (`line.trim() === ""`) produce no output, as in SEMANTICS.md.
 *
 *   node proofs/test/ts-oracle.mts < input > output
 */
import { readFileSync } from "node:fs"
import { apply, canonical, empty, parseMicro, type Flow } from "../../packages/kernel/src/flow.ts"

const input = readFileSync(0, "utf8")
const lines = input.split("\n")
if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
let f: Flow = empty
const out: string[] = []
for (const line of lines) {
  if (line.trim() === "") continue
  const m = parseMicro(line)
  if (m === null) {
    out.push("err parse")
    continue
  }
  const res = apply(f, m)
  if (res.ok) {
    f = res.flow
    out.push(`ok ${canonical(f)}`)
  } else out.push(`err ${res.guard}`)
}
process.stdout.write(out.map((l) => l + "\n").join(""))
