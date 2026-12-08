import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { startAnalytics } from "./analytics.ts"
import { AppCtx } from "./ui/ctx.ts"
import { Root } from "./ui/Root.tsx"
import "@fontsource-variable/inter/index.css"
import "@fontsource-variable/jetbrains-mono/index.css"
import "./styles.css"

const inspect = startAnalytics(location.hostname)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppCtx.Provider options={inspect ? { inspect } : undefined}>
      <Root />
    </AppCtx.Provider>
  </StrictMode>,
)
