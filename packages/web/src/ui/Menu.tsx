/**
 * The landing page. Everything on it is derived from the profile in the
 * machine context and from constants; the hero canvas paints a precomputed
 * kernel run, picking the frame from the clock at paint time.
 */
import { useEffect, useMemo, useRef, type ReactNode } from "react"
import { CAMPAIGN, LESSONS_META, SCENARIOS, STATIONS, audit, dora, type ScenarioId, type State } from "./kernel.ts"
import { DEMO_FOCUS, demoAt, demoFrames } from "../demo.ts"
import { freshSeed, now, todayUtc } from "../effects.ts"
import { nextUnplayed, type Ev } from "../machine.ts"
import { draw, focusGeometry } from "../render.ts"
import { Avatar, Glyph, Kbd, fixed, money, pct } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"
import { Icon, LogoMark, StatusIcon, type IconName } from "./icons.tsx"

const fmtDate = (iso: string): string => {
  const [y, m, d] = iso.split("-").map(Number)
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return y && m && d ? `${months[m - 1]} ${d}` : iso
}

const play = (id: ScenarioId): Ev => ({ type: "PLAY", scenario: id, seed: freshSeed(), at: now() })

// ========================================================== hero demo

function DemoCanvas({ frames }: { frames: ReadonlyArray<State> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx || frames.length === 0) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const fit = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(r.width * dpr))
      canvas.height = Math.max(1, Math.round(r.height * dpr))
    }
    const ro = new ResizeObserver(fit)
    ro.observe(canvas)
    fit()
    const paint = () => {
      const r = canvas.getBoundingClientRect()
      const t = still ? (frames.length - 1) * 420 : now()
      const { index, alpha } = demoAt(t, frames.length)
      const dpr = canvas.width / Math.max(1, r.width)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw(ctx, focusGeometry(r.width, r.height, DEMO_FOCUS.x0, DEMO_FOCUS.y0, DEMO_FOCUS.x1, DEMO_FOCUS.y1), {
        game: frames[index]!,
        prev: index > 0 ? frames[index - 1]! : null,
        alpha: still ? 1 : alpha,
        time: t / 1000,
        tool: { kind: "select" },
        hover: null,
        selected: 2,
        drag: null,
        ghost: null,
      })
      if (!still) handle = requestAnimationFrame(paint)
    }
    let handle = requestAnimationFrame(paint)
    return () => {
      cancelAnimationFrame(handle)
      ro.disconnect()
    }
  }, [frames])
  return <canvas ref={ref} aria-label="A sample factory running: spec, dev, unit tests, property tests, model checking and a ship gate" />
}

function FakeNav({ icon, children, on, lead }: { icon?: IconName; children: ReactNode; on?: boolean; lead?: ReactNode }) {
  return (
    <div className={`nav-item${on ? " on" : ""}`}>
      {lead ?? (icon && <Icon name={icon} />)}
      <span className="ellipsis">{children}</span>
    </div>
  )
}

function HeroFrame() {
  const frames = useMemo(() => demoFrames(), [])
  const last = frames.at(-1)
  const d = last ? dora(last) : null
  // computed from the demo run itself, not written by hand
  const goals: ReadonlyArray<readonly [string, boolean]> = [
    ["Ship 12 items", (last?.stats.shipped ?? 0) >= 12],
    ["Every invariant holds", last !== undefined && audit(last).length === 0],
    ["Lead time under 60 ticks", d?.leadTime !== null && d?.leadTime !== undefined && d.leadTime < 60],
  ]
  return (
    <div className="frame-wrap" aria-hidden="true">
      <div className="frame">
        <div className="f-side">
          <div className="ws" style={{ marginBottom: 8 }}>
            <LogoMark size={18} />
            <span>Proofworks</span>
          </div>
          <FakeNav icon="home">Home</FakeNav>
          <FakeNav icon="calendar">Daily Foundry</FakeNav>
          <FakeNav icon="box" on>Sandbox</FakeNav>
          <FakeNav icon="trophy">Leaderboards</FakeNav>
          <div className="nav-section"><span>Build</span></div>
          {(["spec", "dev", "unit", "prop", "model", "ship"] as const).map((t) => (
            <FakeNav key={t} lead={<Glyph type={t} size={18} />}>{STATIONS[t].name}</FakeNav>
          ))}
        </div>
        <div className="f-main">
          <div className="f-top">
            <Icon name="box" size={14} />
            <span>Sandbox</span>
            <Icon name="chevronRight" size={12} />
            <span className="here-title" style={{ color: "var(--text)", fontWeight: 560 }}>Six-stage pipeline</span>
            <span className="chip accent"><span className="dot" style={{ background: "var(--accent-hi)" }} />Running</span>
            <span className="grow" />
            <span className="chip good"><Icon name="shieldCheck" size={12} />Invariants hold</span>
          </div>
          <div className="f-canvas">
            <DemoCanvas frames={frames} />
          </div>
        </div>
        <div className="f-panel">
          <span className="label">Ship Gate #2</span>
          <div className="gate-bits">
            {(["unit", "prop", "model"] as const).map((t) => (
              <span key={t} className="gate-bit on"><Icon name="check" size={12} />{STATIONS[t].name}</span>
            ))}
            <span className="gate-bit"><span className="dot" style={{ background: "var(--line-3)" }} />{STATIONS.proof.name}</span>
          </div>
          <span className="label" style={{ marginTop: 8 }}>DORA after {last?.tick ?? 0} ticks</span>
          <div className="tiles">
            <div className="tile"><div className="v">{last?.stats.shipped ?? 0}</div><div className="k">shipped</div></div>
            <div className="tile"><div className="v">{fixed(d?.leadTime ?? null)}</div><div className="k">lead time</div></div>
            <div className="tile"><div className="v">{pct(d?.changeFailureRate ?? null)}</div><div className="k">change failure</div></div>
            <div className="tile"><div className="v">{money(last?.cash ?? 0)}</div><div className="k">cash</div></div>
          </div>
          <span className="label" style={{ marginTop: 8 }}>Goals</span>
          {goals.map(([label, ok]) => (
            <div key={label} className={`goal${ok ? " done" : ""}`}>
              <StatusIcon status={ok ? "done" : "active"} />
              {label}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ============================================================ sections

function Nav({ primary }: { primary: { label: string; ev: () => Ev } }) {
  const send = useSend()
  const today = todayUtc()
  return (
    <nav className="site-nav" aria-label="site">
      <div className="wrap">
        <a className="brand" href="#top">
          <LogoMark size={22} />
          Proofworks
        </a>
        <div className="links">
          <a href="#campaign">Campaign</a>
          <a href="#modes">Daily</a>
          <a href="#built">How it's built</a>
          <button onClick={() => send({ type: "BOARD", board: `daily:${today}` })}>Leaderboards</button>
        </div>
        <div className="right">
          <button className="btn ghost" onClick={() => send({ type: "PALETTE.OPEN" })} aria-label="Open command palette">
            <Icon name="search" size={14} />
            <span className="kbds"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
          </button>
          <button className="btn primary" onClick={() => send(primary.ev())}>{primary.label}</button>
        </div>
      </div>
    </nav>
  )
}

const STATS: ReadonlyArray<readonly [string, string]> = [
  ["410k", "kernel trace lines diffed against the Lean model on every verification run"],
  ["2.0M", "distinct states explored by TLC on the flow reconfiguration spec"],
  ["7", "flow invariants proved in Lean 4 for every reachable state"],
  ["0", "unit tests. Properties, model checking and proofs instead"],
]

function Campaign() {
  const send = useSend()
  const profile = useSel((s) => s.context.profile)
  const next = nextUnplayed(profile)
  const done = CAMPAIGN.filter((id) => profile.completed.includes(id)).length
  return (
    <section className="band" id="campaign">
      <div className="band-head">
        <div>
          <div className="eyebrow"><Icon name="layers" size={14} />Campaign</div>
          <h2 className="h2">
            Six contracts. <span className="soft">Each one needs a technique you don't have yet.</span>
          </h2>
        </div>
        <label className="row muted" style={{ fontSize: 13, gap: 8 }} title="Your name on the leaderboards">
          <Avatar name={profile.name || "?"} size={22} />
          Playing as
          <input className="field" value={profile.name} maxLength={24} aria-label="player name" onChange={(e) => send({ type: "RENAME", name: e.target.value })} />
        </label>
      </div>
      <div className="list" role="list">
        <div className="list-head">
          <StatusIcon status={done === CAMPAIGN.length ? "done" : "active"} />
          Contracts
          <span className="meta">{done}/{CAMPAIGN.length} fulfilled</span>
          <span className="progress" aria-hidden="true"><div style={{ width: `${(100 * done) / CAMPAIGN.length}%` }} /></span>
        </div>
        {CAMPAIGN.map((id, k) => {
          const sc = SCENARIOS[id]
          const fulfilled = profile.completed.includes(id)
          const isNext = id === next
          const fresh = sc.lessons.filter((l) => !CAMPAIGN.slice(0, k).some((p) => SCENARIOS[p].lessons.includes(l)))
          return (
            <div key={id} role="listitem" className={`issue${isNext ? " next" : ""}`}>
              <StatusIcon status={fulfilled ? "done" : isNext ? "active" : "todo"} />
              <span className="id">PW-{k + 1}</span>
              <span className="title">{sc.title}</span>
              <span className="tag">{sc.tagline}</span>
              <span className="labels">
                {fresh.map((l) => (
                  <span key={l} className="chip" title={`Lesson: ${LESSONS_META[l].title}`}>
                    <span className="dot" style={{ background: "var(--accent-hi)" }} />
                    {LESSONS_META[l].technique}
                  </span>
                ))}
                {fresh.length === 0 && <span className="chip"><span className="dot" style={{ background: "var(--faint)" }} />Pipeline basics</span>}
              </span>
              <span className="acts">
                <button className="btn ghost small icon-only" title="Leaderboard" aria-label={`${sc.title} leaderboard`} onClick={() => send({ type: "BOARD", board: `contract:${id}` })}>
                  <Icon name="trophy" size={14} />
                </button>
                <button className={`btn small${isNext ? " primary" : ""}`} onClick={() => send(play(id))}>
                  {fulfilled ? <><Icon name="replay" size={12} />Replay</> : <><Icon name="play" size={11} />Play</>}
                </button>
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Modes() {
  const send = useSend()
  const best = useSel((s) => s.context.profile.best)
  const today = todayUtc()
  const mine = best[`daily:${today}`]
  return (
    <section className="band" id="modes">
      <div className="band-head">
        <div>
          <div className="eyebrow"><Icon name="calendar" size={14} />Every day</div>
          <h2 className="h2">
            One seed for everyone. <span className="soft">Scores you can't fake.</span>
          </h2>
        </div>
      </div>
      <div className="bento">
        <div className="tile-lg">
          <div className="glow" />
          <div className="ico"><Icon name="calendar" size={18} /></div>
          <h3>Daily Foundry · {fmtDate(today)}</h3>
          <p>
            {SCENARIOS.daily.tagline} Your run is submitted as a replay log; the server re-simulates every command with the same deterministic kernel before it
            records a score.
          </p>
          <div className="foot">
            <button className="btn primary" onClick={() => send({ type: "DAILY", date: today, at: now() })}><Icon name="play" size={11} />Play today</button>
            <button className="btn" onClick={() => send({ type: "BOARD", board: `daily:${today}` })}><Icon name="trophy" size={13} />Leaderboard</button>
            {mine !== undefined && <span className="chip good"><Icon name="star" size={11} />Your best {mine.toLocaleString()}</span>}
          </div>
        </div>
        <div className="tile-lg">
          <div className="ico"><Icon name="box" size={18} /></div>
          <h3>Sandbox</h3>
          <p>{SCENARIOS.sandbox.tagline} Every station and lesson is open, so it is the place to try a layout before a contract depends on it.</p>
          <div className="foot">
            <button className="btn" onClick={() => send({ type: "SANDBOX", seed: freshSeed(), at: now() })}><Icon name="box" size={13} />Open sandbox</button>
          </div>
        </div>
      </div>
    </section>
  )
}

function Built() {
  return (
    <section className="band" id="built">
      <div className="band-head">
        <div>
          <div className="eyebrow"><Icon name="shieldCheck" size={14} />How it's built</div>
          <h2 className="h2">
            Built the way it teaches. <span className="soft">One set of rules, checked three ways.</span>
          </h2>
          <p className="sub">
            The factory's semantics are written once in <code>SEMANTICS.md</code>, then implemented in TypeScript for the game, TLA+ for model checking and Lean 4 for
            proofs. Random traces are cross-checked between all three on every change.
          </p>
        </div>
      </div>
      <div className="bento three">
        <div className="tile-lg">
          <div className="glow" />
          <div className="ico"><Icon name="sparkles" size={18} /></div>
          <h3>Proved in Lean 4</h3>
          <p>Every one of the fourteen micro-steps preserves the seven flow invariants, so they hold in every state the factory can reach.</p>
          <pre className="code">
            <span className="tok-k">def</span> <span className="tok-f">ShipSafety</span> (f : Flow) : <span className="tok-k">Prop</span> :={"\n"}
            {"  "}∀ e ∈ f.shipLog, Nat.land e.1 e.2 = e.1{"\n\n"}
            <span className="tok-k">theorem</span> <span className="tok-f">inv_reachable</span> (ms : List Micro) :{"\n"}
            {"    "}Inv (run ms) :={"\n"}
            {"  "}inv_foldl ms Flow.empty inv_empty
          </pre>
        </div>
        <div className="tile-lg">
          <div className="ico"><Icon name="layers" size={18} /></div>
          <h3>Model checked with TLC</h3>
          <p>The same rules as a TLA+ spec. TLC explores every interleaving, and traces recorded from the game are replayed against the spec.</p>
          <pre className="code">
            <span className="tok-f">GateOK</span>(gate, passed) =={"\n"}
            {"  "}BitAnd(gate, passed) = gate{"\n\n"}
            <span className="tok-f">ShipSafety</span> =={"\n"}
            {"  "}<span className="tok-k">\A</span> j <span className="tok-k">\in</span> DOMAIN shipLog :{"\n"}
            {"    "}GateOK(shipLog[j][1], shipLog[j][2])
          </pre>
        </div>
        <div className="tile-lg">
          <div className="ico"><Icon name="flask" size={18} /></div>
          <h3>Properties, not unit tests</h3>
          <p>fast-check drives the kernel with arbitrary play: invariants never break, replays are deterministic, and the kernel refines the spec step for step.</p>
          <pre className="code">
            <span className="tok-f">it</span>(<span className="tok-s">"ship safety"</span>, () =&gt;{"\n"}
            {"  "}fc.<span className="tok-f">assert</span>(fc.<span className="tok-f">property</span>(reachable, (f) =&gt; {"{"}{"\n"}
            {"    "}<span className="tok-k">for</span> (<span className="tok-k">const</span> [gate, passed] <span className="tok-k">of</span> f.shipLog){"\n"}
            {"      "}<span className="tok-f">expect</span>(gate &amp; passed).<span className="tok-f">toBe</span>(gate){"\n"}
            {"  "}{"}"})))
          </pre>
        </div>
        <div className="tile-lg">
          <div className="glow" />
          <div className="ico"><Icon name="shield" size={18} /></div>
          <h3>No hidden state</h3>
          <p>
            Game and UI state live in one XState machine. Randomness is a seed, time arrives as event data, and a leaderboard entry is just a replay the server can
            re-run.
          </p>
          <pre className="code">
            <span className="tok-c">// the shape of a submitted run</span>{"\n"}
            {"{"} v: <span className="tok-n">1</span>, scenario: <span className="tok-s">"daily"</span>, seed: <span className="tok-n">912044</span>,{"\n"}
            {"  "}log: [<span className="tok-n">14</span>, {"{"} t: <span className="tok-s">"build"</span>, type: <span className="tok-s">"prop"</span>, x: <span className="tok-n">9</span>, y: <span className="tok-n">4</span> {"}"},{"\n"}
            {"        "}<span className="tok-n">3</span>, {"{"} t: <span className="tok-s">"gate"</span>, id: <span className="tok-n">2</span>, mask: <span className="tok-n">7</span> {"}"}, …] {"}"}
          </pre>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  const send = useSend()
  const today = todayUtc()
  return (
    <footer className="site-foot">
      <div className="wrap">
        <div className="col" style={{ gap: 10 }}>
          <span className="brand"><LogoMark size={20} />Proofworks</span>
          <span>A factory game about shipping software and proving it works.</span>
        </div>
        <div>
          <h4>Play</h4>
          <ul>
            <li><button onClick={() => send(play(CAMPAIGN[0]!))}>Campaign</button></li>
            <li><button onClick={() => send({ type: "DAILY", date: today, at: now() })}>Daily Foundry</button></li>
            <li><button onClick={() => send({ type: "SANDBOX", seed: freshSeed(), at: now() })}>Sandbox</button></li>
          </ul>
        </div>
        <div>
          <h4>Explore</h4>
          <ul>
            <li><button onClick={() => send({ type: "BOARD", board: `daily:${today}` })}>Leaderboards</button></li>
            <li><button onClick={() => send({ type: "PALETTE.OPEN" })}>Command palette · ⌘K</button></li>
          </ul>
        </div>
      </div>
    </footer>
  )
}

// ================================================================ page

export function Menu() {
  const send = useSend()
  const profile = useSel((s) => s.context.profile)
  const next = nextUnplayed(profile)
  const today = todayUtc()
  const primary =
    next === "daily"
      ? { label: "Play today's daily", ev: (): Ev => ({ type: "DAILY", date: today, at: now() }) }
      : { label: profile.completed.length === 0 ? "Start the campaign" : `Continue: ${SCENARIOS[next].title}`, ev: (): Ev => play(next) }
  return (
    <div className="site" id="top">
      <Nav primary={{ label: profile.completed.length === 0 ? "Play now" : primary.label, ev: primary.ev }} />
      <header className="hero">
        <div className="wrap">
          <button className="announce" onClick={() => send({ type: "DAILY", date: today, at: now() })}>
            <span className="pill">New</span>
            Daily Foundry for {fmtDate(today)} is live
            <Icon name="arrowRight" size={13} />
          </button>
          <h1 className="display">
            Ship features.
            <br />
            Prove they work.
          </h1>
          <p className="lede">
            Proofworks is a factory game about software delivery. Lay out a pipeline, staff it and keep production up while you learn <b>property-based testing</b>,{" "}
            <b>model checking</b> and <b>machine-checked proofs</b>. Each contract needs a technique the last one didn't.
          </p>
          <div className="cta">
            <button className="btn primary xl" onClick={() => send(primary.ev())}>
              {primary.label} <Icon name="arrowRight" size={15} />
            </button>
            <button className="btn xl" onClick={() => send({ type: "SANDBOX", seed: freshSeed(), at: now() })}>Open sandbox</button>
            <span className="faint press" style={{ fontSize: 13, marginLeft: 6 }}>
              or press <Kbd>⌘</Kbd> <Kbd>K</Kbd>
            </span>
          </div>
          <HeroFrame />
        </div>
      </header>
      <div className="wrap">
        <div className="strip">
          {STATS.map(([n, d]) => (
            <div key={n}>
              <div className="n">{n}</div>
              <div className="d">{d}</div>
            </div>
          ))}
        </div>
        <Campaign />
        <Modes />
        <Built />
      </div>
      <section className="closing">
        <div className="wrap">
          <h2 className="h2">
            The pipeline won't build itself.
            <br />
            <span className="soft">Production is already on fire.</span>
          </h2>
          <div className="cta">
            <button className="btn primary xl" onClick={() => send(primary.ev())}>{primary.label} <Icon name="arrowRight" size={15} /></button>
            <button className="btn xl" onClick={() => send({ type: "BOARD", board: `daily:${today}` })}><Icon name="trophy" size={15} />Leaderboards</button>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  )
}
