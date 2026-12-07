// Trace: the owner's ruling, the last word on every reading (matchDetailed). Everything the gun does must
// trace to a typed word:
//   - an effect or flight asked for outright by an effect word ("explode", "frozen", "homing", "fires back");
//     each typed word asks for one effect at most ("screams" scares; it does not also shove);
//   - the weapon's own parts (Rule.of 'arch', a class noun's own flight: a railgun pierces, a sword cuts through);
//   - for an edit, what the gun already had (the edit layer took out what it replaced);
//   - a typed thing's ONE intrinsic effect (a bee stings, a tornado pulls), only when nothing was asked outright
//     (the player said what the thing does: "frozen bolts that explode" freeze and explode, they do not also
//     pierce). A thing never brings a flight (homing, bounce, pierce, boomerang, orbit) unless a word asks it.
// Anything else is taken out. Pure.

import { normalize, type Recipe, type Rule } from '../recipe/schema';
import { ARCHETYPES } from './lexicon';
import { ASK, ASK_DELIVERY, THING, askRe, withoutNotAsk, withoutNotElement } from './allow';
import { signatureIn, type Signature } from './signatures';

/** Flights that are effects (an extra the owner named): the rest say how a shot is delivered. */
export const EFFECT_FLIGHTS: ReadonlySet<string> = new Set(['homing', 'bouncing', 'piercing', 'boomerang', 'orbiting']);

/**
 * The words that ask for each effect (rule kind) or flight ("flight:homing") outright, and the things whose one
 * intrinsic effect a player expects: the owner's allowlist, as data (allow.ts).
 */
export { ASK, ASK_FLIGHT, THING } from './allow';

/** Words that ask two effects by name. */
const BOTH: readonly { re: RegExp; units: readonly string[] }[] = [
  { re: /\bfireballs?\b/i, units: ['burn', 'explode'] },
];

/** Things whose whole nature the owner asked for by name. */
const OWNER_NATURE = /\b(?:poop|poo|dung|manure)\b/i;

/** Elemental natures a thing keeps beside a typed effect ("explosive snake gun" still bites with venom). */
const ELEMENTAL: ReadonlySet<string> = new Set(['poison', 'freeze', 'shock', 'burn']);

/** A class noun's own flights ("railgun" pierces): read from the archetypes. */
const ARCH_FLIGHTS: readonly { re: RegExp; flights: readonly string[] }[] = ARCHETYPES
  .filter((a) => (a.apply.projectile?.flight ?? []).some((f) => f !== 'straight'))
  .map((a) => ({ re: new RegExp(`\\b(?:${a.phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s-]+')).join('|')})s?\\b`, 'i'),
    flights: (a.apply.projectile!.flight ?? []).filter((f) => f !== 'straight') }));

/** A spawn whose children only blow up (a cluster's bomblets) is part of the blast. */
function blastChild(r: Rule): boolean {
  const c = r.effect.child;
  return r.effect.kind === 'spawn' && c !== undefined && c.rules.length > 0 && c.rules.every((x) => x.effect.kind === 'explode');
}

/** The unit a rule counts as: its kind (a cluster's bomblets are its blast). */
export const unitOf = (x: Rule): string => (blastChild(x) ? 'explode' : x.effect.kind);

/**
 * The effect units of `r` beyond its weapon's own parts: each rule kind once, and each effect flight
 * ("flight:homing"; a melee swing's cut-through and a ricochet's bounce are part of those).
 */
export function unitsOf(r: Recipe): string[] {
  const out: string[] = [];
  for (const x of r.rules) {
    if (x.of === 'arch') continue;
    const k = unitOf(x);
    if (!out.includes(k)) out.push(k);
  }
  for (const f of r.projectile.flight) {
    if (!EFFECT_FLIGHTS.has(f)) continue;
    if (f === 'bouncing' && out.includes('ricochet')) continue;
    if (f === 'piercing' && r.emitter.kind === 'melee') continue;
    out.push(`flight:${f}`);
  }
  return out;
}

const UNDO = /^\s*(?:undo|revert|go\s+back|change\s+it\s+back|put\s+it\s+back|take\s+(?:that|it)\s+back|back\s+to\s+|ctrl\s*z)/i;
/** Phrases that say what the gun does to the player's own shield (a held guard), counted as an ask for nothing else. */
const REFLECT_ASK = /\b(?:reflect\w*|deflect\w*|(?:sends?|bounces?|fires?|shoots?|hits?)\s+(?:\w+\s+)?back)\b/i;

/** The regex that asks for unit `u`, or undefined. */
function askOf(u: string): RegExp | undefined {
  return askRe(u);
}

/**
 * Which of `units` the text asks for outright: each typed word (match) asks one unit at most, the units
 * taken in order (the readers put a word's own effect first).
 */
export function askedUnits(units: readonly string[], text: string): Set<string> {
  const t = text.toLowerCase().replace(/['’]/g, '').replace(/-/g, ' ');
  // Each unit's candidate words (as spans); a word stands for one unit at most: a matching of units to words
  // (augmenting paths), so "boomerang" goes to the boomerang flight even though "boom" could be a blast.
  const spans: string[] = [];
  const cands = units.map((u) => {
    const re = askOf(u);
    if (!re) return [] as number[];
    return [...t.matchAll(new RegExp(re.source, 'gi'))].map((m) => {
      const key = `${m.index!}:${m.index! + m[0].length}`;
      let i = spans.indexOf(key);
      if (i < 0) { spans.push(key); i = spans.length - 1; }
      return i;
    });
  });
  const range = (k: string) => k.split(':').map(Number) as [number, number];
  const overlap = (a: number, b: number) => { const [x0, x1] = range(spans[a]!); const [y0, y1] = range(spans[b]!); return x0 < y1 && y0 < x1; };
  const owner: (number | undefined)[] = [];
  const takenBy = (w: number): number | undefined => {
    for (let i = 0; i < owner.length; i++) if (owner[i] !== undefined && owner[i] !== w && overlap(owner[i]!, w)) return i;
    return owner.indexOf(w) >= 0 ? owner.indexOf(w) : undefined;
  };
  const tryUnit = (u: number, seen: Set<number>): boolean => {
    for (const w of cands[u]!) {
      if (seen.has(w)) continue;
      seen.add(w);
      const other = takenBy(w);
      if (other === undefined || (other !== u && tryUnit(other, seen))) {
        // The other unit moved off: take the word.
        if (other !== undefined && owner[other] !== undefined && overlap(owner[other]!, w)) continue;
        owner[u] = w;
        return true;
      }
    }
    return false;
  };
  for (let u = 0; u < units.length; u++) { owner[u] = undefined; tryUnit(u, new Set()); }
  const out = new Set<string>();
  units.forEach((u, i) => { if (owner[i] !== undefined) out.add(u); });
  return out;
}

/**
 * `r` keeping only what traces to a typed word (see the header). `previous` is the gun an edit is read onto.
 * `r` itself when everything traces.
 */
/** The units a weapon class brings by its name ("railgun" pierces), read from the text. */
export function archFlightsIn(text: string): Set<string> {
  return new Set(ARCH_FLIGHTS.filter((a) => a.re.test(text)).flatMap((a) => a.flights.map((f) => `flight:${f}`)));
}

/**
 * The units `r` may carry from what the text named rather than asked: a class's own flights, a signature's
 * whole nature (a landmine, a poop launcher), and a companion the gun calls.
 */
export function namedNature(r: Recipe, text: string): Set<string> {
  const units = unitsOf(r);
  const out = new Set([...archFlightsIn(text)].filter((u) => units.includes(u)));
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
  if (sig && !REFLECT_ASK.test(text)) for (const u of units) if (sigUnits(sig.sig).has(u)) out.add(u);
  if (OWNER_NATURE.test(text)) for (const u of units) if (!u.startsWith('flight:')) out.add(u);
  if (r.look.hold === 'whistle' || r.look.companion) for (const u of units) if (/^summon/.test(u)) out.add(u);
  return out;
}

/** How a readback row says each unit (any of these words names it). */
const UNIT_SAID: Readonly<Record<string, { re: string; say: string }>> = {
  'flight:homing': { re: 'HOMING', say: 'HOMING' },
  'flight:bouncing': { re: 'BOUNC|RICOCHET', say: 'BOUNCES' },
  'flight:piercing': { re: 'PIERC|CUTS THROUGH', say: 'PIERCING' },
  'flight:boomerang': { re: 'BOOMERANG|COMES BACK', say: 'COMES BACK' },
  'flight:orbiting': { re: 'ORBIT|RING OF', say: 'ORBITS YOU' },
  'flight:sticky': { re: 'STICK', say: 'STICKS' },
  'flight:phasing': { re: 'THROUGH WALLS|PHAS', say: 'THROUGH WALLS' },
  'flight:accelerating': { re: 'SPEEDS UP|ACCELERAT', say: 'SPEEDS UP' },
  'flight:airdrop': { re: 'FROM THE SKY|AIRDROP|AIRSTRIKE', say: 'FROM THE SKY' },
  'flight:sliding': { re: 'SLID', say: 'SLIDES' },
  critter: { re: 'CHASES', say: 'LANDS · CHASES' },
  summonPet: { re: 'PET|ALLY', say: 'PET' },
  summonDrone: { re: 'DRONE', say: 'DRONE' },
  explode: { re: 'EXPLO|BLAST', say: 'EXPLODES' },
  ammoRefill: { re: 'AMMO REFILL|NEVER RELOADS|REFILLS', say: 'AMMO REFILL' },
  spawn: { re: 'SPAWN|SPLIT|SHOTS|CHILD|SMALLER', say: 'SPAWNS SHOTS' },
  ricochet: { re: 'RICOCHET|BOUNC|HOPS', say: 'RICOCHET' },
};

/** The regex a readback row names unit `u` by, and the words to say it with. */
export function unitSaid(u: string): { re: RegExp; say: string } {
  const d = UNIT_SAID[u];
  if (d) return { re: new RegExp(d.re), say: d.say };
  const k = u.replace(/^flight:/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
  return { re: new RegExp(k), say: k };
}

/** The regex of the words that ask (or name) unit `u`, if any. */
export function wordsOf(u: string): RegExp | undefined {
  const a = askOf(u);
  return a ? new RegExp(a.source, 'i') : undefined;
}

/** Every flight of `r` that is not straight and not an effect flight (sticky, sliding, from the sky ...), as units. */
export function deliveryUnits(r: Recipe): string[] {
  return r.projectile.flight.filter((f) => f !== 'straight' && !EFFECT_FLIGHTS.has(f)).map((f) => `flight:${f}`);
}

/**
 * The one intrinsic effect the typed things may bring (allow.ts THING), among `units`: the unit of the thing typed
 * first, or undefined. A thing with no single obvious effect brings none.
 */
export function intrinsicUnit(units: readonly string[], text: string): string | undefined {
  const t = withoutNotElement(text.toLowerCase().replace(/['’]/g, '').replace(/-/g, ' '));
  let best: { u: string; at: number } | undefined;
  for (const u of units) {
    const re = THING[u];
    if (!re) continue;
    const m = new RegExp(re.source, 'i').exec(t);
    if (m && (!best || m.index < best.at)) best = { u, at: m.index };
  }
  return best?.u;
}

/** The units a signature brings by its own nature (its rules and its flights). */
export function sigUnits(s: Signature): Set<string> {
  const out = new Set<string>(s.rules().map(unitOf));
  for (const f of s.projectile.flight ?? []) if (f !== 'straight') out.add(`flight:${f}`);
  if (out.has('ricochet')) out.add('flight:bouncing');
  return out;
}

export function traceToWords(r: Recipe, text: string, previous?: Recipe): Recipe {
  if (typeof text !== 'string' || text.trim() === '' || UNDO.test(text)) return r;
  const units = [...unitsOf(r), ...deliveryUnits(r)];
  if (units.length === 0) return r;
  const prev = previous ? normalize(previous) : undefined;
  const had = new Set(prev ? [...unitsOf(prev), ...deliveryUnits(prev)] : []);
  const fresh = units.filter((u) => !had.has(u));
  if (fresh.length === 0) return r;
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
  const archFlights = new Set(ARCH_FLIGHTS.filter((a) => a.re.test(text)).flatMap((a) => a.flights.map((f) => `flight:${f}`)));
  const delivery = (u: string) => u.startsWith('flight:') && !EFFECT_FLIGHTS.has(u.slice(7));
  // The words on the owner's NOT_ASK list (love, party, tower, weather ...) ask nothing (allow.ts).
  const asked = askedUnits(fresh.filter((u) => !delivery(u)), withoutNotAsk(text));
  for (const u of fresh) if (delivery(u) && new RegExp(ASK_DELIVERY[u.slice(7)]?.source ?? '$^', 'i').test(text)) asked.add(u);
  // Words that are two effects at once by name ("fireball": a ball of fire that bursts).
  for (const d of BOTH) if (d.re.test(text)) for (const u of d.units) if (fresh.includes(u)) asked.add(u);
  // A spawn of bomblets is asked by the words that ask for the spawn ("fires smaller bazookas").
  if (fresh.includes('explode') && !asked.has('explode') && r.rules.some((x) => x.effect.kind === 'spawn' && unitOf(x) === 'explode')
    && new RegExp(ASK.spawn!.source, 'i').test(text.toLowerCase())) asked.add('explode');
  const reflect = REFLECT_ASK.test(text);
  const keep = new Set<string>([...had, ...asked, ...[...archFlights].filter((f) => fresh.includes(f))]);
  // A signature (a poop launcher, a landmine) keeps its whole nature beside what was asked, unless the player
  // said what it does instead ("a shield that fires back" reflects; it does not also shove).
  if (sig && !reflect) for (const u of fresh) if (sigUnits(sig.sig).has(u)) keep.add(u);
  // A companion the gun calls (a pet dog, a drone) is the gun itself.
  if (r.look.hold === 'whistle' || r.look.companion) for (const u of fresh) if (/^summon/.test(u)) keep.add(u);
  // The owner's poop launcher glues, leaves a puddle and stinks: its whole nature, always.
  if (OWNER_NATURE.test(text)) for (const u of fresh) if (!u.startsWith('flight:')) keep.add(u);
  // A typed thing keeps its ONE intrinsic effect, and only a thing on the owner's list has one (allow.ts THING):
  // fire burns, a bee stings, a bomb explodes. Anything else a reader made of a word is taken out.
  const own = intrinsicUnit(fresh.filter((u) => !keep.has(u) && !delivery(u)), text);
  // Beside what was asked outright, only an elemental nature stays (an "explosive snake" still bites with venom;
  // "frozen bolts that explode" freeze and explode, they do not also pierce).
  const anyAsked = [...asked].some((u) => !delivery(u)) || reflect;
  if (own && (!anyAsked || (ELEMENTAL.has(own) && ![...asked].some((u) => ELEMENTAL.has(u))))
    && !(sig && !reflect && [...sigUnits(sig.sig)].some((u) => fresh.includes(u)))) keep.add(own);
  // How such a thing arrives (a meteor from the sky, a puck sliding, a sticky bomb sticking) comes beside it.
  for (const u of fresh) if (delivery(u) && !keep.has(u) && intrinsicUnit([u], text)) keep.add(u);
  if (units.every((u) => keep.has(u))) return r;
  const rules = r.rules.filter((x) => x.of === 'arch' || keep.has(unitOf(x)));
  const flight = r.projectile.flight.filter((f) => f === 'straight' || keep.has(`flight:${f}`)
    || (f === 'bouncing' && keep.has('ricochet')) || (f === 'piercing' && r.emitter.kind === 'melee'));
  return { ...r, rules, projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } };
}
