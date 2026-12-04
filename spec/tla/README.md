# TLA+ specifications

The flow core from `SEMANTICS.md`, and the leaderboard server protocol, checked with TLC.

## Modules

| Module | What it is |
|---|---|
| `Flow.tla` | The flow state machine. Variables mirror the contract: `stations` (id -> record with `queue`/`proc` as sequences and `out` = `<<>>` or `<<item, port>>`), `links` (`<<from, port>>` -> to), `items` (id -> passed mask), `created`/`shipped`/`scrapped`, `shipLog` (sequence of `<<gate, passed>>`). There is one action per micro-step (`Build(s,k,c,n,v)`, `Demolish(s)`, `Link(a,p,b)`, ..., `Scrap(s,i)`). Each action lists the contract's guards as conjuncts in contract order, so `ENABLED` holds exactly when every guard passes. `StepFail(op, args)` names the first failing guard. Bitmasks are naturals 0..31, and AND/OR are computed arithmetically. Also defines `TypeOK`, the 7 invariants, `Inv` (their conjunction), and one extra invariant, `LinkPorts`. |
| `FlowTrace.tla` (+ `.cfg`) | Trace validation of TypeScript kernel traces (see below). |
| `MCPipeline.tla` | A fixed factory built in `Init`: intake -> dev -> check(unit) -> deploy(gate=unit), with check fail -> dev and deploy reject -> dev. Only dynamic actions. |
| `MCGridlock.tla` | `MCPipeline` with every buffer at capacity 1. |
| `MCReconfig.tla` | Dynamic actions plus build/demolish/link/unlink/setcap/setslots/setparam over a small domain. |
| `Leaderboard.tla` | The Durable Object leaderboard protocol: lossy, duplicating, reordering network; client retries; idempotent single-threaded handler; top-K board. **Ties are broken by player id (lower id ranks higher)**, so the board depends only on `best`. |
| `MCLeaderboard.tla`, `MCLeaderboardLive.tla` | Safety and liveness models of `Leaderboard.tla`. |

## Configurations and expected results

`scripts/tlc.sh` runs every configuration and checks the expected outcome. It exits non-zero otherwise.

| Config | Checks | Expected | Size (4 cores) |
|---|---|---|---|
| `MCPipeline.cfg` | `TypeOK` and the 7 invariants, `LinkPorts`, no deadlock (the run ends in a `Terminated` stutter), and liveness under WF on every dynamic action plus **SF on check finish-with-pass**: `EveryItemShips` (each created item eventually ships) and `AllShipped`. MaxItems=4, dev cap 4, check cap 2, deploy cap 1. | pass | 8.6k states, ~7 s |
| `MCGridlock.cfg` | Same factory, all caps 1, MaxItems=6. | **deadlock** (expected: "your factory can gridlock") | shortest counterexample: 28 states |
| `MCReconfig.cfg` | All invariants under any edit at any time. Ids 0..2 with a kind menu (#0 intake, #1 dev/discard, #2 check/deploy), caps {0,1}, slots {0,1}, params {1,2}, MaxItems=2. | pass | 2.04M states, ~70 s |
| `MCLeaderboard.cfg` | Idempotency (`DuplicateIsNoop`, `Idempotent`), `BestIsMax`, `BoardSorted`, `BoardSize`, `BoardIsTopK`, `AckedStored` (no lost acks), `RepliesTruthful`, `StoredFromClients`, `StoreImmutable`. 3 runs, 3 players, 2 scores, K=2. | pass | 297k states, ~7 s |
| `MCLeaderboardLive.cfg` | The same, plus `EveryRunAcked` (every submitted run is eventually acked). 2 runs, 2 players, K=1. With 3 runs it also passes, in ~70 s. | pass | 1.9k states, ~2 s |

The fairness assumptions are needed. With WF instead of SF on check-pass, TLC finds an item that fails its check forever. With WF instead of SF on request delivery, or with no retry fairness, TLC finds a run that is never acked.

## Trace validation

```sh
node scripts/gen-flow-traces.mts /tmp/traces 50 300 1
scripts/check-traces.sh /tmp/traces            # or individual files; exit 0 iff all accepted
```

1. `scripts/trace2tla.mjs convert` parses each `<micro>\t<result>` line and generates `TraceData.tla` in a temp dir.
   - Micro-steps use flow.ts's grammar. A line that does not parse becomes op `"parse"`.
   - Each `ok` state is parsed from its canonical text, keeping its structure. It must re-render byte-identically.
   - The state is encoded as `<<C, S, X, stations, links, items, shipLog>>`. Every section is a sequence in the recorded order:
     - station: `<<id, kind, cap, slots, param, queue, proc, out>>`
     - link: `<<from, port, to>>`
     - item: `<<id, passed>>`
     - ship log entry: `<<gate, passed>>`
   - Equal sub-values are shared as definitions. This shares text only: each name denotes exactly the recorded value.
2. TLC runs `FlowTrace.tla`. `Init` picks a trace index, so all traces are checked in one run. Inputs over 30000 steps are split into batches, one TLC run each.
3. For each step:
   - **ok line:** the step is accepted iff `Step(op, args)` is enabled, `StepFail = "ok"`, the recorded sections are strictly sorted (canonical order), the spec successor's sections equal the recorded ones as sets, and the successor satisfies `Inv`. Sorted plus equal as sets means the sequences are equal, which means the canonical texts are equal.
   - **err g line:** the step is accepted iff the action is *not* enabled and `StepFail = g`. This also checks guard order.
4. A rejected step prints the trace file, step and line. It also prints the recorded state next to the spec's successor in canonical form, and the reason.

50 traces × 300 steps take about 5 s. 200 × 500 take about 26 s.

## Running TLC by hand

```sh
cd spec/tla
java -XX:+UseParallelGC -cp /opt/tla/tla2tools.jar tlc2.TLC -workers auto \
  -noGenerateSpecTE -metadir /tmp/tlc-states -config MCPipeline.cfg MCPipeline.tla
```

Use `-metadir` outside the repository and `-noGenerateSpecTE`, so that nothing is written into `spec/tla`.
