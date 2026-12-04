/** Colours shared by the canvas renderer and the DOM views. */

/** `#rrggbb` → `rgba(r,g,b,a)`. */
export const tint = (hex: string, a: number): string => {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export const ITEM = { feature: "#f2c94c", bug: "#4ea7fc", hotfix: "#f17d9f" } as const

export const COLORS = {
  bg: "#0f1012",
  dot: "rgba(255,255,255,0.075)",
  dotMajor: "rgba(255,255,255,0.16)",
  card: "#17181b",
  cardHi: "#1d1e22",
  edge: "rgba(255,255,255,0.09)",
  edgeHi: "rgba(255,255,255,0.16)",
  text: "#f7f8f8",
  dim: "#8a8f98",
  faint: "#5f636b",
  pass: "#4cb782",
  fail: "#eb5757",
  belt: "rgba(255,255,255,0.24)",
  beltFail: "rgba(235,87,87,0.42)",
  select: "#8a93f5",
  warn: "#f2c94c",
  ...ITEM,
} as const

export const FONT_SANS = '"Inter Variable", Inter, system-ui, sans-serif'
export const FONT_MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace'
