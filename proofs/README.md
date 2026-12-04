# Proofworks: Lean 4 proofs and the `flowcheck` oracle

This directory models the flow core of [`SEMANTICS.md`](../SEMANTICS.md) in Lean 4
(core only: no Mathlib, no dependencies), proves its invariants, and compiles
the same `apply` function into `flowcheck`, an oracle that is diff-tested
byte-for-byte against the TypeScript reference
[`packages/kernel/src/flow.ts`](../packages/kernel/src/flow.ts).

## What is modelled

| File | Contents |
|---|---|
| `Proofworks/Flow.lean` | `Station`, `Link`, `Item`, `Flow`, `Micro` (14 steps), `Guard` (error names), and `apply : Flow → Micro → Except Guard Flow`. It mirrors flow.ts step by step: the same guards in the same order, stations sorted by id, links sorted by `(from, port)`, items sorted by id, queue/proc/shipLog appends at the end, and "remove from proc" keeping the order of the rest (`List.erase`). `step` skips failed steps and `run ms = ms.foldl step Flow.empty`. |
| `Proofworks/Invariants.lean` | `Inv` (the 7 invariants plus `Aux`) and all proofs. |
| `Proofworks/Canonical.lean` | The canonical text form, `parseMicro` (flow.ts semantics: JS `trim`/`\s+` split, `/^\d+$/` tokens, arity), and `respond`, which handles one oracle line by calling `apply`. |
| `Proofworks/Oracle.lean` | Shows that the oracle's state after any input is `run` of the parsed steps, so it always satisfies `Inv`. |
| `Proofworks/Axioms.lean` | `#print axioms` audit. |
| `Main.lean` | The `flowcheck` executable (stdin → stdout, flushed per line). |
| `difftest.sh`, `test/` | The differential test against flow.ts. |

## The invariant

```lean
def Conservation (f : Flow) : Prop := f.created = f.items.length + f.shipped + f.scrapped
def Capacity (f : Flow) : Prop := ∀ st ∈ f.stations, st.queue.length ≤ st.cap ∧ st.proc.length ≤ st.slots
-- locatedIds f = f.stations.flatMap (fun st => st.queue ++ st.proc ++ outIds st.out); itemIds f = f.items.map Item.id
def UniqueLocation (f : Flow) : Prop := (locatedIds f).Perm (itemIds f) ∧ (itemIds f).Nodup
def FreshIds (f : Flow) : Prop := ∀ it ∈ f.items, it.id < f.created
def ShipSafety (f : Flow) : Prop := ∀ e ∈ f.shipLog, Nat.land e.1 e.2 = e.1
def PortDiscipline (f : Flow) : Prop := ∀ st ∈ f.stations, ∀ i, st.out = some (i, 1) → st.kind = 3 ∨ st.kind = 4
def LinkIntegrity (f : Flow) : Prop := ∀ l ∈ f.links,
  (∃ a ∈ f.stations, a.id = l.src) ∧ (∃ b ∈ f.stations, b.id = l.dst ∧ b.kind ≠ 0) ∧ l.src ≠ l.dst

-- strengthening (none of the seven is weakened)
def Aux (f : Flow) : Prop :=
  f.stations.Pairwise (fun a b => a.id < b.id) ∧   -- stations strictly sorted ⇒ unique ids
  f.items.Pairwise (fun a b => a.id < b.id) ∧      -- items strictly sorted
  f.links.Pairwise Link.lt                          -- links strictly sorted by (from, port) ⇒ unique keys

def Inv (f : Flow) : Prop :=
  Conservation f ∧ Capacity f ∧ UniqueLocation f ∧ FreshIds f ∧ ShipSafety f ∧
  PortDiscipline f ∧ LinkIntegrity f ∧ Aux f
```

`Aux` makes station ids unique, so the `∃` form of link integrity is equivalent
to the `∀` form. That is proved as `Inv.target_not_intake`. The sortedness facts
also show that the `List.find?` lookups and sorted insertion in `Flow.lean` agree
with flow.ts's binary search and `sort` on every reachable state.

## Theorems (no `sorry`, no new axioms)

```lean
theorem inv_empty : Inv Flow.empty
theorem inv_preserved {f f' : Flow} {m : Micro} : Inv f → apply f m = .ok f' → Inv f'
theorem inv_reachable (ms : List Micro) : Inv (run ms)          -- run ms = ms.foldl step Flow.empty

-- extra facts
theorem step_error {f : Flow} {m : Micro} {g : Guard} (h : apply f m = .error g) : step f m = f
theorem apply_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') :
    f.created ≤ f'.created ∧ f.shipped ≤ f'.shipped ∧ f.scrapped ≤ f'.scrapped ∧ f.shipLog <+: f'.shipLog
theorem created_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : f.created ≤ f'.created
theorem shipped_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : f.shipped ≤ f'.shipped
theorem scrapped_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : f.scrapped ≤ f'.scrapped
theorem foldl_counters_mono (ms : List Micro) : ∀ f : Flow,
    f.created ≤ (ms.foldl step f).created ∧ f.shipped ≤ (ms.foldl step f).shipped
theorem Inv.target_not_intake {f : Flow} (hI : Inv f) {l : Link} (hl : l ∈ f.links)
    {b : Station} (hb : b ∈ f.stations) (hid : b.id = l.dst) : b.kind ≠ 0
theorem Inv.link_target_exists {f : Flow} (hI : Inv f) {l : Link} (hl : l ∈ f.links) :
    ∃ t, f.station? l.dst = some t

-- the oracle (Oracle.lean)
theorem oracleState_empty_eq_run (lines : List String) :
    oracleState Flow.empty lines = run (lines.filterMap lineMicro)
theorem oracle_inv (lines : List String) : Inv (oracleState Flow.empty lines)
```

Per-step lemmas `inv_build`, `inv_demolish`, …, `inv_scrap` cover all 14 micro-steps.

## Build

```sh
cd proofs
lake build                 # library + .lake/build/bin/flowcheck, prints the axiom audit
```

The toolchain is Lean 4.36.0 (`lean-toolchain`); invoke `lake` directly when elan
is not installed. Build outputs go only to `proofs/.lake`.

`#print axioms` output (from `lake build`):

```
'Proofworks.inv_empty' depends on axioms: [propext]
'Proofworks.inv_preserved' depends on axioms: [propext, Classical.choice, Quot.sound]
'Proofworks.inv_reachable' depends on axioms: [propext, Classical.choice, Quot.sound]
'Proofworks.oracle_inv' depends on axioms: [propext, Classical.choice, Quot.sound]
'Proofworks.created_mono' depends on axioms: [propext, Classical.choice, Quot.sound]
'Proofworks.shipped_mono' depends on axioms: [propext, Classical.choice, Quot.sound]
'Proofworks.step_error' depends on axioms: [propext, Classical.choice, Quot.sound]
```

## Oracle

```sh
printf 'build 0 0 4 1 0\nbuild 1 2 4 1 0\nlink 0 0 1\ncreate 0\nmove 0\nbogus\n' | .lake/build/bin/flowcheck
```

The oracle prints one `ok <canonical>` or `err <guard>` line per non-blank
input line. A line is blank if it contains only whitespace, using JavaScript's
`trim()` definition of whitespace. Each line is flushed as it is printed, so
the oracle can also be driven interactively. It handles about 100k lines in
roughly 0.15 s.

## Differential test

```sh
./difftest.sh                      # default: 200 traces × 400 steps for seeds 1..5
./difftest.sh 500 1000 11 12 13    # count, steps, seeds...
```

The script runs in two phases:

1. **Edge cases.** It feeds `test/edge-cases.txt` (odd whitespace, numbers of
   2^53 and above, leading zeros, wrong arity, invalid UTF-8, …) to `flowcheck`
   and to `test/ts-oracle.mts`, a reference oracle built from flow.ts's own
   `parseMicro`, `apply` and `canonical`.
2. **Random traces.** For each seed it runs
   `node scripts/gen-flow-traces.mts <dir> <count> <steps> <seed>`, feeds the
   first column of every trace to `flowcheck`, and requires each output line
   to match the second column byte for byte.

The script exits non-zero on the first mismatch and prints it.

Results so far:

- The default run compares 1000 traces (410,000 lines) plus 120 edge-case lines.
- A one-off run of `500 1000` on seeds 11 to 18 compared 4000 traces (4,040,000 lines).
- One 100,010-line trace also matched.

## Where flow.ts and SEMANTICS.md differ (Lean follows flow.ts)

1. **Huge numbers.** flow.ts reports `parse` for any field above
   `Number.MAX_SAFE_INTEGER` (2^53 − 1), even though SEMANTICS.md says
   "natural numbers". `apply` reproduces this with its first guard, using `MAXSAFE`.
2. **`demolish` scrap count.** flow.ts counts `new Set(queue ++ proc ++ out).size`,
   while SEMANTICS.md counts ‖queue‖ + ‖proc‖ + (out ? 1 : 0). Lean uses `dedup`
   like flow.ts. The two agree whenever `UniqueLocation` holds, so on every
   reachable state (`dedup_of_nodup`).
3. **`move` with a missing link target.** flow.ts would throw here
   (`station(f, l.to)!`), and SEMANTICS.md does not cover the case. Lean
   returns `nolink`. The branch cannot be reached from a state satisfying `Inv`
   (`Inv.link_target_exists`).
4. **Blank lines.** SEMANTICS.md says blank lines are ignored but does not
   define "blank". The oracle treats whitespace-only lines as blank, matching
   JavaScript `trim()`. flow.ts's `parseMicro` alone would return `parse` for them.
