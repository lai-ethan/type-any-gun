// The coverage ladder: what the matcher does with a word no lexicon phrase took. Each rung
// is tried in turn and the first that reads the word wins:
//   1. synonym: SYNONYMS names the lexicon phrase it means ("frigid" → "ice");
//   2. stem: the word with an ending taken off is a phrase or a synonym ("frostiest" → "frost");
//   3. typo: within a small edit distance of a one-word phrase or synonym ("explosve" → "explosive");
//   4. (the embedder, when one is loaded; in matcher.ts)
//   5. guess: a deterministic pick, by a hash of the word, from the ideas that fit what the
//      clause is about (the player, the enemies or the shot). Nothing typed is ignored.
// Rungs 1-3 count as understood for coverage; a guess does not (the model, when loaded, is
// then still asked). Pure: no randomness, no clock.

import { SYNONYM_TABLE } from './synonyms';

/** How a word was read. */
export type Rung = 'synonym' | 'stem' | 'typo' | 'guess';

/** `word`: for a typo, the word it was read as ("explosve" → "explosive"). */
export interface LadderRead { phrase: string; rung: Rung; word?: string }

/** The words a clause names the player with: a guess in it is a player idea. */
const PLAYER_WORDS = new Set(['me', 'my', 'i', 'im', 'myself', 'player', 'you', 'your', 'yourself', 'user', 'wielder', 'owner', 'self']);
/** The words a clause names the enemies with: a guess in it is something done to them. */
const ENEMY_WORDS = new Set(['enemy', 'enemies', 'them', 'they', 'foes', 'foe', 'targets', 'target', 'people', 'monsters', 'baddies',
  'bad', 'guys', 'opponents', 'opponent', 'everyone', 'everybody', 'victims', 'mobs', 'mob']);

/** Ideas a guess picks from, by subject; each a lexicon phrase. */
export const GUESS_POOLS: Readonly<Record<'player' | 'enemy' | 'shot', readonly string[]>> = {
  player: ['sprint', 'jump', 'glide', 'shield', 'heal', 'invisible', 'armor', 'vitality', 'thorns', 'lucky', 'blink', 'floaty'],
  enemy: ['freeze', 'burn', 'shock', 'mark', 'charm', 'fear', 'push', 'pull', 'slows', 'dance', 'polymorph', 'shrink', 'uppercut', 'poison'],
  shot: ['homing', 'bounc*', 'split', 'pierc*', 'boomerang', 'explod*', 'fire', 'ice', 'lightning', 'zone', 'orbit', 'big', 'fast',
    'accelerate', 'echo', 'vampire', 'gravity', 'chain'],
};

/** FNV-1a. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Synonym → lexicon phrase, from the table's "phrase: word word" lines. */
export const SYNONYMS: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  for (const line of SYNONYM_TABLE.split('\n')) {
    const at = line.indexOf(':');
    if (at < 0) continue;
    const phrase = line.slice(0, at).trim();
    for (const w of line.slice(at + 1).trim().split(/\s+/).filter(Boolean)) if (!m.has(w)) m.set(w, phrase);
  }
  return m;
})();

/** Optimal-string-alignment distance (a swap of two letters is one edit), or max + 1 once past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = new Array<number>(b.length + 1).fill(0);
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j]!;
    prev = cur;
    if (rowMin > max) return max + 1;
  }
  return prev[b.length]!;
}

/** The word with common endings taken off, most likely first. */
export function stems(w: string): string[] {
  const out: string[] = [];
  const add = (s: string): void => { if (s.length >= 3 && s !== w && !out.includes(s)) out.push(s); };
  const undouble = (s: string): string => (/([b-df-hj-np-tv-z])\1$/.test(s) ? s.slice(0, -1) : s);
  if (w.endsWith('iest')) add(`${w.slice(0, -4)}y`);
  if (w.endsWith('ier')) add(`${w.slice(0, -3)}y`);
  if (w.endsWith('ies')) add(`${w.slice(0, -3)}y`);
  if (w.endsWith('ied')) add(`${w.slice(0, -3)}y`);
  if (w.endsWith('ily')) add(`${w.slice(0, -3)}y`);
  for (const suf of ['ness', 'ment', 'ful', 'less', 'ish', 'able', 'ible', 'ation', 'ize', 'ise', 'ify', 'est', 'ing', 'ed', 'er', 'ly', 'es', 's', 'y', 'ic', 'al']) {
    if (!w.endsWith(suf) || w.length - suf.length < 3) continue;
    const base = w.slice(0, -suf.length);
    add(base);
    add(undouble(base));
    add(`${base}e`);
  }
  return out;
}

/** What the ladder knows: the one-word phrases and the synonyms, for stems and typos. */
export interface LadderIndex {
  /** One-word lexicon phrases (prefix phrases without their '*'), with their phrase text. */
  single: ReadonlyMap<string, string>;
  /** Prefix phrases ("explod*"): prefix → phrase text. */
  prefixes: readonly (readonly [string, string])[];
}

export function buildIndex(phrases: readonly string[]): LadderIndex {
  const single = new Map<string, string>();
  const prefixes: [string, string][] = [];
  for (const p of phrases) {
    if (p.includes(' ')) continue;
    if (p.endsWith('*')) prefixes.push([p.slice(0, -1), p]);
    else if (!single.has(p)) single.set(p, p);
  }
  return { single, prefixes };
}

function exact(w: string, ix: LadderIndex): string | undefined {
  const syn = SYNONYMS.get(w);
  if (syn !== undefined) return syn;
  const one = ix.single.get(w);
  if (one !== undefined) return one;
  return ix.prefixes.find(([pre]) => w.startsWith(pre))?.[1];
}

/** True when `b` is `a` with two neighbouring letters swapped. */
function transposed(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const diff: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
  return diff.length === 2 && diff[1] === diff[0]! + 1 && a[diff[0]!] === b[diff[1]!] && a[diff[1]!] === b[diff[0]!];
}

/** True when a typo of `w` may be `cand` at distance `d` (see the rules inside). */
function typoAllowed(w: string, cand: string, d: number): boolean {
  if (cand.length < 4 || cand[0] !== w[0]) return false;
  // A one-letter change is as often another real word ("unread"/"undead", "bolts"/"bots") as a typo:
  // only in longer words (a swap of neighbours always). Two edits only in long words that keep their ends.
  // One vowel for another, or a doubled letter dropped, in a word that sounds the same ("poisen", "hamer") is a typo.
  if (d === 1 && w.length >= 5 && skeleton(w) === skeleton(cand)) return true;
  // One letter dropped from a longer word, its start kept ("goden" → golden, "sient" → silent).
  if (d === 1 && w.length >= 5 && cand.length === w.length + 1 && w.slice(0, 2) === cand.slice(0, 2)) return true;
  if (d === 1 && w.length < 6 && !transposed(w, cand)) return false;
  if (d === 1 && cand.length === w.length && w.length < 7 && !transposed(w, cand)) return false;
  // Two edits: long words that keep their ends, or words of six letters or more that sound the same ("lanchur").
  if (d === 2 && !((w.length >= 8 && w.slice(0, 2) === cand.slice(0, 2) && w.slice(-2) === cand.slice(-2))
    || (w.length >= 6 && cand.length >= 6 && Math.abs(cand.length - w.length) <= 1 && w.at(-1) === cand.at(-1) && skeleton(w) === skeleton(cand)))) return false;
  return d <= 2;
}

/**
 * How a word sounds, roughly: doubled letters once, "-ur"/"-or"/"-ar" said "-er", "-ey"/"-ie" said "-y", "ph" as
 * "f", "ck" as "k", and its vowels after the first letter dropped ("lanchur", "launcher" → "lnchr").
 */
export function skeleton(w0: string): string {
  let w = w0.toLowerCase().replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/(.)\1+/g, '$1');
  w = w.replace(/(?:ur|or|ar|re)$/, 'er').replace(/(?:ey|ie)$/, 'y');
  return w[0] + w.slice(1).replace(/[aeiouy]/g, '');
}

/**
 * The known word a typo stands for: the nearest of `known` (then a prefix of `prefixes`, completed with
 * the typo's own ending) within the edit rules, or undefined. Ties go to the first found.
 */
export function correctTypo(w: string, known: Iterable<string>, prefixes: readonly string[] = [], weapons: ReadonlySet<string> = new Set()): string | undefined {
  if (w.length < 5 || /\d/.test(w)) return undefined;
  // A weapon noun with one letter dropped ("pistl", "rifl"): weapon nouns are few, so the short form is safe.
  for (const cand of weapons) {
    if (cand.length === w.length + 1 && cand[0] === w[0] && editDistance(w, cand, 1) === 1) return cand;
  }
  const max = w.length >= 6 ? 2 : 1;
  let best: string | undefined;
  let bestD = max + 1;
  for (const cand of known) {
    if (Math.abs(cand.length - w.length) > max || cand[0] !== w[0]) continue;
    const d = editDistance(w, cand, max);
    if (!typoAllowed(w, cand, d)) continue;
    // At the same distance a swap of neighbours (the commonest typo) wins: "thonrs" is "thorns", not "thors".
    // And a word that sounds the same beats one that does not ("barning" is burning, not barking).
    const sc = (c: string, k: number) => k * 4 - (transposed(w, c) ? 2 : 0) - (skeleton(w) === skeleton(c) ? 1 : 0);
    if (best === undefined || sc(cand, d) < sc(best, bestD)) { bestD = d; best = cand; }
  }
  if (best !== undefined) return best;
  // Said as it sounds ("lanchur" → launcher, "bazuka" → bazooka): the only known word that sounds the same.
  if (w.length >= 5) {
    const k = skeleton(w);
    const same = [...new Set([...known].filter((c) => c.length >= 5 && c[0] === w[0] && c.at(-1) === w.at(-1) && Math.abs(c.length - w.length) <= 3 && skeleton(c) === k))];
    if (same.length === 1) return same[0];
  }
  for (const pre of prefixes) {
    if (w.length < 6 || w.length < pre.length || w[0] !== pre[0]) continue;
    if (editDistance(w.slice(0, pre.length), pre, 1) <= 1) return pre + w.slice(pre.length);
  }
  return undefined;
}

/** Rungs 1-3 for one word: a synonym, a stem, or a typo of something the lexicon reads. */
export function readWord(w: string, ix: LadderIndex): LadderRead | undefined {
  const syn = SYNONYMS.get(w);
  if (syn !== undefined) return { phrase: syn, rung: 'synonym' };
  for (const s of stems(w)) {
    const hit = exact(s, ix);
    if (hit !== undefined) return { phrase: hit, rung: 'stem' };
  }
  const fixed = correctTypo(w, [...ix.single.keys(), ...SYNONYMS.keys()], ix.prefixes.map(([pre]) => pre));
  const phrase = fixed === undefined ? undefined : exact(fixed, ix);
  return phrase === undefined ? undefined : { phrase, rung: 'typo', word: fixed! };
}

/** Who a clause is about, from its words: the player, the enemies, or (by default) the shot. */
export function subjectOf(clause: readonly string[]): 'player' | 'enemy' | 'shot' {
  if (clause.some((w) => PLAYER_WORDS.has(w))) return 'player';
  if (clause.some((w) => ENEMY_WORDS.has(w))) return 'enemy';
  return 'shot';
}

/** Rung 5: the idea a word nothing else read is taken as, picked by its hash from its subject's pool. */
export function guessFor(w: string, clause: readonly string[], has: (phrase: string) => boolean = () => false): LadderRead {
  const pool = GUESS_POOLS[subjectOf(clause)];
  const at = hash(w) % pool.length;
  // In an edit, the first idea from there the gun does not already have: a guess always changes something.
  for (let k = 0; k < pool.length; k++) {
    const phrase = pool[(at + k) % pool.length]!;
    if (!has(phrase)) return { phrase, rung: 'guess' };
  }
  return { phrase: pool[at]!, rung: 'guess' };
}
