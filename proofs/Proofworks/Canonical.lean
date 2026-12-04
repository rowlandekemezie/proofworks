import Proofworks.Flow

/-!
# Canonical text form, micro-step parser, and the oracle's line handler

* `canonical` prints the canonical text form of SEMANTICS.md (byte-identical
  with `canonical` in flow.ts). It appends into one `String` buffer, so it is
  linear in the size of the output.
* `parseMicro` mirrors `parseMicro` in flow.ts: `line.trim().split(/\s+/)`,
  every argument token must match `/^\d+$/` (ASCII digits), and the arity must
  match the operation; anything else is `none` (error `parse`). Whitespace is
  JavaScript's `\s` / `String.prototype.trim` set.
* `respond` is what `flowcheck` does with one input line; it calls the very
  same `apply` that `Invariants.lean` proves things about.
-/

namespace Proofworks

/-! ## Canonical text form -/

/-- Append the decimal digits of `n`. -/
def pushNat (s : String) (n : Nat) : String :=
  if n < 10 then s.push (Char.ofNat (48 + n))
  else (pushNat s (n / 10)).push (Char.ofNat (48 + n % 10))
termination_by n
decreasing_by omega

/-- Append `xs` joined by `.` (or `_` if empty). -/
def pushIds (s : String) : List Nat → String
  | [] => s.push '_'
  | x :: xs => xs.foldl (fun acc y => pushNat (acc.push '.') y) (pushNat s x)

/-- Append a section: entries joined by a single space (or `_` if empty). -/
def pushSection {α : Type} (g : String → α → String) (s : String) : List α → String
  | [] => s.push '_'
  | x :: xs => xs.foldl (fun acc y => g (acc.push ' ') y) (g s x)

/-- `#id:kind:cap:slots:param:queue:proc:out`. -/
def pushStation (s : String) (st : Station) : String :=
  let s := pushNat (s.push '#') st.id
  let s := pushNat (s.push ':') st.kind
  let s := pushNat (s.push ':') st.cap
  let s := pushNat (s.push ':') st.slots
  let s := pushNat (s.push ':') st.param
  let s := pushIds (s.push ':') st.queue
  let s := pushIds (s.push ':') st.proc
  let s := s.push ':'
  match st.out with
  | none => s.push '_'
  | some (i, p) => pushNat (pushNat s i |>.push '/') p

/-- `from/port>to`. -/
def pushLink (s : String) (l : Link) : String :=
  pushNat ((pushNat ((pushNat s l.src).push '/') l.port).push '>') l.dst

/-- `id/passed`. -/
def pushItem (s : String) (it : Item) : String :=
  pushNat ((pushNat s it.id).push '/') it.passed

/-- `gate/passed`. -/
def pushShip (s : String) (e : Nat × Nat) : String :=
  pushNat ((pushNat s e.1).push '/') e.2

/-- Append the canonical text form of `f` to `s`. -/
def pushCanonical (s : String) (f : Flow) : String :=
  let s := pushNat (s.push 'C') f.created
  let s := pushNat (s ++ " S") f.shipped
  let s := pushNat (s ++ " X") f.scrapped
  let s := pushSection pushStation (s ++ " | ") f.stations
  let s := pushSection pushLink (s ++ " | ") f.links
  let s := pushSection pushItem (s ++ " | ") f.items
  pushSection pushShip (s ++ " | ") f.shipLog

/-- Canonical text form of SEMANTICS.md:
`C<created> S<shipped> X<scrapped> | <stations> | <links> | <items> | <shiplog>`. -/
def canonical (f : Flow) : String := pushCanonical "" f

/-! ## Parsing micro-steps -/

/-- JavaScript whitespace (`\s`, and what `String.prototype.trim` removes):
WhiteSpace and LineTerminator of ECMA-262. -/
def isJsSpace (c : Char) : Bool :=
  let n := c.toNat
  (9 ≤ n && n ≤ 13) || n == 32 || n == 0xA0 || n == 0x1680 || (0x2000 ≤ n && n ≤ 0x200A) ||
  n == 0x2028 || n == 0x2029 || n == 0x202F || n == 0x205F || n == 0x3000 || n == 0xFEFF

/-- Maximal runs of non-whitespace characters (`line.trim().split(/\s+/)` on a non-blank line). -/
def splitWs (cs : List Char) : List (List Char) :=
  let step := fun (acc : List (List Char) × List Char) (c : Char) =>
    if isJsSpace c then
      (if acc.2.isEmpty then acc else (acc.2.reverse :: acc.1, []))
    else (acc.1, c :: acc.2)
  let (toks, cur) := cs.foldl step ([], [])
  (if cur.isEmpty then toks else cur.reverse :: toks).reverse

/-- A token matching `/^\d+$/` (ASCII digits only), as a natural number. -/
def parseNat? (cs : List Char) : Option Nat :=
  if cs.isEmpty then none
  else cs.foldl (fun acc c =>
    match acc with
    | none => none
    | some n => if '0' ≤ c && c ≤ '9' then some (10 * n + (c.toNat - 48)) else none) (some 0)

/-- `parseMicro` of flow.ts. -/
def parseMicro (line : String) : Option Micro :=
  match splitWs line.toList with
  | [] => none
  | op :: rest =>
    match rest.mapM parseNat? with
    | none => none
    | some ns =>
      match String.ofList op, ns with
      | "build", [a, b, c, d, e] => some (.build a b c d e)
      | "demolish", [a] => some (.demolish a)
      | "link", [a, b, c] => some (.link a b c)
      | "unlink", [a, b] => some (.unlink a b)
      | "setcap", [a, b] => some (.setcap a b)
      | "setslots", [a, b] => some (.setslots a b)
      | "setparam", [a, b] => some (.setparam a b)
      | "create", [a] => some (.create a)
      | "move", [a] => some (.move a)
      | "start", [a] => some (.start a)
      | "finish", [a, b, c] => some (.finish a b c)
      | "ship", [a, b] => some (.ship a b)
      | "reject", [a, b] => some (.reject a b)
      | "scrap", [a, b] => some (.scrap a b)
      | _, _ => none

/-- A line with nothing but whitespace (it produces no output). -/
def isBlank (line : String) : Bool := line.toList.all isJsSpace

/-! ## The oracle -/

/-- What the oracle does with one input line in state `f`: `none` for a blank
line (no output, state unchanged), otherwise the output line and the next state.
The next state is `step f m` for a parsed micro-step `m`, and `f` otherwise. -/
def respond (f : Flow) (line : String) : Option (String × Flow) :=
  if isBlank line then none
  else
    match parseMicro line with
    | none => some ("err parse", f)
    | some m =>
      match apply f m with
      | .ok f' => some (pushCanonical "ok " f', f')
      | .error g => some ("err " ++ g.name, f)

/-- The oracle state after a list of input lines. -/
def oracleState (f : Flow) : List String → Flow
  | [] => f
  | line :: rest =>
    match respond f line with
    | none => oracleState f rest
    | some (_, f') => oracleState f' rest

end Proofworks
