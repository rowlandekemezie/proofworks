----------------------------- MODULE MCGridlock -----------------------------
(***************************************************************************)
(* The MCPipeline factory with every buffer at capacity 1 and one slot at  *)
(* dev and check (constants in MCGridlock.cfg).  Six items can wedge the   *)
(* rework loop: dev's output waits for check's full queue while check's    *)
(* failed output waits for dev's full queue.                               *)
(*                                                                         *)
(* EXPECTED RESULT: TLC reports "Deadlock reached".  This is the lesson    *)
(* the game teaches ("your factory can gridlock"), not a spec bug.         *)
(* Breadth-first search makes the counterexample the shortest one: 27      *)
(* steps (6 creates and the moves/starts/finishes that fill the loop).     *)
(***************************************************************************)
EXTENDS MCPipeline
=============================================================================
