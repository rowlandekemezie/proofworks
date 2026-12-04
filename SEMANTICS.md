# Proofworks flow semantics (the contract)

This file is the single source of truth for the **flow core** of the game: how
work items move between stations. Three artifacts implement it and are checked
against each other:

| Artifact | Path | Role |
|---|---|---|
| TypeScript | `packages/kernel/src/flow.ts` | Runs in the browser and on the server |
| TLA+ | `spec/tla/Flow.tla` | Model-checked with TLC; validates recorded kernel traces |
| Lean 4 | `proofs/Proofworks/Flow.lean` | Invariants proved; compiled to the `flowcheck` oracle |

The game kernel (`kernel.ts`) never changes flow state directly. Each tick it
emits a list of **micro-steps** and applies them through `flow.apply`. So every
behaviour the player sees is a path through this state machine. Economy,
defects, incidents and scoring sit on top and are not part of this contract.

## State

```
Flow = {
  stations : list of Station, sorted by id, ids unique
  links    : list of Link, sorted by (from, port), (from, port) unique
  items    : list of (id, passed), sorted by id
  created  : Nat   -- items ever created; also the next fresh item id
  shipped  : Nat
  scrapped : Nat
  shipLog  : list of (gate, passed), in ship order
}
Station = { id, kind, cap, slots, param, queue : list Nat, proc : list Nat, out : none | (item, port) }
Link    = { from, port, to }
```

`kind` codes: `0 intake`, `1 spec`, `2 dev`, `3 check`, `4 deploy`, `5 discard`.

`param` holds:
- for `check`: the single verification bit it grants
  (`1 unit`, `2 property`, `4 model`, `8 proof`, `16 review`);
- for `deploy`: the **gate**, a mask of bits an item must hold to ship;
- for every other kind: an ignored value in `0..31`.

`passed` is the bitmask of verifications an item has passed **since its code
last changed**. Finishing at a `dev` station resets it to 0.

Limits: `MAXCAP = 64`, `MAXSLOTS = 16`, `MAXPARAM = 31`.

## Micro-steps

One per line, space separated, natural numbers only. Guards are checked **in
the order listed**; the first failing guard is the error name. A failed step
leaves the state unchanged.

| Step | Guards (in order) | Effect |
|---|---|---|
| `build s k cap slots param` | `exists` s already present · `kind` k>5 · `cap` cap>64 · `slots` slots>16 · `param` param>31, or k=3 and param∉{1,2,4,8,16} | insert station s (empty queue/proc, out none), keep sorted |
| `demolish s` | `nostation` | let n = ‖queue‖+‖proc‖+(out?1:0); remove those items from `items`; `scrapped += n`; remove station; remove every link with from=s or to=s |
| `link a p b` | `nostation` a or b absent · `self` a=b · `port` p>1 · `noout` kind(a)=discard, or kind(a)=deploy and p=0 · `portkind` p=1 and kind(a)∉{check,deploy} · `sink` kind(b)=intake · `taken` link (a,p) exists | insert link, keep sorted |
| `unlink a p` | `nolink` | remove link (a,p) |
| `setcap s c` | `nostation` · `cap` c>64 · `shrink` c<‖queue‖ | cap := c |
| `setslots s n` | `nostation` · `slots` n>16 · `shrink` n<‖proc‖ | slots := n |
| `setparam s v` | `nostation` · `param` (same rule as build, using s's kind) | param := v |
| `create s` | `nostation` · `kind` kind≠intake · `busy` out≠none | i := created; items += (i,0); out := (i,0); created += 1 |
| `move s` | `nostation` · `empty` out=none · `nolink` no link at (s, out.port) · `full` ‖queue(t)‖ ≥ cap(t) where t is the link target | append item to queue(t); out := none |
| `start s` | `nostation` · `kind` kind=intake · `empty` queue=[] · `busy` ‖proc‖ ≥ slots | pop head of queue, append to proc |
| `finish s i p` | `nostation` · `kind` kind∈{intake,deploy,discard} · `noitem` i∉proc · `port` p>1, or p=1 and kind≠check · `busy` out≠none | remove i from proc; out := (i,p); if kind=dev: passed(i) := 0; if kind=check and p=0: passed(i) := passed(i) OR param |
| `ship s i` | `nostation` · `kind` kind≠deploy · `noitem` i∉proc · `gate` (param AND passed(i)) ≠ param | remove i from proc and items; shipped += 1; shipLog += (param, passed(i)) |
| `reject s i` | `nostation` · `kind` kind≠deploy · `noitem` i∉proc · `gate` (param AND passed(i)) = param · `busy` out≠none | remove i from proc; out := (i,1) |
| `scrap s i` | `nostation` · `kind` kind≠discard · `noitem` i∉proc | remove i from proc and items; scrapped += 1 |

A line that does not parse is error `parse`. "Remove i from proc" keeps the
order of the other entries.

## Invariants

Every artifact states these and every reachable state satisfies them:

1. **Conservation**: `created = ‖items‖ + shipped + scrapped`.
2. **Capacity**: for every station, `‖queue‖ ≤ cap` and `‖proc‖ ≤ slots`.
3. **Unique location**: the multiset of item ids across all queues, procs and
   outs equals the set of ids in `items`, with no duplicates.
4. **Fresh ids**: every id in `items` is `< created`.
5. **Ship safety**: for every `(gate, passed)` in `shipLog`, `gate AND passed = gate`.
6. **Port discipline**: if `out = (i, 1)` then the station's kind is `check` or `deploy`.
7. **Link integrity**: every link's endpoints exist, `from ≠ to`, and the target is not an intake.

## Canonical text form

Used by the Lean oracle, the TLA+ trace converter and the TS differential tests.
Four ` | `-separated sections after the counters:

```
C<created> S<shipped> X<scrapped> | <stations> | <links> | <items> | <shiplog>
```

- station: `#id:kind:cap:slots:param:queue:proc:out`, where queue and proc are
  ids joined by `.` (or `_` if empty) and out is `item/port` (or `_`);
- link: `from/port>to`;
- item: `id/passed`;
- shiplog entry: `gate/passed`.

Entries in a section are joined by a single space. An empty section is `_`.
Example:

```
C3 S1 X0 | #0:0:4:1:0:_:_:2/0 #1:2:4:1:0:_:1:_ | 0/0>1 | 1/0 2/0 | 0/0
```

## Oracle protocol (`flowcheck`)

Reads micro-steps from stdin, one per line, starting from the empty flow
(`C0 S0 X0 | _ | _ | _ | _`). For every line it prints exactly one line:
`ok <canonical>` or `err <guard>`. Blank lines are ignored and produce no output.
