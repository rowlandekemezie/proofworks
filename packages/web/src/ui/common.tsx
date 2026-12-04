import type { ReactNode } from "react"
import { STATIONS, type StationType } from "@proofworks/kernel"
import { tint } from "../theme.ts"
import { Icon, type IconName } from "./icons.tsx"

export const money = (n: number): string => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US")}`
export const fixed = (n: number | null, d = 1): string => (n === null || !Number.isFinite(n) ? "–" : n.toFixed(d))
export const pct = (n: number | null): string => (n === null ? "–" : `${Math.round(n * 100)}%`)

export { tint }

/** A station's two-letter glyph on a tinted square, like a label in an issue tracker. */
export function Glyph({ type, size = 20 }: { type: StationType; size?: number }) {
  const s = STATIONS[type]
  return (
    <span
      className="glyph"
      style={{ width: size, height: size, color: s.color, background: tint(s.color, 0.14), boxShadow: `inset 0 0 0 1px ${tint(s.color, 0.22)}`, fontSize: Math.max(9, Math.round(size * 0.42)) }}
    >
      {s.glyph}
    </span>
  )
}

/** Deterministic avatar colour from a string. */
const AVATAR = ["#5e6ad2", "#4cb782", "#f2994a", "#eb5757", "#4ea7fc", "#bb87fc", "#f2c94c", "#26b5ce"]
export function Avatar({ name, size = 20 }: { name: string; size?: number }) {
  let h = 0
  for (let k = 0; k < name.length; k++) h = (h * 31 + name.charCodeAt(k)) >>> 0
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("") || "?"
  return (
    <span className="avatar" style={{ width: size, height: size, background: AVATAR[h % AVATAR.length], fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      {initials}
    </span>
  )
}

export function Stepper({ value, onDec, onInc, decDisabled, incDisabled, label }: {
  value: ReactNode
  onDec: () => void
  onInc: () => void
  decDisabled?: boolean
  incDisabled?: boolean
  label: string
}) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button aria-label={`decrease ${label}`} onClick={onDec} disabled={decDisabled}><Icon name="minus" size={12} /></button>
      <span>{value}</span>
      <button aria-label={`increase ${label}`} onClick={onInc} disabled={incDisabled}><Icon name="plus" size={12} /></button>
    </span>
  )
}

/** Sparkline with a soft area fill; a pure function of the series. */
export function Spark({ data, color, height = 28, label }: { data: ReadonlyArray<number>; color: string; height?: number; label: string }) {
  const w = 160
  if (data.length < 2) return <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} aria-label={label} />
  const lo = Math.min(...data)
  const hi = Math.max(...data)
  const span = hi - lo || 1
  const xy = data.map((v, k) => [(k / (data.length - 1)) * w, height - 3 - ((v - lo) / span) * (height - 6)] as const)
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")
  const area = `0,${height} ${line} ${w},${height}`
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-label={label} style={{ display: "block" }}>
      <polygon points={area} fill={tint(color, 0.12)} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function Modal({ kicker, kickerIcon, title, onClose, children, footer, hints, narrow }: {
  kicker?: string
  kickerIcon?: IconName
  title: ReactNode
  onClose?: () => void
  children: ReactNode
  footer?: ReactNode
  hints?: ReactNode
  narrow?: boolean
}) {
  return (
    <div className="overlay" role="dialog" aria-modal="true">
      <div className={`modal${narrow ? " narrow" : ""}`}>
        <header>
          <div className="grow">
            {kicker && (
              <span className="crumb">
                {kickerIcon && <Icon name={kickerIcon} size={12} />}
                {kicker}
              </span>
            )}
            <h2>{title}</h2>
          </div>
          {onClose && (
            <button className="btn ghost icon-only" onClick={onClose} aria-label="close">
              <Icon name="x" />
            </button>
          )}
        </header>
        <div className="body">{children}</div>
        {(footer || hints) && (
          <footer>
            <span className="hints">{hints}</span>
            {footer}
          </footer>
        )}
      </div>
    </div>
  )
}

export function Tile({ k, v, n, tone }: { k: string; v: ReactNode; n?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="tile">
      <div className={`v ${tone ?? ""}`}>{v}</div>
      <div className="k">{k}</div>
      {n && <div className="n">{n}</div>}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <span className="kbd">{children}</span>
}
