// The per-word readback: every span of what the player typed, and what it became.
//
//   applied   the span changed the gun (read with it and without it differ): `became` says how
//   guess     as applied, but the reader guessed at a word it does not know ("zesty → homing (guess)")
//   merged    a word the reader knows whose meaning another span already carries ("bullets", "explosive
//             explosions"): taking it out changes nothing
//   filler    the, a, please, make it ...: words that only say "change it"
//   unknown   a content word that did nothing at all: NOT understood, and said so
//
// Spans: the stat edits (stats.ts) as typed, then the lexicon's phrases (longest first), then single
// words. Each non-filler span is read again without it (the same reader, the same previous gun), so
// what it did is measured, not assumed. The same pairs price the budget (balance/ledger.ts).
// Deterministic; never throws past readBack's own try.

import { priceItems, statDiff, type Budget, type BudgetKind, type PricedSpan } from '../balance/ledger';
import { normalize, type Recipe } from '../recipe/schema';
import { ARCHETYPES, LEXICON } from './lexicon';
import type { MatchDetail, MatchOptions } from './matcher';
import { flatten, readStats } from './stats';

export type ReadStatus = 'applied' | 'guess' | 'merged' | 'filler' | 'unknown';
export interface ReadSpan {
  /** The span as typed. */
  text: string;
  /** Offsets into the typed text. */
  start: number; end: number;
  status: ReadStatus;
  /** What it became ("magazine 12 → 24", "homing shots", "not understood"). */
  became: string;
  /** Its budget colour, for applied and guessed spans. */
  kind?: BudgetKind;
}

type Read = (text: string, opts: MatchOptions) => Promise<MatchDetail>;

/** Words that only say "change it", or join others. */
const FILLER = new Set(('the a an of to and or with that which it its it\'s is are be been being make makes made making please pls plz can could '
  + 'would will should you i want wanna me my mine your this these those some so just now then also add adds give gives have has had get gets '
  + 'let lets put but as for in on at by from into onto very really super kinda sort like ok okay yeah hey uh um lol bro dude fr ngl tbh '
  + 'one gun weapon thing thingy').split(/\s+/));
/** Kept out of FILLER: "one" and "gun", "like", "on", "at" ... can be meaningful; these are only filler when nothing else reads them. */
const SOFT_FILLER = new Set(['one', 'gun', 'weapon', 'like', 'on', 'at', 'in', 'into', 'for', 'from', 'as', 'thing', 'thingy', 'that', 'which', 'it', 'its']);

/** Lexicon phrases by first word: grouped spans ("big explosion", "infinite ammo") are read and priced as one. */
const PHRASES: Map<string, string[][]> = (() => {
  const m = new Map<string, string[][]>();
  for (const e of [...ARCHETYPES, ...LEXICON]) {
    for (const p of e.phrases) {
      if (p.includes('*')) continue;
      const ws = p.split(' ');
      if (ws.length < 2) continue;
      const list = m.get(ws[0]!) ?? [];
      list.push(ws);
      m.set(ws[0]!, list);
    }
  }
  for (const l of m.values()) l.sort((a, b) => b.length - a.length);
  return m;
})();
const ARCH_WORDS = new Set(ARCHETYPES.flatMap((a) => a.phrases).map((p) => p.toLowerCase()));

interface Tok { w: string; start: number; end: number }

function tokens(text: string): Tok[] {
  const flat = flatten(text);
  const out: Tok[] = [];
  for (const m of flat.matchAll(/[\p{L}\p{M}\p{N}']+|\p{Extended_Pictographic}/gu)) {
    out.push({ w: m[0].replace(/'/g, ''), start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

const plural = (p: string, t: string): boolean => t === p || t === `${p}s` || t === `${p}es` || (p.endsWith('y') && t === `${p.slice(0, -1)}ies`);

const TIME_NUM = '(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|half)';
const CHARGE_TIME = new RegExp(`\\b(?:${TIME_NUM}[\\s-]*(?:a\\s+)?(?:seconds?|secs?)(?:\\s+(?:long|of))?\\s+(?:charge|charging|charge\\s+time|charge\\s+up|wind\\s*up)|(?:charges?|charging)(?:\\s+up)?\\s+(?:for\\s+)?${TIME_NUM}\\s*(?:seconds?|secs?))\\b`, 'g');

/** Spans: stat edits as typed, the lexicon's phrases (longest first), single words. */
function spansOf(text: string, edit: boolean): { start: number; end: number; stat?: string }[] {
  const ops: { start: number; end: number; stat: string }[] = [...readStats(text, edit).ops];
  // A typed charge time ("a 3 second charge", "charges for 4 seconds") is one phrase, read and priced as one.
  const flat = flatten(text).toLowerCase();
  for (const m of flat.matchAll(CHARGE_TIME)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (!ops.some((o) => start < o.end && end > o.start)) ops.push({ start, end, stat: 'charge' });
  }
  const toks = tokens(text);
  const out: { start: number; end: number; stat?: string }[] = ops.map((o) => ({ start: o.start, end: o.end, stat: o.stat }));
  const inStat = (t: Tok) => ops.some((o) => t.start >= o.start && t.end <= o.end);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (inStat(t)) continue;
    let len = 1;
    for (const ws of PHRASES.get(t.w) ?? []) {
      if (i + ws.length > toks.length) continue;
      let ok = true;
      for (let k = 1; k < ws.length; k++) {
        const tk = toks[i + k]!;
        if (inStat(tk) || !(k === ws.length - 1 ? plural(ws[k]!, tk.w) : tk.w === ws[k])) { ok = false; break; }
      }
      if (ok) { len = ws.length; break; }
    }
    out.push({ start: t.start, end: toks[i + len - 1]!.end });
    i += len - 1;
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Neighbouring spans the reader guessed at together ("sings opera → homing (guess)") are one span. */
function mergeGuesses(text: string, spans: { start: number; end: number; stat?: string }[], notes: readonly string[]): { start: number; end: number; stat?: string }[] {
  const groups = notes.map((n) => /^(.+?) → .+ \(guess\)$/.exec(n)?.[1]?.toLowerCase().split(/\s+/)).filter((g): g is string[] => !!g && g.length > 1);
  if (groups.length === 0) return spans;
  const out: { start: number; end: number; stat?: string }[] = [];
  const wordOf = (s: { start: number; end: number }) => flatten(text.slice(s.start, s.end)).replace(/'/g, '').trim();
  for (const s of spans) {
    const last = out[out.length - 1];
    const w = wordOf(s);
    if (last && !last.stat && !s.stat && groups.some((g) => g.includes(w) && wordOf(last).split(/\s+/).every((x) => g.includes(x)))) last.end = s.end;
    else out.push({ ...s });
  }
  return out;
}

/** `text` with [start, end) blanked (same length). */
const blank = (text: string, start: number, end: number): string => text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);

const playKey = (r: Recipe): string => {
  const n = normalize(r);
  return JSON.stringify([n.emitter, n.projectile, n.rules, n.look.glow ?? 0, n.look.silent ?? 0, n.look.scale ?? 1, n.look.body, n.look.hold ?? '']);
};
const colourKey = (r: Recipe): string => `${r.look.primary}${r.look.secondary}`;

const TRIGGER_WORDS: Record<string, string> = {
  onHit: 'on hit', onExpire: 'where it lands', onKill: 'on kill', onFire: 'when fired', always: 'always', onReload: 'on reload',
  onRoomStart: 'each room', onTimer: 'every few seconds', whileHeld: 'while held',
};

/** What reading `full` instead of `without` changed, in a few words. */
export function changeSummary(without: Recipe, full: Recipe): string {
  const a = normalize(without);
  const b = normalize(full);
  const parts: string[] = [];
  if (a.emitter.kind !== b.emitter.kind) parts.push(`fires ${b.emitter.kind === 'single' ? 'single shots' : b.emitter.kind === 'spread' ? 'a spread' : `a ${b.emitter.kind}`}`);
  const kinds = new Set(a.rules.map((x) => `${x.trigger}:${x.effect.kind}`));
  for (const x of b.rules) {
    if (kinds.has(`${x.trigger}:${x.effect.kind}`)) continue;
    const name = String(x.effect.kind).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
    parts.push(`${name}${TRIGGER_WORDS[x.trigger] ? ` ${TRIGGER_WORDS[x.trigger]}` : ''}`);
  }
  for (const f of b.projectile.flight) if (f !== 'straight' && !a.projectile.flight.includes(f)) parts.push(`${f} shots`);
  if (b.projectile.model !== a.projectile.model || b.projectile.glyph !== a.projectile.glyph) {
    if (b.projectile.glyph) parts.push(`shoots ${b.projectile.glyph}`);
    else if (b.projectile.model) parts.push('what it shoots');
  }
  for (const d of statDiff(a, b)) {
    if (d.to === 'new' || d.to === 'gone') continue;
    parts.push(`${d.label} ${d.from} → ${d.to}`);
  }
  if (b.projectile.size > a.projectile.size * 1.05) parts.push('bigger shots');
  if (b.projectile.size < a.projectile.size * 0.95) parts.push('smaller shots');
  if (b.emitter.selfDamage > a.emitter.selfDamage) parts.push('hurts you too');
  if (b.emitter.kick > a.emitter.kick + 0.05) parts.push('more recoil');
  if (b.projectile.speed > a.projectile.speed * 1.05 && !parts.some((p) => p.startsWith('range'))) parts.push('faster shots');
  if (b.projectile.speed < a.projectile.speed * 0.95 && !parts.some((p) => p.startsWith('range'))) parts.push('slower shots');
  if ((b.look.glow ?? 0) !== (a.look.glow ?? 0)) parts.push('glows');
  if ((b.look.silent ?? 0) !== (a.look.silent ?? 0)) parts.push('silenced');
  if ((b.look.scale ?? 1) !== (a.look.scale ?? 1)) parts.push(`drawn ${(b.look.scale ?? 1) > (a.look.scale ?? 1) ? 'bigger' : 'smaller'}`);
  if (a.emitter.count !== b.emitter.count && !parts.some((p) => p.startsWith('shots'))) parts.push(`${b.emitter.count} shots at once`);
  if (parts.length === 0) {
    if (a.look.body !== b.look.body || (a.look.hold ?? '') !== (b.look.hold ?? '')) parts.push('how it looks');
    else parts.push('a small change');
  }
  return parts.slice(0, 3).join(', ');
}

const COLOUR_WORDS = new Set(['red', 'crimson', 'scarlet', 'blue', 'navy', 'green', 'lime', 'purple', 'violet', 'pink', 'orange', 'yellow', 'gold',
  'golden', 'black', 'white', 'silver', 'grey', 'gray', 'brown', 'cyan', 'teal', 'magenta', 'rainbow']);

/** Words a span is read as by the matcher's notes: "pistl → pistol", "zesty → homing (guess)". */
function noteFor(notes: readonly string[], words: string): { guess: boolean; to: string } | undefined {
  for (const n of notes) {
    const m = /^(.+?) → (.+?)( \(guess\))?$/.exec(n);
    if (!m) continue;
    const typed = m[1]!.replace(/^'|'$/g, '').toLowerCase();
    if (typed === words || words.split(' ').includes(typed)) return { guess: m[3] !== undefined, to: m[2]! };
  }
  return undefined;
}

/** At most this many spans are read again; the rest are classed by whether the reader knows the word. */
const MAX_ABLATIONS = 14;

export interface ReadBack { readback: ReadSpan[]; budget: Budget }

/**
 * The readback and budget of `text` read onto `previous` (an edit) or as a new gun. `read` is the
 * matcher (matchDetailed); `full` is what it read of the whole text. `known` says whether the reader
 * knows a word (matcher.knowsWord).
 */
export async function readBack(text: string, previous: Recipe | undefined, full: MatchDetail, read: Read, known: (w: string) => boolean): Promise<ReadBack> {
  const spans = mergeGuesses(text, spansOf(text, previous !== undefined), full.readNotes ?? []);
  const fullKey = playKey(full.recipe);
  const out: ReadSpan[] = [];
  const priced: PricedSpan[] = [];
  let base: { words: string; became: string } | undefined;
  let ablations = 0;
  const notes = full.readNotes ?? [];
  const statText = new Map((full.statChanges ?? []).map((c) => [`${c.op.start}:${c.op.end}`, c.text]));
  for (const s of spans) {
    const typed = text.slice(s.start, s.end);
    const words = flatten(typed).replace(/'/g, '').trim();
    const ws = words.split(/\s+/);
    if (!s.stat && ws.every((w) => FILLER.has(w)) && !ws.some((w) => SOFT_FILLER.has(w) && ARCH_WORDS.has(w))) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'filler', became: '' });
      continue;
    }
    const isArch = ARCH_WORDS.has(words) || ARCH_WORDS.has(words.replace(/s$/, ''));
    let without: Recipe | undefined;
    if (ablations < MAX_ABLATIONS) {
      ablations++;
      const rest = blank(text, s.start, s.end);
      const other = rest.trim() === '' || !/[\p{L}\p{N}]/u.test(rest)
        ? previous ? normalize(previous) : (await read('pistol', {})).recipe
        : (await read(rest, previous ? { previous } : {})).recipe;
      without = other;
    }
    const note = noteFor(notes, words);
    const changed = without !== undefined && playKey(without) !== fullKey;
    if (s.stat) {
      const t = statText.get(`${s.start}:${s.end}`) ?? (without ? changeSummary(without, full.recipe) : 'a stat change');
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: t });
      if (without) priced.push({ words: typed, became: t, full: full.recipe, without });
      continue;
    }
    if (isArch && !base && !previous) {
      base = { words: typed, became: `the base ${words}` };
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: `the base gun: ${words}`, kind: 'damage' });
      continue;
    }
    if (changed) {
      const became = changeSummary(without!, full.recipe);
      const guess = note?.guess === true;
      out.push({ text: typed, start: s.start, end: s.end, status: guess ? 'applied' : 'applied', became: guess ? `${became} (guess)` : became });
      if (guess) out[out.length - 1]!.status = 'guess';
      priced.push({ words: typed, became, full: full.recipe, without: without! });
      continue;
    }
    if (without && colourKey(without) !== colourKey(full.recipe) && ws.some((w) => COLOUR_WORDS.has(w))) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: 'its colour', kind: 'look' });
      continue;
    }
    if (FILLER.has(words) || SOFT_FILLER.has(words)) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'filler', became: '' });
      continue;
    }
    const knows = ws.every((w) => known(w));
    if (note && !note.guess) out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: `read as ${note.to}` });
    else if (knows) out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: 'already said by the words around it' });
    else out.push({ text: typed, start: s.start, end: s.end, status: 'unknown', became: 'not understood' });
  }
  // Kinds for the spans that were priced.
  const budget = priceItems(full.recipe, previous ? { words: normalize(previous).look.name, became: 'your gun before this change' }
    : base ?? { words: 'base gun', became: 'the base gun' }, priced);
  for (const sp of out) {
    if (sp.status !== 'applied' && sp.status !== 'guess') continue;
    const it = budget.items.find((x) => !x.base && x.words === sp.text);
    if (it && sp.status === 'guess') it.guess = true;
    if (it) sp.kind = it.kind;
    else if (!sp.kind) sp.kind = 'look';
  }
  return { readback: out, budget };
}
