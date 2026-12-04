import Proofworks.Canonical
import Proofworks.Invariants

/-!
# The oracle only ever visits reachable states

`flowcheck` (`Main.lean`) threads its state through `respond`. Here we show that
the state after any sequence of input lines is `foldl step` over the micro-steps
that parsed, i.e. exactly the kind of fold `inv_reachable` is about, so every
state the oracle prints satisfies `Inv`.
-/

namespace Proofworks

/-- The micro-step an input line contributes (none for blank or unparsable lines). -/
def lineMicro (line : String) : Option Micro :=
  if isBlank line then none else parseMicro line

theorem oracleState_eq_foldl (lines : List String) :
    ∀ f : Flow, oracleState f lines = (lines.filterMap lineMicro).foldl step f := by
  induction lines with
  | nil => intro f; rfl
  | cons line rest ih =>
    intro f
    unfold oracleState respond
    by_cases hb : isBlank line = true
    · simp [hb, lineMicro, ih]
    · have hb' : isBlank line = false := by simpa using hb
      cases hp : parseMicro line with
      | none => simp [hb', hp, lineMicro, ih]
      | some m =>
        cases ha : apply f m with
        | ok f' => simp [hb', hp, ha, lineMicro, ih, step_ok ha]
        | error g => simp [hb', hp, ha, lineMicro, ih, step_error ha]

/-- The oracle's state after any input is `run` of the micro-steps that parsed. -/
theorem oracleState_empty_eq_run (lines : List String) :
    oracleState Flow.empty lines = run (lines.filterMap lineMicro) :=
  oracleState_eq_foldl lines Flow.empty

/-- Every state of the `flowcheck` oracle satisfies all invariants. -/
theorem oracle_inv (lines : List String) : Inv (oracleState Flow.empty lines) := by
  rw [oracleState_empty_eq_run]
  exact inv_reachable _

end Proofworks
