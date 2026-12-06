// Made-up words ("zorblax", "flimflam cannon"): nothing knows them, so the word itself is the
// seed of a weapon of its own. Its hash picks how it fires, how its shots fly, the one thing
// they do and what they look like, so two made-up words almost never make the same gun and the
// same word always makes the same one. Also the descriptor for anything that would otherwise be
// drawn as a letter. Deterministic; no randomness, no clock, no DOM.

import { encodeModel, MODEL_MATERIALS, MODEL_SHAPES } from '../recipe/model';
import type { Emitter, Flight, Projectile, Rule } from '../recipe/schema';
import { fx } from './lexicon';

/** FNV-1a. */
export function seedOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  // A final mix so neighbouring words spread over every pick.
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}

interface Delivery { what: string; emitter: Partial<Emitter>; projectile: Partial<Projectile> }
const DELIVERIES: readonly Delivery[] = [
  { what: 'fires bolts', emitter: { kind: 'single', rate: 4, count: 1, spreadDeg: 1, magazine: 12, reloadS: 1.2 }, projectile: { speed: 55, gravity: 0, lifeS: 2, size: 0.18, damage: 12 } },
  { what: 'scatters shards', emitter: { kind: 'spread', rate: 1.4, count: 5, spreadDeg: 16, magazine: 8, reloadS: 1.6 }, projectile: { speed: 45, gravity: 0, lifeS: 0.9, size: 0.12, damage: 7 } },
  { what: 'fires in bursts', emitter: { kind: 'burst', rate: 2.5, count: 3, spreadDeg: 2, magazine: 24, reloadS: 1.5 }, projectile: { speed: 70, gravity: 0, lifeS: 1.5, size: 0.12, damage: 9 } },
  { what: 'lobs blobs', emitter: { kind: 'thrown', rate: 1.2, count: 1, spreadDeg: 0, magazine: 5, reloadS: 1.6 }, projectile: { speed: 24, gravity: 1, lifeS: 3, size: 0.3, damage: 22 } },
  { what: 'gushes a stream', emitter: { kind: 'stream', rate: 14, count: 1, spreadDeg: 3, magazine: 100, reloadS: 1.8 }, projectile: { speed: 28, gravity: 0.5, lifeS: 1, size: 0.14, damage: 3 } },
  { what: 'charges a big shot', emitter: { kind: 'charge', rate: 1, count: 1, spreadDeg: 0, magazine: 4, reloadS: 1.8, chargeS: 0.9 }, projectile: { speed: 65, gravity: 0, lifeS: 2.5, size: 0.32, damage: 40 } },
  { what: 'rattles out pellets', emitter: { kind: 'single', rate: 9, count: 1, spreadDeg: 5, magazine: 40, reloadS: 1.6 }, projectile: { speed: 60, gravity: 0, lifeS: 1.5, size: 0.1, damage: 5 } },
];
const FLIGHTS: readonly Flight[] = ['straight', 'homing', 'bouncing', 'boomerang', 'sliding', 'piercing', 'accelerating'];
const FLIGHT_WORDS: Readonly<Record<string, string>> = {
  straight: '', homing: 'that seek', bouncing: 'that bounce', boomerang: 'that come back', sliding: 'that skid along the floor',
  piercing: 'that pierce', accelerating: 'that speed up',
};
interface Idea { what: string; rules: () => Rule[] }
const IDEAS: readonly Idea[] = [
  { what: 'freeze', rules: () => [fx('freeze', 'onHit', { power: 0.5 })] },
  { what: 'burn', rules: () => [fx('burn', 'onHit', { power: 0.5 })] },
  { what: 'arc lightning', rules: () => [fx('shock', 'onHit', { power: 0.5, count: 3 })] },
  { what: 'poison', rules: () => [fx('poison', 'onHit', { power: 0.6, durationS: 3 })] },
  { what: 'pull enemies in', rules: () => [fx('pull', 'onHit', { power: 0.6, radius: 4 })] },
  { what: 'knock enemies back', rules: () => [fx('push', 'onHit', { power: 0.6, radius: 2 })] },
  { what: 'glue enemies down', rules: () => [fx('glue', 'onHit', { power: 0.5, radius: 1.5 })] },
  { what: 'blind enemies', rules: () => [fx('blind', 'onHit', { durationS: 3 })] },
  { what: 'ricochet', rules: () => [fx('ricochet', 'onHit')] },
  { what: 'drain life', rules: () => [fx('leech', 'onHit', { power: 0.4 })] },
  { what: 'leave a gas cloud', rules: () => [fx('gasCloud', 'onExpire', { power: 0.4, radius: 2.5, durationS: 3 })] },
  { what: 'leave a slick puddle', rules: () => [fx('puddle', 'onExpire', { power: 0.5, radius: 2.5, durationS: 3 })] },
  { what: 'pop', rules: () => [fx('explode', 'onHit', { power: 0.4, radius: 2.5 }), fx('explode', 'onExpire', { power: 0.4, radius: 2.5 })] },
  { what: 'hatch critters', rules: () => [fx('critter', 'onExpire', { durationS: 4 })] },
  { what: 'charm enemies', rules: () => [fx('charm', 'onHit', { power: 0.4 })] },
  { what: 'scare enemies', rules: () => [fx('fear', 'onHit', { power: 0.5 })] },
  { what: 'slow enemies', rules: () => [fx('slowEnemies', 'onHit', { power: 0.5 })] },
  { what: 'shrink enemies', rules: () => [fx('shrink', 'onHit', { power: 0.5 })] },
  { what: 'split apart', rules: () => [fx('split', 'onHit', { count: 3 })] },
  { what: 'knock enemies over', rules: () => [fx('knockDown', 'onHit', { power: 0.6 })] },
];
/** Shapes a made-up thing may take (creature-like or faceted ones first: they read as "a new thing"). */
const SHAPES = MODEL_SHAPES;
const MATERIALS = MODEL_MATERIALS.filter((m) => m !== 'sound' && m !== 'shadow');

function hsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Two seeded colours, far apart in hue. */
export function seededColours(word: string): [string, string] {
  const h = seedOf(`${word}#c`);
  const hue = h % 360;
  return [hsl(hue, 0.7, 0.55), hsl((hue + 140 + ((h >>> 9) % 80)) % 360, 0.75, 0.5)];
}

/**
 * A model descriptor for something nothing else can draw: a seeded faceted or creature shape in
 * seeded colours (a living one for a word that sounds alive is up to `alive`).
 */
export function seededModel(word: string, alive = false): string {
  const h = seedOf(`${word}#m`);
  const shape = alive ? 'creature' : SHAPES[h % SHAPES.length]!;
  return encodeModel({ shape, material: MATERIALS[(h >>> 8) % MATERIALS.length]!, alive, colours: seededColours(word) });
}

export interface SeededGun {
  emitter: Partial<Emitter>; projectile: Partial<Projectile>; flight: Flight; rules: Rule[]; model: string; colours: [string, string];
  /** "lobs blobs that bounce and glue enemies down". */
  summary: string;
  /** The same without how it fires ("shots that bounce and glue enemies down"), for a gun whose words set that. */
  shotSummary: string;
}

/** The weapon a made-up word seeds. */
export function seededGun(word: string): SeededGun {
  const w = word.toLowerCase();
  const h = seedOf(w);
  const d = DELIVERIES[h % DELIVERIES.length]!;
  const flight = FLIGHTS[(h >>> 4) % FLIGHTS.length]!;
  const idea = IDEAS[(h >>> 8) % IDEAS.length]!;
  const rules = idea.rules().map((r) => ({ ...r, of: 'thing' as const }));
  const fw = FLIGHT_WORDS[flight];
  return {
    emitter: d.emitter, projectile: d.projectile, flight, rules, model: seededModel(w), colours: seededColours(w),
    summary: `${d.what}${fw ? ` ${fw}` : ''} and ${idea.what}`,
    shotSummary: `shots ${fw ? `${fw} and ` : 'that '}${idea.what}`,
  };
}
