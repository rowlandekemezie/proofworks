import { BoardScreen } from "./Board.tsx"
import { GameScreen, WatchScreen } from "./Game.tsx"
import { Menu } from "./Menu.tsx"
import { CommandPalette, usePaletteHotkey } from "./Palette.tsx"
import { useSel } from "./ctx.ts"
import { LogoMark } from "./icons.tsx"

type Screen = "boot" | "menu" | "loadingDaily" | "board" | "watching" | "game"

function Loading({ label }: { label: string }) {
  return (
    <div className="loading">
      <div className="col" style={{ alignItems: "center", gap: 14 }}>
        <LogoMark size={32} />
        <div className="row"><span className="spinner" />{label}</div>
      </div>
    </div>
  )
}

function Screen() {
  const screen = useSel((s) => (typeof s.value === "string" ? s.value : Object.keys(s.value)[0]) as Screen)
  switch (screen) {
    case "boot":
      return <Loading label="Loading" />
    case "loadingDaily":
      return <Loading label="Fetching today's seed" />
    case "menu":
      return <Menu />
    case "board":
      return <BoardScreen />
    case "watching":
      return <WatchScreen />
    case "game":
      return <GameScreen />
  }
}

export function Root() {
  usePaletteHotkey()
  return (
    <>
      <Screen />
      <CommandPalette />
    </>
  )
}
