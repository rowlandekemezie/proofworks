import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    projects: [
      { test: { name: "kernel", include: ["packages/kernel/test/**/*.prop.ts"], testTimeout: 120_000 } },
      { test: { name: "server", include: ["packages/server/test/**/*.prop.ts"], testTimeout: 120_000 } },
      { test: { name: "web", include: ["packages/web/test/**/*.prop.ts"], testTimeout: 120_000 } },
      { test: { name: "formal", include: ["test/**/*.prop.ts"], testTimeout: 600_000 } },
    ],
  },
})
