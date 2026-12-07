// Changes typed between rooms. The matcher and the concept engine read what an edit adds; this
// layer reads what an edit REPLACES, REMOVES or only RESTYLES, which "add this part" reading cannot:
//   - undo ("undo", "go back"): the gun before the last change (Recipe.undo).
//   - restyles: size ("make it huge"), colour ("make it red"), glow, silence; they change the look
//     and the shot's size and blast, never the mechanics.
//   - removals: "remove X", "no more X", "without X", "less/fewer X", "remove the spread".
//   - counts: "fire three at once".
//   - companions: "add a drone".
//   - replacements: an edit naming how the gun fires (a weapon noun, "stream", "beam") replaces the
//     emitter; "make it <element>" swaps the element instead of stacking it; "make it a <thing>"
//     re-themes the payload, its model and its thing rules, keeping the mechanics typed before.
// Every edit keeps the previous gun in Recipe.undo, renames the gun to what it now is, and says so
// when it changed nothing (MatchDetail.noChange). Deterministic.

import { applyEdit } from '../recipe/edit';
import { describe } from '../recipe/describe';
import { encodeModel, parseModel } from '../recipe/model';
import { LIMITS, normalize, type EffectKind, type Emitter, type Flight, type Recipe, type Rule } from '../recipe/schema';
import { ARCHETYPES, fx } from './lexicon';
import { intrinsicOnly, tidyNew } from './tidy';
import { EFFECT_ADJ, FLIGHT_ADJ, KIND_NOUN, singular } from './name';
import type { MatchDetail, MatchOptions } from './matcher';
import { companionIn } from './companion';
import { oneThingEffect, thingOnly } from './oneeffect';

type Read = (text: string, opts: MatchOptions) => Promise<MatchDetail>;

/** At most this long, as name.ts. */
const NAME_MAX = 28;

const SIZE_UP = new Set(['bigger', 'larger', 'huge', 'huger', 'giant', 'enormous', 'massive', 'gigantic', 'big', 'large', 'colossal', 'giga', 'mega']);
const SIZE_DOWN = new Set(['smaller', 'tinier', 'tiny', 'little', 'mini', 'small', 'smol', 'micro', 'miniature']);
const MORE = /^(?:a\s+lot|much|way|really|super|even|extra|very|so|absolutely)$/;

/** Colour words → [main, accent]. */
const COLOURS: Readonly<Record<string, [string, string]>> = {
  red: ['#e0262b', '#7a0d10'], crimson: ['#b0102a', '#ff5a6a'], scarlet: ['#ff2a1a', '#7a0d10'], blue: ['#2f6bff', '#0e2a7a'],
  navy: ['#1a2a6b', '#4a6aff'], green: ['#2fbf4a', '#0e5a1e'], lime: ['#9be22f', '#3a6a0e'], purple: ['#8b3dff', '#3a0e7a'],
  violet: ['#8b3dff', '#d0a0ff'], pink: ['#ff5aa8', '#7a0e4a'], orange: ['#ff8a1f', '#7a3a0e'], yellow: ['#ffe032', '#7a6a0e'],
  gold: ['#ffc83d', '#8a5a00'], golden: ['#ffc83d', '#8a5a00'], black: ['#1a1a1a', '#5a5a5a'], white: ['#f5f5f5', '#a0a0a0'],
  silver: ['#c0c4cc', '#6b7280'], grey: ['#6b7280', '#9ca3af'], gray: ['#6b7280', '#9ca3af'], brown: ['#8b5a2b', '#c9853f'],
  cyan: ['#19d3c5', '#0e6a62'], teal: ['#19a39a', '#0e5a54'], magenta: ['#e02fc8', '#6a0e5e'], rainbow: ['#ff4d4d', '#4dd2ff'],
};

/** Effects that make a gun of an element: "make it ice" on a fire gun swaps one set for the other. */
const ELEMENT_OF: Partial<Record<EffectKind, string>> = {
  burn: 'fire', freeze: 'ice', shatter: 'ice', shock: 'shock', poison: 'poison', gasCloud: 'poison',
};
/** Said as what the gun IS ("make it ice", "now it's poison", "ice instead"): what it names replaces, not adds. */
const IS_RE = /^(?:make|turn|have)\s+(?:it|them|the\s+\w+)\s+(?:into\s+)?|^(?:now\s+)?it(?:s|\s+is)\s+|^now\s+|\binstead\b|^(?:switch|change)\s+(?:it\s+)?to\s+/;

const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);
const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);

/** Leading words that only say "change it": dropped before the ops read a clause. */
const LEAD = /^(?:(?:ok(?:ay)?|now|please|pls|just|and|also|then|so|lets|let's|i\s+want\s+(?:it\s+)?(?:to\s+)?|can\s+you|could\s+you)\s+)+/;
const MAKE = /^(?:(?:make|turn|paint|colou?r|have)\s+(?:it|them|the\s+(?:gun|shots?|bullets?|projectiles?|weapon))\s+|it(?:s|\s+is|\s+should\s+be)\s+|(?:let\s+it\s+be|be)\s+)/;

const UNDO_RE = /^(?:undo(?:\s+(?:that|it|this|the\s+last\s+(?:change|edit|one)))?|revert(?:\s+(?:that|it|the\s+last\s+change))?|go\s+back|change\s+it\s+back|put\s+it\s+back|take\s+(?:that|it)\s+back|back\s+to\s+(?:how\s+it\s+was|the\s+old\s+one|before)|ctrl\s*z)$/;
const SPREAD_WORDS = /^(?:the\s+)?(?:spread|pellets?|scatter|spray|cone|buckshot|multishot|extra\s+(?:shots|bullets))$/;
const REMOVE_RE = /^(?:remove|no\s+more|without|get\s+rid\s+of|stop|lose|take\s+away|take\s+off|drop|no|disable|turn\s+off|ditch|delete|cut)\s+(?:the\s+|its\s+|all\s+(?:the\s+|of\s+the\s+)?|any\s+)?(.+)$/;
const LESS_RE = /^(?:less|fewer|weaker|tone\s+down(?:\s+the)?|smaller)\s+(.+)$/;
const COUNT_RE = /^(?:fire|fires|shoot|shoots|launch|launches|throw|throws)\s+(\w+)\s+(?:at\s+(?:once|a\s+time)|(?:shots?|bullets?|rounds?)(?:\s+at\s+(?:once|a\s+time))?)$|^(\w+)\s+(?:shots?|bullets?|rounds?)\s+at\s+(?:once|a\s+time)$/;
const COMPANION_RE = /^(?:add|get|give\s+(?:it|me)|with|summon|bring|have|build)\s+(?:a\s+|an\s+|my\s+own\s+|some\s+)?(?:little\s+|helper\s+|attack\s+|combat\s+)?(drone|turret|pet|decoy|robot)s?\b.*$/;
const SILENT_RE = /^(?:add\s+(?:a\s+)?|put\s+(?:a\s+)?|with\s+(?:a\s+)?|give\s+it\s+(?:a\s+)?)?(?:silent|silenced|quiet|quieter|suppressed|silencer|suppressor|stealthy|stealth|no\s+sound|muffled)(?:\s+on\s+(?:it|the\s+gun))?$/;
const GLOW_RE = /^(?:glow(?:s|ing)?|luminous|glowy|neon|glow\s+in\s+the\s+dark|glows\s+in\s+the\s+dark|glowing\s+in\s+the\s+dark|light\s+up|lit\s+up)$/;
const NUMBER: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twin: 2, double: 2, triple: 3 };
/** A clause that asks to trade one thing for another: the only edits allowed to lower the gun's power. */
export const TRADE_RE = /\b(?:but|in\s+exchange|trade|slower|weaker|less\s+damage|fewer|less|remove|no\s+more|without|smaller|tiny|undo|revert)\b/;
/** "add", "also", "plus", "with": the edit stacks onto what is there instead of replacing it. */
const STACK_RE = /\b(?:add|adds|also|plus|with|and|too|as\s+well|extra|another|more)\b/;

interface Ops {
  scale?: number; colour?: [string, string]; glow?: boolean; silent?: boolean; noSpread?: boolean; count?: number;
  companions: EffectKind[]; remove: string[]; less: string[]; undo?: boolean;
  /** "more pellets" (× pellets), "make the explosion bigger" (× blast radius), "add a laser" (a laser sight). */
  pellets?: number; blast?: number; sight?: boolean;
}

/** Reads the ops out of the clauses; returns what is left for the matcher. */
function readOps(text: string): { ops: Ops; rest: string[] } {
  const ops: Ops = { companions: [], remove: [], less: [] };
  const rest: string[] = [];
  for (const raw of text.split(/\s*(?:,|;|\band\s+(?=(?:make|remove|no|add|without|less|fewer|paint|fire|shoot|glow|make)\b)|\bthen\b)\s*/)) {
    let c = raw.replace(LEAD, '').trim();
    if (c === '') continue;
    if (UNDO_RE.test(c)) { ops.undo = true; continue; }
    const made = c.replace(MAKE, '').trim();
    const ws = words(made);
    const blast = /^(?:make\s+)?(?:the\s+|its\s+)?(?:explosions?|blasts?|booms?|blast\s+radius|explosion\s+radius|splash)\s+(?:(?:much|way|a\s+lot)\s+)?(bigger|larger|huge|wider|massive|smaller|tinier)$/.exec(made)
      ?? /^(?:make\s+)?(?:(?:much|way)\s+)?(bigger|larger|huge|wider|massive|smaller)\s+(?:explosions?|blasts?|booms?|blast\s+radius|splash)$/.exec(made);
    if (blast) { ops.blast = /smaller|tinier/.test(blast[1]!) ? 0.7 : 1.5; continue; }
    // Size: "make it huge", "much bigger shots".
    const sizeWords = ws.filter((w) => !MORE.test(w) && !/^(?:shots?|bullets?|projectiles?|ammo|explosions?|blasts?|guns?|size|and|in\s+size)$/.test(w));
    if (sizeWords.length === 1 && (SIZE_UP.has(sizeWords[0]!) || SIZE_DOWN.has(sizeWords[0]!)) && (made !== c || ws.length <= 3)) {
      const more = ws.some((w) => MORE.test(w));
      ops.scale = SIZE_UP.has(sizeWords[0]!) ? (more ? 2.5 : 2) : (more ? 0.35 : 0.5);
      continue;
    }
    // Colour: "make it red", "paint it bright blue", "red".
    const colour = ws.filter((w) => !/^(?:bright|dark|light|neon|deep|pale|colou?red|colou?r|all)$/.test(w));
    if (colour.length === 1 && Object.hasOwn(COLOURS, colour[0]!) && (made !== c || ws.length <= 2 || /colou?r/.test(c))) {
      ops.colour = COLOURS[colour[0]!];
      continue;
    }
    const pel = /^(?:(more|extra|additional|fewer|less)|(double|twice|triple|half))\s+(?:the\s+|as\s+many\s+)?(?:pellets?|buckshot)$/.exec(made);
    if (pel) { ops.pellets = pel[1] ? (/fewer|less/.test(pel[1]) ? 0.6 : 1.5) : pel[2] === 'triple' ? 3 : pel[2] === 'half' ? 0.5 : 2; continue; }
    if (/^(?:add|attach|put|mount|give\s+it)\s+(?:on\s+)?(?:a\s+|an\s+)?(?:laser(?:\s+(?:sight|pointer))?|red\s+dot(?:\s+sight)?|reflex\s+sight)(?:\s+on(?:\s+it)?)?$/.test(c)) { ops.sight = true; continue; }
    if (GLOW_RE.test(made)) { ops.glow = true; continue; }
    if (SILENT_RE.test(made) || SILENT_RE.test(c)) { ops.silent = true; continue; }
    if (/^(?:single|one)\s+(?:shot|bullet)(?:\s+at\s+a\s+time)?$|^(?:accurate|precise|more\s+accurate|pinpoint)$/.test(made)) { ops.noSpread = true; continue; }
    const count = COUNT_RE.exec(c);
    if (count) {
      const w = count[1] ?? count[2]!;
      const n = Number(w) || NUMBER[w];
      if (n !== undefined && n >= 1) { ops.count = Math.min(LIMITS.count[1], n); continue; }
    }
    const comp = COMPANION_RE.exec(c);
    if (comp) {
      const k = comp[1]!;
      ops.companions.push(k === 'turret' ? 'summonTurret' : k === 'pet' ? 'summonPet' : k === 'decoy' ? 'summonDecoy' : 'summonDrone');
      continue;
    }
    const rem = REMOVE_RE.exec(c);
    if (rem) {
      const x = rem[1]!.trim();
      if (SPREAD_WORDS.test(x)) ops.noSpread = true; else ops.remove.push(x);
      continue;
    }
    const less = LESS_RE.exec(c);
    if (less) { ops.less.push(less[1]!.trim()); continue; }
    rest.push(raw.trim());
  }
  return { ops, rest };
}

/** The gun's look and shot scaled: shot size, blast radii and the drawn size. */
const SIZED_AREAS: ReadonlySet<string> = new Set(['explode', 'zone', 'gasCloud', 'puddle']);
function scaled(r: Recipe, f: number): Recipe {
  const radiusF = Math.sqrt(f);
  return normalize({
    ...r,
    projectile: { ...r.projectile, size: r.projectile.size * f },
    // A bigger shot makes bigger blasts and clouds; other effects (a swap, a pull) keep their reach.
    rules: r.rules.map((x) => (SIZED_AREAS.has(x.effect.kind) ? { ...x, effect: { ...x.effect, radius: x.effect.radius * radiusF } } : x)),
    look: { ...r.look, scale: Math.min(LIMITS.scale[1], Math.max(LIMITS.scale[0], (r.look.scale ?? 1) * f)) },
  });
}

/** `r` recoloured: the gun, and its shot's model. */
function recoloured(r: Recipe, [main, accent]: [string, string]): Recipe {
  const m = parseModel(r.projectile.model);
  const model = m ? encodeModel({ ...m, colours: [main, accent] }) : r.projectile.model;
  return normalize({ ...r, projectile: { ...r.projectile, ...(model ? { model } : {}) }, look: { ...r.look, primary: main, secondary: accent } });
}

/** One clause's rule kinds and flights, read alone as a fresh gun (no guesses). */
async function partsOf(x: string, read: Read, opts: MatchOptions): Promise<{ kinds: Set<EffectKind>; flights: Set<Flight>; d: MatchDetail }> {
  const d = await read(x, { embed: opts.embed, guess: false });
  return {
    kinds: new Set(d.recipe.rules.map((r) => r.effect.kind)),
    flights: new Set(d.recipe.projectile.flight.filter((f) => f !== 'straight')),
    d,
  };
}

/** The rules and flights of `r` with `kinds` and `flights` taken off. */
function without(r: Recipe, kinds: Set<EffectKind>, flights: Set<Flight>): Recipe {
  const flight = r.projectile.flight.filter((f) => !flights.has(f));
  return normalize({ ...r, rules: r.rules.filter((x) => !kinds.has(x.effect.kind)), projectile: { ...r.projectile, flight: flight.length ? flight : ['straight'] } });
}

/** Comparable form of a recipe: what plays, not its description or history. */
function playKey(r: Recipe): string {
  const { description: _d, undo: _u, ...rest } = r;
  return JSON.stringify(rest);
}

/** Two-word weapon nouns and agent nouns a name ends on ("Rocket Launcher", "Bee Blaster"). */
const NOUN_PHRASES = new Set(ARCHETYPES.flatMap((a) => a.phrases).map((p) => p.toLowerCase()));
const AGENTS = new Set(['launcher', 'blaster', 'shooter', 'thrower', 'spitter', 'spawner', 'summoner', 'gun', 'cannon', 'ray', 'hose',
  'scattergun', 'spray', 'sprayer', 'caller', 'toss', 'slam', 'burster', 'lobber', 'blade', 'beam', 'rifle', 'trap', 'layer', 'swarm',
  'breath', 'gust', 'horn', 'storm', 'stream', 'bite', 'punch', 'kick', 'shell']);
const MOD_WORDS = new Set([...Object.values(EFFECT_ADJ), ...Object.values(FLIGHT_ADJ)].map((w) => w.toLowerCase()));
/** Prefixes a shot count gives a single-shot weapon noun ("Triple Pistol"). */
const COUNT_WORD: Readonly<Record<number, string>> = { 2: 'Twin', 3: 'Triple', 4: 'Quad' };
const COUNT_PREFIX = new Set(['twin', 'triple', 'quad', 'double']);
/** Never in a name. */
const SLANG = new Set(['bruh', 'bro', 'lol', 'lmao', 'yeet', 'pls', 'plz', 'ok', 'okay', 'like', 'literally', 'just', 'now', 'really', 'very',
  'super', 'make', 'it', 'the', 'a', 'an', 'some', 'kinda', 'sorta', 'dude', 'fr', 'ngl', 'tbh', 'omg', 'wow', 'please', 'gun']);

/** The name's head (the noun) and its modifiers. */
export function splitName(name: string): { mods: string[]; head: string[] } {
  const ws = words(name);
  if (ws.length <= 1) return { mods: [], head: ws };
  const lower = ws.map((w) => w.toLowerCase());
  for (const n of [3, 2]) {
    if (ws.length >= n && NOUN_PHRASES.has(lower.slice(-n).join(' '))) return { mods: ws.slice(0, -n), head: ws.slice(-n) };
  }
  const last = lower.at(-1)!;
  const before = lower.at(-2)!;
  // "Bee Launcher", "Bee Pistol": a thing and its agent or weapon are the head together; "Burning Gun": an adjective and a noun.
  if ((AGENTS.has(last) || NOUN_PHRASES.has(last)) && !MOD_WORDS.has(before) && !COUNT_PREFIX.has(before) && !/(?:ing|ed|y|ic|ous|ful|al)$/.test(before) && ws.length >= 2) {
    if (ws.length >= 3 && lower.at(-3) === 'of') return { mods: [], head: ws };
    return { mods: ws.slice(0, -2), head: ws.slice(-2) };
  }
  return { mods: ws.slice(0, -1), head: ws.slice(-1) };
}

/** Builds a name: up to two modifiers then the head, no word twice, no slang, at most NAME_MAX characters. */
export function composeName(mods: string[], head: string[]): string {
  const headLower = new Set(head.map((w) => singular(w.toLowerCase())));
  const seen = new Set<string>();
  const m: string[] = [];
  for (const w of mods) {
    const l = w.toLowerCase();
    if (SLANG.has(l) || headLower.has(singular(l)) || seen.has(l)) continue;
    seen.add(l);
    m.push(cap(w));
    if (m.length === 2) break;
  }
  // The head itself never repeats a word ("Garden Hose Hose").
  const h: string[] = [];
  for (const w of head) if (!h.some((x) => singular(x.toLowerCase()) === singular(w.toLowerCase())) && (w.toLowerCase() === 'gun' || !SLANG.has(w.toLowerCase()))) h.push(cap(w));
  let out = [...m, ...h];
  while (out.join(' ').length > NAME_MAX && out.length > h.length) out = out.slice(1);
  while (out.join(' ').length > NAME_MAX && out.length > 1) out = out.slice(1);
  return out.join(' ');
}

/** Modifiers a gun's new parts give: element and flight words first. */
function newMods(prev: Recipe, out: Recipe): string[] {
  const had = new Set(prev.rules.map((r) => r.effect.kind));
  const mods: { w: string; prio: number }[] = [];
  for (const r of out.rules) {
    if (had.has(r.effect.kind) || r.of === 'thing' || r.of === 'arch') continue;
    mods.push({ w: EFFECT_ADJ[r.effect.kind], prio: ELEMENT_OF[r.effect.kind] ? 3 : 2 });
  }
  for (const f of out.projectile.flight) if (f !== 'straight' && !prev.projectile.flight.includes(f)) mods.push({ w: FLIGHT_ADJ[f], prio: 2.5 });
  return mods.sort((a, b) => b.prio - a.prio).map((m) => m.w);
}

/** Old modifiers still true of the gun: an effect or flight word whose part is gone is dropped. */
function keptMods(mods: string[], out: Recipe): string[] {
  const kinds = new Set(out.rules.map((r) => r.effect.kind));
  const flights = new Set(out.projectile.flight);
  return mods.filter((w) => {
    const l = w.toLowerCase();
    const eff = (Object.entries(EFFECT_ADJ) as [EffectKind, string][]).filter(([, a]) => a.toLowerCase() === l).map(([k]) => k);
    if (eff.length > 0 && !eff.some((k) => kinds.has(k))) return false;
    const fl = (Object.entries(FLIGHT_ADJ) as [Flight, string][]).filter(([, a]) => a.toLowerCase() === l).map(([k]) => k);
    if (fl.length > 0 && !fl.some((k) => flights.has(k))) return false;
    return !SLANG.has(l);
  });
}

/** The thing a "make it a <thing>" clause names: its last content words, singular. */
function thingWords(clause: string): string[] {
  const ws = words(clause.replace(MAKE, '').replace(/^(?:into|a|an|the|some|out\s+of|of|shoot|shoots|fire|fires|launch|launches|throw|throws)\s+/g, ''))
    .filter((w) => !/^(?:a|an|the|some|of|instead|now|into|made|out|it|its|that|which|shoot|shoots|fires?|launch\w*|throws?|swarm|bunch|pile|flock|lots?|stream|continuous|instead|add|adds|give|put|attach|with|magazines?|mags?|clips?|ammo|rounds?|every|each|per|trigger|pulls?|time|times|at|once|\d+|two|three|four|five|six|several|many|multiple)$/.test(w));
  return ws.slice(-2).map((w, i, all) => (i === all.length - 1 ? singular(w) : w));
}

/**
 * Reads an edit of `opts.previous` (see the header). `read` is the matcher and concept reading without
 * this layer. Never throws past its caller's own try.
 */
export async function readEdit(text: string, opts: MatchOptions, read: Read): Promise<MatchDetail> {
  const prev = normalize(opts.previous);
  const t = text.toLowerCase().replace(/['’`]/g, '').replace(/^\s*(?:new|new\s+gun|change|edit|update)\s*:\s*/, '').replace(/[.!?]+\s*$/, '').trim();
  // "make it fire", "now it's fire": the element, not the verb (the matcher hears "fire" as shooting).
  const { ops, rest } = readOps(t.replace(/^((?:make|turn)\s+(?:it|them)\s+(?:into\s+)?|(?:now\s+)?it(?:s|\s+is)\s+)fire(\s+instead)?$/, '$1fiery$2'));
  const notes: string[] = [];

  if (ops.undo) {
    const back = prev.undo ? normalize(prev.undo) : prev;
    back.description = describe(back);
    return {
      recipe: back, archetypeFound: false, coverage: 1, unreadWords: [], readParts: true, kindWord: true,
      readNotes: [prev.undo ? 'undid the last change' : 'nothing to undo'], ...(prev.undo ? {} : { noChange: 'no change: nothing to undo yet' }),
    };
  }

  let r = prev;
  const changed: string[] = [];
  if (ops.scale !== undefined) { r = scaled(r, ops.scale); changed.push(ops.scale > 1 ? 'bigger' : 'smaller'); }
  if (ops.colour) { r = recoloured(r, ops.colour); changed.push('recoloured'); }
  if (ops.glow) r = normalize({ ...r, look: { ...r.look, glow: 1, trail: r.look.trail ?? 'sparkle' } });
  if (ops.silent) r = normalize({ ...r, look: { ...r.look, silent: 1, sound: 'pew', recoil: r.look.recoil === 'heavy' ? 'snap' : r.look.recoil } });
  if (ops.noSpread && (r.emitter.count > 1 || r.emitter.spreadDeg > 0)) {
    r = normalize({ ...r, emitter: { ...r.emitter, count: 1, spreadDeg: 0, kind: r.emitter.kind === 'spread' ? 'single' : r.emitter.kind } });
  }
  // "fire three at once" on a gun that already fires three or more: it already does (an edit never weakens).
  if (ops.count !== undefined && r.emitter.count < ops.count) {
    const n = ops.count;
    r = normalize({ ...r, emitter: { ...r.emitter, count: n, spreadDeg: n > 1 ? Math.max(r.emitter.spreadDeg, 4 + 2 * n) : r.emitter.spreadDeg,
      kind: r.emitter.kind === 'beam' || r.emitter.kind === 'stream' ? 'single' : r.emitter.kind } });
  }
  if (ops.pellets !== undefined && r.emitter.kind !== 'beam' && r.emitter.kind !== 'stream') {
    const n = Math.max(1, Math.min(LIMITS.count[1], Math.round(r.emitter.count * ops.pellets)));
    if (n === r.emitter.count && ops.pellets > 1) notes.push('pellets already at the most a gun can fire');
    r = normalize({ ...r, emitter: { ...r.emitter, count: n, kind: n > 1 && r.emitter.kind === 'single' ? 'spread' : r.emitter.kind,
      spreadDeg: n > 1 ? Math.max(r.emitter.spreadDeg, 4 + 2 * Math.min(n, 8)) : r.emitter.spreadDeg } });
    changed.push('pellets');
  }
  if (ops.blast !== undefined) {
    const f = ops.blast;
    if (!r.rules.some((x) => SIZED_AREAS.has(x.effect.kind))) notes.push('no explosion to make bigger');
    r = normalize({ ...r, rules: r.rules.map((x) => (SIZED_AREAS.has(x.effect.kind) ? { ...x, effect: { ...x.effect, radius: Math.min(LIMITS.radius[1], x.effect.radius * f) } } : x)) });
  }
  if (ops.sight) {
    // "add a laser" adds a laser sight to the gun in hand; it never swaps the gun for a laser.
    r = normalize({ ...r, emitter: { ...r.emitter, aimAssist: Math.min(LIMITS.aimAssist[1], (r.emitter.aimAssist ?? 0) + 0.3) } });
    notes.push('a laser sight: shots pull toward what you aim at');
  }
  for (const k of ops.companions) {
    if (r.rules.some((x) => x.effect.kind === k)) continue;
    r = applyEdit(r, { addRules: [fx(k, k === 'summonTurret' ? 'onReload' : 'onRoomStart', { durationS: 20 })] });
  }
  for (const x of [...ops.remove, ...ops.less]) {
    const isLess = ops.less.includes(x);
    const p = await partsOf(x, read, opts);
    // "remove the bees": the thing itself goes (its rules and its look), the gun stays.
    const thing = p.d.recipe.projectile.model !== undefined || p.d.recipe.projectile.shape === 'glyph';
    if (isLess) {
      r = normalize({ ...r, rules: r.rules.map((y) => (p.kinds.has(y.effect.kind)
        ? { ...y, effect: { ...y.effect, power: y.effect.power * 0.5, radius: y.effect.radius * 0.75, count: Math.max(1, Math.round(y.effect.count / 2)) } } : y)) });
      continue;
    }
    const before = playKey(r);
    r = without(r, p.kinds, p.flights);
    if (thing && playKey(r) === before) {
      r = normalize({ ...r, rules: r.rules.filter((y) => y.of !== 'thing'), projectile: { ...r.projectile, shape: 'sphere', glyph: '', model: undefined } });
    }
    if (playKey(r) === before) notes.push(`nothing to remove: it has no ${x}`);
  }

  const restText = rest.join(', ');
  let out: MatchDetail;
  // "make it a frisbee" on a boomerang gun: the old thing goes whole (its rules, flights, model and name words).
  const newThing = IS_RE.test(restText.trim()) ? thingOnly(restText) : undefined;
  const oldThing = newThing !== undefined ? oldThingOf(prev) : undefined;
  let swapped = false;
  if (restText.trim() === '' || !/[\p{L}\p{N}]/u.test(restText)) {
    out = { recipe: r, archetypeFound: false, coverage: 1, unreadWords: [], readNotes: [], readParts: true };
  } else if (newThing !== undefined && oldThing !== undefined && singular(oldThing) !== singular(newThing)) {
    const fresh = { embed: opts.embed, guess: false };
    const gunOf = async (thing: string) => tidyNew(`${thing} gun`, await read(`${thing} gun`, fresh), (x) => read(x, fresh));
    const [oldD, newD] = [await gunOf(oldThing), await gunOf(newThing)];
    out = { ...newD, recipe: swapThing(r, normalize(oldD.recipe), normalize(newD.recipe), newThing, newD.archetypeFound || newD.recipe.emitter.kind === 'melee'), readNotes: [`replaced: ${oldThing}`, ...newD.readNotes] };
    swapped = true;
  } else {
    out = await read(restText, { ...opts, previous: r });
    const fresh = await read(restText, { embed: opts.embed, guess: false });
    out = { ...out, recipe: replaceWhatIsNamed(r, out.recipe, fresh, restText) };
  }

  let recipe = normalize(out.recipe);
  // "add a pet dog": the dog fights beside you (Look.companion); it is not what the gun now shoots.
  const pal = companionIn(t, { ...out, archetypeFound: false });
  if (pal) {
    const key = (x: Rule) => `${x.trigger}:${x.effect.kind}`;
    const had = new Set(prev.rules.filter((x) => x.of === 'thing').map(key));
    const rules = recipe.rules.filter((x) => x.of !== 'thing' || had.has(key(x)));
    if (!rules.some((x) => x.effect.kind === pal.kind)) rules.push(fx(pal.kind, pal.kind === 'summonTurret' ? 'onReload' : 'onRoomStart', { durationS: 20 }));
    const p0 = prev.projectile;
    recipe = normalize({ ...recipe, rules: rules.slice(-LIMITS.maxRules),
      projectile: { ...recipe.projectile, shape: p0.shape, glyph: p0.glyph, model: p0.model, thing: p0.thing, flight: p0.flight },
      look: { ...recipe.look, companion: pal.creature } });
  }
  recipe.undo = prev;
  // A typed name stays; otherwise the name follows what the gun now is.
  const renamed = recipe.look.name !== prev.look.name && /\b(?:call|name|rename|named|called)\b/.test(t);
  if (!renamed && !swapped) recipe = normalize({ ...recipe, look: { ...recipe.look, name: nameAfter(prev, recipe, out, restText) } });
  recipe.undo = prev;
  recipe.description = describe(recipe);
  const same = playKey({ ...recipe, look: { ...recipe.look, name: prev.look.name } }) === playKey(prev);
  const noChange = same ? `no change: already ${alreadyWhat(t, prev)}` : undefined;
  return { ...out, recipe, readNotes: [...notes, ...out.readNotes].slice(0, 8), ...(noChange ? { noChange } : {}) };
}

/** What "already …" says for an edit that changed nothing. */
function alreadyWhat(t: string, prev: Recipe): string {
  const what = t.replace(LEAD, '').replace(MAKE, '').replace(/^(?:add|give\s+it|with|more)\s+/, '').trim();
  return what && what.length <= 40 ? what : `the ${prev.look.name}`;
}

/**
 * The matcher's edit (`edited`, read onto `before`) with what the words NAME replacing what was
 * there: a weapon noun or a firing word replaces the emitter; an element said as what the gun is
 * swaps the old element; a thing said as what it shoots or is replaces the old thing.
 */
function replaceWhatIsNamed(before: Recipe, edited: Recipe, fresh: MatchDetail, text: string): Recipe {
  let r = edited;
  const stack = STACK_RE.test(text) && !/\b(?:make|turn|instead|now)\b/.test(text);
  const f = fresh.recipe;
  const freshThing = f.projectile.model !== undefined || f.projectile.shape === 'glyph';
  // A firing word or a weapon noun: how the gun fires is replaced, not merged ("continuous flamethrower stream" on an smg).
  // A bare "shoot"/"fire" is not a way of firing, and a made-up word's seeded delivery is a guess: neither replaces it.
  // The matcher reading the edit onto the gun has to agree it is a new way of firing ("bullets look like shotgun shells" is a likeness).
  const agreed = edited.emitter.kind !== before.emitter.kind || edited.cls !== before.cls || edited.emitter.count !== before.emitter.count;
  const named = agreed && (fresh.archetypeFound || (fresh.kindWord === true && fresh.seeded === undefined && f.emitter.kind !== 'single'));
  if (named && !stack) {
    const { desperation, aimAssist, zoom, hands, critBonus, rear } = before.emitter;
    const keepPassives = { desperation, aimAssist, zoom, hands, critBonus, rear };
    const e = { ...f.emitter, ...Object.fromEntries(Object.entries(keepPassives).filter(([, v]) => v !== undefined && v !== 0 && v !== 1)) };
    const p = f.projectile;
    r = normalize({
      ...r, emitter: e, ...(f.cls ? { cls: f.cls } : { cls: undefined }),
      projectile: { ...r.projectile, speed: p.speed, gravity: p.gravity, lifeS: p.lifeS, size: fresh.archetypeFound ? p.size : r.projectile.size,
        ...(p.damage > r.projectile.damage ? { damage: p.damage } : {}) },
      // A new weapon noun: the old weapon's own rules go with it; the new one's come in (a firing word keeps them).
      rules: [...r.rules.filter((x) => x.of !== 'arch' || !fresh.archetypeFound || f.rules.some((y) => y.of === 'arch' && y.effect.kind === x.effect.kind)),
        ...f.rules.filter((y) => y.of === 'arch' && !r.rules.some((x) => x.trigger === y.trigger && x.effect.kind === y.effect.kind))],
    });
  }
  // An element said as what the gun is ("make it ice"): the old element's rules go.
  // Only what the edit itself brought in counts (the fresh reading alone takes "fire faster" for fire).
  const brought = edited.rules.filter((x) => !before.rules.some((y) => y.effect.kind === x.effect.kind));
  const newElements = new Set(brought.map((x) => ELEMENT_OF[x.effect.kind]).filter((e): e is string => e !== undefined));
  const t0 = text.trim();
  if (newElements.size > 0 && !stack && IS_RE.test(t0) && words(t0.replace(IS_RE, '').replace(/\binstead\b/, '')).length <= 1) {
    const keep = (x: Rule): boolean => {
      const el = ELEMENT_OF[x.effect.kind];
      return el === undefined || newElements.has(el) || !before.rules.some((y) => y.effect.kind === x.effect.kind);
    };
    r = normalize({ ...r, rules: r.rules.filter(keep) });
  }
  // The gun's own ammo named ("shoot 3 rockets at once" on a rocket launcher): not a new thing. What the gun
  // shot, how big, and its rules (a cluster's bomblets) stay; only the numbers the words changed move.
  const nameWords = new Set((before.look.name.toLowerCase().match(/[a-z]+/g) ?? []).map(singular));
  const ownAmmo = freshThing && (text.toLowerCase().match(/[a-z]+/g) ?? []).some((w) => w.length > 3 && nameWords.has(singular(w)));
  if (ownAmmo && !IS_RE.test(text.trim())) {
    const key = (x: Rule) => `${x.trigger}:${x.effect.kind}`;
    const rules = [...before.rules, ...r.rules.filter((x) => !before.rules.some((y) => key(y) === key(x)) && x.of !== 'thing')].slice(0, LIMITS.maxRules);
    return normalize({ ...r, rules, projectile: { ...r.projectile, shape: before.projectile.shape, glyph: before.projectile.glyph, model: before.projectile.model,
      size: before.projectile.size, flight: before.projectile.flight }, look: { ...r.look, primary: before.look.primary, secondary: before.look.secondary } });
  }
  // A thing ("make it a pizza", "shoot bees instead"): the old thing's rules and look go, the typed mechanics stay.
  const thingChanged = edited.projectile.model !== before.projectile.model || edited.projectile.glyph !== before.projectile.glyph;
  if (freshThing && thingChanged && !fresh.archetypeFound && !stack) {
    const oldThing = (x: Rule): boolean => (x.of === 'thing' || x.of === 'arch') && before.rules.some((y) => y.trigger === x.trigger && y.effect.kind === x.effect.kind && y.of === x.of)
      && !f.rules.some((y) => y.trigger === x.trigger && y.effect.kind === x.effect.kind);
    const rules = r.rules.filter((x) => !oldThing(x));
    // The new thing's own statuses only as the ruling allows (tidy.ts intrinsicOnly).
    const ok = new Set(intrinsicOnly({ ...f, rules: f.rules.map((y) => ({ ...y, of: 'thing' as const })) }, text).rules.map((y) => `${y.trigger}:${y.effect.kind}`));
    for (let i = rules.length - 1; i >= 0; i--) {
      const x = rules[i]!;
      const k = `${x.trigger}:${x.effect.kind}`;
      if (!before.rules.some((y) => `${y.trigger}:${y.effect.kind}` === k) && f.rules.some((y) => y.effect.kind === x.effect.kind) && THING_STATUS.has(x.effect.kind) && !ok.has(k)
        && ![...ok].some((o) => o.endsWith(`:${x.effect.kind}`))) rules.splice(i, 1);
    }
    for (const y of f.rules) if (!ok.has(`${y.trigger}:${y.effect.kind}`) && THING_STATUS.has(y.effect.kind)) continue; else if (!rules.some((x) => x.trigger === y.trigger && x.effect.kind === y.effect.kind) && rules.length < LIMITS.maxRules) rules.push(y);
    const p = f.projectile;
    r = normalize({
      ...r, rules,
      projectile: { ...r.projectile, shape: p.shape, glyph: p.glyph, model: p.model, flight: r.projectile.flight },
      look: { ...r.look, primary: f.look.primary, secondary: f.look.secondary, ...(f.look.trail ? { trail: f.look.trail } : {}), ...(f.look.impact ? { impact: f.look.impact } : {}) },
    });
  }
  // "make it a X" replaces the thing fully (round-4 ruling D): the old thing's rules, companions, model and way of
  // flying go; the new thing brings its look and only its one obvious status (tidy.ts intrinsicOnly).
  if (replacesThing(before, fresh, text, stack)) {
    const fi = oneThingEffect(intrinsicOnly(f, text), text);
    const key = (x: Rule) => `${x.trigger}:${x.effect.kind}`;
    const oldThing = new Set(before.rules.filter((x) => x.of === 'thing').map(key));
    const newThing = new Set(fi.rules.filter((x) => x.of === 'thing').map(key));
    const freshAll = new Set(f.rules.filter((x) => x.of === 'thing').map(key));
    const wasThing = before.projectile.model !== undefined || (before.projectile.glyph ?? '') !== '';
    // The old thing's statuses go (the matcher's lexicon does not tag them), and the new thing's only as intrinsicOnly allows.
    const allowed = new Set(intrinsicOnly({ ...r, rules: r.rules.map((x) => ({ ...x, of: 'thing' as const })) }, text).rules.map(key));
    const rules = r.rules.filter((x) => {
      if (newThing.has(key(x))) return true;
      if (oldThing.has(key(x)) || freshAll.has(key(x))) return false;
      if (!THING_STATUS.has(x.effect.kind)) return true;
      const old = before.rules.some((y) => key(y) === key(x));
      return old ? !wasThing : allowed.has(key(x));
    });
    const thingFlights = new Set(['homing', 'bouncing', 'boomerang', 'orbiting']);
    const flight = [...new Set([...r.projectile.flight.filter((x) => !thingFlights.has(x) || fi.projectile.flight.includes(x)
      || (!wasThing && before.projectile.flight.includes(x))), ...fi.projectile.flight])].filter((x) => x !== 'straight');
    r = normalize({
      ...r, rules,
      projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'],
        ...(freshThing ? { shape: f.projectile.shape, glyph: f.projectile.glyph, model: f.projectile.model } : { shape: 'sphere', glyph: '', model: undefined }) },
    });
  }
  return r;
}

/**
 * The thing a gun is of, read from its name ("Bouncing Boomerang Gun" → "boomerang", "Black Hole Gun" →
 * "black hole"): the longest run of name words that names a thing alone. Undefined for a plain weapon.
 */
function oldThingOf(r: Recipe): string | undefined {
  const ws = words(r.look.name.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' '));
  // Longest first; of the same length, the one nearest the weapon noun ("Bouncing Boomerang Gun" → "boomerang").
  for (let n = Math.min(3, ws.length); n >= 1; n--) {
    for (let i = ws.length - n; i >= 0; i--) {
      const run = ws.slice(i, i + n).join(' ');
      if (NOUN_PHRASES.has(run) || AGENTS.has(run)) continue;
      if (thingOnly(`${run} gun`) === run) return run;
    }
  }
  return r.projectile.thing !== undefined && thingOnly(`${r.projectile.thing} gun`) !== undefined ? r.projectile.thing : undefined;
}

/**
 * "make it a <thing>" on a gun of another thing (round-4 ruling D): the gun becomes the new thing's own gun
 * (`now`, as "<thing> gun" reads fresh) and keeps only what was typed beyond the old thing (`old`, "<old> gun"
 * read fresh): rules and flights the old thing does not bring, a weapon noun's way of firing, a typed colour.
 * The old thing's rules, flights, companions, model and name words all go.
 */
function swapThing(r: Recipe, old: Recipe, now: Recipe, thing: string, nowWeapon = false): Recipe {
  const oldKinds = new Set(old.rules.map((x) => x.effect.kind));
  // A weapon noun typed with the old thing ("bee shotgun") stays: one the old thing's own gun is not named for.
  const oldNames = new Set(words(old.look.name.toLowerCase()));
  const typedWeapon = splitName(r.look.name).head.some((w) => NOUN_PHRASES.has(w.toLowerCase()) && !AGENTS.has(w.toLowerCase()) && !oldNames.has(w.toLowerCase()));
  const weaponKept = !nowWeapon && typedWeapon && (r.emitter.kind !== old.emitter.kind || r.emitter.count !== old.emitter.count || (r.cls ?? '') !== (old.cls ?? ''));
  const typed = r.rules.filter((x) => !oldKinds.has(x.effect.kind) && x.of !== 'thing' && (weaponKept || x.of !== 'arch'));
  const key = (x: Rule) => `${x.trigger}:${x.effect.kind}`;
  const rules = [...now.rules, ...typed.filter((x) => !now.rules.some((y) => key(y) === key(x)))].slice(0, LIMITS.maxRules);
  const typedFlights = r.projectile.flight.filter((f) => f !== 'straight' && !old.projectile.flight.includes(f));
  const flights = [...new Set([...now.projectile.flight, ...typedFlights])].filter((f) => f !== 'straight');
  const np = now.projectile;
  const projectile = {
    ...(weaponKept ? r.projectile : np), shape: np.shape, glyph: np.glyph, model: np.model, thing: np.thing, bounces: np.bounces,
    flight: flights.length > 0 ? flights : ['straight' as Flight],
  };
  const { desperation, aimAssist, zoom, hands, critBonus, rear } = r.emitter;
  const passives = Object.fromEntries(Object.entries({ desperation, aimAssist, zoom, hands, critBonus, rear }).filter(([, v]) => v !== undefined && v !== 0 && v !== 1));
  const emitter = weaponKept ? r.emitter : { ...now.emitter, ...passives };
  // A colour the player typed stays; otherwise the new thing's own.
  const typedColour = r.look.primary !== old.look.primary || r.look.secondary !== old.look.secondary;
  // The name: the new thing's words (its own gun's name when that says it), the weapon noun if one was typed, typed modifiers.
  const thingCaps = words(thing).map(cap);
  const nowName = splitName(now.look.name);
  const nowWords = words(now.look.name);
  const says = thingCaps.every((w) => nowWords.some((h) => singular(h.toLowerCase()) === singular(w.toLowerCase())));
  const oldHead = splitName(r.look.name).head;
  const weaponWord = oldHead.at(-1)!;
  const head = weaponKept && (NOUN_PHRASES.has(weaponWord.toLowerCase()) || AGENTS.has(weaponWord.toLowerCase())) ? [...thingCaps, weaponWord]
    : says ? nowWords.filter((w) => !nowName.mods.includes(w) || thingCaps.includes(w)) : [...thingCaps, 'Gun'];
  const oldWords = new Set(words(oldThingOf(r) ?? '').map(singular));
  const typedMods = keptMods(splitName(r.look.name).mods, { ...r, rules: typed, projectile: { ...r.projectile, flight: typedFlights } })
    .filter((w) => !oldWords.has(singular(w.toLowerCase())) && !oldNames.has(w.toLowerCase()));
  const name = composeName([...typedMods, ...(says ? nowName.mods : [])], head);
  return normalize({
    ...now, ...(weaponKept ? { cls: r.cls } : {}), emitter, projectile, rules,
    look: { ...now.look, name, ...(typedColour ? { primary: r.look.primary, secondary: r.look.secondary } : {}),
      ...(r.look.glow ? { glow: r.look.glow } : {}), ...(r.look.silent ? { silent: r.look.silent } : {}) },
  });
}

/** Statuses a thing brings (the old thing's go with it when it is replaced). */
const THING_STATUS: ReadonlySet<string> = new Set(['mark', 'fear', 'charm', 'blind', 'confetti', 'critter', 'stunDance', 'reveal', 'launchEnemy',
  'push', 'knockDown', 'freeze', 'glue', 'heal', 'burn', 'shock', 'poison', 'leech', 'eat', 'slowEnemies', 'dropPickup',
  'summonPet', 'summonDrone', 'summonTurret', 'summonOrbs', 'summonDecoy']);

/** "make it a shark", "turn it into a sword", "now it's a banana": the typed thing (or weapon) replaces the gun's thing. */
function replacesThing(before: Recipe, fresh: MatchDetail, text: string, stack = STACK_RE.test(text) && !/\b(?:make|turn|instead|now)\b/.test(text)): boolean {
  const f = fresh.recipe;
  const freshThing = f.projectile.model !== undefined || f.projectile.shape === 'glyph';
  const wasThing = before.projectile.model !== undefined || (before.projectile.glyph ?? '') !== '' || before.rules.some((x) => x.of === 'thing');
  // A made-up word ("make it blorpy") is a guess, not a thing named: it does not replace anything.
  return IS_RE.test(text.trim()) && !stack && fresh.seeded === undefined && (freshThing || (fresh.archetypeFound && wasThing));
}

/** The name after an edit (see the header). */
function nameAfter(prev: Recipe, out: Recipe, d: MatchDetail, restText: string): string {
  const { mods, head } = splitName(prev.look.name);
  let newHead = head;
  const archetype = d.heard?.archetype ?? [];
  const thingNamed = (out.projectile.model !== prev.projectile.model || out.projectile.glyph !== prev.projectile.glyph)
    && (out.projectile.model !== undefined || out.projectile.shape === 'glyph') && restText !== '';
  if (archetype.length > 0 && out.emitter.kind !== prev.emitter.kind || (archetype.length > 0 && out.cls !== prev.cls)) {
    newHead = archetype.map(cap);
  } else if (thingNamed) {
    const thing = thingWords(restText.split(/,\s*/).find((c) => /\b(?:make|turn|into|shoots?|fires?|instead|now)\b/.test(c)) ?? restText);
    const agentWord = head.at(-1)!;
    const prevThing = prev.projectile.model !== undefined || (prev.projectile.glyph ?? '') !== '';
    const weapon = ARCHETYPES.some((a) => a.phrases.includes(agentWord.toLowerCase())) ? [agentWord] : [];
    if (thing.length > 0 && prevThing && IS_RE.test(restText.trim())) {
      // A thing replaced: the old thing leaves the name; the weapon noun stays only while it still fires that way.
      newHead = out.emitter.kind !== prev.emitter.kind ? thing.map(cap) : [...thing.map(cap), ...weapon.map(cap)];
    } else if (thing.length > 0) {
      newHead = AGENTS.has(agentWord.toLowerCase()) ? [...thing.map(cap), cap(agentWord)]
        : NOUN_PHRASES.has(head.join(' ').toLowerCase()) ? [...thing.map(cap), ...head.slice(-1)] : [...thing.map(cap), ...head];
    }
  } else if (out.emitter.kind !== prev.emitter.kind || (out.emitter.count > 1) !== (prev.emitter.count > 1)) {
    // A weapon noun no longer true of the gun ("Pistol" now fires a spread): named by how it fires.
    const nounOf = (ws: string[]): Emitter['kind'] | undefined => ARCHETYPES.find((a) => a.phrases.includes(ws.join(' ').toLowerCase()))?.apply.emitter?.kind
      ?? (NOUN_PHRASES.has(ws.join(' ').toLowerCase()) ? 'single' : undefined);
    // "Bee Pistol": the thing stays, the weapon noun is what may no longer be true.
    const thingLead = nounOf(head) === undefined && head.length > 1 && nounOf(head.slice(-1)) !== undefined ? head.slice(0, -1) : [];
    const nounKind = nounOf(head) ?? (thingLead.length > 0 ? nounOf(head.slice(-1)) : undefined);
    const n = out.emitter.count;
    if (nounKind !== undefined && nounKind !== out.emitter.kind && !(out.emitter.kind === 'single' && nounKind === 'single')) newHead = [...thingLead, KIND_NOUN[out.emitter.kind] || 'Gun'];
    else if (nounKind !== undefined && n > 1 && nounKind !== 'spread') newHead = [COUNT_WORD[n] ?? `${n}-Shot`, ...head];
  }
  if (COUNT_PREFIX.has(newHead[0]?.toLowerCase() ?? '') && out.emitter.count <= 1) newHead = newHead.slice(1);
  newHead = newHead.filter((w) => w !== '');
  if (newHead.length === 0) newHead = ['Gun'];
  // A thing brings its own way of flying; its name says the thing, not the flight ("Bee Pistol", not "Homing Bee Pistol").
  const fresh = newMods(prev, out).filter((w) => !thingNamed || !Object.values(FLIGHT_ADJ).includes(w));
  // A replaced thing takes its own words with it ("Rubber Duck" → "Toaster", not "Rubber Toaster").
  const replaced = thingNamed && (prev.projectile.model !== undefined || (prev.projectile.glyph ?? '') !== '') && IS_RE.test(restText.trim());
  const adj = new Set([...Object.values(EFFECT_ADJ), ...Object.values(FLIGHT_ADJ)].map((w) => String(w).toLowerCase()));
  const kept = keptMods(mods, out).filter((w) => !replaced || adj.has(w.toLowerCase())).filter((w) => !COUNT_PREFIX.has(w.toLowerCase()) || out.emitter.count > 1);
  const name = composeName([...fresh, ...kept], newHead);
  return name || prev.look.name;
}
