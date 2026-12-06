// The catalogue of parts a recipe is built from: what each one means in plain
// words (pasted into the language-model prompt) and its base balance number.
// Pure data: no three.js, no DOM.

import type { Effect, EffectKind, Flight, Trigger } from './schema';

/**
 * `cost` is points per unit of power for one firing per second. `shotShare`,
 * when set, adds that multiple of the damage points of the shot that set it off
 * (for effects that deal a share of the shot's damage or give it another hit:
 * shock, ricochet, split, leech, grow). `maxPerS`, when set, is the firings per
 * second beyond which more add nothing (cooldowns, statuses that only refresh,
 * boosts that do not stack): the balance code charges for at most that many.
 */
export interface EffectPart {
  kind: EffectKind; meaning: string; cost: number; defaults: Partial<Effect>; shotShare?: number; maxPerS?: number;
  /** Acts on everything within `radius`: the balance code scales the cost with the area reached. */
  area?: boolean;
}
/**
 * How often a trigger fires, for the balance code. `per` says what `freq` counts:
 * - 'shot': firings per shot (onFire is 1 per shot fired, at any depth);
 * - 'reload': firings per magazine (once per reload);
 * - 'second': firings per second while the gun is equipped (gun level only;
 *   onTimer stores 1 and is divided by the rule's everyS).
 */
export interface TriggerPart { trigger: Trigger; meaning: string; freq: number; per: 'shot' | 'reload' | 'second' }
export interface FlightPart { flight: Flight; meaning: string; mult: number }

/**
 * Costs are tuned with the test range (scripts/bulk-range.ts). For `spawn` the
 * cost is only a small flat part: the balance code adds the child shots.
 * In meanings, "power" is the effect's 0-1 strength.
 */
export const EFFECTS: Record<EffectKind, EffectPart> = {
  spawn: { kind: 'spawn', meaning: 'Fires count copies of a smaller child gun from where it happens.', cost: 2, defaults: {} },
  explode: { kind: 'explode', meaning: 'Explodes, damaging everything within radius (default 3 m).', cost: 55, defaults: { radius: 3 }, area: true },
  freeze: { kind: 'freeze', meaning: 'Freezes the target in place for 0.5 to 2.5 s, longer with more power.', cost: 19, defaults: {}, maxPerS: 2 },
  burn: { kind: 'burn', meaning: 'Sets the target on fire, dealing damage over 3 s.', cost: 20, defaults: {}, maxPerS: 2 },
  shock: { kind: 'shock', meaning: 'Lightning chains to 3 nearby enemies at half damage.', cost: 3, defaults: {}, shotShare: 1 },
  pull: { kind: 'pull', meaning: 'Pulls enemies within radius (default 4 m) toward the point.', cost: 11, defaults: { radius: 4 }, area: true, maxPerS: 2 },
  push: { kind: 'push', meaning: 'Knocks enemies within radius (default 4 m) away from the point.', cost: 8, defaults: { radius: 4 }, area: true, maxPerS: 2 },
  swap: { kind: 'swap', meaning: 'The player and the hit target trade places.', cost: 29, defaults: {}, maxPerS: 1 },
  shrink: { kind: 'shrink', meaning: 'Shrinks the target to half size for 4 s; it takes 50% more damage.', cost: 25, defaults: {}, maxPerS: 0.75 },
  grow: { kind: 'grow', meaning: 'The projectile grows bigger as it flies.', cost: 1, defaults: {}, shotShare: 0.4 },
  slowTime: { kind: 'slowTime', meaning: 'Slows all enemies to 30% speed for up to 2 s.', cost: 20, defaults: {}, maxPerS: 0.5 },
  split: { kind: 'split', meaning: 'The projectile splits into count pieces (2-5, default 3) that fan out.', cost: 2, defaults: { count: 3 }, shotShare: 0.4 },
  teleport: { kind: 'teleport', meaning: 'Teleports the player to where it happens.', cost: 24, defaults: {}, maxPerS: 1 },
  heal: { kind: 'heal', meaning: 'Heals the player one health pip, at most once every 10 s.', cost: 200, defaults: {}, maxPerS: 0.1 },
  shield: { kind: 'shield', meaning: 'Gives the player a shield that blocks the next hit within 5 s.', cost: 95, defaults: {}, maxPerS: 0.2 },
  zone: { kind: 'zone', meaning: 'Leaves a damaging area of the given radius for durationS seconds.', cost: 24, defaults: {}, area: true },
  charm: { kind: 'charm', meaning: 'Turns the target against other enemies for up to 4 s.', cost: 32, defaults: {}, maxPerS: 0.75 },
  damageBoost: { kind: 'damageBoost', meaning: 'Boosts the player\'s damage for 3 s.', cost: 27, defaults: {}, maxPerS: 0.34 },
  rateBoost: { kind: 'rateBoost', meaning: 'Boosts the gun\'s fire rate for 3 s.', cost: 37, defaults: {}, maxPerS: 0.34 },
  recoilJump: { kind: 'recoilJump', meaning: 'Launches the player backward, away from where they aim.', cost: 5.5, defaults: {}, maxPerS: 1 },
  ricochet: { kind: 'ricochet', meaning: 'The projectile redirects once toward the nearest enemy.', cost: 2, defaults: {}, shotShare: 0.8 },
  leech: { kind: 'leech', meaning: 'Heals the player a little as they deal damage.', cost: 6, defaults: {}, shotShare: 0.3 },
  mark: { kind: 'mark', meaning: 'Marks the target so it takes up to 50% more damage for 5 s.', cost: 29, defaults: {}, maxPerS: 0.6 },
  gravityFlip: { kind: 'gravityFlip', meaning: 'Makes enemies within radius float helplessly for 3 s.', cost: 21, defaults: {}, area: true, maxPerS: 1 },
  confetti: { kind: 'confetti', meaning: 'A harmless burst of confetti, for looks only.', cost: 0, defaults: {} },
};

/**
 * Per-shot frequencies are relative to onFire. whileHeld fires at most 10 times
 * a second while the button is down; whenLowHealth and whenAirborne twice a
 * second while their condition holds; the 'second' numbers below assume how
 * often that is in a fight.
 */
export const TRIGGERS: Record<Trigger, TriggerPart> = {
  onFire: { trigger: 'onFire', meaning: 'Each time the gun fires.', freq: 1, per: 'shot' },
  onHit: { trigger: 'onHit', meaning: 'When a projectile hits an enemy.', freq: 0.8, per: 'shot' },
  onBounce: { trigger: 'onBounce', meaning: 'When a projectile bounces off a surface.', freq: 0.6, per: 'shot' },
  onKill: { trigger: 'onKill', meaning: 'When a projectile kills an enemy.', freq: 0.2, per: 'shot' },
  onExpire: { trigger: 'onExpire', meaning: 'When a projectile runs out of life and disappears.', freq: 0.4, per: 'shot' },
  onTimer: { trigger: 'onTimer', meaning: 'Repeatedly, once every everyS seconds.', freq: 1, per: 'second' },
  whileHeld: { trigger: 'whileHeld', meaning: 'Continuously while the fire button is held.', freq: 8, per: 'second' },
  onReload: { trigger: 'onReload', meaning: 'When the gun reloads.', freq: 1, per: 'reload' },
  onEmpty: { trigger: 'onEmpty', meaning: 'When the magazine runs empty.', freq: 1, per: 'reload' },
  whenLowHealth: { trigger: 'whenLowHealth', meaning: 'Only while the player is low on health.', freq: 0.5, per: 'second' },
  whenAirborne: { trigger: 'whenAirborne', meaning: 'Only while the player is in the air.', freq: 0.4, per: 'second' },
  onDamaged: { trigger: 'onDamaged', meaning: 'When the player takes damage.', freq: 0.1, per: 'second' },
};

export const FLIGHTS: Record<Flight, FlightPart> = {
  straight: { flight: 'straight', meaning: 'Flies in a straight line.', mult: 1 },
  homing: { flight: 'homing', meaning: 'Steers toward the nearest enemy.', mult: 0.45 },
  bouncing: { flight: 'bouncing', meaning: 'Bounces off walls and floors.', mult: 0.8 },
  orbiting: { flight: 'orbiting', meaning: 'Circles around the player.', mult: 1.1 },
  boomerang: { flight: 'boomerang', meaning: 'Flies out and comes back to the player.', mult: 1.1 },
  piercing: { flight: 'piercing', meaning: 'Passes through enemies instead of stopping.', mult: 1.25 },
  sticky: { flight: 'sticky', meaning: 'Sticks where it lands and waits; goes off when an enemy comes near.', mult: 1 },
  phasing: { flight: 'phasing', meaning: 'Passes through walls and cover (not the arena\'s edge).', mult: 1.1 },
  accelerating: { flight: 'accelerating', meaning: 'Speeds up as it flies, to three times its launch speed.', mult: 1.05 },
  airdrop: { flight: 'airdrop', meaning: 'Falls from the sky onto where it is released (a gun\'s own shots land 12 m ahead).', mult: 1 },
};
