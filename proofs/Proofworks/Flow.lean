/-!
# The Proofworks flow core

A Lean 4 model of the flow state machine of `SEMANTICS.md`, mirroring the
TypeScript reference implementation `packages/kernel/src/flow.ts` step by step:
the same guards in the same order, and the same list orderings

* stations are kept sorted by id (insertion after every smaller-or-equal id,
  which is what a stable sort of `stations ++ [new]` does on a sorted list),
* links are kept sorted by `(from, port)` (likewise),
* items are kept sorted by id (`create` appends the fresh id `created`),
* "remove from proc" removes the first occurrence and keeps the order of the
  rest (`List.erase`, like `without` in flow.ts),
* `move` appends to the end of the target queue, `start` appends to the end
  of `proc`, `ship` appends to the end of `shipLog`.

Station kinds, ports and verification bits are plain natural numbers, exactly
as in the TypeScript code and in the canonical text form:

* kinds: `0 intake`, `1 spec`, `2 dev`, `3 check`, `4 deploy`, `5 discard`;
* bits:  `1 unit`, `2 property`, `4 model`, `8 proof`, `16 review`.

Lookups (`station?`, `linkAt?`, `passedOf`) use `List.find?`. flow.ts uses a
binary search for `station` and `passedOf`; both agree on lists that are
strictly sorted by id, which every reachable state is (see `Invariants.lean`,
`Aux.stationsSorted` / `Aux.itemsSorted`).
-/

namespace Proofworks

/-- `MAXCAP` of SEMANTICS.md. -/
def MAXCAP : Nat := 64
/-- `MAXSLOTS` of SEMANTICS.md. -/
def MAXSLOTS : Nat := 16
/-- `MAXPARAM` of SEMANTICS.md. -/
def MAXPARAM : Nat := 31
/-- `Number.MAX_SAFE_INTEGER = 2^53 - 1`. flow.ts rejects every micro-step with
a field above it with guard `parse` (`microNats(m).every(isNat)`), so we do too. -/
def MAXSAFE : Nat := 9007199254740991

/-- A station. `out` is `none` or `some (item, port)`. -/
structure Station where
  id : Nat
  kind : Nat
  cap : Nat
  slots : Nat
  param : Nat
  queue : List Nat
  proc : List Nat
  out : Option (Nat × Nat)
  deriving Repr, DecidableEq, Inhabited

/-- A link `from/port>to`. (`from` is a Lean keyword, hence `src`/`dst`.) -/
structure Link where
  src : Nat
  port : Nat
  dst : Nat
  deriving Repr, DecidableEq, Inhabited

/-- A work item and the bitmask of verifications it passed since its code last changed. -/
structure Item where
  id : Nat
  passed : Nat
  deriving Repr, DecidableEq, Inhabited

/-- The flow state. -/
structure Flow where
  stations : List Station
  links : List Link
  items : List Item
  created : Nat
  shipped : Nat
  scrapped : Nat
  /-- `(gate, passed)` per shipped item, in ship order. -/
  shipLog : List (Nat × Nat)
  deriving Repr, DecidableEq, Inhabited

/-- The empty flow `C0 S0 X0 | _ | _ | _ | _`. -/
def Flow.empty : Flow :=
  { stations := [], links := [], items := [], created := 0, shipped := 0, scrapped := 0, shipLog := [] }

/-- The 14 micro-steps. -/
inductive Micro where
  | build (s kind cap slots param : Nat)
  | demolish (s : Nat)
  | link (a p b : Nat)
  | unlink (a p : Nat)
  | setcap (s cap : Nat)
  | setslots (s n : Nat)
  | setparam (s v : Nat)
  | create (s : Nat)
  | move (s : Nat)
  | start (s : Nat)
  | finish (s i p : Nat)
  | ship (s i : Nat)
  | reject (s i : Nat)
  | scrap (s i : Nat)
  deriving Repr, DecidableEq, Inhabited

/-- The numeric fields of a micro-step, in textual order (`microNats` in flow.ts). -/
def Micro.nats : Micro → List Nat
  | .build s k c n p => [s, k, c, n, p]
  | .demolish s | .create s | .move s | .start s => [s]
  | .link a p b => [a, p, b]
  | .unlink a p => [a, p]
  | .setcap s c | .setslots s c | .setparam s c => [s, c]
  | .finish s i p => [s, i, p]
  | .ship s i | .reject s i | .scrap s i => [s, i]

/-- Guard (error) names, as in SEMANTICS.md / flow.ts. -/
inductive Guard where
  | parse | «exists» | kind | cap | slots | param | nostation | self | port | noout
  | portkind | sink | taken | nolink | shrink | busy | empty | full | noitem | gate
  deriving Repr, DecidableEq, Inhabited

/-- The error name printed by the oracle. -/
def Guard.name : Guard → String
  | .parse => "parse" | .exists => "exists" | .kind => "kind" | .cap => "cap"
  | .slots => "slots" | .param => "param" | .nostation => "nostation" | .self => "self"
  | .port => "port" | .noout => "noout" | .portkind => "portkind" | .sink => "sink"
  | .taken => "taken" | .nolink => "nolink" | .shrink => "shrink" | .busy => "busy"
  | .empty => "empty" | .full => "full" | .noitem => "noitem" | .gate => "gate"

/-! ## Helpers (mirroring the helpers of flow.ts) -/

/-- The item ids held by `out`. -/
def outIds : Option (Nat × Nat) → List Nat
  | none => []
  | some (i, _) => [i]

/-- Every item id a station holds: queue, then proc, then out. -/
def Station.located (st : Station) : List Nat := st.queue ++ st.proc ++ outIds st.out

/-- `station(f, id)`. -/
def Flow.station? (f : Flow) (id : Nat) : Option Station := f.stations.find? (fun x => x.id == id)

/-- `linkAt(f, from, port)`. -/
def Flow.linkAt? (f : Flow) (src port : Nat) : Option Link :=
  f.links.find? (fun l => l.src == src && l.port == port)

/-- `passedOf(f, item)`: the item's `passed`, or 0 if it is not there. -/
def Flow.passedOf (f : Flow) (i : Nat) : Nat :=
  match f.items.find? (fun it => it.id == i) with
  | some it => it.passed
  | none => 0

/-- `paramOk(kind, param)`: a check grants exactly one bit, the others take `0..31`. -/
def paramOk (kind param : Nat) : Bool :=
  if kind = 3 then param = 1 || param = 2 || param = 4 || param = 8 || param = 16
  else param ≤ MAXPARAM

/-- `replaceStation(f, s)`: replace every station with id `s.id` by `s`. -/
def replaceStation (ss : List Station) (s : Station) : List Station :=
  ss.map (fun x => if x.id = s.id then s else x)

/-- `setPassed(items, id, passed)`. -/
def setPassed (items : List Item) (id passed : Nat) : List Item :=
  items.map (fun it => if it.id = id then { id := id, passed := passed } else it)

/-- `[...stations, s].sort(byId)` on a sorted list: insert after every id `≤ s.id`. -/
def insertStation (s : Station) : List Station → List Station
  | [] => [s]
  | x :: xs => if s.id < x.id then s :: x :: xs else x :: insertStation s xs

/-- Strict lexicographic order on `(from, port)`. -/
def Link.lt (a b : Link) : Prop := a.src < b.src ∨ (a.src = b.src ∧ a.port < b.port)

instance (a b : Link) : Decidable (Link.lt a b) := by unfold Link.lt; exact inferInstance

/-- `[...links, l].sort(byFromPort)` on a sorted list: insert after every key `≤ (l.from, l.port)`. -/
def insertLink (l : Link) : List Link → List Link
  | [] => [l]
  | x :: xs => if Link.lt l x then l :: x :: xs else x :: insertLink l xs

/-- Remove duplicates (the `new Set(...)` of `demolish`; only membership and size matter). -/
def dedup : List Nat → List Nat
  | [] => []
  | x :: xs => if x ∈ xs then dedup xs else x :: dedup xs

/-- The station update of `move` (flow.ts maps every station `x` like this):
the source loses its `out`, the target's queue gets `item` appended. -/
def moveStation (sid tid item : Nat) (x : Station) : Station :=
  if x.id = sid then { x with out := none }
  else if x.id = tid then { x with queue := x.queue ++ [item] }
  else x

/-! ## The micro-steps -/

section steps
variable (f : Flow)

def stepBuild (s k cap slots param : Nat) : Except Guard Flow :=
  if (f.station? s).isSome then .error .exists
  else if k > 5 then .error .kind
  else if cap > MAXCAP then .error .cap
  else if slots > MAXSLOTS then .error .slots
  else if !paramOk k param then .error .param
  else
    let st : Station :=
      { id := s, kind := k, cap := cap, slots := slots, param := param, queue := [], proc := [], out := none }
    .ok { f with stations := insertStation st f.stations }

def stepDemolish (s : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    let gone := dedup st.located
    .ok { f with
      stations := f.stations.filter (fun x => x.id != s)
      links := f.links.filter (fun l => l.src != s && l.dst != s)
      items := f.items.filter (fun it => !(gone.contains it.id))
      scrapped := f.scrapped + gone.length }

def stepLink (a p b : Nat) : Except Guard Flow :=
  match f.station? a, f.station? b with
  | some sa, some sb =>
    if a = b then .error .self
    else if p > 1 then .error .port
    else if sa.kind = 5 ∨ (sa.kind = 4 ∧ p = 0) then .error .noout
    else if p = 1 ∧ sa.kind ≠ 3 ∧ sa.kind ≠ 4 then .error .portkind
    else if sb.kind = 0 then .error .sink
    else if (f.linkAt? a p).isSome then .error .taken
    else .ok { f with links := insertLink { src := a, port := p, dst := b } f.links }
  | _, _ => .error .nostation

def stepUnlink (a p : Nat) : Except Guard Flow :=
  if (f.linkAt? a p).isNone then .error .nolink
  else .ok { f with links := f.links.filter (fun l => !(l.src == a && l.port == p)) }

def stepSetcap (s c : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if c > MAXCAP then .error .cap
    else if c < st.queue.length then .error .shrink
    else .ok { f with stations := replaceStation f.stations { st with cap := c } }

def stepSetslots (s n : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if n > MAXSLOTS then .error .slots
    else if n < st.proc.length then .error .shrink
    else .ok { f with stations := replaceStation f.stations { st with slots := n } }

def stepSetparam (s v : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if !paramOk st.kind v then .error .param
    else .ok { f with stations := replaceStation f.stations { st with param := v } }

def stepCreate (s : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if st.kind ≠ 0 then .error .kind
    else if st.out.isSome then .error .busy
    else
      .ok { f with
        stations := replaceStation f.stations { st with out := some (f.created, 0) }
        items := f.items ++ [{ id := f.created, passed := 0 }]
        created := f.created + 1 }

def stepMove (s : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    match st.out with
    | none => .error .empty
    | some (item, port) =>
      match f.linkAt? s port with
      | none => .error .nolink
      | some l =>
        match f.station? l.dst with
        -- Unreachable on every state satisfying `Inv` (link integrity); flow.ts
        -- would throw here (`station(f, l.to)!`). We answer `nolink`.
        | none => .error .nolink
        | some t =>
          if t.queue.length ≥ t.cap then .error .full
          else .ok { f with stations := f.stations.map (moveStation st.id t.id item) }

def stepStart (s : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if st.kind = 0 then .error .kind
    else
      match st.queue with
      | [] => .error .empty
      | hd :: tl =>
        if st.proc.length ≥ st.slots then .error .busy
        else .ok { f with stations := replaceStation f.stations { st with queue := tl, proc := st.proc ++ [hd] } }

/-- The new `passed` of an item finishing at `st` on port `p` (flow.ts `finish`). -/
def finishPassed (st : Station) (p before : Nat) : Nat :=
  if st.kind = 2 then 0 else if st.kind = 3 ∧ p = 0 then Nat.lor before st.param else before

/-- `items` after `finish` (flow.ts: `passed === before ? f.items : setPassed(f.items, i, passed)`). -/
def finishItems (items : List Item) (i before passed : Nat) : List Item :=
  if passed = before then items else setPassed items i passed

def stepFinish (s i p : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if st.kind = 0 ∨ st.kind = 4 ∨ st.kind = 5 then .error .kind
    else if i ∉ st.proc then .error .noitem
    else if p > 1 ∨ (p = 1 ∧ st.kind ≠ 3) then .error .port
    else if st.out.isSome then .error .busy
    else
      .ok { f with
        stations := replaceStation f.stations { st with proc := st.proc.erase i, out := some (i, p) }
        items := finishItems f.items i (f.passedOf i) (finishPassed st p (f.passedOf i)) }

def stepShip (s i : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if st.kind ≠ 4 then .error .kind
    else if i ∉ st.proc then .error .noitem
    else
      let passed := f.passedOf i
      if Nat.land st.param passed ≠ st.param then .error .gate
      else
        .ok { f with
          stations := replaceStation f.stations { st with proc := st.proc.erase i }
          items := f.items.filter (fun it => it.id != i)
          shipped := f.shipped + 1
          shipLog := f.shipLog ++ [(st.param, passed)] }

def stepReject (s i : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if st.kind ≠ 4 then .error .kind
    else if i ∉ st.proc then .error .noitem
    else if Nat.land st.param (f.passedOf i) = st.param then .error .gate
    else if st.out.isSome then .error .busy
    else .ok { f with stations := replaceStation f.stations { st with proc := st.proc.erase i, out := some (i, 1) } }

def stepScrap (s i : Nat) : Except Guard Flow :=
  match f.station? s with
  | none => .error .nostation
  | some st =>
    if st.kind ≠ 5 then .error .kind
    else if i ∉ st.proc then .error .noitem
    else
      .ok { f with
        stations := replaceStation f.stations { st with proc := st.proc.erase i }
        items := f.items.filter (fun it => it.id != i)
        scrapped := f.scrapped + 1 }

end steps

/-- Apply one micro-step (flow.ts `apply`). Total and pure; the first failing
guard, in the order of SEMANTICS.md, is the error. -/
def apply (f : Flow) (m : Micro) : Except Guard Flow :=
  if m.nats.any (fun n => n > MAXSAFE) then .error .parse
  else
    match m with
    | .build s k cap slots param => stepBuild f s k cap slots param
    | .demolish s => stepDemolish f s
    | .link a p b => stepLink f a p b
    | .unlink a p => stepUnlink f a p
    | .setcap s c => stepSetcap f s c
    | .setslots s n => stepSetslots f s n
    | .setparam s v => stepSetparam f s v
    | .create s => stepCreate f s
    | .move s => stepMove f s
    | .start s => stepStart f s
    | .finish s i p => stepFinish f s i p
    | .ship s i => stepShip f s i
    | .reject s i => stepReject f s i
    | .scrap s i => stepScrap f s i

/-- One oracle step: apply `m`, and keep the old state if a guard fails. -/
def step (f : Flow) (m : Micro) : Flow :=
  match apply f m with
  | .ok f' => f'
  | .error _ => f

/-- Fold micro-steps from the empty flow, skipping failed steps (as the oracle does). -/
def run (ms : List Micro) : Flow := ms.foldl step Flow.empty

end Proofworks
