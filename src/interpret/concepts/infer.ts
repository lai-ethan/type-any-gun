// Reading words the knowledge base does not have. In order:
//   1. stems and plurals (knowledge.lookup)
//   2. stretched and doubled words ("poooop", "poopoo" → poop)
//   3. weapon suffixes and compounds ("fartzooka" → fart + zooka, "snotcannon")
//   4. size/intensity prefixes ("megafart", "ultrapoop")
//   5. typos: edit distance to a known word
//   6. a model answer, when the caller injected one (askModel / modelFields)
//   7. letter-shape and sound heuristics plus a deterministic hash: the same unknown
//      word always gives the same thing
// Every reading records HOW it was read. Pure and deterministic.

import { applyFields, knowledge, lookup, parseCodes, type Entry, type Fields, type Pos } from './knowledge';
import {
  ELEMENTS, MATERIALS, SHAPES, SURFACES, TRAITS, emptyProps,
  type Element, type Material, type Props, type Surface, type Trait,
} from './ontology';

export type How = 'known' | 'stem' | 'stretched' | 'doubled' | 'suffix' | 'compound' | 'prefix' | 'typo' | 'model' | 'guess';

export interface Reading {
  /** The word as typed. */
  word: string;
  how: How;
  /** The known word(s) it was read through ("fartzooka" → ["fart", "zooka"]). */
  via: string[];
  pos: Pos;
  entry?: Entry;
  props: Props;
  /** A weapon head found inside the word ("zooka" in "fartzooka"). */
  head?: Entry;
  /** Extra fields a prefix adds ("mega" → s+2). */
  extra?: Fields;
}

/** FNV-1a, 32-bit: a stable hash for the last-resort guess. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Levenshtein distance, giving up above `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Weapon-head endings found inside made-up words, longest first. */
export const HEAD_SUFFIXES: readonly [string, string][] = [
  ['launcher', 'launcher'], ['thrower', 'thrower'], ['blaster', 'blaster'], ['shooter', 'shooter'], ['cannon', 'cannon'],
  ['sprayer', 'sprayer'], ['bazooka', 'bazooka'], ['zooka', 'zooka'], ['inator', 'inator'], ['nator', 'inator'],
  ['omatic', 'o matic'], ['matic', 'matic'], ['tron', 'tron'], ['gun', 'gun'], ['ray', 'ray'], ['beam', 'beam'],
  ['spray', 'spray'], ['hose', 'hose'], ['bomb', 'bomb'], ['blower', 'blower'], ['zapper', 'zapper'], ['lobber', 'lobber'],
  ['flinger', 'flinger'], ['chucker', 'chucker'], ['staff', 'staff'], ['wand', 'wand'], ['glove', 'glove'], ['storm', 'storm'],
];

/** Intensity / size prefixes on made-up words. */
const PREFIXES: readonly [string, string][] = [
  ['mega', 's+2'], ['giga', 's+2'], ['ultra', 's+1'], ['super', 's+1'], ['hyper', '+fast'], ['micro', 's-2'], ['mini', 's-1'],
  ['tiny', 's-2'], ['big', 's+1'], ['turbo', '+fast'], ['robo', '+mechanical'], ['cyber', '+mechanical'], ['zombie', '+gross'],
  ['ghost', '+ghostly'], ['fire', '!fire'], ['ice', '!ice'], ['electro', '!shock'], ['toxi', '!poison'], ['stinky', '!stink'],
];

const known = (w: string, pos: Pos) => lookup(w, pos);

/** A noun, adjective, verb or head reading of a known word (nouns first). */
function knownAny(w: string, order: readonly Pos[] = ['n', 'a', 'v', 'w']): { entry: Entry; stem: string } | undefined {
  for (const p of order) {
    const r = known(w, p);
    if (r) return r;
  }
  return undefined;
}

function fromEntry(word: string, how: How, via: string[], entry: Entry): Reading {
  return { word, how, via, pos: entry.pos, entry, props: entry.props };
}

/** "poooop" → "poop"; "fartttt" → "fart": letter runs of 3+ shrink to 2, then to 1. */
function unstretch(w: string): string[] {
  const two = w.replace(/(.)\1{2,}/g, '$1$1');
  const one = w.replace(/(.)\1{2,}/g, '$1');
  return [...new Set([two, one])].filter((x) => x !== w);
}

/** "poopoo" → "poo"; "boomboom" → "boom". */
function undouble(w: string): string | undefined {
  if (w.length >= 4 && w.length % 2 === 0) {
    const h = w.slice(0, w.length / 2);
    if (h === w.slice(w.length / 2)) return h;
  }
  return undefined;
}

let typoIndex: Map<string, string[]> | undefined;
/** Known single words bucketed by first letter, for the typo search. */
function typoCandidates(first: string): string[] {
  if (!typoIndex) {
    typoIndex = new Map();
    const kb = knowledge();
    for (const pos of ['n', 'v', 'a', 'w'] as const) {
      for (const name of kb.byPos[pos].keys()) {
        if (name.includes(' ') || name.length < 3) continue;
        const k = name[0]!;
        const list = typoIndex.get(k) ?? [];
        if (!list.includes(name)) list.push(name);
        typoIndex.set(k, list);
      }
    }
  }
  return typoIndex.get(first) ?? [];
}

/** The nearest known word within 1 edit (2 for words of 7+ letters), same first letter; ties → shortest, then alphabetical. */
export function correctTypo(w: string): string | undefined {
  if (w.length < 4) return undefined;
  const max = w.length >= 7 ? 2 : 1;
  let best: string | undefined;
  let bestD = max + 1;
  for (const c of typoCandidates(w[0]!)) {
    const d = editDistance(w, c, max);
    if (d < bestD || (d === bestD && best !== undefined && (c.length < best.length || (c.length === best.length && c < best)))) {
      best = c; bestD = d;
    }
  }
  return bestD <= max ? best : undefined;
}

/** True when `a` is `b` with two neighbouring letters swapped. */
function swapped(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const diff: number[] = [];
  for (let i = 0; i < a.length && diff.length <= 2; i++) if (a[i] !== b[i]) diff.push(i);
  return diff.length === 2 && diff[1] === diff[0]! + 1 && a[diff[0]!] === b[diff[1]!] && a[diff[1]!] === b[diff[0]!];
}

/** A weapon word (head) one edit or one swap away from `w` ("shotgnu" → "shotgun"), if any. */
function weaponTypo(w: string): string | undefined {
  if (w.length < 5) return undefined;
  for (const name of knowledge().byPos.w.keys()) {
    if (name.includes(' ') || name[0] !== w[0] || Math.abs(name.length - w.length) > 1) continue;
    if (swapped(w, name) || editDistance(w, name, 1) <= 1) return name;
  }
  return undefined;
}

/** Splits a made-up word into a known part and a weapon head ending ("fartzooka"). */
function splitHead(w: string): { stem: string; head: Entry; headWord: string } | undefined {
  for (const [suffix, headWord] of HEAD_SUFFIXES) {
    if (!w.endsWith(suffix) || w.length < suffix.length + 2) continue;
    const head = known(headWord, 'w')?.entry;
    if (!head) continue;
    let stem = w.slice(0, -suffix.length).replace(/[-_]$/, '');
    if (stem.endsWith('o') && !knownAny(stem) && stem.length > 3) stem = stem.slice(0, -1); // "fart-o-matic"
    return { stem, head, headWord };
  }
  return undefined;
}

/** Splits a word into two known nouns/adjectives ("snotrocket" → snot + rocket), longest right part first. */
function splitCompound(w: string): [Reading, Reading] | undefined {
  for (let i = 3; i <= w.length - 3; i++) {
    const a = w.slice(0, i);
    const b = w.slice(i);
    const rb = knownAny(b, ['n', 'w', 'a']);
    if (!rb) continue;
    const ra = knownAny(a, ['n', 'a']);
    if (!ra) continue;
    return [fromEntry(a, 'known', [ra.stem], ra.entry), fromEntry(b, 'known', [rb.stem], rb.entry)];
  }
  return undefined;
}

// ── heuristics for the truly unknown ────────────────────────────────────────

const PALETTE = ['#e04848', '#f08c30', '#f0d040', '#70c040', '#30b0a0', '#3a80e0', '#8a50d0', '#e060b0', '#a06a3a',
  '#f0f0f0', '#404850', '#60e0f0', '#c0e060', '#ff7090', '#d0a040', '#7070ff'];
const GUESS_MATERIALS: readonly Material[] = ['goo', 'rubber', 'metal', 'stone', 'plastic', 'energy', 'food', 'crystal',
  'flesh', 'gas', 'wood', 'cloth'];
const GUESS_TRAITS: readonly Trait[] = ['funny', 'glowing', 'smelly', 'cute', 'angry', 'spinning', 'sleepy',
  'loud', 'dizzy', 'seeking', 'fast', 'hopping', 'swarm', 'growing'];
const GUESS_ELEMENTS: readonly Element[] = ['fire', 'ice', 'shock', 'poison', 'magic', 'stink', 'water', 'wind'];
const GUESS_SURFACES: readonly Surface[] = ['bouncy', 'sticky', 'slippery', 'spiky', 'soft', 'brittle'];

/** What letters suggest: round letters → round soft things, spiky letters → sharp things, hissing → gas. */
export function phonetic(w: string): { fields: Fields; cues: string[] } {
  const f = parseCodes([], () => {});
  const cues: string[] = [];
  const n = Math.max(1, w.length);
  const round = (w.match(/[bmouwl]/g) ?? []).length / n;
  const spiky = (w.match(/[kztxiv]/g) ?? []).length / n;
  const hiss = (w.match(/s|sh|z|f|h/g) ?? []).length / n;
  if (/oo|ooo|ub|ob|lob|blo|glo|plo|blub|gl/.test(w) || round > 0.45) { f.shape = 'blob'; f.surface.push('soft'); cues.push('round, soft-sounding'); }
  else if (spiky > 0.35 || /[kx]$|z[aei]|kr|tr|zz/.test(w)) { f.shape = 'shard'; f.surface.push('sharp'); cues.push('sharp-sounding'); }
  else if (hiss > 0.35 || /^(ps|ff|sh|ss)|ff$|sh$/.test(w)) { f.shape = 'cloud'; f.material = 'gas'; cues.push('hissing'); }
  if (/(.)\1/.test(w) || /(y|ie|ey|o|oo|le)$/.test(w) || /^(b|p|w|g)/.test(w)) { f.traits.push('funny'); cues.push('silly'); }
  if (/(gr|kr|rr|ax|ex|ox|or|ul|th)$|^(gr|kr|dr)/.test(w)) { f.traits.push('angry'); cues.push('growly'); }
  if (/(ette|let|ling|kin|ini|ie)$/.test(w)) { f.sizeDelta = -1; f.traits.push('cute'); cues.push('small-sounding'); }
  if (/(zilla|osaur|tron|ator|ageddon|nado)$/.test(w)) { f.sizeDelta = 2; cues.push('big-sounding'); }
  return { fields: f, cues };
}

/** The last-resort deterministic guess: stable properties picked by the word's hash, shaped by its sound. */
export function guess(w: string): Reading {
  const h = hash(w);
  const pick = <T>(list: readonly T[], salt: number): T => list[(h >>> salt) % list.length]!;
  const props = emptyProps();
  props.shape = pick(SHAPES.filter((s) => s !== 'creature'), 0);
  props.size = (2 + ((h >>> 4) % 3)) as Props['size'];
  props.mass = (1 + ((h >>> 6) % 4)) as Props['mass'];
  props.material = pick(GUESS_MATERIALS, 8);
  props.colors = [pick(PALETTE, 12), pick(PALETTE, 16)];
  if (props.colors[0] === props.colors[1]) props.colors[1] = PALETTE[(PALETTE.indexOf(props.colors[0]!) + 5) % PALETTE.length]!;
  props.traits = [pick(GUESS_TRAITS, 20)];
  if ((h >>> 24) % 3 === 0) props.element = pick(GUESS_ELEMENTS, 26);
  props.surface = [pick(GUESS_SURFACES, 28)];
  const ph = phonetic(w);
  const merged = applyFields(props, ph.fields);
  return { word: w, how: 'guess', via: ph.cues, pos: 'n', props: merged };
}

// ── the optional in-browser model ────────────────────────────────────────────

/** The caller's model: prompt in, raw reply out (may throw or time out; the engine works without it). */
export type AskModel = (prompt: string) => Promise<string>;

/** The strict, short prompt for one unknown word. */
export function modelPrompt(word: string): string {
  return [
    `What is "${word}"? Answer for a toy weapon game in ONE line of key=value pairs, nothing else.`,
    `shape=${SHAPES.join('|')}`,
    `material=${MATERIALS.join('|')}`,
    `element=none|${ELEMENTS.join('|')}`,
    `surface=${SURFACES.join('|')} (0-2, comma separated)`,
    `traits=${TRAITS.join('|')} (0-3, comma separated)`,
    'size=1-5 mass=1-5 colors=#rrggbb,#rrggbb',
    'Example: shape=ball material=rubber element=none surface=bouncy traits=funny,cute size=2 mass=1 colors=#e04040,#ffffff',
  ].join('\n');
}

/** Parses a model reply into fields; null when it holds nothing usable. Unknown values are dropped, never guessed. */
export function parseModelReply(raw: unknown): Fields | null {
  if (typeof raw !== 'string') return null;
  const codes: string[] = [];
  const text = raw.toLowerCase().split('\n').find((l) => l.includes('=')) ?? '';
  for (const m of text.matchAll(/([a-z]+)\s*=\s*([#a-z0-9,|\s]+?)(?=\s+[a-z]+\s*=|$)/g)) {
    const key = m[1]!;
    const vals = m[2]!.split(/[,|\s]+/).filter(Boolean);
    for (const v of vals) {
      if (key === 'shape' && (SHAPES as readonly string[]).includes(v)) codes.push(`@${v}`);
      else if (key === 'material' && (MATERIALS as readonly string[]).includes(v)) codes.push(`%${v}`);
      else if (key === 'element' && (ELEMENTS as readonly string[]).includes(v)) codes.push(`!${v}`);
      else if (key === 'surface' && (SURFACES as readonly string[]).includes(v)) codes.push(`~${v}`);
      else if (key === 'traits' && (TRAITS as readonly string[]).includes(v)) codes.push(`+${v}`);
      else if ((key === 'size' || key === 'mass') && /^[1-5]$/.test(v)) codes.push(`${key[0]}${v}`);
      else if (key === 'colors' && /^#[0-9a-f]{6}$/.test(v) && codes.filter((c) => c.startsWith('#')).length < 3) codes.push(v);
    }
  }
  if (codes.length === 0) return null;
  let bad = false;
  const f = parseCodes(codes, () => { bad = true; });
  return bad ? null : f;
}

/** Asks the model about each word (at most `max`), keeping only the answers that parse. Never throws. */
export async function askAbout(words: readonly string[], ask: AskModel, max = 3): Promise<Map<string, Fields>> {
  const out = new Map<string, Fields>();
  for (const w of words.slice(0, max)) {
    try {
      const f = parseModelReply(await ask(modelPrompt(w)));
      if (f) out.set(w, f);
    } catch { /* the guess stands */ }
  }
  return out;
}

// ── the ladder ───────────────────────────────────────────────────────────────

export interface InferOptions {
  /** Model answers for words, from askAbout (the caller's async step). */
  modelFields?: ReadonlyMap<string, Fields>;
  /** false: stop before the hash guess (for words that only modify a known noun). */
  allowGuess?: boolean;
  /** Parts of speech to try for known words, in order. */
  order?: readonly Pos[];
}

/** Words read elsewhere (the matcher's lexicon): never corrected as typos. Set by concept.ts. */
let externalKnown: (w: string) => boolean = () => false;
export function setExternalKnown(fn: (w: string) => boolean): void { externalKnown = fn; }

/** Reads one word, or returns undefined when it is unknown and guessing is off. */
export function infer(word: string, opts: InferOptions = {}): Reading | undefined {
  const w = word.toLowerCase();
  const order = opts.order ?? ['n', 'a', 'v', 'w'];
  const k = knownAny(w, order);
  if (k) return fromEntry(word, k.stem === w ? 'known' : 'stem', [k.stem], k.entry);
  for (const u of unstretch(w)) {
    const r = knownAny(u, order) ?? (undouble(u) ? knownAny(undouble(u)!, order) : undefined);
    if (r) return fromEntry(word, 'stretched', [r.stem], r.entry);
  }
  const half = undouble(w);
  if (half) {
    const r = knownAny(half, order);
    if (r) return fromEntry(word, 'doubled', [r.stem], r.entry);
  }
  const sh = splitHead(w);
  if (sh) {
    const inner = sh.stem.length >= 2 ? infer(sh.stem, { ...opts, allowGuess: true }) : undefined;
    if (inner) {
      return { ...inner, word, how: 'suffix', via: [...inner.via, sh.headWord], head: sh.head, pos: 'n' };
    }
  }
  for (const [p, code] of PREFIXES) {
    if (w.startsWith(p) && w.length > p.length + 2) {
      const rest = infer(w.slice(p.length), { ...opts, allowGuess: false });
      if (rest) {
        const extra = parseCodes([code], () => {});
        return { ...rest, word, how: 'prefix', via: [...rest.via, p], props: applyFields(rest.props, extra), extra };
      }
    }
  }
  // A typo of a weapon word beats a split into two words ("shotgnu" is a shotgun, not shot + gnu).
  const wt = externalKnown(w) ? undefined : weaponTypo(w);
  if (wt) return fromEntry(word, 'typo', [wt], known(wt, 'w')!.entry);
  const cp = splitCompound(w);
  if (cp) {
    const [a, b] = cp;
    if (b.pos === 'w') return { ...a, word, how: 'compound', via: [a.via[0]!, b.via[0]!], head: b.entry, pos: 'n' };
    // The right-hand part is the thing; the left-hand part colours it ("snotrocket": a rocket made of snot).
    const props = donate(b.props, a.props);
    return { word, how: 'compound', via: [a.via[0]!, b.via[0]!], pos: b.pos, entry: b.entry, props };
  }
  // A real word (one the matcher reads) is never corrected into a different word ("spike" is not "spice").
  const t = externalKnown(w) ? undefined : correctTypo(w);
  if (t) {
    const r = knownAny(t, order);
    if (r) return fromEntry(word, 'typo', [r.stem], r.entry);
  }
  const mf = opts.modelFields?.get(w);
  if (mf) return { word, how: 'model', via: ['model'], pos: 'n', props: applyFields(emptyProps(), mf) };
  if (opts.allowGuess === false) return undefined;
  return guess(w);
}

/**
 * Properties of `base` with what `donor` is made of laid over it: material, element,
 * surfaces, colours and the traits that describe stuff (not life): "a sword made of
 * cheese" is a cheese-coloured, soft, smelly, edible sword.
 */
export function donate(base: Props, donor: Props): Props {
  const STUFF_TRAITS: readonly Trait[] = ['edible', 'sweet', 'spicy', 'sour', 'gross', 'smelly', 'funny', 'cute', 'scary', 'explosive',
    'flammable', 'magnetic', 'floaty', 'glowing', 'blinding', 'smoky', 'cursed', 'healing', 'sleepy', 'angry', 'dizzy', 'love',
    'valuable', 'lucky', 'party', 'growing', 'shrinking', 'venomous', 'toxic', 'transform', 'tough', 'stretchy', 'cold', 'hot',
    'loud', 'musical', 'ghostly', 'seeking', 'fast', 'slow'];
  const out: Props = { ...base, surface: [...base.surface], colors: [...base.colors], traits: [...base.traits] };
  if (donor.material) out.material = donor.material;
  if (donor.element) out.element = donor.element;
  // A donor's surface replaces the base's feel ("made of jelly" is no longer hard).
  if (donor.surface.length) out.surface = [...new Set([...donor.surface, ...base.surface.filter((s) => s === 'sharp' || s === 'spiky')])];
  if (donor.colors.length) out.colors = [...donor.colors];
  for (const t of donor.traits) if (STUFF_TRAITS.includes(t) && !out.traits.includes(t)) out.traits.push(t);
  return out;
}
