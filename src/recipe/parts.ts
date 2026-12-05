// The catalogue of parts a recipe is built from: what each one means in plain
// words (pasted into the language-model prompt) and its base balance number.
// Pure data: no three.js, no DOM.

import type { Effect, EffectKind, Flight, Trigger } from './schema';

export interface EffectPart { kind: EffectKind; meaning: string; cost: number; defaults: Partial<Effect> }
/** `freq` is expected firings relative to onFire. */
export interface TriggerPart { trigger: Trigger; meaning: string; freq: number }
export interface FlightPart { flight: Flight; meaning: string; mult: number }

/**
 * `cost` is the base point cost from the design table. For `spawn` it is only the
 * flat 10: the balance code adds half of the child recipe's cost times `count`.
 * In meanings, "power" is the effect's 0-1 strength.
 */
export const EFFECTS: Record<EffectKind, EffectPart> = {
  spawn: { kind: 'spawn', meaning: 'Fires count copies of a smaller child gun from where it happens.', cost: 10, defaults: {} },
  explode: { kind: 'explode', meaning: 'Explodes, damaging everything within radius (default 3 m).', cost: 30, defaults: { radius: 3 } },
  freeze: { kind: 'freeze', meaning: 'Freezes the target in place for 0.5 to 2.5 s, longer with more power.', cost: 25, defaults: {} },
  burn: { kind: 'burn', meaning: 'Sets the target on fire, dealing damage over 3 s.', cost: 15, defaults: {} },
  shock: { kind: 'shock', meaning: 'Lightning chains to 3 nearby enemies at half damage.', cost: 25, defaults: {} },
  pull: { kind: 'pull', meaning: 'Pulls enemies within radius (default 4 m) toward the point.', cost: 12, defaults: { radius: 4 } },
  push: { kind: 'push', meaning: 'Knocks enemies within radius (default 4 m) away from the point.', cost: 12, defaults: { radius: 4 } },
  swap: { kind: 'swap', meaning: 'The player and the hit target trade places.', cost: 20, defaults: {} },
  shrink: { kind: 'shrink', meaning: 'Shrinks the target to half size for 4 s; it takes 50% more damage.', cost: 20, defaults: {} },
  grow: { kind: 'grow', meaning: 'The projectile grows bigger as it flies.', cost: 8, defaults: {} },
  slowTime: { kind: 'slowTime', meaning: 'Slows all enemies to 30% speed for up to 2 s.', cost: 35, defaults: {} },
  split: { kind: 'split', meaning: 'The projectile splits into count pieces (2-5, default 3) that fan out.', cost: 20, defaults: { count: 3 } },
  teleport: { kind: 'teleport', meaning: 'Teleports the player to where it happens.', cost: 15, defaults: {} },
  heal: { kind: 'heal', meaning: 'Heals the player one health pip, at most once every 10 s.', cost: 40, defaults: {} },
  shield: { kind: 'shield', meaning: 'Gives the player a shield that blocks the next hit within 5 s.', cost: 30, defaults: {} },
  zone: { kind: 'zone', meaning: 'Leaves a damaging area of the given radius for durationS seconds.', cost: 22, defaults: {} },
  charm: { kind: 'charm', meaning: 'Turns the target against other enemies for up to 4 s.', cost: 30, defaults: {} },
  damageBoost: { kind: 'damageBoost', meaning: 'Boosts the player\'s damage for 3 s.', cost: 25, defaults: {} },
  rateBoost: { kind: 'rateBoost', meaning: 'Boosts the gun\'s fire rate for 3 s.', cost: 25, defaults: {} },
  recoilJump: { kind: 'recoilJump', meaning: 'Launches the player backward, away from where they aim.', cost: 5, defaults: {} },
  ricochet: { kind: 'ricochet', meaning: 'The projectile redirects once toward the nearest enemy.', cost: 18, defaults: {} },
  leech: { kind: 'leech', meaning: 'Heals the player a little as they deal damage.', cost: 30, defaults: {} },
  mark: { kind: 'mark', meaning: 'Marks the target so it takes up to 50% more damage for 5 s.', cost: 18, defaults: {} },
  gravityFlip: { kind: 'gravityFlip', meaning: 'Makes enemies within radius float helplessly for 3 s.', cost: 22, defaults: {} },
  confetti: { kind: 'confetti', meaning: 'A harmless burst of confetti, for looks only.', cost: 0, defaults: {} },
};

/**
 * `onTimer` stores 1: its real frequency is 1 / everyS, which depends on the rule,
 * so the balance code divides by the rule's `everyS`.
 */
export const TRIGGERS: Record<Trigger, TriggerPart> = {
  onFire: { trigger: 'onFire', meaning: 'Each time the gun fires.', freq: 1 },
  onHit: { trigger: 'onHit', meaning: 'When a projectile hits an enemy.', freq: 0.8 },
  onBounce: { trigger: 'onBounce', meaning: 'When a projectile bounces off a surface.', freq: 0.6 },
  onKill: { trigger: 'onKill', meaning: 'When a projectile kills an enemy.', freq: 0.2 },
  onExpire: { trigger: 'onExpire', meaning: 'When a projectile runs out of life and disappears.', freq: 0.5 },
  onTimer: { trigger: 'onTimer', meaning: 'Repeatedly, once every everyS seconds.', freq: 1 },
  whileHeld: { trigger: 'whileHeld', meaning: 'Continuously while the fire button is held.', freq: 1 },
  onReload: { trigger: 'onReload', meaning: 'When the gun reloads.', freq: 0.15 },
  onEmpty: { trigger: 'onEmpty', meaning: 'When the magazine runs empty.', freq: 0.15 },
  whenLowHealth: { trigger: 'whenLowHealth', meaning: 'Only while the player is low on health.', freq: 0.3 },
  whenAirborne: { trigger: 'whenAirborne', meaning: 'Only while the player is in the air.', freq: 0.3 },
  onDamaged: { trigger: 'onDamaged', meaning: 'When the player takes damage.', freq: 0.2 },
};

export const FLIGHTS: Record<Flight, FlightPart> = {
  straight: { flight: 'straight', meaning: 'Flies in a straight line.', mult: 1 },
  homing: { flight: 'homing', meaning: 'Steers toward the nearest enemy.', mult: 1.4 },
  bouncing: { flight: 'bouncing', meaning: 'Bounces off walls and floors.', mult: 1.2 },
  orbiting: { flight: 'orbiting', meaning: 'Circles around the player.', mult: 1.1 },
  boomerang: { flight: 'boomerang', meaning: 'Flies out and comes back to the player.', mult: 1.1 },
  piercing: { flight: 'piercing', meaning: 'Passes through enemies instead of stopping.', mult: 1.3 },
};
