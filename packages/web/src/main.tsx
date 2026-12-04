import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { AppCtx } from "./ui/ctx.ts"
import { Root } from "./ui/Root.tsx"
import "@fontsource-variable/inter/index.css"
import "@fontsource-variable/jetbrains-mono/index.css"
import "./styles.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppCtx.Provider>
      <Root />
    </AppCtx.Provider>
  </StrictMode>,
)
