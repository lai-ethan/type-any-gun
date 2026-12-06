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
  /** Emitter values the gun ends with at least ("full auto" fires at least 8 a second, whatever the noun). */
  atLeast?: { rate?: number };
  /**
   * For a thing that is shot (payload): the gun's noun when the text names no weapon,
   * no child and no shot object ("mines" → "Minelayer"). A `*` stands for the typed
   * phrase in the singular ("c4" → "C4 Launcher"). See name.ts, shortName.
   */
  noun?: string;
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
/** Burning sparks a firework bursts into. */
const SPARK = child('Spark', { spreadDeg: 60 }, { shape: 'sphere', size: 0.08, speed: 14, lifeS: 0.6, damage: 4 },
  [fx('burn', 'onHit', { power: 0.3 })], { primary: '#ff3df2', secondary: '#ffe14d', sound: 'chime' });
/** Chicks that hatch from an egg and peck at the nearest enemy. */
const CHICK = child('Chick', { spreadDeg: 40 },
  { shape: 'glyph', glyph: '🐥', size: 0.15, speed: 15, lifeS: 2, damage: 5, flight: ['homing'] }, [],
  { primary: '#ffe14d', secondary: '#ff9a1f', sound: 'chime' });

/** Weapon nouns. The first one in the text sets the gun's base, on top of STARTER. */
export const ARCHETYPES: LexiconEntry[] = [
  { phrases: ['pistol', 'handgun', 'revolver', 'six shooter', 'glock', 'sidearm', 'derringer', 'peashooter'],
    apply: { emitter: { kind: 'single' }, look: { body: 'pistol', sound: 'pew', recoil: 'snap' } } },
  { phrases: ['magnum', 'hand cannon', 'desert eagle'],
    apply: { emitter: { kind: 'single', rate: 2, magazine: 6, kick: 0.7 }, projectile: { damage: 30, speed: 80 },
      look: { body: 'pistol', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['shotgun', 'scattergun', 'blunderbuss', 'boomstick', 'double barrel'],
    apply: { emitter: { kind: 'spread', rate: 1.2, count: 8, spreadDeg: 25, magazine: 6, reloadS: 1.8, kick: 0.7 },
      projectile: { size: 0.1, damage: 8, speed: 50, lifeS: 0.8 }, look: { body: 'wide', sound: 'thump', recoil: 'heavy' } } },
  { phrases: ['sniper', 'sniper rifle', 'marksman rifle', 'long rifle', 'musket', 'flintlock'],
    apply: { emitter: { kind: 'single', rate: 0.8, magazine: 5, reloadS: 2.2, kick: 0.8 },
      projectile: { size: 0.08, damage: 60, speed: 120, lifeS: 3 }, look: { body: 'long', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['minigun', 'gatling', 'gatling gun', 'chaingun', 'chain gun', 'machine gun', 'machinegun', 'lmg'],
    apply: { emitter: { kind: 'single', rate: 15, magazine: 150, reloadS: 3, spreadDeg: 6, kick: 0.15 },
      projectile: { size: 0.1, damage: 5, speed: 70 }, look: { body: 'blocky', sound: 'whir', recoil: 'snap' } } },
  { phrases: ['smg', 'uzi', 'submachine gun', 'sub machine gun', 'tommy gun', 'machine pistol'],
    apply: { emitter: { kind: 'single', rate: 11, magazine: 35, reloadS: 1.4, spreadDeg: 4, kick: 0.2 },
      projectile: { size: 0.1, damage: 6 }, look: { body: 'pistol', sound: 'pew', recoil: 'snap' } } },
  { phrases: ['rifle', 'assault rifle', 'ak47', 'ak', 'carbine', 'battle rifle', 'burst rifle', 'm16'],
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
    apply: { emitter: { kind: 'charge', chargeS: 1, rate: 1.5, magazine: 1, reloadS: 0.6, kick: 0.1 },
      projectile: { shape: 'shard', size: 0.1, damage: 35, speed: 70, gravity: 0.3, lifeS: 3, flight: ['piercing'] },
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
  { phrases: ['cannon', 'artillery', 'howitzer'],
    apply: { emitter: { kind: 'charge', chargeS: 1.5, rate: 0.7, magazine: 1, reloadS: 1.5, kick: 0.9 },
      projectile: { size: 0.5, damage: 50, speed: 40, gravity: 0.4, lifeS: 3 }, look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['cannonball', 'cannon ball'],
    apply: { emitter: { kind: 'charge', chargeS: 1.5, rate: 0.7, magazine: 1, reloadS: 1.5, kick: 0.9 },
      projectile: { size: 0.5, damage: 40, speed: 40, gravity: 0.4, lifeS: 3 }, addRules: boom(0.5, 3),
      look: { body: 'wide', sound: 'boom', recoil: 'heavy' } } },
  { phrases: ['flamethrower', 'flame thrower', 'flamer'],
    apply: { emitter: { kind: 'spread', rate: 12, count: 6, spreadDeg: 15, magazine: 100, reloadS: 2.5, kick: 0.05 },
      projectile: { size: 0.3, damage: 2, speed: 18, lifeS: 0.6 }, addRules: [fx('burn', 'onHit', { power: 0.4 })],
      look: { body: 'blocky', sound: 'whir', recoil: 'none', ...FIRE } } },
  { phrases: ['water gun', 'squirt gun', 'super soaker', 'water pistol'],
    apply: { emitter: { kind: 'beam', rate: 10, magazine: 80, kick: 0 }, projectile: { damage: 1, speed: 90, lifeS: 0.8 },
      addRules: [fx('push', 'onHit', { power: 0.3, radius: 1 })], look: { body: 'blocky', sound: 'whir', recoil: 'none', ...WATER } } },
  { phrases: ['slingshot', 'catapult', 'trebuchet'],
    apply: { emitter: { kind: 'thrown', rate: 1.5, magazine: 10 }, projectile: { size: 0.2, damage: 14, speed: 30, gravity: 0.8 },
      look: { body: 'pistol', sound: 'thump', recoil: 'float' } } },
  { phrases: ['wand', 'staff', 'magic staff', 'scepter', 'sceptre', 'spellbook'],
    apply: { emitter: { kind: 'single', rate: 3, kick: 0.05 }, projectile: { size: 0.2, speed: 40, flight: ['homing'] },
      look: { body: 'orb', sound: 'chime', recoil: 'float' } } },
  { phrases: ['nail gun', 'nailgun', 'staple gun', 'dart gun', 'needle gun', 'needler', 'blowgun', 'blow gun', 'blowpipe', 'dart blower'],
    apply: { emitter: { kind: 'single', rate: 8, magazine: 50, kick: 0.1 }, projectile: { shape: 'shard', size: 0.06, damage: 6, speed: 80, flight: ['piercing'] },
      look: { body: 'blocky', sound: 'pew', recoil: 'snap' } } },
  { phrases: ['harpoon', 'harpoon gun', 'speargun', 'spear gun', 'grappling gun'],
    apply: { emitter: { kind: 'charge', chargeS: 0.5, rate: 1, magazine: 1, reloadS: 1 },
      projectile: { shape: 'shard', size: 0.15, damage: 25, speed: 50, gravity: 0.2 },
      addRules: [fx('pull', 'onHit', { power: 0.6, radius: 2 })], look: { body: 'long', sound: 'thump', recoil: 'heavy' } } },
  { phrases: ['shuriken', 'throwing stars', 'throwing knives', 'kunai'],
    apply: { emitter: { kind: 'thrown', rate: 3, count: 3, spreadDeg: 15, magazine: 12 },
      projectile: { shape: 'disc', size: 0.12, damage: 12, speed: 45, gravity: 0.1, flight: ['piercing'] },
      addRules: [fx('burn', 'onHit', { power: 0.2 })], look: { body: 'pistol', sound: 'whir', recoil: 'none', ...STEEL } } },
];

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
    'solar system', 'turret', 'turrets', 'sentry', 'sentries', 'sentry gun', 'auto turret'], 'spawn', 'onFire', { count: 1 }),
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
    'strike from above'],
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
    'noclip', 'wallhack', 'wall hack', 'wallhacks', 'wallbang', 'wallbangs', 'wall piercing', 'x ray', 'xray', 'intangible',
    'ethereal'], { flight: ['phasing'] }),
  name: 'Phase',
};

/** Strikes one airstrike calls down. */
export const AIRSTRIKE_SHELLS = 3;

/** The parts lexicon. Order matters only between phrases of equal length. */
export const LEXICON: LexiconEntry[] = [
  // ── Fire and heat ──────────────────────────────────────────────────────────
  on(['fire', 'fiery', 'flame', 'flaming', 'burn', 'burning', 'burns', 'blaze', 'blazing', 'incendiary', 'scorch', 'scorching',
    'pyro', 'hot', 'red hot', 'ignite', 'ignites', 'on fire', 'sets enemies on fire', 'set on fire'], 'burn', 'onHit', {}, { look: FIRE }),
  on(['inferno', 'hellfire', 'firestorm', 'wildfire'], 'burn', 'onHit', { power: 1 }, { look: FIRE }),
  on(['lava', 'magma', 'molten', 'volcano', 'volcanic'], 'burn', 'onHit', { power: 0.7 },
    { look: FIRE, addRules: [fx('zone', 'onHit', { power: 0.4, radius: 2, durationS: 3 })] }),
  on(['napalm', 'fire trail', 'burning ground', 'fire on the ground', 'leaves fire', 'leave fire', 'leaves fire behind', 'floor is lava',
    'the floor is lava'], 'zone', 'onHit', { power: 0.5, radius: 3, durationS: 4 },
    { look: FIRE, addRules: [fx('burn', 'onHit')] }),
  { phrases: ['fireball', 'fire ball'], apply: { look: FIRE, projectile: { size: 0.3, shape: 'sphere' },
    addRules: [...boom(0.4, 2.5), fx('burn', 'onHit')] }, keepTriggers: true },
  // A big slow falling rock that goes off where it lands.
  payload(['meteor', 'meteorite', 'asteroid', 'comet', 'shooting star', 'falling star', 'meteor strike'], {
    projectile: { shape: 'sphere', size: 0.6, speed: 30, gravity: 0.6, lifeS: 4 },
    addRules: [...boom(0.7, 4), fx('burn', 'onHit', { power: 0.4 })], look: { ...FIRE, ...EXPLOSIVE } }),
  // A thrown bottle that leaves fire wherever it breaks.
  payload(['molotov', 'molotov cocktail', 'firebomb', 'fire bomb', 'incendiary grenade', 'napalm bomb', 'petrol bomb'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.3, speed: 20, gravity: 1, lifeS: 3 },
    addRules: [...impact('zone', { power: 0.5, radius: 3, durationS: 4 }), ...impact('burn', { power: 0.5, radius: 3 })],
    look: { ...FIRE, sound: 'thump' } }, '* Lobber'),
  on(['dragon', 'dragons breath', 'dragon breath'], 'burn', 'onHit', { power: 0.8 },
    { look: FIRE, emitter: { count: 5, spreadDeg: 20 } }),
  on(['solar', 'sun', 'sunlight', 'sunbeam', 'holy', 'divine', 'radiant', 'angelic', 'heavenly', 'smite'], 'burn', 'onHit', { power: 0.4 },
    { look: { ...HOLY, sound: 'chime' }, addRules: [fx('mark', 'onHit')] }),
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
    { look: { ...LIGHTNING, sound: 'zap' }, addRules: [fx('slowTime', 'onHit', { power: 0.3 })] }),
  on(['taser', 'stun gun', 'shock baton'], 'shock', 'onHit', { power: 0.3 },
    { look: { ...LIGHTNING, sound: 'zap' }, addRules: [fx('freeze', 'onHit', { power: 0.3, durationS: 1 })] }),

  // ── Poison, acid, gas ──────────────────────────────────────────────────────
  on(['poison', 'poisonous', 'poisoned', 'poisoning', 'toxic', 'toxin', 'toxins', 'venom', 'venomous', 'snake venom', 'deadly nightshade',
    'poision', 'posion'], 'burn', 'onHit',
    { power: 0.5, durationS: 3 }, { look: POISON }),
  on(['acid', 'acidic', 'corrosive', 'corrode', 'corrodes', 'caustic', 'melt', 'melts', 'melting', 'dissolve', 'dissolves'], 'mark',
    'onHit', { power: 0.6 }, { look: ACID, addRules: [fx('burn', 'onHit', { power: 0.4 })] }),
  on(['gas', 'poison gas', 'toxic cloud', 'cloud', 'smoke', 'fumes', 'miasma', 'smog', 'spores', 'fart'], 'zone', 'onHit',
    { power: 0.3, radius: 3, durationS: 4 }, { look: POISON }),
  on(['radiation', 'radioactive', 'nuclear waste', 'uranium', 'irradiated', 'chernobyl'], 'zone', 'onHit',
    { power: 0.4, radius: 3, durationS: 5 }, { look: colours('#8cff00', '#203000'), addRules: [fx('burn', 'onHit', { power: 0.3 })] }),
  on(['plague', 'disease', 'virus', 'infect', 'infects', 'infection', 'infectious', 'contagious', 'zombie', 'zombies'], 'shock', 'onHit',
    { power: 0.3, count: 4 }, { look: POISON, addRules: [fx('burn', 'onHit', { power: 0.3 })] }),

  // ── Water, wind, earth ─────────────────────────────────────────────────────
  on(['water', 'wet', 'splash', 'soak', 'soaking', 'wave', 'tidal wave', 'tsunami', 'ocean', 'aqua', 'hydro'], 'push', 'onHit',
    { power: 0.4, radius: 2 }, { look: WATER }),
  on(['wind', 'gust', 'air blast', 'leaf blower'], 'push', 'onHit', { power: 0.7, radius: 5 },
    { look: colours('#d9fff5', '#7fd1b9') }),
  // A slow spinning funnel that drags enemies in and lifts them off their feet.
  on(['tornado', 'tornadoes', 'hurricane', 'cyclone', 'typhoon', 'twister', 'whirlwind', 'dust devil', 'waterspout'], 'pull', 'onHit',
    { power: 0.7, radius: 5 }, { look: colours('#d9fff5', '#7fd1b9'), projectile: { size: 0.5, speed: 20, lifeS: 3, flight: ['piercing'] },
      addRules: [fx('gravityFlip', 'onHit', { power: 0.5, radius: 3 })] }),
  on(['earthquake', 'quake', 'seismic', 'tremor', 'ground pound', 'shockwave', 'shock wave'], 'explode', 'onHit', { power: 0.4, radius: 6 },
    { addRules: [fx('push', 'onHit', { power: 0.6, radius: 6 })] }),
  on(['rock', 'stone', 'boulder', 'pebble', 'rocky', 'brick'], 'push', 'onHit', { power: 0.4, radius: 1.5 },
    { projectile: { shape: 'cube', size: 0.25, gravity: 0.3 }, look: colours('#8a7f72', '#4d453c') }),
  on(['hammer', 'hammers', 'mallet', 'sledgehammer', 'sledge hammer', 'warhammer', 'war hammer', 'gavel', 'mace', 'flail'],
    'push', 'onHit', { power: 0.6, radius: 2 }, { projectile: { size: 0.35, damage: 20 },
      addRules: [fx('freeze', 'onHit', { power: 0.3, durationS: 1 })], look: { sound: 'thump', recoil: 'heavy' } }),
  on(['bowling ball', 'wrecking ball', 'bowling pin'], 'push', 'onHit', { power: 0.7, radius: 2 },
    { emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.5, gravity: 1, speed: 25, flight: ['bouncing'] }, look: { sound: 'thump' } }),

  // ── Dark and life ──────────────────────────────────────────────────────────
  on(['vampire', 'vampiric', 'lifesteal', 'life steal', 'life drain', 'drain', 'draining', 'drains', 'leech', 'leeches', 'leeching',
    'siphon', 'siphons', 'bloodsucker', 'blood', 'bloody', 'soul', 'souls', 'soul eater'], 'leech', 'onHit', {}, { look: BLOOD }),
  on(['dark', 'darkness', 'shadow', 'shadows', 'shadowy', 'void', 'abyss', 'abyssal', 'eldritch', 'cosmic horror', 'necro',
    'necromancer', 'necromantic', 'curse', 'hex'], 'mark', 'onHit', { power: 0.6 }, { look: DARK }),
  on(['heal', 'heals', 'healing', 'healer', 'health', 'medic', 'medical', 'medicine', 'regen', 'regenerate', 'regeneration', 'restore',
    'restores', 'first aid', 'bandage', 'cure', 'cures', 'potion', 'nurse', 'doctor'], 'heal', 'onHit', {}, { look: colours('#7dffb0', '#ffffff') }),
  on(['shield', 'shields', 'shielding', 'barrier', 'protect', 'protects', 'protection', 'protective', 'armor', 'armour', 'defense',
    'defence', 'defensive', 'guard', 'guardian', 'bubble shield', 'shield bubble', 'force field', 'forcefield', 'block', 'blocks'], 'shield',
  'onReload', {},
    { look: colours('#8fd3ff', '#ffffff') }),
  on(['invincible', 'invulnerable', 'immortal', 'unkillable', 'god mode'], 'shield', 'onDamaged', { power: 1 }),

  // ── Movement and control ───────────────────────────────────────────────────
  // Teleports the player wherever the shot hits or lands.
  { phrases: ['teleport', 'teleports', 'teleporting', 'teleportation', 'teleporter', 'blink', 'warp', 'warps', 'warping', 'portal',
    'portals', 'portal gun', 'ender pearl', 'translocator', 'beam me up'],
  apply: { addRules: impact('teleport'), look: colours('#b26bff', '#2cf6ff') } },
  on(['swap', 'swaps', 'swapping', 'swapper', 'swap places', 'swaps places', 'switch places', 'switches places', 'trade places',
    'trades places', 'switcheroo', 'body swap', 'change places'], 'swap', 'onHit'),
  on(['jump', 'jumps', 'rocket jump', 'recoil jump', 'launch me', 'launches me', 'propel', 'propels', 'jetpack', 'jet pack', 'fly',
    'flying', 'double jump', 'pushes me back', 'knocks me back', 'blasts me back', 'mobility'], 'recoilJump', 'onFire', { power: 0.6 },
    { emitter: { kick: 1 } }),
  on(['pull', 'pulls', 'pulling', 'attract', 'attracts', 'magnet', 'magnetic', 'magnetism', 'hook', 'hooks', 'grapple', 'grappling hook',
    'lasso', 'yank', 'yanks', 'reel in', 'reels in', 'get over here'], 'pull', 'onHit'),
  on(['vacuum', 'suck', 'sucks', 'sucking', 'suction', 'hoover', 'implode', 'implodes', 'implosion'], 'pull', 'onHit', { power: 0.8, radius: 6 }),
  on(['black hole', 'blackhole', 'singularity', 'event horizon', 'gravity well', 'vortex', 'whirlpool', 'wormhole'], 'pull', 'onHit',
    { power: 1, radius: 8, durationS: 3 }, { look: DARK, addRules: [fx('zone', 'onHit', { power: 0.5, radius: 3, durationS: 3 })] }),
  on(['push', 'pushes', 'pushing', 'knockback', 'knock back', 'knocks back', 'blast away', 'blasts away', 'repel', 'repels', 'repulse',
    'repulsor', 'shove', 'shoves', 'force push', 'sonic', 'sonic boom', 'concussive', 'concussion', 'launch them', 'yeet', 'yeets',
    'fling', 'flings', 'send flying', 'knocks enemies back', 'knock enemies back', 'knocks them back', 'knock them back',
    'knocks back enemies', 'knocks enemies away', 'pushes enemies back', 'pushes enemies away', 'blows enemies away'], 'push', 'onHit', { power: 0.6 }),
  on(['gravity', 'antigravity', 'anti gravity', 'zero gravity', 'zero g', 'levitate', 'levitates', 'levitation', 'float', 'floats',
    'floating', 'weightless', 'lift', 'lifts', 'moon', 'space', 'upside down', 'gravity flip'], 'gravityFlip', 'onHit', {},
    { look: colours('#c4b5ff', '#20104a') }),
  on(['gravity gun', 'tractor beam', 'telekinesis', 'telekinetic', 'psychic', 'the force'], 'pull', 'onHit', { power: 0.6 },
    { emitter: { kind: 'beam', rate: 10 }, projectile: { speed: BEAM_SPEED }, addRules: [fx('push', 'onKill', { power: 0.8 })] }),
  on(['slows', 'slowing', 'slow down', 'slows down', 'slow enemies', 'slows enemies', 'slow motion', 'slowmo', 'slo mo', 'bullet time',
    'slow time', 'slows time', 'time stop', 'stop time', 'stops time', 'freeze time', 'freezes time', 'chrono', 'chronal', 'temporal', 'matrix', 'time warp',
    'hourglass', 'clock', 'za warudo'], 'slowTime', 'onHit', {}, { look: colours('#ffe08a', '#6b4cff') }),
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
    'sticky', 'glue', 'goo', 'slime', 'trap', 'traps', 'petrify', 'petrifies', 'medusa', 'tranquilizer', 'sleep', 'sleepy', 'blind',
    'blinds', 'blinding', 'blinded'], 'freeze',
  'onHit', { power: 0.3, durationS: 1 }),
  on(['sleep dart', 'tranq', 'tranq dart', 'knockout', 'knock out', 'sedative', 'lullaby', 'chloroform'], 'freeze', 'onHit',
    { power: 0.8, durationS: 4 }, { look: colours('#b9a6ff', '#ffffff') }),
  on(['spider', 'tarantula', 'arachnid'], 'freeze', 'onHit', { power: 0.3, durationS: 1 },
    { look: colours('#2b2b2b', '#a30000') }),
  on(['snake', 'serpent', 'cobra', 'viper', 'python'], 'burn', 'onHit', { power: 0.4, durationS: 3 }, { look: POISON }),
  on(['parasite', 'parasitic', 'mosquito', 'mosquitoes', 'tick', 'ticks', 'leechy'], 'leech', 'onHit', { power: 0.3 }, { look: BLOOD }),
  on(['laser sight', 'red dot', 'spotlight', 'flashlight', 'flare', 'flares', 'beacon'], 'mark', 'onHit', { power: 0.4 }),
  on(['charm', 'charms', 'charming', 'charmed', 'confuse', 'confuses', 'confusing', 'confused', 'confusion', 'mind control',
    'mind controls', 'hypnotize', 'hypnotizes', 'hypnotic', 'hypnosis', 'brainwash', 'brainwashes', 'love', 'loving', 'lovely',
    'seduce', 'seduces', 'betray', 'betrays', 'traitor', 'turncoat', 'befriend', 'befriends', 'convert', 'converts', 'persuade',
    'cupid', 'valentine', 'recruit', 'recruits', 'make friends', 'makes friends', 'turn enemies', 'turns enemies'], 'charm', 'onHit', {},
  { look: colours('#ff7ac8', '#ffd1ec') }),
  on(['mark', 'marks', 'marked', 'marking', 'marker', 'tag', 'tags', 'tagging', 'target', 'targets', 'targeting', 'weak spot',
    'weakness', 'weaken', 'weakens', 'expose', 'exposes', 'vulnerable', 'mark for death', 'hunters mark', 'paint', 'paints',
    'spotter', 'debuff', 'debuffs'], 'mark', 'onHit'),
  on(['critical', 'crit', 'crits', 'critical hit', 'headshot', 'headshots', 'precision strike'], 'mark', 'onHit', { power: 0.8 },
    { projectile: { damage: 18 } }),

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
  payload(['missile', 'cruise missile', 'guided missile', 'smart missile'], {
    emitter: { kind: 'single' }, projectile: { shape: 'sphere', size: 0.35, speed: 45, lifeS: 3, flight: ['homing'] },
    addRules: boom(0.6, 3.5), look: EXPLOSIVE }, '* Launcher'),
  payload(['nuke', 'nuclear bomb', 'atom bomb', 'atomic bomb', 'hydrogen bomb', 'h bomb', 'nuclear missile', 'icbm', 'tsar bomba'], {
    emitter: { kind: 'thrown' }, projectile: { shape: 'sphere', size: 0.8, speed: 18, gravity: 1, lifeS: 5, damage: 40 },
    addRules: [...boom(1, 10), fx('zone', 'onExpire', { power: 0.4, radius: 5, durationS: 4 })],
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
    addRules: [...boom(0.3, 2.5), ...release(SPARK, 6), fx('confetti', 'onExpire')],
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
  on(['lucky', 'luck', 'fortune', 'jackpot', 'casino', 'gamble', 'gambling', 'dice', 'random', 'chaos', 'chaotic', 'unpredictable'],
    'ricochet', 'onHit', {}, { look: colours('#ffd700', '#2fbf4a'), addRules: [fx('split', 'onHit', { count: 2 })] }),
  on(['music', 'musical', 'song', 'songs', 'bass', 'dubstep', 'sound', 'sound wave', 'guitar', 'speaker', 'speakers', 'boombox'],
    'push', 'onHit', { power: 0.4, radius: 3 }, { look: { sound: 'chime', primary: '#ff4dd2', secondary: '#4dffea' } }),
  on(['zone', 'area', 'aoe', 'area of effect', 'field', 'puddle', 'pool', 'on the ground', 'lingering', 'linger', 'lingers', 'aura', 'trail', 'leaves a trail',
    'carpet', 'swamp', 'quicksand', 'tar'], 'zone', 'onHit', { power: 0.4, radius: 3, durationS: 3 }),
  on(['storm cloud', 'thundercloud', 'rain cloud', 'lightning storm', 'electric field'], 'zone', 'onHit', { power: 0.4, radius: 4, durationS: 4 },
    { look: { ...LIGHTNING, sound: 'zap' }, addRules: [fx('shock', 'onHit')] }),

  // ── Momentum and boosts ────────────────────────────────────────────────────
  on(['rage', 'enrage', 'enraged', 'rampage', 'berserk', 'berserker', 'fury', 'furious', 'momentum', 'escalating', 'gets stronger',
    'grows stronger', 'stronger with each kill', 'power up', 'powers up', 'powerup', 'buff', 'buffs', 'empower', 'empowers',
    'empowering', 'killstreak', 'kill streak', 'bloodlust', 'hungry', 'hunger', 'level up', 'levels up', 'evolve', 'evolves',
    'evolving', 'learns', 'adapts', 'scaling'], 'damageBoost', 'onKill', {}, { look: colours('#ff3b3b', '#ffb03b') }),
  on(['frenzy', 'adrenaline', 'hype', 'hyped', 'caffeine', 'coffee', 'espresso', 'energy drink', 'sugar rush', 'overdrive', 'overclock',
    'overclocked', 'spin up', 'spins up', 'haste', 'hasted', 'turbo boost', 'gets faster'], 'rateBoost', 'onKill'),
  on(['party', 'confetti', 'celebrate', 'celebration', 'celebratory', 'birthday', 'festive', 'clown', 'circus', 'silly', 'goofy',
    'funny', 'joke', 'jokes', 'prank', 'gag', 'glitter', 'sparkles', 'sparkly', 'disco', 'fun', 'happy', 'joy', 'tada', 'surprise'],
  'confetti', 'onHit', {}, { look: { primary: '#ff5ad1', secondary: '#5ad1ff', sound: 'chime' } }),

  // ── Flight ─────────────────────────────────────────────────────────────────
  projectile(['homing', 'home in', 'homes in', 'seek', 'seeks', 'seeking', 'seeker', 'chase', 'chases', 'chasing', 'track', 'tracks',
    'tracking', 'tracker', 'follow', 'follows', 'following', 'guided', 'heat seeking', 'heatseeking', 'lock on', 'locks on', 'auto aim',
    'autoaim', 'aimbot', 'never misses', 'cant miss', 'smart', 'hunt', 'hunts', 'hunting', 'hunter', 'stalker', 'stalks', 'magic missile',
    'bloodhound', 'sniffs'], { flight: ['homing'] }),
  projectile(['bee', 'bees', 'hornet', 'hornets', 'wasp', 'wasps', 'killer bees', 'bumblebee', 'swarm of bees'], { flight: ['homing'] },
    { look: colours('#ffd21f', '#1a1a1a'), addRules: [fx('burn', 'onHit', { power: 0.2, durationS: 1 })] }),
  projectile(['smart bullet', 'laser guided', 'missile lock'], { flight: ['homing'], speed: 80 },
    { addRules: [fx('mark', 'onHit', { power: 0.3 })] }),
  projectile(['bounc*', 'rubber', 'rubbery', 'springy', 'boing', 'trampoline', 'superball', 'super ball', 'bouncy ball',
    'flubber', 'pogo'], { flight: ['bouncing'] }, { look: { sound: 'thump' } }),
  ORBIT,
  AIRSTRIKE,
  projectile(['boomerang', 'return', 'returns', 'returning', 'comes back', 'come back', 'coming back', 'back to me', 'yo yo', 'yoyo',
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
  on(['saw', 'saw blade', 'sawblade', 'buzzsaw', 'buzz saw', 'circular saw', 'blade', 'blades', 'razor', 'razors', 'chainsaw',
    'ripper', 'shredder', 'razor disc'], 'burn', 'onHit', { power: 0.3 },
  { projectile: { shape: 'disc', size: 0.3, flight: ['piercing', 'bouncing'] }, look: { ...STEEL, sound: 'whir' } }),
  on(['chakram', 'glaive'], 'burn', 'onHit', { power: 0.3 }, { projectile: { shape: 'disc', size: 0.3, flight: ['piercing', 'boomerang'] },
    look: { ...STEEL, sound: 'whir' } }),
  // Swords: a wide, short sweep of blades that cut through everything in front.
  on(['sword', 'swords', 'katana', 'sabre', 'saber', 'broadsword', 'longsword', 'greatsword', 'rapier', 'machete', 'scythe', 'cleaver',
    'halberd', 'slash', 'slashes', 'slashing', 'sword slash', 'lightsaber', 'light saber', 'excalibur'], 'burn', 'onHit', { power: 0.3 },
  { emitter: { kind: 'spread', count: 5, spreadDeg: 40 }, projectile: { shape: 'shard', size: 0.35, speed: 48, lifeS: 0.27, damage: 20,
    flight: ['piercing'] }, look: { ...STEEL, sound: 'whir', recoil: 'heavy' } }),
  // Whips: a quick narrow lash that cuts through what it reaches (about 13 m).
  on(['whip', 'whips', 'lash', 'lashes', 'bullwhip', 'chain whip', 'flail whip'], 'burn', 'onHit', { power: 0.3 },
    { emitter: { kind: 'spread', count: 3, spreadDeg: 12 }, projectile: { shape: 'shard', size: 0.2, speed: 48, lifeS: 0.27, damage: 14,
      flight: ['piercing'] }, look: { sound: 'whir', recoil: 'snap' } }),
  on(['axe', 'hatchet', 'tomahawk', 'throwing axe', 'battle axe', 'war axe'], 'burn', 'onHit', { power: 0.3 },
    { emitter: { kind: 'thrown' }, projectile: { shape: 'disc', size: 0.3, speed: 30, gravity: 0.5, damage: 20, flight: ['piercing'] },
      look: { ...STEEL, sound: 'whir', recoil: 'heavy' } }),
  on(['knife', 'knives', 'dagger', 'daggers', 'shiv', 'scalpel', 'switchblade', 'bayonet'], 'burn', 'onHit', { power: 0.4 },
    { projectile: { shape: 'shard', speed: 75 }, look: { ...STEEL, sound: 'whir' } }),
  on(['bleed', 'bleeds', 'bleeding', 'hemorrhage', 'lacerate', 'lacerates', 'laceration', 'serrated', 'cut', 'cuts', 'cutting', 'slice',
    'slices', 'slicing', 'stab', 'stabs', 'stabbing', 'shred', 'shreds', 'shredding', 'gash', 'gashes', 'rend', 'rends'], 'burn', 'onHit',
  { power: 0.4 }, { look: BLOOD }),

  // Bubbles carry enemies up and away.
  on(['bubble', 'bubbles', 'soap bubble', 'soap bubbles', 'bubbly'], 'gravityFlip', 'onHit', { power: 0.5, radius: 1.5 },
    { projectile: { shape: 'sphere', size: 0.3, speed: 25 },
      look: { body: 'orb', sound: 'chime', recoil: 'float', primary: '#9fe8ff', secondary: '#ffffff' } }),
  // Drones hunt enemies down and zap them; turrets are orbiting sentries (see ORBIT).
  on(['drone', 'drones', 'uav', 'quadcopter', 'nanobot', 'nanobots', 'minion', 'minions', 'attack drone', 'seeker drone'], 'shock', 'onHit',
    { power: 0.3 }, { projectile: { size: 0.2, speed: 25, lifeS: 5, flight: ['homing'] },
      look: { primary: '#00f0ff', secondary: '#ff00c8', sound: 'whir' } }),
  on(['bat', 'bats', 'vampire bat'], 'leech', 'onHit', { power: 0.3 }, { projectile: { flight: ['homing'] }, look: BLOOD }),
  projectile(['bird', 'birds', 'crow', 'crows', 'raven', 'ravens', 'eagle', 'eagles', 'hawk', 'hawks', 'owl', 'owls', 'pigeon', 'pigeons',
    'seagull', 'seagulls', 'falcon', 'falcons', 'parrot', 'parrots'], { flight: ['homing'] }),
  on(['shark', 'sharks', 'piranha', 'piranhas', 'jaws', 'crocodile', 'crocodiles', 'alligator', 'alligators', 'wolf', 'wolves'], 'burn',
    'onHit', { power: 0.4 }, { projectile: { flight: ['homing'] }, look: BLOOD }),
  on(['skull', 'skulls', 'skeleton', 'skeletons', 'bone', 'bones', 'reaper', 'grim reaper', 'spirit', 'spirits', 'wraith', 'wraiths',
    'banshee'], 'mark', 'onHit', { power: 0.5 }, { projectile: { flight: ['homing'] }, look: DARK }),
  projectile(['star', 'stars', 'twinkle', 'stardust', 'starfall'], { flight: ['homing'] }, { look: { sound: 'chime' } }),
  on(['vine', 'vines', 'tentacle', 'tentacles', 'creeper', 'creepers', 'ivy', 'kudzu'], 'pull', 'onHit', { power: 0.5, radius: 3 },
    { addRules: [fx('freeze', 'onHit', { power: 0.3, durationS: 1 })], look: colours('#3d8b37', '#a5d66f') }),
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
  // Sharp things pierce; thorny ones also leave enemies bleeding.
  projectile(['spike', 'spikes', 'spiky', 'nail', 'nails', 'stake', 'stakes', 'rivet', 'rivets', 'tack', 'tacks'],
    { shape: 'shard', size: 0.06, speed: 90, flight: ['piercing'] }),
  on(['needle', 'needles', 'dart', 'darts', 'thorn', 'thorns', 'thorny', 'quill', 'quills', 'barb', 'barbs', 'barbed'], 'burn', 'onHit',
    { power: 0.2 }, { projectile: { shape: 'shard', size: 0.06, speed: 90, flight: ['piercing'] } }),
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
  named('Mighty', projectile(['strong', 'stronger', 'strongest', 'powerful', 'more powerful', 'power', 'mighty', 'potent', 'deadly', 'lethal', 'brutal',
    'devastating', 'destructive', 'savage', 'fierce', 'high damage', 'more damage', 'big damage', 'extra damage', 'double damage',
    'hard hitting', 'heavy hitting', 'hits hard', 'painful', 'vicious', 'nasty', 'badass', 'beast', 'beastly', 'epic', 'legendary',
    'mythic', 'killer', 'deadlier', 'damage'], { damage: 24 })),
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
  emitter(['slow firing', 'slow fire rate', 'low fire rate', 'single shot', 'one at a time', 'bolt action', 'semi auto',
    'semi automatic', 'methodical', 'deliberate', 'patient'], { rate: 1.5 }),
  emitter(['quick draw', 'quickdraw', 'fast draw', 'gunslinger', 'fan the hammer'], { rate: 8, reloadS: 0.8 }),
  { ...emitter(['burst', 'bursts', 'burst fire', 'burst mode', 'three round burst', 'triple burst', 'double tap', 'burst shot', 'burst shots'],
    { kind: 'burst', count: 3, rate: 2.5 }), mode: true },
  emitter(['single', 'one bullet at a time', 'simple', 'basic', 'plain', 'classic', 'normal', 'standard', 'regular'], { kind: 'single' }),

  // ── Count and spread ───────────────────────────────────────────────────────
  { ...emitter(['double', 'twin', 'twins', 'dual', 'double shot', 'two shots', 'two bullets', 'pair', 'akimbo', 'double barreled',
    'dual wield', 'dual wielding', 'duel wield'], { count: 2, spreadDeg: 6 }), multiply: true },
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
  emitter(['infinite ammo', 'unlimited ammo', 'endless ammo', 'bottomless', 'bottomless clip', 'never reloads', 'no reload',
    'never reload', 'never runs out', 'infinite bullets', 'unlimited bullets', 'never needs to reload', 'never has to reload',
    'never need to reload', 'doesnt need to reload', 'dont need to reload', 'doesnt have to reload', 'no need to reload',
    'never needs reloading', 'never reloading', 'without reloading', 'no reloading', 'no reloads'],
  { magazine: 200, reloadS: 0.2 }, {}, 'Bottomless'),
  emitter(['small magazine', 'tiny magazine', 'few bullets', 'limited ammo', 'one bullet', 'single bullet', 'one round'],
    { magazine: 3 }),
  emitter(['quick reload', 'fast reload', 'speedy reload', 'instant reload', 'reloads fast', 'reloads quickly', 'quick reloads',
    'speed loader', 'sleight of hand'], { reloadS: 0.4 }),
  emitter(['slow reload', 'long reload', 'reloads slowly', 'slow reloads'], { reloadS: 3 }),
  named('Ranged', projectile(['long range', 'far', 'far away', 'distant', 'range', 'ranged', 'extended range', 'cross map', 'across the map',
    'telescopic', 'scope', 'scoped'], { lifeS: 4, speed: 80 })),
  projectile(['short range', 'close range', 'close quarters', 'melee', 'point blank', 'cqc', 'up close', 'in your face'], { lifeS: 0.4 }),
  projectile(['long lasting', 'long lived', 'persistent', 'stays', 'stays around', 'lasts forever', 'eternal', 'everlasting'], { lifeS: 6 }),
  projectile(['short lived', 'brief', 'fleeting', 'ephemeral', 'fizzle', 'fizzles'], { lifeS: 0.5 }),
  projectile(['bullet drop', 'drop', 'drops', 'falls', 'falling', 'gravity affected', 'arc shot', 'parabolic'], { gravity: 0.6 }),
  emitter(['no recoil', 'recoilless', 'zero recoil', 'stable', 'steady', 'smooth', 'controllable', 'gyro', 'stabilized'], { kick: 0 },
    { look: { recoil: 'none' } }),
  emitter(['recoil', 'kick', 'kicks', 'kickback', 'strong recoil', 'huge recoil', 'big recoil', 'heavy recoil', 'brutal recoil'],
    { kick: 1 }, { look: { recoil: 'heavy' } }),
  emitter(['cursed', 'unstable', 'risky', 'reckless', 'volatile', 'hurts me', 'hurts you', 'self damage', 'backfire', 'backfires',
    'dangerous', 'blood magic', 'sacrifice', 'kamikaze', 'suicidal', 'glass cannon', 'double edged', 'costs health'], { selfDamage: 0.5 },
  { look: DARK }),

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
  look(['rainbow', 'colorful', 'colourful', 'pride', 'prismatic', 'psychedelic', 'trippy'], { primary: '#ff4d4d', secondary: '#4dd2ff' }),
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
  email: '✉️', mail: '✉️', letter: '✉️', envelope: '✉️', bee: '🐝', fish: '🐟', cat: '🐱', kitten: '🐱', dog: '🐶', puppy: '🐶',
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
