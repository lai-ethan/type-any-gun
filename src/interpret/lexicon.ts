// Phrase → part tables for the matcher: weapon nouns (archetypes), the phrase
// lexicon, and the noun → emoji glyph table. Pure data: no three.js, no DOM.
//
// Phrase syntax: lower-case words separated by single spaces, as the matcher's
// tokenizer produces them (no apostrophes or hyphens). The last word also matches
// its plural ("s", "es", "y" → "ies"). A last word ending in "*" matches any word
// starting with what comes before the "*".
//
// How the matcher reads an entry's numbers (see matcher.ts, mergeStat):
// - emitter/projectile numbers are relative to STARTER: the gun's current value is
//   multiplied by (entry value / STARTER value). "huge" (size 0.6 vs 0.15) makes any
//   gun's shots four times bigger.
// - A number is set outright when STARTER's value is 0, when it is `count`, or when
//   it sits on a LIMITS bound (damage 100, magazine 200, kick 0 or 1).
// - `emitter.kind` in a LEXICON entry is only used when no weapon noun was found.
// - Rule triggers are defaults: a condition in the same clause replaces them, except
//   for entries with `keepTriggers` (things that are shot: a bomb goes off when it
//   lands whatever clause it is in).
// ARCHETYPES are different: their values are set outright on STARTER.
//
// Explosives use onHit + onExpire pairs (boom, impact): the sim fires onExpire when a
// shot ends on a wall, on the floor or at the end of its life, so a bomb goes off
// whatever it touches.

import { EFFECTS } from '../recipe/parts';
import type { RecipeEdit } from '../recipe/edit';
import {
  STARTER, normalize, type Effect, type EffectKind, type Emitter, type Look, type Projectile, type Recipe, type Rule, type Trigger,
} from '../recipe/schema';

/**
 * `name`: the word the namer uses for this part when the typed phrase does not read
 * as a modifier ("never needs to reload" → "Bottomless"). See matcher.ts, shortName.
 * `keepTriggers`: a condition in the clause does not move this entry's rules to its
 * trigger (see the note above).
 */
export interface LexiconEntry {
  phrases: string[]; apply: RecipeEdit; name?: string; keepTriggers?: boolean;
  /**
   * A firing mode ("charged", "burst fire"): its emitter kind applies even over a
   * weapon noun's ("charged pistol" charges). Other entries' kinds only apply when
   * the text names no weapon.
   */
  mode?: boolean;
  /** A count word ("double", "triple"): on a gun that already fires several shots at once it multiplies the count. */
  multiply?: boolean;
  /**
   * Fire-rate factor (relative, raised to the hit's intensity) a damage word trades for its damage when
   * no condition holds it: "way stronger" hits much harder per shot and fires a little slower, so that
   * after the budget fit each shot still lands far harder (fitting cuts damage first).
   */
  trade?: number;
  /** Emitter values the gun ends with at least ("full auto" fires at least 8 a second, whatever the noun). */
  atLeast?: { rate?: number };
  /**
   * For a thing that is shot (payload): the gun's noun when the text names no weapon,
   * no child and no shot object ("mines" → "Minelayer"). A `*` stands for the typed
   * phrase in the singular ("c4" → "C4 Launcher"). See name.ts, shortName.
   */
  noun?: string;
  /**
   * A thing the concept engine (concepts/) also reads, from what it is made of (concept.ts):
   * 'replace': its words are left to the concept engine, and this entry is the reading without it;
   * 'merge': this entry still applies, and the concept engine adds what the thing is on top.
   */
  concept?: 'replace' | 'merge';
  /** A weapon noun's class (Recipe.cls, balance/classes.ts). */
  cls?: string;
}

type EffectFields = Partial<Pick<Effect, 'power' | 'radius' | 'durationS' | 'count'>>;

/** A rule with the effect's catalogue defaults filled in. */
export function fx(kind: EffectKind, trigger: Trigger = 'onHit', e: EffectFields = {}): Rule {
  return {
    trigger,
    effect: { kind, power: 0.5, radius: 3, durationS: 2, count: 1, ...EFFECTS[kind].defaults, ...e },
    everyS: 1,
  };
}

/** The effect on onHit and on onExpire: whatever the shot touches, and at the end of its life. */
function impact(kind: EffectKind, e: EffectFields = {}): Rule[] {
  return [fx(kind, 'onHit', e), fx(kind, 'onExpire', e)];
}

/** Explodes on an enemy, a wall, the floor and at the end of its life. */
function boom(power: number, radius: number): Rule[] {
  return impact('explode', { power, radius });
}

/** A spawned child: one kind of shot, fired one at a time within `spreadDeg`, with its own rules. */
function child(name: string, emitter: Partial<Emitter>, projectile: Partial<Projectile>, rules: Rule[], look: Partial<Look> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, kind: 'single', count: 1, spreadDeg: 0, ...emitter },
    projectile: { ...STARTER.projectile, ...projectile },
    rules,
    look: { ...STARTER.look, ...look, name },
  });
}

/** Releases `count` of child `c` on onHit and on onExpire. */
function release(c: Recipe, count: number): Rule[] {
  return impact('spawn', { count }).map((r) => ({ ...r, effect: { ...r.effect, child: c } }));
}

/** A thing that is shot (a bomb, a mine): its rules keep their triggers under a condition. */
function payload(phrases: string[], apply: RecipeEdit, noun?: string): LexiconEntry {
  return { phrases, apply, keepTriggers: true, ...(noun ? { noun } : {}) };
}

/** An entry that adds one effect rule (plus any other changes). */
function on(phrases: string[], kind: EffectKind, trigger: Trigger = 'onHit', e: EffectFields = {}, more: RecipeEdit = {}): LexiconEntry {
  return { phrases, apply: { ...more, addRules: [fx(kind, trigger, e), ...(more.addRules ?? [])] } };
}

function emitter(phrases: string[], e: Partial<Emitter>, more: RecipeEdit = {}, name?: string): LexiconEntry {
  return { phrases, apply: { ...more, emitter: e }, ...(name ? { name } : {}) };
}

function projectile(phrases: string[], p: Partial<Projectile>, more: RecipeEdit = {}): LexiconEntry {
  return { phrases, apply: { ...more, projectile: p } };
}

function look(phrases: string[], l: Partial<Look>, more: RecipeEdit = {}): LexiconEntry {
  return { phrases, apply: { ...more, look: l } };
}

/** The entry with the word the namer uses for it (see LexiconEntry.name). */
/** Thing nouns the concept engine reads as well (LexiconEntry.concept 'merge'). */
function things(entries: LexiconEntry[]): LexiconEntry[] {
  return entries.map((e) => ({ ...e, concept: e.concept ?? 'merge' }));
}

function named(name: string, entry: LexiconEntry): LexiconEntry {
  return { ...entry, name };
}

function colours(primary: string, secondary: string): Partial<Look> {
  return { primary, secondary };
}

const FIRE = colours('#ff6a1a', '#ffd23f');
const ICE = colours('#9be7ff', '#e8fbff');
const LIGHTNING = colours('#fff35c', '#7ad7ff');
const POISON = colours('#5bd94a', '#2a6b1f');
const ACID = colours('#c6ff1a', '#5a7a00');
const DARK = colours('#3b1f5c', '#a64dff');
const HOLY = colours('#fff1b0', '#ffd23f');
const WATER = colours('#2f8cff', '#b8e0ff');
const BLOOD = colours('#a3001b', '#ff4d6d');
const GOLD = colours('#ffc83d', '#8a5a00');
const STEEL = colours('#d9d9d9', '#8a8a8a');
const EXPLOSIVE: Partial<Look> = { sound: 'boom', recoil: 'heavy' };

/**
 * Beam shots live at most 0.15 s in the sim (BEAM_LIFE_S), so a beam reaches
 * speed × 0.15 m: 90 gives 13.5 m, past the 12 m a beam must reach.
 */
const BEAM_SPEED = 90;

/** Small bombs a cluster bomb scatters; each goes off on whatever it touches. */
const BOMBLET = child('Bomblet', { kind: 'thrown', spreadDeg: 60 },
  { shape: 'sphere', size: 0.18, speed: 9, gravity: 1, lifeS: 2, damage: 6 }, boom(0.35, 2.5),
  { sound: 'boom', primary: '#3a3a3a', secondary: '#ff5a1a' });
/** Chicks that hatch from an egg and peck at the nearest enemy. */
const CHICK = child('Chick', { spreadDeg: 40 },
  { shape: 'glyph', glyph: '🐥', size: 0.15, speed: 15, lifeS: 2, damage: 5, flight: ['homing'] }, [],
  { primary: '#ffe14d', secondary: '#ff9a1f', sound: 'chime' });

/** Weapon nouns. The first one in the text sets the gun's base, on top of STARTER. */
export const ARCHETYPES: LexiconEntry[] = [
  { phrases: ['pistol', 'handgun', 'glock', 'sidearm', 'derringer', 'peashooter'],
    apply: { emitter: { kind: 'single' }, look: { body: 'pistol', sound: 'pew', recoil: 'snap' } } },
  // A revolver holds six, hits harder than a pistol and fires a little slower.
  { phrases: ['revolver', 'six shooter', 'sixshooter', 'six gun', 'colt revolver'],
    apply: { emitter: { kind: 'single', rate: 2.5, magazine: 6, reloadS: 1.6, kick: 0.5 }, projectile: { damage: 20, speed: 70 },
      look: { body: 'pistol', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['magnum', 'hand cannon', 'desert eagle'],
    apply: { emitter: { kind: 'single', rate: 2, magazine: 6, kick: 0.7 }, projectile: { damage: 30, speed: 80 },
      look: { body: 'pistol', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['shotgun', 'scattergun', 'blunderbuss', 'boomstick'],
    apply: { emitter: { kind: 'spread', rate: 1.2, count: 8, spreadDeg: 25, magazine: 6, reloadS: 1.8, kick: 0.7 },
      projectile: { size: 0.1, damage: 8, speed: 50, lifeS: 0.8 }, look: { body: 'wide', sound: 'thump', recoil: 'heavy' } } },
  // Two shells, both barrels fired fast, then a reload.
  { phrases: ['double barrel', 'double barrel shotgun', 'double barreled shotgun', 'double barrelled shotgun', 'sawed off',
    'sawed off shotgun', 'sawn off', 'sawn off shotgun', 'coach gun'],
  apply: { emitter: { kind: 'spread', rate: 2, count: 10, spreadDeg: 28, magazine: 2, reloadS: 1.6, kick: 0.85 },
    projectile: { size: 0.1, damage: 9, speed: 50, lifeS: 0.7 }, look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  // A pump is racked between shots: slower, heavier pulls than a plain shotgun.
  { phrases: ['pump shotgun', 'pump action', 'pump action shotgun', 'riot shotgun'],
    apply: { emitter: { kind: 'spread', rate: 0.9, count: 8, spreadDeg: 22, magazine: 6, reloadS: 2.2, kick: 0.85 },
      projectile: { size: 0.1, damage: 10, speed: 50, lifeS: 0.8 }, look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  // One strong round, then the bolt is worked (a magazine of one: the reload is the bolt).
  { phrases: ['bolt action', 'bolt action rifle', 'bolt action sniper', 'bolt rifle', 'hunting rifle'],
    apply: { emitter: { kind: 'single', rate: 0.9, count: 1, spreadDeg: 0, magazine: 1, reloadS: 1.1, kick: 0.8 },
      projectile: { size: 0.08, damage: 50, speed: 110, lifeS: 3 }, look: { body: 'long', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['sniper', 'sniper rifle', 'marksman rifle', 'long rifle', 'musket', 'flintlock'],
    apply: { emitter: { kind: 'single', rate: 0.8, magazine: 5, reloadS: 2.2, kick: 0.8 },
      projectile: { size: 0.08, damage: 60, speed: 120, lifeS: 3 }, look: { body: 'long', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['minigun', 'gatling', 'gatling gun', 'chaingun', 'chain gun', 'machine gun', 'machinegun', 'lmg'],
    apply: { emitter: { kind: 'single', rate: 15, magazine: 150, reloadS: 3, spreadDeg: 6, kick: 0.15 },
      projectile: { size: 0.1, damage: 5, speed: 70 }, look: { body: 'blocky', sound: 'whir', recoil: 'snap' } } },
  { phrases: ['smg', 'uzi', 'submachine gun', 'sub machine gun', 'tommy gun', 'machine pistol'],
    apply: { emitter: { kind: 'single', rate: 11, magazine: 35, reloadS: 1.4, spreadDeg: 4, kick: 0.2 },
      projectile: { size: 0.1, damage: 6 }, look: { body: 'pistol', sound: 'pew', recoil: 'snap' } } },
  // An assault rifle is full auto.
  { phrases: ['assault rifle', 'ak47', 'ak', 'm16', 'ar15', 'kalashnikov', 'automatic rifle', 'auto rifle'],
    apply: { emitter: { kind: 'single', rate: 9, count: 1, spreadDeg: 3, magazine: 30, reloadS: 1.8, kick: 0.3 },
      projectile: { size: 0.1, damage: 8, speed: 85 }, look: { body: 'long', sound: 'pew', recoil: 'snap' } } },
  { phrases: ['rifle', 'carbine', 'battle rifle', 'burst rifle'],
    apply: { emitter: { kind: 'burst', rate: 2.5, count: 3, magazine: 30, reloadS: 1.6, kick: 0.35 },
      projectile: { size: 0.1, damage: 10, speed: 85 }, look: { body: 'long', sound: 'pew', recoil: 'snap' } } },
  { phrases: ['grenade', 'hand grenade', 'frag grenade', 'grenade belt'],
    apply: { emitter: { kind: 'thrown', rate: 1, magazine: 4, reloadS: 2 },
      projectile: { size: 0.3, damage: 20, speed: 22, gravity: 1, lifeS: 3 },
      addRules: boom(0.6, 4), look: { body: 'orb', sound: 'boom', recoil: 'float' } } },
  { phrases: ['grenade launcher', 'mortar', 'noob tube'],
    apply: { emitter: { kind: 'thrown', rate: 1, magazine: 4, reloadS: 2, kick: 0.5 },
      projectile: { size: 0.3, damage: 20, speed: 28, gravity: 1, lifeS: 2.5 },
      addRules: boom(0.6, 3.5), look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  // A launcher of nothing in particular lobs big shots; what it launches ("bomb launcher") adds the rest.
  // Its size and speed stay near STARTER's, as what it launches scales them.
  { phrases: ['launcher'],
    apply: { emitter: { kind: 'thrown', rate: 1, magazine: 4, reloadS: 2, kick: 0.5 },
      projectile: { size: 0.25, damage: 20, speed: 45, gravity: 1, lifeS: 2.5 }, look: { body: 'wide', sound: 'thump', recoil: 'heavy' } } },
  { phrases: ['rocket launcher', 'bazooka', 'rpg'],
    apply: { emitter: { kind: 'single', rate: 0.8, magazine: 3, reloadS: 2.5, kick: 0.6 },
      projectile: { size: 0.35, damage: 25, speed: 45, lifeS: 3 },
      addRules: boom(0.7, 4), look: { body: 'long', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['missile launcher', 'missile pod', 'javelin launcher'],
    apply: { emitter: { kind: 'single', rate: 0.8, magazine: 4, reloadS: 2.5, kick: 0.6 },
      projectile: { size: 0.35, damage: 25, speed: 45, lifeS: 3, flight: ['homing'] },
      addRules: boom(0.6, 3.5), look: { body: 'long', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['laser', 'laser gun', 'laser beam', 'ray gun', 'raygun', 'phaser', 'blaster'],
    apply: { emitter: { kind: 'beam', rate: 10, magazine: 100, reloadS: 2, kick: 0 },
      projectile: { size: 0.08, damage: 4, speed: 120, lifeS: 1 }, look: { body: 'long', sound: 'zap', recoil: 'none' } } },
  { phrases: ['bow', 'crossbow', 'longbow', 'compound bow', 'recurve bow'],
    apply: { emitter: { kind: 'charge', chargeS: 0.6, rate: 4, magazine: 1, reloadS: 0.3, kick: 0.1 },
      projectile: { shape: 'shard', size: 0.1, damage: 35, speed: 70, gravity: 0.3, lifeS: 3, flight: ['straight'] },
      look: { body: 'long', sound: 'thump', recoil: 'float' } } },
  // Rail and gauss guns charge up, then fire one piercing slug (after the bow, so a tagged
  // 'charge' emitter with no noun still borrows the bow's numbers: see tags.ts).
  { phrases: ['railgun', 'rail gun', 'gauss rifle', 'gauss gun', 'gauss cannon', 'gauss', 'coilgun', 'coil gun', 'mass driver'],
    apply: { emitter: { kind: 'charge', chargeS: 1, rate: 0.7, magazine: 4, reloadS: 2.5, kick: 0.6 },
      projectile: { size: 0.1, damage: 55, speed: 120, lifeS: 3, flight: ['piercing'] }, look: { body: 'long', sound: 'zap', recoil: 'heavy' } } },
  // Flak: a short spread of shells that burst in the air or on whatever they touch.
  { phrases: ['flak cannon', 'flak gun', 'flak launcher', 'flak'],
    apply: { emitter: { kind: 'spread', rate: 1, count: 6, spreadDeg: 14, magazine: 4, reloadS: 2, kick: 0.7 },
      projectile: { size: 0.2, damage: 8, speed: 45, lifeS: 0.6 }, addRules: boom(0.35, 2.5),
      look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  // A cannon is a heavy ball, not a wind-up: "charged cannon" says the charge.
  { phrases: ['cannon', 'artillery', 'howitzer'],
    apply: { emitter: { kind: 'single', chargeS: 0, rate: 0.8, magazine: 3, reloadS: 2, kick: 0.9 },
      projectile: { size: 0.5, damage: 50, speed: 40, gravity: 0.4, lifeS: 3 }, look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['cannonball', 'cannon ball'],
    apply: { emitter: { kind: 'single', chargeS: 0, rate: 0.8, magazine: 3, reloadS: 2, kick: 0.9 },
      projectile: { size: 0.5, damage: 40, speed: 40, gravity: 0.4, lifeS: 3 }, addRules: boom(0.5, 3),
      look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  // A held stream of fire, not a shotgun of embers.
  { phrases: ['flamethrower', 'flame thrower', 'flamer'],
    apply: { emitter: { kind: 'stream', rate: 14, count: 1, spreadDeg: 4, magazine: 100, reloadS: 2.2, kick: 0.05 },
      projectile: { size: 0.3, damage: 4, speed: 18, gravity: 0.05, lifeS: 0.6 }, addRules: [fx('burn', 'onHit', { power: 0.5 })],
      look: { body: 'blocky', sound: 'whir', recoil: 'none', ...FIRE } } },
  { phrases: ['water gun', 'squirt gun', 'super soaker', 'water pistol'],
    apply: { emitter: { kind: 'beam', rate: 10, magazine: 80, kick: 0 }, projectile: { damage: 1, speed: 90, lifeS: 0.8 },
      addRules: [fx('push', 'onHit', { power: 0.3, radius: 1 })], look: { body: 'blocky', sound: 'whir', recoil: 'none', ...WATER } } },
  { phrases: ['slingshot', 'catapult', 'trebuchet'],
    apply: { emitter: { kind: 'thrown', rate: 1.5, magazine: 10 }, projectile: { size: 0.2, damage: 14, speed: 30, gravity: 0.8 },
      look: { body: 'pistol', sound: 'thump', recoil: 'float' } } },
  { phrases: ['wand', 'staff', 'magic staff', 'scepter', 'sceptre', 'spellbook'],
    apply: { emitter: { kind: 'single', rate: 3, kick: 0.05 }, projectile: { size: 0.2, speed: 40 },
      look: { body: 'orb', sound: 'chime', recoil: 'float' } } },
  { phrases: ['nail gun', 'nailgun', 'staple gun', 'dart gun', 'needle gun', 'needler', 'blowgun', 'blow gun', 'blowpipe', 'dart blower'],
    apply: { emitter: { kind: 'single', rate: 8, magazine: 50, kick: 0.1 }, projectile: { shape: 'shard', size: 0.06, damage: 6, speed: 80, flight: ['piercing'] },
      look: { body: 'blocky', sound: 'pew', recoil: 'snap' } } },
  { phrases: ['harpoon', 'harpoon gun', 'speargun', 'spear gun', 'grappling gun'],
    apply: { emitter: { kind: 'charge', chargeS: 0.5, rate: 1, magazine: 1, reloadS: 1 },
      projectile: { shape: 'shard', size: 0.15, damage: 25, speed: 50, gravity: 0.2 },
      addRules: [fx('pull', 'onHit', { power: 0.6, radius: 2 })], look: { body: 'long', sound: 'thump', recoil: 'heavy' } } },
  { phrases: ['shuriken', 'throwing stars', 'throwing star', 'ninja stars', 'ninja star', 'throwing knives', 'kunai'],
    apply: { emitter: { kind: 'thrown', rate: 3, count: 3, spreadDeg: 15, magazine: 12 },
      projectile: { shape: 'disc', size: 0.12, damage: 12, speed: 45, gravity: 0.1, flight: ['piercing'] },
      look: { body: 'pistol', sound: 'whir', recoil: 'none', ...STEEL } } },
];

/** Each weapon noun's class, by its first phrase (balance/classes.ts keeps the gun inside it). */
const CLASSES: Readonly<Record<string, string>> = {
  pistol: 'pistol', revolver: 'pistol', magnum: 'magnum', shotgun: 'shotgun', 'double barrel': 'shotgun', 'pump shotgun': 'shotgun',
  'bolt action': 'sniper', 'assault rifle': 'rifle', sniper: 'sniper', minigun: 'minigun', smg: 'smg', rifle: 'rifle',
  grenade: 'grenade', 'grenade launcher': 'launcher', launcher: 'launcher', 'rocket launcher': 'launcher', 'missile launcher': 'launcher',
  laser: 'laser', bow: 'bow', railgun: 'railgun', 'flak cannon': 'flak', cannon: 'cannon', cannonball: 'cannon',
  flamethrower: 'flamethrower', 'water gun': 'water', 'nail gun': 'nailgun', harpoon: 'harpoon',
};
for (const a of ARCHETYPES) { const c = CLASSES[a.phrases[0]!]; if (c) a.cls = c; }

/** Words that make a prompt "about a gun" without naming an archetype. */
export const GUN_WORDS: readonly string[] = ['gun', 'weapon', 'firearm', 'gat', 'shooter', 'boomstick'];

/**
 * Orbit words. The sim's orbiting shots circle the player at 2.5 m and never reach
 * anything further, so the gun's own shots still fly outward and each one releases
 * an orbiting satellite: the matcher fills in the child (half the shot, orbiting).
 */
export const ORBIT: LexiconEntry = {
  ...on(['orbit', 'orbits', 'orbiting', 'circle', 'circles', 'circling', 'satellite', 'satellites',
    'spin around', 'spins around', 'spinning around', 'revolve', 'revolves', 'revolving', 'halo', 'planet', 'planets',
    'solar system'], 'spawn', 'onFire', { count: 1 }),
  name: 'Orbiting',
};

/**
 * Airstrike words. Each shot marks a point: whatever it hits or lands on calls down
 * AIRSTRIKE_SHELLS strikes that fall from the sky onto it and explode. The matcher fills
 * in the child (the gun's own shot, falling, with airdrop flight and a blast).
 */
export const AIRSTRIKE: LexiconEntry = {
  phrases: ['airstrike', 'airstrikes', 'air strike', 'air strikes', 'air raid', 'orbital', 'orbital strike', 'orbital bombardment',
    'artillery strike', 'artillery barrage', 'mortar strike', 'bombing run', 'carpet bombing', 'from the sky', 'from above',
    'out of the sky', 'call down', 'calls down', 'call in', 'calls in', 'rain down', 'rains down', 'raining down', 'rain of',
    'rains from the sky', 'sky laser', 'ion cannon', 'satellite strike', 'satellite laser', 'death from above', 'meteor shower',
    'strike from above', 'dropped from the sky', 'drops from the sky', 'drop from the sky', 'falling from the sky', 'falls from the sky',
    'fall from the sky', 'rain from the sky', 'raining from the sky', 'dropped from above', 'falling from above', 'falls from above'],
  apply: { addRules: impact('spawn', { count: 3 }) },
  keepTriggers: true,
  name: 'Orbital',
};
/**
 * Stands for the matcher's desperation phrases ("faster the lower my health"), which it
 * reads with a pattern rather than phrases: it names the gun ("Desperate Pistol").
 */
export const DESPERATE: LexiconEntry = { phrases: [], apply: { emitter: {} }, name: 'Desperate' };

/**
 * Through walls and cover: phasing. The matcher reads "pierces walls", "goes through walls"
 * and "through walls and enemies" with a pattern before these phrases (matcher.ts, WALLS_RE),
 * and names the gun with this entry ("Phase Railgun").
 */
export const WALLS: LexiconEntry = {
  ...projectile(['through walls', 'through the walls', 'through a wall', 'through the wall', 'through cover', 'through solid',
    'through obstacles', 'through objects', 'ghost bullets', 'ghost shots', 'phasing', 'phase', 'phases', 'phase through',
    'noclip', 'wallbang', 'wallbangs', 'wall piercing', 'intangible',
    'ethereal'], { flight: ['phasing'] }),
  name: 'Phase',
};

/** Strikes one airstrike calls down. */
export const AIRSTRIKE_SHELLS = 3;

/** The parts lexicon. Order matters only between phrases of equal length. */
export const LEXICON: LexiconEntry[] = [
  // ── Fire and heat ──────────────────────────────────────────────────────────
  on(['fire', 'fiery', 'flame', 'flaming', 'burn', 'burning', 'burns', 'blaze', 'blazing', 'incendiary', 'scorch', 'scorching',
    'scalding', 'searing', 'pyro', 'hot', 'red hot', 'ignite', 'ignites', 'on fire', 'sets enemies on fire', 'set on fire'], 'burn', 'onHit', {}, { look: FIRE }),
  on(['inferno', 'hellfire', 'firestorm', 'wildfire'], 'burn', 'onHit', { power: 1 }, { look: FIRE }),
  // Lava's one effect is the burning pool it leaves (frame.ts names the area 'lava'; hazards.ts draws it).
  on(['lava', 'magma', 'molten', 'volcano', 'volcanic'], 'zone', 'onHit', { power: 0.6, radius: 2.5, durationS: 3 }, { look: FIRE }),
  on(['napalm', 'fire trail', 'burning ground', 'fire on the ground', 'leaves fire', 'leave fire', 'leaves fire behind', 'floor is lava',
    'the floor is lava'], 'zone', 'onHit', { power: 0.5, radius: 3, durationS: 4 }, { look: FIRE }),
  { phrases: ['fireball', 'fire ball'], apply: { look: FIRE, projectile: { size: 0.3, shape: 'sphere' },
    addRules: boom(0.4, 2.5) }, keepTriggers: true },
  // A big slow falling rock that goes off where it lands.
  payload(['meteor', 'meteorite', 'asteroid', 'comet', 'shooting star', 'falling star', 'meteor strike'], {
    projectile: { shape: 'sphere', size: 0.6, speed: 30, gravity: 0.6, lifeS: 4 },
    addRules: boom(0.7, 4), look: { ...FIRE, ...EXPLOSIVE } }),
  // A thrown bottle that leaves fire wherever it breaks.
  payload(['molotov', 'molotov cocktail', 'firebomb', 'fire bomb', 'incendiary grenade', 'napalm bomb', 'petrol bomb'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.3, speed: 20, gravity: 1, lifeS: 3 },
    addRules: impact('zone', { power: 0.5, radius: 3, durationS: 4 }),
    look: { ...FIRE, sound: 'thump' } }, '* Lobber'),
  on(['dragon', 'dragons breath', 'dragon breath'], 'burn', 'onHit', { power: 0.8 },
    { look: FIRE, emitter: { count: 5, spreadDeg: 20 } }),
  on(['solar', 'sun', 'sunlight', 'sunbeam', 'holy', 'divine', 'radiant', 'angelic', 'heavenly', 'smite'], 'burn', 'onHit', { power: 0.4 },
    { look: { ...HOLY, sound: 'chime' } }),
  on(['ember', 'embers', 'cinder', 'cinders', 'smoldering', 'smouldering', 'sizzle', 'sizzling', 'toasty', 'warm'], 'burn', 'onHit',
    { power: 0.3 }, { look: FIRE }),
  on(['holy water', 'holy water pistol', 'holy water gun', 'blessed', 'sacred', 'saint', 'angel'], 'heal', 'onHit', { power: 0.3 }, { look: { ...HOLY, sound: 'chime' } }),
  on(['plasma', 'energy', 'photon'], 'burn', 'onHit', { power: 0.3 }, { look: { primary: '#3df2ff', secondary: '#c08bff', sound: 'zap' } }),

  // ── Ice and cold ───────────────────────────────────────────────────────────
  on(['ice', 'icy', 'frost', 'frozen', 'freeze', 'freezes', 'freezing', 'cold', 'chill', 'chilly', 'glacier', 'glacial', 'cryo',
    'arctic', 'snow', 'snowy', 'winter', 'frostbite', 'subzero', 'sub zero'], 'freeze', 'onHit', {}, { look: ICE }),
  on(['blizzard', 'deep freeze', 'permafrost', 'absolute zero', 'flash freeze'], 'freeze', 'onHit', { power: 1, durationS: 4 }, { look: ICE }),
  on(['chilling', 'chilled', 'frosted', 'iceberg', 'polar', 'yeti', 'tundra', 'frosty breath'], 'freeze', 'onHit',
    { power: 0.3, durationS: 1 }, { look: ICE }),
  on(['icicle', 'ice shard', 'ice spike', 'frost shard'], 'freeze', 'onHit', {}, { look: ICE, projectile: { shape: 'shard' } }),
  on(['snowball', 'snow ball'], 'freeze', 'onHit', { power: 0.3 }, { look: colours('#ffffff', '#cfefff'), projectile: { shape: 'sphere', size: 0.25 } }),
  on(['freeze ray', 'ice beam', 'frost beam', 'cryo beam'], 'freeze', 'onHit', {}, { look: ICE, emitter: { kind: 'beam', rate: 10 },
    projectile: { speed: BEAM_SPEED } }),

  // ── Lightning ──────────────────────────────────────────────────────────────
  on(['lightning', 'thunder', 'electric', 'electricity', 'electrified', 'electrocute', 'electrocutes', 'shock', 'shocks',
    'shocking', 'zap', 'zaps', 'zapping', 'tesla', 'volt', 'volts', 'voltage', 'static', 'spark', 'sparky', 'sparking',
    'thunderbolt', 'lightning bolt', 'storm', 'stormy', 'thunderstorm', 'jolt'], 'shock', 'onHit', {}, { look: { ...LIGHTNING, sound: 'zap' } }),
  on(['chain lightning', 'arc lightning', 'forked lightning', 'chains between enemies'], 'shock', 'onHit', { power: 0.8, count: 5 },
    { look: { ...LIGHTNING, sound: 'zap' } }),
  on(['emp', 'electromagnetic', 'overload'], 'shock', 'onHit', { power: 0.6, radius: 6 },
    { look: { ...LIGHTNING, sound: 'zap' } }),
  on(['taser', 'stun gun', 'shock baton'], 'shock', 'onHit', { power: 0.3 },
    { look: { ...LIGHTNING, sound: 'zap' } }),

  // ── Poison, acid, gas ──────────────────────────────────────────────────────
  on(['poison', 'poisonous', 'poisoned', 'poisoning', 'toxic', 'toxin', 'toxins', 'venom', 'venomous', 'snake venom', 'deadly nightshade',
    'poision', 'posion'], 'poison', 'onHit',
    { power: 0.6, durationS: 3 }, { look: POISON }),
  // Acid's one effect is the pool it leaves eating at whoever stands in it (frame.ts names it 'acid'; hazards.ts draws it).
  on(['acid', 'acidic', 'corrosive', 'corrode', 'corrodes', 'caustic', 'melt', 'melts', 'melting', 'dissolve', 'dissolves'], 'zone',
    'onHit', { power: 0.6, radius: 2.5, durationS: 3 }, { look: ACID }),
  on(['gas', 'poison gas', 'toxic cloud', 'cloud', 'smoke', 'fumes', 'miasma', 'smog', 'spores'], 'zone', 'onHit',
    { power: 0.3, radius: 3, durationS: 4 }, { look: POISON }),
  on(['radiation', 'radioactive', 'nuclear waste', 'uranium', 'irradiated', 'chernobyl'], 'zone', 'onHit',
    { power: 0.4, radius: 3, durationS: 5 }, { look: colours('#8cff00', '#203000') }),
  on(['plague', 'disease', 'virus', 'infect', 'infects', 'infection', 'infectious', 'contagious', 'zombie', 'zombies'], 'poison', 'onHit',
    { power: 0.5, durationS: 3 }, { look: POISON }),

  // ── Water, wind, earth ─────────────────────────────────────────────────────
  on(['water', 'wet', 'splash', 'soak', 'soaking', 'wave', 'tidal wave', 'tsunami', 'ocean', 'aqua', 'hydro'], 'push', 'onHit',
    { power: 0.4, radius: 2 }, { look: WATER }),
  on(['wind', 'gust', 'air blast', 'leaf blower'], 'push', 'onHit', { power: 0.7, radius: 5 },
    { look: colours('#d9fff5', '#7fd1b9') }),
  // A slow spinning funnel that drags enemies in and lifts them off their feet.
  on(['tornado', 'tornadoes', 'hurricane', 'cyclone', 'typhoon', 'twister', 'whirlwind', 'dust devil', 'waterspout'], 'pull', 'onHit',
    { power: 0.7, radius: 5 }, { look: colours('#d9fff5', '#7fd1b9'), projectile: { size: 0.5, speed: 20, lifeS: 3 } }),
  on(['earthquake', 'quake', 'seismic', 'tremor', 'ground pound', 'shockwave', 'shock wave'], 'explode', 'onHit', { power: 0.4, radius: 6 }),
  on(['rock', 'stone', 'boulder', 'pebble', 'rocky', 'brick'], 'push', 'onHit', { power: 0.4, radius: 1.5 },
    { projectile: { shape: 'cube', size: 0.25, gravity: 0.3 }, look: colours('#8a7f72', '#4d453c') }),
  on(['bowling ball', 'wrecking ball', 'bowling pin'], 'push', 'onHit', { power: 0.7, radius: 2 },
    { emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.5, gravity: 1, speed: 25 }, look: { sound: 'thump' } }),

  // ── Dark and life ──────────────────────────────────────────────────────────
  on(['vampire', 'vampiric', 'lifesteal', 'life steal', 'life drain', 'drain', 'draining', 'drains', 'leech', 'leeches', 'leeching',
    'siphon', 'siphons', 'bloodsucker', 'blood', 'bloody', 'soul', 'souls', 'soul eater'], 'leech', 'onHit', {}, { look: BLOOD }),
  on(['dark', 'darkness', 'shadow', 'shadows', 'shadowy', 'void', 'abyss', 'abyssal', 'eldritch', 'cosmic horror', 'necro',
    'necromancer', 'necromantic', 'curse', 'hex'], 'mark', 'onHit', { power: 0.6 }, { look: DARK }),
  on(['heal', 'heals', 'healing', 'healer', 'health', 'medic', 'medical', 'medicine', 'regen', 'regenerate', 'regeneration', 'restore',
    'restores', 'first aid', 'bandage', 'cure', 'cures', 'potion', 'nurse', 'doctor'], 'heal', 'onHit', {}, { look: colours('#7dffb0', '#ffffff') }),
  on(['shield', 'shields', 'shielding', 'barrier', 'protect', 'protects', 'protection', 'protective', 'defense',
    'defence', 'defensive', 'guard', 'guardian', 'bubble shield', 'shield bubble', 'force field', 'forcefield', 'block', 'blocks'], 'shield',
  'onReload', {},
    { look: colours('#8fd3ff', '#ffffff') }),
  on(['invincible', 'invulnerable', 'invulnerability', 'immortal', 'unkillable', 'god mode', 'iframes', 'i frames', 'untouchable',
    'cant be hurt', 'cant get hurt', 'cannot be hurt'], 'invulnerable', 'onDamaged', { power: 1 }),

  // ── Movement and control ───────────────────────────────────────────────────
  // The owner's ruling: a teleport gun fires ordinary shots (with the purple warp look); the teleport is the
  // player's own short forward blink on a dash (sim/extra-effects.ts blink), never a jump to where a shot lands.
  on(['teleport', 'teleports', 'teleporting', 'teleportation', 'teleporter', 'warp', 'warps', 'warping', 'portal',
    'portals', 'portal gun', 'ender pearl', 'translocator', 'beam me up'], 'blink', 'onDash', {}, { look: colours('#b26bff', '#2cf6ff') }),
  on(['swap', 'swaps', 'swapping', 'swapper', 'swap places', 'swaps places', 'switch places', 'switches places', 'trade places',
    'trades places', 'switcheroo', 'body swap', 'change places'], 'swap', 'onHit'),
  on(['rocket jump', 'recoil jump', 'launch me', 'launches me', 'propel', 'propels', 'pushes me back', 'knocks me back', 'blasts me back', 'mobility',
    'recoil launches me', 'shotgun jump', 'kickback jump'], 'recoilJump', 'onFire', { power: 0.6 },
    { emitter: { kick: 1 } }),
  on(['pull', 'pulls', 'pulling', 'attract', 'attracts', 'magnet', 'magnetic', 'magnetism', 'hook', 'hooks', 'lasso'], 'pull', 'onHit'),
  on(['vacuum', 'suck', 'sucks', 'sucking', 'suction', 'hoover', 'implode', 'implodes', 'implosion'], 'pull', 'onHit', { power: 0.8, radius: 6 }),
  // One effect, the pull: it lingers where it lands and keeps dragging enemies in, drawn as what it is (frame.ts
  // names the area; effect-handlers.ts keeps a lasting pull; hazards.ts draws the black hole, wormhole or vortex).
  on(['black hole', 'blackhole', 'singularity', 'event horizon', 'gravity well', 'vortex', 'whirlpool', 'wormhole'], 'pull', 'onHit',
    { power: 1, radius: 8, durationS: 3 }, { look: DARK }),
  on(['push', 'pushes', 'pushing', 'knockback', 'knock back', 'knocks back', 'blast away', 'blasts away', 'repel', 'repels', 'repulse',
    'repulsor', 'shove', 'shoves', 'force push', 'sonic', 'sonic boom', 'concussive', 'concussion', 'yeet', 'yeets',
    'fling', 'flings', 'knocks enemies back', 'knock enemies back', 'knocks them back', 'knock them back',
    'knocks back enemies', 'knocks enemies away', 'pushes enemies back', 'pushes enemies away', 'blows enemies away'], 'push', 'onHit', { power: 0.6 }),
  on(['gravity', 'antigravity', 'anti gravity', 'zero gravity', 'zero g', 'levitate', 'levitates', 'levitation', 'float', 'floats',
    'floating', 'weightless', 'lift', 'lifts', 'moon', 'space', 'upside down', 'gravity flip'], 'gravityFlip', 'onHit', {},
    { look: colours('#c4b5ff', '#20104a') }),
  on(['gravity gun', 'tractor beam', 'telekinesis', 'telekinetic', 'psychic', 'the force'], 'pull', 'onHit', { power: 0.6 },
    { emitter: { kind: 'beam', rate: 10 }, projectile: { speed: BEAM_SPEED } }),
  on(['slow motion', 'slowmo', 'slo mo', 'bullet time', 'slow time', 'slows time', 'chrono', 'chronal', 'temporal', 'matrix', 'time warp',
    'hourglass', 'clock'], 'slowTime', 'onHit', {}, { look: colours('#ffe08a', '#6b4cff') }),
  on(['shrink', 'shrinks', 'shrinking', 'shrinker', 'miniaturize', 'miniaturizes', 'honey i shrunk', 'ant man', 'tiny enemies',
    'smaller enemies', 'make them small'], 'shrink', 'onHit'),
  on(['shrink ray', 'shrinking ray', 'shrink beam'], 'shrink', 'onHit', { power: 0.8 },
    { emitter: { kind: 'beam', rate: 10 }, projectile: { speed: BEAM_SPEED } }),
  on(['grow', 'grows', 'growing', 'grower', 'expand', 'expands', 'expanding', 'inflate', 'inflates', 'inflating', 'balloon', 'swell',
    'swells', 'snowballing', 'gets bigger', 'get bigger', 'gets larger', 'get larger', 'grows bigger', 'grow bigger', 'bigger and bigger',
    'bigger the bullet gets', 'bigger the bullets get', 'bigger the shot gets', 'bigger the shots get', 'bigger it gets', 'bigger they get'],
  'grow', 'onFire'),
  on(['stun', 'stuns', 'stunning', 'stunned', 'paralyze', 'paralyzes', 'paralysis', 'paralyse', 'daze', 'dazes', 'dazzle', 'flashbang',
    'flash bang', 'immobilize', 'immobilizes', 'root', 'roots', 'snare', 'snares', 'net', 'nets', 'web', 'webs', 'spiderweb',
    'trap', 'traps', 'petrify', 'petrifies', 'medusa', 'tranquilizer', 'sleep', 'sleepy'], 'freeze',
  'onHit', { power: 0.3, durationS: 1 }),
  on(['sleep dart', 'tranq', 'tranq dart', 'knockout', 'knock out', 'sedative', 'lullaby', 'chloroform'], 'freeze', 'onHit',
    { power: 0.8, durationS: 4 }, { look: colours('#b9a6ff', '#ffffff') }),
  // A spider's one effect is its web (glue holds them); a snake's is its venom.
  on(['spider', 'tarantula', 'arachnid'], 'glue', 'onHit', { power: 0.5, durationS: 2 },
    { look: colours('#2b2b2b', '#a30000') }),
  on(['snake', 'serpent', 'cobra', 'viper', 'python'], 'poison', 'onHit', { power: 0.5, durationS: 3 }, { look: POISON }),
  on(['parasite', 'parasitic', 'mosquito', 'mosquitoes', 'tick', 'ticks', 'leechy'], 'leech', 'onHit', { power: 0.3 }, { look: BLOOD }),
  // A laser sight is a part on the gun (drawn in hand) that helps the aim: shots pull a little toward the crosshair.
  { phrases: ['laser sight', 'laser sights', 'laser pointer', 'laser sighted'], apply: { emitter: { aimAssist: 0.3 } } },
  on(['spotlight', 'flashlight', 'flare', 'flares', 'beacon'], 'mark', 'onHit', { power: 0.4 }),
  on(['charm', 'charms', 'charming', 'charmed', 'confuse', 'confuses', 'confusing', 'confused', 'confusion', 'mind control',
    'mind controls', 'hypnotize', 'hypnotizes', 'hypnotic', 'hypnosis', 'brainwash', 'brainwashes', 'love', 'loving', 'lovely',
    'seduce', 'seduces', 'betray', 'betrays', 'traitor', 'turncoat', 'befriend', 'befriends', 'convert', 'converts', 'persuade',
    'cupid', 'valentine', 'recruit', 'recruits', 'make friends', 'makes friends', 'turn enemies', 'turns enemies'], 'charm', 'onHit', {},
  { look: colours('#ff7ac8', '#ffd1ec') }),
  on(['mark', 'marks', 'marked', 'marking', 'marker', 'tag', 'tags', 'tagging', 'target', 'targets', 'targeting', 'weak spot',
    'weakness', 'weaken', 'weakens', 'expose', 'exposes', 'vulnerable', 'mark for death', 'hunters mark', 'paint', 'paints',
    'spotter', 'debuff', 'debuffs'], 'mark', 'onHit'),
  { ...on(['critical', 'crit', 'crits', 'critical hit', 'critical hits', 'headshot', 'headshots', 'precision strike', 'crit chance',
    'crit damage', 'headshot damage', 'weak points', 'more crits', 'bigger crits'], 'mark', 'onHit', { power: 0.8 },
  { projectile: { damage: 18 }, emitter: { critBonus: 1 } }), name: 'Critical' },

  // ── Explosions ─────────────────────────────────────────────────────────────
  // Explosive shots go off on whatever they touch (see the note at the top).
  { phrases: ['explod*', 'explosi*', 'boom', 'kaboom', 'blast', 'blasts', 'detonate', 'detonates', 'detonating', 'combust', 'combusts',
    'combustion', 'blow up', 'blows up', 'blowing up', 'burst into flames', 'warhead', 'frag', 'frags'],
  apply: { addRules: boom(0.5, 3), look: { sound: 'boom' } } },
  { phrases: ['big explosion', 'huge explosion', 'massive explosion', 'giant explosion', 'mega explosion', 'nuclear', 'atomic',
    'mushroom cloud', 'armageddon', 'apocalypse'],
  apply: { addRules: boom(1, 10), look: EXPLOSIVE, projectile: { damage: 40 } } },
  payload(['bomb', 'dynamite', 'tnt', 'stick of dynamite', 'explosive barrel', 'powder keg', 'pipe bomb'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.4, speed: 22, gravity: 1, lifeS: 4 },
    addRules: boom(0.6, 4), look: { ...EXPLOSIVE, primary: '#2b2b2b', secondary: '#ff5a1a' } }, '* Launcher'),
  payload(['rocket', 'torpedo', 'torpedoes'], {
    emitter: { kind: 'single' }, projectile: { shape: 'sphere', size: 0.35, speed: 45, lifeS: 3 },
    addRules: boom(0.7, 4), look: EXPLOSIVE }, '* Launcher'),
  payload(['missile', 'cruise missile'], {
    emitter: { kind: 'single' }, projectile: { shape: 'sphere', size: 0.35, speed: 45, lifeS: 3 },
    addRules: boom(0.6, 3.5), look: EXPLOSIVE }, '* Launcher'),
  payload(['guided missile', 'smart missile'], {
    emitter: { kind: 'single' }, projectile: { shape: 'sphere', size: 0.35, speed: 45, lifeS: 3, flight: ['homing'] },
    addRules: boom(0.6, 3.5), look: EXPLOSIVE }, '* Launcher'),
  payload(['nuke', 'nuclear bomb', 'atom bomb', 'atomic bomb', 'hydrogen bomb', 'h bomb', 'nuclear missile', 'icbm', 'tsar bomba'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.8, speed: 18, gravity: 1, lifeS: 5, damage: 40 },
    addRules: boom(1, 10),
    look: { ...EXPLOSIVE, primary: '#8cff00', secondary: '#203000' } }, 'Nuke Launcher'),
  // Mines land and sit (sticky flight) until an enemy comes near or their life runs out.
  // ("mine" alone is left out: "a pistol of mine".)
  payload(['mines', 'landmine', 'land mine', 'proximity mine', 'proximity', 'claymore', 'naval mine', 'mine layer', 'minelayer',
    'mine gun', 'mine launcher', 'mine thrower', 'minefield', 'mine field', 'bear trap', 'bouncing betty', 'bouncing betties'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.35, speed: 12, gravity: 1, lifeS: 8, flight: ['sticky'] },
    addRules: boom(0.7, 3.5), look: { ...EXPLOSIVE, primary: '#4b5320', secondary: '#ff2a2a' } }, 'Minelayer'),
  payload(['sticky bomb', 'sticky grenade', 'c4', 'satchel charge', 'time bomb', 'remote bomb', 'limpet mine', 'plastic explosive',
    'semtex'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.3, speed: 22, gravity: 1, lifeS: 2.5, flight: ['sticky'] },
    addRules: boom(0.7, 4), look: { ...EXPLOSIVE, primary: '#c9b27c', secondary: '#ff2a2a' } }, '* Launcher'),
  on(['delayed', 'delayed explosion'], 'explode', 'onExpire', { power: 0.6, radius: 3 }, { projectile: { lifeS: 4 } }),
  // Goes off and scatters bomblets that go off in turn.
  payload(['cluster', 'cluster bomb', 'cluster grenade', 'cluster munition', 'bomblet', 'bomblets', 'carpet bomb', 'mirv'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.4, speed: 22, gravity: 1, lifeS: 4 },
    addRules: [...boom(0.5, 3.5), ...release(BOMBLET, 5)], look: { ...EXPLOSIVE, primary: '#2b2b2b', secondary: '#ff5a1a' } }, 'Cluster Bomber'),
  payload(['firework', 'pyrotechnic', 'new years', 'roman candle', 'bottle rocket', 'sparkler'], {
    projectile: { shape: 'sphere', size: 0.25, speed: 35, gravity: 0.2, lifeS: 1.5 },
    addRules: boom(0.3, 2.5),
    look: { ...colours('#ff3df2', '#3dfffb'), sound: 'boom' } }, '* Launcher'),
  on(['split', 'splits', 'splitting', 'splitter', 'fragment', 'fragments', 'fragmenting', 'fragmentation',
    'shrapnel', 'divide', 'divides', 'multiply', 'multiplies', 'multiplying', 'shatter', 'shatters', 'shattering', 'mitosis'],
  'split', 'onHit', { count: 3 }),
  on(['chain', 'chains', 'chaining', 'redirect', 'redirects', 'jumps between'], 'ricochet', 'onHit'),
  // Ricochets bounce off walls and turn toward the next enemy after a hit.
  { phrases: ['ricochet*', 'rebound*', 'deflect*', 'bank shot', 'trick shot', 'off walls', 'off the walls', 'off of walls', 'off surfaces',
    'off the wall', 'pinball', 'coin', 'penny', 'pennies', 'coin flip'],
  apply: { projectile: { flight: ['bouncing'] }, addRules: [fx('ricochet', 'onHit')], look: { sound: 'thump' } } },
  { ...on(['new bullet', 'another bullet', 'extra bullet', 'new shot', 'another shot', 'extra shot', 'clone', 'clones', 'cloning',
    'duplicate', 'duplicates', 'copy of itself', 'copies of itself'], 'spawn', 'onHit', { count: 1 }), name: 'Cloning' },
  on(['chain reaction', 'domino', 'dominoes', 'domino effect'], 'explode', 'onKill', { power: 0.5, radius: 4 }, { look: { sound: 'boom' } }),
  on(['echo', 'echoes', 'repeat', 'repeats', 'twice', 'hits twice', 'double hit'], 'split', 'onHit', { count: 2 }),
  on(['fortune', 'jackpot', 'casino', 'gamble', 'gambling', 'dice', 'random', 'chaos', 'chaotic', 'unpredictable'],
    'ricochet', 'onHit', {}, { look: colours('#ffd700', '#2fbf4a') }),
  // A guitar or a speaker is the thing it is (its notes are its shots): it makes no one dance unasked.
  projectile(['guitar', 'speaker', 'speakers', 'boombox'], {}, { look: { sound: 'chime' } }),
  on(['music', 'musical', 'song', 'songs', 'bass', 'dubstep', 'sound', 'sound wave'],
    'stunDance', 'onHit', { power: 0.4 }, { look: { sound: 'chime', primary: '#ff4dd2', secondary: '#4dffea' } }),
  on(['zone', 'area', 'aoe', 'area of effect', 'field', 'puddle', 'pool', 'on the ground', 'lingering', 'linger', 'lingers', 'aura', 'trail', 'leaves a trail',
    'carpet', 'swamp', 'quicksand', 'tar'], 'zone', 'onHit', { power: 0.4, radius: 3, durationS: 3 }),
  on(['storm cloud', 'thundercloud', 'rain cloud', 'lightning storm', 'electric field'], 'zone', 'onHit', { power: 0.4, radius: 4, durationS: 4 },
    { look: { ...LIGHTNING, sound: 'zap' } }),

  // ── Momentum and boosts ────────────────────────────────────────────────────
  on(['rage', 'enrage', 'enraged', 'rampage', 'berserk', 'berserker', 'fury', 'furious', 'momentum', 'escalating', 'gets stronger',
    'grows stronger', 'stronger with each kill', 'power up', 'powers up', 'powerup', 'buff', 'buffs', 'empower', 'empowers',
    'empowering', 'killstreak', 'kill streak', 'bloodlust', 'hungry', 'hunger', 'level up', 'levels up', 'evolve', 'evolves',
    'evolving', 'learns', 'adapts', 'scaling'], 'damageBoost', 'onKill', {}, { look: colours('#ff3b3b', '#ffb03b') }),
  on(['frenzy', 'adrenaline', 'hype', 'hyped', 'caffeine', 'coffee', 'espresso', 'energy drink', 'sugar rush', 'overdrive', 'overclock',
    'overclocked', 'haste', 'hasted', 'turbo boost', 'gets faster'], 'rateBoost', 'onKill'),
  // A minigun spins up: the longer the trigger is held, the faster it fires.
  { ...on(['spin up', 'spins up', 'spinning up', 'spool up', 'spools up', 'revs up', 'rev up', 'warms up', 'heats up', 'winds up faster',
    'gets faster the longer i hold', 'faster the longer i hold'], 'rateBoost', 'whileHeld', { power: 0.6 }), name: 'Spinning' },
  { ...emitter(['second barrel', 'extra barrel', 'another barrel', 'two barrels', 'more barrels', 'third barrel', 'extra muzzle'],
    { count: 2, spreadDeg: 6 }), multiply: true, name: 'Twin' },
  projectile(['at my feet', 'under me', 'beneath me', 'where i stand', 'at my position', 'drops at my feet', 'behind me as i go'],
    { speed: 4, gravity: 1 }),
  on(['party', 'confetti', 'celebrate', 'celebration', 'celebratory', 'birthday', 'festive', 'clown', 'circus', 'silly', 'goofy',
    'funny', 'joke', 'jokes', 'prank', 'gag', 'glitter', 'sparkles', 'sparkly', 'disco', 'fun', 'happy', 'joy', 'tada', 'surprise'],
  'confetti', 'onHit', {}, { look: { primary: '#ff5ad1', secondary: '#5ad1ff', sound: 'chime' } }),

  // ── Flight ─────────────────────────────────────────────────────────────────
  projectile(['homing', 'home in', 'homes in', 'seek', 'seeks', 'seeking', 'seeker', 'chase', 'chases', 'chasing', 'track', 'tracks',
    'tracking', 'tracker', 'follow', 'follows', 'following', 'guided', 'guidance', 'guiding', 'guide', 'guiidance', 'guidence', 'homming', 'heat seeking', 'heatseeking', 'lock on', 'locks on',
    'smart', 'hunt', 'hunts', 'hunting', 'hunter', 'stalker', 'stalks', 'magic missile',
    'bloodhound', 'sniffs'], { flight: ['homing'] }),
  // Bees sting (a mild poison: their one intrinsic effect), named for the bees. Homing only when typed.
  { ...projectile(['bee', 'bees', 'bumblebee'],
    { size: 0.1 },
    { look: colours('#ffd21f', '#1a1a1a'), addRules: [fx('poison', 'onHit', { power: 0.35, durationS: 2 })] }), noun: 'Bee Blaster', concept: 'merge' },
  // Wasps and hornets sting as bees do, named for themselves.
  { ...projectile(['wasp', 'wasps', 'angry wasps'],
    { size: 0.1 },
    { look: colours('#ffd21f', '#1a1a1a'), addRules: [fx('poison', 'onHit', { power: 0.35, durationS: 2 })] }), noun: 'Wasp Blaster', concept: 'merge' },
  { ...projectile(['hornet', 'hornets'],
    { size: 0.1 },
    { look: colours('#e0a020', '#1a1a1a'), addRules: [fx('poison', 'onHit', { power: 0.35, durationS: 2 })] }), noun: 'Hornet Blaster', concept: 'merge' },
  // Ants: a swarm of tiny biters that run at enemies.
  { ...projectile(['ant', 'ants', 'fire ants', 'army ants', 'ant swarm', 'swarm of ants', 'ant colony'], { size: 0.06, speed: 30 },
    { emitter: { kind: 'spread', count: 6, spreadDeg: 30 }, look: colours('#8a2b10', '#1a1a1a'),
      addRules: [fx('poison', 'onHit', { power: 0.3, durationS: 2 })] }), noun: 'Ant Swarm', concept: 'merge' },
  // Popcorn: kernels that pop apart when they hit.
  { ...projectile(['popcorn', 'pop corn', 'popcorn kernels', 'kernels', 'kernel'], { size: 0.12 },
    { look: colours('#fff4c0', '#e0a030'), addRules: [fx('split', 'onHit', { count: 3 })] }),
    noun: 'Popcorn Popper', concept: 'merge' },
  { ...projectile(['swarm of bees', 'bee swarm', 'killer bees', 'a hive of bees', 'beehive'],
    { size: 0.08 },
    { emitter: { kind: 'spread', count: 6, spreadDeg: 30 }, look: colours('#ffd21f', '#1a1a1a'),
      addRules: [fx('poison', 'onHit', { power: 0.35, durationS: 2 })] }), noun: 'Bee Swarm', concept: 'merge' },
  { ...projectile(['swarm of hornets', 'swarm of wasps', 'wasp swarm', 'hornet swarm'],
    { size: 0.08 },
    { emitter: { kind: 'spread', count: 6, spreadDeg: 30 }, look: colours('#ffd21f', '#1a1a1a'),
      addRules: [fx('poison', 'onHit', { power: 0.35, durationS: 2 })] }), noun: 'Wasp Swarm', concept: 'merge' },
  projectile(['smart bullet', 'laser guided', 'missile lock'], { flight: ['homing'], speed: 80 }),
  projectile(['bounc*', 'rubber', 'rubbery', 'springy', 'boing', 'trampoline', 'superball', 'super ball', 'bouncy ball',
    'flubber', 'pogo'], { flight: ['bouncing'] }, { look: { sound: 'thump' } }),
  ORBIT,
  AIRSTRIKE,
  // A yo-yo goes out and comes back on its string, named for itself.
  { ...projectile(['yo yo', 'yoyo', 'yo yos', 'yoyos'], { flight: ['boomerang'] }), noun: 'Yo-Yo', concept: 'merge' },
  projectile(['boomerang', 'return', 'returns', 'returning', 'comes back', 'come back', 'coming back', 'back to me',
    'round trip', 'recall', 'recalls', 'mjolnir', 'thors hammer'], { flight: ['boomerang'] }),
  projectile(['pierc*', 'penetrat*', 'goes through', 'go through', 'going through', 'passes through', 'pass through',
    'through enemies', 'armor piercing', 'drill', 'drills', 'drilling', 'ghost', 'ghostly', 'spectral',
    'phantom', 'unstoppable', 'lance', 'skewer', 'skewers', 'impale', 'impales', 'kebab'], { flight: ['piercing'] }),
  // Through walls and cover (the arena's edge still stops them). The matcher reads most wall
  // phrases with a pattern first ("pierces walls", "goes through walls and enemies": see WALLS).
  WALLS,
  { ...projectile(['through everything', 'goes through everything', 'through anything', 'nothing stops it'],
    { flight: ['phasing', 'piercing'] }), name: 'Phase' },
  // Shots that speed up as they fly.
  { ...projectile(['speed up', 'speeds up', 'speeding up', 'accelerate', 'accelerates', 'accelerating', 'acceleration', 'gain speed',
    'gains speed', 'gaining speed', 'faster and faster', 'picks up speed', 'pick up speed', 'build speed', 'builds speed',
    'rocket boost', 'afterburner', 'afterburners'], { flight: ['accelerating'] }), name: 'Accelerating' },
  projectile(['straight', 'straight line', 'direct', 'linear', 'laser straight', 'no drop', 'no bullet drop'], { flight: ['straight'], gravity: 0 }),
  // Saw blades cut through enemies, bounce off walls and leave enemies bleeding (bleeding is a burn).
  // A saw's one effect is cutting through; a blade or razor leaves them bleeding (a bleed is a burn); a chakram comes back.
  projectile(['saw', 'saw blade', 'sawblade', 'buzzsaw', 'buzz saw', 'circular saw', 'ripper', 'shredder'],
    { shape: 'disc', size: 0.3, flight: ['piercing'] }, { look: { ...STEEL, sound: 'whir' } }),
  on(['blade', 'blades', 'razor', 'razors', 'razor disc'], 'burn', 'onHit', { power: 0.3 },
    { projectile: { shape: 'disc', size: 0.3 }, look: { ...STEEL, sound: 'whir' } }),
  projectile(['chakram', 'glaive'], { shape: 'disc', size: 0.3, flight: ['boomerang'] }, { look: { ...STEEL, sound: 'whir' } }),
  // Whips: a long thin lash (a melee swing that reaches about 6 m, narrow).
  { phrases: ['whip', 'whips', 'lash', 'lashes', 'bullwhip', 'chain whip', 'flail whip'],
    apply: { emitter: { kind: 'melee', count: 1, spreadDeg: 6, rate: 2, reach: 6, kick: 0.2 },
      projectile: { shape: 'shard', size: 0.2, speed: 40, lifeS: 0.3, damage: 20, flight: ['piercing'] },
      look: { sound: 'whir', recoil: 'snap', body: 'blade', hold: 'whip' } }, name: 'Whip' },
  on(['axe', 'hatchet', 'tomahawk', 'throwing axe', 'battle axe', 'war axe'], 'burn', 'onHit', { power: 0.3 },
    { emitter: { kind: 'thrown' }, projectile: { shape: 'disc', size: 0.3, speed: 30, gravity: 0.5, damage: 20 },
      look: { ...STEEL, sound: 'whir', recoil: 'heavy' } }),
  on(['knife', 'knives', 'dagger', 'daggers', 'shiv', 'scalpel', 'switchblade'], 'burn', 'onHit', { power: 0.4 },
    { projectile: { shape: 'shard', speed: 75 }, look: { ...STEEL, sound: 'whir' } }),
  on(['bleed', 'bleeds', 'bleeding', 'hemorrhage', 'lacerate', 'lacerates', 'laceration', 'serrated', 'cut', 'cuts', 'cutting', 'slice',
    'slices', 'slicing', 'stab', 'stabs', 'stabbing', 'shred', 'shreds', 'shredding', 'gash', 'gashes', 'rend', 'rends'], 'burn', 'onHit',
  { power: 0.4 }, { look: BLOOD }),

  // Bubbles carry enemies up and away.
  on(['bubble', 'bubbles', 'soap bubble', 'soap bubbles', 'bubbly'], 'gravityFlip', 'onHit', { power: 0.5, radius: 1.5 },
    { projectile: { shape: 'sphere', size: 0.3, speed: 25 },
      look: { body: 'orb', sound: 'chime', recoil: 'float', primary: '#9fe8ff', secondary: '#ffffff' } }),
  // Drones hunt enemies down and zap them; turrets are orbiting sentries (see ORBIT).
  { ...on(['helper drone', 'helper drones', 'drone buddy', 'drone companion', 'combat drone', 'support drone', 'pet drone',
    'summon a drone', 'summons a drone', 'my own drone', 'drone follows me', 'drone that follows me', 'robot buddy'],
    'summonDrone', 'onRoomStart', { durationS: 20 }, { look: { primary: '#00f0ff', secondary: '#ff00c8', sound: 'whir' } }), name: 'Drone' },
  // A drone shot's one effect: it hunts its target down.
  projectile(['drone', 'drones', 'uav', 'quadcopter', 'attack drone', 'nanobot', 'nanobots', 'seeker drone', 'micro drones'],
    { size: 0.2, speed: 25, lifeS: 5, flight: ['homing'] }, {
      look: { primary: '#00f0ff', secondary: '#ff00c8', sound: 'whir' } }),
  on(['bat', 'bats', 'vampire bat'], 'leech', 'onHit', { power: 0.3 }, { look: BLOOD }),
  // A bird shot flies straight like a bullet (creatures.ts): homing only when typed.
  projectile(['bird', 'birds', 'crow', 'crows', 'raven', 'ravens', 'eagle', 'eagles', 'hawk', 'hawks', 'owl', 'owls', 'pigeon', 'pigeons',
    'seagull', 'seagulls', 'falcon', 'falcons', 'parrot', 'parrots'], {}),
  on(['shark', 'sharks', 'piranha', 'piranhas', 'jaws', 'crocodile', 'crocodiles', 'alligator', 'alligators', 'wolf', 'wolves'], 'mark',
    'onHit', { power: 0.4 }, { look: BLOOD }),
  on(['skull', 'skulls', 'skeleton', 'skeletons', 'bone', 'bones', 'reaper', 'grim reaper', 'spirit', 'spirits', 'wraith', 'wraiths',
    'banshee'], 'mark', 'onHit', { power: 0.5 }, { look: DARK }),
  projectile(['star', 'stars', 'twinkle', 'stardust', 'starfall'], { flight: ['homing'] }, { look: { sound: 'chime' } }),
  on(['vine', 'vines', 'tentacle', 'tentacles', 'creeper', 'creepers', 'ivy', 'kudzu'], 'pull', 'onHit', { power: 0.5, radius: 3 },
    { look: colours('#3d8b37', '#a5d66f') }),
  // Eggs hatch where they break.
  payload(['egg', 'eggs', 'easter egg'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.25, speed: 22, gravity: 0.8 },
    addRules: release(CHICK, 2), look: { primary: '#fff6e0', secondary: '#ffe14d', sound: 'thump' } }),
  projectile(['card', 'cards', 'playing card', 'playing cards', 'tarot', 'tarot card', 'ace of spades'], { shape: 'disc', flight: ['piercing'] },
    { look: { sound: 'whir' } }),
  projectile(['sticks to walls', 'stick to walls', 'sticks to the wall', 'sticks to surfaces', 'stick to surfaces', 'sticks to things',
    'sticks to anything', 'adhesive', 'sticks to the floor'], { flight: ['sticky'] }),
  { ...projectile(['bite', 'bites', 'biting', 'chomp', 'chomps', 'chomping', 'nibble', 'nibbles', 'gnaw', 'gnaws'], { flight: ['homing'] }),
    name: 'Biting' },

  // ── Shape ──────────────────────────────────────────────────────────────────
  // Sharp things pierce; thorny ones also leave a sting (a mild poison, not fire).
  projectile(['spike', 'spikes', 'spiky', 'nail', 'nails', 'stake', 'stakes', 'rivet', 'rivets', 'tack', 'tacks'],
    { shape: 'shard', size: 0.06, speed: 90, flight: ['piercing'] }),
  on(['needle', 'needles', 'dart', 'darts', 'thorny', 'quill', 'quills', 'barb', 'barbs', 'barbed'], 'poison', 'onHit',
    { power: 0.3, durationS: 2 }, { projectile: { shape: 'shard', size: 0.06, speed: 90 } }),
  projectile(['arrow', 'arrows', 'quarrel', 'crossbow bolt'], { shape: 'shard', size: 0.08, speed: 80, gravity: 0.3, flight: ['piercing'] }),
  projectile(['spear', 'spears', 'javelin', 'javelins', 'pike', 'pikes', 'pitchfork'], { shape: 'shard', size: 0.1, speed: 60, gravity: 0.3,
    flight: ['piercing'] }),
  // Crystals shatter into pieces.
  on(['shard', 'shards', 'crystal', 'crystals', 'crystalline', 'glass', 'diamond', 'diamonds', 'gem', 'gems', 'jewel', 'jewels',
    'obsidian', 'prism'], 'split', 'onHit', { count: 3 }, { projectile: { shape: 'shard' }, look: colours('#b8f3ff', '#ff9bf5') }),
  projectile(['cube', 'cubes', 'cubic', 'box', 'boxes', 'square', 'squares', 'lego', 'minecraft', 'voxel', 'voxels', 'pixel',
    'pixels', 'pixelated', 'retro', '8 bit', 'eight bit', 'tetris'], { shape: 'cube' }, { look: { body: 'blocky' } }),
  // Discs skim off walls.
  projectile(['disc', 'disk', 'discs', 'disks', 'frisbee', 'ring', 'rings', 'cd', 'vinyl', 'record', 'pancake', 'plate', 'plates', 'saucer',
    'ufo', 'hubcap'], { shape: 'disc', flight: ['bouncing'] }),
  projectile(['ball', 'orb', 'orbs', 'sphere', 'spheres', 'marble', 'marbles', 'pearl', 'pearls', 'bead', 'beads', 'globe'], { shape: 'sphere' },
    { look: { body: 'orb' } }),

  // ── Size ───────────────────────────────────────────────────────────────────
  projectile(['huge', 'giant', 'gigantic', 'massive', 'enormous', 'colossal', 'humongous', 'titanic', 'jumbo', 'oversized', 'mega sized',
    'monster', 'monstrous', 'immense', 'mammoth', 'king size', 'absolute unit', 'thicc'], { size: 0.6 }, { look: { recoil: 'heavy' } }),
  projectile(['big', 'bigger', 'large', 'larger', 'fat', 'chunky', 'thick', 'hefty', 'bulky', 'beefy', 'wide bullets'], { size: 0.3 }),
  projectile(['tiny', 'small', 'smaller', 'mini', 'little', 'micro', 'miniature', 'itty bitty', 'teeny', 'teensy', 'petite', 'pocket',
    'nano', 'baby'], { size: 0.07 }),

  // ── Speed of shots ─────────────────────────────────────────────────────────
  projectile(['fast', 'faster', 'quick', 'quicker', 'speedy', 'swift', 'zoomy', 'zippy', 'high velocity', 'fast bullets', 'fast moving',
    'speed', 'velocity', 'bullet speed'], { speed: 100 }),
  named('Hypersonic', projectile(['supersonic', 'hypersonic', 'lightning fast', 'light speed', 'lightspeed', 'speed of light', 'instant', 'instantly',
    'hitscan', 'ludicrous speed', 'sonic speed', 'mach'], { speed: 120 })),
  projectile(['slow', 'slower', 'sluggish', 'lazy', 'leisurely', 'snail', 'slow moving', 'crawling', 'creeping', 'drifting', 'drifts',
    'turtle'], { speed: 25 }),
  { phrases: ['heavy', 'heavyweight', 'weighty', 'dense', 'anvil', 'lead', 'iron', 'steel', 'tungsten'],
    apply: { emitter: { kick: 0.6 }, projectile: { damage: 20, speed: 45, gravity: 0.3 }, look: { recoil: 'heavy', sound: 'thump' } } },
  { phrases: ['light', 'lightweight', 'featherweight', 'feather', 'feathers', 'nimble', 'agile', 'airy'],
    apply: { emitter: { kick: 0.1, rate: 6 }, look: { recoil: 'float' } } },

  // ── Damage ─────────────────────────────────────────────────────────────────
  { ...named('Mighty', projectile(['strong', 'stronger', 'strongest', 'powerful', 'more powerful', 'power', 'mighty', 'potent', 'deadly', 'lethal', 'brutal',
    'devastating', 'destructive', 'savage', 'fierce', 'high damage', 'more damage', 'big damage', 'extra damage', 'double damage',
    'hard hitting', 'heavy hitting', 'hits hard', 'painful', 'vicious', 'nasty', 'badass', 'beast', 'beastly', 'epic', 'legendary',
    'mythic', 'killer', 'deadlier', 'damage', 'harder hitting', 'hits harder', 'buff it', 'buffed'], { damage: 24 })), trade: 0.6 },
  { phrases: ['overpowered', 'op', 'broken', 'kills everything', 'kill everything', 'kills everyone', 'kill everyone', 'kills all',
    'instakill', 'insta kill', 'instant kill', 'instantly kills', 'kills instantly', 'kills in one shot', 'one shot', 'one shots',
    'one hit', 'one hit kill', 'one shot kill', 'infinite damage', 'unlimited damage', 'max damage', 'maximum damage', 'god', 'godly',
    'god tier', 'gods', 'omnipotent', 'ultimate', 'world ender', 'world destroyer', 'planet destroyer', 'destroys everything',
    'obliterate', 'obliterates', 'annihilate', 'annihilates', 'erase', 'erases', 'delete', 'deletes', 'wipes out', 'death star',
    'thanos', 'snap'],
  apply: { emitter: { kind: 'charge', chargeS: 3 }, projectile: { damage: 100 }, look: { sound: 'boom', recoil: 'heavy' } }, name: 'Godly' },
  projectile(['weak', 'weaker', 'feeble', 'puny', 'wimpy', 'pathetic', 'gentle', 'soft', 'nerf', 'nerfed', 'low damage', 'less damage',
    'tickle', 'tickles', 'foam', 'pillow', 'cotton', 'plush', 'squishy', 'cardboard', 'useless'], { damage: 6 }),
  projectile(['harmless', 'no damage', 'zero damage', 'pacifist', 'non lethal', 'nonlethal', 'peaceful', 'friendly fire'], { damage: 0 }),

  // ── Rate of fire ───────────────────────────────────────────────────────────
  { ...named('Rapid', emitter(['rapid', 'rapid fire', 'rapidly', 'machine', 'full auto', 'fully automatic', 'automatic', 'auto', 'spray and pray',
    'bullet hose', 'fast firing', 'high fire rate', 'fast fire rate', 'fire rate', 'rate of fire', 'quick firing', 'trigger happy',
    'turbo', 'nonstop', 'non stop', 'constant', 'constantly', 'relentless', 'continuous fire', 'fires faster', 'fire faster',
    'shoots faster', 'shoot faster'], { rate: 12, magazine: 40 },
  { look: { sound: 'whir' } })), atLeast: { rate: 8 } },
  { ...emitter(['bullet storm', 'bullet hell', 'thousand bullets', 'million bullets', 'wall of bullets', 'insanely fast firing'],
    { rate: 20, magazine: 200 }, { look: { sound: 'whir' } }), atLeast: { rate: 12 } },
  emitter(['slow firing', 'slow fire rate', 'low fire rate', 'single shot', 'one at a time', 'semi auto',
    'semi automatic', 'methodical', 'deliberate', 'patient'], { rate: 1.5 }),
  emitter(['quick draw', 'quickdraw', 'fast draw', 'gunslinger', 'fan the hammer'], { rate: 8, reloadS: 0.8 }),
  { ...emitter(['burst', 'bursts', 'burst fire', 'burst mode', 'three round burst', 'triple burst', 'double tap', 'burst shot', 'burst shots'],
    { kind: 'burst', count: 3, rate: 2.5 }), mode: true },
  emitter(['single', 'one bullet at a time', 'simple', 'basic', 'plain', 'classic', 'normal', 'standard', 'regular'], { kind: 'single' }),

  // ── Count and spread ───────────────────────────────────────────────────────
  { ...emitter(['double', 'twin', 'twins', 'dual', 'double shot', 'two shots', 'two bullets', 'pair', 'double barreled'],
    { count: 2, spreadDeg: 6 }), multiply: true },
  named('Akimbo', emitter(['akimbo', 'dual wield', 'dual wielding', 'duel wield', 'two guns', 'second gun', 'gun in each hand',
    'third arm', 'extra arm', 'third hand', 'extra hand', 'two pistols', 'both hands', 'two handed', 'one in each hand'], { hands: 2 })),
  { ...emitter(['triple', 'triple shot', 'three way', 'tri shot', 'trident', 'three bullets', 'three shots'], { count: 3, spreadDeg: 15 }),
    multiply: true },
  { ...emitter(['quad', 'quadruple', 'four way', 'four shots', 'four bullets'], { count: 4, spreadDeg: 20 }), multiply: true },
  emitter(['multishot', 'multi shot', 'many bullets', 'lots of bullets', 'tons of bullets', 'hail', 'hailstorm', 'rain', 'raining',
    'barrage', 'volley', 'swarm', 'swarms', 'horde', 'army', 'flock', 'shower', 'downpour', 'deluge', 'flurry', 'machine gun like'],
  { count: 8, spreadDeg: 30 }),
  emitter(['spray', 'sprays', 'scatter', 'scatters', 'scattershot', 'spread', 'spreads', 'spreading', 'fan', 'buckshot', 'birdshot',
    'pellets', 'cone'], { kind: 'spread', count: 6, spreadDeg: 25 }),
  // A wide cone needs several shots: one shot in a wide cone almost never hits.
  emitter(['wide', 'wider', 'wide spread', 'broad', 'sweeping'], { count: 3, spreadDeg: 30 }),
  emitter(['accurate', 'precise', 'precision', 'pinpoint', 'sharpshooter', 'focused', 'tight', 'laser accurate', 'perfect aim',
    'deadeye', 'sniper like'], { spreadDeg: 0 }, { projectile: { speed: 80 } }),
  emitter(['360', 'all directions', 'every direction', 'all around', 'everywhere', 'nova', 'circle of bullets', 'ring of bullets',
    'radial', 'omnidirectional', 'bullet ring'], { kind: 'spread', count: 12, spreadDeg: 60 }),

  // ── Emitter kinds ──────────────────────────────────────────────────────────
  { ...named('Charged', emitter(['charge', 'charged', 'charging', 'charge up', 'charges up', 'charged shot', 'charge shot', 'charge shots',
    'wind up', 'winds up', 'windup', 'build up', 'builds up', 'power shot', 'chargeable', 'hold to charge', 'hold and release',
    'supercharged', 'overcharged', 'kamehameha', 'hadouken', 'spirit bomb'], { kind: 'charge', chargeS: 1.5 },
  { projectile: { damage: 30 } })), mode: true },
  emitter(['throw', 'throws', 'thrown', 'throwing', 'toss', 'tosses', 'tossing', 'lob', 'lobs', 'lobbed', 'lobbing', 'hurl', 'hurls',
    'arc', 'arcs', 'arcing', 'yeeted', 'bowling'], { kind: 'thrown' }, { projectile: { gravity: 1, speed: 25 } }),
  emitter(['beam', 'beams', 'ray', 'rays', 'stream', 'streams', 'streaming', 'continuous', 'hose', 'jet', 'torrent', 'death ray',
    'light beam', 'kamehameha wave', 'lazer'], { kind: 'beam', rate: 10 }, { projectile: { speed: BEAM_SPEED }, look: { sound: 'zap', recoil: 'none' } }),

  // ── Gun handling ───────────────────────────────────────────────────────────
  emitter(['big magazine', 'large magazine', 'extended mag', 'extended magazine', 'extended clip', 'drum', 'drum mag', 'lots of ammo',
    'more ammo', 'deep magazine', 'big clip', 'huge magazine'], { magazine: 60 }),
  // Infinite ammo really never runs dry: the biggest magazine, refilled all the time.
  { ...emitter(['infinite ammo', 'unlimited ammo', 'endless ammo', 'bottomless', 'bottomless clip', 'never runs out', 'never ever runs out', 'infinite bullets',
    'unlimited bullets', 'infinite mag', 'infinite magazine', 'unlimited magazine', 'endless magazine', 'never runs dry'],
  { magazine: 200, reloadS: 0.2 }, { addRules: [fx('ammoRefill', 'always', { power: 1 })] }, 'Bottomless'), keepTriggers: true },
  { ...emitter(['never reloads', 'never ever reloads', 'never ever reload', 'never ever needs to reload', 'no reload', 'never reload', 'never needs to reload', 'never has to reload',
    'never need to reload', 'doesnt need to reload', 'dont need to reload', 'doesnt have to reload', 'no need to reload',
    'never needs reloading', 'never reloading', 'without reloading', 'no reloading', 'no reloads', 'remove the reload',
    'removes the reload', 'remove reload', 'remove reloading', 'get rid of reload', 'get rid of the reload', 'skip reload'],
  // Truly never reloads: the magazine is refilled all the time, as with infinite ammo (B10).
  { magazine: 200, reloadS: 0.2 }, { addRules: [fx('ammoRefill', 'always', { power: 1 })] }, 'Bottomless'), keepTriggers: true },
  emitter(['small magazine', 'tiny magazine', 'few bullets', 'limited ammo', 'one bullet', 'single bullet', 'one round'],
    { magazine: 3 }),
  emitter(['quick reload', 'fast reload', 'speedy reload', 'instant reload', 'reloads fast', 'reloads quickly', 'quick reloads',
    'speed loader', 'sleight of hand'], { reloadS: 0.4 }),
  emitter(['slow reload', 'long reload', 'reloads slowly', 'slow reloads'], { reloadS: 3 }),
  named('Ranged', projectile(['long range', 'far', 'far away', 'distant', 'range', 'ranged', 'extended range', 'cross map', 'across the map',
    'telescopic', 'scope', 'scoped'], { lifeS: 4, speed: 80 }, { emitter: { zoom: 2.5 } })),
  named('Scoped', emitter(['zoom', 'zooms', 'zoom scope', 'zoom in', 'sniper scope', 'aim down sights', 'ads', 'iron sights',
    'magnified', 'magnifier', 'binoculars', 'red dot sight', 'holo sight', 'holographic sight', 'acog', 'reflex sight'], { zoom: 3, spreadDeg: 0 })),
  projectile(['short range', 'close range', 'close quarters', 'melee', 'point blank', 'cqc', 'up close', 'in your face'], { lifeS: 0.4 }),
  projectile(['long lasting', 'long lived', 'persistent', 'stays', 'stays around', 'lasts forever', 'eternal', 'everlasting'], { lifeS: 6 }),
  projectile(['short lived', 'brief', 'fleeting', 'ephemeral', 'fizzle', 'fizzles'], { lifeS: 0.5 }),
  projectile(['bullet drop', 'drop', 'drops', 'falls', 'falling', 'gravity affected', 'arc shot', 'parabolic'], { gravity: 0.6 }),
  named('Steady', emitter(['no recoil', 'recoilless', 'zero recoil', 'stable', 'steady', 'smooth', 'controllable', 'gyro', 'stabilized'], { kick: 0 },
    { look: { recoil: 'none' } })),
  emitter(['recoil', 'kick', 'kicks', 'kickback', 'strong recoil', 'huge recoil', 'big recoil', 'heavy recoil', 'brutal recoil'],
    { kick: 1 }, { look: { recoil: 'heavy' } }),
  // Only words that say the gun hurts its holder do (the owner: "cursed", "glass cannon" are a look, never a cost).
  emitter(['hurts me', 'hurts you', 'self damage', 'backfire', 'backfires', 'blood magic', 'sacrifice', 'kamikaze', 'suicidal', 'double edged',
    'costs health', 'costs me health', 'hurts the user', 'damages me'], { selfDamage: 0.5 }, { look: DARK }),
  look(['glassy', 'see through', 'translucent'], colours('#c0e8f0', '#e8f8ff')),
  look(['cursed', 'unstable', 'risky', 'reckless', 'dangerous'], DARK),

  // ── The player: buffs, health, movement ────────────────────────────────────
  // Said of the player ("makes me faster", "I can fly"): these read before the shot words they
  // share ("faster" alone is shot speed). Lasting buffs default to `always` (kept up while the gun
  // is held); one-off gains to the start of each fight; a condition in the clause replaces either.
  named('Swift', on(['makes me faster', 'me faster', 'i move faster', 'i run faster', 'move faster', 'run faster', 'walk faster',
    'movement speed', 'move speed', 'speed boost', 'speed buff', 'speedboost', 'sprint', 'sprinting', 'zoomies', 'gotta go fast',
    'fast feet', 'quick feet', 'run speed', 'running speed', 'speedy boots', 'speed boots', 'haste me', 'faster movement',
    'faster running', 'makes me quicker', 'me quicker', 'makes me fast', 'me fast'], 'speedBoost', 'always', { power: 0.6 })),
  named('Springy', on(['double jump', 'double jumps', 'triple jump', 'extra jump', 'extra jumps', 'air jump', 'air jumps', 'jump higher',
    'jumps higher', 'higher jumps', 'high jump', 'super jump', 'big jump', 'bunny hop', 'bhop', 'jump boost', 'jump', 'jumps',
    'jumping', 'springs', 'spring boots', 'moon boots', 'leap', 'leaps', 'pogo jump'], 'jumpBoost', 'always', { power: 0.6 })),
  named('Floaty', on(['low gravity', 'lower gravity', 'less gravity', 'floaty', 'i float', 'makes me float', 'me float', 'float down',
    'fall slowly', 'fall slower', 'slow fall', 'slow falling', 'feather fall', 'featherfall', 'moon physics'], 'lowGravitySelf', 'always')),
  named('Gliding', on(['glide', 'glides', 'gliding', 'glider', 'hang glider', 'parachute', 'wings', 'wingsuit', 'fairy wings',
    'angel wings', 'cape'], 'glide', 'always')),
  named('Jet', on(['jetpack', 'jet pack', 'jetpacks', 'i can fly', 'can fly', 'let me fly', 'lets me fly', 'makes me fly', 'me fly',
    'fly', 'flying', 'flight', 'hover', 'hovering', 'rocket boots', 'jet boots', 'thrusters', 'levitate me', 'superman'],
  'jetpack', 'always', { power: 0.7 })),
  named('Dashing', on(['dash boost', 'dash further', 'dash farther', 'longer dash', 'longer dashes', 'better dash', 'faster dash',
    'faster dashes', 'super dash', 'dash distance', 'air dash', 'dash more', 'more dashes'], 'dashBoost', 'always')),
  on(['dash reset', 'dash resets', 'resets dash', 'resets my dash', 'reset dash', 'reset my dash', 'refreshes dash', 'refresh dash',
    'free dash', 'dash refresh', 'dash cooldown reset'], 'dashReset', 'onKill'),
  on(['ammo regenerates', 'ammo regen', 'ammo regeneration', 'regenerating ammo', 'regenerates ammo', 'self reloading', 'self loading',
    'refills ammo', 'refill ammo', 'ammo refill', 'gives ammo', 'give ammo', 'free ammo', 'ammo back', 'gets ammo back', 'refunds ammo',
    'ammo refund', 'restores ammo', 'reloads itself', 'auto reload', 'auto reloads', 'magic ammo'], 'ammoRefill', 'onTimer', { power: 0.3 }),
  on(['reload boost', 'reload buff', 'reload speed boost', 'faster reloads for', 'speed reload buff'], 'reloadBoost', 'always'),
  on(['max health', 'max health up', 'maximum health', 'max hp', 'more max health', 'more hearts', 'more health', 'extra hearts', 'extra heart',
    'extra health', 'bigger health bar', 'more hp', 'extra hp', 'health up', 'heart container', 'heart containers', 'more pips',
    'extra pips', 'bonus health', 'health boost', 'vitality', 'tanky', 'tankier', 'more life'], 'maxPipUp', 'onRoomStart'),
  on(['extra life', 'extra lives', 'one up', '1 up', 'second life', 'second chance', 'revive', 'revives', 'respawn',
    'nine lives', 'cheat death', 'cheats death', 'phoenix', 'resurrect', 'resurrection', 'come back to life', 'undying'],
  'extraLife', 'onRoomStart'),
  // "an invisible gun": the gun is hard to see, a look (the owner); the player turns invisible only when the words say so.
  look(['invisible', 'see through gun', 'transparent'], { faint: 1 }),
  on(['invisibility', 'makes me invisible', 'me invisible', 'i am invisible', 'im invisible', 'i turn invisible', 'makes you invisible', 'cloak', 'cloaking', 'cloaked', 'vanish', 'vanishes',
    'unseen', 'stealth mode', 'turn invisible', 'go invisible', 'predator cloak'], 'invisibility', 'always'),
  on(['makes me bigger', 'me bigger', 'makes me huge', 'me huge', 'makes me giant', 'me giant', 'i grow', 'grow me', 'grows me',
    'giant mode', 'mega mode', 'super size me', 'make me big', 'makes me big', 'me big', 'titan mode'], 'growSelf', 'always'),
  on(['makes me smaller', 'me smaller', 'makes me tiny', 'me tiny', 'shrink me', 'shrinks me', 'i shrink', 'tiny mode', 'mini me',
    'make me small', 'makes me small', 'me small'], 'shrinkSelf', 'always'),
  on(['pickup magnet', 'pickups fly to me', 'item magnet', 'loot magnet', 'coin magnet', 'attracts pickups', 'pulls pickups',
    'pulls loot', 'vacuums loot', 'vacuums pickups', 'magnet for pickups', 'collects pickups', 'grabs pickups'], 'magnet', 'always'),
  on(['double score', 'score multiplier', 'score boost', 'more score', 'more points', 'double points', 'bonus points', 'extra points',
    'triple score', 'points multiplier', 'combo multiplier', 'high score'], 'scoreMult', 'always'),
  on(['thorns', 'thorn armor', 'thorn armour', 'spiky armor', 'spiky armour', 'reflect damage', 'reflects damage', 'damage back',
    'hurts enemies that touch me', 'retaliate', 'retaliates', 'retaliation', 'cactus armor', 'porcupine', 'spiked armor'], 'thorns', 'always'),
  on(['armor', 'armour', 'armor plate', 'armour plate', 'plating', 'extra armor', 'body armor', 'kevlar', 'bulletproof vest',
    'armored', 'armoured', 'plate armor', 'chainmail'], 'armor', 'onRoomStart'),
  on(['stronger each room', 'stronger every room', 'stronger each fight', 'stronger every fight', 'stronger over time', 'ramps up',
    'ramping damage', 'scales up', 'permanent damage', 'stacking damage', 'stacks damage', 'grows stronger over time',
    'stronger each wave', 'stronger every wave', 'stronger the longer i play', 'snowballs'], 'rampDamage', 'onKill'),
  on(['rocket jumping', 'blast jump', 'blast jumping', 'explosive jump', 'self launch', 'rocket ride'],
    'rocketJump', 'onExpire', {}, { addRules: [fx('rocketJump', 'onHit')] }),
  { phrases: ['grapple', 'grapples', 'grappling', 'grappling hook', 'grapple hook', 'zipline', 'swing', 'swings', 'spiderman',
    'web swing', 'web swinging', 'pulls me to', 'pull me to', 'pulls me', 'zip to', 'hookshot', 'grappling shot'],
  apply: { addRules: impact('grapple') }, name: 'Grappling' },
  on(['blink', 'blinks', 'short teleport', 'flash step', 'phase step', 'shadow step', 'teleport dash', 'blink dash', 'dash teleports me'],
    'blink', 'onDash'),

  // ── Enemies and the world ──────────────────────────────────────────────────
  on(['hearts on kill', 'drop hearts', 'drops hearts', 'enemies drop hearts', 'enemies drop', 'drop pickups', 'drops pickups',
    'drops loot', 'drop loot', 'loot drops', 'drops items', 'drop items', 'drop health', 'drops health', 'health drops', 'health packs',
    'healthpacks', 'medkits', 'heart drops', 'heart pickups', 'hearts'], 'dropPickup', 'onKill', { count: 1 }),
  on(['drop shields', 'drops shields', 'shield drops', 'enemies drop shields', 'shield pickups'], 'dropPickup', 'onKill', { count: 2 }),
  on(['gold coins', 'coins on kill', 'drops coins', 'drop coins', 'money drops', 'drops money', 'cash drops', 'treasure', 'gems drop',
    'loot'], 'dropPickup', 'onKill', { count: 10 }),
  on(['powerups', 'power ups', 'power up drops', 'more powerups', 'more power ups', 'drops powerups', 'drop powerups', 'random powerups',
    'more drops', 'better drops', 'more loot', 'more pickups', 'luck', 'lucky', 'lucky drops', 'loot luck', 'rng', 'four leaf clover',
    'clover', 'horseshoe', 'rabbits foot'], 'luck', 'always'),
  on(['slow enemies', 'slows enemies', 'slowing enemies', 'enemies move slower', 'enemies slower', 'slower enemies', 'enemies slow',
    'slow everyone', 'slows everyone', 'slow everything', 'slows everything', 'slow them', 'slows them', 'slows', 'slowing', 'slow down',
    'slows down', 'molasses', 'sluggish enemies', 'cripple', 'cripples', 'crippling', 'hobble', 'hobbles', 'syrup', 'honey',
    'tar pit', 'frostbite slow', 'chill them', 'enemies are slower', 'makes enemies slow', 'makes enemies slower'], 'slowEnemies', 'onHit'),
  named('Dance', on(['dance', 'dances', 'dancing', 'makes enemies dance', 'make enemies dance', 'boogie', 'groove', 'grooving',
    'dance party', 'dance off', 'twerk', 'breakdance', 'conga', 'music notes', 'music note', 'notes', 'jukebox', 'rave'],
  'stunDance', 'onHit', {}, { look: { sound: 'chime', primary: '#ff4dd2', secondary: '#4dffea' } })),
  named('Polymorph', on(['polymorph', 'polymorphs', 'turns enemies into', 'turn enemies into', 'turns them into', 'turn them into',
    'into frogs', 'into sheep', 'into chickens', 'into critters', 'frog', 'frogs', 'toad', 'toads', 'sheep', 'lamb', 'critter', 'critters',
    'transmute', 'transmutes', 'transform', 'transforms', 'turns into a frog', 'baa'], 'polymorph', 'onHit', {},
  { look: colours('#5bd94a', '#ffffff') })),
  on(['fear', 'fears', 'scare', 'scares', 'scared', 'terrify', 'terrifies', 'terror', 'spook', 'spooks', 'flee', 'flees', 'run away',
    'runs away', 'makes enemies run', 'make enemies run', 'panic', 'intimidate', 'intimidates', 'intimidating', 'horrify', 'horrifies',
    'cower', 'coward', 'cowardly', 'retreat', 'boo'], 'fear', 'onHit'),
  { ...on(['corpse explosion', 'corpses explode', 'exploding corpses', 'bodies explode', 'dead enemies explode', 'volatile corpses',
    'corpse explode', 'explode on death', 'explodes on death', 'exploding enemies', 'enemies explode', 'death explosion'],
  'corpseExplode', 'onHit', { power: 0.6 }, { look: { sound: 'boom' } }), keepTriggers: true },
  { ...on(['spreads on death', 'spread on death', 'statuses spread', 'spreads to nearby', 'spreads to nearby enemies', 'infection spreads',
    'pass it on', 'passes it on', 'jumps on death', 'spreads when they die', 'spreads the effects', 'outbreak', 'epidemic', 'pandemic'],
  'chainOnDeath', 'onHit'), keepTriggers: true },
  on(['low gravity world', 'low gravity for everyone', 'everyone floats', 'moon gravity', 'zero g arena', 'space mode', 'moon mode',
    'gravity off', 'turn off gravity', 'turns off gravity', 'no gravity', 'world gravity', 'gravity field'], 'gravityWorld', 'always'),
  named('Timestop', on(['time freezes', 'time freeze', 'freeze time', 'freezes time', 'stop time', 'stops time', 'time stop', 'time stops',
    'stopwatch', 'za warudo', 'superhot', 'time only moves when i move', 'pause time', 'pauses time', 'frozen time'],
  'freezeTime', 'onKill', {}, { look: colours('#ffe08a', '#6b4cff') })),
  { ...on(['wall hack', 'wallhack', 'wallhacks', 'wall hacks', 'esp', 'x ray', 'xray', 'x ray vision', 'see through walls',
    'see enemies', 'see enemies through walls', 'radar', 'reveal', 'reveals', 'reveals enemies', 'sonar', 'echolocation', 'scan',
    'scans', 'scanner', 'detect', 'detects', 'detector', 'thermal', 'thermal vision', 'night vision', 'tracker vision', 'spot enemies'],
  'reveal', 'always', {}, { projectile: { flight: ['phasing'] } }), name: 'Seeing' },
  on(['enlarge', 'enlarges', 'embiggen', 'embiggens', 'makes enemies bigger', 'make enemies bigger', 'makes them bigger', 'bigger enemies',
    'enemies bigger', 'inflate enemies', 'inflates enemies', 'bloat', 'bloats', 'blow them up like a balloon'], 'enlarge', 'onHit'),
  on(['launch enemies', 'launches enemies', 'launch them', 'launches them', 'send flying', 'sends them flying', 'send them flying', 'uppercut',
    'uppercuts', 'into the air', 'sky high', 'to the moon', 'juggle', 'juggles', 'pop up', 'pops up', 'knock up', 'knocks up', 'knockup',
    'yeet them', 'yeets them', 'launcher hit', 'up in the air', 'airborne enemies', 'catapults enemies'], 'launchEnemy', 'onHit'),
  on(['yank', 'yanks', 'reel in', 'reels in', 'get over here', 'pulls them to me', 'pull them to me', 'drags them to me',
    'drag them to me', 'brings them to me', 'scorpion'], 'yank', 'onHit'),
  on(['bounty', 'bounties', 'price on', 'headhunter', 'head hunter', 'bounty hunter', 'reward', 'rewards'], 'bounty', 'onHit'),

  // ── Companions ─────────────────────────────────────────────────────────────
  named('Pet', on(['pet', 'pets', 'pet dog', 'pet cat', 'pet wolf', 'pet dragon', 'companion', 'companions', 'sidekick', 'familiar',
    'minion', 'minions', 'buddy', 'helper', 'guard dog', 'attack dog', 'hound', 'hounds', 'doggo', 'good boy', 'loyal', 'faithful companion', 'fetch', 'fetches', 'fetching'], 'summonPet', 'onRoomStart',
  { durationS: 20 })),
  named('Turret', on(['turret', 'turrets', 'sentry', 'sentries', 'sentry gun', 'auto turret', 'deploy a turret', 'deploys a turret',
    'place a turret', 'places turrets', 'deployable', 'gun emplacement', 'tower', 'towers'], 'summonTurret', 'onRoomStart')),
  named('Guardian', on(['guardian orbs', 'shield orbs', 'orbs around me', 'orbs that orbit me', 'orbs that circle me', 'spinning orbs',
    'floating orbs', 'protective orbs', 'wisps', 'will o wisps', 'fairies', 'fireflies', 'orbiting shields'],
  'summonOrbs', 'always')),
  named('Decoy', on(['decoy', 'decoys', 'hologram decoy', 'clone of me', 'fake me', 'distraction', 'distract', 'distracts', 'bait',
    'scarecrow', 'cardboard cutout', 'mirror image', 'body double', 'doppelganger', 'lure', 'lures'], 'summonDecoy', 'onDash')),

  // ── Handling ───────────────────────────────────────────────────────────────
  named('Two-Way', emitter(['shoots backwards', 'fires backwards', 'backwards', 'backward', 'rear gun', 'tail gun', 'both ways',
    'both directions', 'front and back', 'rear guard'], { rear: 1 })),
  named('Assisted', emitter(['auto aim', 'autoaim', 'aimbot', 'aim bot', 'aim assist', 'aim assisted', 'sticky aim', 'soft lock',
    'never misses', 'never ever misses', 'cant miss', 'perfect aim assist', 'aim lock', 'snaps to heads', 'auto target', 'auto targeting'], { aimAssist: 1, spreadDeg: 0 })),

  // ── Melee ──────────────────────────────────────────────────────────────────
  // A melee weapon swings (emitter 'melee'): cuts that reach MELEE_REACH_M through everything in
  // front and knock enemy shots away. Said as a thing that is shot ("shoots swords") it is not a swing:
  // the matcher keeps it a shot.
  { phrases: ['sword', 'swords', 'katana', 'sabre', 'saber', 'broadsword', 'longsword', 'greatsword', 'rapier', 'machete', 'scythe',
    'cleaver', 'halberd', 'slash', 'slashes', 'slashing', 'sword slash', 'excalibur', 'claymore sword', 'zweihander', 'cutlass',
    'scimitar', 'glaive sword'],
  // One strong slash: a narrow arc that hits hard, a little slower than a fist. No fire of its own.
  apply: { emitter: { kind: 'melee', count: 3, spreadDeg: 40, rate: 1.4, kick: 0.4 },
    projectile: { shape: 'shard', size: 0.35, speed: 40, lifeS: 0.3, damage: 40, flight: ['piercing'] },
    look: { ...STEEL, sound: 'whir', recoil: 'heavy', body: 'blade' } }, name: 'Blade' },
  { phrases: ['lightsaber', 'light saber', 'laser sword', 'beam sword', 'energy sword', 'plasma sword', 'deflects shots', 'deflects bullets',
    'deflect shots', 'deflect bullets', 'parry', 'parries', 'parrying'],
  apply: { emitter: { kind: 'melee', count: 5, spreadDeg: 60, rate: 3, kick: 0.1 },
    projectile: { shape: 'shard', size: 0.35, speed: 40, lifeS: 0.3, damage: 24, flight: ['piercing'] },
    addRules: [fx('burn', 'onHit', { power: 0.4 })], look: { primary: '#3df2ff', secondary: '#ffffff', sound: 'zap', recoil: 'float', body: 'blade' } },
  name: 'Saber' },
  { phrases: ['chainsaw', 'chain saw', 'chainsaws', 'buzzing saw', 'ripsaw'],
    apply: { emitter: { kind: 'melee', count: 1, spreadDeg: 20, rate: 10, magazine: 100, kick: 0.05, reach: 2.6 },
      projectile: { shape: 'disc', size: 0.3, speed: 40, lifeS: 0.3, damage: 6, flight: ['piercing'] },
      addRules: [fx('burn', 'onHit', { power: 0.4 })], look: { ...STEEL, sound: 'whir', recoil: 'snap', body: 'saw' } }, name: 'Chainsaw' },
  { phrases: ['boxing glove', 'boxing gloves', 'fist', 'fists', 'punch', 'punches', 'punching', 'brass knuckles', 'knuckles', 'knuckle',
    'gauntlet', 'gauntlets', 'power fist', 'falcon punch', 'one punch', 'haymaker', 'jab', 'jabs'],
  apply: { emitter: { kind: 'melee', count: 1, spreadDeg: 20, rate: 3, kick: 0.4, reach: 2 },
    projectile: { shape: 'sphere', size: 0.4, speed: 40, lifeS: 0.3, damage: 25, flight: ['piercing'] },
    addRules: [fx('push', 'onHit', { power: 0.8, radius: 2 })], look: { primary: '#e0262b', secondary: '#ffffff', sound: 'thump', recoil: 'heavy', body: 'fist' } },
  name: 'Punching' },
  { phrases: ['nunchucks', 'nunchuck', 'nunchaku', 'nunchucku', 'bo staff', 'club', 'clubs', 'crowbar', 'pipe wrench', 'wrench',
    'frying pan', 'golf club', 'cricket bat', 'baseball bat', 'bat swing', 'cane', 'stick', 'sticks', 'tonfa', 'baton'],
  apply: { emitter: { kind: 'melee', count: 3, spreadDeg: 45, rate: 3.5, kick: 0.3 },
    projectile: { shape: 'cube', size: 0.3, speed: 40, lifeS: 0.3, damage: 16, flight: ['piercing'] },
    addRules: [fx('push', 'onHit', { power: 0.4, radius: 1.5 })], look: { sound: 'thump', recoil: 'snap', body: 'hammer' } }, name: 'Bashing' },
  { phrases: ['hammer', 'hammers', 'mallet', 'sledgehammer', 'sledge hammer', 'warhammer', 'war hammer', 'gavel', 'mace', 'flail',
    'morning star', 'maul'],
  apply: { emitter: { kind: 'melee', count: 1, spreadDeg: 40, rate: 0.9, kick: 0.9, reach: 3.4 },
    projectile: { shape: 'cube', size: 0.4, speed: 40, lifeS: 0.3, damage: 45, flight: ['piercing'] },
    addRules: [fx('push', 'onHit', { power: 0.8, radius: 2.5 })],
    look: { sound: 'thump', recoil: 'heavy', body: 'hammer' } }, name: 'Hammer' },
  on(['smashes the ground', 'smash the ground', 'slams the ground', 'slam the ground', 'ground smash', 'smash', 'smashes', 'smashing',
    'slam', 'slams', 'slamming', 'crush', 'crushes', 'crushing', 'stomp', 'stomps'], 'explode', 'onHit', { power: 0.4, radius: 4 },
  { addRules: [fx('push', 'onHit', { power: 0.6, radius: 4 })], look: { sound: 'boom', recoil: 'heavy' } }),

  // ── Matter and creature parts (sim/matter.ts): words that ask for them by name ──
  on(['knock down', 'knocks down', 'knocks enemies down', 'knocks them down', 'knock over', 'knocks over', 'knocks them over',
    'knocks enemies over', 'topple', 'topples', 'toppling', 'trips enemies', 'trips them', 'bowls them over', 'bowls over'], 'knockDown'),
  on(['sticky', 'glue', 'goo', 'slime', 'superglue', 'super glue', 'glue gun', 'gluey', 'glues them', 'glues enemies', 'sticks them down',
    'glues them down'], 'glue', 'onHit', { power: 0.5 }),
  on(['repel aura', 'repelling aura', 'repel field', 'keeps enemies away', 'keeps them away', 'keep enemies away', 'keep away',
    'stink aura'], 'repelAura', 'onHit', { radius: 3, durationS: 3 }),
  on(['splinter', 'splinters', 'splintering', 'shatters into shards', 'breaks into shards', 'glass shards', 'shatters on impact'],
    'shatter', 'onHit', { count: 4 }),
  on(['leaves a puddle', 'puddles', 'slick', 'oil slick', 'spill', 'spills', 'slippery puddle', 'splat puddle'], 'puddle', 'onExpire',
    { power: 0.6, radius: 2.5, durationS: 5 }),
  on(['gas cloud', 'gas clouds', 'stink cloud', 'cloud of gas', 'smoke bomb', 'smoke cloud', 'fart cloud'], 'gasCloud', 'onExpire',
    { radius: 3, durationS: 5, count: 2 }),
  on(['envenom', 'envenoms', 'stacking poison', 'poison stacks', 'poison over time'], 'poison', 'onHit', { power: 1, durationS: 4 }, { look: POISON }),
  on(['blind', 'blinds', 'blinding', 'blinded', 'blinds enemies', 'blinds them', 'pocket sand', 'sand in the eyes', 'flash blind', 'blinding flash'], 'blind', 'onHit', { durationS: 3 }),
  on(['becomes a creature', 'becomes creatures', 'creature launcher', 'living ammo', 'living bullets', 'biting critter', 'biting critters'],
    'critter', 'onHit', { durationS: 4 }),
  on(['eat', 'eats', 'eating', 'devour', 'devours', 'devouring', 'munch', 'munches', 'gobble', 'gobbles'], 'eat'),
  on(['ground slam', 'groundpound', 'body slam', 'belly flop'], 'slam', 'onHit', { power: 0.8, radius: 3.5 }),
  projectile(['slides', 'sliding', 'slide', 'skids', 'skidding', 'along the floor', 'along the ground', 'floor sliding'], { flight: ['sliding'] }),
  emitter(['squirt', 'squirts', 'squirting', 'squirter', 'arcing stream', 'spurt', 'spurts', 'gush', 'gushes', 'dribble', 'dribbles'],
    { kind: 'stream', rate: 14 }),

  // ── Things a gun is or shoots ──────────────────────────────────────────────
  // A noun the player names gets a behaviour of its own (its emoji is the shot: GLYPHS). The concept
  // engine adds what these things are on top of these readings (concept: 'merge').
  ...things([
  on(['chicken', 'chickens', 'hen', 'hens', 'rooster', 'roosters', 'angry chickens', 'angry birds', 'duck', 'ducks', 'goose', 'geese',
    'turkey', 'peck', 'pecks', 'pecking'], 'push', 'onHit', { power: 0.3, radius: 1 }),
  // A cat or a dog is the creature it is (creatures.ts: it flies straight, or lands and chases): no mark nobody asked for.
  projectile(['cat', 'cats', 'kitten', 'kittens', 'kitty', 'tiger', 'tigers', 'lion', 'lions', 'meow'], { speed: 70 }),
  on(['scratch', 'scratches', 'claw', 'claws', 'pounce', 'pounces'], 'mark', 'onHit', { power: 0.4 }, { projectile: { speed: 70 } }),
  projectile(['dog', 'dogs', 'puppy', 'puppies', 'pupper', 'woof', 'bark', 'barks'], {}),
  on(['spaghetti', 'noodle', 'noodles', 'pasta', 'ramen', 'linguine', 'udon', 'tangle', 'tangles', 'tangled'], 'slowEnemies', 'onHit', {},
    { projectile: { flight: ['sticky'] }, look: colours('#ffd88a', '#d1452a') }),
  on(['mirror', 'mirrors', 'magic mirror', 'reflection', 'reflective', 'reflect', 'reflects', 'looking glass', 'mirrored'], 'ricochet', 'onHit',
    {}, { look: colours('#e6f7ff', '#9ad7ff') }),
  on(['yell', 'yells', 'yelling', 'scream', 'screams', 'screaming', 'shout', 'shouts', 'shouting', 'roar', 'roars', 'roaring', 'howl',
    'howls', 'shriek', 'shrieks', 'screech', 'loud noises', 'war cry', 'battle cry'], 'fear', 'onHit', {},
  { addRules: [fx('push', 'onHit', { power: 0.3, radius: 2 })], look: { sound: 'boom' } }),
  on(['rainbow', 'rainbows', 'prismatic', 'spectrum', 'refract', 'refracts'], 'split', 'onHit', { count: 3 },
    { look: { primary: '#ff4d4d', secondary: '#4dd2ff', sound: 'chime' } }),
  projectile(['banana', 'bananas', 'banana peel', 'banana peels', 'boomerang banana'], { flight: ['boomerang'] },
    { look: colours('#ffe14d', '#8a6d00') }),
  on(['pizza', 'pizzas', 'cookie', 'cookies', 'donut', 'donuts', 'doughnut', 'burger', 'burgers', 'taco', 'tacos', 'cake', 'cakes',
    'cheese', 'sandwich', 'sandwiches', 'candy', 'snack', 'snacks', 'food', 'fruit', 'apple', 'apples', 'carrot', 'carrots', 'potato',
    'potatoes', 'hotdog', 'hot dog', 'fries', 'sushi', 'pie', 'pies', 'bread', 'bagel', 'muffin', 'cupcake', 'cupcakes'], 'heal', 'onKill',
  { power: 0.3 }),
  on(['email', 'emails', 'mail', 'letter', 'letters', 'envelope', 'envelopes', 'package', 'packages', 'parcel', 'delivery', 'spam'],
    'mark', 'onHit', { power: 0.3 }),
  on(['fish', 'fishes', 'trout', 'salmon', 'tuna', 'cod', 'herring', 'slap', 'slaps'], 'push', 'onHit', { power: 0.4, radius: 1.5 },
    { look: WATER }),
  on(['money', 'cash', 'dollar', 'dollars', 'bills', 'make it rain', 'bling bling', 'payday', 'rich man'], 'dropPickup', 'onKill', { count: 10 },
    { look: colours('#2fbf4a', '#e8ffe8') }),
  on(['flower', 'flowers', 'petal', 'petals', 'rose', 'roses', 'bouquet', 'daisy', 'tulip', 'flower power'], 'charm', 'onHit', { power: 0.3 },
    { look: colours('#ff8fd1', '#7dff9a') }),
  // Poop and farts: the concept engine reads them from what they are made of (concept: 'replace'); this is the fallback.
  { ...on(['poop', 'poo', 'dung', 'manure'], 'zone', 'onHit', { power: 0.2, radius: 2.5, durationS: 3 },
    { addRules: [fx('slowEnemies', 'onHit', { power: 0.4 })], look: colours('#7a4a1e', '#b07a3c') }), concept: 'replace' },
  { ...on(['fart', 'farts', 'farting', 'toot'], 'zone', 'onHit', { power: 0.25, radius: 2.5, durationS: 3 }), concept: 'replace' },
  on(['stink', 'stinky', 'smelly', 'stench'], 'zone', 'onHit', { power: 0.2, radius: 2.5, durationS: 3 },
    { addRules: [fx('slowEnemies', 'onHit', { power: 0.4 })], look: colours('#7a4a1e', '#b07a3c') }),
  on(['book', 'books', 'dictionary', 'encyclopedia', 'textbook', 'novel', 'tome'], 'push', 'onHit', { power: 0.4, radius: 1.5 }),
  on(['shoe', 'shoes', 'boot', 'boots', 'sock', 'socks', 'sneaker', 'sneakers', 'slipper', 'slippers', 'sandal'], 'push',
    'onHit', { power: 0.5, radius: 1.5 }),
  on(['unicorn', 'unicorns', 'horn', 'horns', 'narwhal'], 'confetti', 'onHit', {}, {
    look: { primary: '#ffb3f0', secondary: '#b3e5ff', sound: 'chime' } }),
  on(['robot', 'robots', 'robotic', 'mech', 'mecha', 'android', 'cyborg', 'terminator'], 'shock', 'onHit', { power: 0.3 },
    { look: { primary: '#9ca3af', secondary: '#00f0ff', sound: 'zap' } }),
  on(['alien', 'aliens', 'ufo beam', 'abduct', 'abducts', 'abduction', 'extraterrestrial', 'martian'], 'launchEnemy', 'onHit', {},
    { look: colours('#7dff6b', '#1a1a1a') }),
  on(['tooth', 'teeth', 'fang', 'fangs', 'jaw'], 'leech', 'onHit', { power: 0.3 }),
  on(['eye', 'eyes', 'eyeball', 'eyeballs', 'all seeing', 'third eye', 'gaze', 'stare'], 'mark', 'onHit', { power: 0.4 },
    {}),
  on(['snowflake', 'snowflakes', 'flurry of snow', 'snowstorm'], 'freeze', 'onHit', { power: 0.4 }, { look: ICE }),
  on(['dinosaur', 'dinosaurs', 'dino', 'dinos', 't rex', 'trex', 'raptor', 'raptors', 'godzilla', 'kaiju'], 'push', 'onHit',
    { power: 0.6, radius: 2 }, { projectile: { damage: 18 }, look: { sound: 'boom', recoil: 'heavy' } }),
  on(['mouse', 'mice', 'rat', 'rats', 'rodent', 'rodents', 'hamster', 'hamsters', 'squirrel', 'squirrels'], 'burn', 'onHit',
    { power: 0.2 }, { projectile: { speed: 70 }, emitter: { count: 3, spreadDeg: 20 } }),
  on(['cow', 'cows', 'moo', 'bull', 'bulls', 'ox', 'buffalo', 'rhino', 'rhinos', 'charge at', 'stampede'], 'push', 'onHit',
    { power: 0.7, radius: 2 }, { look: { sound: 'thump', recoil: 'heavy' } }),
  on(['pig', 'pigs', 'mud', 'muddy', 'hog', 'hogs', 'boar'], 'slowEnemies', 'onHit', { power: 0.4 }, { look: colours('#ffb3c6', '#7a4a1e') }),
  on(['bear', 'bears', 'grizzly', 'panda', 'pandas', 'gorilla', 'gorillas'], 'push', 'onHit', { power: 0.6, radius: 2 },
    { projectile: { damage: 18 } }),
  on(['monkey', 'monkeys', 'ape', 'apes', 'chimp', 'baboon'], 'ricochet', 'onHit', {}, { projectile: { flight: ['bouncing'] } }),
  on(['penguin', 'penguins', 'seal', 'seals', 'walrus'], 'freeze', 'onHit', { power: 0.3 }, { look: ICE }),
  ]),
  // A mood ("angry", "mad") is flavour only (intent.ts MOOD_RE); a beast's rage is a kill boost.
  on(['rabid', 'feral', 'wild', 'raging'], 'damageBoost', 'onKill', { power: 0.4 }),

  // ── Look only ──────────────────────────────────────────────────────────────
  look(['quiet', 'quieter', 'silent', 'silenced', 'suppressed', 'suppressor', 'silencer', 'stealth', 'stealthy', 'ninja', 'assassin', 'sneaky',
    'covert'], { sound: 'pew', recoil: 'none', primary: '#2b2b2b', secondary: '#5a5a5a' }),
  look(['loud', 'thunderous', 'deafening', 'booming', 'noisy', 'earsplitting'], { sound: 'boom', recoil: 'heavy' }),
  look(['magic', 'magical', 'wizard', 'sorcery', 'sorcerer', 'mage', 'arcane', 'spell', 'spells', 'enchanted', 'mystic', 'mystical',
    'witch', 'witchy', 'fairy', 'fae', 'runic', 'occult'], { sound: 'chime', body: 'orb', recoil: 'float', primary: '#9b5cff', secondary: '#5ce1ff' }),
  look(['sci fi', 'scifi', 'futuristic', 'future', 'cyber', 'cyberpunk', 'neon', 'hologram', 'holographic', 'synth', 'synthwave',
    'tron', 'alien tech', 'space age'], { sound: 'zap', primary: '#00f0ff', secondary: '#ff00c8' }),
  look(['pew pew', 'pew', 'toy', 'toys', 'cartoon', 'cartoony', 'plastic'], { sound: 'pew', primary: '#ffd84d', secondary: '#ff4d4d' }),
  look(['gold', 'golden', 'shiny', 'luxury', 'luxurious', 'royal', 'king', 'kings', 'queen', 'queens', 'rich', 'bling'], GOLD),
  look(['military', 'tactical', 'combat', 'soldier', 'commando', 'camo', 'camouflage', 'special forces'], { primary: '#4b5320', secondary: '#c2b280',
    recoil: 'snap' }),
  look(['cowboy', 'western', 'wild west', 'outlaw', 'sheriff', 'bandit'], { primary: '#8b5a2b', secondary: '#d9b382', sound: 'boom' }),
  look(['pirate', 'pirates', 'buccaneer', 'captain'], { primary: '#5a3a1a', secondary: '#c9a227', sound: 'boom' }),
  look(['steampunk', 'clockwork', 'brass', 'victorian'], { primary: '#b5803a', secondary: '#5a3d1e', sound: 'whir', body: 'blocky' }),
  look(['cute', 'adorable', 'kawaii', 'fluffy', 'pastel', 'sweet', 'uwu'], { primary: '#ffb3d9', secondary: '#b3e5ff', sound: 'chime',
    recoil: 'float' }),
  look(['scary', 'evil', 'demonic', 'demon', 'hell', 'hellish', 'doom', 'satanic', 'sinister', 'creepy', 'spooky', 'halloween',
    'horror'], { primary: '#5c0000', secondary: '#ff2a00' }),
  look(['cosmic', 'galaxy', 'galactic', 'nebula', 'astral', 'celestial', 'starry', 'universe'], { primary: '#2a0a5c', secondary: '#ff7af5' }),
  look(['nature', 'natural', 'forest', 'leaf', 'leaves', 'plant', 'plants', 'jungle', 'druid'], { primary: '#3d8b37',
    secondary: '#a5d66f' }),
  look(['colorful', 'colourful', 'pride', 'psychedelic', 'trippy'], { primary: '#ff4d4d', secondary: '#4dd2ff' }),
  look(['red', 'crimson', 'scarlet'], { primary: '#e0262b' }),
  look(['blue', 'azure', 'navy', 'cobalt'], { primary: '#2f6bff' }),
  look(['green', 'emerald', 'lime'], { primary: '#2fbf4a' }),
  look(['purple', 'violet', 'lavender', 'magenta'], { primary: '#8b3dff' }),
  look(['pink', 'hot pink', 'rose gold'], { primary: '#ff5aa8' }),
  look(['orange', 'amber', 'tangerine'], { primary: '#ff8a1f' }),
  look(['yellow', 'lemon yellow', 'banana yellow'], { primary: '#ffe032' }),
  look(['black', 'jet black', 'onyx', 'midnight'], { primary: '#1a1a1a' }),
  look(['white', 'ivory', 'pearl white', 'snow white'], { primary: '#f5f5f5' }),
  look(['silver', 'chrome', 'metal', 'metallic'], { primary: '#c0c4cc', secondary: '#6b7280' }),
  look(['brown', 'bronze', 'copper', 'rust', 'rusty', 'wooden', 'wood'], { primary: '#8b5a2b', secondary: '#c9853f' }),
  look(['grey', 'gray', 'slate', 'graphite', 'gunmetal'], { primary: '#6b7280', secondary: '#9ca3af' }),
  look(['cyan', 'teal', 'turquoise', 'aqua blue'], { primary: '#19d3c5' }),
];

/** Noun → emoji for the projectile glyph. Every glyph is at most two code points. */
export const GLYPHS: Readonly<Record<string, string>> = {
  hotdog: '🌭', email: '✉️', mail: '✉️', letter: '✉️', envelope: '✉️', bee: '🐝', fish: '🐟', cat: '🐱', kitten: '🐱', dog: '🐶', puppy: '🐶',
  heart: '❤️', star: '⭐', skull: '💀', money: '💵', cash: '💵', dollar: '💵', coin: '🪙', pizza: '🍕', banana: '🍌', apple: '🍎',
  rocket: '🚀', bomb: '💣', ghost: '👻', duck: '🦆', chicken: '🐔', frog: '🐸', snake: '🐍', spider: '🕷️', bird: '🐦', egg: '🥚',
  cookie: '🍪', donut: '🍩', burger: '🍔', taco: '🌮', cake: '🎂', flower: '🌸', poop: '💩', music: '🎵', note: '🎵', book: '📖',
  sword: '🗡️', knife: '🔪', knives: '🔪', shoe: '👟', sock: '🧦', brick: '🧱', bat: '🦇', shark: '🦈', unicorn: '🦄', robot: '🤖',
  alien: '👽', cheese: '🧀', potato: '🥔', carrot: '🥕', tooth: '🦷', teeth: '🦷', eye: '👁️', balloon: '🎈', snowflake: '❄️',
  dinosaur: '🦖', mouse: '🐭', mice: '🐭', rat: '🐀', cow: '🐮', pig: '🐷', bear: '🐻', monkey: '🐵', penguin: '🐧',
  bubble: '🫧',
};

/**
 * Mood and everyday words → emoji, used only for a thematic prompt (one with no
 * mechanical words), so "a monday morning" fires coffee but "a monday morning
 * shotgun" stays a shotgun.
 */
export const THEME_GLYPHS: Readonly<Record<string, string>> = {
  regret: '😔', regrets: '😔', sad: '😢', sadness: '😢', sorrow: '😢', tears: '😢', grief: '😢', lonely: '😢',
  monday: '☕', mondays: '☕', morning: '☕', mornings: '☕', tea: '🍵', cup: '☕',
  anxiety: '😰', stress: '😰', worry: '😰', panic: '😰', scared: '😱', fear: '😱',
  tired: '😴', sleepy: '😴', boredom: '🥱', bored: '🥱', hangover: '🤕', headache: '🤕',
  deadline: '⏰', deadlines: '⏰', alarm: '⏰', late: '⏰', homework: '📚', exam: '📝', exams: '📝', taxes: '🧾', tax: '🧾',
  bill: '🧾', bills: '🧾', meeting: '📅', meetings: '📅', traffic: '🚗', idea: '💡', ideas: '💡', dream: '💭', dreams: '💭',
  feeling: '💭', feelings: '💭', thought: '💭', thoughts: '💭', grandma: '👵', grandmas: '👵', cooking: '🍲', soup: '🍲',
  anger: '😠', angry: '😠', joyless: '😐', meh: '😐', vibes: '✨', nostalgia: '📼', memories: '📼', memory: '📼',
};

/**
 * What a thematic prompt's gun does, picked by a hash of its text: mild, safe
 * effects only (see matcher.ts, theme).
 */
export const THEME_EFFECTS: readonly Rule[] = [
  fx('push', 'onHit', { power: 0.3, radius: 2 }),
  fx('freeze', 'onHit', { power: 0.3, durationS: 1 }),
  fx('burn', 'onHit', { power: 0.3 }),
  fx('mark', 'onHit', { power: 0.3 }),
  fx('ricochet', 'onHit'),
  fx('split', 'onHit', { count: 2 }),
  fx('leech', 'onHit', { power: 0.3 }),
  fx('gravityFlip', 'onHit', { power: 0.3, radius: 2 }),
];

/** Body, recoil and sound sets for a thematic prompt; none is the starter's pistol/snap/pew. */
export const THEME_LOOKS: readonly Pick<Look, 'body' | 'recoil' | 'sound'>[] = [
  { body: 'orb', recoil: 'float', sound: 'chime' },
  { body: 'blocky', recoil: 'snap', sound: 'whir' },
  { body: 'long', recoil: 'heavy', sound: 'boom' },
  { body: 'wide', recoil: 'heavy', sound: 'thump' },
  { body: 'pistol', recoil: 'float', sound: 'zap' },
  { body: 'orb', recoil: 'none', sound: 'pew' },
  { body: 'long', recoil: 'snap', sound: 'zap' },
  { body: 'blocky', recoil: 'float', sound: 'thump' },
];
