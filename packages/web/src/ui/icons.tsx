/**
 * A small, consistent icon set: 16×16, 1.5px strokes, currentColor.
 * Pure components, no state.
 */
import type { ReactNode } from "react"

const PATHS = {
  home: <path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5h-3v-4h-4v4H3a.5.5 0 0 1-.5-.5Z" />,
  play: <path d="M5 3.2v9.6a.4.4 0 0 0 .6.35l7.6-4.8a.4.4 0 0 0 0-.7L5.6 2.85a.4.4 0 0 0-.6.35Z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="4" y="3" width="2.6" height="10" rx=".6" fill="currentColor" stroke="none" />
      <rect x="9.4" y="3" width="2.6" height="10" rx=".6" fill="currentColor" stroke="none" />
    </>
  ),
  step: (
    <>
      <path d="M3.5 3.6v8.8a.4.4 0 0 0 .62.33L10.5 8.3a.4.4 0 0 0 0-.66L4.12 3.27a.4.4 0 0 0-.62.33Z" fill="currentColor" stroke="none" />
      <path d="M12.5 3.5v9" />
    </>
  ),
  bolt: <path d="M8.8 1.8 3.5 9h4l-.8 5.2L12.5 7h-4Z" />,
  cursor: <path d="m3.5 3.5 3.6 9.3 1.4-3.8 3.8-1.4Z" />,
  grid: (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </>
  ),
  book: <path d="M3 3.2c1.6-.5 3.3-.3 5 .9 1.7-1.2 3.4-1.4 5-.9v9.3c-1.6-.5-3.3-.3-5 .9-1.7-1.2-3.4-1.4-5-.9ZM8 4.1v9.3" />,
  chart: <path d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5" />,
  flask: <path d="M6.2 2.5h3.6M6.7 2.5v4L3 12.4a.8.8 0 0 0 .7 1.1h8.6a.8.8 0 0 0 .7-1.1L9.3 6.5v-4M4.6 9.8h6.8" />,
  trophy: <path d="M5 2.5h6v3.8a3 3 0 0 1-6 0ZM5 4H2.8a2 2 0 0 0 2.4 2.6M11 4h2.2a2 2 0 0 1-2.4 2.6M8 9.3v2.4M5.5 13.5h5M6.3 11.7h3.4" />,
  calendar: (
    <>
      <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
      <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
    </>
  ),
  box: <path d="m8 2.2 5.5 3v5.6L8 13.8l-5.5-3V5.2ZM2.7 5.3 8 8.2l5.3-2.9M8 8.2v5.5" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.3 3.3" />
    </>
  ),
  x: <path d="m4 4 8 8M12 4l-8 8" />,
  check: <path d="m3.5 8.3 2.8 2.8 6.2-6.4" />,
  chevronRight: <path d="m6.5 4 4 4-4 4" />,
  chevronLeft: <path d="m9.5 4-4 4 4 4" />,
  chevronUp: <path d="m4 9.5 4-4 4 4" />,
  chevronDown: <path d="m4 6.5 4 4 4-4" />,
  arrowRight: <path d="M3 8h10M9 4l4 4-4 4" />,
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.3" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
    </>
  ),
  users: (
    <>
      <circle cx="6" cy="5.5" r="2.3" />
      <path d="M2 13c.4-2.2 2-3.5 4-3.5s3.6 1.3 4 3.5M10.5 3.4a2.3 2.3 0 0 1 0 4.3M12 9.8c1 .5 1.8 1.6 2 3.2" />
    </>
  ),
  shield: <path d="M8 1.9 13 3.8v3.6c0 3-2.1 5.4-5 6.7-2.9-1.3-5-3.7-5-6.7V3.8Z" />,
  shieldCheck: <path d="M8 1.9 13 3.8v3.6c0 3-2.1 5.4-5 6.7-2.9-1.3-5-3.7-5-6.7V3.8ZM5.7 8l1.6 1.6 3-3.2" />,
  alert: <path d="M8 2.3 14 13H2ZM8 6.5v3M8 11.2v.3" />,
  wrench: <path d="M10.8 2.6a3 3 0 0 0-3.4 4L2.8 11.2a1.4 1.4 0 0 0 2 2l4.6-4.6a3 3 0 0 0 4-3.4l-1.8 1.8-1.9-.5-.5-1.9Z" />,
  sparkles: <path d="M6.5 2.5 7.6 5.9 11 7 7.6 8.1 6.5 11.5 5.4 8.1 2 7l3.4-1.1ZM12 9.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4L10 11.5l1.4-.6Z" />,
  coins: (
    <>
      <ellipse cx="6.5" cy="5" rx="4" ry="2" />
      <path d="M2.5 5v3c0 1.1 1.8 2 4 2s4-.9 4-2V5M5.5 10.9v1.1c0 1.1 1.8 2 4 2s4-.9 4-2V9c0-1-1.4-1.8-3.3-2" />
    </>
  ),
  star: <path d="m8 2.3 1.7 3.6 3.9.5-2.9 2.7.8 3.9L8 11.1 4.5 13l.8-3.9-2.9-2.7 3.9-.5Z" />,
  bulb: <path d="M6 12h4M6.5 14h3M8 2.3a4 4 0 0 0-2.4 7.2c.3.3.5.7.5 1.1V11h3.8v-.4c0-.4.2-.8.5-1.1A4 4 0 0 0 8 2.3Z" />,
  trend: <path d="M2.5 11.5 6 8l2.5 2.5 5-5M10 5.5h3.5V9" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.2l2.2 1.3" />
    </>
  ),
  cube: <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5ZM2.5 5 8 8.2 13.5 5M8 8.2v6" />,
  focus: <path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z" />,
  layers: <path d="m8 2.5 5.5 3L8 8.5l-5.5-3ZM2.5 8 8 11l5.5-3M2.5 10.5 8 13.5l5.5-3" />,
  rocket: <path d="M9.3 2.6c2 .2 3.8 2 4.1 4.1L9.6 10.5 5.5 6.4ZM5.5 6.4 3 6.6 2 8.5l2.4.6M9.6 10.5l-.2 2.5-1.9 1-.6-2.4M4.6 11.4 3 13" />,
  eye: (
    <>
      <path d="M1.8 8S4 3.5 8 3.5 14.2 8 14.2 8 12 12.5 8 12.5 1.8 8 1.8 8Z" />
      <circle cx="8" cy="8" r="1.9" />
    </>
  ),
  command: <path d="M6 6V4.3A1.8 1.8 0 1 0 4.3 6H11.7A1.8 1.8 0 1 0 10 4.3v7.4a1.8 1.8 0 1 0 1.7-1.7H4.3A1.8 1.8 0 1 0 6 11.7Z" />,
  replay: <path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.8v2.7h2.7" />,
  terminal: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="m4.8 6.3 2 1.7-2 1.7M8.5 10h2.7" />
    </>
  ),
  plus: <path d="M8 3v10M3 8h10" />,
  minus: <path d="M3 8h10" />,
  trash: <path d="M3 4.5h10M6.3 4.5V3h3.4v1.5M4.5 4.5l.6 8.4c0 .4.4.6.7.6h4.4c.4 0 .7-.3.7-.6l.6-8.4" />,
  move: <path d="M8 2v12M2 8h12M8 2 6.3 3.7M8 2l1.7 1.7M8 14l-1.7-1.7M8 14l1.7-1.7M2 8l1.7-1.7M2 8l1.7 1.7M14 8l-1.7-1.7M14 8l-1.7 1.7" />,
  link: <path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8" />,
  sidebar: (
    <>
      <rect x="2" y="2.8" width="12" height="10.4" rx="1.5" />
      <path d="M6.2 2.8v10.4" />
    </>
  ),
  activity: <path d="M1.8 8h2.6l1.8-4.3 3.4 8.6 1.8-4.3h2.8" />,
  external: <path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />,
  user: (
    <>
      <circle cx="8" cy="5.5" r="2.6" />
      <path d="M3 13.5c.5-2.5 2.5-4 5-4s4.5 1.5 5 4" />
    </>
  ),
} as const satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 16, className, title }: { name: IconName; size?: number; className?: string; title?: string }) {
  return (
    <svg
      className={`icon${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title && <title>{title}</title>}
      {PATHS[name]}
    </svg>
  )
}

/** The Proofworks mark: a turnstile (⊢, "proves") inside a rounded square. */
export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="pw-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b93ff" />
          <stop offset="1" stopColor="#4a51c9" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="6.5" fill="url(#pw-mark)" />
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="none" stroke="rgba(255,255,255,.28)" />
      <path d="M8 6.5v11M8 12h8.5" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

export type Status = "done" | "active" | "todo" | "backlog" | "failed"

/** Issue-tracker style status glyphs. */
export function StatusIcon({ status, size = 14 }: { status: Status; size?: number }) {
  switch (status) {
    case "done":
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" aria-label="done" className="status">
          <circle cx="7" cy="7" r="6" fill="var(--accent)" />
          <path d="m4.3 7.1 1.9 1.9 3.6-3.8" fill="none" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case "active":
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" aria-label="in progress" className="status">
          <circle cx="7" cy="7" r="5.6" fill="none" stroke="var(--warn)" strokeWidth="1.5" />
          <path d="M7 3.2a3.8 3.8 0 0 1 0 7.6Z" fill="var(--warn)" />
        </svg>
      )
    case "todo":
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" aria-label="todo" className="status">
          <circle cx="7" cy="7" r="5.6" fill="none" stroke="var(--dim)" strokeWidth="1.5" />
        </svg>
      )
    case "backlog":
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" aria-label="backlog" className="status">
          <circle cx="7" cy="7" r="5.6" fill="none" stroke="var(--faint)" strokeWidth="1.5" strokeDasharray="1.8 1.9" />
        </svg>
      )
    case "failed":
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" aria-label="failed" className="status">
          <circle cx="7" cy="7" r="6" fill="var(--bad)" />
          <path d="m5 5 4 4M9 5l-4 4" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      )
  }
}
