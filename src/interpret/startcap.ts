// The start gun's cap (the owner: "not allowing too broken like 5 shots + homing + freezing"): the gun typed at
// the start of a run keeps its weapon or thing (with the thing's one intrinsic effect and the class's own parts)
// and AT MOST ONE extra typed idea of the powerful kind (powerful.ts decides which kinds are). Looks, sizes,
// sounds and handling numbers are free. When more were typed the FIRST is kept; each other one is held back,
// said on its own readback row ("LATER · HOMING") and remembered in typed order, so the run can offer it later
// as a pick (nothing typed is silently dropped). A multi-shot kept as the one extra is capped too
// (startShotCap: "5 shots" gives ×3, "×3 · MORE LATER") and the rest is held back the same way.
//
// The held-back words are blanked (same length, so every other row keeps its place) and the text is read again,
// so the gun, its name and its budget are what the kept words alone build. Pure apart from the reader it is given.

import { normalize, type Recipe } from '../recipe/schema';
import { describe } from '../recipe/describe';
import type { InterpretResult } from './index';
import type { ReadSpan } from './readback';
import { EFFECT_FLIGHTS, unitOf, unitSaid, unitsOf, wordsOf } from './trace';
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
  for (const row of [...rows].sort((a, b) => a.start - b.start)) {
    if (!built(row)) continue;
    const became = row.became.toUpperCase();
    const named = units.filter((u) => unitSaid(u).re.test(became));
    // A unit counts as typed when the row's own words ask for it (a bee's sting is the bee's, not an ask).
    const asked = named.filter((u) => { const w = wordsOf(u); return w ? w.test(row.text) : true; });
    const m = SHOTS_RE.exec(became);
    const count = m && Number(m[2]) > Number(m[1]) ? { from: Number(m[1]), to: Number(m[2]) } : undefined;
    const extra = extras.find((x) => !extraTaken.has(x) && EXTRA_SAID[x] && (EXTRA_SAID[x]!.re.test(row.text) || EXTRA_SAID[x]!.re.test(became)));
    if (asked.length === 0 && !count && !extra) continue;
    const keys = [...(asked.length > 0 ? named : []), ...(count ? ['count'] : []), ...(extra ? [`extra:${extra}`] : [])];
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
  return ideas;
}

const spanOf = (i: Idea) => ({ start: Math.min(...i.rows.map((r) => r.start)), end: Math.max(...i.rows.map((r) => r.end)) });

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
  const rows = result.readback;
  if (!rows || rows.length === 0) return { result, held: [] };
  const ideas = powerfulIdeas(result.recipe, rows);
  const kept = ideas[0];
  const overCap = kept?.count && kept.count.to > startShotCap(kept.count.from) ? kept.count : undefined;
  if (ideas.length <= 1 && !overCap) return { result, held: [] };
  const heldIdeas = ideas.slice(1);
  const held = heldIdeas.map((i) => heldOf(text, i));
  // The held words blanked (same length, so the other rows keep their place) and read again.
  let blanked = text;
  for (const i of heldIdeas) for (const r of i.rows) blanked = blanked.slice(0, r.start) + ' '.repeat(r.end - r.start) + blanked.slice(r.end);
  let next = heldIdeas.length > 0 ? await reread(blanked) : result;
  const base = Math.min(...[kept, ...heldIdeas].map((i) => i?.count?.from ?? Infinity), next.recipe.emitter.count);
  let recipe = held.length > 0 ? without(next.recipe, held, Number.isFinite(base) ? base : 1) : next.recipe;
  let readback = (next.readback ?? []).filter((s) => !heldIdeas.some((i) => { const sp = spanOf(i); return s.start < sp.end && sp.start < s.end && s.text.trim() !== ''; }));
  // A multi-shot kept as the one extra: at most startShotCap shots now, the rest later.
  if (overCap) {
    const cap = startShotCap(overCap.from);
    if (recipe.emitter.count > cap) recipe = normalize({ ...recipe, emitter: { ...recipe.emitter, count: cap } });
    const said = overCap.from <= 1 ? `×${cap} · MORE LATER` : `SHOTS ${overCap.from} → ${cap} · MORE LATER`;
    readback = readback.map((s) => (SHOTS_RE.test(s.became.toUpperCase()) ? { ...s, became: s.became.toUpperCase().replace(/SHOTS \d+ → \d+/, said) } : s));
    held.unshift({ text: kept!.rows.slice().sort((a, b) => a.start - b.start).map((r) => text.slice(r.start, r.end)).join(' '), say: `×${overCap.to} SHOTS`, units: [], count: overCap.to });
  }
  const later: ReadSpan[] = heldIdeas.map((i, k) => {
    const sp = spanOf(i);
    return { text: text.slice(sp.start, sp.end), start: sp.start, end: sp.end, status: 'merged' as const, became: `LATER · ${held[k + (overCap ? 1 : 0)]!.say}` };
  });
  readback = [...readback, ...later].sort((a, b) => a.start - b.start);
  next = { ...next, recipe: { ...recipe, description: describe(recipe) }, readback };
  // Typed order: the held ideas as they came (a capped multi-shot's rest first, as it came first).
  return { result: next, held };
}
