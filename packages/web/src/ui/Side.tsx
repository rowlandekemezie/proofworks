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
import { COLORS, ITEM } from "../theme.ts"
import { Glyph, Spark, Stepper, Tile, fixed, money, pct } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"
import { Icon, StatusIcon } from "./icons.tsx"
import { SheetHead } from "./Shell.tsx"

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
  const inside = [
    ...st.proc.map((i) => [i, "working"] as const),
    ...st.queue.map((i) => [i, "queued"] as const),
    ...(st.out ? [[st.out.item, st.out.port === 0 ? "→ pass" : "→ fail"] as const] : []),
  ]
  const detect = m.type in DETECTION ? DETECTION[m.type as keyof typeof DETECTION] : null
  const showOuts = (st.kind !== Flow.Kind.deploy && st.kind !== Flow.Kind.discard) || out1
  const targets = game.machines.filter((x) => x.id !== id && x.type !== "inbox")
  /** Linking by menu: the only way on a touch screen, where dragging pans the floor. */
  const connect = (port: 0 | 1, label: string) => (
    <select
      className="field"
      aria-label={`connect ${label} port`}
      value=""
      onChange={(e) => {
        const to = Number(e.currentTarget.value)
        if (Number.isInteger(to)) cmd({ t: "link", from: id, port, to })
      }}
    >
      <option value="" disabled>Connect…</option>
      {targets.map((t) => (
        <option key={t.id} value={t.id}>{name(t.id)}</option>
      ))}
    </select>
  )

  return (
    <div className="inspector" aria-label={`${spec.name} #${id}`}>
      <header>
        <Glyph type={m.type} size={30} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="name">
            {spec.name} <span className="id">#{id}</span>
          </div>
        </div>
        <button className="btn ghost small icon-only" onClick={() => send({ type: "SELECT", id: null })} aria-label="close inspector" title="Close (Esc)">
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="section">
        <p className="desc">{spec.blurb}</p>
        {m.type !== "inbox" && (
          <div className="kv">
            <span className="k">WIP limit</span>
            <span className="v">
              <Stepper
                label="WIP limit"
                value={`${st.queue.length}/${st.cap}`}
                onDec={() => cmd({ t: "wip", id, cap: st.cap - 1 })}
                onInc={() => cmd({ t: "wip", id, cap: st.cap + 1 })}
                decDisabled={st.cap <= 0}
                incDisabled={st.cap >= Flow.MAXCAP}
              />
            </span>
          </div>
        )}
        {spec.crew !== "none" && (
          <div className="kv">
            <span className="k" title={spec.crew === "human" ? `${used}/${game.staff} engineers staffed` : undefined}>
              {spec.crew === "human" ? "Engineers" : `Runners · ${money(spec.slotPrice)}`}
            </span>
            <span className="v">
              <Stepper
                label="slots"
                value={`${st.slots}/${spec.maxSlots}`}
                onDec={() => cmd({ t: "crew", id, n: st.slots - 1 })}
                onInc={() => cmd({ t: "crew", id, n: st.slots + 1 })}
                decDisabled={st.slots <= 0}
                incDisabled={st.slots >= spec.maxSlots}
              />
            </span>
          </div>
        )}
        {spec.crew !== "none" && st.slots === 0 && (
          <div className="err-banner">
            <Icon name="alert" size={14} />
            <span>No crew: this station does nothing.</span>
          </div>
        )}
      </div>

      {m.type === "ship" && (
        <div className="section">
          <span className="label">Gate policy</span>
          <p className="desc">Every shipped item must have passed:</p>
          <div className="gate-bits">
            {BIT_TYPES.map(([t, bit]) => {
              const on = (st.param & bit) !== 0
              return (
                <button key={t} className={`gate-bit${on ? " on" : ""}`} aria-pressed={on} onClick={() => cmd({ t: "gate", id, mask: st.param ^ bit })} title={STATIONS[t].blurb}>
                  {on ? <Icon name="check" size={12} /> : <span className="dot" style={{ background: "var(--line-3)" }} />}
                  {STATIONS[t].name}
                </button>
              )
            })}
          </div>
          <p className="desc">Items that fail the policy leave through the red port. Unrouted rejects block the gate.</p>
        </div>
      )}

      {detect && (
        <div className="section">
          <span className="label">Catch rate by defect class</span>
          <div className="gate-bits">
            {detect.map((d, k) => (
              <span key={k} className="chip" title={DEFECT_NAMES[k]}>
                {DEFECT_NAMES[k]} <b className="mono" style={{ color: "var(--text)" }}>{Math.round(d / 10)}%</b>
              </span>
            ))}
          </div>
        </div>
      )}

      {showOuts && (
        <div className="section">
          <span className="label">Outputs</span>
          {st.kind !== Flow.Kind.deploy && (
            <div className="port-row">
              <span className="pt" style={{ borderColor: COLORS.pass }} />
              <span className="ellipsis">
                <span className="muted">{st.kind === Flow.Kind.check ? "pass" : "out"} →</span> {out0 ? name(out0.to) : <span className="bad">not connected</span>}
              </span>
              {out0 ? <button className="btn small ghost" onClick={() => cmd({ t: "unlink", from: id, port: 0 })}>Unlink</button> : connect(0, st.kind === Flow.Kind.check ? "pass" : "out")}
            </div>
          )}
          {(st.kind === Flow.Kind.check || st.kind === Flow.Kind.deploy) && (
            <div className="port-row">
              <span className="pt" style={{ borderColor: COLORS.fail }} />
              <span className="ellipsis">
                <span className="muted">{st.kind === Flow.Kind.check ? "fail" : "reject"} →</span> {out1 ? name(out1.to) : <span className="faint">not connected</span>}
              </span>
              {out1 ? <button className="btn small ghost" onClick={() => cmd({ t: "unlink", from: id, port: 1 })}>Unlink</button> : connect(1, st.kind === Flow.Kind.check ? "fail" : "reject")}
            </div>
          )}
          <p className="desc hide-md">Drag from a port on the floor to another station, or pick one from the menu.</p>
        </div>
      )}

      {inside.length > 0 && (
        <div className="section">
          <span className="label">Inside · {inside.length}</span>
          <div className="items">
            {inside.slice(0, 10).map(([iid, where]) => {
              const j = jobs.get(iid)
              if (!j) return null
              const known = j.known.reduce((a, b) => a + b, 0)
              const color = j.incident !== null ? ITEM.hotfix : j.kind === "bug" ? ITEM.bug : ITEM.feature
              const total = workFor(m.type, j, game.techs)
              return (
                <div className="item" key={iid}>
                  <span className="k" style={{ background: color }} />
                  <span className="ellipsis">
                    {j.incident !== null ? "hotfix" : j.kind} <span className="faint mono">#{iid}</span> <span className="faint">· size {j.size}</span>
                    {known > 0 && <span className="bad"> · {known} known bug{known > 1 ? "s" : ""}</span>}
                  </span>
                  <span className="faint mono" style={{ fontSize: 11 }}>{where === "working" ? `${Math.max(0, total - j.work)}/${total}` : where}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="section">
        <div className="row" style={{ gap: 4 }}>
          <span className="label" style={{ marginRight: 4 }}>Move</span>
          {(
            [
              ["chevronLeft", "left", -1, 0],
              ["chevronUp", "up", 0, -1],
              ["chevronDown", "down", 0, 1],
              ["chevronRight", "right", 1, 0],
            ] as const
          ).map(([icon, dir, dx, dy]) => (
            <button key={dir} className="btn small icon-only" aria-label={`move ${dir}`} title={`Move ${dir}`} onClick={() => cmd({ t: "relocate", id, x: m.x + dx, y: m.y + dy })}>
              <Icon name={icon} size={13} />
            </button>
          ))}
          <span className="grow" />
          <button className="btn small danger" onClick={() => send({ type: "CMDS", cmds: [{ t: "demolish", id }], at: now() })} title="Demolish (Delete)">
            <Icon name="trash" size={13} />
            Demolish +{money(Math.floor(spec.cost / 2))}
          </button>
        </div>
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
      <div className="pgroup">
        <span className="ptitle">{sc.title}</span>
        <p className="pdesc">{sc.tagline}</p>
        {sc.duration > 0 && (
          <div className="kv">
            <span className="k">Deadline</span>
            <span className="v">
              <span className="progress grow">
                <div style={{ width: `${Math.min(100, (100 * game.tick) / sc.duration)}%` }} />
              </span>
              <span className="mono faint" style={{ fontSize: 11.5 }}>{game.tick}/{sc.duration}</span>
            </span>
          </div>
        )}
      </div>
      {goals.length > 0 && (
        <div className="pgroup">
          <span className="label">
            Goals
            <span className="faint mono" style={{ fontSize: 11 }}>{goals.filter((g) => g.done).length}/{goals.length}</span>
          </span>
          {goals.map((g) => (
            <div key={g.label} className={`goal${g.done ? " done" : ""}${g.failed ? " failed" : ""}`}>
              <StatusIcon status={g.done ? "done" : g.failed ? "failed" : "active"} />
              <span>{g.label}</span>
            </div>
          ))}
        </div>
      )}
      <div className="pgroup">
        <span className="label">Lessons</span>
        {sc.lessons.map((l: LessonId) => {
          const done = game.lessons.includes(l)
          const meta = LESSONS_META[l]
          return (
            <button key={l} className="lesson-row" onClick={() => send({ type: "LESSON.OPEN", id: l })}>
              <StatusIcon status={done ? "done" : "todo"} />
              <span style={{ minWidth: 0 }}>
                <div className="t">{meta.title}</div>
                <div className="d">{meta.technique} · unlocks {TECHS[meta.tech].name}</div>
              </span>
              <span className="kp">{done ? <Icon name="check" size={12} /> : `+${meta.kp} KP`}</span>
            </button>
          )
        })}
        {sc.lessons.length === 0 && <span className="faint" style={{ fontSize: 12.5 }}>No lessons in this contract.</span>}
      </div>
      <div className="pgroup">
        <span className="label">
          Verify Factory
          {!modelReady && <span className="chip"><Icon name="lock" size={11} />locked</span>}
        </span>
        <p className="pdesc">
          Explore every interleaving of N items through your layout and look for gridlock or broken invariants: the same check TLC runs on <code>spec/tla/Flow.tla</code>.
        </p>
        <div className="seg" style={{ alignSelf: "flex-start" }}>
          {[1, 2, 3].map((n) => (
            <button key={n} disabled={!modelReady} onClick={() => send({ type: "VERIFY", items: n })}>
              <Icon name="sparkles" size={12} />
              {n} item{n > 1 ? "s" : ""}
            </button>
          ))}
        </div>
        {!modelReady && <span className="faint" style={{ fontSize: 12 }}>Unlocked by the Interleaving Hunt lesson.</span>}
      </div>
      <div className="pgroup">
        <span className="label">Briefing</span>
        {sc.brief.map((b) => (
          <p key={b} className="pdesc">{b}</p>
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
      <div className="pgroup">
        <span className="label">DORA four keys</span>
        <div className="tiles">
          <Tile k="Deploy frequency" v={fixed(d.deployFrequency)} n="ships / 100 ticks" />
          <Tile k="Lead time" v={fixed(d.leadTime)} n="ticks, request → prod" />
          <Tile k="Change failure" v={pct(d.changeFailureRate)} n="ships with a defect" tone={d.changeFailureRate !== null && d.changeFailureRate > 0.15 ? "bad" : undefined} />
          <Tile k="Time to restore" v={fixed(d.mttr)} n="ticks per incident" />
        </div>
      </div>
      <div className="pgroup">
        <span className="label">Little's law · L = λ · W</span>
        <div className="tiles">
          <Tile k="WIP now (L)" v={l.wip} n={`avg ${fixed(avg)}`} />
          <Tile k="λ · W" v={fixed(l.predictedWip)} n={`${fixed(l.throughput, 3)}/tick × ${fixed(l.leadTime)}`} />
        </div>
      </div>
      <div className="pgroup">
        <span className="label">History</span>
        {(
          [
            ["Shipped", h.map((x) => x.shipped), COLORS.pass],
            ["WIP", h.map((x) => x.wip), ITEM.feature],
            ["Cash", h.map((x) => x.cash), COLORS.select],
            ["Reputation", h.map((x) => x.rep), ITEM.bug],
          ] as const
        ).map(([k, data, color]) => (
          <div key={k} className="spark-row">
            <span className="muted">{k}</span>
            <Spark data={data} color={color} label={`${k} over time`} />
            <span className="v">{data.at(-1)?.toLocaleString() ?? "–"}</span>
          </div>
        ))}
      </div>
      <div className="pgroup">
        <span className="label">Defects caught</span>
        <div className="gate-bits">
          {BIT_TYPES.map(([t], k) => (
            <span key={t} className="chip">
              {STATIONS[t].name} <b className="mono" style={{ color: "var(--text)" }}>{game.stats.caught[k]}</b>
            </span>
          ))}
        </div>
        <span className="label" style={{ marginTop: 4 }}>Escaped to production</span>
        <div className="gate-bits">
          {game.stats.escaped.map((n, k) => (
            <span key={k} className={`chip${n > 0 ? " bad" : ""}`}>
              {DEFECT_NAMES[k]} <b className="mono">{n}</b>
            </span>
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
      <div className="pgroup">
        <div className="kv">
          <span className="k">Knowledge</span>
          <span className="v mono">{game.knowledge} KP</span>
        </div>
        <p className="pdesc">Earn KP from lessons. A lesson's tech unlocks when you pass it; the rest are bought with KP.</p>
      </div>
      <div style={{ borderTop: "1px solid var(--line)" }}>
        {TECH_ORDER.map((t) => {
          const spec = TECHS[t]
          const have = game.techs.includes(t)
          const missing = spec.requires !== null && !game.techs.includes(spec.requires)
          return (
            <div key={t} className="tech">
              <span className="n">{spec.name}</span>
              {have ? (
                <span className="chip good"><Icon name="check" size={11} />unlocked</span>
              ) : spec.lesson ? (
                SCENARIOS[game.scenario].lessons.includes(spec.lesson) ? (
                  <button className="btn small" onClick={() => send({ type: "LESSON.OPEN", id: spec.lesson! })}>
                    <Icon name="book" size={12} />
                    Lesson
                  </button>
                ) : (
                  <span className="chip"><Icon name="lock" size={11} />later contract</span>
                )
              ) : (
                <button className="btn small" disabled={missing || game.knowledge < spec.kp} onClick={() => send({ type: "CMD", cmd: { t: "research", tech: t }, at: now() })}>
                  Research · {spec.kp} KP
                </button>
              )}
              <span className="d">
                {spec.blurb}
                {missing && <span className="faint"> Requires {TECHS[spec.requires!].name}.</span>}
                {spec.lesson && !have && <span className="faint"> Lesson: {LESSONS_META[spec.lesson].title}.</span>}
              </span>
            </div>
          )
        })}
      </div>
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
    <aside className="panel" aria-label="details">
      <SheetHead title="Details" icon="book" />
      <div className="tabsbar">
        <div className="seg" role="tablist">
          {(["contract", "metrics", "research"] as const).map((p) => (
            <button key={p} role="tab" aria-selected={panel === p} className={panel === p ? "on" : ""} onClick={() => send({ type: "PANEL", panel: p })}>
              <Icon name={p === "contract" ? "book" : p === "metrics" ? "chart" : "flask"} size={12} />
              {p === "contract" ? "Contract" : p === "metrics" ? "Metrics" : "Research"}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-body">
        {selected !== null && <Inspector game={game} id={selected} />}
        {panel === "contract" && <ContractTab game={game} />}
        {panel === "metrics" && <MetricsTab game={game} />}
        {panel === "research" && <ResearchTab game={game} />}
      </div>
    </aside>
  )
}
