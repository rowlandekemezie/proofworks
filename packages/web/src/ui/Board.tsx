import { SCENARIOS, type ScenarioId } from "./kernel.ts"
import { useSel, useSend } from "./ctx.ts"

const titleOf = (board: string): string => {
  if (board.startsWith("daily:")) return `Daily Foundry · ${board.slice(6)}`
  const id = board.slice(9) as ScenarioId
  return SCENARIOS[id] ? SCENARIOS[id].title : board
}

export function BoardScreen() {
  const send = useSend()
  const name = useSel((s) => s.context.boardName)
  const board = useSel((s) => s.context.board)
  const error = useSel((s) => s.context.error)
  const loading = useSel((s) => s.matches({ board: "loading" }) || s.matches({ board: "watchLoading" }))
  const me = useSel((s) => s.context.profile.id)
  return (
    <div className="menu">
      <section className="hero" style={{ paddingBottom: 8 }}>
        <button className="btn ghost" onClick={() => send({ type: "BACK" })}>← Menu</button>
        <div className="kicker" style={{ marginTop: 18 }}>Verified leaderboard</div>
        <h1 style={{ fontSize: "clamp(28px, 4vw, 44px)" }}>{titleOf(name)}</h1>
        <p className="sub" style={{ fontSize: 15 }}>
          Every score here was recomputed on the server by re-simulating the submitted replay with the same deterministic kernel. Watch any run tick by tick.
        </p>
      </section>
      <section className="section">
        {loading && <p className="muted">Loading…</p>}
        {error && <div className="err-banner">{error}</div>}
        {board && (
          <div className="card" style={{ padding: 0 }}>
            <table className="grid">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th>Score</th>
                  <th>Shipped</th>
                  <th>Incidents</th>
                  <th>Result</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {board.entries.map((e) => (
                  <tr key={e.runId} style={e.playerId === me ? { background: "rgba(167,139,250,.08)" } : undefined}>
                    <td className="mono">{e.rank}</td>
                    <td>{e.player}{e.playerId === me ? " (you)" : ""}</td>
                    <td className="mono">{e.score.toLocaleString()}</td>
                    <td className="mono">{e.shipped}</td>
                    <td className="mono">{e.incidents}</td>
                    <td className={e.phase === "won" ? "good" : e.phase === "lost" ? "bad" : "muted"}>{e.phase}</td>
                    <td>
                      <button className="btn small" disabled={loading} onClick={() => send({ type: "WATCH", runId: e.runId, title: e.player })}>Watch ▶</button>
                    </td>
                  </tr>
                ))}
                {board.entries.length === 0 && (
                  <tr>
                    <td colSpan={7} className="muted">No verified runs yet. Be the first.</td>
                  </tr>
                )}
              </tbody>
            </table>
            <div className="faint" style={{ padding: "8px 10px", fontSize: 12 }}>{board.runs} verified run{board.runs === 1 ? "" : "s"} submitted.</div>
          </div>
        )}
      </section>
    </div>
  )
}
