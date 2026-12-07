// Which typed ideas are POWERFUL (the start gun may carry at most one of them beyond its weapon, its thing's
// one intrinsic effect and its class's own parts) and which are FREE (looks, sizes, sounds, handling numbers:
// unlimited). The one place this is decided: every effect kind, every flight and every emitter extra in the
// schema is listed (a Record over the schema's unions, so a new kind will not compile until it is classed here).
// Pure data.

import type { Emitter, EffectKind, Flight } from '../recipe/schema';

export type Weight = 'powerful' | 'free';

const P: Weight = 'powerful';
const F: Weight = 'free';

/** Every effect kind. Free: confetti, score and luck, reveal and bounties (nothing that hurts, guards or moves). */
export const EFFECT_WEIGHT: Readonly<Record<EffectKind, Weight>> = {
  spawn: P, explode: P, freeze: P, burn: P, shock: P, pull: P, push: P, swap: P, shrink: P, grow: P, slowTime: P, split: P,
  teleport: P, heal: P, shield: P, zone: P, charm: P, damageBoost: P, rateBoost: P, recoilJump: P, ricochet: P, leech: P,
  mark: P, gravityFlip: P, confetti: F,
  speedBoost: P, jumpBoost: P, lowGravitySelf: P, glide: P, jetpack: P, dashReset: P, dashBoost: P, ammoRefill: P,
  reloadBoost: P, maxPipUp: P, extraLife: P, invisibility: P, growSelf: P, shrinkSelf: P, invulnerable: P, magnet: P,
  scoreMult: F, thorns: P, armor: P, rampDamage: P, rocketJump: P, grapple: P, blink: P,
  dropPickup: P, luck: F, slowEnemies: P, stunDance: P, polymorph: P, fear: P, corpseExplode: P, chainOnDeath: P,
  gravityWorld: P, freezeTime: P, reveal: F, enlarge: P, launchEnemy: P, yank: P, bounty: F,
  summonDrone: P, summonPet: P, summonTurret: P, summonOrbs: P, summonDecoy: P,
  knockDown: P, glue: P, repelAura: P, shatter: P, puddle: P, gasCloud: P, poison: P, blind: P, critter: P, eat: P, slam: P,
};

/** Every flight. Free: how a shot is delivered without doing more (straight, sticking, speeding up, sliding). */
export const FLIGHT_WEIGHT: Readonly<Record<Flight, Weight>> = {
  straight: F, homing: P, bouncing: P, orbiting: P, boomerang: P, piercing: P, sticky: F, phasing: P, accelerating: F, airdrop: P, sliding: F,
};

/** The emitter's optional extras (beyond kind, rate, count, spread, magazine, reload, charge, kick, self damage). */
export type EmitterExtra = 'desperation' | 'aimAssist' | 'zoom' | 'hands' | 'critBonus' | 'rear' | 'ring' | 'lunge' | 'trap' | 'guard' | 'reach' | 'bayonet';

/**
 * Powerful: a second gun (hands), a ring of shots, a twin shot backwards, a held shield, shots bent onto heads.
 * Free: a scope's zoom, weak-point damage, a low-health frenzy (all priced as numbers), a melee lunge and reach,
 * a trap and a bayonet (what the weapon is).
 */
export const EMITTER_EXTRA_WEIGHT: Readonly<Record<EmitterExtra, Weight>> = {
  desperation: F, aimAssist: P, zoom: F, hands: P, critBonus: F, rear: P, ring: P, lunge: F, trap: F, guard: P, reach: F, bayonet: F,
};

/** What each extra is when it is absent. */
export const EMITTER_EXTRA_NONE: Readonly<Record<EmitterExtra, number | undefined>> = {
  desperation: 0, aimAssist: 0, zoom: 1, hands: 1, critBonus: 0, rear: 0, ring: 0, lunge: 0, trap: undefined, guard: 0, reach: undefined, bayonet: 0,
};

/** The powerful extras `e` has on. */
export function powerfulExtras(e: Emitter): EmitterExtra[] {
  return (Object.keys(EMITTER_EXTRA_WEIGHT) as EmitterExtra[]).filter((k) => EMITTER_EXTRA_WEIGHT[k] === P
    && e[k] !== undefined && e[k] !== EMITTER_EXTRA_NONE[k]);
}

/** A unit (trace.unitsOf: an effect kind, or "flight:<flight>") is powerful. */
export function powerfulUnit(u: string): boolean {
  if (u.startsWith('flight:')) return FLIGHT_WEIGHT[u.slice(7) as Flight] === P;
  return EFFECT_WEIGHT[u as EffectKind] === P;
}

/** The most shots a start gun's one extra may fire: a single-shot gun ×3; a gun that already fires several, half as many again. */
export function startShotCap(base: number): number {
  return base <= 1 ? 3 : Math.ceil(base * 1.5);
}
