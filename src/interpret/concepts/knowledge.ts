// The world-knowledge base: everyday words → properties (not gun words: world words).
// Data lives in ./data/*.ts as compact text, one entry per line, parsed the first time
// it is needed and cached. Pure: no three.js, no DOM, no clock.
//
// ── Line format ──────────────────────────────────────────────────────────────
//   names[<parent] code code code ...        # comment
// - names: the headword, then aliases, comma-separated, lower case; a multi-word name
//   joins its words with '_' ("ice_cream", "whoopee_cushion").
// - <parent: a hypernym of the same part of speech; its properties are inherited and
//   this line's codes override them ("poodle<dog", "dog<pet", "pet<mammal" ...).
// - codes (any order, space separated):
//     @shape      ball disc blob cloud stick blade slab creature ring cone shard drop box
//     s1-s5       size (1 tiny, 3 hand-sized, 5 huge); adjectives may write s+1, s-2
//     m1-m5       mass (1 feather, 3 normal, 5 very heavy); adjectives may write m+1, m-1
//     %material   see ontology MATERIALS
//     !element    see ontology ELEMENTS
//     ~surface    see ontology SURFACES;  ~-surface removes an inherited surface
//     #rrggbb     a colour (at most 3; the first is the main colour)
//     +trait      see ontology TRAITS;   -trait removes an inherited trait
//     >delivery   the natural way to use it (verbs and weapon heads always have one)
//     ^bodypart   the body part it is done with (verbs, body-part nouns)
//     =noun       the payload it implies ("sneeze =snot", "fart =fart_gas")
//     *hold       what the player holds (weapon heads, some verbs)
//     $sound      sound flavour override;  &impact  impact flavour override
// Sections: NOUNS (things), VERBS (actions), ADJS (modifiers), HEADS (weapon/tool words
// that say how, e.g. "launcher", "hose", "zooka").

import {
  BODY_PARTS, DELIVERIES, ELEMENTS, HOLDS, IMPACTS, MATERIALS, SHAPES, SOUND_FLAVOURS, SURFACES, TRAITS, clampLevel, emptyProps,
  type BodyPart, type Delivery, type Element, type Hold, type Impact, type Level, type Material, type Props, type Shape,
  type SoundFlavour, type Surface, type Trait,
} from './ontology';
import { DATA_FILES } from './data/index';

export type Pos = 'n' | 'v' | 'a' | 'w';
export const POS_NAMES: Record<Pos, string> = { n: 'NOUNS', v: 'VERBS', a: 'ADJS', w: 'HEADS' };

/** One parsed line, before inheritance. */
export interface Fields {
  shape?: Shape; size?: Level; mass?: Level; sizeDelta?: number; massDelta?: number;
  material?: Material; element?: Element; surface: Surface[]; colors: string[];
  traits: Trait[]; noTraits: Trait[]; noSurface: Surface[];
  delivery?: Delivery; body?: BodyPart; implies?: string; hold?: Hold; sound?: SoundFlavour; impact?: Impact;
}

export interface Entry {
  word: string; pos: Pos; aliases: string[]; parent?: string;
  /** Hypernym chain, nearest first ("poodle" → ["dog", "pet", "mammal", "animal", "creature", "thing"]). */
  chain: string[];
  /** Own fields (this line only). */
  own: Fields;
  /** Resolved properties: own codes over every ancestor's. */
  props: Props;
  delivery?: Delivery; body?: BodyPart; implies?: string; hold?: Hold; sound?: SoundFlavour; impact?: Impact;
  sizeDelta?: number; massDelta?: number; noTraits: Trait[];
  file: string; line: number;
}

export interface KbError { file: string; line: number; msg: string }

export interface KnowledgeBase {
  /** Every entry by part of speech, keyed by each of its names (spaces, not underscores). */
  byPos: Record<Pos, Map<string, Entry>>;
  entries: Entry[];
  errors: KbError[];
  /** Longest multi-word name (in words). */
  maxWords: number;
}

const HEX = /^#[0-9a-f]{6}$/;
const NAME = /^[a-z0-9][a-z0-9_']*$/;

const blankFields = (): Fields => ({ surface: [], colors: [], traits: [], noTraits: [], noSurface: [] });

const inList = <T extends string>(list: readonly T[], x: string): x is T => (list as readonly string[]).includes(x);

/** Parses the codes of one line into fields; problems go to `err`. */
export function parseCodes(codes: readonly string[], err: (msg: string) => void): Fields {
  const f = blankFields();
  for (const c of codes) {
    const head = c[0];
    const rest = c.slice(1);
    const rel = /^([sm])([+-])(\d)$/.exec(c);
    const abs = /^([sm])([1-5])$/.exec(c);
    if (abs) {
      if (abs[1] === 's') f.size = Number(abs[2]) as Level; else f.mass = Number(abs[2]) as Level;
      continue;
    }
    if (rel) {
      const d = (rel[2] === '-' ? -1 : 1) * Number(rel[3]);
      if (rel[1] === 's') f.sizeDelta = d; else f.massDelta = d;
      continue;
    }
    switch (head) {
      case '@': if (inList(SHAPES, rest)) f.shape = rest; else err(`unknown shape ${c}`); break;
      case '%': if (inList(MATERIALS, rest)) f.material = rest; else err(`unknown material ${c}`); break;
      case '!': if (inList(ELEMENTS, rest)) f.element = rest; else err(`unknown element ${c}`); break;
      case '~':
        if (rest.startsWith('-') && inList(SURFACES, rest.slice(1))) { f.noSurface.push(rest.slice(1) as Surface); break; }
        if (inList(SURFACES, rest)) { if (!f.surface.includes(rest)) f.surface.push(rest); } else err(`unknown surface ${c}`); break;
      case '#':
        if (!HEX.test(c)) err(`bad colour ${c}`);
        else if (f.colors.length >= 3) err(`more than 3 colours`);
        else f.colors.push(c);
        break;
      case '+': if (inList(TRAITS, rest)) { if (!f.traits.includes(rest)) f.traits.push(rest); } else err(`unknown trait ${c}`); break;
      case '-': if (inList(TRAITS, rest)) f.noTraits.push(rest); else err(`unknown trait ${c}`); break;
      case '>': if (inList(DELIVERIES, rest)) f.delivery = rest; else err(`unknown delivery ${c}`); break;
      case '^': if (inList(BODY_PARTS, rest)) f.body = rest; else err(`unknown body part ${c}`); break;
      case '=': if (NAME.test(rest)) f.implies = rest.replace(/_/g, ' '); else err(`bad implied noun ${c}`); break;
      case '*': if (inList(HOLDS, rest)) f.hold = rest; else err(`unknown hold ${c}`); break;
      case '$': if (inList(SOUND_FLAVOURS, rest)) f.sound = rest; else err(`unknown sound ${c}`); break;
      case '&': if (inList(IMPACTS, rest)) f.impact = rest; else err(`unknown impact ${c}`); break;
      default: err(`unknown code ${c}`);
    }
  }
  return f;
}

interface Raw { pos: Pos; names: string[]; parent?: string; own: Fields; file: string; line: number }

/** Parses one data text; lines that fail are reported and skipped. */
export function parseText(text: string, pos: Pos, file: string, errors: KbError[]): Raw[] {
  const out: Raw[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/#\s.*$|#$/, '').trim();
    if (!line) continue;
    const err = (msg: string) => errors.push({ file, line: i + 1, msg: `${msg} :: ${line}` });
    const [head, ...codes] = line.split(/\s+/);
    const m = /^([^<]+)(?:<(.+))?$/.exec(head!);
    if (!m) { err('bad head'); continue; }
    const names = m[1]!.split(',').filter(Boolean);
    if (names.length === 0 || names.some((n) => !NAME.test(n))) { err('bad name'); continue; }
    const parent = m[2];
    if (parent !== undefined && !NAME.test(parent)) { err('bad parent'); continue; }
    let bad = false;
    const own = parseCodes(codes, (msg) => { bad = true; err(msg); });
    if (bad) continue;
    out.push({ pos, names: names.map((n) => n.replace(/_/g, ' ')), parent: parent?.replace(/_/g, ' '), own, file, line: i + 1 });
  }
  return out;
}

function merge(base: Props, f: Fields): Props {
  const p: Props = { ...base, surface: [...base.surface], colors: [...base.colors], traits: [...base.traits] };
  if (f.shape) p.shape = f.shape;
  if (f.size) p.size = f.size;
  if (f.mass) p.mass = f.mass;
  if (f.sizeDelta) p.size = clampLevel((p.size ?? 3) + f.sizeDelta);
  if (f.massDelta) p.mass = clampLevel((p.mass ?? 3) + f.massDelta);
  if (f.material) p.material = f.material;
  if (f.element) p.element = f.element;
  p.surface = p.surface.filter((s) => !f.noSurface.includes(s)
    && !(s === 'soft' && f.surface.includes('hard')) && !(s === 'hard' && f.surface.includes('soft')));
  for (const s of f.surface) if (!p.surface.includes(s)) p.surface.push(s);
  if (f.colors.length) p.colors = [...f.colors];
  p.traits = p.traits.filter((t) => !f.noTraits.includes(t));
  for (const t of f.traits) if (!p.traits.includes(t)) p.traits.push(t);
  return p;
}

/** Applies a modifier's (or any entry's) own fields on top of properties. */
export function applyFields(base: Props, f: Fields): Props {
  return merge(base, f);
}

function build(): KnowledgeBase {
  const errors: KbError[] = [];
  const raws: Raw[] = [];
  for (const d of DATA_FILES) {
    for (const pos of ['n', 'v', 'a', 'w'] as const) {
      const text = d.sections[POS_NAMES[pos] as keyof typeof d.sections];
      if (text) raws.push(...parseText(text, pos, d.file, errors));
    }
  }
  const byPos: Record<Pos, Map<string, Raw>> = { n: new Map(), v: new Map(), a: new Map(), w: new Map() };
  for (const r of raws) {
    for (const n of r.names) {
      const prev = byPos[r.pos].get(n);
      if (prev) errors.push({ file: r.file, line: r.line, msg: `duplicate ${r.pos} '${n}' (also ${prev.file}:${prev.line})` });
      else byPos[r.pos].set(n, r);
    }
  }
  const resolved = new Map<Raw, Entry>();
  const resolving = new Set<Raw>();
  const resolve = (r: Raw): Entry => {
    const done = resolved.get(r);
    if (done) return done;
    let parentEntry: Entry | undefined;
    if (r.parent !== undefined) {
      const pr = byPos[r.pos].get(r.parent);
      if (!pr) errors.push({ file: r.file, line: r.line, msg: `unknown parent '${r.parent}' for '${r.names[0]}'` });
      else if (resolving.has(pr)) errors.push({ file: r.file, line: r.line, msg: `parent cycle at '${r.names[0]}'` });
      else { resolving.add(r); parentEntry = resolve(pr); resolving.delete(r); }
    }
    const base = parentEntry?.props ?? emptyProps();
    const props = merge(base, r.own);
    // A noun that names no colour of its own gets its family's colour, nudged by its name,
    // so a dagger and a steak knife are not drawn identically.
    if (r.pos === 'n' && r.own.colors.length === 0 && props.colors.length > 0) props.colors = props.colors.map((c, i) => nudge(c, r.names[0]!, i));
    const o = r.own;
    const p = parentEntry;
    const e: Entry = {
      word: r.names[0]!, pos: r.pos, aliases: r.names.slice(1), parent: r.parent,
      chain: p ? [p.word, ...p.chain] : [], own: o, props,
      delivery: o.delivery ?? p?.delivery, body: o.body ?? p?.body, implies: o.implies ?? p?.implies,
      hold: o.hold ?? p?.hold, sound: o.sound ?? p?.sound, impact: o.impact ?? p?.impact,
      sizeDelta: o.sizeDelta ?? p?.sizeDelta, massDelta: o.massDelta ?? p?.massDelta,
      noTraits: [...(p?.noTraits ?? []), ...o.noTraits],
      file: r.file, line: r.line,
    };
    resolved.set(r, e);
    return e;
  };
  const out: Record<Pos, Map<string, Entry>> = { n: new Map(), v: new Map(), a: new Map(), w: new Map() };
  const entries: Entry[] = [];
  let maxWords = 1;
  for (const pos of ['n', 'v', 'a', 'w'] as const) {
    for (const [name, r] of byPos[pos]) {
      out[pos].set(name, resolve(r));
      maxWords = Math.max(maxWords, name.split(' ').length);
    }
  }
  for (const e of new Set(resolved.values())) entries.push(e);
  // Implied payloads must be known nouns.
  for (const e of entries) {
    if (e.own.implies && !out.n.has(e.own.implies)) errors.push({ file: e.file, line: e.line, msg: `implied noun '${e.own.implies}' unknown` });
  }
  return { byPos: out, entries, errors, maxWords };
}

/** A colour lightened or darkened by up to ±18%, picked by a hash of `word` (deterministic). */
function nudge(hex: string, word: string, salt: number): string {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < word.length; i++) { h ^= word.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const k = 0.82 + ((h >>> 8) % 37) / 100;
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0');
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

let kb: KnowledgeBase | undefined;

/** True once the data has been parsed (it is parsed lazily, on first use). */
export function knowledgeLoaded(): boolean {
  return kb !== undefined;
}

/** The knowledge base, parsed on first use. */
export function knowledge(): KnowledgeBase {
  kb ??= build();
  return kb;
}

/** Candidate base forms of a word: itself, then plural, -ing, -ed, -er and -y stems. */
export function stemsOf(w: string): string[] {
  const out = [w];
  const add = (s: string) => { if (s.length >= 2 && !out.includes(s)) out.push(s); };
  if (w.endsWith('ies')) add(`${w.slice(0, -3)}y`);
  if (w.endsWith('ves')) { add(`${w.slice(0, -3)}f`); add(`${w.slice(0, -3)}fe`); }
  if (w.endsWith('oes')) add(w.slice(0, -2));
  if (/(s|x|z|ch|sh)es$/.test(w)) add(w.slice(0, -2));
  if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1));
  if (w.endsWith('men')) add(`${w.slice(0, -3)}man`);
  if (w === 'teeth') add('tooth');
  if (w === 'feet') add('foot');
  if (w === 'mice') add('mouse');
  if (w === 'geese') add('goose');
  if (w.endsWith('ing')) {
    const b = w.slice(0, -3);
    add(b);
    // "stepping" is "step", never "steppe": a doubled consonant means the stem is undoubled, with no e.
    if (/([^aeiouls])\1$/.test(b)) add(b.slice(0, -1));
    else add(`${b}e`);
  }
  if (w.endsWith('ed')) {
    const b = w.slice(0, -2);
    add(b);
    if (/([^aeiouls])\1$/.test(b)) add(b.slice(0, -1));
    else { add(`${b}e`); add(w.slice(0, -1)); }
    if (w.endsWith('ied')) add(`${w.slice(0, -3)}y`);
  }
  if (w.endsWith('er') && w.length > 4) { add(w.slice(0, -2)); add(w.slice(0, -1)); }
  if (w.endsWith('est') && w.length > 5) { add(w.slice(0, -3)); add(w.slice(0, -2)); }
  if (w.endsWith('y') && w.length > 3) { const b = w.slice(0, -1); add(b); add(`${b}e`); if (/(.)\1$/.test(b)) add(b.slice(0, -1)); }
  if (w.endsWith('ly') && w.length > 4) add(w.slice(0, -2));
  return out;
}

/**
 * The entry for `word` (a single word or a space-joined phrase) in `pos`, trying its
 * stems; `stem` is the form that matched.
 */
export function lookup(word: string, pos: Pos): { entry: Entry; stem: string } | undefined {
  const m = knowledge().byPos[pos];
  for (const s of stemsOf(word)) {
    const entry = m.get(s);
    if (entry) return { entry, stem: s };
  }
  // Multi-word: stem the last word only ("ice creams").
  const sp = word.lastIndexOf(' ');
  if (sp > 0) {
    const head = word.slice(0, sp);
    for (const s of stemsOf(word.slice(sp + 1)).slice(1)) {
      const entry = m.get(`${head} ${s}`);
      if (entry) return { entry, stem: `${head} ${s}` };
    }
  }
  return undefined;
}

/** Counts by part of speech: headwords and all names. */
export function kbStats(): Record<Pos, { headwords: number; names: number }> {
  const k = knowledge();
  const out = {} as Record<Pos, { headwords: number; names: number }>;
  for (const pos of ['n', 'v', 'a', 'w'] as const) {
    const heads = new Set([...k.byPos[pos].values()]);
    out[pos] = { headwords: heads.size, names: k.byPos[pos].size };
  }
  return out;
}
