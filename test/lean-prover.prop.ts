/**
 * Differential test: the in-game tactic prover (Proof Forge) against real Lean 4.
 *
 * Soundness direction that matters for the lesson's claim "your script is
 * valid Lean": every script the game accepts must also be accepted by Lean.
 * We generate random theorems, find proofs with guided random search in the
 * game's prover, write them all to one Lean file, and require `lean` to check it.
 */
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import * as L from "../packages/kernel/src/lessons.ts"
import * as P from "../packages/kernel/src/prover.ts"
import { ANSWERS } from "../packages/kernel/test/answers.ts"
import { leanTheorem, prop, randomProof } from "../packages/kernel/test/proofgen.ts"

// Run from proofs/ so elan picks the toolchain pinned in proofs/lean-toolchain.
const PROOFS = join(import.meta.dirname, "..", "proofs")

const lean = (source: string): { ok: boolean; out: string } => {
  const dir = mkdtempSync(join(tmpdir(), "pw-lean-"))
  try {
    const file = join(dir, "Check.lean")
    writeFileSync(file, source)
    try {
      return { ok: true, out: execFileSync("lean", [file], { cwd: PROOFS, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string }
      return { ok: false, out: `${err.stdout ?? ""}${err.stderr ?? ""}` }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("Proof Forge ⊆ Lean 4", () => {
  it("the lesson's reference proofs check in Lean", () => {
    const scripts = ANSWERS.proofs.split("\n---\n")
    const src = L.THEOREMS.map((t, k) => leanTheorem(t.name, t.statement, P.splitScript(scripts[k]!))).join("\n")
    const r = lean(src)
    expect(r.out).toBe("")
    expect(r.ok).toBe(true)
  })

  it("every proof the game accepts, Lean accepts", () => {
    const found = new Map<string, string[]>()
    fc.assert(
      fc.property(prop, fc.array(fc.nat(), { minLength: 1, maxLength: 40 }), (theorem, picks) => {
        const { script, closed } = randomProof(theorem, picks)
        if (closed && script.length > 0) found.set(P.show(theorem) + "\u0000" + script.join(";"), [P.show(theorem), ...script])
      }),
      { numRuns: Number(process.env.PW_RUNS ?? 6000), seed: Number(process.env.PW_SEED ?? 20261204) },
    )
    const proofs = [...found.values()].slice(0, Number(process.env.PW_LEAN_PROOFS ?? 400))
    expect(proofs.length).toBeGreaterThan(100)
    const src = proofs.map(([stmt, ...script], k) => leanTheorem(`gen${k}`, P.parseProp(stmt!)!, script)).join("\n")
    const r = lean(src)
    if (!r.ok) {
      // Report the first rejected theorem with its script for diagnosis.
      const m = /Check\.lean:(\d+):/.exec(r.out)
      const line = m ? Number(m[1]) : 0
      const lines = src.split("\n")
      let start = line - 1
      while (start > 0 && !lines[start]!.startsWith("theorem")) start--
      let end = start + 1
      while (end < lines.length && !lines[end]!.startsWith("theorem")) end++
      expect.fail(`Lean rejected a proof the game accepted:\n${lines.slice(start, end).join("\n")}\n---\n${r.out.slice(0, 1500)}`)
    }
  })
})
