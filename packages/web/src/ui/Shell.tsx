/** App chrome shared by the game, replay and leaderboard screens. */
import type { ReactNode } from "react"
import { Avatar, Kbd } from "./common.tsx"
import { useSel, useSend } from "./ctx.ts"
import { Icon, LogoMark, type IconName } from "./icons.tsx"

/** Title row of a bottom sheet on phones (hidden on desktop). */
export function SheetHead({ title, icon }: { title: string; icon?: IconName }) {
  const send = useSend()
  return (
    <div className="sheet-head">
      {icon && <Icon name={icon} size={15} />}
      {title}
      <button className="btn ghost small icon-only" aria-label="close" onClick={() => send({ type: "SHEET", sheet: null })}>
        <Icon name="x" size={15} />
      </button>
    </div>
  )
}

export function Sidebar({ children, sub, onHome, sheetTitle }: { children: ReactNode; sub?: string; onHome: () => void; sheetTitle?: string }) {
  const send = useSend()
  return (
    <aside className="sidebar" aria-label="sidebar">
      {sheetTitle && <SheetHead title={sheetTitle} />}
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

export function NavItem({ icon, children, onClick, on, meta, disabled, title, lead, className }: {
  className?: string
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
    <button className={`nav-item${on ? " on" : ""}${className ? ` ${className}` : ""}`} onClick={onClick} disabled={disabled} title={title} aria-current={on ? "true" : undefined}>
      {lead ?? (icon && <Icon name={icon} />)}
      <span className="ellipsis">{children}</span>
      {meta !== undefined && <span className="meta">{meta}</span>}
    </button>
  )
}

export function NavSection({ children, right, className }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`nav-section${className ? ` ${className}` : ""}`}>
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

export interface Tab {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly on: boolean
  readonly badge?: number
  readonly onClick: () => void
}

/** The bottom tab bar on phones (hidden on desktop). */
export function TabBar({ tabs }: { tabs: ReadonlyArray<Tab> }) {
  return (
    <nav className="tabbar" aria-label="sections">
      {tabs.map((t) => (
        <button key={t.id} className={t.on ? "on" : ""} aria-pressed={t.on} onClick={t.onClick}>
          <Icon name={t.icon} size={19} />
          {t.label}
          {t.badge !== undefined && t.badge > 0 && <span className="badge">{t.badge}</span>}
        </button>
      ))}
    </nav>
  )
}

/** Dims the floor behind an open sheet; tapping it closes the sheet. */
export function Scrim() {
  const send = useSend()
  return <button className="scrim" aria-label="close" tabIndex={-1} onClick={() => send({ type: "SHEET", sheet: null })} />
}
