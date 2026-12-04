/** Generators for propositional theorems and guided random tactic proofs (shared by kernel and formal tests). */
import fc from "fast-check"
import * as P from "../src/prover.ts"

export const prop: fc.Arbitrary<P.Prop> = fc.letrec<{ p: P.Prop }>((tie) => ({
  p: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    fc.constantFrom(P.V("p"), P.V("q"), P.V("r"), P.T, P.F),
    tie("p").map(P.Not),
    fc.tuple(tie("p"), tie("p")).map(([a, b]) => P.And(a, b)),
    fc.tuple(tie("p"), tie("p")).map(([a, b]) => P.Or(a, b)),
    fc.tuple(tie("p"), tie("p")).map(([a, b]) => P.Imp(a, b)),
  ),
})).p

/** Guided random proof search: pick among tactics that make sense for the current goal. */
export const randomProof = (theorem: P.Prop, picks: ReadonlyArray<number>): { script: string[]; closed: boolean } => {
  let state: P.ProofState = [{ hyps: [], target: theorem }]
  const script: string[] = []
  let n = 0
  for (const k of picks) {
    const g = state[0]
    if (!g) break
    const names = g.hyps.map((h) => h.name).filter((h) => !h.includes("✝"))
    const cands = [
      `intro h${n}`,
      "intro",
      "intros",
      "constructor",
      "left",
      "right",
      "assumption",
      "trivial",
      "contradiction",
      "exfalso",
      ...names.flatMap((h) => [
        `exact ${h}`,
        `apply ${h}`,
        `cases ${h}`,
        `exact False.elim ${h}`,
        `obtain ⟨h${n}a, h${n}b⟩ := ${h}`,
        `rcases ${h} with ⟨h${n}a, h${n}b⟩`,
        `rcases ${h} with h${n}a | h${n}b`,
        `exact Or.inl ${h}`,
        `exact Or.inr ${h}`,
        ...names.flatMap((h2) => [`exact ${h} ${h2}`, `exact absurd ${h} ${h2}`, `exact ⟨${h}, ${h2}⟩`]),
      ]),
    ]
    const t = cands[k % cands.length]!
    const r = P.runTactic(state, t)
    n++
    if (!r.ok) continue
    state = r.state
    script.push(t)
  }
  return { script, closed: state.length === 0 }
}

/** Free propositional variables, in a stable order. */
export const varsOf = (p: P.Prop): string[] => ["p", "q", "r"].filter((v) => new RegExp(`\\b${v}\\b`).test(P.show(p)))

/** A Lean 4 theorem whose tactic block is the given script. */
export const leanTheorem = (name: string, p: P.Prop, script: ReadonlyArray<string>): string => {
  const vs = varsOf(p)
  const binder = vs.length > 0 ? ` (${vs.join(" ")} : Prop)` : ""
  return `theorem ${name}${binder} : ${P.show(p)} := by\n${script.map((t) => `  ${t}`).join("\n")}\n`
}
