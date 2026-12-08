// The start gun's cap (the owner: "not allowing too broken like 5 shots + homing + freezing"): the gun typed at
// the start of a run keeps its weapon or thing (with the thing's one intrinsic effect and the class's own parts)
// and AT MOST ONE extra typed idea of the powerful kind (powerful.ts decides which kinds are). Looks, sizes,
// sounds and handling numbers are free. When more were typed the FIRST is kept; each other one is held back,
// said on its own readback row ("LATER · HOMING") and remembered in typed order, so the run can offer it later
// as a pick (nothing typed is silently dropped). A multi-shot kept as the one extra is capped too
// (startShotCap: "5 shots" gives ×3, "×3 NOW · ×5 LATER") and the rest is held back the same way.
//
// The held-back words are blanked (same length, so every other row keeps its place) and the text is read again,
// so the gun, its name and its budget are what the kept words alone build. Pure apart from the reader it is given.

import { canonCounts } from './numbers';
import { LIMITS, normalize, type Recipe } from '../recipe/schema';
import { describe } from '../recipe/describe';
import type { InterpretResult } from './index';
import type { ReadSpan } from './readback';
import { EFFECT_FLIGHTS, intrinsicUnit, sigUnits, unitOf, unitSaid, unitsOf, wordsOf } from './trace';
import { askRe } from './allow';
import { signatureIn } from './signatures';
import { EMITTER_EXTRA_NONE, FLIGHT_WEIGHT, powerfulExtras, powerfulUnit, startShotCap, type EmitterExtra } from './powerful';

/** An idea typed at the start and held back: what to read later, and how a row says it ("HOMING", "×5 SHOTS"). */
export interface HeldIdea {
  /** The words as typed ("homing", "fires 5 shots"). */
  text: string;
  /** Terse caps ("HOMING", "FREEZE", "×5 SHOTS", "SHIELD"). */
  say: string;
  /** What it adds: effect units ("freeze", "flight:homing"), a shot count, an emitter extra. */
  units: string[];
  count?: number;
  extra?: EmitterExtra;
}

export interface StartCapped {
  result: InterpretResult;
  held: HeldIdea[];
}

/** How a powerful emitter extra is said, and the words and row texts that name it. */
const EXTRA_SAID: Readonly<Partial<Record<EmitterExtra, { say: string; re: RegExp }>>> = {
  guard: { say: 'SHIELD', re: /shield|guard|block|parry/i },
  hands: { say: 'TWIN GUN', re: /akimbo|dual|twin|two\s+guns|both\s+hands|double[\s-]wield/i },
  ring: { say: 'RING OF SHOTS', re: /\bring\b|all\s+around|every\s+direction|360/i },
  rear: { say: 'FIRES BACK TOO', re: /back(?:wards?)?|behind|both\s+ways|two[\s-]way/i },
  aimAssist: { say: 'AIM ASSIST', re: /aim|assist|auto[\s-]?aim|lock[\s-]?on/i },
};

const SHOTS_RE = /SHOTS (\d+) → (\d+)/;

interface Idea { rows: ReadSpan[]; units: Set<string>; count?: { from: number; to: number }; extra?: EmitterExtra }

/** A row's words as the reader read them (a misspelt word as the word it stands for). */
const said = (s: ReadSpan): string => s.read ?? s.text;

const built = (s: ReadSpan) => (s.status === 'applied' || s.status === 'guess') && !/^BASE GUN\b/.test(s.became);

/** The powerful units of `r` (trace.unitsOf, plus the powerful flights it does not list). */
export function powerfulUnitsOf(r: Recipe): string[] {
  const out = unitsOf(r).filter(powerfulUnit);
  for (const f of r.projectile.flight) if (!EFFECT_FLIGHTS.has(f) && FLIGHT_WEIGHT[f] === 'powerful' && !out.includes(`flight:${f}`)) out.push(`flight:${f}`);
  return out;
}

/** The typed ideas of the powerful kind, in typed order. */
export function powerfulIdeas(r: Recipe, rows: readonly ReadSpan[]): Idea[] {
  const units = powerfulUnitsOf(r);
  const extras = powerfulExtras(r.emitter);
  const ideas: Idea[] = [];
  const extraTaken = new Set<EmitterExtra>();
  const sorted = [...rows].sort((a, b) => a.start - b.start).filter(built);
  // A unit counts as typed when the row's own words ask for it (a bee's sting is the bee's, not an ask).
  const askedBy = (row: ReadSpan, named: readonly string[]) => named.filter((u) => { const w = wordsOf(u); return w ? w.test(said(row)) : true; });
  const namedIn = (row: ReadSpan) => units.filter((u) => unitSaid(u).re.test(row.became.toUpperCase()));
  // Units some row's own words ask for: a row that only names one ("piercing" read as "SHIELD ON RELOAD · PIERCING")
  // does not take it from the row that asks for it, so the two stay two ideas.
  const askedAnywhere = new Set(sorted.flatMap((r) => askedBy(r, namedIn(r))));
  for (const row of sorted) {
    const became = row.became.toUpperCase();
    const named = namedIn(row);
    const asked = askedBy(row, named);
    const m = SHOTS_RE.exec(became);
    const count = m && Number(m[2]) > Number(m[1]) ? { from: Number(m[1]), to: Number(m[2]) } : undefined;
    const extra = extras.find((x) => !extraTaken.has(x) && EXTRA_SAID[x] && (EXTRA_SAID[x]!.re.test(said(row)) || EXTRA_SAID[x]!.re.test(became)));
    if (asked.length === 0 && !count && !extra) continue;
    const keys = [...(asked.length > 0 ? named.filter((u) => asked.includes(u) || !askedAnywhere.has(u)) : []), ...(count ? ['count'] : []), ...(extra ? [`extra:${extra}`] : [])];
    const same = ideas.find((i) => keys.some((k) => i.units.has(k)));
    if (extra) extraTaken.add(extra);
    if (same) {
      same.rows.push(row);
      for (const k of keys) same.units.add(k);
      if (count && !same.count) same.count = count;
      if (extra && !same.extra) same.extra = extra;
    } else {
      ideas.push({ rows: [row], units: new Set(keys), ...(count ? { count } : {}), ...(extra ? { extra } : {}) });
    }
  }
  // A word said again ("ALREADY SAID") goes with the idea it names, so holding that idea back holds it too.
  for (const row of rows) {
    if (row.status !== 'merged' || !/ALREADY SAID/i.test(row.became)) continue;
    const idea = ideas.find((i) => [...i.units].some((u) => !u.startsWith('extra:') && u !== 'count' && (wordsOf(u)?.test(said(row)) ?? false)));
    if (idea && !idea.rows.includes(row)) idea.rows.push(row);
  }
  return ideas;
}

/** A shot count typed as a number and a noun ("5 barrels", "ten pellets", "3 cats"). */
const NUM_WORDS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const COUNT_NOUNS = 'barrels?|shots?|rounds?|pellets?|bullets?|projectiles?|arrows?|rockets?|missiles?|bolts?|nails?|darts?|grenades?|fireballs?|lasers?|orbs?|blades?|knives|spikes?|shells?|needles?|shurikens?';

/** What follows a count that makes it a magazine: a gun noun, or the magazine itself ("10 round revolver", "30 bullet clip"). */
const MAG_AFTER = /^\s+(?:(?:in|for)\s+(?:the|a|my|its)\s+)?(?:revolver|pistol|rifle|assault\s+rifle|sniper|handgun|six\s+shooter|shotgun|magnum|minigun|smg|uzi|carbine|musket|machine\s+gun|lmg|gatling|blaster|cannon|crossbow|gun|mags?|magazines?|clips?|drums?|cylinders?|belts?)\b/i;

/** The shot counts typed as "<number> <shot noun>" (the gun's own thing counts too: "5 cats"), any way a count is said. */
export function typedCounts(text: string, r: Recipe): { n: number; start: number; end: number; numEnd: number; noun: string }[] {
  // Read on the counts said the one way (numbers.ts: "quintuple barrel" → "5-barrel"), placed back on the typed words.
  const { text: canon, fixes } = canonCounts(text);
  const back = (p: number, end: boolean): number => {
    let d = 0;
    for (const f of fixes) {
      const cs = f.start + d, ce = cs + f.to.length;
      if (p < cs) break;
      if (p < ce || (p === ce && end)) return end ? f.end : f.start;
      d += f.to.length - (f.end - f.start);
    }
    return p - d;
  };
  // The thing fired, by its name or as typed ("hornets" fired as wasps): any plural noun when the gun fires a thing.
  const thing = r.projectile.thing ? `|${r.projectile.thing.replace(/[^a-z ]/gi, '')}s?|(?!(?:seconds?|minutes?|times|mags?|magazines?|clips?|drums?|barrels?)\\b)[a-z]{3,}s` : '';
  const re = new RegExp(`\\b(\\d+|${Object.keys(NUM_WORDS).join('|')})[\\s-]+(?:[a-z]+\\s+)??(${COUNT_NOUNS}${thing})\\b`, 'gi');
  const out: { n: number; start: number; end: number; numEnd: number; noun: string }[] = [];
  for (const m of canon.matchAll(re)) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUM_WORDS[m[1]!.toLowerCase()]!;
    if (n < 2 || n > 1000) continue;
    // "40 rounds per second", "600 rounds a minute": a fire rate (stats.ts), not a count fired at once.
    if (/^\s+(?:per|a|an|each|every)\s+(?:second|sec|minute|min)\b/i.test(canon.slice(m.index! + m[0].length))) continue;
    // "a revolver with 6 shots", "holds 8 rounds": what it holds (a magazine), not what it fires at once.
    if (/^(?:shots?|rounds?|bullets?|shells?)$/i.test(m[2]!) && /\b(?:with|holds?|holding)\s+(?:an?\s+)?$/i.test(canon.slice(0, m.index!))) continue;
    // "10 round revolver", "30 bullet mag", "50 rounds in the mag": the magazine too.
    if ((/^(?:rounds?|bullets?|shells?)$/i.test(m[2]!) && MAG_AFTER.test(canon.slice(m.index! + m[0].length)))
      || (/^shots?$/i.test(m[2]!) && /^\s+(?:revolvers?|six\s+shooters?|mags?|magazines?|clips?|cylinders?)\b/i.test(canon.slice(m.index! + m[0].length)))) continue;
    const start = back(m.index!, false);
    const end = back(m.index! + m[0].length, true);
    const numEnd = Math.max(start + 1, back(m.index! + m[1]!.length, true));
    out.push({ n, start, end, numEnd, noun: /^barrel/i.test(m[2]!) ? 'BARRELS' : /^shots?$/i.test(m[2]!) ? 'PER SHOT' : m[2]!.toUpperCase() });
  }
  return out;
}

/**
 * Nothing typed goes unsaid: a shot count typed as a number ("5 barrels") that the gun does not show is either
 * one it already fires ("5 BARRELS · ALREADY ×8") or held back for a pick like any other idea ("LATER · ×5 SHOTS").
 */
function accountCounts(text: string, capped: StartCapped): StartCapped {
  let { result, held } = capped;
  const count = result.recipe.emitter.count;
  let readback = [...(result.readback ?? [])];
  for (const c of typedCounts(text, result.recipe)) {
    const over = readback.filter((s) => s.start < c.end && c.start < s.end);
    if (over.some((s) => /^LATER\b|SHOTS \d|×\d|PELLETS A PULL/i.test(s.became))) continue;
    if (held.some((h) => h.count !== undefined && h.count >= c.n)) continue;
    const numSpan = readback.find((s) => s.start <= c.start && c.numEnd <= s.end);
    if (count >= c.n) {
      if (numSpan) readback = readback.map((s) => (s === numSpan ? { ...s, became: `${c.n} ${c.noun} · ALREADY ×${count}` } : s));
      continue;
    }
    // More than a gun can ever fire at once ("a thousand storms") is held as the most it can: "×24 MAX".
    const most = Math.min(c.n, LIMITS.count[1]);
    const later = `LATER · ×${most} SHOTS${most < c.n ? ' · MAX' : ''}`;
    // In typed order among the other held ideas.
    const idea: HeldIdea = { text: text.slice(c.start, c.end), say: `×${most} SHOTS`, units: [], count: most };
    const at = held.findIndex((h) => text.indexOf(h.text) > c.start);
    held = at < 0 ? [...held, idea] : [...held.slice(0, at), idea, ...held.slice(at)];
    // The number's row (or a new one for it) and a noun row that says only the count are said LATER.
    readback = readback.map((s) => (s === numSpan || (over.includes(s) && /^\d+ BARRELS$/i.test(s.became)) ? { ...s, status: 'merged' as const, became: later } : s));
    if (!numSpan && !readback.some((s) => s.start < c.numEnd && c.start < s.end)) {
      readback = [...readback, { text: text.slice(c.start, c.numEnd), start: c.start, end: c.numEnd, status: 'merged' as const, became: later }].sort((a, b) => a.start - b.start);
    }
  }
  return held === capped.held && readback.every((s, i) => s === capped.result.readback?.[i]) ? capped : { result: { ...result, readback }, held };
}

/**
 * A held idea's LATER row names the typed word that asked for it when its effect does not ("LATER · DRAGON · BURN",
 * "LATER · TELEPORTING · BLINK"; "LATER · HOMING" names itself).
 */
export function laterRow(text: string, rows: readonly { start: number; end: number }[], say: string): string {
  const first = [...rows].sort((a, b) => a.start - b.start)[0];
  const words = first ? text.slice(first.start, first.end).toUpperCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().split(/\s+/).filter(Boolean) : [];
  const SAY = say.toUpperCase();
  const named = words.length === 0 || words.some((w) => SAY.includes(/^\d+$/.test(w) ? w : w.slice(0, Math.min(4, w.length))));
  return named ? `LATER · ${say}` : `LATER · ${words.slice(0, 2).join(' ')} · ${say}`;
}

/** An idea as a held-back idea: its words (all its rows, in order) and how it is said. */
function heldOf(text: string, i: Idea): HeldIdea {
  const words = i.rows.slice().sort((a, b) => a.start - b.start).map((r) => text.slice(r.start, r.end)).join(' ');
  const units = [...i.units].filter((k) => k !== 'count' && !k.startsWith('extra:'));
  const say = i.extra ? EXTRA_SAID[i.extra]!.say : units.length > 0 ? unitSaid(units[0]!).say : `×${i.count?.to ?? 2} SHOTS`;
  return { text: words, say, units, ...(i.count ? { count: i.count.to } : {}), ...(i.extra ? { extra: i.extra } : {}) };
}

/** `r` without what the held-back ideas add (when the second reading still built it from other words). */
function without(r: Recipe, held: readonly HeldIdea[], base: number): Recipe {
  const drop = new Set(held.flatMap((h) => h.units));
  const extras = held.map((h) => h.extra).filter((x): x is EmitterExtra => x !== undefined);
  const rules = r.rules.filter((x) => x.of === 'arch' || !drop.has(unitOf(x)));
  const flight = r.projectile.flight.filter((f) => !drop.has(`flight:${f}`));
  const emitter: Recipe['emitter'] = { ...r.emitter };
  for (const x of extras) {
    const none = EMITTER_EXTRA_NONE[x];
    if (none === undefined) delete emitter[x]; else (emitter as unknown as Record<string, number>)[x] = none;
  }
  if (held.some((h) => h.count !== undefined) && emitter.count > base) emitter.count = base;
  return normalize({ ...r, emitter, rules, projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } });
}

/**
 * The start gun capped: `result` is the reading of `text` (the first gun of a run), `reread` reads a text again
 * the same way. Returns `result` itself when it carries at most one powerful idea (and no multi-shot past the cap).
 */
export async function capStartGun(text: string, result: InterpretResult, reread: (t: string) => Promise<InterpretResult>): Promise<StartCapped> {
  return typedLook(text, result, oneExtra(text, accountCounts(text, await capIdeas(text, result, reread))));
}

/**
 * The judge (round 13): a capped gun is still the gun typed. Its name and paint are the whole reading's ("Electric
 * Freezing SMG" in its frost colours), though the held ideas do nothing until they come back as picks; the panel says
 * which typed words are held for later.
 */
function typedLook(text: string, first: InterpretResult, capped: StartCapped): StartCapped {
  if (capped.held.length === 0) return capped;
  const r = capped.result.recipe;
  const t = first.recipe.look;
  const name = heldNamed(text, r.look.name, t.name);
  if (r.look.name === name && r.look.primary === t.primary && r.look.secondary === t.secondary) return capped;
  const was = r.look.name.toLowerCase();
  const recipe = { ...r, look: { ...r.look, name, primary: t.primary, secondary: t.secondary } };
  const b = capped.result.budget;
  const budget = b ? { ...b, items: b.items.map((it) => (it.base && it.words.toLowerCase() === was ? { ...it, words: name.toLowerCase() } : it)) } : undefined;
  return { ...capped, result: { ...capped.result, recipe: { ...recipe, description: describe(recipe) }, ...(budget ? { budget } : {}) } };
}

const NAME_MAX_WORDS = 4;
const NAME_MAX_CHARS = 28;

/**
 * The capped gun's name with the whole reading's words it lost put back where they were typed ("Electric SMG" and
 * "Electric Freezing SMG" → "Electric Freezing SMG"), as many as a name holds. The kept words always stay.
 */
export function heldNamed(text: string, capped: string, whole: string): string {
  const out = capped.split(' ').filter(Boolean);
  const has = (w: string) => out.some((o) => o.toLowerCase() === w.toLowerCase());
  const low = text.toLowerCase();
  const at = (w: string): number => {
    const stem = w.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4);
    const m = stem ? new RegExp(`\\b${stem}`).exec(low) : null;
    return m ? m.index : -1;
  };
  for (const w of whole.split(' ').filter(Boolean)) {
    if (has(w) || at(w) < 0 || out.length >= NAME_MAX_WORDS || out.join(' ').length + 1 + w.length > NAME_MAX_CHARS) continue;
    // Before the first kept word typed after it, else before the last word (the gun's noun).
    const p = at(w);
    let i = out.findIndex((o) => at(o) > p);
    if (i < 0) i = Math.max(0, out.length - 1);
    // Never inside a phrase typed as one ("Black Hole"): before its first word.
    while (i > 0) {
      const a = at(out[i - 1]!), b = at(out[i]!);
      if (a < 0 || b < 0 || b <= a || low.slice(a, b).trim().split(/\s+/).length !== 1) break;
      i--;
    }
    out.splice(i, 0, w);
  }
  return out.join(' ');
}

/**
 * The one choke point (round 12): whatever the readers built, the start gun leaves with at most ONE powerful extra
 * beyond its weapon's own parts, its thing's one intrinsic effect and a signature's nature. More than one (a word a
 * row did not claim, a second thing's nature) keeps the first typed and holds the rest LATER, each said on a row.
 */
export function oneExtra(text: string, capped: StartCapped): StartCapped {
  const r = capped.result.recipe;
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
  const own = new Set<string>(sig ? [...sigUnits(sig.sig)] : []);
  const units0 = powerfulUnitsOf(r).filter((u) => !own.has(u));
  const intrinsic = intrinsicUnit(units0, text);
  const units = units0.filter((u) => u !== intrinsic);
  const extras = powerfulExtras(r.emitter).filter((x) => x !== 'hands' || (r.emitter.hands ?? 1) > 1);
  if (units.length + extras.length <= 1) return capped;
  const at = (u: string): number => { const re = askRe(u); const m = re ? new RegExp(re.source, 'i').exec(text) : null; return m ? m.index : text.length; };
  const order = [...units.map((u) => ({ u, at: at(u) }))].sort((a, b) => a.at - b.at);
  // An extra of the emitter (a second gun, a ring of shots) counts as typed where its words are, else last.
  const firstExtraAt = extras.length > 0 ? Math.min(...extras.map((x) => { const m = EXTRA_SAID[x]?.re.exec(text); return m ? m.index : text.length + 1; })) : Infinity;
  const keepUnit = order.length > 0 && order[0]!.at <= firstExtraAt ? order[0]!.u : undefined;
  const dropUnits = order.map((o) => o.u).filter((u) => u !== keepUnit);
  const dropExtras = keepUnit !== undefined ? extras : extras.slice(1);
  const held: HeldIdea[] = [
    ...dropUnits.map((u) => ({ text: unitWords(text, u), say: unitSaid(u).say, units: [u] })),
    ...dropExtras.map((x) => ({ text: EXTRA_SAID[x]?.re.exec(text)?.[0] ?? x, say: EXTRA_SAID[x]?.say ?? x.toUpperCase(), units: [], extra: x })),
  ];
  const recipe = without(r, held, r.emitter.count);
  const readback = (capped.result.readback ?? []).map((s) => {
    const parts = s.became.split(' · ');
    const kept = parts.filter((p) => !dropUnits.some((u) => unitSaid(u).re.test(p)));
    return kept.length === parts.length ? s : { ...s, became: kept.length > 0 ? kept.join(' · ') : 'LOOK' };
  });
  for (const h of held) {
    const m = new RegExp(`\\b${h.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').exec(text);
    if (!m) continue;
    const at = readback.findIndex((s) => s.start <= m.index && m.index < s.end);
    if (at >= 0 && (readback[at]!.became === 'LOOK' || readback[at]!.status === 'filler')) readback[at] = { ...readback[at]!, status: 'merged', became: `LATER · ${h.say}` };
    else if (at < 0) readback.push({ text: m[0], start: m.index, end: m.index + m[0].length, status: 'merged', became: `LATER · ${h.say}` });
    else readback[at] = { ...readback[at]!, became: `${readback[at]!.became} · LATER · ${h.say}` };
  }
  readback.sort((a, b) => a.start - b.start);
  return { result: { ...capped.result, recipe: { ...recipe, description: describe(recipe) }, readback }, held: [...capped.held, ...held] };
}

/** The typed words that ask unit `u`, or its name. */
function unitWords(text: string, u: string): string {
  const re = askRe(u);
  return (re ? new RegExp(re.source, 'i').exec(text)?.[0] : undefined) ?? unitSaid(u).say.toLowerCase();
}

/** Words that finish a doing word's phrase ("off walls", "into enemies", "around me"). */
const TAIL_WORD = /^(?:off|into|onto|through|around|across|toward|towards|back|away|in|on|at)\b/i;

async function capIdeas(text: string, result: InterpretResult, reread: (t: string) => Promise<InterpretResult>): Promise<StartCapped> {
  const rows = result.readback;
  if (!rows || rows.length === 0) return { result, held: [] };
  // The thing's own effect typed again ("bees that ... poison") is the thing's, free: never held, never the extra.
  // Only an effect the shot's own thing brings (a bee's sting), never a flight.
  const thing = result.recipe.projectile.thing ?? rows.map((r) => /^([A-Z][A-Z -]*) SHOT\b/.exec(r.became)?.[1]?.toLowerCase()).find((x) => x !== undefined);
  const intrinsic0 = thing ? intrinsicUnit(powerfulUnitsOf(result.recipe), `${thing} ${thing}s`) : undefined;
  const intrinsic = intrinsic0 && !intrinsic0.startsWith('flight:') ? intrinsic0 : undefined;
  const ideas = powerfulIdeas(result.recipe, rows).filter((i) => !(intrinsic && !i.count && !i.extra && i.units.size === 1 && i.units.has(intrinsic)));
  const kept = ideas[0];
  const overCap = kept?.count && kept.count.to > startShotCap(kept.count.from) ? kept.count : undefined;
  if (ideas.length <= 1 && !overCap) return { result, held: [] };
  const heldIdeas = ideas.slice(1);
  // A held word takes the words that finish its phrase with it ("bounces off walls"): left alone they would be
  // read as something else ("off walls": spoiled walls).
  const sortedRows = [...rows].sort((a, b) => a.start - b.start);
  for (const i of heldIdeas) {
    for (const r of [...i.rows]) {
      let k = sortedRows.indexOf(r) + 1;
      // "explode into cats": what a held doing turns into goes with it (the cats are the blast's, not the shot).
      if (sortedRows[k]?.status === 'filler' && /^(?:into|onto)$/i.test(sortedRows[k]!.text.trim()) && sortedRows[k + 1] && sortedRows[k + 1]!.status !== 'filler'
        && !ideas.some((o) => o !== i && o.rows.includes(sortedRows[k + 1]!))) {
        i.rows.push(sortedRows[k + 1]!);
        k += 2;
      }
      while (k < sortedRows.length && sortedRows[k]!.status !== 'filler' && TAIL_WORD.test(sortedRows[k]!.text) && !i.rows.includes(sortedRows[k]!)
        && !ideas.some((o) => o !== i && o.rows.includes(sortedRows[k]!))) {
        i.rows.push(sortedRows[k]!);
        k++;
      }
    }
  }
  const held = heldIdeas.map((i) => heldOf(text, i));
  // The held words blanked (same length, so the other rows keep their place) and read again.
  let blanked = text;
  for (const i of heldIdeas) for (const r of i.rows) blanked = blanked.slice(0, r.start) + ' '.repeat(r.end - r.start) + blanked.slice(r.end);
  let next = heldIdeas.length > 0 ? await reread(blanked) : result;
  // The reader reads the text trimmed: a held first word moves every row; they go back to their typed place.
  const lead = heldIdeas.length > 0 ? blanked.length - blanked.trimStart().length : 0;
  if (lead > 0 && next.readback) next = { ...next, readback: next.readback.map((s) => ({ ...s, start: s.start + lead, end: s.end + lead })) };
  const base = Math.min(...[kept, ...heldIdeas].map((i) => i?.count?.from ?? Infinity), next.recipe.emitter.count);
  let recipe = held.length > 0 ? without(next.recipe, held, Number.isFinite(base) ? base : 1) : next.recipe;
  // The held ideas' own rows are said LATER; every other row (the weapon between them, say) keeps its place.
  const heldRow = (s: ReadSpan) => heldIdeas.some((i) => i.rows.some((r) => s.start < r.end && r.start < s.end)) && s.text.trim() !== '';
  // Words the first reading could not build stay unbuilt: read again without the held words, the reader may guess
  // at them ("taped together" → a blast), and that guess is not what the player typed.
  const unbuilt = (s: ReadSpan) => rows.find((r) => r.status === 'unknown' && r.start === s.start && r.end === s.end);
  let readback = (next.readback ?? []).filter((s) => !heldRow(s)).map((s) => unbuilt(s) ?? s);
  // A word kept unbuilt has no priced row either (never both built and NOT BUILT).
  const unbuiltWords = new Set(readback.filter((s) => s.status === 'unknown').map((s) => s.text.toLowerCase()));
  if (unbuiltWords.size > 0 && next.budget) {
    const drop = next.budget.items.filter((it) => !it.base && unbuiltWords.has(it.words.toLowerCase()));
    if (drop.length > 0) {
      const freed = drop.reduce((a, it) => a + it.cost, 0);
      next = { ...next, budget: { ...next.budget, spent: next.budget.spent - freed, items: next.budget.items.filter((it) => !drop.includes(it)) } };
    }
  }
  // A multi-shot kept as the one extra: at most startShotCap shots now, the rest later.
  if (overCap) {
    const cap = startShotCap(overCap.from);
    if (recipe.emitter.count > cap) recipe = normalize({ ...recipe, emitter: { ...recipe.emitter, count: cap } });
    // More than the gun can ever fire at once ("20 barrels": 8 at most) says the cap plainly.
    const typedN = typedCounts(text, recipe).find((c) => kept!.rows.some((r) => r.start < c.end && c.start < r.end))?.n ?? 0;
    const most = typedN > overCap.to ? `×${overCap.to} MAX LATER` : `×${overCap.to} LATER`;
    const said = overCap.from <= 1 ? `×${cap} NOW · ${most}` : `SHOTS ${overCap.from} → ${cap} NOW · ${most}`;
    const capSaid = <T extends { became: string }>(s: T): T => (SHOTS_RE.test(s.became.toUpperCase()) ? { ...s, became: s.became.toUpperCase().replace(/SHOTS \d+ → \d+/, said) } : s);
    readback = readback.map(capSaid);
    // A count typed as a number and a noun ("7 barrels") is one row that says it whole: "7 BARRELS · ×3 NOW · ×7 LATER".
    const typedCount = typedCounts(text, recipe).find((c) => kept!.rows.some((r) => r.start < c.end && c.start < r.end));
    if (typedCount) {
      // The count's words are one row and one priced item ("12-barrel": not "12" and "barrel" apart).
      const parts = readback.filter((s) => s.start < typedCount.end && typedCount.start < s.end && s.text.trim() !== '');
      const whole = text.slice(Math.min(typedCount.start, ...parts.map((s) => s.start)), Math.max(typedCount.end, ...parts.map((s) => s.end)));
      const wholeStart = Math.min(typedCount.start, ...parts.map((s) => s.start));
      const said = `${typedCount.n} ${typedCount.noun} · ${overCap.from <= 1 ? `×${cap}` : `SHOTS ${overCap.from} → ${cap}`} NOW · ${most}`;
      // What the count's other words built (an arrow's piercing) stays said on the one row.
      const must = [...unitsOf(normalize(recipe)), ...recipe.projectile.flight.filter((f) => f !== 'straight').map((f) => `flight:${f}`)].map((u) => unitSaid(u).re);
      const also = [...new Set(parts.slice(1).flatMap((s) => s.became.split(' · ')).filter((f) => must.some((re) => re.test(f))))];
      if (parts.length > 1) {
        readback = [...readback.filter((s) => !parts.includes(s)), { ...parts[0]!, text: whole, start: wholeStart, end: wholeStart + whole.length, status: 'applied' as const, became: [said, ...also].join(' · ') }]
          .sort((a, b) => a.start - b.start);
      } else if (parts.length === 1) {
        readback = readback.map((s) => (s === parts[0] ? { ...s, status: 'applied' as const, became: said } : s));
      }
      if (next.budget && parts.length > 1) {
        const texts = new Set(parts.map((s) => s.text.toLowerCase().trim()));
        const mine = next.budget.items.filter((it) => !it.base && texts.has(it.words.toLowerCase()));
        if (mine.length > 1) {
          const one = { ...mine[0]!, words: whole, became: [...new Set(mine.flatMap((it) => it.became.split(' · ')))].join(' · '), cost: mine.reduce((a, it) => a + it.cost, 0), share: mine.reduce((a, it) => a + it.share, 0) };
          next = { ...next, budget: { ...next.budget, items: next.budget.items.flatMap((it) => (it === mine[0] ? [one] : mine.includes(it) ? [] : [it])) } };
        } else if (mine.length === 1) {
          next = { ...next, budget: { ...next.budget, items: next.budget.items.map((it) => (it === mine[0] ? { ...it, words: whole } : it)) } };
        }
      }
    }
    // Rows that cover the very same words are one.
    readback = readback.filter((s, i) => !(/^PART OF\b/.test(s.became) && readback.some((o, j) => j !== i && o.start === s.start && o.end === s.end && !/^PART OF\b/.test(o.became))));
    // The budget's rows say the same (a row for "fires + shots" read from the words as typed).
    if (next.budget) next = { ...next, budget: { ...next.budget, items: next.budget.items.map(capSaid) } };
    held.unshift({ text: [...new Set(kept!.rows.slice().sort((a, b) => a.start - b.start).map((r) => text.slice(r.start, r.end)))].join(' '), say: `×${overCap.to} SHOTS`, units: [], count: overCap.to });
  }
  const later: ReadSpan[] = heldIdeas.flatMap((i, k) => i.rows.map((r) => ({
    text: text.slice(r.start, r.end), start: r.start, end: r.end, status: 'merged' as const, became: laterRow(text, [r], held[k + (overCap ? 1 : 0)]!.say),
  })));
  readback = [...readback, ...later].sort((a, b) => a.start - b.start);
  next = { ...next, recipe: { ...recipe, description: describe(recipe) }, readback };
  // Typed order: the held ideas as they came (a capped multi-shot's rest first, as it came first).
  return { result: next, held };
}
