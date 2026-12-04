import { BoardScreen } from "./Board.tsx"
import { GameScreen, WatchScreen } from "./Game.tsx"
import { Menu } from "./Menu.tsx"
import { useSel } from "./ctx.ts"

type Screen = "boot" | "menu" | "loadingDaily" | "board" | "watching" | "game"

export function Root() {
  const screen = useSel((s) => (typeof s.value === "string" ? s.value : Object.keys(s.value)[0]) as Screen)
  switch (screen) {
    case "boot":
    case "loadingDaily":
      return <div className="menu" style={{ display: "grid", placeItems: "center" }}><span className="muted mono">PROOFWORKS · loading…</span></div>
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
