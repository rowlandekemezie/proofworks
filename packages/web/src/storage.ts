/** The player's persisted profile. Explicit data, loaded and saved at the edge. */
import type { ScenarioId } from "@proofworks/kernel"
import { randomId, readStorage, writeStorage } from "./effects.ts"

export interface Profile {
  readonly id: string
  readonly name: string
  readonly completed: ReadonlyArray<ScenarioId>
  readonly best: Readonly<Record<string, number>>
}

const KEY = "proofworks/profile/v1"

const ADJ = ["Lazy", "Formal", "Total", "Pure", "Lifted", "Strict", "Linear", "Dependent", "Inductive", "Monadic"]
const NOUN = ["Prover", "Checker", "Shipper", "Lemma", "Functor", "Invariant", "Refinement", "Fixpoint", "Thunk", "Kernel"]

export const loadProfile = async (): Promise<Profile> => {
  const raw = readStorage(KEY)
  if (raw) {
    try {
      const p = JSON.parse(raw) as Partial<Profile>
      if (typeof p.id === "string" && /^[a-z0-9]{8,32}$/.test(p.id) && typeof p.name === "string")
        return { id: p.id, name: p.name, completed: Array.isArray(p.completed) ? p.completed : [], best: p.best ?? {} }
    } catch {
      // fall through to a fresh profile
    }
  }
  const id = randomId()
  const n = parseInt(id.slice(0, 4), 36)
  const fresh: Profile = { id, name: `${ADJ[n % ADJ.length]} ${NOUN[(n >> 4) % NOUN.length]}`, completed: [], best: {} }
  writeStorage(KEY, JSON.stringify(fresh))
  return fresh
}

export const saveProfile = async (p: Profile): Promise<void> => writeStorage(KEY, JSON.stringify(p))
