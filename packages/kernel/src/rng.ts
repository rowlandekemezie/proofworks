/**
 * Seeded PRNG with its whole state in one uint32 that lives inside the game
 * state. No Math.random anywhere in the kernel: same seed + same commands
 * means the same game, on every machine, forever.
 *
 * Algorithm: mulberry32 (public domain).
 */
export type Rng = number

export const seedRng = (seed: number): Rng => seed >>> 0

/** Next value in [0, 2^32) and the advanced state. */
export const nextU32 = (r: Rng): readonly [number, Rng] => {
  const s = (r + 0x6d2b79f5) >>> 0
  let t = s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return [(t ^ (t >>> 14)) >>> 0, s]
}

/** Uniform integer in [0, n). */
export const below = (r: Rng, n: number): readonly [number, Rng] => {
  const [x, r2] = nextU32(r)
  return [n <= 0 ? 0 : x % n, r2]
}

/** True with probability perMille/1000. */
export const chance = (r: Rng, perMille: number): readonly [boolean, Rng] => {
  const [x, r2] = below(r, 1000)
  return [x < perMille, r2]
}

/** FNV-1a hash of a string to a uint32 (daily seeds, run ids). */
export const hashString = (s: string): number => {
  let h = 0x811c9dc5
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
