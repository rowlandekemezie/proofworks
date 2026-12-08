/**
 * "No implicit state", enforced. Fails if source code outside the declared
 * effect boundary reads the clock, draws randomness, touches storage, starts
 * timers, keeps mutable module-level variables, or holds React component state.
 *
 *   node scripts/no-implicit-state.mts
 *
 * The effect boundary is a short, explicit list of files; everything they
 * produce reaches the rest of the system as data (event payloads, arguments).
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const root = join(import.meta.dirname, "..")
const SOURCES = ["packages/kernel/src", "packages/api/src", "packages/web/src", "packages/server/src"]

interface Rule {
  readonly name: string
  readonly re: RegExp
  /** Files (relative to the repo root) allowed to do this. */
  readonly allow: ReadonlyArray<string>
}

const RULES: ReadonlyArray<Rule> = [
  { name: "reads the wall clock", re: /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)|\bperformance\.now\s*\(/, allow: ["packages/web/src/effects.ts", "packages/web/src/verify.worker.ts", "packages/server/src/worker.ts"] },
  { name: "draws ambient randomness", re: /\bMath\.random\s*\(|\bcrypto\.(getRandomValues|randomUUID)\s*\(/, allow: ["packages/web/src/effects.ts"] },
  { name: "touches browser storage", re: /\b(localStorage|sessionStorage|indexedDB)\b/, allow: ["packages/web/src/effects.ts"] },
  { name: "starts a timer", re: /\b(setInterval|setTimeout)\s*\(/, allow: ["packages/web/src/effects.ts"] },
  { name: "does network I/O", re: /\bfetch\s*\(/, allow: ["packages/web/src/api.ts", "packages/server/src/posthog.ts"] },
  { name: "holds React component state", re: /\buse(State|Reducer|SyncExternalStore)\b/, allow: [] },
  { name: "declares a mutable module-level variable", re: /^(export\s+)?(let|var)\s/, allow: [] },
]

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mts)$/.test(name) ? [p] : []
  })

/** Drop comments and string contents so prose and literals don't trip the rules. */
const code = (src: string): string[] =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .split("\n")
    .map((line) => line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, ""))

const violations: string[] = []
let scanned = 0
for (const base of SOURCES) {
  for (const file of files(join(root, base))) {
    const rel = relative(root, file)
    scanned++
    code(readFileSync(file, "utf8")).forEach((line, k) => {
      for (const rule of RULES) if (rule.re.test(line) && !rule.allow.includes(rel)) violations.push(`${rel}:${k + 1}: ${rule.name}: ${line.trim()}`)
    })
  }
}

if (violations.length > 0) {
  console.error(`implicit state found in ${violations.length} place(s):\n${violations.join("\n")}`)
  process.exit(1)
}
console.log(`no implicit state: ${scanned} files clean (effect boundary: ${[...new Set(RULES.flatMap((r) => r.allow))].join(", ")})`)
