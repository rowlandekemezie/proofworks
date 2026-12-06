/**
 * The landing page, phone first. Everything on it is derived from the
 * machine context (profile, Pipeline Lab mask and results) and from kernel
 * constants. The two canvases paint precomputed kernel runs, choosing the
 * frame from the clock at paint time; nothing here holds state of its own.
 */
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react"
import { CAMPAIGN, DEFECT_NAMES, DETECTION, LESSONS_META, SCENARIOS, STATIONS, dora, type ScenarioId, type State } from "./kernel.ts"
import { DEMO_FOCUS, demoFrames, playhead } from "../demo.ts"
import { freshSeed, now, todayUtc } from "../effects.ts"
import { LAB_STAGES, LAB_TICKS, catchRates, combinedCatch, dominators, frontier, labFocus, labFrames, labName, labResult, verdict, type Focus, type LabResult } from "../lab.ts"
import { nextUnplayed, type Ev } from "../machine.ts"
import { draw, panGeometry } from "../render.ts"
import { showcasePose } from "../camera.ts"
import { buildScene } from "../scene.ts"
import type { Stage } from "../stage3d.ts"
import { Avatar, Glyph, Kbd, fixed, money, pct } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"
import { Icon, LogoMark, StatusIcon, type IconName } from "./icons.tsx"

const fmtDate = (iso: string): string => {
  const [y, m, d] = iso.split("-").map(Number)
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return y && m && d ? `${months[m - 1]} ${d}` : iso
}

const play = (id: ScenarioId): Ev => ({ type: "PLAY", scenario: id, seed: freshSeed(), at: now() })

// ======================================================= kernel canvas

/** Live read-outs next to a canvas: `[data-hud=key]` elements get `hud(frame)[key]`. */
type Hud = (s: State) => Readonly<Record<string, string>>

interface KernelCanvasProps {
  readonly frames: ReadonlyArray<State>
  readonly focus: Focus
  readonly tickMs: number
  readonly holdMs?: number
  readonly minTile?: number
  readonly selected?: number | null
  readonly label: string
  readonly hud?: Hud
  readonly hudRoot?: RefObject<HTMLElement | null>
}

/**
 * Paints a kernel run. The frame, the in-between fraction and the camera are
 * pure functions of time since mount; painting stops while offscreen.
 */
function KernelCanvas({ frames, focus, tickMs, holdMs = 0, minTile = 30, selected = null, label, hud, hudRoot }: KernelCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || frames.length === 0) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const start = now()
    // effect-local: the drawing surface (WebGL, or 2D when that is missing) and the loop
    let stage: Stage | null = null
    let flat: CanvasRenderingContext2D | null = null
    let disposed = false
    let handle = 0
    let shown = -1
    let visible = true
    let vp = { w: 1, h: 1 }
    const fit = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      vp = { w: Math.max(1, r.width), h: Math.max(1, r.height) }
      if (stage) stage.resize(vp.w, vp.h, dpr)
      else if (flat) {
        canvas.width = Math.max(1, Math.round(r.width * dpr))
        canvas.height = Math.max(1, Math.round(r.height * dpr))
      }
    }
    const paint = () => {
      handle = 0
      const ms = now() - start
      const t = still ? 0 : ms / 1000
      const { index, alpha } = still ? { index: frames.length - 1, alpha: 1 } : playhead(ms, frames.length, tickMs, holdMs)
      const view = {
        game: frames[index]!,
        prev: index > 0 ? frames[index - 1]! : null,
        alpha,
        time: t,
        tool: { kind: "select" },
        hover: null,
        selected,
        drag: null,
        ghost: null,
      } as const
      if (stage) stage.render(buildScene(view, still), showcasePose(focus, vp, t, { yaw: -0.36, pitch: 0.74, minTile: minTile * 0.72 }), t)
      else if (flat) {
        flat.setTransform(canvas.width / vp.w, 0, 0, canvas.height / vp.h, 0, 0)
        draw(flat, panGeometry(vp.w, vp.h, focus, t, minTile), view)
      }
      if (index !== shown && hud && hudRoot?.current) {
        shown = index
        const values = hud(frames[index]!)
        hudRoot.current.querySelectorAll<HTMLElement>("[data-hud]").forEach((el) => {
          const v = values[el.dataset["hud"] ?? ""]
          if (v !== undefined && el.textContent !== v) el.textContent = v
        })
      }
      if (!still && visible) handle = requestAnimationFrame(paint)
    }
    const begin = () => {
      if (disposed) return
      fit()
      canvas.classList.add("ready")
      if (handle === 0) handle = requestAnimationFrame(paint)
    }
    const ro = new ResizeObserver(() => {
      fit()
      if ((still || !visible) && handle === 0 && (stage || flat)) paint()
    })
    ro.observe(canvas)
    const io = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting ?? true
      if (visible && handle === 0 && !still && (stage || flat)) handle = requestAnimationFrame(paint)
    })
    io.observe(canvas)
    import("../stage3d.ts")
      .then(({ createStage }) => {
        if (disposed) return
        stage = createStage(canvas)
        if (!stage) flat = canvas.getContext("2d")
        begin()
      })
      .catch(() => {
        if (disposed) return
        flat = canvas.getContext("2d")
        begin()
      })
    return () => {
      disposed = true
      cancelAnimationFrame(handle)
      ro.disconnect()
      io.disconnect()
      stage?.dispose()
    }
  }, [frames, focus, tickMs, holdMs, minTile, selected, hud, hudRoot])
  return <canvas ref={ref} className="kc" role="img" aria-label={label} />
}

// ================================================================ hero

const heroHud: Hud = (s) => {
  const d = dora(s)
  return {
    tick: String(s.tick),
    shipped: String(s.stats.shipped),
    lead: fixed(d.leadTime, 0),
    cfr: pct(d.changeFailureRate),
    cash: money(s.cash),
    incidents: String(s.incidents.length),
  }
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
  const frames = useMemo(() => demoFrames(140, 320), [])
  const root = useRef<HTMLDivElement>(null)
  const first = frames[0] ? heroHud(frames[0]) : {}
  const v = (key: string) => <span data-hud={key}>{first[key] ?? "–"}</span>
  return (
    <div className="frame-wrap">
      <div className="frame" ref={root}>
        <div className="f-side" aria-hidden="true">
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
          <div className="f-top" aria-hidden="true">
            <span className="dots only-md"><i /><i /><i /></span>
            <span className="hide-md"><Icon name="box" size={14} /></span>
            <span>Sandbox</span>
            <Icon name="chevronRight" size={12} />
            <span style={{ color: "var(--text)", fontWeight: 560, overflow: "hidden", textOverflow: "ellipsis" }}>Six-stage pipeline</span>
            <span className="grow" />
            <span className="chip accent"><span className="dot live" style={{ background: "var(--accent-hi)" }} />Live</span>
            <span className="chip good hide-sm"><Icon name="shieldCheck" size={12} />Invariants hold</span>
          </div>
          <div className="f-canvas">
            <KernelCanvas
              frames={frames}
              focus={DEMO_FOCUS}
              tickMs={320}
              minTile={50}
              selected={2}
              hud={heroHud}
              hudRoot={root}
              label="A factory running in the real game kernel: spec, dev, unit tests, property tests and model checking feed a ship gate, with failures sent back to dev"
            />
          </div>
          <div className="f-stats" aria-label="live metrics">
            <div><div className="v">{v("shipped")}</div><div className="k">shipped</div></div>
            <div><div className="v">{v("lead")}</div><div className="k">lead time</div></div>
            <div><div className="v">{v("cfr")}</div><div className="k">change failure</div></div>
          </div>
        </div>
        <div className="f-panel" aria-hidden="true">
          <span className="label">Ship Gate #2</span>
          <div className="gate-bits">
            {(["unit", "prop", "model"] as const).map((t) => (
              <span key={t} className="gate-bit on"><Icon name="check" size={12} />{STATIONS[t].name}</span>
            ))}
            <span className="gate-bit"><span className="dot" style={{ background: "var(--line-3)" }} />{STATIONS.proof.name}</span>
          </div>
          <span className="label" style={{ marginTop: 8 }}>DORA at tick {v("tick")}</span>
          <div className="tiles">
            <div className="tile"><div className="v">{v("shipped")}</div><div className="k">shipped</div></div>
            <div className="tile"><div className="v">{v("lead")}</div><div className="k">lead time</div></div>
            <div className="tile"><div className="v">{v("cfr")}</div><div className="k">change failure</div></div>
            <div className="tile"><div className="v">{v("cash")}</div><div className="k">cash</div></div>
          </div>
          <span className="label" style={{ marginTop: 8 }}>Open incidents</span>
          <div className="goal"><StatusIcon status="active" />{v("incidents")} in production</div>
        </div>
      </div>
    </div>
  )
}

// ======================================================== pipeline lab

const labHud: Hud = (s) => ({ tick: String(s.tick), shipped: String(s.stats.shipped), incidents: String(s.stats.incidents) })

const STAGE_COPY: Readonly<Record<(typeof LAB_STAGES)[number]["type"], string>> = {
  unit: "Example-based tests. Cheap, and good at shallow bugs.",
  prop: "Thousands of generated inputs. Edge cases fall out.",
  model: "Every interleaving of the design. Finds the races.",
  proof: "Machine-checked. Near-total, but slow and costly.",
}

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0")

function Res({ k, icon, v, d, goodWhen }: { k: string; icon: IconName; v: string; d: number | null; goodWhen: "up" | "down" }) {
  const tone = d === null || Math.abs(d) < 0.5 ? "" : (d > 0) === (goodWhen === "up") ? " good" : " bad"
  return (
    <div className="res">
      <div className="k"><Icon name={icon} size={13} />{k}</div>
      <div className="v">{v}</div>
      <div className={`delta${tone}`}>{d === null ? "baseline" : `${signed(Math.round(d))} vs none`}</div>
    </div>
  )
}

const niceMax = (v: number, step: number): number => Math.max(step, Math.ceil(v / step) * step)

/** Every pipeline as one point: features shipped against incidents. Down and to the right is better. */
function Frontier({ results, mask }: { results: ReadonlyArray<LabResult> | null; mask: number }) {
  const send = useSend()
  if (!results) {
    return (
      <div className="plot loading-plot" aria-busy="true">
        <span className="row faint" style={{ fontSize: 12.5 }}><span className="spinner" />Simulating all 16 pipelines…</span>
      </div>
    )
  }
  const xMax = niceMax(Math.max(...results.map((r) => r.shipped)), 10)
  const yMax = niceMax(Math.max(...results.map((r) => r.incidents)), 4)
  const X = (r: LabResult) => (100 * r.shipped) / xMax
  const Y = (r: LabResult) => (100 * r.incidents) / yMax
  // pipelines with identical outcomes share one point
  const keys = [...new Set(results.map((r) => `${r.shipped}:${r.incidents}`))]
  const groups = keys.map((k) => results.filter((r) => `${r.shipped}:${r.incidents}` === k))
  const line = frontier(results)
  const sel = results.find((r) => r.mask === mask)
  return (
    <>
      {sel && (
        <div className="readout" aria-live="polite">
          <i />
          <b>{labName(mask)}</b>
          <span>{sel.shipped} shipped · {sel.incidents} incident{sel.incidents === 1 ? "" : "s"}</span>
        </div>
      )}
      <div className="plot">
        {Array.from({ length: yMax / 4 + 1 }, (_, k) => k * 4).map((y) => (
          <div key={`y${y}`} className="grid-y" style={{ bottom: `${(100 * y) / yMax}%` }}><span>{y}</span></div>
        ))}
        {Array.from({ length: xMax / 10 + 1 }, (_, k) => k * 10).map((x) => (
          <div key={`x${x}`} className="grid-x" style={{ left: `${(100 * x) / xMax}%` }}><span>{x}</span></div>
        ))}
        <div className="axis-x" />
        <div className="axis-y" />
        <span className="lbl-y">incidents</span>
        <span className="lbl-x">features shipped</span>
        <span className="ideal"><span className="arr"><Icon name="arrowRight" size={12} /></span>better</span>
        <svg className="frontier-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={line.map((r) => `${X(r)},${100 - Y(r)}`).join(" ")} vectorEffect="non-scaling-stroke" />
        </svg>
        {groups.map((g) => {
          const head = g[0]!
          const on = g.some((r) => r.mask === mask)
          const dominated = dominators(head, results).length > 0
          const at = g.findIndex((r) => r.mask === mask)
          const target = on ? g[(at + 1) % g.length]!.mask : head.mask
          const x = X(head)
          const y = Y(head)
          const names = g.map((r) => labName(r.mask))
          return (
            <button
              key={`${head.shipped}:${head.incidents}`}
              className={`fpt${on ? " on" : ""}${dominated ? " dom" : ""}${x < 18 ? " edge-l" : x > 82 ? " edge-r" : ""}${y > 70 ? " low" : ""}`}
              style={{ left: `${x}%`, bottom: `${y}%` }}
              aria-pressed={on}
              aria-label={`${names.join(" or ")}: ${head.shipped} shipped, ${head.incidents} incidents${dominated ? ", dominated" : ", on the frontier"}`}
              onClick={() => send({ type: "LAB.SET", mask: target })}
            >
              <i />
              <span className="tip" aria-hidden="true">
                <b>{names.join(" · ")}</b>
                {head.shipped} shipped · {head.incidents} incident{head.incidents === 1 ? "" : "s"}
              </span>
            </button>
          )
        })}
      </div>
      <div className="plot-legend" aria-hidden="true">
        <span><i className="k-sel" />Your pipeline</span>
        <span><i className="k-front" />On the frontier</span>
        <span><i className="k-dom" />Dominated</span>
      </div>
      {/* tables ignore a 1px width, so the visually hidden box wraps the table */}
      <div className="sr-only">
        <table>
          <caption>All 16 pipelines after {LAB_TICKS} ticks</caption>
          <thead>
            <tr><th>Pipeline</th><th>Shipped</th><th>Incidents</th><th>Escaped defects</th><th>Lead time</th></tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.mask}><th>{labName(r.mask)}</th><td>{r.shipped}</td><td>{r.incidents}</td><td>{r.escaped}</td><td>{fixed(r.leadTime)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Lab() {
  const send = useSend()
  const mask = useSel((s) => s.context.lab.mask)
  const results = useSel((s) => s.context.lab.results)
  const frames = useMemo(() => labFrames(mask), [mask])
  const focus = useMemo(() => labFocus(mask), [mask])
  const root = useRef<HTMLDivElement>(null)
  const mine = labResult(mask, frames)
  const base = results?.find((r) => r.mask === 0) ?? null
  const delta = (f: (r: LabResult) => number | null): number | null => {
    if (!base || mask === 0) return null
    const a = f(mine)
    const b = f(base)
    return a === null || b === null ? null : a - b
  }
  const start = labHud(frames[0]!)
  return (
    <section className="band" id="lab">
      <div className="band-head">
        <div>
          <div className="eyebrow"><Icon name="flask" size={14} />Pipeline Lab</div>
          <h2 className="h2">
            Every check is a trade. <span className="soft">Pick your pipeline and watch it run.</span>
          </h2>
          <p className="sub">
            One contract, one seed, {LAB_TICKS} ticks, played by the real game kernel with every combination of verification stages. Toggle a stage to see what it
            buys you and what it costs.
          </p>
        </div>
      </div>
      <div className="lab">
        <div className="col-l">
          <div className="lab-stages" role="group" aria-label="verification stages">
            {LAB_STAGES.map((s) => {
              const on = (mask & s.bit) !== 0
              return (
                <button key={s.type} className={`stage-toggle${on ? " on" : ""}`} aria-pressed={on} onClick={() => send({ type: "LAB.SET", mask: mask ^ s.bit })}>
                  <Glyph type={s.type} size={24} />
                  <span className="n">{STATIONS[s.type].name}</span>
                  <span className="box"><Icon name="check" size={13} /></span>
                  <span className="d">{STAGE_COPY[s.type]}</span>
                </button>
              )
            })}
          </div>
          <div className="lab-card" ref={root}>
            <div className="bar">
              <span className="dot live" style={{ background: "var(--accent-hi)" }} />
              <b>{labName(mask)}</b>
              <span className="grow" />
              <span className="hud" title="tick"><Icon name="clock" size={12} /><span data-hud="tick">{start["tick"]}</span></span>
              <span className="hud" title="shipped"><Icon name="rocket" size={12} /><span data-hud="shipped">{start["shipped"]}</span></span>
              <span className="hud" title="incidents"><Icon name="alert" size={12} /><span data-hud="incidents">{start["incidents"]}</span></span>
            </div>
            <div className="lab-canvas">
              <KernelCanvas
                frames={frames}
                focus={focus}
                tickMs={80}
                holdMs={2400}
                minTile={32}
                hud={labHud}
                hudRoot={root}
                label={`The ${labName(mask)} pipeline running for ${LAB_TICKS} ticks`}
              />
            </div>
            <div className="lab-results" aria-live="polite">
              <Res k="Shipped" icon="rocket" v={String(mine.shipped)} d={delta((r) => r.shipped)} goodWhen="up" />
              <Res k="Incidents" icon="alert" v={String(mine.incidents)} d={delta((r) => r.incidents)} goodWhen="down" />
              <Res k="Escaped bugs" icon="eye" v={String(mine.escaped)} d={delta((r) => r.escaped)} goodWhen="down" />
              <Res k="Lead time" icon="clock" v={fixed(mine.leadTime, 0)} d={delta((r) => r.leadTime)} goodWhen="down" />
            </div>
            <div className="verdict">
              <Icon name="bulb" size={15} />
              <span>{results ? verdict(mine, results) : "Simulating the other 15 pipelines to compare…"}</span>
            </div>
          </div>
        </div>
        <div className="col-r">
          <div className="chart-card">
            <h3>All 16 pipelines</h3>
            <p className="cap">Features shipped against production incidents after {LAB_TICKS} ticks. Nothing reaches the corner. Tap a point to load that pipeline.</p>
            <Frontier results={results} mask={mask} />
          </div>
        </div>
      </div>
    </section>
  )
}

// ============================================================ matrix

const MATRIX_ROWS = ["unit", "prop", "model", "proof", "review"] as const

/** Never rounds a near-certainty up to a certainty. */
const cellText = (v: number): string => (v > 99 && v < 100 ? ">99%" : `${Math.round(v)}%`)

const cellStyle = (v: number) => ({
  background: `rgba(94, 106, 210, ${(0.05 + 0.87 * (v / 100)).toFixed(3)})`,
  color: v >= 50 ? "var(--text)" : "var(--dim)",
})

function Matrix() {
  const mask = useSel((s) => s.context.lab.mask)
  const mine = combinedCatch(mask)
  const inMask = (t: string) => LAB_STAGES.some((s) => s.type === t && (mask & s.bit) !== 0)
  return (
    <section className="band" id="catches">
      <div className="band-head">
        <div>
          <div className="eyebrow"><Icon name="layers" size={14} />What catches what</div>
          <h2 className="h2">
            No technique catches everything. <span className="soft">That's why pipelines have stages.</span>
          </h2>
        </div>
      </div>
      <div className="matrix-card">
        <table className="matrix">
          <caption className="sr-only">Chance that one pass through each stage catches a defect, by defect class</caption>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Stage</span></th>
              {DEFECT_NAMES.map((d) => <th key={d} scope="col">{d[0]!.toUpperCase() + d.slice(1)}</th>)}
            </tr>
          </thead>
          <tbody>
            {MATRIX_ROWS.map((t) => (
              <tr key={t} className={inMask(t) ? "in" : undefined}>
                <th scope="row" className="mx-h"><span className="rh"><Glyph type={t} size={22} /><span className="nm">{STATIONS[t].name}</span></span></th>
                {catchRates(t).map((v, c) => <td key={c} style={cellStyle(v)}>{cellText(v)}</td>)}
              </tr>
            ))}
            <tr className="yours">
              <th scope="row" className="mx-h"><span className="rh"><span className="glyph-dot"><Icon name="flask" size={13} /></span><span className="nm">{mask === 0 ? "No checks" : "Your lab pipeline"}</span></span></th>
              {mine.map((v, c) => <td key={c} style={cellStyle(v)}>{cellText(v)}</td>)}
            </tr>
          </tbody>
        </table>
        <div className="scale" aria-hidden="true"><span>0%</span><span className="ramp" /><span>100%</span></div>
      </div>
      <p className="matrix-key"><span className="sw" />Stages in your lab pipeline above. The last row combines them for one pass.</p>
      <p className="matrix-note">
        Straight from the kernel's detection table. Each hidden defect is rolled independently at every stage, so misses multiply. A proof checks code against its
        spec, so when the spec itself is wrong (a <b>logic</b> defect) it sails through. That one is for {STATIONS.review.name} and the {STATIONS.spec.name}.
      </p>
    </section>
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
          <a href="#lab">Pipeline Lab</a>
          <a href="#campaign">Campaign</a>
          <a href="#modes">Daily</a>
          <a href="#built">How it's built</a>
          <button onClick={() => send({ type: "BOARD", board: `daily:${today}` })}>Leaderboards</button>
        </div>
        <div className="right">
          <button className="btn ghost" onClick={() => send({ type: "PALETTE.OPEN" })} aria-label="Open command palette">
            <Icon name="search" size={15} />
            <span className="kbds hide-sm"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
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
        <label className="row muted player" title="Your name on the leaderboards">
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
            <li><a href="#lab">Pipeline Lab</a></li>
            <li><button onClick={() => send({ type: "BOARD", board: `daily:${today}` })}>Leaderboards</button></li>
            <li><button onClick={() => send({ type: "PALETTE.OPEN" })}>Command palette</button></li>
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
  const fresh = profile.completed.length === 0
  const primary =
    next === "daily"
      ? { label: "Play today's daily", ev: (): Ev => ({ type: "DAILY", date: today, at: now() }) }
      : { label: fresh ? "Start the campaign" : `Continue: ${SCENARIOS[next].title}`, ev: (): Ev => play(next) }
  return (
    <div className="site" id="top">
      <Nav primary={{ label: fresh ? "Play now" : "Continue", ev: primary.ev }} />
      <header className="hero">
        <div className="wrap">
          <button className="announce" onClick={() => send({ type: "DAILY", date: today, at: now() })}>
            <span className="pill">New</span>
            <span className="ellipsis">Daily Foundry for {fmtDate(today)} is live</span>
            <Icon name="arrowRight" size={13} />
          </button>
          <h1 className="display">
            Ship features.
            <br />
            Prove they work.
          </h1>
          <p className="lede">
            A factory game about software delivery. Lay out a pipeline, staff it, and keep production up while you learn <b>property-based testing</b>,{" "}
            <b>model checking</b> and <b>machine-checked proofs</b>.
          </p>
          <div className="cta">
            <button className="btn primary xl" onClick={() => send(primary.ev())}>
              {primary.label} <Icon name="arrowRight" size={15} />
            </button>
            <a className="btn xl" href="#lab"><Icon name="flask" size={15} />Try the Pipeline Lab</a>
            <span className="faint press hide-sm" style={{ fontSize: 13, marginLeft: 6 }}>
              or press <Kbd>⌘</Kbd> <Kbd>K</Kbd>
            </span>
          </div>
          <div className="trust">
            <span><Icon name="check" size={13} />Free</span>
            <span><Icon name="check" size={13} />No sign-up</span>
            <span><Icon name="check" size={13} />Runs in your browser</span>
            <span><Icon name="check" size={13} />Scores verified by replay</span>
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
        <Lab />
        <Matrix />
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
      <div className="mobile-cta">
        <button className="btn primary" onClick={() => send(primary.ev())}><span className="ellipsis">{primary.label}</span><Icon name="arrowRight" size={14} /></button>
        <button className="btn icon-only" aria-label="Open command palette" onClick={() => send({ type: "PALETTE.OPEN" })}><Icon name="search" size={16} /></button>
      </div>
    </div>
  )
}
