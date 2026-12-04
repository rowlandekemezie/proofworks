-------------------------------- MODULE Flow --------------------------------
(***************************************************************************)
(* The Proofworks flow core as a TLA+ state machine.                       *)
(*                                                                         *)
(* This module is the TLA+ rendering of SEMANTICS.md (the contract) and    *)
(* mirrors packages/kernel/src/flow.ts.  One action per micro-step; each   *)
(* action lists the contract's guards as conjuncts, in contract order, so  *)
(* ENABLED A(args) holds exactly when every guard passes.  StepFail names  *)
(* the first failing guard (the contract's error name); the trace checker  *)
(* (FlowTrace.tla) validates both against every recorded kernel step.      *)
(*                                                                         *)
(* Representation:                                                         *)
(*   stations : function  station id -> station record (sorted by id in   *)
(*              the canonical text form; a function has no order to keep)  *)
(*   links    : function  <<from, port>> -> to  ((from, port) unique)      *)
(*   items    : function  item id -> passed bitmask (0..31)                *)
(*   queue, proc : Seq of item ids (order matters);  out : <<>> | <<i, p>> *)
(*   shipLog  : Seq of <<gate, passed>> in ship order                      *)
(* Bitmasks over the five bits {1,2,4,8,16} are plain naturals in 0..31;   *)
(* AND / OR are computed arithmetically (BitAnd, BitOr).                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

\* ------------------------------------------------------------- constants

KIntake  == 0
KSpec    == 1
KDev     == 2
KCheck   == 3
KDeploy  == 4
KDiscard == 5
Kinds    == 0..5

MAXCAP   == 64
MAXSLOTS == 16
MAXPARAM == 31

CheckBits == {1, 2, 4, 8, 16}      \* unit, property, model, proof, review

NoOut == <<>>                       \* out = none;  otherwise out = <<item, port>>

EmptyFcn == [x \in {} |-> 0]

\* -------------------------------------------------------------- variables

VARIABLES
    stations,   \* [station id -> [kind, cap, slots, param, queue, proc, out]]
    links,      \* [<<from, port>> -> to]
    items,      \* [item id -> passed]
    created,    \* items ever created; also the next fresh item id
    shipped,
    scrapped,
    shipLog     \* Seq(<<gate, passed>>)

vars == <<stations, links, items, created, shipped, scrapped, shipLog>>

\* ---------------------------------------------------------------- helpers

Range(sq) == {sq[j] : j \in DOMAIN sq}

\* Remove the first occurrence of x, keeping the order of the others.
RemoveFirst(sq, x) ==
    LET j == CHOOSE j \in DOMAIN sq : sq[j] = x /\ \A m \in 1..(j - 1) : sq[m] # x
    IN  SubSeq(sq, 1, j - 1) \o SubSeq(sq, j + 1, Len(sq))

\* Extend / restrict a function.
Upd(f, x, v) == [y \in DOMAIN f \cup {x} |-> IF y = x THEN v ELSE f[y]]
Del(f, X)    == [y \in DOMAIN f \ X |-> f[y]]

\* Bit arithmetic on masks in 0..31.
Bit(n, b)    == (n \div b) % 2
BitAnd(m, n) ==   Bit(m, 1) * Bit(n, 1)
                + 2 * Bit(m, 2) * Bit(n, 2)
                + 4 * Bit(m, 4) * Bit(n, 4)
                + 8 * Bit(m, 8) * Bit(n, 8)
                + 16 * Bit(m, 16) * Bit(n, 16)
BitOr(m, n)  == m + n - BitAnd(m, n)

\* "param AND passed = param": the item holds every bit the gate demands.
GateOK(gate, passed) == BitAnd(gate, passed) = gate

\* `check` grants exactly one bit; every other kind takes any value 0..31.
ParamOK(k, v) == IF k = KCheck THEN v \in CheckBits ELSE v <= MAXPARAM

\* passed(i); like flow.ts's passedOf, 0 for an unknown item.
PassedOf(i) == IF i \in DOMAIN items THEN items[i] ELSE 0

St(s)      == stations[s]
IsSt(s)    == s \in DOMAIN stations
Kind(s)    == stations[s].kind
HasOut(s)  == stations[s].out # NoOut
ProcOf(s)  == IF IsSt(s) THEN Range(stations[s].proc) ELSE {}

NewStation(k, c, n, v) ==
    [kind |-> k, cap |-> c, slots |-> n, param |-> v,
     queue |-> <<>>, proc |-> <<>>, out |-> NoOut]

\* ------------------------------------------------------------ initial state

Init ==                                   \* the empty flow  C0 S0 X0 | _ | _ | _ | _
    /\ stations = EmptyFcn
    /\ links    = EmptyFcn
    /\ items    = EmptyFcn
    /\ created  = 0
    /\ shipped  = 0
    /\ scrapped = 0
    /\ shipLog  = <<>>

(***************************************************************************)
(* Micro-steps.  Each guard conjunct is annotated with the error name the  *)
(* contract reports when it is the first one to fail.  All arguments are   *)
(* naturals (a line that does not parse never reaches an action).          *)
(***************************************************************************)

\* build s k cap slots param
Build(s, k, c, n, v) ==
    /\ ~IsSt(s)                                   \* exists
    /\ k <= 5                                     \* kind
    /\ c <= MAXCAP                                \* cap
    /\ n <= MAXSLOTS                              \* slots
    /\ ParamOK(k, v)                              \* param
    /\ stations' = Upd(stations, s, NewStation(k, c, n, v))
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* demolish s : the station's items are scrapped, its links removed
Demolish(s) ==
    /\ IsSt(s)                                    \* nostation
    /\ LET r    == St(s)
           outs == IF r.out = NoOut THEN <<>> ELSE <<r.out[1]>>
           here == r.queue \o r.proc \o outs
       IN  /\ stations' = Del(stations, {s})
           /\ links'    = [pr \in {q \in DOMAIN links : q[1] # s /\ links[q] # s}
                              |-> links[pr]]
           /\ items'    = Del(items, Range(here))
           /\ scrapped' = scrapped + Len(here)
    /\ UNCHANGED <<created, shipped, shipLog>>

\* link a p b
Link(a, p, b) ==
    /\ IsSt(a) /\ IsSt(b)                                     \* nostation
    /\ a # b                                                  \* self
    /\ p <= 1                                                 \* port
    /\ ~(Kind(a) = KDiscard \/ (Kind(a) = KDeploy /\ p = 0))   \* noout
    /\ ~(p = 1 /\ Kind(a) \notin {KCheck, KDeploy})            \* portkind
    /\ Kind(b) # KIntake                                      \* sink
    /\ <<a, p>> \notin DOMAIN links                           \* taken
    /\ links' = Upd(links, <<a, p>>, b)
    /\ UNCHANGED <<stations, items, created, shipped, scrapped, shipLog>>

\* unlink a p
Unlink(a, p) ==
    /\ <<a, p>> \in DOMAIN links                              \* nolink
    /\ links' = Del(links, {<<a, p>>})
    /\ UNCHANGED <<stations, items, created, shipped, scrapped, shipLog>>

\* setcap s c
SetCap(s, c) ==
    /\ IsSt(s)                                    \* nostation
    /\ c <= MAXCAP                                \* cap
    /\ c >= Len(St(s).queue)                      \* shrink
    /\ stations' = [stations EXCEPT ![s].cap = c]
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* setslots s n
SetSlots(s, n) ==
    /\ IsSt(s)                                    \* nostation
    /\ n <= MAXSLOTS                              \* slots
    /\ n >= Len(St(s).proc)                       \* shrink
    /\ stations' = [stations EXCEPT ![s].slots = n]
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* setparam s v
SetParam(s, v) ==
    /\ IsSt(s)                                    \* nostation
    /\ ParamOK(Kind(s), v)                        \* param
    /\ stations' = [stations EXCEPT ![s].param = v]
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* create s : a fresh item appears on the intake's output
Create(s) ==
    /\ IsSt(s)                                    \* nostation
    /\ Kind(s) = KIntake                          \* kind
    /\ ~HasOut(s)                                 \* busy
    /\ items'    = Upd(items, created, 0)
    /\ stations' = [stations EXCEPT ![s].out = <<created, 0>>]
    /\ created'  = created + 1
    /\ UNCHANGED <<links, shipped, scrapped, shipLog>>

\* move s : the output item travels along link (s, out.port) into the target queue
Move(s) ==
    /\ IsSt(s)                                    \* nostation
    /\ HasOut(s)                                  \* empty
    /\ <<s, St(s).out[2]>> \in DOMAIN links       \* nolink
    /\ LET t == links[<<s, St(s).out[2]>>]
       IN  /\ Len(St(t).queue) < St(t).cap         \* full
           /\ stations' = [stations EXCEPT ![s].out   = NoOut,
                                           ![t].queue = Append(@, St(s).out[1])]
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* start s : head of queue enters processing
Start(s) ==
    /\ IsSt(s)                                    \* nostation
    /\ Kind(s) # KIntake                          \* kind
    /\ St(s).queue # <<>>                         \* empty
    /\ Len(St(s).proc) < St(s).slots              \* busy
    /\ stations' = [stations EXCEPT ![s].queue = Tail(@),
                                    ![s].proc  = Append(@, Head(St(s).queue))]
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* finish s i p : spec/dev/check put a processed item on output port p
Finish(s, i, p) ==
    /\ IsSt(s)                                            \* nostation
    /\ Kind(s) \notin {KIntake, KDeploy, KDiscard}        \* kind
    /\ i \in Range(St(s).proc)                            \* noitem
    /\ ~(p > 1 \/ (p = 1 /\ Kind(s) # KCheck))             \* port
    /\ ~HasOut(s)                                         \* busy
    /\ stations' = [stations EXCEPT ![s].proc = RemoveFirst(@, i),
                                    ![s].out  = <<i, p>>]
    /\ items' = CASE Kind(s) = KDev               -> [items EXCEPT ![i] = 0]
                  [] Kind(s) = KCheck /\ p = 0    -> [items EXCEPT ![i] = BitOr(@, St(s).param)]
                  [] OTHER                        -> items
    /\ UNCHANGED <<links, created, shipped, scrapped, shipLog>>

\* ship s i : a deploy ships an item that holds every gate bit
Ship(s, i) ==
    /\ IsSt(s)                                    \* nostation
    /\ Kind(s) = KDeploy                          \* kind
    /\ i \in Range(St(s).proc)                    \* noitem
    /\ GateOK(St(s).param, PassedOf(i))           \* gate
    /\ stations' = [stations EXCEPT ![s].proc = RemoveFirst(@, i)]
    /\ items'    = Del(items, {i})
    /\ shipped'  = shipped + 1
    /\ shipLog'  = Append(shipLog, <<St(s).param, PassedOf(i)>>)
    /\ UNCHANGED <<links, created, scrapped>>

\* reject s i : a deploy sends an item that misses a gate bit to port 1
Reject(s, i) ==
    /\ IsSt(s)                                    \* nostation
    /\ Kind(s) = KDeploy                          \* kind
    /\ i \in Range(St(s).proc)                    \* noitem
    /\ ~GateOK(St(s).param, PassedOf(i))          \* gate
    /\ ~HasOut(s)                                 \* busy
    /\ stations' = [stations EXCEPT ![s].proc = RemoveFirst(@, i),
                                    ![s].out  = <<i, 1>>]
    /\ UNCHANGED <<links, items, created, shipped, scrapped, shipLog>>

\* scrap s i : a discard destroys an item
Scrap(s, i) ==
    /\ IsSt(s)                                    \* nostation
    /\ Kind(s) = KDiscard                         \* kind
    /\ i \in Range(St(s).proc)                    \* noitem
    /\ stations' = [stations EXCEPT ![s].proc = RemoveFirst(@, i)]
    /\ items'    = Del(items, {i})
    /\ scrapped' = scrapped + 1
    /\ UNCHANGED <<links, created, shipped, shipLog>>

(***************************************************************************)
(* Micro-steps as data: op name (as in the text form) + argument tuple.    *)
(* Step(op, a) is the action; StepFail(op, a) is "ok" or the name of the   *)
(* first failing guard in contract order.  The trace checker requires      *)
(*   recorded ok      <=>  ENABLED Step(op, a)  /\  StepFail(op, a) = "ok"   *)
(*   recorded err g   <=> ~ENABLED Step(op, a)  /\  StepFail(op, a) = g      *)
(***************************************************************************)
Arity == [build |-> 5, demolish |-> 1, link |-> 3, unlink |-> 2, setcap |-> 2,
          setslots |-> 2, setparam |-> 2, create |-> 1, move |-> 1, start |-> 1,
          finish |-> 3, ship |-> 2, reject |-> 2, scrap |-> 2]

Step(op, a) ==
    \/ op = "build"    /\ Build(a[1], a[2], a[3], a[4], a[5])
    \/ op = "demolish" /\ Demolish(a[1])
    \/ op = "link"     /\ Link(a[1], a[2], a[3])
    \/ op = "unlink"   /\ Unlink(a[1], a[2])
    \/ op = "setcap"   /\ SetCap(a[1], a[2])
    \/ op = "setslots" /\ SetSlots(a[1], a[2])
    \/ op = "setparam" /\ SetParam(a[1], a[2])
    \/ op = "create"   /\ Create(a[1])
    \/ op = "move"     /\ Move(a[1])
    \/ op = "start"    /\ Start(a[1])
    \/ op = "finish"   /\ Finish(a[1], a[2], a[3])
    \/ op = "ship"     /\ Ship(a[1], a[2])
    \/ op = "reject"   /\ Reject(a[1], a[2])
    \/ op = "scrap"    /\ Scrap(a[1], a[2])

\* First failing guard, in contract order.
BuildFail(s, k, c, n, v) ==
    IF IsSt(s) THEN "exists"
    ELSE IF k > 5 THEN "kind"
    ELSE IF c > MAXCAP THEN "cap"
    ELSE IF n > MAXSLOTS THEN "slots"
    ELSE IF ~ParamOK(k, v) THEN "param"
    ELSE "ok"

LinkFail(a, p, b) ==
    IF ~IsSt(a) \/ ~IsSt(b) THEN "nostation"
    ELSE IF a = b THEN "self"
    ELSE IF p > 1 THEN "port"
    ELSE IF Kind(a) = KDiscard \/ (Kind(a) = KDeploy /\ p = 0) THEN "noout"
    ELSE IF p = 1 /\ Kind(a) \notin {KCheck, KDeploy} THEN "portkind"
    ELSE IF Kind(b) = KIntake THEN "sink"
    ELSE IF <<a, p>> \in DOMAIN links THEN "taken"
    ELSE "ok"

MoveFail(s) ==
    IF ~IsSt(s) THEN "nostation"
    ELSE IF ~HasOut(s) THEN "empty"
    ELSE IF <<s, St(s).out[2]>> \notin DOMAIN links THEN "nolink"
    ELSE IF Len(St(links[<<s, St(s).out[2]>>]).queue)
              >= St(links[<<s, St(s).out[2]>>]).cap THEN "full"
    ELSE "ok"

\* nostation · kind · noitem for the item steps (finish/ship/reject/scrap)
ItemFail(s, i, kindBad) ==
    IF ~IsSt(s) THEN "nostation"
    ELSE IF kindBad THEN "kind"
    ELSE IF i \notin Range(St(s).proc) THEN "noitem"
    ELSE "ok"

StepFail(op, a) ==
    CASE op = "build"    -> BuildFail(a[1], a[2], a[3], a[4], a[5])
      [] op = "demolish" -> IF ~IsSt(a[1]) THEN "nostation" ELSE "ok"
      [] op = "link"     -> LinkFail(a[1], a[2], a[3])
      [] op = "unlink"   -> IF <<a[1], a[2]>> \notin DOMAIN links THEN "nolink" ELSE "ok"
      [] op = "setcap"   ->
            IF ~IsSt(a[1]) THEN "nostation"
            ELSE IF a[2] > MAXCAP THEN "cap"
            ELSE IF a[2] < Len(St(a[1]).queue) THEN "shrink"
            ELSE "ok"
      [] op = "setslots" ->
            IF ~IsSt(a[1]) THEN "nostation"
            ELSE IF a[2] > MAXSLOTS THEN "slots"
            ELSE IF a[2] < Len(St(a[1]).proc) THEN "shrink"
            ELSE "ok"
      [] op = "setparam" ->
            IF ~IsSt(a[1]) THEN "nostation"
            ELSE IF ~ParamOK(Kind(a[1]), a[2]) THEN "param"
            ELSE "ok"
      [] op = "create"   ->
            IF ~IsSt(a[1]) THEN "nostation"
            ELSE IF Kind(a[1]) # KIntake THEN "kind"
            ELSE IF HasOut(a[1]) THEN "busy"
            ELSE "ok"
      [] op = "move"     -> MoveFail(a[1])
      [] op = "start"    ->
            IF ~IsSt(a[1]) THEN "nostation"
            ELSE IF Kind(a[1]) = KIntake THEN "kind"
            ELSE IF St(a[1]).queue = <<>> THEN "empty"
            ELSE IF Len(St(a[1]).proc) >= St(a[1]).slots THEN "busy"
            ELSE "ok"
      [] op = "finish"   ->
            LET f == ItemFail(a[1], a[2],
                         IsSt(a[1]) /\ Kind(a[1]) \in {KIntake, KDeploy, KDiscard})
            IN  IF f # "ok" THEN f
                ELSE IF a[3] > 1 \/ (a[3] = 1 /\ Kind(a[1]) # KCheck) THEN "port"
                ELSE IF HasOut(a[1]) THEN "busy"
                ELSE "ok"
      [] op = "ship"     ->
            LET f == ItemFail(a[1], a[2], IsSt(a[1]) /\ Kind(a[1]) # KDeploy)
            IN  IF f # "ok" THEN f
                ELSE IF ~GateOK(St(a[1]).param, PassedOf(a[2])) THEN "gate"
                ELSE "ok"
      [] op = "reject"   ->
            LET f == ItemFail(a[1], a[2], IsSt(a[1]) /\ Kind(a[1]) # KDeploy)
            IN  IF f # "ok" THEN f
                ELSE IF GateOK(St(a[1]).param, PassedOf(a[2])) THEN "gate"
                ELSE IF HasOut(a[1]) THEN "busy"
                ELSE "ok"
      [] op = "scrap"    -> ItemFail(a[1], a[2], IsSt(a[1]) /\ Kind(a[1]) # KDiscard)

(***************************************************************************)
(* Next-state relations used by the model-checking configurations.         *)
(* Item arguments range over the station's proc: for any other item the    *)
(* `noitem` guard fails, so nothing is lost.  Ports range over {0, 1} and  *)
(* kinds/caps/slots/params over the given (finite) domains for the same    *)
(* reason: out-of-range values only ever make a guard fail.                *)
(***************************************************************************)

\* Kernel dynamics: create (bounded by maxItems), move, start, finish, ship, reject, scrap.
DynamicNext(maxItems) ==
    \E s \in DOMAIN stations :
        \/ created < maxItems /\ Create(s)
        \/ Move(s)
        \/ Start(s)
        \/ \E i \in ProcOf(s) :
              \/ \E p \in {0, 1} : Finish(s, i, p)
              \/ Ship(s, i)
              \/ Reject(s, i)
              \/ Scrap(s, i)

\* Player reconfiguration over finite domains; KindsAt[s] is the set of kinds
\* the player may build at id s.
ReconfigNext(Ids, KindsAt, Caps, Slots, Params) ==
    \/ \E s \in Ids : \E k \in KindsAt[s], c \in Caps, n \in Slots, v \in Params :
          Build(s, k, c, n, v)
    \/ \E s \in Ids : Demolish(s)
    \/ \E a, b \in Ids, p \in {0, 1} : Link(a, p, b)
    \/ \E a \in Ids, p \in {0, 1} : Unlink(a, p)
    \/ \E s \in Ids, c \in Caps : SetCap(s, c)
    \/ \E s \in Ids, n \in Slots : SetSlots(s, n)
    \/ \E s \in Ids, v \in Params : SetParam(s, v)

(***************************************************************************)
(* Invariants (SEMANTICS.md, "Invariants").                                *)
(***************************************************************************)

IsNatSeq(q) == q \in Seq(Nat)

StationOK(r) ==
    /\ DOMAIN r = {"kind", "cap", "slots", "param", "queue", "proc", "out"}
    /\ r.kind \in Kinds
    /\ r.cap \in 0..MAXCAP
    /\ r.slots \in 0..MAXSLOTS
    /\ ParamOK(r.kind, r.param)
    /\ IsNatSeq(r.queue)
    /\ IsNatSeq(r.proc)
    /\ \/ r.out = NoOut
       \/ /\ IsNatSeq(r.out) /\ Len(r.out) = 2 /\ r.out[2] \in {0, 1}

TypeOK ==
    /\ \A s \in DOMAIN stations : s \in Nat /\ StationOK(stations[s])
    /\ \A pr \in DOMAIN links :
          /\ IsNatSeq(pr) /\ Len(pr) = 2 /\ pr[2] \in {0, 1}
          /\ links[pr] \in Nat
    /\ \A i \in DOMAIN items : i \in Nat /\ items[i] \in 0..MAXPARAM
    /\ created \in Nat /\ shipped \in Nat /\ scrapped \in Nat
    /\ shipLog \in Seq((0..MAXPARAM) \X (0..MAXPARAM))

\* 1. created = |items| + shipped + scrapped
Conservation == created = Cardinality(DOMAIN items) + shipped + scrapped

\* 2. |queue| <= cap and |proc| <= slots
Capacity ==
    \A s \in DOMAIN stations :
        /\ Len(St(s).queue) <= St(s).cap
        /\ Len(St(s).proc) <= St(s).slots

\* 3. the multiset of located ids (queues, procs, outs) equals the set of item ids
Located(s) == St(s).queue \o St(s).proc
                \o (IF St(s).out = NoOut THEN <<>> ELSE <<St(s).out[1]>>)
Positions == UNION {{<<s, j>> : j \in DOMAIN Located(s)} : s \in DOMAIN stations}
UniqueLocation ==
    /\ {Located(x[1])[x[2]] : x \in Positions} = DOMAIN items
    /\ Cardinality(Positions) = Cardinality(DOMAIN items)     \* hence no duplicates

\* 4. every item id is < created
FreshIds == \A i \in DOMAIN items : i < created

\* 5. every shipped item held its gate
ShipSafety == \A j \in DOMAIN shipLog : GateOK(shipLog[j][1], shipLog[j][2])

\* 6. only check and deploy stations use port 1
PortDiscipline ==
    \A s \in DOMAIN stations :
        (HasOut(s) /\ St(s).out[2] = 1) => Kind(s) \in {KCheck, KDeploy}

\* 7. links join two distinct existing stations and never feed an intake
LinkIntegrity ==
    \A pr \in DOMAIN links :
        /\ pr[1] \in DOMAIN stations
        /\ links[pr] \in DOMAIN stations
        /\ pr[1] # links[pr]
        /\ Kind(links[pr]) # KIntake

Inv ==
    /\ TypeOK
    /\ Conservation
    /\ Capacity
    /\ UniqueLocation
    /\ FreshIds
    /\ ShipSafety
    /\ PortDiscipline
    /\ LinkIntegrity

\* Not one of the contract's seven, but implied by the `link` guards, since a
\* station's kind never changes and demolish removes its links: nothing
\* leaves a discard, port 1 leaves only check/deploy, a deploy only port 1.
LinkPorts ==
    \A pr \in DOMAIN links :
        pr[1] \in DOMAIN stations =>
            /\ Kind(pr[1]) # KDiscard
            /\ pr[2] = 1 => Kind(pr[1]) \in {KCheck, KDeploy}
            /\ Kind(pr[1]) = KDeploy => pr[2] = 1

=============================================================================
