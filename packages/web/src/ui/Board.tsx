import { CAMPAIGN, SCENARIOS, type ScenarioId } from "./kernel.ts"
import { todayUtc } from "../effects.ts"
import { NavItem, NavSection, Sidebar } from "./Shell.tsx"
import { Avatar } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"
import { Icon } from "./icons.tsx"

const titleOf = (board: string): string => {
  if (board.startsWith("daily:")) return `Daily Foundry · ${board.slice(6)}`
  const id = board.slice(9) as ScenarioId
  return SCENARIOS[id] ? SCENARIOS[id].title : board
}

function BoardSidebar({ current }: { current: string }) {
  const send = useSend()
  const today = `daily:${todayUtc()}`
  const go = (board: string) => send({ type: "BOARD", board })
  return (
    <Sidebar onHome={() => send({ type: "BACK" })}>
      <NavItem icon="home" onClick={() => send({ type: "BACK" })}>Home</NavItem>
      <NavSection>Leaderboards</NavSection>
      <NavItem icon="calendar" on={current === today} onClick={() => go(today)}>Daily Foundry · today</NavItem>
      {current.startsWith("daily:") && current !== today && (
        <NavItem icon="calendar" on onClick={() => go(current)}>Daily · {current.slice(6)}</NavItem>
      )}
      <NavSection>Campaign</NavSection>
      {CAMPAIGN.map((id, k) => (
        <NavItem key={id} icon="trophy" on={current === `contract:${id}`} meta={`PW-${k + 1}`} onClick={() => go(`contract:${id}`)}>
          {SCENARIOS[id].title}
        </NavItem>
      ))}
    </Sidebar>
  )
}

export function BoardScreen() {
  const send = useSend()
  const name = useSel((s) => s.context.boardName)
  const board = useSel((s) => s.context.board)
  const error = useSel((s) => s.context.error)
  const loading = useSel((s) => s.matches({ board: "loading" }))
  const watchLoading = useSel((s) => s.matches({ board: "watchLoading" }))
  const me = useSel((s) => s.context.profile.id)
  const daily = name.startsWith("daily:")
  return (
    <div className="app">
      <BoardSidebar current={name} />
      <main className="main">
        <header className="topbar">
          <nav className="crumbs grow" aria-label="breadcrumb">
            <Icon name="trophy" size={14} />
            <button onClick={() => send({ type: "BACK" })}>Leaderboards</button>
            <Icon name="chevronRight" size={12} />
            <span className="here">{titleOf(name)}</span>
          </nav>
          {watchLoading && <span className="row faint" style={{ fontSize: 12.5 }}><span className="spinner" />Loading replay…</span>}
          <span className="chip good" title="Every score is recomputed on the server from the submitted replay">
            <Icon name="shieldCheck" size={12} />
            Verified by re-simulation
          </span>
        </header>
        <div className="page">
          <div className="page-inner">
            <div className="row" style={{ gap: 12 }}>
              <span className="ico-sq"><Icon name={daily ? "calendar" : "trophy"} size={18} /></span>
              <div>
                <h1 className="page-title">{titleOf(name)}</h1>
                <p className="page-sub" style={{ marginTop: 2 }}>
                  {daily ? "Same seed for everyone today." : SCENARIOS[name.slice(9) as ScenarioId]?.tagline}
                </p>
              </div>
            </div>
            <p className="page-sub">
              Each score was recomputed on the server by re-simulating the submitted replay with the same deterministic kernel. Watch any run tick by tick.
            </p>
            {error && (
              <div className="err-banner" style={{ marginTop: 16 }}>
                <Icon name="alert" size={15} />
                <span>{error}</span>
              </div>
            )}
            <div className="rows" aria-busy={loading}>
              <div className="head">
                <span>#</span>
                <span>Player</span>
                <span>Score</span>
                <span className="hide-sm">Shipped</span>
                <span className="hide-sm">Incidents</span>
                <span>Result</span>
                <span />
              </div>
              {loading && (
                <div className="empty-state">
                  <div className="row" style={{ justifyContent: "center" }}><span className="spinner" />Loading…</div>
                </div>
              )}
              {!loading && board && board.entries.length === 0 && (
                <div className="empty-state">
                  <Icon name="trophy" size={22} />
                  <div style={{ color: "var(--text)", fontWeight: 560 }}>No verified runs yet</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>Finish a run and submit its replay to take the top spot.</div>
                </div>
              )}
              {!loading &&
                board?.entries.map((e) => (
                  <div key={e.runId} className={`r${e.playerId === me ? " me" : ""}`}>
                    <span className={`rank${e.rank <= 3 ? " top" : ""}`}>{e.rank}</span>
                    <span className="who">
                      <Avatar name={e.player} size={22} />
                      <span className="ellipsis">{e.player}</span>
                      {e.playerId === me && <span className="chip accent">you</span>}
                    </span>
                    <span className="numc score">{e.score.toLocaleString()}</span>
                    <span className="numc hide-sm">{e.shipped}</span>
                    <span className={`numc hide-sm${e.incidents > 0 ? " bad" : ""}`}>{e.incidents}</span>
                    <span>
                      <span className={`chip${e.phase === "won" ? " good" : e.phase === "lost" ? " bad" : ""}`}>
                        {e.phase === "won" ? "Fulfilled" : e.phase === "lost" ? "Lost" : e.phase}
                      </span>
                    </span>
                    <span style={{ textAlign: "right" }}>
                      <button className="btn small" disabled={watchLoading} onClick={() => send({ type: "WATCH", runId: e.runId, title: e.player })}>
                        <Icon name="eye" size={13} />
                        Watch
                      </button>
                    </span>
                  </div>
                ))}
              {!loading && board && (
                <div className="foot">
                  {board.runs} verified run{board.runs === 1 ? "" : "s"} submitted
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
