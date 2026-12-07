// The owner's hard ruling: a typed thing brings its look and at most ONE obvious intrinsic effect, and no
// homing, bounce, pierce or split nobody asked for unless that is the thing's one obvious effect. The
// lexicon and the signatures give each thing its one effect; this is the last word on a text that names
// only a thing ("snake gun", "make it a frisbee", "black hole cannon"): whatever the readers stacked up,
// the thing keeps one effect. A weapon noun's own parts (Rule.of 'arch') are not the thing's. Pure.

import type { Recipe, Rule } from '../recipe/schema';
import { GLYPHS, LEXICON } from './lexicon';
import { SIGNATURES } from './signatures';
import { lookup } from './concepts/knowledge';
import { HOMING_WORDS } from './creatures';

/** Flights a thing may not bring unasked unless they are its one effect. */
const EXTRA_FLIGHTS: ReadonlySet<string> = new Set(['homing', 'bouncing', 'piercing', 'boomerang', 'orbiting']);
/** Words that only say how the thing is fired, or that it is the gun ("snake gun", "make it a frisbee"). */
const HEADS = /^(?:guns?|launchers?|cannons?|blasters?|shooters?|throwers?|weapons?|firearms?|bazookas?)$/;
const LEAD = /^(?:(?:make|turn|have)\s+(?:it|them|the\s+gun)\s+(?:into\s+)?|(?:now\s+)?it(?:s|\s+is)\s+|now\s+|change\s+(?:it\s+)?to\s+|switch\s+(?:it\s+)?to\s+)/;
/** "shoots molotovs", "a gun that fires bees": what follows is the thing. */
const SHOOTS = /^(?:(?:an?\s+)?(?:guns?|weapons?|launchers?|cannons?|blasters?)\s+(?:that\s+|which\s+)?)?(?:shoots?|fires?|throws?|launch(?:es)?|lobs?|spits?)\s+/;
const SIG_PHRASES: ReadonlySet<string> = new Set(SIGNATURES.flatMap((s) => s.phrases));
/** Describing words among a shape's phrases ("cubic", "pixelated", "retro"): not things. */
const ADJECTIVE = /(?:ic|ed|al|ish|ous|y|ar|tro|bit)$/;
/** The lexicon's things (a named payload, a thing the concept engine also reads): "molotov", "firework". */
const LEX_THINGS: ReadonlySet<string> = new Set([...LEXICON.filter((e) => e.noun !== undefined || e.concept !== undefined
  || (e.keepTriggers === true && e.apply.projectile !== undefined) || (e.apply.projectile?.shape !== undefined && e.apply.projectile.shape !== 'sphere'))
  .flatMap((e) => e.phrases.filter((p) => !p.includes('*') && !ADJECTIVE.test(p))), ...['taser', 'stun gun', 'shock baton']]);
/** Words that ask for a flight outright ("guided missile", "bouncy ball", "boomerang"): an asked flight is no extra. */
const ASKED: Readonly<Record<string, RegExp>> = {
  homing: HOMING_WORDS, bouncing: /\b(?:bounc\w*|boing\w*|ricochet\w*)\b/i, piercing: /\b(?:pierc\w*|penetrat\w*|through)\b/i,
  boomerang: /\b(?:boomerangs?|return\w*|comes?\s+back|yo\s*yos?)\b/i, orbiting: /\borbit\w*\b/i,
};

/**
 * The thing a text names and nothing else ("snake gun" → "snake", "make it a black hole" → "black hole"),
 * or undefined when the text says more than a thing (a mechanic word, a describing word, a weapon noun).
 */
export function thingOnly(text: string): string | undefined {
  const t = text.toLowerCase().replace(/['’`]/g, '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(LEAD, '').replace(SHOOTS, '').replace(/\s+instead$/, '');
  const ws = t.split(' ').filter((w) => w !== '' && !/^(?:a|an|the|some)$/.test(w));
  while (ws.length > 1 && HEADS.test(ws.at(-1)!)) ws.pop();
  if (ws.length === 0 || ws.length > 3 || ws.some((w) => HEADS.test(w))) return undefined;
  const phrase = ws.join(' ');
  // A word that is also a doing ("yell", "saw") said alone is the doing, not a thing; with a gun word it is the thing.
  const all = t.split(' ').filter((w) => w !== '');
  // "make it a boomerang", "boomerang gun": an article or a gun word makes the word a thing, not a doing.
  const headed = ws.length < all.filter((w) => !/^(?:a|an|the|some)$/.test(w)).length || all.some((w) => /^(?:a|an)$/.test(w));
  try { if (!headed && lookup(phrase, 'v')) return undefined; } catch { /* no knowledge: read on */ }
  const one = phrase.replace(/(?:(?<=[sxz]|ch|sh)es|s)$/, '');
  if ([phrase, one].some((p) => SIG_PHRASES.has(p) || LEX_THINGS.has(p) || GLYPHS[p] !== undefined)) return phrase;
  try {
    const n = lookup(phrase, 'n');
    // The whole phrase is one noun the knowledge knows ("rubber duck", "hair dryer"), not words beside a noun.
    if (n && (n.stem === phrase || n.stem.replace(/ /g, '') === phrase.replace(/ /g, '') || phrase.startsWith(n.stem))) return phrase;
  } catch {
    // The knowledge base failed to load: no thing named.
  }
  return undefined;
}

/** A spawn whose children only blow up (a cluster's bomblets) is part of the blast, not an effect of its own. */
function blastChild(r: Rule): boolean {
  const c = r.effect.child;
  return r.effect.kind === 'spawn' && c !== undefined && c.rules.length > 0 && c.rules.every((x) => x.effect.kind === 'explode');
}

/**
 * The effects a gun brings beyond the weapon it is: each rule kind once (a ricochet with its bounce is one,
 * a cluster's blast and bomblets are one), and each flight `text` did not ask for (homing, bounce, pierce,
 * boomerang, orbit; a melee swing cuts through what is in front as a matter of course).
 */
export function effectUnits(r: Recipe, text = ''): string[] {
  const out: string[] = [];
  for (const x of r.rules) {
    if (x.of === 'arch') continue;
    const k = blastChild(x) ? 'explode' : x.effect.kind;
    if (!out.includes(k)) out.push(k);
  }
  for (const f of r.projectile.flight) {
    if (!EXTRA_FLIGHTS.has(f)) continue;
    if (f === 'bouncing' && out.includes('ricochet')) continue;
    if (f === 'piercing' && r.emitter.kind === 'melee') continue;
    if (ASKED[f]?.test(text)) continue;
    out.push(`flight:${f}`);
  }
  return out;
}

/** `r` keeping only the unit `keep` of effectUnits (the weapon's own parts stay). */
function onlyUnit(r: Recipe, keep: string, text: string): Recipe {
  const rules = r.rules.filter((x) => x.of === 'arch' || (blastChild(x) ? 'explode' : x.effect.kind) === keep);
  const flight = r.projectile.flight.filter((f) => !EXTRA_FLIGHTS.has(f) || `flight:${f}` === keep || ASKED[f]?.test(text)
    || (f === 'bouncing' && keep === 'ricochet') || (f === 'piercing' && r.emitter.kind === 'melee'));
  return { ...r, rules, projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } };
}

/**
 * A text that names only a thing: the gun keeps one effect of it (the first the readers gave it: the lexicon
 * and the signatures put each thing's obvious effect first). Any other text is returned as it is.
 */
export function oneThingEffect(r: Recipe, text: string): Recipe {
  if (thingOnly(text) === undefined) return r;
  const units = effectUnits(r, text);
  if (units.length <= 1) return r;
  const keep = units.find((u) => !u.startsWith('flight:')) ?? units[0]!;
  return onlyUnit(r, keep, text);
}
