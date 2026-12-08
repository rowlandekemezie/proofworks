# Proofworks

**A software factory game where the verification techniques are the upgrades.**

**Play free in your browser: [play.swfactory.org](https://play.swfactory.org)** · Part of [swfactory](https://swfactory.org), news and lessons on the software factory and harness engineering.

You lay out a delivery pipeline on a grid: intake → spec → dev → checks → deploy.
Features flow through it as items, defects hide inside them, and escaped bugs
turn into production incidents. Each contract raises the bar. To keep up you
unlock better checks, and every unlock is an interactive lesson that teaches the
real technique:

| Lesson | You learn | By doing |
|---|---|---|
| Example Tests | example-based testing and its blind spots | picking examples that expose a leap-year bug |
| Property Tests | generators, properties, shrinking | running fast-check live with two generators: one misses a run-length bug, the other finds it and shrinks it to `"aaaaaaaaaa"` |
| Interleavings | race conditions | scheduling two workers by hand into a lost update, then letting a model checker find it |
| Specifications | TLA+ invariants, safety vs liveness | choosing invariants and running an in-browser explicit-state checker on three designs |
| Proofs | Lean 4 tactics | proving propositional theorems in the *Forge*, a Lean 4 tactic subset whose accepted scripts are checked against the real Lean compiler |
| Flow | Little's law, WIP limits | reading your own factory's throughput, WIP and lead time |

There are six campaign contracts, a seeded **Daily Foundry** with a global
leaderboard, and a sandbox. Every leaderboard run can be replayed tick for tick.
The **Verify Factory** button model-checks *your* pipeline layout and plays back
any counterexample on the floor.

## The game is built the way it teaches

The game is held to the techniques it teaches. The same verification pyramid
runs on its own code:

```
               ┌───────────────────────────┐
               │ Lean 4: invariants proved │  proofs/
               ├───────────────────────────┤
               │ TLA+: TLC model checking  │  spec/tla/
               │   + kernel trace refinement│
               ├───────────────────────────┤
               │ fast-check properties     │  packages/*/test, test/
               │   (no unit tests)         │
               ├───────────────────────────┤
               │ explicit state, enforced  │  scripts/no-implicit-state.mts
               └───────────────────────────┘
```

### One semantics, three implementations

[`SEMANTICS.md`](SEMANTICS.md) defines the flow core: how items move between
stations through 14 micro-steps. It is implemented three times:

- **TypeScript** (`packages/kernel/src/flow.ts`) runs the game, in the browser and on the server.
- **TLA+** (`spec/tla/Flow.tla`). TLC checks the pipeline, reconfiguration and leaderboard models. It also confirms that a gridlocked layout really deadlocks, and it validates recorded kernel traces step by step.
- **Lean 4** (`proofs/Proofworks/`). It proves that every micro-step preserves seven invariants (conservation, capacity, unique location, fresh ids, ship safety, port discipline and link integrity), so they hold in every reachable state (`inv_reachable`). It also proves that the counters are monotone. The model compiles to `flowcheck`, an executable oracle that is itself proved to keep the invariant (`oracle_inv`). `#print axioms` shows no `sorry` and only Lean's standard axioms.

The three implementations are cross-checked against each other:

| Check | What it compares | Volume |
|---|---|---|
| `proofs/difftest.sh` | TS kernel vs the Lean `flowcheck` oracle, byte for byte | 200 traces × 400 steps × 5 seeds |
| `test/game-traces.prop.ts` | whole campaign games (bot) and arbitrary command sequences, checked against `flowcheck` on every guard and every state | ~16k micro-steps + 150 random games |
| `scripts/check-traces.sh` | random kernel traces accepted by `Flow.tla` under TLC | configurable (CI: 100 × 300) |
| `test/lean-prover.prop.ts` | proofs found by random search and accepted by the in-game Forge are compiled by real Lean | up to 400 proofs per run |

### Properties, not unit tests

Every test is a fast-check property over generated inputs. For example:

- **kernel**: arbitrary play never breaks an invariant; rejected commands are no-ops; same seed + commands gives the same game bit for bit; replays reproduce live play; the kernel changes flow state only through recorded micro-steps (refinement).
- **flow core**: every reachable state satisfies all seven invariants; `apply` is total on hostile input; nothing ships without the verification its gate demands.
- **lessons**: checkers accept the reference answers and reject arbitrary strings; the Forge is sound (everything it proves is a tautology); the race-condition lesson's model checker returns shortest counterexamples, and only the real fixes survive it.
- **server**: the leaderboard is idempotent per run id, best score = max, and the incremental board always equals a declarative top-K (the same rules as `Leaderboard.tla`); the router is total.
- **web**: any sequence of UI events keeps the app consistent, replays its own command log exactly, and survives a JSON round trip.
- **3D floor**: the floor point under a finger stays under it through pans, pinches and twists; no gesture sequence leaves the camera's limits; the fitted camera always shows the whole factory; between two ticks every item starts where it was and ends where it is; tapping a machine or port picks exactly that machine or port.

A mutation spot check: breaking one line of `flow.ts` (dev forgetting to reset an item's verification bits) is caught by both game-trace properties.

### No implicit state

- All client state, game and UI alike, lives in one XState v5 machine (`packages/web/src/machine.ts`). React components select from it and send events. `useState` is banned.
- The 3D camera is data too: a pose (target, yaw, pitch, distance) in the machine, changed only by `CAMERA` events. Projection, picking and every gesture are pure functions in `camera.ts`; `scene.ts` turns a snapshot into a scene description; the three.js adapter (`stage3d.ts`) only copies that onto meshes, so any frame can be redrawn from state.
- The kernel is pure: `step(state, command) → state`. Randomness is a seed carried in the state; time arrives as event data.
- Clocks, randomness, storage, timers and `fetch` are allowed only in named edge modules (`effects.ts`, `api.ts`, the verify Web Worker, the server entry). `pnpm lint:state` enforces this. It also bans module-level `let`/`var`.
- The server does not trust submitted scores. It re-simulates the replay with the same kernel, rejects any illegal command, and computes the score itself.

## Layout

```
SEMANTICS.md            the flow contract
packages/kernel         pure game: flow core, economy, scenarios, lessons, model checker, prover
packages/api            Effect Schema wire types shared by client and server
packages/web            Vite + React view, XState app machine, 3D floor (three.js) with a 2D canvas fallback
packages/server         Effect worker + Durable Object leaderboard (Alchemy), analytics proxy
proofs/                 Lean 4 model, proofs, flowcheck oracle, differential test
spec/tla/               TLA+ specs and TLC configurations
test/                   cross-language properties (TS ↔ Lean)
scripts/                lint, TLC runner, trace conversion, share card and icons
alchemy.run.ts          Cloudflare stack: Worker + Durable Object + static assets
```

## Running it

Requires Node 22+ and pnpm 10.

```sh
pnpm install
pnpm dev            # client only, http://localhost:5173 (leaderboard calls will fail)
pnpm dev:worker     # full stack in local workerd via `alchemy dev`, http://localhost:1337
```

`dev:worker` keeps Alchemy state on disk (`PROOFWORKS_LOCAL_STATE=1`), so it
needs no Cloudflare account. It serves the client build that existed when it
started; restart it after `pnpm build`.

## Verifying it

```sh
pnpm verify         # everything below, in order
pnpm lint:state     # no implicit state
pnpm typecheck
pnpm props          # fast-check properties: kernel, server, web
pnpm verify:lean    # lake build (proofs + axiom audit) and the TS↔Lean differential test
pnpm verify:formal  # whole-game traces vs flowcheck; Forge proofs vs real Lean
pnpm verify:tla     # TLC on every model; checks the expected outcomes

# kernel traces validated against Flow.tla
node scripts/gen-flow-traces.mts /tmp/traces 100 300 1
bash scripts/check-traces.sh /tmp/traces
```

You need Lean (`elan`, which installs the toolchain pinned in
`proofs/lean-toolchain`), and Java 21 with `tla2tools.jar`, located through
`TLA2TOOLS_JAR` (default `/opt/tla/tla2tools.jar`). Property tests honour
`PW_RUNS`, `PW_SEED` and `PW_LEAN_PROOFS`.

## Deploying to Cloudflare

The stack is declared in [`alchemy.run.ts`](alchemy.run.ts) with Alchemy v2:
one Worker serves the built client as static assets plus `/api/*`, and one
Durable Object per leaderboard handles submissions.

```sh
export CLOUDFLARE_API_TOKEN=...   # a token allowed to edit Workers
export CLOUDFLARE_ACCOUNT_ID=...
pnpm run deploy                   # `pnpm deploy` is a pnpm builtin, so use `run`
pnpm run deploy --stage prod      # a named stage
pnpm run deploy:prod              # the prod stage on play.swfactory.org
pnpm run destroy
```

`PW_DOMAIN` attaches a custom domain (its zone must be on the same Cloudflare
account); without it the game is served from `workers.dev` only, and that copy
is marked `noindex`.

Instead of a token you can sign in once with `alchemy profile edit --add Cloudflare`
(OAuth device login). Deploy state lives in a state-store Worker on your account,
so deploys from any machine or from CI share it.

CI (`.github/workflows/verify.yml`) runs every check above. On pushes to `main`
it then deploys the `prod` stage, using the repository secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable
`PW_DOMAIN=play.swfactory.org`. Until both secrets are set, the deploy job is
skipped and the run says why.

### Analytics

On `play.swfactory.org` only, the game loads [PostHog](https://posthog.com)
once the page is idle and sends events through its own origin at `/ph`
(`packages/server/src/posthog.ts`). It sets no cookies, and the session ends
with the tab. Local dev, `workers.dev` and forks send nothing. What gets
reported is a pure function of the app machine's steps
(`packages/web/src/telemetry.ts`): page views, games started and finished
(scenario, outcome, score), lessons opened and answered, factory
verifications, leaderboard views and submitted runs. Only ids and numbers are
sent, never player names or anything typed; a property in
`packages/web/test/machine.prop.ts` checks that. To fork, change the key and
host in `packages/web/src/analytics.ts`.

### Search and AI answers

`packages/web/index.html` carries the meta tags, a share card and schema.org
JSON-LD (`VideoGame` + `LearningResource`). It also holds a plain-HTML summary
of the game inside `#root` for crawlers that don't run JavaScript; React
replaces it on load. `public/` has `robots.txt`, `sitemap.xml`, `llms.txt` and
the icons; `node scripts/share-images.mts` re-renders the card and icons.

### API

| Route | |
|---|---|
| `GET /api/health` | liveness |
| `GET /api/daily` | today's date, seed and board id |
| `POST /api/runs` | submit a replay → re-simulated, ranked; `400` for a bad shape, `422` for a run that does not verify |
| `GET /api/boards/:board` | top 50; `:board` is the URL-encoded `daily:YYYY-MM-DD` or `contract:<id>` |
| `GET /api/runs/:runId` | the stored replay, for Watch (`daily_YYYY-MM-DD.<replay id>`) |
