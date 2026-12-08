/**
 * PostHog through the game's own origin under /ph, so content blockers that block analytics hosts
 * don't drop events and no third-party host appears in the page. An edge module: it does network
 * I/O (scripts/no-implicit-state.mts allows it here).
 */
export const PH_PREFIX = "/ph"
/** The PostHog cloud the project lives in (the same project as swfactory.org). */
const REGION = "eu"

export const isPosthogPath = (path: string): boolean => path === PH_PREFIX || path.startsWith(`${PH_PREFIX}/`)

/** Where a /ph request goes: static assets to the assets host, everything else to ingestion. */
export const posthogTarget = (u: URL): string => {
  const path = u.pathname.slice(PH_PREFIX.length) || "/"
  const host = path.startsWith("/static/") ? `${REGION}-assets.i.posthog.com` : `${REGION}.i.posthog.com`
  return `https://${host}${path}${u.search}`
}

/** Forward with the player's IP (PostHog derives the country, then discards it) and none of our cookies. */
export const proxyPosthog = async (req: Request): Promise<Response> => {
  const headers = new Headers(req.headers)
  headers.delete("cookie")
  const ip = req.headers.get("cf-connecting-ip")
  if (ip) headers.set("x-forwarded-for", ip)
  const hasBody = req.method !== "GET" && req.method !== "HEAD"
  const res = await fetch(posthogTarget(new URL(req.url)), { method: req.method, headers, body: hasBody ? req.body : null, redirect: "manual" })
  const out = new Headers(res.headers)
  out.delete("set-cookie")
  return new Response(res.body, { status: res.status, headers: out })
}
