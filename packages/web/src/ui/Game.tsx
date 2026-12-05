import { useEffect, useMemo } from "react"
import {
  CAMPAIGN,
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
  type ScenarioId,
  type State,
} from "./kernel.ts"
import { freshSeed, now } from "../effects.ts"
import type { Ev, FeedEntry, Speed } from "../machine.ts"
import { ITEM } from "../theme.ts"
import { Floor } from "./Floor.tsx"
import { LessonModal } from "./Lessons.tsx"
import { Side } from "./Side.tsx"
import { NavItem, NavSection, Scrim, SheetHead, Sidebar, TabBar, type Tab } from "./Shell.tsx"
import { Glyph, Kbd, Modal, Tile, fixed, money, pct } from "./common.tsx"
import { AppCtx, useSel, useSend } from "./ctx.ts"
import { Icon, LogoMark, StatusIcon, type IconName } from "./icons.tsx"

const boardOf = (scenario: ScenarioId, dailyBoard: string | null): string | null =>
  scenario === "sandbox" ? null : scenario === "daily" ? dailyBoard : `contract:${scenario}`

const contractLabel = (scenario: ScenarioId): string => {
  const k = CAMPAIGN.indexOf(scenario)
  return k >= 0 ? `PW-${k + 1}` : scenario === "daily" ? "Daily" : "Sandbox"
}

// ============================================================ sidebar

function GameSidebar() {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const tool = useSel((s) => s.context.tool)
  const daily = useSel((s) => s.context.daily)
  if (!game) return null
  const board = boardOf(game.scenario, daily?.board ?? null)
  return (
    <Sidebar onHome={() => send({ type: "MENU" })} sub={contractLabel(game.scenario)} sheetTitle={`Build · ${money(game.cash)}`}>
      <NavItem className="nav-top" icon="home" onClick={() => send({ type: "MENU" })}>Home</NavItem>
      {board && (
        <NavItem className="nav-top" icon="trophy" onClick={() => { send({ type: "MENU" }); send({ type: "BOARD", board }) }}>
          Leaderboard
        </NavItem>
      )}
      <NavSection className="hide-md" right={<span className="faint" style={{ fontSize: 11 }}>{money(game.cash)}</span>}>Build</NavSection>
      <NavItem icon="cursor" on={tool.kind === "select"} meta={<span className="hide-md"><Kbd>Esc</Kbd></span>} onClick={() => send({ type: "TOOL", tool: { kind: "select" } })}>
        Select and link
      </NavItem>
      {STATION_TYPES.map((t) => {
        const s = STATIONS[t]
        const locked = s.tech !== null && !game.techs.includes(s.tech)
        const on = tool.kind === "build" && tool.type === t
        return (
          <NavItem
            key={t}
            lead={<Glyph type={t} size={20} />}
            on={on}
            disabled={locked}
            title={locked ? `Locked: ${s.blurb}` : s.blurb}
            meta={locked ? <Icon name="lock" size={12} /> : money(s.cost)}
            onClick={() => send({ type: "TOOL", tool: on ? { kind: "select" } : { kind: "build", type: t } })}
          >
            {s.name}
          </NavItem>
        )
      })}
      <p className="hint" style={{ marginTop: 10 }}>
        <span className="hide-md">Pick a station and click the floor to build. Drag from a <span className="good">pass</span> or <span className="bad">fail</span> port onto a station to link it. Right-click cancels.</span>
        <span className="only-md">Pick a station, then tap a free tile to build. Tap a station to staff it and connect its outputs. Drag the floor to pan.</span>
      </p>
    </Sidebar>
  )
}

// ============================================================= header

function AuditBadge({ game }: { game: State }) {
  const findings = useMemo(() => audit(game), [game])
  const ok = findings.length === 0
  return (
    <span
      className={`chip audit ${ok ? "good" : "bad"}`}
      title={ok ? "Every kernel invariant holds in the current state (checked live, every tick)." : findings.map((f) => `${f.invariant}: ${f.detail}`).join("\n")}
      aria-label={ok ? "Invariants hold" : `${findings.length} invariant violations`}
    >
      <Icon name={ok ? "shieldCheck" : "alert"} size={12} />
      <span className="txt">{ok ? "Invariants hold" : `${findings.length} invariant violation${findings.length > 1 ? "s" : ""}`}</span>
    </span>
  )
}

function StatusChip() {
  const state = useSel((s) =>
    s.matches({ game: "running" }) || s.matches({ watching: "running" })
      ? "running"
      : s.matches({ game: "debrief" })
        ? "finished"
        : s.matches({ game: "briefing" })
          ? "briefing"
          : s.matches({ watching: "ended" })
            ? "ended"
            : "paused",
  )
  const tone = state === "running" ? "accent" : state === "finished" || state === "ended" ? "good" : ""
  return (
    <span className={`chip ${tone}`}>
      {state === "running" && <span className="dot" style={{ background: "var(--accent-hi)" }} />}
      {state === "running" ? "Running" : state === "finished" ? "Finished" : state === "briefing" ? "Briefing" : state === "ended" ? "Replay ended" : "Paused"}
    </span>
  )
}

export function TopBar({ watching }: { watching: boolean }) {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const speed = useSel((s) => s.context.speed)
  const watchTitle = useSel((s) => s.context.watch?.title ?? "Replay")
  const running = useSel((s) => s.matches({ game: "running" }) || s.matches({ watching: "running" }))
  if (!game) return null
  const sc = SCENARIOS[game.scenario]
  const section = watching ? "Leaderboard" : CAMPAIGN.includes(game.scenario) ? "Campaign" : game.scenario === "daily" ? "Daily Foundry" : "Free play"
  return (
    <header className="topbar">
      <button className="home" aria-label={watching ? "back to leaderboard" : "home"} onClick={() => send(watching ? { type: "BACK" } : { type: "MENU" })}>
        <LogoMark size={22} />
      </button>
      <nav className="crumbs grow" aria-label="breadcrumb">
        <span className="section hide-md"><Icon name={watching ? "trophy" : CAMPAIGN.includes(game.scenario) ? "layers" : game.scenario === "daily" ? "calendar" : "box"} size={14} /></span>
        <button className="section" onClick={() => send(watching ? { type: "BACK" } : { type: "MENU" })}>{section}</button>
        <span className="chev"><Icon name="chevronRight" size={12} /></span>
        <span className="here">{watching ? `${watchTitle} · ${sc.title}` : sc.title}</span>
        <StatusChip />
      </nav>
      <AuditBadge game={game} />
      <div className="seg" role="group" aria-label="playback">
        <button onClick={() => send(running ? { type: "PAUSE" } : { type: "RESUME" })} aria-label={running ? "pause" : "play"} title="Play / pause (Space)">
          <Icon name={running ? "pause" : "play"} size={13} />
        </button>
        {!watching && (
          <button className="hide-sm" disabled={running} onClick={() => send({ type: "STEP", at: now() })} aria-label="step" title="Advance one tick (.)">
            <Icon name="step" size={13} />
          </button>
        )}
      </div>
      <div className="seg" role="group" aria-label="speed">
        {([1, 2, 4, 8] as const).map((s: Speed, k) => (
          <button key={s} className={speed === s ? "on" : ""} onClick={() => send({ type: "SPEED", speed: s })} title={`Speed ${s}× (${k + 1})`}>
            {s}×
          </button>
        ))}
      </div>
    </header>
  )
}

function Prop({ icon, k, v, tone, title, children }: { icon: IconName; k: string; v: string | number; tone?: "bad" | "good"; title?: string; children?: React.ReactNode }) {
  return (
    <div className={`prop${tone ? ` ${tone}` : ""}`} title={title}>
      <Icon name={icon} size={13} />
      <span className="v">{v}</span>
      <span className="k">{k}</span>
      {children}
    </div>
  )
}

export function PropsStrip({ watching }: { watching: boolean }) {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  if (!game) return null
  const sc = SCENARIOS[game.scenario]
  const used = humanSlots(game.flow, game.machines)
  const open = game.incidents.length
  const cmd = (c: Ev) => send(c)
  return (
    <div className="props">
      <Prop icon="clock" k="tick" v={sc.duration > 0 ? `${game.tick} / ${sc.duration}` : game.tick}>
        {sc.duration > 0 && (
          <span className="progress bar" aria-hidden="true">
            <div style={{ width: `${Math.min(100, (100 * game.tick) / sc.duration)}%` }} />
          </span>
        )}
      </Prop>
      <Prop icon="coins" k="cash" v={money(game.cash)} tone={game.cash < 0 ? "bad" : undefined} />
      <Prop icon="star" k="reputation" v={game.reputation} tone={game.reputation < 25 ? "bad" : undefined} />
      <Prop icon="users" k="engineers" v={`${used}/${game.staff}`} title="Staffed slots / engineers on payroll">
        {!watching && (
          <span className="acts">
            <button disabled={game.staff <= used} onClick={() => cmd({ type: "CMD", cmd: { t: "fire" }, at: now() })} aria-label="let an engineer go" title="Let an unassigned engineer go">
              <Icon name="minus" size={11} />
            </button>
            <button disabled={game.staff >= MAX_STAFF} onClick={() => cmd({ type: "CMD", cmd: { t: "hire" }, at: now() })} aria-label="hire an engineer" title={`Hire (${money(HIRE_FEE)})`}>
              <Icon name="plus" size={11} />
            </button>
          </span>
        )}
      </Prop>
      <Prop icon="bulb" k="KP" v={game.knowledge} title="Knowledge points, earned from lessons" />
      <Prop icon="trend" k="MRR" v={money(game.mrr)} />
      <Prop icon="alert" k={open === 1 ? "incident" : "incidents"} v={open} tone={open > 0 ? "bad" : undefined} title={`${game.stats.incidents} total`} />
      <Prop icon="layers" k="debt" v={game.debt} tone={game.debt > 60 ? "bad" : undefined} title="Tech debt slows dev work and adds defects">
        {!watching && (
          <button className="link-btn" disabled={game.debt === 0 || game.cash < REFACTOR_COST} onClick={() => cmd({ type: "CMD", cmd: { t: "refactor" }, at: now() })} title={`Refactor (${money(REFACTOR_COST)})`}>
            Refactor
          </button>
        )}
      </Prop>
    </div>
  )
}

// ============================================================ activity

const describe = (e: GameEvent): readonly [React.ReactNode, string] => {
  switch (e.e) {
    case "shipped":
      return [
        <>
          Shipped {e.kind} <b>#{e.job}</b> <span className="faint">+{e.value}</span>
          {e.escaped > 0 && <span className="warn"> · {e.escaped} hidden defect{e.escaped > 1 ? "s" : ""}</span>}
        </>,
        e.escaped > 0 ? "var(--warn)" : "var(--good)",
      ]
    case "caught":
      return [<>Station #{e.station} caught {e.defects} defect{e.defects > 1 ? "s" : ""} in <b>#{e.job}</b></>, "var(--info)"]
    case "incident":
      return [<><b className="bad">Incident #{e.id + 1}</b> · {DEFECT_NAMES[e.cls]} bug in production</>, "var(--bad)"]
    case "resolved":
      return [<>Incident #{e.id + 1} resolved after {e.ttr} ticks</>, "var(--good)"]
    case "scrapped":
      return [<>Scrapped <b>#{e.job}</b></>, "var(--faint)"]
    case "learned":
      return [<>Completed lesson <b>{e.lesson}</b> <span className="faint">+{e.kp} KP</span></>, "var(--accent-hi)"]
    case "researched":
      return [<>Researched <b>{e.tech}</b></>, "var(--accent-hi)"]
    case "phase":
      return [<b>{e.reason}</b>, e.phase === "won" ? "var(--good)" : "var(--bad)"]
  }
}

export function Activity() {
  const feed = useSel((s) => s.context.feed)
  const game = useSel((s) => s.context.game)
  if (!game) return null
  const recent: ReadonlyArray<FeedEntry> = feed.slice(-50).reverse()
  return (
    <div className="activity">
      <SheetHead title="Activity" icon="activity" />
      <section aria-live="polite" aria-label="activity">
        <header>
          <Icon name="activity" size={14} />
          Event log
          <span className="meta">{game.stats.shipped} shipped · {game.stats.scrapped} scrapped</span>
        </header>
        <div className="list">
          {recent.length === 0 && (
            <div className="empty">
              <span className="hide-md">Press <Kbd>Space</Kbd> to start the clock.</span>
              <span className="only-md">Press play to start the clock.</span>
            </div>
          )}
          {recent.map((f) => {
            const [text, color] = describe(f.event)
            return (
              <div key={f.id} className="ev">
                <span className="dot" style={{ background: color }} />
                <span className="txt">{text}</span>
                <span className="t">t{f.tick}</span>
              </div>
            )
          })}
        </div>
      </section>
      <section aria-label="production">
        <header>
          <Icon name="rocket" size={14} />
          Production
          <span className="meta">{game.bugs.length} latent bug{game.bugs.length === 1 ? "" : "s"}</span>
        </header>
        <div className="list">
          {game.incidents.length === 0 && (
            <div className="ev">
              <span className="dot" style={{ background: "var(--good)" }} />
              <span className="txt">All systems operational</span>
              <span />
            </div>
          )}
          {game.incidents.map((i) => (
            <div key={i.id} className="ev">
              <span className="dot" style={{ background: "var(--bad)" }} />
              <span className="txt">
                <b className="bad">Incident #{i.id + 1}</b> · {DEFECT_NAMES[i.cls]} · {i.hotfix === null ? "awaiting hotfix" : `hotfix #${i.hotfix} in progress`}
              </span>
              <span className="t">t{i.openedAt}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function FloorLegend() {
  return (
    <div className="floor-hud" aria-hidden="true">
      <span className="chip"><span className="dot" style={{ background: ITEM.feature }} />feature</span>
      <span className="chip"><span className="dot" style={{ background: ITEM.bug }} />bug fix</span>
      <span className="chip"><span className="dot" style={{ background: ITEM.hotfix }} />hotfix</span>
    </div>
  )
}

function Toasts() {
  const send = useSend()
  const toasts = useSel((s) => s.context.toasts)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <button key={t.id} className={`toast ${t.tone}`} role="status" onClick={() => send({ type: "TOAST.DISMISS", id: t.id })}>
          <Icon name={t.tone === "bad" ? "alert" : t.tone === "good" ? "check" : "bolt"} size={15} />
          <span>{t.text}</span>
        </button>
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
      kicker={game.scenario === "daily" ? `Daily Foundry · seed ${game.seed}` : `${contractLabel(game.scenario)} · New contract`}
      kickerIcon={game.scenario === "daily" ? "calendar" : "layers"}
      title={sc.title}
      hints={<><Kbd>↵</Kbd> start</>}
      footer={
        <>
          <button className="btn ghost" onClick={() => send({ type: "MENU" })}>Back</button>
          <button className="btn primary" autoFocus onClick={() => send({ type: "BEGIN" })}>
            Start contract <Icon name="arrowRight" size={14} />
          </button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: 14 }}>{sc.tagline}</p>
      <ul style={{ margin: "12px 0" }}>
        {sc.brief.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
      {goals.length > 0 && (
        <div className="card col" style={{ gap: 6, marginTop: 14 }}>
          <span className="label">To fulfil the contract</span>
          {goals.map((g) => (
            <div key={g.label} className="goal">
              <StatusIcon status="todo" />
              {g.label}
            </div>
          ))}
        </div>
      )}
      {sc.duration > 0 && <p className="faint" style={{ marginTop: 12, fontSize: 12 }}>Deadline: {sc.duration} ticks. The clock starts paused.</p>}
    </Modal>
  )
}

function VerifyCard() {
  const send = useSend()
  const verifying = useSel((s) => s.matches({ game: "verifying" }))
  const v = useSel((s) => s.context.verify)
  const frame = useSel((s) => s.context.verifyFrame)
  if (verifying)
    return (
      <div className="float-card">
        <div className="row"><span className="spinner" /><b className="strong">Model checking your factory…</b></div>
        <span className="muted" style={{ fontSize: 12 }}>Exploring every interleaving of items through the current layout.</span>
      </div>
    )
  if (!v) return null
  const trace = v.violation?.trace ?? []
  return (
    <div className="float-card">
      <div className="spread">
        <span className="row strong"><Icon name="sparkles" size={15} />Verify Factory · {v.items} item{v.items > 1 ? "s" : ""}</span>
        <button className="btn ghost small icon-only" onClick={() => send({ type: "VERIFY.CLOSE" })} aria-label="close"><Icon name="x" size={14} /></button>
      </div>
      <div className="mono faint" style={{ fontSize: 11.5 }}>
        {v.states.toLocaleString()} states · {v.transitions.toLocaleString()} transitions · depth {v.depth} · {Math.round(v.ms)} ms{v.complete ? "" : " · state limit hit"}
      </div>
      {!v.violation ? (
        <div className="ok-banner">
          <Icon name="shieldCheck" size={15} />
          <span>
            {v.complete ? "No gridlock and no invariant violation in any interleaving." : "No violation found within the explored states."}{" "}
            {v.shipsPossible ? "Items can reach a Ship Gate." : <b>But no item can ever ship.</b>}
          </span>
        </div>
      ) : (
        <>
          <div className="err-banner">
            <Icon name="alert" size={15} />
            <span>
              {v.violation.kind === "deadlock" ? "Gridlock: " : "Invariant violated: "}
              <b>{v.violation.name}</b>. The floor shows the counterexample; step through it.
            </span>
          </div>
          <div className="row">
            <button className="btn small icon-only" disabled={frame <= 0} onClick={() => send({ type: "VERIFY.FRAME", frame: frame - 1 })} aria-label="previous step"><Icon name="chevronLeft" size={13} /></button>
            <input type="range" min={0} max={trace.length - 1} value={frame} className="grow" aria-label="counterexample step" onChange={(e) => send({ type: "VERIFY.FRAME", frame: Number(e.target.value) })} />
            <button className="btn small icon-only" disabled={frame >= trace.length - 1} onClick={() => send({ type: "VERIFY.FRAME", frame: frame + 1 })} aria-label="next step"><Icon name="chevronRight" size={13} /></button>
          </div>
          <div className="mono" style={{ fontSize: 11.5 }}>
            <span className="faint">step {frame}/{trace.length - 1}</span> {trace[frame]?.[0] ?? ""}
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
      kicker={won ? "Contract fulfilled" : "Contract lost"}
      kickerIcon={won ? "check" : "alert"}
      title={game.outcome ?? sc.title}
      footer={
        <>
          <button className="btn ghost" onClick={() => send({ type: "MENU" })}>Home</button>
          <button className="btn" onClick={() => send({ type: "RETRY", seed: freshSeed(), at: now() })}><Icon name="replay" size={14} />Retry</button>
          {won && sc.next && (
            <button className="btn primary" onClick={() => send({ type: "NEXT", seed: freshSeed(), at: now() })}>
              Next: {SCENARIOS[sc.next].title} <Icon name="arrowRight" size={14} />
            </button>
          )}
        </>
      }
    >
      <div className="split">
        <div className="tiles" style={{ alignSelf: "start" }}>
          <Tile k="Score" v={score(game).toLocaleString()} tone={won ? "good" : undefined} />
          <Tile k="Shipped" v={game.stats.shipped} n={`${game.stats.features} features`} />
          <Tile k="Incidents" v={game.stats.incidents} tone={game.stats.incidents > 0 ? "bad" : "good"} />
          <Tile k="Cash" v={money(game.cash)} />
          <Tile k="Lead time" v={fixed(d.leadTime)} n="ticks" />
          <Tile k="Change failure" v={pct(d.changeFailureRate)} />
        </div>
        <div className="col" style={{ gap: 10 }}>
          <span className="row strong"><Icon name="shieldCheck" size={15} />Verified leaderboard</span>
          <p className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
            Your run is a replay of {log.length.toLocaleString()} log entries. The server re-simulates every command, lesson answers included, with the same
            deterministic kernel before it records a score. There is nothing to trust and nothing to fake.
          </p>
          {ranked ? (
            <>
              <button className="btn primary large" disabled={sending || submit.status === "done"} onClick={() => send({ type: "SUBMIT" })}>
                {sending ? <><span className="spinner" />Verifying on the server…</> : submit.status === "done" ? <><Icon name="check" size={15} />Submitted</> : <><Icon name="trophy" size={15} />Submit replay</>}
              </button>
              {submit.result && (
                <div className="ok-banner">
                  <Icon name="check" size={15} />
                  <span>
                    Verified. Score <b>{submit.result.score.toLocaleString()}</b> · rank <b>#{submit.result.rank}</b> · your best {submit.result.best.toLocaleString()}
                    {submit.result.duplicate ? " (identical replay already on file)" : ""}
                  </span>
                </div>
              )}
              {submit.error && <div className="err-banner"><Icon name="alert" size={15} /><span>Could not submit: {submit.error}</span></div>}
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
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const snap = actor.getSnapshot()
      if (snap.context.palette.open) return
      if (e.key === "Enter" && snap.matches({ game: "briefing" })) {
        e.preventDefault()
        actor.send({ type: "BEGIN" })
      } else if (e.key === " ") {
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

// ============================================================== screens

/** On phones, a pill over the floor while a build tool is armed. */
function BuildHint() {
  const send = useSend()
  const tool = useSel((s) => s.context.tool)
  if (tool.kind !== "build") return null
  const spec = STATIONS[tool.type]
  return (
    <div className="build-hint only-md" role="status">
      <Icon name="grid" size={13} />
      <span>Tap a free tile to build <b>{spec.name}</b> · {money(spec.cost)}</span>
      <button aria-label="cancel building" onClick={() => send({ type: "TOOL", tool: { kind: "select" } })}><Icon name="x" size={13} /></button>
    </div>
  )
}

/** The phone tab bar. Each tab opens one sheet; tapping the open one closes it. */
function GameTabs({ watching }: { readonly watching: boolean }) {
  const send = useSend()
  const sheet = useSel((s) => s.context.sheet)
  const open = useSel((s) => s.context.game?.incidents.length ?? 0)
  const toggle = (to: "build" | "activity" | "panel") => () => send({ type: "SHEET", sheet: sheet === to ? null : to })
  const tabs: ReadonlyArray<Tab> = [
    { id: "build", label: watching ? "Replay" : "Build", icon: watching ? "replay" : "grid", on: sheet === "build", onClick: toggle("build") },
    { id: "activity", label: "Activity", icon: "activity", on: sheet === "activity", badge: open, onClick: toggle("activity") },
    { id: "panel", label: "Details", icon: "book", on: sheet === "panel", onClick: toggle("panel") },
    { id: "search", label: "Search", icon: "search", on: false, onClick: () => send({ type: "PALETTE.OPEN" }) },
  ]
  return <TabBar tabs={tabs} />
}

export function GameScreen() {
  const briefing = useSel((s) => s.matches({ game: "briefing" }))
  const lesson = useSel((s) => s.matches({ game: "lesson" }))
  const debrief = useSel((s) => s.matches({ game: "debrief" }))
  const sheet = useSel((s) => s.context.sheet)
  const selected = useSel((s) => s.context.selected)
  useKeys(false)
  return (
    <div className="app" data-sheet={sheet ?? undefined} data-selected={selected !== null ? "" : undefined}>
      <GameSidebar />
      <main className="main">
        <TopBar watching={false} />
        <PropsStrip watching={false} />
        <div className="work">
          <div className="stage">
            <Floor interactive={!debrief}>
              <FloorLegend />
              <BuildHint />
              <VerifyCard />
            </Floor>
            <Activity />
          </div>
          <Side />
        </div>
      </main>
      <Scrim />
      <GameTabs watching={false} />
      <Toasts />
      {briefing && <Briefing />}
      {lesson && <LessonModal />}
      {debrief && <Debrief />}
    </div>
  )
}

function WatchSidebar() {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const title = useSel((s) => s.context.watch?.title ?? "Replay")
  const left = useSel((s) => s.context.watch?.queue.length ?? 0)
  if (!game) return null
  const sc = SCENARIOS[game.scenario]
  return (
    <Sidebar onHome={() => { send({ type: "BACK" }); send({ type: "BACK" }) }} sheetTitle="Replay">
      <NavItem className="nav-top" icon="home" onClick={() => { send({ type: "BACK" }); send({ type: "BACK" }) }}>Home</NavItem>
      <NavItem icon="chevronLeft" onClick={() => send({ type: "BACK" })}>Back to leaderboard</NavItem>
      <NavSection>Replay</NavSection>
      <div className="col" style={{ padding: "4px 8px", gap: 8 }}>
        <div className="kv"><span className="k">Player</span><span className="v">{title}</span></div>
        <div className="kv"><span className="k">Contract</span><span className="v">{sc.title}</span></div>
        <div className="kv"><span className="k">Seed</span><span className="v mono">{game.seed}</span></div>
        <div className="kv"><span className="k">Score so far</span><span className="v num">{score(game).toLocaleString()}</span></div>
        <div className="kv"><span className="k">Log left</span><span className="v num">{left}</span></div>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>
        This run is re-simulated in your browser from its replay log, with the same kernel the server used to verify it.
      </p>
    </Sidebar>
  )
}

export function WatchScreen() {
  const ended = useSel((s) => s.matches({ watching: "ended" }))
  const send = useSend()
  const sheet = useSel((s) => s.context.sheet)
  const selected = useSel((s) => s.context.selected)
  useKeys(true)
  return (
    <div className="app watch" data-sheet={sheet ?? undefined} data-selected={selected !== null ? "" : undefined}>
      <WatchSidebar />
      <main className="main">
        <TopBar watching />
        <PropsStrip watching />
        <div className="work">
          <div className="stage">
            <Floor interactive={false}>
              <FloorLegend />
              {ended && (
                <div className="float-card">
                  <span className="row strong"><Icon name="check" size={15} />Replay finished</span>
                  <span className="muted" style={{ fontSize: 12.5 }}>Every command replayed and every invariant held along the way.</span>
                  <div className="row">
                    <button className="btn primary small" onClick={() => send({ type: "BACK" })}><Icon name="chevronLeft" size={13} />Back to leaderboard</button>
                  </div>
                </div>
              )}
            </Floor>
            <Activity />
          </div>
          <Side />
        </div>
      </main>
      <Scrim />
      <GameTabs watching />
    </div>
  )
}
