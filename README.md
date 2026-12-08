# Proofworks

**A software factory game where the upgrades are verification techniques.**
Play free in your browser at **[play.swfactory.org](https://play.swfactory.org)**. Part of [swfactory](https://swfactory.org).

[![Proofworks: ship features, prove they work](docs/hero.webp)](https://play.swfactory.org)

You lay out a delivery pipeline on a grid: intake → spec → dev → checks → deploy.
Features flow through it, defects hide inside them, and the bugs that escape
become production incidents. To keep up you unlock better checks, and each
unlock is a hands-on lesson in the real technique:

| Lesson | Technique | What you do |
|---|---|---|
| Example Tests | example-based testing | pick examples that expose a leap-year bug |
| Property Hunt | property-based testing | run fast-check live: one generator misses a bug, the other finds it and shrinks it |
| Interleaving Hunt | model checking | schedule two workers into a lost update, then let a model checker find it |
| Invariants | TLA+ specifications | choose invariants and check three designs in the browser |
| Proof Forge | Lean 4 | prove theorems with a Lean 4 tactic subset that real Lean cross-checks |
| Little's Law | flow | read throughput, WIP and lead time off your own factory |

There are six campaign contracts, a seeded **Daily Foundry** with a global
leaderboard where every run can be replayed, and a sandbox. **Verify Factory**
model-checks your layout and plays any counterexample back on the floor.

## Built the way it teaches

The game's own code is held to the techniques it teaches.

- **One semantics, three implementations.** [`SEMANTICS.md`](SEMANTICS.md)
  defines how items move between stations. TypeScript runs it
  (`packages/kernel/src/flow.ts`), TLA+ model-checks it (`spec/tla/`), and
  Lean 4 proves that every step preserves seven invariants, so they hold in
  every reachable state (`proofs/`, no `sorry`).
- **Cross-checked.** The TypeScript kernel and `flowcheck`, an executable
  compiled from the Lean model, must agree byte for byte on random traces and
  whole games. TLC must accept kernel traces against `Flow.tla`. Every proof the
  in-game Forge accepts must also compile in real Lean.
- **Properties, not unit tests.** Every test is a fast-check property: no play
  breaks an invariant, a seed and its commands replay bit for bit, the
  leaderboard matches a declarative top-K, and any sequence of UI events leaves
  the app consistent.
- **No implicit state.** All client state, including the 3D camera, lives in
  one XState machine, and the kernel is a pure `step(state, command)`. Clocks,
  randomness, storage and `fetch` are allowed only in named edge modules;
  `pnpm lint:state` enforces it.
- **Scores are re-derived.** The server re-simulates each submitted replay with
  the same kernel and computes the score itself.

## Repository

```
packages/kernel   pure game: flow core, scenarios, lessons, model checker, prover
packages/web      React client on an XState machine; three.js floor with a 2D fallback
packages/server   Cloudflare Worker and Durable Object leaderboard (Effect)
packages/api      wire types shared by client and server
proofs/           Lean 4 model, proofs and the flowcheck executable
spec/tla/         TLA+ specs and TLC configurations
test/             cross-language properties (TypeScript ↔ Lean)
scripts/          state lint, TLC runner, trace tools, share images
alchemy.run.ts    the Cloudflare stack
```

## Develop

Requires Node 22+ and pnpm 10.

```sh
pnpm install
pnpm dev          # client only at localhost:5173; the leaderboard won't load
pnpm dev:worker   # full stack in local workerd at localhost:1337, no Cloudflare account
pnpm verify       # lint:state, typecheck, props, verify:lean, verify:formal, verify:tla
```

The formal checks also need Lean, installed with `elan`, which picks up
`proofs/lean-toolchain`. They also need Java 21 and `tla2tools.jar`, found
through `TLA2TOOLS_JAR`.

## Deploy

CI ([`verify.yml`](.github/workflows/verify.yml)) runs every check and, on
pushes to `main`, deploys with [Alchemy](https://alchemy.run) to
play.swfactory.org. It needs the repository secrets `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`; without them the deploy is skipped. The variable
`PW_DOMAIN` sets the custom domain, and without it the game is served on
workers.dev only. Make the token from the **Edit Cloudflare Workers** template
and add **Secrets Store: Edit**, where Alchemy keeps its state-store key, and
**Zone: Read** for the domain's zone.

To deploy from your own machine, run `pnpm exec alchemy profile edit --add Cloudflare`
once, then `pnpm run deploy:prod`. Plain `pnpm run deploy` deploys a separate
stage on workers.dev, and `pnpm run destroy` tears a stage down.

## Analytics

On play.swfactory.org only, the game sends anonymous gameplay events to
[PostHog](https://posthog.com) through its own `/ph` route: games, lessons,
verifications and leaderboard views. It sets no cookies and sends only ids and
numbers, which a property test checks. Local dev, workers.dev and forks send
nothing.

## API

| Route | |
|---|---|
| `GET /api/daily` | today's date, seed and board id |
| `POST /api/runs` | submit a replay; it is re-simulated and ranked (`422` if it doesn't verify) |
| `GET /api/boards/:board` | top 50 for `daily:YYYY-MM-DD` or `contract:<id>` |
| `GET /api/runs/:runId` | a stored replay |
| `GET /api/health` | liveness |

## License

[MIT](LICENSE)
