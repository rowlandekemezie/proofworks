/** PostHog, loaded on demand by analytics.ts. The slim build plus the analytics extensions only. */
import posthog from "posthog-js/dist/module.slim.js"
import { AnalyticsExtensions } from "posthog-js/dist/extension-bundles.js"

export const start = (key: string, uiHost: string) => {
  posthog.init(key, {
    api_host: "/ph",
    ui_host: uiHost,
    defaults: "2026-01-30",
    // No cookies and nothing that outlives the tab.
    persistence: "sessionStorage",
    person_profiles: "identified_only",
    capture_pageview: true,
    capture_pageleave: true,
    __extensionClasses: { ...AnalyticsExtensions },
  })
  // One PostHog project serves swfactory.org and the game; this tells their events apart.
  posthog.register({ app: "proofworks" })
  return posthog
}
