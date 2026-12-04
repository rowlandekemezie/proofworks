---------------------------- MODULE Leaderboard ----------------------------
(***************************************************************************)
(* The leaderboard server protocol.                                        *)
(*                                                                         *)
(* Clients submit finished runs (runId, player, score) to a Cloudflare     *)
(* Durable Object (DO).  The network may drop, duplicate and reorder       *)
(* requests and may drop responses; a client retries until it receives an *)
(* ack.  The DO is single-threaded: it handles one request at a time      *)
(* (one atomic Process step), with Handle as the request handler:          *)
(*   - runId already stored: reply with the stored result, change nothing; *)
(*   - otherwise store the run; if the player is new or score > best[p],   *)
(*     set best[p] := score and update the board; reply with the result.   *)
(* The stored result of a run is the player's best right after the run was *)
(* stored, so a retried submission gets exactly the first reply.           *)
(*                                                                         *)
(* Public board: the top K players by best score, as a sequence of         *)
(* <<player, best>>, best first.  TIES ARE BROKEN BY PLAYER ID (lower id   *)
(* ranks higher), which keeps the order a function of `best` alone, so it  *)
(* does not depend on the order in which the DO happened to see runs.      *)
(* The DO maintains the board incrementally (remove the player's entry,    *)
(* insert at its rank, truncate to K); BoardIsTopK checks that this agrees *)
(* with the declarative definition.                                        *)
(*                                                                         *)
(* Network model: in-flight requests and responses are sets.  Any element  *)
(* may be delivered next (reordering); delivering a request may leave it   *)
(* in flight (duplication); any element may be dropped.                    *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets, TLC

CONSTANTS
    RunIds,     \* run ids (client-generated, unique per run)
    Players,    \* player ids (naturals: ties are broken by id)
    Scores,     \* possible scores
    K           \* board size

ASSUME /\ RunIds \subseteq Nat /\ Players \subseteq Nat /\ Scores \subseteq Nat
       /\ K \in Nat \ {0}

Run   == [id : RunIds, player : Players, score : Scores]
Reply == [id : RunIds, best : Scores]

VARIABLES
    submitted,  \* SUBSET Run : runs clients have played and are submitting
    acked,      \* [run id -> result] : replies clients have received
    reqs,       \* SUBSET Run : requests in flight
    resps,      \* SUBSET Reply : responses in flight
    store,      \* DO : [run id -> [player, score, result]]
    best,       \* DO : [player -> best score]
    board       \* DO : Seq(<<player, best>>), the public top K

vars    == <<submitted, acked, reqs, resps, store, best, board>>
doVars  == <<store, best, board>>
DO      == [store |-> store, best |-> best, board |-> board]

EmptyFcn == [x \in {} |-> 0]
Upd(f, x, v) == [y \in DOMAIN f \cup {x} |-> IF y = x THEN v ELSE f[y]]
Range(sq) == {sq[j] : j \in DOMAIN sq}
Max(S) == CHOOSE x \in S : \A y \in S : y <= x

SubmittedIds == {r.id : r \in submitted}

(***************************************************************************)
(* The board.                                                              *)
(***************************************************************************)

\* Entry x = <<player, score>> ranks above entry y.
Better(x, y) == x[2] > y[2] \/ (x[2] = y[2] /\ x[1] < y[1])

\* Incremental update, as the DO implements it.
Without(b, p)   == SelectSeq(b, LAMBDA e : e[1] # p)
InsertAt(b, e)  == LET n == Cardinality({j \in DOMAIN b : Better(b[j], e)})
                   IN  SubSeq(b, 1, n) \o <<e>> \o SubSeq(b, n + 1, Len(b))
Truncate(b)     == IF Len(b) > K THEN SubSeq(b, 1, K) ELSE b
UpdateBoard(b, p, s) == Truncate(InsertAt(Without(b, p), <<p, s>>))

\* Declarative top K of a best-score function.
Rank(bst, p) == Cardinality({q \in DOMAIN bst : Better(<<q, bst[q]>>, <<p, bst[p]>>)})
TopK(bst)    == {<<p, bst[p]>> : p \in {q \in DOMAIN bst : Rank(bst, q) < K}}

(***************************************************************************)
(* The DO request handler: a pure function of the DO state and a request.  *)
(***************************************************************************)
Handle(d, m) ==
    IF m.id \in DOMAIN d.store
    THEN [state |-> d, reply |-> [id |-> m.id, best |-> d.store[m.id].result]]
    ELSE LET improved == m.player \notin DOMAIN d.best \/ m.score > d.best[m.player]
             nb       == IF improved THEN m.score ELSE d.best[m.player]
         IN  [state |->
                [store |-> Upd(d.store, m.id,
                                [player |-> m.player, score |-> m.score, result |-> nb]),
                 best  |-> IF improved THEN Upd(d.best, m.player, m.score) ELSE d.best,
                 board |-> IF improved THEN UpdateBoard(d.board, m.player, m.score)
                                       ELSE d.board],
              reply |-> [id |-> m.id, best |-> nb]]

(***************************************************************************)
(* Actions.                                                                *)
(***************************************************************************)
Init ==
    /\ submitted = {}
    /\ acked = EmptyFcn
    /\ reqs = {}
    /\ resps = {}
    /\ store = EmptyFcn
    /\ best = EmptyFcn
    /\ board = <<>>

\* A client finishes a run with a fresh id and sends it.
Submit(r) ==
    /\ r.id \notin SubmittedIds
    /\ submitted' = submitted \cup {r}
    /\ reqs' = reqs \cup {r}
    /\ UNCHANGED <<acked, resps, store, best, board>>

\* The client has no ack yet: send the run again.
Retry(r) ==
    /\ r \in submitted
    /\ r.id \notin DOMAIN acked
    /\ reqs' = reqs \cup {r}
    /\ UNCHANGED <<submitted, acked, resps, store, best, board>>

\* The DO handles request m; the network may keep a copy (duplication).
Process(m, keep) ==
    /\ m \in reqs
    /\ LET h == Handle(DO, m)
       IN  /\ store' = h.state.store
           /\ best'  = h.state.best
           /\ board' = h.state.board
           /\ resps' = resps \cup {h.reply}
    /\ reqs' = IF keep THEN reqs ELSE reqs \ {m}
    /\ UNCHANGED <<submitted, acked>>

DropRequest(m) ==
    /\ m \in reqs
    /\ reqs' = reqs \ {m}
    /\ UNCHANGED <<submitted, acked, resps, store, best, board>>

DropResponse(m) ==
    /\ m \in resps
    /\ resps' = resps \ {m}
    /\ UNCHANGED <<submitted, acked, reqs, store, best, board>>

\* The client receives a reply: the run is acked.
Receive(m) ==
    /\ m \in resps
    /\ acked' = IF m.id \in DOMAIN acked THEN acked ELSE Upd(acked, m.id, m.best)
    /\ resps' = resps \ {m}
    /\ UNCHANGED <<submitted, reqs, store, best, board>>

Next ==
    \/ \E r \in Run : Submit(r) \/ Retry(r)
    \/ \E m \in reqs : DropRequest(m) \/ \E keep \in BOOLEAN : Process(m, keep)
    \/ \E m \in resps : DropResponse(m) \/ Receive(m)

\* Fairness: clients keep retrying; a request (response) that is sent again
\* and again is eventually delivered (strong fairness: drops make delivery
\* only intermittently possible).
RetryRun(id)   == \E r \in Run : r.id = id /\ Retry(r)
ProcessRun(id) == \E m \in reqs : m.id = id /\ \E keep \in BOOLEAN : Process(m, keep)
ReceiveRun(id) == \E m \in resps : m.id = id /\ Receive(m)

Fairness ==
    \A id \in RunIds :
        /\ WF_vars(RetryRun(id))
        /\ SF_vars(ProcessRun(id))
        /\ SF_vars(ReceiveRun(id))

Spec == Init /\ [][Next]_vars /\ Fairness

(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)
TypeOK ==
    /\ submitted \subseteq Run
    /\ DOMAIN acked \subseteq RunIds /\ \A id \in DOMAIN acked : acked[id] \in Scores
    /\ reqs \subseteq Run
    /\ resps \subseteq Reply
    /\ DOMAIN store \subseteq RunIds
    /\ \A id \in DOMAIN store :
          store[id] \in [player : Players, score : Scores, result : Scores]
    /\ DOMAIN best \subseteq Players /\ \A p \in DOMAIN best : best[p] \in Scores
    /\ board \in Seq(Players \X Scores)

\* Idempotency: handling an already-stored run changes nothing and returns
\* the stored result; handling any submitted request twice in a row is the
\* same as handling it once (same state, same reply).
DuplicateIsNoop ==
    \A m \in submitted :
        m.id \in DOMAIN store =>
            Handle(DO, m) = [state |-> DO,
                             reply |-> [id |-> m.id, best |-> store[m.id].result]]
Idempotent ==
    \A m \in submitted :
        LET once == Handle(DO, m) IN Handle(once.state, m) = once

\* best[p] is the maximum score among p's stored runs (and only players with
\* stored runs have a best).
StoredScores(p) == {store[id].score : id \in {i \in DOMAIN store : store[i].player = p}}
BestIsMax ==
    /\ DOMAIN best = {store[id].player : id \in DOMAIN store}
    /\ \A p \in DOMAIN best : best[p] = Max(StoredScores(p))

\* The board is sorted, has at most K entries, and is exactly the top K.
BoardSorted == \A j \in 1..(Len(board) - 1) : Better(board[j], board[j + 1])
BoardSize   == Len(board) <= K
BoardIsTopK == Range(board) = TopK(best) /\ Len(board) = Cardinality(TopK(best))

\* No lost acks: every acked run is stored, with the result the client saw.
AckedStored ==
    \A id \in DOMAIN acked : id \in DOMAIN store /\ acked[id] = store[id].result

\* Replies in flight carry the stored result.
RepliesTruthful ==
    \A m \in resps : m.id \in DOMAIN store /\ m.best = store[m.id].result

\* Stored runs only come from real client submissions (same player, score).
StoredFromClients ==
    \A id \in DOMAIN store :
        [id |-> id, player |-> store[id].player, score |-> store[id].score] \in submitted

Inv ==
    /\ TypeOK
    /\ DuplicateIsNoop
    /\ Idempotent
    /\ BestIsMax
    /\ BoardSorted
    /\ BoardSize
    /\ BoardIsTopK
    /\ AckedStored
    /\ RepliesTruthful
    /\ StoredFromClients

\* Stored runs are never changed or forgotten.
StoreImmutable ==
    [][\A id \in DOMAIN store : id \in DOMAIN store' /\ store'[id] = store[id]]_vars

\* Liveness: every submitted run is eventually acked.
EveryRunAcked == \A id \in RunIds : (id \in SubmittedIds) ~> (id \in DOMAIN acked)

=============================================================================
