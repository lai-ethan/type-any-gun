// Is it an English word? A Bloom filter of the system word list (scripts/gen-words.ts builds
// words-data.ts), loaded lazily: the interpreter uses it only to tell a real word it has no
// meaning for ("philosophy", "unread") from a made-up one ("zorblax"), which seeds a gun of its
// own (seeded.ts). About 3% of made-up words read as real (false positives); a real word never
// reads as made up unless it is missing from the list (anything past 12 letters reads as real).

export const BLOOM_K = 5;
/** Bits for `n` words at about 7.3 bits a word (3% false positives), a multiple of 8. */
export function bloomBits(n: number): number {
  return Math.ceil((n * 7.3) / 8) * 8;
}

function fnv(s: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}

/** The BLOOM_K bit positions of `w` in a filter of `m` bits. */
export function bloomHashes(w: string, m: number): number[] {
  const a = fnv(w, 0x811c9dc5);
  const b = fnv(w, 0x01234567) | 1;
  const out: number[] = [];
  for (let i = 0; i < BLOOM_K; i++) out.push(((a + Math.imul(i, b)) >>> 0) % m);
  return out;
}

let bits: Uint8Array | null = null;
let m = 0;
let loading: Promise<void> | null = null;

/** Loads the filter (once). */
export function loadWords(): Promise<void> {
  loading ??= import('./words-data').then((d) => {
    m = d.WORD_BITS;
    const raw = atob(d.WORD_BLOOM);
    bits = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bits[i] = raw.charCodeAt(i);
  }).catch(() => { bits = null; });
  return loading;
}

/** True when `w` (lower case) is in the word list; true for everything until loadWords has finished (nothing reads as made up). */
export function inWordList(w: string): boolean {
  if (!bits) return true;
  if (!/^[a-z]{3,12}$/.test(w)) return true;
  for (const h of bloomHashes(w, m)) if ((bits[h >>> 3]! & (1 << (h & 7))) === 0) return false;
  return true;
}
