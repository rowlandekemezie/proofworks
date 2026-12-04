---------------------------- MODULE MCLeaderboard ----------------------------
(***************************************************************************)
(* Safety model of Leaderboard.tla (constants in MCLeaderboard.cfg):       *)
(* three runs, three players, two scores, a board of size 2, so board      *)
(* truncation and the player-id tie-break both matter.                     *)
(***************************************************************************)
EXTENDS Leaderboard
=============================================================================
