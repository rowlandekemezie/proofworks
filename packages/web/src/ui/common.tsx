import type { ReactNode } from "react"
import { STATIONS, type StationType } from "@proofworks/kernel"

export const money = (n: number): string => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US")}`
export const fixed = (n: number | null, d = 1): string => (n === null || !Number.isFinite(n) ? "–" : n.toFixed(d))
export const pct = (n: number | null): string => (n === null ? "–" : `${Math.round(n * 100)}%`)

export function Glyph({ type, size = 30 }: { type: StationType; size?: number }) {
  const s = STATIONS[type]
  return (
    <span className="glyph" style={{ background: s.color, width: size, display: "inline-block" }}>
      {s.glyph}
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
      <button aria-label={`decrease ${label}`} onClick={onDec} disabled={decDisabled}>−</button>
      <span>{value}</span>
      <button aria-label={`increase ${label}`} onClick={onInc} disabled={incDisabled}>+</button>
    </span>
  )
}

/** Tiny SVG sparkline; a pure function of the series. */
export function Spark({ data, color, height = 34, label }: { data: ReadonlyArray<number>; color: string; height?: number; label: string }) {
  const w = 140
  if (data.length < 2) return <svg width={w} height={height} aria-label={label} />
  const lo = Math.min(...data)
  const hi = Math.max(...data)
  const span = hi - lo || 1
  const pts = data.map((v, k) => `${((k / (data.length - 1)) * w).toFixed(1)},${(height - 3 - ((v - lo) / span) * (height - 6)).toFixed(1)}`)
  return (
    <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} aria-label={label} style={{ display: "block", maxWidth: "100%" }}>
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

export function Modal({ kicker, title, onClose, children, footer, narrow }: {
  kicker?: string
  title: ReactNode
  onClose?: () => void
  children: ReactNode
  footer?: ReactNode
  narrow?: boolean
}) {
  return (
    <div className="overlay" role="dialog" aria-modal="true">
      <div className={`modal${narrow ? " narrow" : ""}`}>
        <header>
          <div>
            {kicker && <div className="kicker">{kicker}</div>}
            <h2>{title}</h2>
          </div>
          {onClose && (
            <button className="btn ghost" onClick={onClose} aria-label="close">
              ✕
            </button>
          )}
        </header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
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
