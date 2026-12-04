/**
 * Infrastructure as an Effect: the whole deployment.
 *   pnpm build && pnpm deploy      (needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID)
 */
import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"
import Worker from "./packages/server/src/worker.ts"

export default Alchemy.Stack(
  "proofworks",
  {
    providers: Cloudflare.providers(),
    // `alchemy dev` without a Cloudflare account: keep state in .alchemy/ on disk.
    state: process.env.PROOFWORKS_LOCAL_STATE ? Alchemy.localState() : Cloudflare.state(),
  },
  Effect.gen(function* () {
    const worker = yield* Worker
    return { url: worker.url }
  }),
)
