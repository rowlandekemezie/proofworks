/**
 * The effect boundary. Real time, randomness and storage are read here and
 * nowhere else in the client; they reach the state machine only as event data.
 * (scripts/no-implicit-state.mts enforces this.)
 */

/** Call `emit(now)` every `ms` milliseconds; returns the disposer. */
export const clockEffect = (ms: number, emit: (now: number) => void): (() => void) => {
  const id = setInterval(() => emit(performance.now()), ms)
  return () => clearInterval(id)
}

export const now = (): number => performance.now()

/** A fresh 32-bit seed for a new contract. */
export const freshSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! || 1

export const todayUtc = (): string => new Date().toISOString().slice(0, 10)

export const readStorage = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export const writeStorage = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // private mode or blocked storage: progress just isn't remembered
  }
}

export const randomId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("")

/** Resolve on the next macrotask: lets long pure computations yield to input and paint. */
export const yieldToBrowser = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** Run `fn` once the browser is idle (or after a short delay where idle callbacks don't exist). */
export const whenIdle = (fn: () => void): void => {
  if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout: 2500 })
  else setTimeout(fn, 1200)
}
