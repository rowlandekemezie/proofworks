----------------------------- MODULE MCPipeline -----------------------------
(***************************************************************************)
(* A fixed factory, built in Init, run by the kernel dynamics only:        *)
(*                                                                         *)
(*   #0 intake -> #1 dev -> #2 check(unit) -pass-> #3 deploy(gate = unit)  *)
(*                 ^  ^        | fail                  | reject            *)
(*                 |  +--------+                       |                   *)
(*                 +-----------------------------------+                   *)
(*                                                                         *)
(* Dev, check and deploy have one slot each.  Two configurations use it:  *)
(*   MCPipeline.cfg : the dev buffer can hold every item, so there is no   *)
(*                    gridlock; invariants, deadlock freedom, and (under   *)
(*                    fairness) every created item eventually ships.       *)
(*   MCGridlock.cfg : (via MCGridlock.tla) every buffer has capacity 1, so *)
(*                    the rework loop dev <-> check can gridlock: TLC      *)
(*                    reports a deadlock, as expected.                     *)
(***************************************************************************)
EXTENDS Flow, TLC

CONSTANTS
    MaxItems,       \* bound on created items
    DevCap,         \* queue capacities
    CheckCap,
    DeployCap

ASSUME MaxItems \in Nat /\ {DevCap, CheckCap, DeployCap} \subseteq 0..MAXCAP

IntakeId == 0
DevId    == 1
CheckId  == 2
DeployId == 3
StationIds == {IntakeId, DevId, CheckId, DeployId}
ItemIds    == 0..(MaxItems - 1)

PipelineInit ==
    /\ stations = (IntakeId :> NewStation(KIntake, 0, 0, 0))
                  @@ (DevId    :> NewStation(KDev,    DevCap,    1, 0))
                  @@ (CheckId  :> NewStation(KCheck,  CheckCap,  1, 1))   \* grants unit
                  @@ (DeployId :> NewStation(KDeploy, DeployCap, 1, 1))   \* gate = unit
    /\ links = (<<IntakeId, 0>> :> DevId)
               @@ (<<DevId, 0>>    :> CheckId)
               @@ (<<CheckId, 0>>  :> DeployId)     \* pass
               @@ (<<CheckId, 1>>  :> DevId)        \* fail: rework
               @@ (<<DeployId, 1>> :> DevId)        \* reject: rework
    /\ items = EmptyFcn
    /\ created = 0 /\ shipped = 0 /\ scrapped = 0
    /\ shipLog = <<>>

\* Every item has left the factory: stutter, so that only a gridlock is a deadlock.
Terminated ==
    /\ created = MaxItems
    /\ DOMAIN items = {}
    /\ UNCHANGED vars

PipelineNext == DynamicNext(MaxItems) \/ Terminated

(***************************************************************************)
(* Fairness: weak fairness on every dynamic action instance, strong        *)
(* fairness on "finish with pass" at the check, so an item cannot fail its *)
(* check forever while passing stays possible.                             *)
(***************************************************************************)
Fairness ==
    /\ WF_vars(created < MaxItems /\ Create(IntakeId))
    /\ \A s \in StationIds : WF_vars(Move(s))
    /\ \A s \in StationIds \ {IntakeId} : WF_vars(Start(s))
    /\ \A i \in ItemIds :
          /\ WF_vars(Finish(DevId, i, 0))
          /\ WF_vars(Finish(CheckId, i, 1))
          /\ SF_vars(Finish(CheckId, i, 0))
          /\ WF_vars(Ship(DeployId, i))
          /\ WF_vars(Reject(DeployId, i))

Spec == PipelineInit /\ [][PipelineNext]_vars /\ Fairness

\* No discard and no demolish here, so an item that leaves `items` has shipped.
NothingScrapped == scrapped = 0

Shipped(i) == i < created /\ i \notin DOMAIN items

\* Every created item eventually ships ...
EveryItemShips == \A i \in ItemIds : (i \in DOMAIN items) ~> Shipped(i)

\* ... and the factory drains: all MaxItems items get created and shipped.
AllShipped == <>[](shipped = MaxItems)

=============================================================================
