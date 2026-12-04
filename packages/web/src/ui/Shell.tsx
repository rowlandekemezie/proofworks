/** App chrome shared by the game, replay and leaderboard screens. */
import type { ReactNode } from "react"
import { Avatar, Kbd } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"
import { Icon, LogoMark, type IconName } from "./icons.tsx"

export function Sidebar({ children, sub, onHome }: { children: ReactNode; sub?: string; onHome: () => void }) {
  const send = useSend()
  return (
    <aside className="sidebar" aria-label="sidebar">
      <button className="ws" onClick={onHome} title="Home">
        <LogoMark size={20} />
        <span>Proofworks</span>
        {sub && <span className="sub">{sub}</span>}
      </button>
      <button className="searchbar" onClick={() => send({ type: "PALETTE.OPEN" })} aria-label="Open command palette">
        <Icon name="search" size={14} />
        <span>Search or run a command</span>
        <span className="kbds">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <div className="scrolls">{children}</div>
      <PlayerFoot />
    </aside>
  )
}

export function NavItem({ icon, children, onClick, on, meta, disabled, title, lead }: {
  icon?: IconName
  lead?: ReactNode
  children: ReactNode
  onClick?: () => void
  on?: boolean
  meta?: ReactNode
  disabled?: boolean
  title?: string
}) {
  return (
    <button className={`nav-item${on ? " on" : ""}`} onClick={onClick} disabled={disabled} title={title} aria-current={on ? "true" : undefined}>
      {lead ?? (icon && <Icon name={icon} />)}
      <span className="ellipsis">{children}</span>
      {meta !== undefined && <span className="meta">{meta}</span>}
    </button>
  )
}

export function NavSection({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="nav-section">
      <span>{children}</span>
      {right}
    </div>
  )
}

function PlayerFoot() {
  const send = useSend()
  const name = useSel((s) => s.context.profile.name)
  return (
    <div className="sidebar-foot">
      <label className="me" title="Your name on the leaderboards">
        <Avatar name={name || "?"} size={22} />
        <input className="field bare" value={name} maxLength={24} aria-label="player name" onChange={(e) => send({ type: "RENAME", name: e.target.value })} />
      </label>
    </div>
  )
}
