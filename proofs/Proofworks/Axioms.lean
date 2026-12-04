import Proofworks.Oracle

/-!
Axiom audit: the main results depend only on Lean's standard axioms
(`propext`, `Classical.choice`, `Quot.sound`) — no `sorry`, no new axioms.
`lake build` prints these lines; see README.md for the expected output.
-/

#print axioms Proofworks.inv_empty
#print axioms Proofworks.inv_preserved
#print axioms Proofworks.inv_reachable
#print axioms Proofworks.oracle_inv
#print axioms Proofworks.created_mono
#print axioms Proofworks.shipped_mono
#print axioms Proofworks.step_error
