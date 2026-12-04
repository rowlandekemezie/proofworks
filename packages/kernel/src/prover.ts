/**
 * A tiny Lean-flavoured tactic prover for propositional logic.
 *
 * Used by the Proof Forge lesson. It is intentionally small but real: every
 * tactic is sound for intuitionistic propositional logic, and a property test
 * checks that any formula it accepts a proof of is a classical tautology.
 */

export type Prop =
  | { readonly t: "var"; readonly n: string }
  | { readonly t: "true" }
  | { readonly t: "false" }
  | { readonly t: "not"; readonly a: Prop }
  | { readonly t: "and"; readonly a: Prop; readonly b: Prop }
  | { readonly t: "or"; readonly a: Prop; readonly b: Prop }
  | { readonly t: "imp"; readonly a: Prop; readonly b: Prop }

export interface Hyp {
  readonly name: string
  readonly prop: Prop
}
export interface Goal {
  readonly hyps: ReadonlyArray<Hyp>
  readonly target: Prop
}
export type ProofState = ReadonlyArray<Goal>

// ------------------------------------------------------------- formulas

export const V = (n: string): Prop => ({ t: "var", n })
export const And = (a: Prop, b: Prop): Prop => ({ t: "and", a, b })
export const Or = (a: Prop, b: Prop): Prop => ({ t: "or", a, b })
export const Imp = (a: Prop, b: Prop): Prop => ({ t: "imp", a, b })
export const Not = (a: Prop): Prop => ({ t: "not", a })
export const T: Prop = { t: "true" }
export const F: Prop = { t: "false" }

/** ¬a is notation for a → False, as in Lean. */
const unfoldNot = (p: Prop): Prop => (p.t === "not" ? Imp(p.a, F) : p)

export const equal = (x: Prop, y: Prop): boolean => {
  const a = unfoldNot(x)
  const b = unfoldNot(y)
  if (a.t !== b.t) return false
  switch (a.t) {
    case "var":
      return a.n === (b as typeof a).n
    case "true":
    case "false":
      return true
    case "and":
    case "or":
    case "imp":
      return equal(a.a, (b as typeof a).a) && equal(a.b, (b as typeof a).b)
    case "not":
      return false // unreachable: unfolded
  }
}

const prec = (p: Prop): number =>
  p.t === "imp" ? 1 : p.t === "or" ? 2 : p.t === "and" ? 3 : p.t === "not" ? 4 : 5

export const show = (p: Prop): string => {
  const wrap = (q: Prop, min: number) => (prec(q) < min ? `(${show(q)})` : show(q))
  switch (p.t) {
    case "var":
      return p.n
    case "true":
      return "True"
    case "false":
      return "False"
    case "not":
      return `¬${wrap(p.a, 4)}`
    case "and":
      return `${wrap(p.a, 4)} ∧ ${wrap(p.b, 3)}`
    case "or":
      return `${wrap(p.a, 3)} ∨ ${wrap(p.b, 2)}`
    case "imp":
      return `${wrap(p.a, 2)} → ${wrap(p.b, 1)}`
  }
}

/** Parse `p ∧ q → q ∧ p`, also accepting ASCII `/\ \/ -> ~`. */
export const parseProp = (src: string): Prop | null => {
  const toks = src
    .replace(/\/\\/g, " ∧ ")
    .replace(/\\\//g, " ∨ ")
    .replace(/->/g, " → ")
    .replace(/~/g, " ¬ ")
    .replace(/([()∧∨→¬])/g, " $1 ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
  let k = 0
  const peek = () => toks[k]
  const imp = (): Prop | null => {
    const a = or()
    if (!a) return null
    if (peek() === "→") {
      k++
      const b = imp()
      return b ? Imp(a, b) : null
    }
    return a
  }
  const or = (): Prop | null => {
    const a = and()
    if (!a) return null
    if (peek() === "∨") {
      k++
      const b = or()
      return b ? Or(a, b) : null
    }
    return a
  }
  const and = (): Prop | null => {
    const a = unary()
    if (!a) return null
    if (peek() === "∧") {
      k++
      const b = and()
      return b ? And(a, b) : null
    }
    return a
  }
  const unary = (): Prop | null => {
    const t = toks[k++]
    if (t === undefined) return null
    if (t === "¬") {
      const a = unary()
      return a ? Not(a) : null
    }
    if (t === "(") {
      const a = imp()
      if (toks[k++] !== ")") return null
      return a
    }
    if (t === "True") return T
    if (t === "False") return F
    return /^[a-z][a-zA-Z0-9_']*$/.test(t) ? V(t) : null
  }
  const p = imp()
  return p && k === toks.length ? p : null
}

/** Classical truth-table check (for the soundness property). */
export const tautology = (p: Prop): boolean => {
  const vars = [...new Set(collectVars(p))]
  for (let mask = 0; mask < 1 << vars.length; mask++) {
    const env = new Map(vars.map((v, k) => [v, (mask & (1 << k)) !== 0]))
    if (!evalProp(p, env)) return false
  }
  return true
}
const collectVars = (p: Prop): string[] =>
  p.t === "var" ? [p.n] : p.t === "not" ? collectVars(p.a) : "a" in p && "b" in p ? [...collectVars(p.a), ...collectVars(p.b)] : []
const evalProp = (p: Prop, env: ReadonlyMap<string, boolean>): boolean => {
  switch (p.t) {
    case "var":
      return env.get(p.n) ?? false
    case "true":
      return true
    case "false":
      return false
    case "not":
      return !evalProp(p.a, env)
    case "and":
      return evalProp(p.a, env) && evalProp(p.b, env)
    case "or":
      return evalProp(p.a, env) || evalProp(p.b, env)
    case "imp":
      return !evalProp(p.a, env) || evalProp(p.b, env)
  }
}

// ---------------------------------------------------------------- terms

type Term =
  | { readonly t: "name"; readonly n: string }
  | { readonly t: "app"; readonly f: Term; readonly x: Term }
  | { readonly t: "pair"; readonly a: Term; readonly b: Term }
  | { readonly t: "inl"; readonly x: Term }
  | { readonly t: "inr"; readonly x: Term }
  | { readonly t: "trivial" }

const parseTerm = (src: string): Term | null => {
  const toks = src.replace(/([()⟨⟩,])/g, " $1 ").trim().split(/\s+/).filter((t) => t.length > 0)
  let k = 0
  const app = (): Term | null => {
    const first = atom()
    if (!first) return null
    let f: Term = first
    while (k < toks.length && toks[k] !== ")" && toks[k] !== "⟩" && toks[k] !== ",") {
      const x = atom()
      if (!x) return null
      if (f.t === "name" && f.n === "Or.inl") f = { t: "inl", x }
      else if (f.t === "name" && f.n === "Or.inr") f = { t: "inr", x }
      else f = { t: "app", f, x }
    }
    return f
  }
  const atom = (): Term | null => {
    const t = toks[k++]
    if (t === undefined) return null
    if (t === "(") {
      const e = app()
      return toks[k++] === ")" ? e : null
    }
    if (t === "⟨") {
      const a = app()
      if (toks[k++] !== ",") return null
      const b = app()
      return toks[k++] === "⟩" && a && b ? { t: "pair", a, b } : null
    }
    if (t === "trivial" || t === "True.intro") return { t: "trivial" }
    return /^[A-Za-z_][A-Za-z0-9_'.]*$/.test(t) ? { t: "name", n: t } : null
  }
  const e = app()
  return e && k === toks.length ? e : null
}

const lookup = (hyps: ReadonlyArray<Hyp>, n: string): Prop | undefined => {
  for (let k = hyps.length - 1; k >= 0; k--) if (hyps[k]!.name === n) return hyps[k]!.prop
  return undefined
}

const infer = (hyps: ReadonlyArray<Hyp>, e: Term): Prop | null => {
  switch (e.t) {
    case "name":
      return lookup(hyps, e.n) ?? null
    case "app": {
      const f = infer(hyps, e.f)
      if (!f) return null
      const fn = unfoldNot(f)
      if (fn.t !== "imp") return null
      return check(hyps, e.x, fn.a) ? fn.b : null
    }
    case "trivial":
      return T
    default:
      return null
  }
}

const check = (hyps: ReadonlyArray<Hyp>, e: Term, want: Prop): boolean => {
  const w = unfoldNot(want)
  switch (e.t) {
    case "pair":
      return w.t === "and" && check(hyps, e.a, w.a) && check(hyps, e.b, w.b)
    case "inl":
      return w.t === "or" && check(hyps, e.x, w.a)
    case "inr":
      return w.t === "or" && check(hyps, e.x, w.b)
    default: {
      // False.elim h : C   for any C, when h : False
      if (e.t === "app" && e.f.t === "name" && e.f.n === "False.elim") return check(hyps, e.x, F)
      // absurd a b : C   for any C, when a : A and b : ¬A
      if (e.t === "app" && e.f.t === "app" && e.f.f.t === "name" && e.f.f.n === "absurd") {
        const a = infer(hyps, e.f.x)
        return a !== null && check(hyps, e.x, Not(a))
      }
      const got = infer(hyps, e)
      return got !== null && equal(got, want)
    }
  }
}

// -------------------------------------------------------------- tactics

export type TacticResult = { readonly ok: true; readonly state: ProofState } | { readonly ok: false; readonly error: string }

const ident = /^[a-z_][A-Za-z0-9_']*$/

const okState = (state: ProofState): TacticResult => ({ ok: true, state })
const err = (error: string): TacticResult => ({ ok: false, error })

/** Apply one tactic to the first goal. */
export const runTactic = (state: ProofState, tactic: string): TacticResult => {
  const [goal, ...rest] = state
  if (!goal) return err("no goals")
  const src = tactic.trim()
  const words = src.split(/\s+/)
  const head = words[0]
  const tgt = unfoldNot(goal.target)
  const withGoals = (...gs: Goal[]) => okState([...gs, ...rest])

  switch (head) {
    case "intro":
    case "intros": {
      const names = words.slice(1)
      // Unnamed hypotheses are inaccessible (a✝), exactly as in Lean: usable by
      // `assumption`/`contradiction` but not by name.
      if (head === "intros" && names.length === 0) {
        let g = goal
        let n = 0
        // like Lean, bare `intros` only introduces syntactic arrows: it does not unfold ¬
        while (g.target.t === "imp") {
          const t = g.target
          g = { hyps: [...g.hyps, { name: `a✝${n === 0 ? "" : n}`, prop: t.a }], target: t.b }
          n++
        }
        return n === 0 ? err("intros: goal is not an implication") : withGoals(g)
      }
      if (names.length === 0) {
        const t = unfoldNot(goal.target)
        if (t.t !== "imp") return err(`intro: goal ${show(goal.target)} is not an implication`)
        return withGoals({ hyps: [...goal.hyps, { name: "a✝", prop: t.a }], target: t.b })
      }
      let g = goal
      for (const n of names) {
        if (!ident.test(n)) return err(`intro: bad name '${n}'`)
        const t = unfoldNot(g.target)
        if (t.t !== "imp") return err(`intro: goal ${show(g.target)} is not an implication`)
        g = { hyps: [...g.hyps, { name: n, prop: t.a }], target: t.b }
      }
      return withGoals(g)
    }
    case "exact": {
      const e = parseTerm(src.slice(5))
      if (!e) return err("exact: cannot parse term")
      return check(goal.hyps, e, goal.target) ? okState(rest) : err(`exact: term does not have type ${show(goal.target)}`)
    }
    case "assumption": {
      return goal.hyps.some((h) => equal(h.prop, goal.target)) ? okState(rest) : err("assumption: no hypothesis matches the goal")
    }
    case "trivial": {
      if (tgt.t === "true") return okState(rest)
      return goal.hyps.some((h) => equal(h.prop, goal.target)) ? okState(rest) : err("trivial: failed")
    }
    case "constructor": {
      if (tgt.t === "and") return withGoals({ hyps: goal.hyps, target: tgt.a }, { hyps: goal.hyps, target: tgt.b })
      if (tgt.t === "true") return okState(rest)
      return err(`constructor: goal ${show(goal.target)} is not a conjunction`)
    }
    case "left":
    case "right": {
      if (tgt.t !== "or") return err(`${head}: goal is not a disjunction`)
      return withGoals({ hyps: goal.hyps, target: head === "left" ? tgt.a : tgt.b })
    }
    case "exfalso":
      return withGoals({ hyps: goal.hyps, target: F })
    case "contradiction": {
      const hs = goal.hyps
      if (hs.some((h) => h.prop.t === "false")) return okState(rest)
      for (const h of hs) {
        const p = unfoldNot(h.prop)
        if (p.t === "imp" && p.b.t === "false" && hs.some((h2) => equal(h2.prop, p.a))) return okState(rest)
      }
      return err("contradiction: no contradictory hypotheses")
    }
    case "apply": {
      const e = parseTerm(src.slice(5))
      if (!e) return err("apply: cannot parse term")
      let ty = infer(goal.hyps, e)
      if (!ty) return err("apply: unknown term")
      const premises: Prop[] = []
      for (;;) {
        if (equal(ty, goal.target)) return withGoals(...premises.map((p) => ({ hyps: goal.hyps, target: p })))
        const u = unfoldNot(ty)
        if (u.t !== "imp") break
        premises.push(u.a)
        ty = u.b
      }
      return err(`apply: cannot unify with ${show(goal.target)}`)
    }
    default:
      break
  }

  // destructuring, in Lean 4 core syntax:
  //   cases h                      (h : False)
  //   obtain ⟨a, b⟩ := h           (h : A ∧ B)
  //   rcases h with ⟨a, b⟩         (h : A ∧ B)
  //   rcases h with a | b          (h : A ∨ B)
  const bare = /^cases\s+(\S+)$/.exec(src)
  const obtain = /^obtain\s*⟨\s*([^\s,⟩]+)\s*,\s*([^\s,⟩]+)\s*⟩\s*:=\s*(\S+)$/.exec(src)
  const rpair = /^rcases\s+(\S+)\s+with\s*⟨\s*([^\s,⟩]+)\s*,\s*([^\s,⟩]+)\s*⟩$/.exec(src)
  const ror = /^rcases\s+(\S+)\s+with\s+([^\s|]+)\s*\|\s*([^\s|]+)$/.exec(src)
  if (/^cases\s+\S+\s+with\b/.test(src)) return err("cases … with a b is Lean 3 syntax — use obtain ⟨a, b⟩ := h or rcases h with a | b")
  const hname = bare?.[1] ?? obtain?.[3] ?? rpair?.[1] ?? ror?.[1]
  if (hname === undefined) return err(`unknown tactic '${head ?? ""}'`)
  const hp = lookup(goal.hyps, hname)
  if (!hp) return err(`unknown hypothesis '${hname}'`)
  if (bare) {
    if (hp.t === "false") return okState(rest)
    return err(`cases: name the parts — use obtain ⟨a, b⟩ := ${hname} or rcases ${hname} with a | b`)
  }
  const [a, b] = obtain ? [obtain[1]!, obtain[2]!] : rpair ? [rpair[2]!, rpair[3]!] : [ror![2]!, ror![3]!]
  if (!ident.test(a) || !ident.test(b)) return err("bad names")
  const others = goal.hyps.filter((h) => h.name !== hname)
  if (ror) {
    if (hp.t !== "or") return err(`rcases: ${show(hp)} is not a disjunction`)
    return withGoals({ hyps: [...others, { name: a, prop: hp.a }], target: goal.target }, { hyps: [...others, { name: b, prop: hp.b }], target: goal.target })
  }
  if (hp.t !== "and") return err(`${show(hp)} is not a conjunction`)
  return withGoals({ hyps: [...others, { name: a, prop: hp.a }, { name: b, prop: hp.b }], target: goal.target })
}

export const splitScript = (script: string): ReadonlyArray<string> =>
  script
    .split(/[\n;]+/)
    .map((s) => s.replace(/^[\s·•-]+/, "").trim())
    .filter((s) => s.length > 0 && !s.startsWith("--"))

export interface ScriptRun {
  readonly states: ReadonlyArray<ProofState>
  readonly error: { readonly step: number; readonly message: string } | null
  readonly complete: boolean
}

/** Run a whole script; stops at the first failing tactic. */
export const runScript = (theorem: Prop, script: string): ScriptRun => {
  let state: ProofState = [{ hyps: [], target: theorem }]
  const states: ProofState[] = [state]
  const steps = splitScript(script)
  for (let k = 0; k < steps.length; k++) {
    const r = runTactic(state, steps[k]!)
    if (!r.ok) return { states, error: { step: k, message: r.error }, complete: false }
    state = r.state
    states.push(state)
  }
  return { states, error: null, complete: state.length === 0 }
}

/** Lean-style goal display. */
export const showGoal = (g: Goal): string => {
  const vars = [...new Set([...g.hyps.flatMap((h) => collectVars(h.prop)), ...collectVars(g.target)])].sort()
  const lines = vars.length > 0 ? [`${vars.join(" ")} : Prop`] : []
  for (const h of g.hyps) lines.push(`${h.name} : ${show(h.prop)}`)
  lines.push(`⊢ ${show(g.target)}`)
  return lines.join("\n")
}
