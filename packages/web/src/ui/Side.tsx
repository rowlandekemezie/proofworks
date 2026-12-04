import {
  DEFECT_NAMES,
  DETECTION,
  Flow,
  LESSONS_META,
  SCENARIOS,
  STATIONS,
  TECHS,
  TECH_ORDER,
  averageWip,
  dora,
  goalProgress,
  humanSlots,
  little,
  workFor,
  type Command,
  type LessonId,
  type State,
} from "./kernel.ts"
import { now } from "../effects.ts"
import { Glyph, Spark, Stepper, Tile, fixed, money, pct } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"

const BIT_TYPES = [
  ["unit", 1],
  ["prop", 2],
  ["model", 4],
  ["proof", 8],
  ["review", 16],
] as const

// ============================================================ inspector

export function Inspector({ game, id }: { game: State; id: number }) {
  const send = useSend()
  const m = game.machines.find((x) => x.id === id)
  const st = Flow.station(game.flow, id)
  if (!m || !st) return null
  const spec = STATIONS[m.type]
  const cmd = (c: Command) => send({ type: "CMD", cmd: c, at: now() })
  const used = humanSlots(game.flow, game.machines)
  const name = (sid: number) => {
    const t = game.machines.find((x) => x.id === sid)
    return t ? `${STATIONS[t.type].name} #${sid}` : `#${sid}`
  }
  const out0 = Flow.linkAt(game.flow, id, 0)
  const out1 = Flow.linkAt(game.flow, id, 1)
  const jobs = new Map(game.jobs.map((j) => [j.id, j]))
  const inside = [...st.proc.map((i) => [i, "working"] as const), ...st.queue.map((i) => [i, "queued"] as const), ...(st.out ? [[st.out.item, st.out.port === 0 ? "→ pass" : "→ fail"] as const] : [])]
  const detect = m.type in DETECTION ? DETECTION[m.type as keyof typeof DETECTION] : null

  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row">
        <Glyph type={m.type} size={36} />
        <div className="grow">
          <div style={{ fontWeight: 650 }}>
            {spec.name} <span className="faint mono">#{id}</span>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>{spec.blurb}</div>
        </div>
        <button className="btn ghost small" onClick={() => send({ type: "SELECT", id: null })} aria-label="close inspector">✕</button>
      </div>

      {m.type !== "inbox" && (
        <div className="spread">
          <span className="label">WIP limit (queue)</span>
          <Stepper
            label="WIP limit"
            value={`${st.queue.length}/${st.cap}`}
            onDec={() => cmd({ t: "wip", id, cap: st.cap - 1 })}
            onInc={() => cmd({ t: "wip", id, cap: st.cap + 1 })}
            decDisabled={st.cap <= 0}
            incDisabled={st.cap >= Flow.MAXCAP}
          />
        </div>
      )}

      {spec.crew !== "none" && (
        <div className="spread">
          <span className="label">
            {spec.crew === "human" ? `Engineers (${used}/${game.staff} staffed)` : `Runners (+${money(spec.slotPrice)} each)`}
          </span>
          <Stepper
            label="slots"
            value={`${st.slots}/${spec.maxSlots}`}
            onDec={() => cmd({ t: "crew", id, n: st.slots - 1 })}
            onInc={() => cmd({ t: "crew", id, n: st.slots + 1 })}
            decDisabled={st.slots <= 0}
            incDisabled={st.slots >= spec.maxSlots}
          />
        </div>
      )}
      {spec.crew !== "none" && st.slots === 0 && <div className="err-banner" style={{ fontSize: 12 }}>No crew: this station does nothing.</div>}

      {m.type === "ship" && (
        <div className="col" style={{ gap: 6 }}>
          <span className="label">Gate policy — every shipped item must have passed:</span>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {BIT_TYPES.map(([t, bit]) => (
              <button
                key={t}
                className={`btn small ${st.param & bit ? "on" : ""}`}
                onClick={() => cmd({ t: "gate", id, mask: st.param ^ bit })}
                title={STATIONS[t].blurb}
              >
                {st.param & bit ? "☑" : "☐"} {STATIONS[t].name}
              </button>
            ))}
          </div>
          <div className="faint" style={{ fontSize: 12 }}>
            Items that fail the policy are rejected out of the red port. Unrouted rejects block the gate.
          </div>
        </div>
      )}

      {detect && (
        <div className="col" style={{ gap: 4 }}>
          <span className="label">Catch rate by defect class</span>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            {detect.map((d, k) => (
              <span key={k} className="chip" title={DEFECT_NAMES[k]}>
                {DEFECT_NAMES[k]} {Math.round(d / 10)}%
              </span>
            ))}
          </div>
        </div>
      )}

      {(st.kind !== Flow.Kind.deploy && st.kind !== Flow.Kind.discard) || out1 ? (
        <div className="col" style={{ gap: 4 }}>
          <span className="label">Outputs</span>
          {st.kind !== Flow.Kind.deploy && (
            <div className="spread" style={{ fontSize: 13 }}>
              <span><span className="good">●</span> {st.kind === Flow.Kind.check ? "pass" : "out"} → {out0 ? name(out0.to) : <span className="bad">not connected</span>}</span>
              {out0 && <button className="btn small ghost" onClick={() => cmd({ t: "unlink", from: id, port: 0 })}>unlink</button>}
            </div>
          )}
          {(st.kind === Flow.Kind.check || st.kind === Flow.Kind.deploy) && (
            <div className="spread" style={{ fontSize: 13 }}>
              <span><span className="bad">●</span> {st.kind === Flow.Kind.check ? "fail" : "reject"} → {out1 ? name(out1.to) : <span className="faint">not connected</span>}</span>
              {out1 && <button className="btn small ghost" onClick={() => cmd({ t: "unlink", from: id, port: 1 })}>unlink</button>}
            </div>
          )}
          <span className="faint" style={{ fontSize: 12 }}>Drag from a port on the floor to another station to connect.</span>
        </div>
      ) : null}

      {inside.length > 0 && (
        <div className="col" style={{ gap: 4 }}>
          <span className="label">Inside ({inside.length})</span>
          <div className="items">
            {inside.slice(0, 10).map(([iid, where]) => {
              const j = jobs.get(iid)
              if (!j) return null
              const known = j.known.reduce((a, b) => a + b, 0)
              const color = j.incident !== null ? "#fb7185" : j.kind === "bug" ? "#38bdf8" : "#fbbf24"
              const total = workFor(m.type, j, game.techs)
              return (
                <div className="item" key={iid}>
                  <span className="k" style={{ background: color }} />
                  <span>
                    {j.incident !== null ? "hotfix" : j.kind} <span className="faint mono">#{iid}</span> · size {j.size}
                    {known > 0 && <span className="bad"> · {known} known bug{known > 1 ? "s" : ""}</span>}
                  </span>
                  <span className="faint mono" style={{ fontSize: 11 }}>
                    {where === "working" ? `${Math.max(0, total - j.work)}/${total}` : where}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <span className="label">Move</span>
        {(
          [
            ["←", -1, 0],
            ["↑", 0, -1],
            ["↓", 0, 1],
            ["→", 1, 0],
          ] as const
        ).map(([g, dx, dy]) => (
          <button key={g} className="btn small" aria-label={`move ${g}`} onClick={() => cmd({ t: "relocate", id, x: m.x + dx, y: m.y + dy })}>
            {g}
          </button>
        ))}
        <span className="grow" />
        <button className="btn small danger" onClick={() => send({ type: "CMDS", cmds: [{ t: "demolish", id }], at: now() })}>
          Demolish (+{money(Math.floor(spec.cost / 2))})
        </button>
      </div>
    </div>
  )
}

// ============================================================ contract

export function ContractTab({ game }: { game: State }) {
  const send = useSend()
  const sc = SCENARIOS[game.scenario]
  const goals = goalProgress(game)
  const modelReady = game.techs.includes("model")
  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <div className="kicker">Contract</div>
        <h3>{sc.title}</h3>
        <div className="muted" style={{ fontSize: 13 }}>{sc.tagline}</div>
      </div>
      {sc.duration > 0 && (
        <div>
          <div className="spread" style={{ fontSize: 12 }}>
            <span className="label">Time</span>
            <span className="mono muted">{game.tick}/{sc.duration}</span>
          </div>
          <div style={{ height: 6, background: "var(--panel-2)", borderRadius: 4, overflow: "hidden", marginTop: 4 }}>
            <div style={{ width: `${Math.min(100, (100 * game.tick) / sc.duration)}%`, height: "100%", background: "var(--accent)" }} />
          </div>
        </div>
      )}
      {goals.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <span className="label">Goals</span>
          {goals.map((g) => (
            <div key={g.label} className={`goal ${g.done ? "done" : ""} ${g.failed ? "failed" : ""}`}>
              <span className="dot" />
              <span>{g.label}</span>
            </div>
          ))}
        </div>
      )}
      <div className="col" style={{ gap: 6 }}>
        <span className="label">Lessons</span>
        {sc.lessons.map((l: LessonId) => {
          const done = game.lessons.includes(l)
          return (
            <button key={l} className="opt" onClick={() => send({ type: "LESSON.OPEN", id: l })}>
              <span className={done ? "good" : "muted"}>{done ? "✓" : "◇"}</span>
              <span className="grow">
                <b>{LESSONS_META[l].title}</b>
                <div className="muted" style={{ fontSize: 12 }}>{LESSONS_META[l].technique} · unlocks {TECHS[LESSONS_META[l].tech].name} · +{LESSONS_META[l].kp} KP</div>
              </span>
            </button>
          )
        })}
        {sc.lessons.length === 0 && <span className="faint" style={{ fontSize: 13 }}>No lessons in this contract.</span>}
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="label">Verify Factory (model checking)</span>
        <div className="muted" style={{ fontSize: 12 }}>
          Explore every interleaving of N items through your current layout and look for gridlock or broken invariants — the same check TLC runs on{" "}
          <code>spec/tla/Flow.tla</code>.
        </div>
        <div className="row">
          {[1, 2, 3].map((n) => (
            <button key={n} className="btn small" disabled={!modelReady} onClick={() => send({ type: "VERIFY", items: n })}>
              {n} item{n > 1 ? "s" : ""}
            </button>
          ))}
        </div>
        {!modelReady && <span className="faint" style={{ fontSize: 12 }}>Unlocked by the Interleaving Hunt lesson.</span>}
      </div>
      <div className="col" style={{ gap: 4 }}>
        <span className="label">Briefing</span>
        {sc.brief.map((b) => (
          <p key={b} className="muted" style={{ fontSize: 13 }}>{b}</p>
        ))}
      </div>
    </>
  )
}

// ============================================================= metrics

export function MetricsTab({ game }: { game: State }) {
  const d = dora(game)
  const l = little(game)
  const avg = averageWip(game)
  const h = game.history
  return (
    <>
      <div className="col" style={{ gap: 6 }}>
        <span className="label">DORA four keys</span>
        <div className="tiles">
          <Tile k="Deploy frequency" v={fixed(d.deployFrequency)} n="ships / 100 ticks" />
          <Tile k="Lead time" v={fixed(d.leadTime)} n="ticks, request → prod" />
          <Tile k="Change failure rate" v={pct(d.changeFailureRate)} n="ships carrying a defect" tone={d.changeFailureRate !== null && d.changeFailureRate > 0.15 ? "bad" : undefined} />
          <Tile k="Time to restore" v={fixed(d.mttr)} n="ticks per incident" />
        </div>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="label">Little's law: L = λ · W</span>
        <div className="tiles">
          <Tile k="WIP now (L)" v={l.wip} n={`avg ${fixed(avg)} over recent samples`} />
          <Tile k="λ · W" v={fixed(l.predictedWip)} n={`${fixed(l.throughput, 3)}/tick × ${fixed(l.leadTime)} ticks`} />
        </div>
      </div>
      <div className="col" style={{ gap: 8 }}>
        <span className="label">History</span>
        {(
          [
            ["Shipped", h.map((x) => x.shipped), "#4ade80"],
            ["WIP", h.map((x) => x.wip), "#fbbf24"],
            ["Cash", h.map((x) => x.cash), "#a78bfa"],
            ["Reputation", h.map((x) => x.rep), "#38bdf8"],
          ] as const
        ).map(([k, data, color]) => (
          <div key={k} className="spread">
            <span className="muted" style={{ fontSize: 12, width: 80 }}>{k}</span>
            <Spark data={data} color={color} label={`${k} over time`} />
            <span className="mono" style={{ fontSize: 12, width: 52, textAlign: "right" }}>{data.at(-1) ?? "–"}</span>
          </div>
        ))}
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="label">Defects caught by verifier</span>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {BIT_TYPES.map(([t], k) => (
            <span key={t} className="chip">{STATIONS[t].name}: {game.stats.caught[k]}</span>
          ))}
        </div>
        <span className="label">Escaped to production</span>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {game.stats.escaped.map((n, k) => (
            <span key={k} className={`chip ${n > 0 ? "bad" : ""}`}>{DEFECT_NAMES[k]}: {n}</span>
          ))}
        </div>
      </div>
    </>
  )
}

// ============================================================ research

export function ResearchTab({ game }: { game: State }) {
  const send = useSend()
  return (
    <>
      <div className="spread">
        <span className="label">Knowledge</span>
        <span className="mono">{game.knowledge} KP</span>
      </div>
      <div className="faint" style={{ fontSize: 12 }}>Earn KP by completing lessons. Lesson techs unlock when you pass the lesson.</div>
      {TECH_ORDER.map((t) => {
        const spec = TECHS[t]
        const have = game.techs.includes(t)
        const missing = spec.requires !== null && !game.techs.includes(spec.requires)
        return (
          <div key={t} className="card" style={{ padding: 10 }}>
            <div className="spread">
              <b style={{ fontSize: 13 }}>{spec.name}</b>
              {have ? (
                <span className="chip good">✓ unlocked</span>
              ) : spec.lesson ? (
                SCENARIOS[game.scenario].lessons.includes(spec.lesson) ? (
                  <button className="btn small" onClick={() => send({ type: "LESSON.OPEN", id: spec.lesson! })}>
                    Lesson: {LESSONS_META[spec.lesson].title}
                  </button>
                ) : (
                  <span className="chip">later contract</span>
                )
              ) : (
                <button
                  className="btn small"
                  disabled={missing || game.knowledge < spec.kp}
                  onClick={() => send({ type: "CMD", cmd: { t: "research", tech: t }, at: now() })}
                >
                  Research · {spec.kp} KP
                </button>
              )}
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              {spec.blurb}
              {missing && <span className="faint"> Requires {TECHS[spec.requires!].name}.</span>}
            </div>
          </div>
        )
      })}
    </>
  )
}

// ================================================================ side

export function Side() {
  const send = useSend()
  const game = useSel((s) => s.context.game)
  const panel = useSel((s) => s.context.panel)
  const selected = useSel((s) => s.context.selected)
  if (!game) return null
  return (
    <aside className="side">
      <div className="tabs" role="tablist">
        {(["contract", "metrics", "research"] as const).map((p) => (
          <button key={p} role="tab" aria-selected={panel === p} className={panel === p ? "on" : ""} onClick={() => send({ type: "PANEL", panel: p })}>
            {p === "contract" ? "Contract" : p === "metrics" ? "Metrics" : "Research"}
          </button>
        ))}
      </div>
      <div className="sidebody">
        {selected !== null && <Inspector game={game} id={selected} />}
        {panel === "contract" && <ContractTab game={game} />}
        {panel === "metrics" && <MetricsTab game={game} />}
        {panel === "research" && <ResearchTab game={game} />}
      </div>
    </aside>
  )
}
