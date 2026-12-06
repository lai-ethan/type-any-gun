// Things with a way of working of their own (B7): a hair dryer is a hot gust, an airhorn a sound
// wave, a landmine a laid trap, a garden hose a water stream that pushes. Neither the matcher nor
// the concept engine can work these out from what the thing is made of, so each is written down:
// how it fires (unless the text names a weapon), how its shots fly, what they do, what they look
// like (a model descriptor, never a letter) and the gun's name. concept.ts applies the longest
// signature phrase in a fresh prompt (signed()). Pure data; deterministic.

import { encodeModel } from '../recipe/model';
import type { Emitter, Hold, ImpactKind, Projectile, Rule, TrailKind } from '../recipe/schema';
import { fx } from './lexicon';

export interface Signature {
  /** Phrases, lower case; the longest one in the text wins. */
  phrases: string[];
  /** The gun's name when the text names no weapon ("Hair Dryer"); with a weapon noun the noun's head follows the thing. */
  name: string;
  emitter: Partial<Emitter>;
  projectile: Partial<Projectile>;
  rules: () => Rule[];
  model: { shape: string; material: string; surface?: string; alive?: boolean; colours: [string, string] };
  hold?: Hold; trail?: TrailKind; impact?: ImpactKind;
  /** The renderer's noun key for one shot, when it is not the phrase typed ("meteor shower" → "meteor"). */
  thing?: string;
  /** Name the gun as typed ("Riot Shield", "Tower Shield") rather than with `name`. */
  asTyped?: boolean;
  /** What it does, for the read note ("a hot gust that burns and blows enemies back"). */
  what: string;
}

const STREAM: Partial<Emitter> = { kind: 'stream', rate: 14, count: 1, spreadDeg: 5, magazine: 100, reloadS: 2 };
const TRAP: Partial<Emitter> = { kind: 'single', rate: 1.2, count: 1, spreadDeg: 0, magazine: 3, reloadS: 2, trap: 1 };
const THROWN_TRAP: Partial<Emitter> = { kind: 'thrown', rate: 1, count: 1, spreadDeg: 0, magazine: 3, reloadS: 2, trap: 1 };
const WEATHER: Partial<Projectile> = { flight: ['airdrop'], speed: 30, gravity: 0, lifeS: 2.5 };

export const SIGNATURES: readonly Signature[] = [
  { phrases: ['vomit', 'puke', 'barf', 'throw up', 'projectile vomit', 'vomit gun', 'puke gun'], name: 'Vomit Hose', what: 'a chunky stream that leaves slick puddles',
    emitter: { ...STREAM, rate: 10, spreadDeg: 8 }, projectile: { size: 0.22, gravity: 0.8, speed: 20, lifeS: 0.9, damage: 5 },
    rules: () => [fx('puddle', 'onExpire', { power: 0.5, radius: 2.5, durationS: 4 }), fx('slowEnemies', 'onHit', { power: 0.4, radius: 1.5, durationS: 2 })],
    model: { shape: 'blob', material: 'goo', surface: 'slippery', colours: ['#b8c040', '#8a7a30'] }, hold: 'hose', trail: 'drips', impact: 'splat' },
  { phrases: ['hair dryer', 'hairdryer', 'blow dryer', 'blowdryer', 'heat gun'], name: 'Hair Dryer', what: 'a hot gust that burns and blows enemies back',
    emitter: { kind: 'spread', rate: 6, count: 5, spreadDeg: 22, magazine: 60, reloadS: 1.6 }, projectile: { size: 0.3, speed: 22, lifeS: 0.45, gravity: 0, damage: 3 },
    rules: () => [fx('burn', 'onHit', { power: 0.35, durationS: 2 }), fx('push', 'onHit', { power: 0.4, radius: 1.5 })],
    model: { shape: 'cloud', material: 'gas', colours: ['#ffb070', '#ff6030'] }, hold: 'sprayer', trail: 'smoke', impact: 'puff' },
  { phrases: ['airhorn', 'air horn', 'foghorn', 'fog horn', 'vuvuzela', 'megaphone', 'loudspeaker'], name: 'Airhorn', what: 'a sound wave that scares and shoves enemies',
    emitter: { kind: 'single', rate: 1.2, count: 1, spreadDeg: 0, magazine: 6, reloadS: 1.8 }, projectile: { shape: 'wave', size: 0.5, speed: 30, lifeS: 0.8, gravity: 0, damage: 8 },
    rules: () => [fx('fear', 'onHit', { power: 0.5, durationS: 2 }), fx('push', 'onHit', { power: 0.5, radius: 2 })],
    model: { shape: 'ring', material: 'sound', colours: ['#f0f0ff', '#8080ff'] }, hold: 'megaphone', trail: 'notes', impact: 'ring' },
  // ── Laid traps (Emitter.trap, sim/traps.ts) ──
  // A wire strung across the floor (a line of three posts), unlike a banana peel (one slippery spot).
  { phrases: ['tripwire', 'trip wire', 'tripwires', 'trip wires'], name: 'Tripwire', what: 'a wire strung across the floor that trips enemies who cross it',
    emitter: { ...TRAP, count: 3, spreadDeg: 40 }, projectile: { size: 0.2, speed: 2, damage: 14, lifeS: 10 },
    rules: () => [fx('knockDown', 'onHit', { power: 0.7, radius: 2.5 }), fx('glue', 'onHit', { power: 0.3, radius: 1, durationS: 1 })],
    model: { shape: 'stick', material: 'metal', colours: ['#c0c0c8', '#ff4040'] }, hold: 'hands', impact: 'bonk' },
  { phrases: ['landmine', 'land mine', 'landmines', 'land mines', 'mine layer', 'minelayer'], name: 'Landmine', what: 'a laid mine that blows up under enemies',
    emitter: TRAP, projectile: { size: 0.35, speed: 2, damage: 30, lifeS: 10 },
    rules: () => [fx('explode', 'onHit', { power: 0.8, radius: 3.5 })],
    model: { shape: 'disc', material: 'metal', colours: ['#4a5a30', '#ff3020'] }, hold: 'hands', impact: 'blast' },
  { phrases: ['bear trap', 'bear traps', 'beartrap', 'snare', 'snares', 'jaw trap', 'trap', 'traps', 'trap gun', 'trap layer', 'trap launcher', 'lays traps', 'sets traps'], name: 'Bear Trap', what: 'a laid trap that snaps shut and holds enemies',
    emitter: TRAP, projectile: { size: 0.35, speed: 2, damage: 35, lifeS: 10 },
    rules: () => [fx('glue', 'onHit', { power: 0.8, radius: 1.5, durationS: 3 })],
    model: { shape: 'ring', material: 'metal', surface: 'sharp', colours: ['#707070', '#a04020'] }, hold: 'hands', impact: 'crunch' },
  { phrases: ['proximity mine', 'proximity mines', 'prox mine', 'claymore', 'claymores', 'sticky mine'], name: 'Proximity Mine', what: 'a thrown mine that waits for enemies and blows up',
    emitter: THROWN_TRAP, projectile: { size: 0.3, speed: 14, damage: 28, lifeS: 10, gravity: 1 },
    rules: () => [fx('explode', 'onHit', { power: 0.7, radius: 3 })],
    model: { shape: 'disc', material: 'metal', colours: ['#303030', '#40ff40'] }, hold: 'hands', impact: 'blast' },
  { phrases: ['spike pit', 'spike trap', 'spike pits', 'pit of spikes', 'caltrops', 'caltrop'], name: 'Spike Pit', what: 'a laid bed of spikes that hurts and slows enemies',
    emitter: TRAP, projectile: { size: 0.4, speed: 2, damage: 24, lifeS: 10 },
    rules: () => [fx('slowEnemies', 'onHit', { power: 0.6, radius: 2.5, durationS: 3 })],
    model: { shape: 'slab', material: 'metal', surface: 'spiky', colours: ['#606060', '#b0b0b0'] }, hold: 'hands', impact: 'slice' },
  { phrases: ['banana peel', 'banana peels', 'banana skin', 'banana skins'], name: 'Banana Peel', what: 'a laid peel that sends enemies sliding over',
    emitter: { ...TRAP, magazine: 4 }, projectile: { size: 0.3, speed: 2, damage: 10, lifeS: 10 },
    rules: () => [fx('knockDown', 'onHit', { power: 0.8, radius: 2 }), fx('puddle', 'onExpire', { power: 0.4, radius: 1.5, durationS: 3 })],
    model: { shape: 'blob', material: 'food', surface: 'slippery', colours: ['#ffe040', '#806020'] }, hold: 'hands', impact: 'squish' },
  { phrases: ['lego', 'legos', 'lego brick', 'lego bricks', 'lego trap', 'pile of legos', 'stepping on a lego', 'stepping on legos'], name: 'Lego Trap',
    what: 'bricks laid on the floor that hurt whoever steps on them', emitter: { ...TRAP, count: 3, magazine: 4 }, projectile: { size: 0.15, speed: 2, damage: 16, lifeS: 10 },
    rules: () => [fx('slowEnemies', 'onHit', { power: 0.5, radius: 2, durationS: 2 }), fx('knockDown', 'onHit', { power: 0.4, radius: 1.5 })],
    model: { shape: 'box', material: 'plastic', surface: 'hard', colours: ['#e02020', '#f0d020'] }, hold: 'hands', impact: 'crunch' },
  // ── Creatures and weather ──
  { phrases: ['giant squid', 'kraken', 'squid', 'octopus', 'giant octopus'], name: 'Giant Squid', what: 'ink that blinds, and tentacles that pull enemies in',
    emitter: { kind: 'single', rate: 1.5, count: 1, spreadDeg: 2, magazine: 6, reloadS: 1.8 }, projectile: { size: 0.4, speed: 28, gravity: 0.3, lifeS: 1.6, damage: 14 },
    rules: () => [fx('blind', 'onHit', { durationS: 3 }), fx('pull', 'onHit', { power: 0.6, radius: 4 })],
    model: { shape: 'creature', material: 'flesh', surface: 'slippery', alive: true, colours: ['#c04060', '#201020'] }, hold: 'hands', trail: 'drips', impact: 'splat' },
  { phrases: ['fire extinguisher', 'extinguisher', 'foam spray', 'foam gun'], name: 'Fire Extinguisher', what: 'a foam spray that blinds, slows and puts out fires',
    emitter: { ...STREAM, rate: 12, spreadDeg: 12, magazine: 80 }, projectile: { size: 0.3, speed: 18, gravity: 0.2, lifeS: 0.6, damage: 2 },
    rules: () => [fx('blind', 'onHit', { durationS: 2 }), fx('slowEnemies', 'onHit', { power: 0.5, radius: 2, durationS: 2 })],
    model: { shape: 'cloud', material: 'gas', surface: 'soft', colours: ['#f4f4f4', '#d02020'] }, hold: 'sprayer', trail: 'smoke', impact: 'puff' },
  { phrases: ['garden hose', 'hosepipe', 'hose pipe', 'water hose', 'fire hose', 'pressure washer', 'power washer'], name: 'Garden Hose', what: 'a water stream that pushes enemies and leaves puddles',
    emitter: { ...STREAM, rate: 14, spreadDeg: 3 }, projectile: { size: 0.16, speed: 26, gravity: 0.5, lifeS: 0.9, damage: 3 },
    rules: () => [fx('push', 'onHit', { power: 0.45, radius: 1.5 }), fx('puddle', 'onExpire', { power: 0.4, radius: 2, durationS: 3 })],
    model: { shape: 'drop', material: 'liquid', colours: ['#4090ff', '#c0e0ff'] }, hold: 'hose', trail: 'drips', impact: 'splash' },
  { phrases: ['nerf blaster', 'nerf gun', 'nerf', 'foam darts', 'foam dart', 'dart blaster'], name: 'Nerf Blaster', what: 'foam darts that bonk',
    emitter: { kind: 'single', rate: 3, count: 1, spreadDeg: 2, magazine: 12, reloadS: 1.6 }, projectile: { shape: 'shard', size: 0.1, speed: 35, gravity: 0.4, lifeS: 1.5, damage: 9 },
    rules: () => [fx('push', 'onHit', { power: 0.2, radius: 1 })],
    model: { shape: 'stick', material: 'rubber', surface: 'soft', colours: ['#ff8020', '#2060ff'] }, hold: 'gun', impact: 'bonk' },
  { phrases: ['spider web shooter', 'web shooter', 'web shooters', 'spider web', 'spiderweb', 'webs'], name: 'Web Shooter', what: 'webs that glue enemies down',
    emitter: { kind: 'single', rate: 2.5, count: 1, spreadDeg: 1, magazine: 10, reloadS: 1.4 }, projectile: { size: 0.3, speed: 40, gravity: 0.2, lifeS: 1.5, damage: 6 },
    rules: () => [fx('glue', 'onHit', { power: 0.7, radius: 2, durationS: 3 })],
    model: { shape: 'cloud', material: 'cloth', surface: 'sticky', colours: ['#f0f0f0', '#a0a0a0'] }, hold: 'glove', impact: 'squish' },
  { phrases: ['pigeons', 'pigeon', 'flock of pigeons', 'flock of birds', 'crows', 'seagulls'], name: 'Pigeon Flock', what: 'a flock of birds that hunt enemies down',
    emitter: { kind: 'spread', rate: 1.5, count: 5, spreadDeg: 30, magazine: 6, reloadS: 1.6 }, projectile: { flight: ['homing'], size: 0.2, speed: 22, gravity: 0, lifeS: 3, damage: 6 },
    rules: () => [fx('critter', 'onExpire', { durationS: 4 }), fx('blind', 'onHit', { durationS: 1 })],
    model: { shape: 'creature', material: 'flesh', surface: 'fluffy', alive: true, colours: ['#8a8a9a', '#406040'] }, hold: 'hands', trail: 'feathers', impact: 'poof' },
  { phrases: ['water balloon', 'water balloons', 'water bomb', 'water bombs'], name: 'Water Balloon', what: 'balloons that splash and leave puddles',
    emitter: { kind: 'thrown', rate: 1.4, count: 1, spreadDeg: 2, magazine: 5, reloadS: 1.5 }, projectile: { size: 0.3, speed: 20, gravity: 1, lifeS: 3, damage: 12 },
    rules: () => [fx('push', 'onHit', { power: 0.5, radius: 2.5 }), fx('puddle', 'onExpire', { power: 0.5, radius: 2.5, durationS: 4 })],
    model: { shape: 'ball', material: 'rubber', surface: 'bouncy', colours: ['#40a0ff', '#ff60a0'] }, hold: 'hands', impact: 'splash' },
  { phrases: ['rain', 'rainstorm', 'rain cloud', 'raincloud', 'downpour', 'monsoon'], name: 'Rain Cloud', what: 'many raindrops falling from the sky',
    emitter: { kind: 'spread', rate: 2, count: 10, spreadDeg: 30, magazine: 8, reloadS: 1.6 }, projectile: { ...WEATHER, size: 0.08, damage: 3 },
    rules: () => [fx('puddle', 'onExpire', { power: 0.3, radius: 1.5, durationS: 3 })],
    model: { shape: 'drop', material: 'liquid', colours: ['#6090d0', '#c0d8f0'] }, hold: 'wand', trail: 'drips', impact: 'splash' },
  { phrases: ['blizzard', 'snowstorm', 'snow storm', 'hailstorm', 'hail storm', 'hail'], name: 'Blizzard', what: 'a storm of ice falling on an area, freezing and slowing',
    emitter: { kind: 'spread', rate: 1.2, count: 8, spreadDeg: 30, magazine: 6, reloadS: 1.8 }, projectile: { ...WEATHER, size: 0.14, damage: 4 },
    rules: () => [fx('freeze', 'onHit', { power: 0.4 }), fx('slowEnemies', 'onHit', { power: 0.5, radius: 3, durationS: 3 })],
    model: { shape: 'cloud', material: 'ice', colours: ['#e0f4ff', '#80c0ff'] }, hold: 'wand', trail: 'frost', impact: 'shatter' },
  { phrases: ['earthquake', 'quake', 'tremor', 'seismic'], name: 'Earthquake', what: 'a shockwave along the ground that knocks enemies over',
    emitter: { kind: 'single', rate: 0.8, count: 1, spreadDeg: 0, magazine: 4, reloadS: 2 }, projectile: { flight: ['sliding'], size: 0.6, speed: 18, gravity: 0, lifeS: 1.8, damage: 22 },
    rules: () => [fx('knockDown', 'onHit', { power: 0.7, radius: 4 }), fx('push', 'onHit', { power: 0.5, radius: 4 })],
    model: { shape: 'slab', material: 'stone', surface: 'rough', colours: ['#806040', '#403020'] }, hold: 'hammer', trail: 'dust', impact: 'crunch' },
  { phrases: ['thunderstorm', 'thunder storm', 'lightning storm', 'storm cloud', 'thundercloud', 'thunder cloud', 'weather', 'weather machine', 'storm', 'storms'], name: 'Thunderstorm', what: 'lightning striking an area from the sky',
    emitter: { kind: 'spread', rate: 1, count: 4, spreadDeg: 25, magazine: 6, reloadS: 1.8 }, projectile: { ...WEATHER, size: 0.2, damage: 10 },
    rules: () => [fx('shock', 'onHit', { power: 0.5, count: 3 })],
    model: { shape: 'cloud', material: 'energy', colours: ['#404060', '#ffff60'] }, hold: 'wand', trail: 'spark', impact: 'zap' },
  { phrases: ['meteor shower', 'meteor showers', 'meteor storm', 'meteorite shower', 'meteor rain', 'asteroid shower', 'asteroid storm', 'starfall'],
    name: 'Meteor Shower', thing: 'meteor', what: 'burning rocks raining down on an area from above',
    emitter: { kind: 'spread', rate: 0.8, count: 6, spreadDeg: 30, magazine: 5, reloadS: 2 }, projectile: { ...WEATHER, size: 0.3, damage: 14 },
    rules: () => [fx('explode', 'onHit', { power: 0.4, radius: 2.5 }), fx('burn', 'onHit', { power: 0.3, durationS: 2 })],
    model: { shape: 'ball', material: 'stone', surface: 'rough', colours: ['#603020', '#ff7020'] }, hold: 'wand', trail: 'fire', impact: 'blast' },
  { phrases: ['dragon', 'dragons', 'dragon breath', 'dragons breath', 'fire breath'], name: 'Dragon Breath', what: 'a stream of fire breath',
    emitter: { ...STREAM, rate: 14, spreadDeg: 8 }, projectile: { size: 0.32, speed: 20, gravity: 0, lifeS: 0.6, damage: 4 },
    rules: () => [fx('burn', 'onHit', { power: 0.6, durationS: 3 })],
    model: { shape: 'cloud', material: 'fire', colours: ['#ff6020', '#ffd040'] }, hold: 'teeth', trail: 'fire', impact: 'scorch' },
  // ── Objects ──
  // A shield is held: raised (hold aim or crouch) it blocks hits from the front (Emitter.guard, sim guard.ts);
  // swung, it bashes enemies back (only a shield on its own).
  { phrases: ['shield', 'riot shield', 'tower shield', 'kite shield', 'round shield', 'buckler', 'shield bash', 'captain shield'], name: 'Shield', asTyped: true,
    what: 'a shield held up to block hits, and bashed into enemies to shove them back',
    emitter: { kind: 'melee', rate: 1.2, count: 1, spreadDeg: 50, magazine: 200, reloadS: 0.2, guard: 1, reach: 2.6 }, projectile: { size: 0.5, speed: 30, damage: 18 },
    rules: () => [fx('push', 'onHit', { power: 0.8, radius: 2 })],
    model: { shape: 'disc', material: 'metal', surface: 'hard', colours: ['#8090a0', '#d0d8e0'] }, hold: 'shield', impact: 'bonk' },
  { phrases: ['baseball bat', 'cricket bat', 'cudgel', 'golf club', 'hockey stick'], name: 'Baseball Bat', what: 'a club that knocks enemies flying',
    emitter: { kind: 'melee', rate: 1.6, count: 3, spreadDeg: 60, magazine: 200, reloadS: 0.2, reach: 3 }, projectile: { size: 0.4, speed: 30, damage: 30 },
    rules: () => [fx('push', 'onHit', { power: 0.6, radius: 1.5 }), fx('knockDown', 'onHit', { power: 0.5, radius: 1.5 })],
    model: { shape: 'stick', material: 'wood', colours: ['#c09060', '#603020'] }, hold: 'hammer', impact: 'bonk' },
  { phrases: ['soda can', 'soda cans', 'pop can', 'shaken soda', 'cola can', 'soda'], name: 'Soda Can', what: 'shaken cans that burst into sticky fizz',
    emitter: { kind: 'thrown', rate: 1.5, count: 1, spreadDeg: 2, magazine: 6, reloadS: 1.4 }, projectile: { size: 0.22, speed: 22, gravity: 1, lifeS: 3, damage: 14 },
    rules: () => [fx('explode', 'onHit', { power: 0.3, radius: 2 }), fx('glue', 'onExpire', { power: 0.4, radius: 2, durationS: 2 })],
    model: { shape: 'stick', material: 'metal', colours: ['#d02020', '#f0f0f0'] }, hold: 'hands', impact: 'pop' },
  { phrases: ['stapler', 'staple gun', 'staples', 'staple'], name: 'Stapler', what: 'rapid staples that pin enemies in place',
    emitter: { kind: 'single', rate: 6, count: 1, spreadDeg: 2, magazine: 25, reloadS: 1.4 }, projectile: { shape: 'shard', size: 0.06, speed: 70, lifeS: 1.2, damage: 6 },
    rules: () => [fx('glue', 'onHit', { power: 0.3, radius: 1, durationS: 1 })],
    model: { shape: 'shard', material: 'metal', surface: 'sharp', colours: ['#c0c0c8', '#303030'] }, hold: 'held', impact: 'slice' },
  { phrases: ['fidget spinner', 'fidget spinners'], name: 'Fidget Spinner', what: 'spinners that fly out, ricochet and come back',
    emitter: { kind: 'single', rate: 2, count: 1, spreadDeg: 0, magazine: 6, reloadS: 1.4 }, projectile: { shape: 'disc', flight: ['boomerang'], size: 0.25, speed: 30, lifeS: 2, damage: 12 },
    rules: () => [fx('ricochet', 'onHit')],
    model: { shape: 'disc', material: 'metal', colours: ['#3060e0', '#c0c8d0'] }, hold: 'hands', impact: 'ring' },
  { phrases: ['zombie hand', 'zombie hands', 'zombie arm', 'undead hand', 'zombie'], name: 'Zombie Hand', what: 'a grabbing hand that pulls enemies in and rots them',
    emitter: { kind: 'melee', rate: 1.4, count: 1, spreadDeg: 40, magazine: 200, reloadS: 0.2, lunge: 2 }, projectile: { size: 0.35, speed: 30, damage: 24 },
    rules: () => [fx('pull', 'onHit', { power: 0.5, radius: 3 }), fx('poison', 'onHit', { power: 0.4, durationS: 3 })],
    model: { shape: 'creature', material: 'flesh', surface: 'rough', alive: true, colours: ['#70a050', '#304020'] }, hold: 'hands', impact: 'squish' },
  { phrases: ['spinning top', 'spinning tops', 'beyblade', 'beyblades'], name: 'Spinning Top', what: 'tops that skid along the floor and knock enemies over',
    emitter: { kind: 'single', rate: 1.6, count: 1, spreadDeg: 0, magazine: 6, reloadS: 1.4 }, projectile: { shape: 'disc', flight: ['sliding'], size: 0.3, speed: 22, lifeS: 2.5, damage: 14 },
    rules: () => [fx('knockDown', 'onHit', { power: 0.6, radius: 1.5 })],
    model: { shape: 'cone', material: 'wood', colours: ['#e04040', '#f0c040'] }, hold: 'hands', impact: 'bonk' },
  { phrases: ['sand', 'sandstorm', 'sand storm', 'sand blaster', 'sandblaster', 'pocket sand'], name: 'Sand Blaster', what: 'a blast of sand that blinds and slows',
    emitter: { kind: 'spread', rate: 1.6, count: 7, spreadDeg: 18, magazine: 8, reloadS: 1.5 }, projectile: { size: 0.08, speed: 40, lifeS: 0.5, damage: 4 },
    rules: () => [fx('blind', 'onHit', { durationS: 2 }), fx('slowEnemies', 'onHit', { power: 0.3, radius: 1.5, durationS: 2 })],
    model: { shape: 'cloud', material: 'sand', surface: 'rough', colours: ['#e0c880', '#a08040'] }, hold: 'sprayer', trail: 'dust', impact: 'puff' },
];

const BY_PHRASE: ReadonlyMap<string, Signature> = new Map(SIGNATURES.flatMap((s) => s.phrases.map((p) => [p, s] as const)));
const LONGEST = Math.max(...SIGNATURES.flatMap((s) => s.phrases.map((p) => p.split(' ').length)));

/** The signature whose phrase the words contain (the longest, then the first), with where it is. */
export function signatureIn(words: readonly string[]): { sig: Signature; at: number; len: number } | undefined {
  for (let len = LONGEST; len >= 1; len--) {
    for (let at = 0; at + len <= words.length; at++) {
      const sig = BY_PHRASE.get(words.slice(at, at + len).join(' '));
      // "rain of arrows", "rains down": an airstrike of something (lexicon AIRSTRIKE), not the weather.
      if (sig && len === 1 && /^rains?$/.test(words[at]!) && /^(?:of|down|from)$/.test(words[at + 1] ?? '')) continue;
      // "traps enemies", "a trap made of glue", "banana peel trap": a verb, or the trap of another thing.
      if (sig && len === 1 && /^traps?$/.test(words[at]!) && (at > 0 || words.length > 1)) continue;
      // "shield gun", "shields me", "a pistol with a shield": the shield effect, not a shield held as the weapon.
      // "a shield that burns" is still a shield; "shield gun", "shields me", "pistol that shields" are not.
      if (sig && sig.name === 'Shield' && (!/^(?:that|which|with|and)?$/.test(words[at + len] ?? '')
        || words.slice(0, at).some((w) => /^(?:me|my|i|gun|pistol|rifle|shotgun|smg|when|while|that|on|every|with|drop|drops|dropping|enemies|they|it|get|gets|give|gives|spawn|spawns|pickup|pickups|add|adds)$/.test(w)))) continue;
      if (sig) return { sig, at, len };
    }
  }
  return undefined;
}

/** The signature's model descriptor. */
export function signatureModel(s: Signature): string {
  return encodeModel(s.model);
}
