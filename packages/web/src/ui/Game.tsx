import { useEffect, useMemo } from "react"
import {
  DEFECT_NAMES,
  HIRE_FEE,
  MAX_STAFF,
  REFACTOR_COST,
  SCENARIOS,
  STATIONS,
  STATION_TYPES,
  audit,
  dora,
  goalProgress,
  humanSlots,
  score,
  type GameEvent,
  type State,
} from "./kernel.ts"
import { freshSeed, now } from "../effects.ts"
import type { FeedEntry, Speed } from "../machine.ts"
import { Floor } from "./Floor.tsx"
import { LessonModal } from "./Lessons.tsx"
import { Side } from "./Side.tsx"
import { Glyph, Modal, Tile, fixed, money, pct } from "./common.tsx"
import { AppCtx, useSel, useSend } from "./ctx.ts"

// ============================================================= top bar

function Stat({ k, v, tone, title }: { k: string; v: string | number; tone?: "good" | "bad"; title?: string }) {
  return (
    <div className="stat" title={title}>
      <span className={`v ${tone ?? ""}`}>{v}</span>
      <span className="k">{k}</span>
    </div>
  )
}

function AuditBadge({ game }: { game: State }) {
  const findings = useMemo(() => audit(game), [game])
  return (
    <span
      className={`chip ${findings.length === 0 ? "good" : "bad"}`}
      title={findings.length === 0 ? "Every kernel invariant holds in the current state (checked live, every tick)." : findings.map((f) => `${f.invariant}: ${f.detail}`).join("\n")}
    >
      {findings.length === 0 ? "✓ invariants hold" : `✗ ${findings.length} invariant violation${findings.length > 1 ? "s" : ""}`}
    </span>
  )
}

export function TopBar({ watching }: { watching: boolean }) {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const speed = useSel((s) => s.context.speed)
  const running = useSel((s) => s.matches({ game: "running" }) || s.matches({ watching: "running" }))
  if (!game) return null
  const sc = SCENARIOS[game.scenario]
  const used = humanSlots(game.flow, game.machines)
  const open = game.incidents.length
  const cmd = (c: Parameters<typeof send>[0]) => send(c)
  return (
    <header className="topbar">
      <button className="btn ghost brand" onClick={() => send(watching ? { type: "BACK" } : { type: "MENU" })} title="Back to menu">
        PROOF<b>WORKS</b>
      </button>
      <span className="muted" style={{ fontWeight: 600 }}>{watching ? `Replay · ${sc.title}` : sc.title}</span>
      <Stat k="tick" v={sc.duration > 0 ? `${game.tick}/${sc.duration}` : game.tick} />
      <Stat k="cash" v={money(game.cash)} tone={game.cash < 0 ? "bad" : undefined} />
      <Stat k="reputation" v={game.reputation} tone={game.reputation < 25 ? "bad" : undefined} />
      <div className="row" style={{ gap: 4 }}>
        <Stat k="engineers" v={`${used}/${game.staff}`} title="Staffed slots / engineers on payroll" />
        {!watching && (
          <span className="col" style={{ gap: 2 }}>
            <button className="btn small" style={{ padding: "0 6px" }} disabled={game.staff >= MAX_STAFF} onClick={() => cmd({ type: "CMD", cmd: { t: "hire" }, at: now() })} title={`Hire (${money(HIRE_FEE)})`}>+</button>
            <button className="btn small" style={{ padding: "0 6px" }} disabled={game.staff <= used} onClick={() => cmd({ type: "CMD", cmd: { t: "fire" }, at: now() })} title="Let an unassigned engineer go">−</button>
          </span>
        )}
      </div>
      <Stat k="knowledge" v={`${game.knowledge} KP`} />
      <Stat k="MRR" v={money(game.mrr)} />
      <Stat k="incidents" v={open} tone={open > 0 ? "bad" : undefined} title={`${game.stats.incidents} total`} />
      <div className="row" style={{ gap: 4 }}>
        <Stat k="tech debt" v={game.debt} tone={game.debt > 60 ? "bad" : undefined} title="Debt slows dev work and adds defects" />
        {!watching && (
          <button className="btn small" disabled={game.debt === 0 || game.cash < REFACTOR_COST} onClick={() => cmd({ type: "CMD", cmd: { t: "refactor" }, at: now() })} title={`Refactor (${money(REFACTOR_COST)})`}>
            refactor
          </button>
        )}
      </div>
      <span className="grow" />
      <AuditBadge game={game} />
      <div className="clock">
        <button className="btn small" onClick={() => send(running ? { type: "PAUSE" } : { type: "RESUME" })} aria-label={running ? "pause" : "play"} title="Space">
          {running ? "❚❚" : "▶"}
        </button>
        {!watching && (
          <button className="btn small" disabled={running} onClick={() => send({ type: "STEP", at: now() })} title="Advance one tick (.)">
            +1
          </button>
        )}
        {([1, 2, 4, 8] as const).map((s: Speed) => (
          <button key={s} className={`btn small ${speed === s ? "on" : ""}`} onClick={() => send({ type: "SPEED", speed: s })} title={`Speed ${s}×`}>
            {s}×
          </button>
        ))}
      </div>
    </header>
  )
}

// ============================================================= palette

function Palette() {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const tool = useSel((s) => s.context.tool)
  if (!game) return null
  return (
    <nav className="palette" aria-label="build palette">
      <span className="label">Build</span>
      <button className={`tool ${tool.kind === "select" ? "on" : ""}`} onClick={() => send({ type: "TOOL", tool: { kind: "select" } })}>
        <span className="glyph" style={{ background: "#94a3b8" }}>⌖</span>
        <span className="name">Select / link</span>
        <span className="kbd">Esc</span>
      </button>
      {STATION_TYPES.map((t) => {
        const s = STATIONS[t]
        const locked = s.tech !== null && !game.techs.includes(s.tech)
        const on = tool.kind === "build" && tool.type === t
        return (
          <button
            key={t}
            className={`tool ${on ? "on" : ""} ${locked ? "locked" : ""}`}
            disabled={locked}
            title={locked ? `Locked: ${s.blurb}` : s.blurb}
            onClick={() => send({ type: "TOOL", tool: on ? { kind: "select" } : { kind: "build", type: t } })}
          >
            <Glyph type={t} />
            <span className="name">{s.name}{locked ? " 🔒" : ""}</span>
            <span className="cost">{money(s.cost)}</span>
          </button>
        )
      })}
      <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
        Click a tile to build. Drag from a port (● green pass / red fail) to a station to connect. Right-click cancels.
      </p>
    </nav>
  )
}

// ================================================================ feed

const describe = (e: GameEvent): readonly [string, string] => {
  switch (e.e) {
    case "shipped":
      return [`shipped ${e.kind} #${e.job} (+${e.value})${e.escaped > 0 ? ` carrying ${e.escaped} hidden defect${e.escaped > 1 ? "s" : ""}` : ""}`, e.escaped > 0 ? "var(--warn)" : "var(--good)"]
    case "caught":
      return [`station #${e.station} caught ${e.defects} defect${e.defects > 1 ? "s" : ""} in #${e.job}`, "var(--info)"]
    case "incident":
      return [`INCIDENT #${e.id + 1}: ${DEFECT_NAMES[e.cls]} bug in production`, "var(--bad)"]
    case "resolved":
      return [`incident #${e.id + 1} resolved after ${e.ttr} ticks`, "var(--good)"]
    case "scrapped":
      return [`scrapped #${e.job}`, "var(--dim)"]
    case "learned":
      return [`lesson ${e.lesson} complete (+${e.kp} KP)`, "var(--accent)"]
    case "researched":
      return [`researched ${e.tech}`, "var(--accent)"]
    case "phase":
      return [e.reason, e.phase === "won" ? "var(--good)" : "var(--bad)"]
  }
}

function Feed() {
  const feed = useSel((s) => s.context.feed)
  const game = useSel((s) => s.context.game)
  if (!game) return null
  const recent: ReadonlyArray<FeedEntry> = feed.slice(-40).reverse()
  return (
    <footer className="feed">
      <div aria-live="polite">
        <span className="label">Event log</span>
        {recent.length === 0 && <div className="line faint">Press ▶ (Space) to start the clock.</div>}
        {recent.map((f) => {
          const [text, color] = describe(f.event)
          return (
            <div key={f.id} className="line">
              <span className="t">t{f.tick}</span>
              <span style={{ color }}>{text}</span>
            </div>
          )
        })}
      </div>
      <div>
        <span className="label">Production</span>
        {game.incidents.length === 0 && <div className="line good">All systems nominal.</div>}
        {game.incidents.map((i) => (
          <div key={i.id} className="line">
            <span className="t">t{i.openedAt}</span>
            <span className="bad">incident #{i.id + 1} ({DEFECT_NAMES[i.cls]})</span> {i.hotfix === null ? "· awaiting hotfix" : `· hotfix #${i.hotfix} in progress`}
          </div>
        ))}
        <div className="line faint">
          {game.bugs.length} latent bug{game.bugs.length === 1 ? "" : "s"} live in production · {game.stats.shipped} shipped · {game.stats.scrapped} scrapped
        </div>
      </div>
    </footer>
  )
}

function Toasts() {
  const send = useSend()
  const toasts = useSel((s) => s.context.toasts)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} role="status" onClick={() => send({ type: "TOAST.DISMISS", id: t.id })}>
          {t.text}
        </div>
      ))}
    </div>
  )
}

// ============================================================ overlays

function Briefing() {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  if (!game) return null
  const sc = SCENARIOS[game.scenario]
  const goals = goalProgress(game)
  return (
    <Modal
      narrow
      kicker={game.scenario === "daily" ? `Daily Foundry · seed ${game.seed}` : "New contract"}
      title={sc.title}
      footer={
        <>
          <button className="btn ghost" onClick={() => send({ type: "MENU" })}>Back</button>
          <button className="btn primary" autoFocus onClick={() => send({ type: "BEGIN" })}>Start</button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: 15 }}>{sc.tagline}</p>
      <ul style={{ paddingLeft: 18, margin: "10px 0" }}>
        {sc.brief.map((b) => (
          <li key={b} style={{ marginBottom: 6 }}>{b}</li>
        ))}
      </ul>
      {goals.length > 0 && (
        <>
          <div className="label" style={{ marginTop: 12 }}>To win</div>
          {goals.map((g) => (
            <div key={g.label} className="goal" style={{ marginTop: 6 }}>
              <span className="dot" />
              {g.label}
            </div>
          ))}
        </>
      )}
      {sc.duration > 0 && <p className="faint" style={{ marginTop: 12 }}>Deadline: {sc.duration} ticks. The game starts paused.</p>}
    </Modal>
  )
}

function VerifyPanel() {
  const send = useSend()
  const verifying = useSel((s) => s.matches({ game: "verifying" }))
  const v = useSel((s) => s.context.verify)
  const frame = useSel((s) => s.context.verifyFrame)
  if (verifying)
    return (
      <div className="toasts" style={{ bottom: "auto", top: 70 }}>
        <div className="toast">Model checking your factory… exploring every interleaving.</div>
      </div>
    )
  if (!v) return null
  const trace = v.violation?.trace ?? []
  return (
    <div className="card col" style={{ position: "fixed", left: 230, bottom: 146, width: 440, zIndex: 25, gap: 8, boxShadow: "0 20px 50px rgba(0,0,0,.5)" }}>
      <div className="spread">
        <b>Verify Factory · {v.items} item{v.items > 1 ? "s" : ""}</b>
        <button className="btn ghost small" onClick={() => send({ type: "VERIFY.CLOSE" })}>✕</button>
      </div>
      <div className="mono muted" style={{ fontSize: 12 }}>
        {v.states.toLocaleString()} states · {v.transitions.toLocaleString()} transitions · depth {v.depth} · {Math.round(v.ms)} ms{v.complete ? "" : " · (state limit hit)"}
      </div>
      {!v.violation ? (
        <div className="ok-banner" style={{ fontSize: 13 }}>
          {v.complete ? "No gridlock and no invariant violation in any interleaving." : "No violation found within the explored states."}{" "}
          {v.shipsPossible ? "Items can reach a Ship Gate." : <span className="bad">But no item can ever ship!</span>}
        </div>
      ) : (
        <>
          <div className="err-banner" style={{ fontSize: 13 }}>
            {v.violation.kind === "deadlock" ? "Gridlock: " : "Invariant violated: "}
            <b>{v.violation.name}</b>. The floor is showing the counterexample — step through it:
          </div>
          <div className="row">
            <button className="btn small" disabled={frame <= 0} onClick={() => send({ type: "VERIFY.FRAME", frame: frame - 1 })}>◀</button>
            <input
              type="range"
              min={0}
              max={trace.length - 1}
              value={frame}
              className="grow"
              aria-label="counterexample step"
              onChange={(e) => send({ type: "VERIFY.FRAME", frame: Number(e.target.value) })}
            />
            <button className="btn small" disabled={frame >= trace.length - 1} onClick={() => send({ type: "VERIFY.FRAME", frame: frame + 1 })}>▶</button>
          </div>
          <div className="mono" style={{ fontSize: 12 }}>
            step {frame}/{trace.length - 1}: {trace[frame]?.[0] ?? ""}
          </div>
        </>
      )}
    </div>
  )
}

function Debrief() {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const submit = useSel((s) => s.context.submit)
  const sending = useSel((s) => s.matches({ game: { debrief: "sending" } }))
  const log = useSel((s) => s.context.log)
  if (!game) return null
  const sc = SCENARIOS[game.scenario]
  const d = dora(game)
  const won = game.phase === "won"
  const ranked = game.scenario !== "sandbox"
  return (
    <Modal
      kicker={won ? "Contract complete" : "Contract lost"}
      title={game.outcome ?? sc.title}
      footer={
        <>
          <button className="btn ghost" onClick={() => send({ type: "MENU" })}>Menu</button>
          <button className="btn" onClick={() => send({ type: "RETRY", seed: freshSeed(), at: now() })}>Retry</button>
          {won && sc.next && (
            <button className="btn primary" onClick={() => send({ type: "NEXT", seed: freshSeed(), at: now() })}>
              Next: {SCENARIOS[sc.next].title} →
            </button>
          )}
        </>
      }
    >
      <div className="split">
        <div className="col">
          <div className="tiles">
            <Tile k="Score" v={score(game).toLocaleString()} tone={won ? "good" : undefined} />
            <Tile k="Shipped" v={game.stats.shipped} n={`${game.stats.features} features`} />
            <Tile k="Incidents" v={game.stats.incidents} tone={game.stats.incidents > 0 ? "bad" : "good"} />
            <Tile k="Cash" v={money(game.cash)} />
            <Tile k="Lead time" v={fixed(d.leadTime)} n="ticks" />
            <Tile k="Change failure" v={pct(d.changeFailureRate)} />
          </div>
        </div>
        <div className="col">
          <span className="label">Verified leaderboard</span>
          <p className="muted" style={{ fontSize: 13 }}>
            Your run is a replay of {log.length.toLocaleString()} log entries. The server re-simulates every command with the same kernel — including your lesson
            answers — and only then records the score. There is nothing to trust and nothing to fake.
          </p>
          {ranked ? (
            <>
              <button className="btn primary" disabled={sending || submit.status === "done"} onClick={() => send({ type: "SUBMIT" })}>
                {sending ? "Verifying…" : submit.status === "done" ? "Submitted" : "Submit replay"}
              </button>
              {submit.result && (
                <div className="ok-banner" style={{ fontSize: 13 }}>
                  Verified ✓ score {submit.result.score.toLocaleString()} · rank #{submit.result.rank} · your best {submit.result.best.toLocaleString()}
                  {submit.result.duplicate ? " (identical replay already on file)" : ""}
                </div>
              )}
              {submit.error && <div className="err-banner" style={{ fontSize: 13 }}>Could not submit: {submit.error}</div>}
            </>
          ) : (
            <span className="faint">Sandbox runs are not ranked.</span>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ============================================================ keyboard

function useKeys(watching: boolean) {
  const actor = AppCtx.useActorRef()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const snap = actor.getSnapshot()
      if (e.key === " ") {
        e.preventDefault()
        const running = snap.matches({ game: "running" }) || snap.matches({ watching: "running" })
        actor.send(running ? { type: "PAUSE" } : { type: "RESUME" })
      } else if (e.key >= "1" && e.key <= "4") {
        actor.send({ type: "SPEED", speed: ([1, 2, 4, 8] as const)[Number(e.key) - 1]! })
      } else if (watching) {
        return
      } else if (e.key === "Escape") {
        actor.send({ type: "TOOL", tool: { kind: "select" } })
        actor.send({ type: "SELECT", id: null })
      } else if (e.key === ".") {
        actor.send({ type: "STEP", at: now() })
      } else if ((e.key === "Delete" || e.key === "Backspace") && snap.context.selected !== null) {
        actor.send({ type: "CMD", cmd: { t: "demolish", id: snap.context.selected }, at: now() })
        actor.send({ type: "SELECT", id: null })
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [actor, watching])
}

// ================================================================ shell

export function GameScreen() {
  const briefing = useSel((s) => s.matches({ game: "briefing" }))
  const lesson = useSel((s) => s.matches({ game: "lesson" }))
  const debrief = useSel((s) => s.matches({ game: "debrief" }))
  useKeys(false)
  return (
    <div className="shell">
      <TopBar watching={false} />
      <div className="middle">
        <Palette />
        <Floor interactive={!debrief} />
        <Side />
      </div>
      <Feed />
      <Toasts />
      <VerifyPanel />
      {briefing && <Briefing />}
      {lesson && <LessonModal />}
      {debrief && <Debrief />}
    </div>
  )
}

export function WatchScreen() {
  const ended = useSel((s) => s.matches({ watching: "ended" }))
  const send = useSend()
  useKeys(true)
  return (
    <div className="shell">
      <TopBar watching />
      <div className="middle" style={{ gridTemplateColumns: "1fr 330px" }}>
        <Floor interactive={false} />
        <Side />
      </div>
      <Feed />
      {ended && (
        <div className="toasts" style={{ bottom: 150 }}>
          <div className="toast good">
            Replay finished. <button className="btn small" onClick={() => send({ type: "BACK" })}>Back to leaderboard</button>
          </div>
        </div>
      )}
    </div>
  )
}
