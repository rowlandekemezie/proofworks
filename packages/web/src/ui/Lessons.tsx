/**
 * The six lessons. Each one is a view over `lesson.data` (in the machine) and
 * produces an answer string that the kernel validates — the same validator the
 * server runs when it re-simulates a leaderboard replay.
 */
import { useMemo, type ReactNode } from "react"
import fc from "fast-check"
import { Explore, Lessons as L, Prover, TECHS, little, type LessonId, type State } from "@proofworks/kernel"
import { freshSeed, now } from "../effects.ts"
import type { LessonCtx } from "../machine.ts"
import { Modal, fixed } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"

type Data = LessonCtx["data"]
type Set = (key: string, value: unknown) => void

const str = (d: Data, k: string, def = ""): string => (typeof d[k] === "string" ? (d[k] as string) : def)
const arr = <T,>(d: Data, k: string, def: T[]): T[] => (Array.isArray(d[k]) ? (d[k] as T[]) : def)

interface LessonView {
  readonly body: ReactNode
  /** null while the answer is incomplete. */
  readonly answer: string | null
}

// ============================================================ L1 examples

const ExampleRow = ({ call, got, want }: { call: string; got: string; want: string }) => (
  <div className="spread mono" style={{ fontSize: 12.5 }}>
    <span>{call}</span>
    <span className={got === want ? "good" : "bad"}>
      {got} {got === want ? "✓" : `✗ expected ${want}`}
    </span>
  </div>
)

function examples(d: Data, set: Set): LessonView {
  const cx = str(d, "x")
  const lo = str(d, "lo")
  const hi = str(d, "hi")
  const year = str(d, "year")
  const n = (s: string) => (/^-?\d{1,6}$/.test(s.trim()) ? Number(s) : null)
  const [X, LO, HI, Y] = [n(cx), n(lo), n(hi), n(year)]
  const num = (k: string, v: string, w = 72) => (
    <input className="field num" style={{ width: w }} value={v} inputMode="numeric" aria-label={k} onChange={(e) => set(k, e.target.value)} />
  )
  return {
    answer: cx && lo && hi && year ? `${cx},${lo},${hi}|${year}` : null,
    body: (
      <div className="split">
        <div className="col">
          <p className="muted">
            Two functions shipped with green test suites. Both are wrong. Write <b>one failing example</b> for each — an input where the code disagrees with
            what it should do. That is all an example test is: a single point where you checked.
          </p>
          <pre className="code">{L.CLAMP_SOURCE}</pre>
          <div className="col" style={{ gap: 2 }}>
            {L.CLAMP_PASSING.map(([x, a, b]) => (
              <ExampleRow key={`${x}${a}${b}`} call={`clamp(${x}, ${a}, ${b})`} got={String(L.clampBuggy(x, a, b))} want={String(L.clampSpec(x, a, b))} />
            ))}
          </div>
          <div className="row">
            <span className="mono">clamp(</span>
            {num("x", cx)}
            {num("lo", lo)}
            {num("hi", hi)}
            <span className="mono">)</span>
          </div>
          {X !== null && LO !== null && HI !== null && LO <= HI && (
            <ExampleRow call={`clamp(${X}, ${LO}, ${HI})`} got={String(L.clampBuggy(X, LO, HI))} want={String(L.clampSpec(X, LO, HI))} />
          )}
        </div>
        <div className="col">
          <pre className="code">{L.LEAP_SOURCE}</pre>
          <div className="col" style={{ gap: 2 }}>
            {L.LEAP_PASSING.map((y) => (
              <ExampleRow key={y} call={`isLeapYear(${y})`} got={String(L.leapBuggy(y))} want={String(L.leapSpec(y))} />
            ))}
          </div>
          <div className="row">
            <span className="mono">isLeapYear(</span>
            {num("year", year, 90)}
            <span className="mono">)</span>
          </div>
          {Y !== null && Y > 0 && <ExampleRow call={`isLeapYear(${Y})`} got={String(L.leapBuggy(Y))} want={String(L.leapSpec(Y))} />}
          <p className="faint" style={{ fontSize: 12 }}>
            Notice what you had to know to write these: the boundary of <code>clamp</code> and the 400-year rule. Example tests only find bugs you can
            already imagine. The next lesson is about the ones you can't.
          </p>
        </div>
      </div>
    ),
  }
}

// ========================================================= L2 properties

const GENERATORS = {
  letters: {
    label: "Random strings over a, b, c",
    code: `fc.string({ unit: fc.constantFrom("a","b","c"), maxLength: 30 })`,
    arb: fc.string({ unit: fc.constantFrom("a", "b", "c"), maxLength: 30 }),
  },
  runs: {
    label: "Random runs of repeated letters",
    code: `fc.array(fc.record({ c: fc.constantFrom("a","b","c"),
                     n: fc.integer({ min: 1, max: 20 }) }))
  .map(rs => rs.map(r => r.c.repeat(r.n)).join(""))`,
    arb: fc
      .array(fc.record({ c: fc.constantFrom("a", "b", "c"), n: fc.integer({ min: 1, max: 20 }) }), { maxLength: 6 })
      .map((rs) => rs.map((r) => r.c.repeat(r.n)).join("")),
  },
} as const
type GenId = keyof typeof GENERATORS

interface PbtRun {
  readonly prop: string
  readonly gen: GenId
  readonly seed: number
  readonly failed: boolean
  readonly numRuns: number
  readonly numShrinks: number
  readonly original: string | null
  readonly shrunk: string | null
}

/** Run fast-check for real, in the browser. The seed comes from the effect boundary. */
const runPbt = (propId: string, gen: GenId, seed: number): PbtRun => {
  const prop = L.RLE_PROPERTIES.find((p) => p.id === propId)!
  const predicate = (s: string) => prop.holds(L.rleEncodeBuggy, s)
  const property = fc.property(GENERATORS[gen].arb, predicate)
  const first = fc.check(property, { numRuns: 100, seed, endOnFailure: true })
  const full = fc.check(property, { numRuns: 100, seed })
  return {
    prop: propId,
    gen,
    seed,
    failed: full.failed,
    numRuns: full.numRuns,
    numShrinks: full.numShrinks,
    original: first.counterexample?.[0] ?? null,
    shrunk: full.counterexample?.[0] ?? null,
  }
}

function properties(d: Data, set: Set): LessonView {
  const propId = str(d, "prop", "roundtrip")
  const gen = (str(d, "gen", "letters") as GenId) in GENERATORS ? (str(d, "gen", "letters") as GenId) : "letters"
  const run = (d["run"] ?? null) as PbtRun | null
  const cx = str(d, "cx")
  return {
    answer: cx ? `${propId}:${cx}` : null,
    body: (
      <div className="split">
        <div className="col">
          <p className="muted">
            A run-length encoder passed review and every example test. Instead of examples, state a <b>property</b> that must hold for every input, and let{" "}
            <a href="https://fast-check.dev/" target="_blank" rel="noreferrer">fast-check</a> hunt for a counterexample — then <b>shrink</b> it to the smallest
            one.
          </p>
          <pre className="code">{L.RLE_SOURCE}</pre>
        </div>
        <div className="col">
          <span className="label">1 · Pick a property</span>
          {L.RLE_PROPERTIES.map((p) => (
            <button key={p.id} className={`opt ${propId === p.id ? "on" : ""}`} onClick={() => set("prop", p.id)}>
              <span>{propId === p.id ? "◉" : "○"}</span>
              <span className="grow">
                {p.label}
                <div className="mono faint" style={{ fontSize: 12 }}>{p.code}</div>
              </span>
            </button>
          ))}
          <span className="label">2 · Pick a generator</span>
          {(Object.keys(GENERATORS) as GenId[]).map((g) => (
            <button key={g} className={`opt ${gen === g ? "on" : ""}`} onClick={() => set("gen", g)}>
              <span>{gen === g ? "◉" : "○"}</span>
              <span className="grow">
                {GENERATORS[g].label}
                <pre className="mono faint" style={{ fontSize: 11.5, margin: 0, whiteSpace: "pre-wrap" }}>{GENERATORS[g].code}</pre>
              </span>
            </button>
          ))}
          <button
            className="btn primary"
            onClick={() => {
              const r = runPbt(propId, gen, freshSeed())
              set("run", r)
              if (r.shrunk !== null) set("cx", r.shrunk)
            }}
          >
            ▶ Run fast-check (100 random inputs)
          </button>
          {run && (
            <div className={run.failed ? "err-banner" : "ok-banner"} style={{ fontSize: 13 }}>
              {run.failed ? (
                <>
                  <b>Property failed</b> after {run.numRuns} runs (seed {run.seed}).
                  <div className="mono" style={{ fontSize: 12, marginTop: 4, color: "var(--text)", wordBreak: "break-all" }}>
                    first failure: "{run.original}"
                    <br />
                    shrunk {run.numShrinks}× to: "{run.shrunk}"
                  </div>
                </>
              ) : (
                <>
                  <b>{run.numRuns} tests passed.</b>{" "}
                  {run.prop === "roundtrip" && run.gen === "letters"
                    ? "Random letters almost never repeat ten times in a row — your generator can't reach the bug."
                    : "Either the property is too weak, or the generator never visits the bug."}
                </>
              )}
            </div>
          )}
          <span className="label">3 · Your counterexample</span>
          <input className="field mono" value={cx} aria-label="counterexample" placeholder="e.g. abba" onChange={(e) => set("cx", e.target.value)} />
          {cx && /^[a-c]*$/.test(cx) && (
            <div className="mono faint" style={{ fontSize: 12, wordBreak: "break-all" }}>
              encode → "{L.rleEncodeBuggy(cx)}" · decode → "{L.rleDecode(L.rleEncodeBuggy(cx))}"
            </div>
          )}
        </div>
      </div>
    ),
  }
}

// ======================================================= L3 interleavings

const FIXES: ReadonlyArray<readonly [L.Fix, string]> = [
  ["sleep", "Add a sleep between read and write"],
  ["lock", "Take a lock around the read-modify-write"],
  ["cas", "Compare-and-swap: retry if the version moved"],
]

const RmwCode = ({ fix, pc }: { fix: L.Fix; pc: number | null }) => (
  <pre className="code">
    {L.RMW_CODE[fix].map((line, k) => (
      <span key={k} className={pc === k ? "hl" : ""}>
        {`${k + 1}  ${line}`}
        {"\n"}
      </span>
    ))}
  </pre>
)

function interleavings(d: Data, set: Set): LessonView {
  const sched = arr<number>(d, "sched", [])
  const fix = str(d, "fix") as L.Fix | ""
  const showMc = d["mc"] === true
  const s = sched.reduce<L.RmwState>((st, p) => L.rmwStep("none", st, p) ?? st, L.rmwInit)
  const done = L.rmwDone("none", s)
  const bad = L.rmwBad("none", s)
  const mc = showMc ? L.rmwCheck("none") : null
  const fixReport = fix ? L.rmwCheck(fix) : null
  return {
    answer: sched.length > 0 && fix ? `${sched.map((p) => p + 1).join(" ")}|${fix}` : null,
    body: (
      <div className="col" style={{ gap: 14 }}>
        <p className="muted">
          Two deploy workers each bump the shared <code>version</code> counter. Run once, run twice — it works. You are the scheduler: choose which worker moves
          at each step, and find an interleaving that loses an update. Then let the model checker try <b>all</b> of them.
        </p>
        <div className="split">
          {[0, 1].map((p) => (
            <div key={p} className="col" style={{ gap: 6 }}>
              <div className="spread">
                <b>Worker {p + 1}</b>
                <span className="mono muted" style={{ fontSize: 12 }}>tmp = {s.tmp[p]}</span>
              </div>
              <RmwCode fix="none" pc={s.pc[p]! < 2 ? s.pc[p]! : null} />
              <button className="btn" disabled={L.rmwStep("none", s, p) === null} onClick={() => set("sched", [...sched, p])}>
                Step worker {p + 1}
              </button>
            </div>
          ))}
        </div>
        <div className="spread">
          <span className="mono">
            version = <b>{s.x}</b> · schedule: {sched.length ? sched.map((p) => p + 1).join(" ") : "–"}
          </span>
          <span className="row">
            <button className="btn small" disabled={sched.length === 0} onClick={() => set("sched", sched.slice(0, -1))}>Undo</button>
            <button className="btn small" onClick={() => set("sched", [])}>Reset</button>
            <button className="btn small" onClick={() => set("mc", true)}>Run model checker</button>
          </span>
        </div>
        {done && (bad ? (
          <div className="err-banner">Invariant violated: both workers finished but version = {s.x}, not 2. Lost update!</div>
        ) : (
          <div className="ok-banner">Both bumps landed (version = 2). This schedule is fine — try another.</div>
        ))}
        {mc && (
          <div className="card mono" style={{ fontSize: 12.5 }}>
            Explored {mc.states} states, {mc.transitions} transitions (depth {mc.depth}).{" "}
            {mc.violation ? (
              <>
                <span className="bad">Invariant {mc.violation.name} violated.</span> Shortest counterexample:
                <ol style={{ margin: "6px 0 0", paddingLeft: 20 }}>
                  {mc.violation.trace.slice(1).map(([label], k) => (
                    <li key={k}>{label}</li>
                  ))}
                </ol>
              </>
            ) : (
              <span className="good">No violations.</span>
            )}
          </div>
        )}
        <span className="label">Pick a fix — the model checker must find no counterexample</span>
        <div className="split">
          <div className="col" style={{ gap: 6 }}>
            {FIXES.map(([f, label]) => (
              <button key={f} className={`opt ${fix === f ? "on" : ""}`} onClick={() => set("fix", f)}>
                <span>{fix === f ? "◉" : "○"}</span>
                <span>{label}</span>
              </button>
            ))}
          </div>
          {fix && fixReport && (
            <div className="col" style={{ gap: 6 }}>
              <RmwCode fix={fix} pc={null} />
              <div className={fixReport.violation ? "err-banner" : "ok-banner"} style={{ fontSize: 13 }}>
                {fixReport.states} states explored.{" "}
                {fixReport.violation
                  ? `Still broken: ${fixReport.violation.trace.slice(1).map(([l]) => l.split(":")[0]).join(" → ")}`
                  : "Every interleaving bumps the version exactly twice."}
              </div>
            </div>
          )}
        </div>
      </div>
    ),
  }
}

// ============================================================== L4 specs

const DESIGNS: ReadonlyArray<readonly [L.LockKind, string, string]> = [
  [
    "atomic",
    "Test-and-set lock",
    `Acquire(w) == /\\ pc[w] = "idle" /\\ lock = 0
              /\\ pc' = [pc EXCEPT ![w] = "deploy"]
              /\\ lock' = w
Release(w) == /\\ pc[w] = "deploy"
              /\\ pc' = [pc EXCEPT ![w] = "idle"]
              /\\ lock' = 0`,
  ],
  [
    "naive",
    "Check-then-set lock",
    `Check(w)   == /\\ pc[w] = "idle" /\\ lock = 0
              /\\ pc' = [pc EXCEPT ![w] = "checked"]
              /\\ UNCHANGED lock
Take(w)    == /\\ pc[w] = "checked"      \\* no re-check!
              /\\ pc' = [pc EXCEPT ![w] = "deploy"]
              /\\ lock' = w
Release(w) == /\\ pc[w] = "deploy"
              /\\ pc' = [pc EXCEPT ![w] = "idle"]
              /\\ lock' = 0`,
  ],
]

const tlc = (kind: L.LockKind, ids: ReadonlyArray<string>) => {
  const preds = L.LOCK_PREDICATES.filter((p) => ids.includes(p.id))
  return Explore.explore(L.lockSystem(kind), { invariant: (s) => preds.find((p) => !p.holds(s))?.id ?? null })
}

const showLock = (s: L.LockState) => `pc = <<${s.pc.map((x) => ["idle", "checked", "deploy"][x]).join(", ")}>>, lock = ${s.lock}`

function specs(d: Data, set: Set): LessonView {
  const kinds = str(d, "kinds", "????")
  return {
    answer: kinds.includes("?") ? null : `${arr<string>(d, "atomic", []).join(",")}|${arr<string>(d, "naive", []).join(",")}|${kinds}`,
    body: (
      <div className="col" style={{ gap: 14 }}>
        <p className="muted">
          An <b>invariant</b> is a predicate that holds in <i>every reachable state</i>. For each lock design, tick exactly the predicates that are invariants,
          then ask TLC to check them. Careful: TLC only tells you when a claimed invariant is false — an empty spec always passes.
        </p>
        <div className="split">
          {DESIGNS.map(([kind, title, code]) => {
            const ids = arr<string>(d, kind, [])
            const ran = d[`tlc-${kind}`] === true
            const report = ran ? tlc(kind, ids) : null
            return (
              <div key={kind} className="col" style={{ gap: 6 }}>
                <b>{title}</b>
                <pre className="code" style={{ fontSize: 11.5 }}>{code}</pre>
                {L.LOCK_PREDICATES.map((p) => (
                  <button
                    key={p.id}
                    className={`opt ${ids.includes(p.id) ? "on" : ""}`}
                    onClick={() => {
                      set(kind, ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id])
                      set(`tlc-${kind}`, false)
                    }}
                  >
                    <span>{ids.includes(p.id) ? "☑" : "☐"}</span>
                    <span className="grow">
                      <span className="mono" style={{ fontSize: 12 }}>{p.tla}</span>
                      <div className="faint" style={{ fontSize: 12 }}>{p.english}</div>
                    </span>
                  </button>
                ))}
                <button className="btn" onClick={() => set(`tlc-${kind}`, true)}>Run TLC</button>
                {report && (
                  <div className={report.violation ? "err-banner" : "ok-banner"} style={{ fontSize: 12.5 }}>
                    {report.violation ? (
                      <>
                        Invariant <b>{report.violation.name}</b> is violated:
                        <ol className="mono" style={{ margin: "4px 0 0", paddingLeft: 18, color: "var(--text)" }}>
                          {report.violation.trace.map(([label, st], k) => (
                            <li key={k}>
                              {label === "init" ? "Init" : label}: {showLock(st)}
                            </li>
                          ))}
                        </ol>
                      </>
                    ) : (
                      `Model checking completed. No error has been found. ${report.states} distinct states.`
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <span className="label">Safety (something bad never happens) or liveness (something good eventually happens)?</span>
        {L.PROPERTY_KINDS.map(([statement], k) => (
          <div key={statement} className="spread">
            <span>{statement}</span>
            <span className="row">
              {(["S", "L"] as const).map((v) => (
                <button
                  key={v}
                  className={`btn small ${kinds[k] === v ? "on" : ""}`}
                  onClick={() => set("kinds", kinds.slice(0, k) + v + kinds.slice(k + 1))}
                >
                  {v === "S" ? "Safety" : "Liveness"}
                </button>
              ))}
            </span>
          </div>
        ))}
      </div>
    ),
  }
}

// ============================================================= L5 proofs

const TACTICS: ReadonlyArray<readonly [string, string]> = [
  ["intro h", "goal A → B (or ¬A): assume A as h, prove B"],
  ["exact h", "close the goal with a term of exactly its type"],
  ["constructor", "split A ∧ B into two goals"],
  ["obtain ⟨a, b⟩ := h", "take h : A ∧ B apart"],
  ["rcases h with a | b", "case-split h : A ∨ B into two goals"],
  ["left / right", "prove A ∨ B by proving one side"],
  ["apply f", "goal B, f : A → B: now prove A"],
  ["exact absurd a na", "a : A and na : ¬A prove anything"],
  ["contradiction", "close a goal with contradictory hypotheses"],
]

const leanHeader = (t: L.Theorem): string => {
  const vars = ["p", "q", "r"].filter((v) => new RegExp(`\\b${v}\\b`).test(Prover.show(t.statement)))
  return `theorem ${t.name} (${vars.join(" ")} : Prop) :\n    ${Prover.show(t.statement)} := by`
}

function proofs(d: Data, set: Set): LessonView {
  const scripts = L.THEOREMS.map((_, k) => arr<string>(d, "scripts", [])[k] ?? "")
  const active = typeof d["active"] === "number" ? (d["active"] as number) : 0
  const t = L.THEOREMS[active]!
  const run = Prover.runScript(t.statement, scripts[active]!)
  const solved = L.THEOREMS.map((th, k) => Prover.runScript(th.statement, scripts[k]!).complete)
  const goals = run.states.at(-1) ?? []
  return {
    answer: solved.every(Boolean) ? scripts.join("\n---\n") : null,
    body: (
      <div className="col" style={{ gap: 12 }}>
        <p className="muted">
          A proof is a program. Each tactic transforms the goal until nothing is left. The Forge speaks a subset of Lean 4: a differential test feeds
          thousands of machine-found Forge proofs to the real Lean compiler, so any script accepted here is accepted by Lean too.
        </p>
        <div className="row" style={{ flexWrap: "wrap" }}>
          {L.THEOREMS.map((th, k) => (
            <button key={th.name} className={`btn small ${k === active ? "on" : ""}`} onClick={() => set("active", k)}>
              {solved[k] ? "✓ " : ""}
              {th.name}
            </button>
          ))}
        </div>
        <div className="split">
          <div className="col" style={{ gap: 6 }}>
            <pre className="code">{leanHeader(t)}</pre>
            <textarea
              className="field"
              spellCheck={false}
              aria-label={`proof of ${t.name}`}
              value={scripts[active]}
              placeholder={"intro h\n…"}
              onChange={(e) => {
                // Lean editor-style input: \< → ⟨, \> → ⟩
                const v = e.target.value.replace(/\\</g, "⟨").replace(/\\>/g, "⟩")
                set("scripts", scripts.map((s, k) => (k === active ? v : s)))
              }}
            />
            <div className="faint" style={{ fontSize: 12 }}>
              Hint: {t.hint} Type <code>\&lt;</code> and <code>\&gt;</code> for ⟨ ⟩, as in Lean's editor.
            </div>
          </div>
          <div className="col" style={{ gap: 6 }}>
            <span className="label">Goals</span>
            <div className="goalview">
              {run.error ? (
                <span className="bad">
                  step {run.error.step + 1}: {run.error.message}
                  {"\n\n"}
                </span>
              ) : null}
              {goals.length === 0 ? (
                <span className="good">No goals. ∎</span>
              ) : (
                goals.map((g, k) => (
                  <div key={k}>
                    {k > 0 && <div className="sep" />}
                    {goals.length > 1 && <span className="faint">case {k + 1}{"\n"}</span>}
                    {Prover.showGoal(g)}
                  </div>
                ))
              )}
            </div>
            <span className="label">Tactics</span>
            <table className="grid">
              <tbody>
                {TACTICS.map(([tac, what]) => (
                  <tr key={tac}>
                    <td className="mono" style={{ whiteSpace: "pre", fontSize: 12 }}>{tac}</td>
                    <td className="muted" style={{ fontSize: 12 }}>{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    ),
  }
}

// ============================================================== L6 flow

function flow(d: Data, set: Set, game: State): LessonView {
  const answers = L.FLOW_QUESTIONS.map((_, k) => str(d, `a${k}`))
  const l = little(game)
  return {
    answer: answers.every((a) => a.trim().length > 0) ? answers.join(",") : null,
    body: (
      <div className="split">
        <div className="col" style={{ gap: 12 }}>
          <p className="muted">
            <b>Little's law</b>: in any stable system, average work in progress <b>L</b> = throughput <b>λ</b> × average lead time <b>W</b>. No
            assumptions about distributions — it is a theorem about averages.
          </p>
          {L.FLOW_QUESTIONS.map((q, k) => (
            <div key={k} className="col" style={{ gap: 6 }}>
              <span>
                <b>{k + 1}.</b> {q.q}
              </span>
              {q.options ? (
                q.options.map((o, j) => {
                  const letter = String.fromCharCode(97 + j)
                  return (
                    <button key={letter} className={`opt ${answers[k] === letter ? "on" : ""}`} onClick={() => set(`a${k}`, letter)}>
                      <span>{answers[k] === letter ? "◉" : "○"}</span>
                      <span>{o}</span>
                    </button>
                  )
                })
              ) : (
                <input className="field num" aria-label={`answer ${k + 1}`} value={answers[k]} onChange={(e) => set(`a${k}`, e.target.value)} />
              )}
            </div>
          ))}
        </div>
        <div className="col">
          <span className="label">Your factory, right now</span>
          <div className="card mono" style={{ fontSize: 13, lineHeight: 1.8 }}>
            L (items in factory) = {l.wip}
            <br />λ (ships per tick) = {fixed(l.throughput, 3)}
            <br />W (mean lead time) = {fixed(l.leadTime)} ticks
            <br />λ · W = {fixed(l.predictedWip)}
          </div>
          <p className="faint" style={{ fontSize: 12 }}>
            Watch WIP in the Metrics tab while you lower a station's WIP limit: throughput barely moves, lead time drops. That is the whole trick behind
            Kanban.
          </p>
        </div>
      </div>
    ),
  }
}

// ================================================================ modal

const VIEWS: Readonly<Record<LessonId, (d: Data, set: Set, game: State) => LessonView>> = {
  examples,
  properties,
  interleavings,
  specs,
  proofs,
  flow,
}

export function LessonModal() {
  const send = useSend()
  const lesson = useSel((s) => s.context.lesson)
  const game = useSel((s) => s.context.game)
  const set: Set = (key, value) => send({ type: "LESSON.SET", key, value })
  const view = useMemo(() => (lesson && game ? VIEWS[lesson.id](lesson.data, set, game) : null), [lesson, game])
  if (!lesson || !game || !view) return null
  const meta = L.LESSONS[lesson.id]
  const already = game.lessons.includes(lesson.id)
  return (
    <Modal
      kicker={meta.technique}
      title={meta.title}
      onClose={() => send({ type: "LESSON.CLOSE" })}
      footer={
        <>
          <span className="grow" style={{ fontSize: 13 }}>
            {lesson.feedback && <span className="bad">{lesson.feedback}</span>}
            {(lesson.done || already) && (
              <span className="good">
                ✓ Passed — {TECHS[meta.tech].name} unlocked{lesson.done ? `, +${meta.kp} KP` : ""}.
              </span>
            )}
          </span>
          {meta.learnMore.map(([label, url]) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" className="btn ghost small">
              {label} ↗
            </a>
          ))}
          {lesson.done || already ? (
            <button className="btn primary" onClick={() => send({ type: "LESSON.CLOSE" })}>Back to the factory</button>
          ) : (
            <button className="btn primary" disabled={view.answer === null} onClick={() => view.answer && send({ type: "LESSON.SUBMIT", answer: view.answer, at: now() })}>
              Submit
            </button>
          )}
        </>
      }
    >
      <p style={{ marginBottom: 14 }}>{meta.summary}</p>
      {view.body}
    </Modal>
  )
}
