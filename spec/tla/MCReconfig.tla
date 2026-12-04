----------------------------- MODULE MCReconfig -----------------------------
(***************************************************************************)
(* Kernel dynamics interleaved with arbitrary player reconfiguration       *)
(* (build / demolish / link / unlink / setcap / setslots / setparam) over  *)
(* a small domain of station ids, kinds, caps, slots and params, starting  *)
(* from the empty flow.  Checks that every invariant survives any edit at  *)
(* any moment, e.g. demolishing a station that holds items, unlinking an   *)
(* output that waits to move, or changing a gate while an item is inside.  *)
(*                                                                         *)
(* To keep the state space small each id has a menu of kinds (KindsAt):   *)
(* the topology shapes stay the same, only the combinations shrink.        *)
(***************************************************************************)
EXTENDS Flow, TLC

CONSTANTS
    KindsAt,        \* [station id -> kinds the player may build there]
    Caps,           \* queue capacities for build / setcap
    SlotCounts,     \* slot counts for build / setslots
    Params,         \* params for build / setparam (invalid ones are refused by the guards)
    MaxItems        \* bound on created items

Ids == DOMAIN KindsAt

ReconfigInit == Init

ReconfigAll ==
    \/ DynamicNext(MaxItems)
    \/ ReconfigNext(Ids, KindsAt, Caps, SlotCounts, Params)

\* Menus used by MCReconfig.cfg.
Menu3 == (0 :> {KIntake}) @@ (1 :> {KDev, KDiscard}) @@ (2 :> {KCheck, KDeploy})

=============================================================================
