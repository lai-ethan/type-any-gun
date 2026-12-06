// Seeded randomness for the progression layer. Its own copy (mulberry32, the
// same generator as sim/rng.ts) so this folder depends on nothing that is being
// edited elsewhere. Pure: no Math.random, no clock.

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
}

/** mulberry32: a fast 32-bit generator; the same seed always gives the same stream. */
export function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) | 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** A 32-bit FNV-1a style hash of numbers and strings, mixed: stable across platforms. */
export function hashSeed(...parts: (number | string)[]): number {
  let h = 0x811c9dc5;
  const mix = (x: number) => {
    h = Math.imul(h ^ (x | 0), 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  };
  for (const p of parts) {
    if (typeof p === 'number') mix(Math.trunc(p));
    else {
      mix(p.length);
      for (let i = 0; i < p.length; i++) mix(p.charCodeAt(i));
    }
  }
  return h >>> 0;
}

/** A child stream for one purpose (`tag`), so adding a draw elsewhere never shifts this one. */
export function subRng(seed: number, ...tag: (number | string)[]): Rng {
  return makeRng(hashSeed(seed, ...tag));
}

/** Integer in [lo, hi] inclusive. */
export function intIn(rng: Rng, lo: number, hi: number): number {
  return lo + Math.floor(rng.next() * (hi - lo + 1));
}

/** One item by weight (weights ≤ 0 never picked); undefined when nothing has weight. */
export function pickWeighted<T>(rng: Rng, items: readonly T[], weight: (t: T) => number): T | undefined {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  if (total <= 0) return undefined;
  let r = rng.next() * total;
  for (const it of items) {
    const w = Math.max(0, weight(it));
    if (w <= 0) continue;
    if (r < w) return it;
    r -= w;
  }
  // Float round-off: the last item with weight.
  for (let i = items.length - 1; i >= 0; i--) if (weight(items[i]!) > 0) return items[i];
  return undefined;
}

/** A shuffled copy (Fisher–Yates). */
export function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
