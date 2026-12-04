/** Known-good lesson answers (test-only; the client never bundles this). */
import { lockInvariants, PROPERTY_KINDS } from "../src/lessons.ts"
import type { LessonId } from "../src/types.ts"

export const ANSWERS: Readonly<Record<LessonId, string>> = {
  examples: "15,0,10|2000",
  properties: "roundtrip:aaaaaaaaaa",
  interleavings: "1 2 1 2|cas",
  specs: `${lockInvariants("atomic").join(",")}|${lockInvariants("naive").join(",")}|${PROPERTY_KINDS.map(([, k]) => k).join("")}`,
  proofs: [
    "intro h\nobtain ⟨hp, hq⟩ := h\nconstructor\nexact hq\nexact hp",
    "intro hpq hqr hp\napply hqr\napply hpq\nexact hp",
    "intro h\nrcases h with hp | hq\nright\nexact hp\nleft\nexact hq",
    "intro hpq hnq hp\napply hnq\napply hpq\nexact hp",
  ].join("\n---\n"),
  flow: "4,6,b",
}
