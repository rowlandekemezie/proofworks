import { CAMPAIGN, SCENARIOS, TECHS } from "./kernel.ts"
import { LESSONS_META } from "./kernel.ts"
import { freshSeed, now, todayUtc } from "../effects.ts"
import { nextUnplayed } from "../machine.ts"
import { useSel, useSend } from "./ctx.ts"

const PILLARS: ReadonlyArray<readonly [string, string]> = [
  ["One semantics, three implementations", "The factory's flow rules are written once in SEMANTICS.md and implemented in TypeScript (the game), TLA+ (model checked with TLC) and Lean 4 (proved). Hundreds of thousands of random micro-steps are cross-checked between them on every change."],
  ["Proved, not just tested", "Lean 4 proves that every one of the 14 micro-steps preserves the seven flow invariants — conservation, capacity, unique location, ship safety and more — for every reachable state."],
  ["Properties, not unit tests", "The kernel is checked by fast-check properties: arbitrary play never breaks an invariant, replays are deterministic, and the kernel refines the TLA+ spec step for step."],
  ["No hidden state", "Every bit of game and UI state is explicit data in one XState machine. Randomness is a seed in the state, time arrives as event data, and the server re-simulates your replay to verify your score."],
]

export function Menu() {
  const send = useSend()
  const profile = useSel((s) => s.context.profile)
  const next = nextUnplayed(profile)
  const today = todayUtc()
  return (
    <div className="menu">
      <section className="hero">
        <div className="kicker">A software factory game</div>
        <h1>
          PROOF<b>WORKS</b>
        </h1>
        <p className="sub">
          Build the delivery pipeline. Ship features. Watch production catch fire. Learn property-based testing, model checking, TLA+ and Lean proofs —
          because the next contract demands them.
        </p>
        <div className="row" style={{ marginTop: 22, flexWrap: "wrap" }}>
          <button className="btn primary" style={{ padding: "10px 18px", fontSize: 15 }} onClick={() => send(next === "daily" ? { type: "DAILY", date: today, at: now() } : { type: "PLAY", scenario: next, seed: freshSeed(), at: now() })}>
            {profile.completed.length === 0 ? "Start the campaign" : next === "daily" ? "Play today's Daily Foundry" : `Continue: ${SCENARIOS[next].title}`} →
          </button>
          <label className="row muted" style={{ fontSize: 13 }}>
            Playing as
            <input className="field" value={profile.name} maxLength={24} aria-label="player name" onChange={(e) => send({ type: "RENAME", name: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="section">
        <div className="featured">
          <div className="contract" style={{ minHeight: 0 }}>
            <span className="n">DAILY · {today}</span>
            <h3>{SCENARIOS.daily.title}</h3>
            <span className="tag">{SCENARIOS.daily.tagline}</span>
            <div className="row">
              <button className="btn primary" onClick={() => send({ type: "DAILY", date: today, at: now() })}>Play daily</button>
              <button className="btn" onClick={() => send({ type: "BOARD", board: `daily:${today}` })}>Leaderboard</button>
              {profile.best[`daily:${today}`] !== undefined && <span className="chip good">best {profile.best[`daily:${today}`]}</span>}
            </div>
          </div>
          <div className="contract" style={{ minHeight: 0 }}>
            <span className="n">FREE PLAY</span>
            <h3>{SCENARIOS.sandbox.title}</h3>
            <span className="tag">{SCENARIOS.sandbox.tagline}</span>
            <div className="row">
              <button className="btn" onClick={() => send({ type: "SANDBOX", seed: freshSeed(), at: now() })}>Open sandbox</button>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="label" style={{ marginBottom: 10 }}>Campaign</div>
        <div className="contracts">
          {CAMPAIGN.map((id, k) => {
            const sc = SCENARIOS[id]
            const done = profile.completed.includes(id)
            const fresh = sc.lessons.filter((l) => !CAMPAIGN.slice(0, k).some((p) => SCENARIOS[p].lessons.includes(l)))
            return (
              <div key={id} className="contract" style={done ? { borderColor: "rgba(74,222,128,.4)" } : undefined}>
                <span className="n">
                  CONTRACT {k + 1} {done && <span className="good">· ✓ fulfilled</span>}
                </span>
                <h3>{sc.title}</h3>
                <span className="tag">{sc.tagline}</span>
                {fresh.length > 0 && (
                  <div className="row" style={{ flexWrap: "wrap", gap: 4 }}>
                    {fresh.map((l) => (
                      <span key={l} className="chip" title={LESSONS_META[l].technique}>
                        learn: {TECHS[LESSONS_META[l].tech].name}
                      </span>
                    ))}
                  </div>
                )}
                <div className="row">
                  <button className={`btn ${id === next ? "primary" : ""}`} onClick={() => send({ type: "PLAY", scenario: id, seed: freshSeed(), at: now() })}>
                    {done ? "Replay" : "Play"}
                  </button>
                  <button className="btn ghost small" onClick={() => send({ type: "BOARD", board: `contract:${id}` })}>Leaderboard</button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="section" style={{ paddingBottom: 60 }}>
        <div className="label" style={{ marginBottom: 10 }}>How this game is built</div>
        <div className="pillars">
          {PILLARS.map(([h, p]) => (
            <div key={h} className="pillar">
              <h4>{h}</h4>
              <p>{p}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
