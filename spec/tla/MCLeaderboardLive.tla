-------------------------- MODULE MCLeaderboardLive --------------------------
(***************************************************************************)
(* Liveness model of Leaderboard.tla (constants in MCLeaderboardLive.cfg): *)
(* under the fairness in Spec (clients keep retrying; repeatedly sent      *)
(* requests/responses are eventually delivered) every submitted run is     *)
(* eventually acked, despite drops, duplicates and reordering.             *)
(* Two runs keep the liveness check fast; three runs also pass (~70 s).    *)
(***************************************************************************)
EXTENDS Leaderboard
=============================================================================
