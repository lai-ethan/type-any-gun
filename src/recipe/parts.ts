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
  /**
   * Power the test range cannot see (movement, defence, economy, crowd control that deals no damage):
   * calibration lowers the damage it aims for by the share of the gun's cost these take, never below
   * balance/range.ts UTILITY_FLOOR of it, so a utility gun is neither free power nor a gun with no damage.
   */
  utility?: boolean;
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
  // ── On the player ──
  speedBoost: { kind: 'speedBoost', meaning: 'Makes the player run up to 1.6x faster for a few seconds.', cost: 60, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  jumpBoost: { kind: 'jumpBoost', meaning: 'Higher jumps and extra jumps in the air for a few seconds.', cost: 30, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  lowGravitySelf: { kind: 'lowGravitySelf', meaning: 'The player falls slowly (low gravity) for a few seconds.', cost: 20, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  glide: { kind: 'glide', meaning: 'Holding jump in the air glides down slowly.', cost: 20, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  jetpack: { kind: 'jetpack', meaning: 'Holding jump in the air flies upward until the fuel runs out.', cost: 120, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  dashReset: { kind: 'dashReset', meaning: 'The dash is ready again at once.', cost: 25, defaults: {}, maxPerS: 1, utility: true },
  dashBoost: { kind: 'dashBoost', meaning: 'Dashes go further and recharge faster for a few seconds.', cost: 30, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  ammoRefill: { kind: 'ammoRefill', meaning: 'Puts rounds back in the magazine.', cost: 25, defaults: {}, maxPerS: 2 },
  reloadBoost: { kind: 'reloadBoost', meaning: 'Reloads go faster for a few seconds.', cost: 25, defaults: { durationS: 3 }, maxPerS: 0.34 },
  maxPipUp: { kind: 'maxPipUp', meaning: 'One more health pip for the rest of the run (at most 3 more).', cost: 400, defaults: {}, maxPerS: 0.02, utility: true },
  extraLife: { kind: 'extraLife', meaning: 'An extra life: the next death revives the player at one pip.', cost: 2500, defaults: {}, maxPerS: 0.02, utility: true },
  invisibility: { kind: 'invisibility', meaning: 'Enemies lose track of the player for a few seconds.', cost: 90, defaults: { durationS: 2 }, maxPerS: 0.2, utility: true },
  growSelf: { kind: 'growSelf', meaning: 'The player grows big and hits 25% harder for a few seconds.', cost: 25, defaults: { durationS: 3 }, maxPerS: 0.34 },
  shrinkSelf: { kind: 'shrinkSelf', meaning: 'The player shrinks and is harder to hit for a few seconds.', cost: 40, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  invulnerable: { kind: 'invulnerable', meaning: 'The player cannot be hurt for a moment.', cost: 150, defaults: {}, maxPerS: 0.2, utility: true },
  magnet: { kind: 'magnet', meaning: 'Pickups fly to the player for a few seconds.', cost: 10, defaults: { durationS: 3, radius: 8 }, maxPerS: 0.34, utility: true },
  scoreMult: { kind: 'scoreMult', meaning: 'Kills score double for a few seconds.', cost: 15, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  thorns: { kind: 'thorns', meaning: 'Enemies that touch the player take damage back.', cost: 40, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  armor: { kind: 'armor', meaning: 'An armour pip that takes the next enemy hit (at most 2).', cost: 120, defaults: {}, maxPerS: 0.1, utility: true },
  rampDamage: { kind: 'rampDamage', meaning: 'The gun hits harder for the rest of the run, stacking up to double.', cost: 30, defaults: {}, maxPerS: 0.5 },
  rocketJump: { kind: 'rocketJump', meaning: 'A blast near the player launches them without hurting them.', cost: 5, defaults: { radius: 4 }, maxPerS: 1, utility: true },
  grapple: { kind: 'grapple', meaning: 'Pulls the player to where it happens.', cost: 10, defaults: {}, maxPerS: 1, utility: true },
  blink: { kind: 'blink', meaning: 'The player blinks a few metres along their aim.', cost: 10, defaults: {}, maxPerS: 1, utility: true },
  // ── On enemies and the world ──
  dropPickup: { kind: 'dropPickup', meaning: 'Drops a pickup (count picks which: 1 heart, 2 shield, ...).', cost: 60, defaults: { count: 1 }, maxPerS: 0.3, utility: true },
  luck: { kind: 'luck', meaning: 'Enemies drop pickups much more often for a few seconds.', cost: 30, defaults: { durationS: 3 }, maxPerS: 0.34, utility: true },
  slowEnemies: { kind: 'slowEnemies', meaning: 'Slows enemies within radius to half speed for a few seconds.', cost: 25, defaults: { radius: 6, durationS: 3 }, area: true, maxPerS: 1, utility: true },
  stunDance: { kind: 'stunDance', meaning: 'Enemies stop and dance on the spot, harmless, for a while.', cost: 30, defaults: {}, maxPerS: 0.75, utility: true },
  polymorph: { kind: 'polymorph', meaning: 'Turns the target into a small harmless critter for a while.', cost: 45, defaults: {}, maxPerS: 0.5, utility: true },
  fear: { kind: 'fear', meaning: 'Enemies run away from the player for a while.', cost: 25, defaults: {}, maxPerS: 0.75, utility: true },
  corpseExplode: { kind: 'corpseExplode', meaning: 'Enemies it touches explode when they die.', cost: 40, defaults: { radius: 3 }, maxPerS: 1, utility: true },
  chainOnDeath: { kind: 'chainOnDeath', meaning: 'When the target dies its statuses pass to enemies near it.', cost: 20, defaults: { radius: 4 }, maxPerS: 1, utility: true },
  gravityWorld: { kind: 'gravityWorld', meaning: 'Low gravity for everyone: floaty jumps, slow shells, sluggish enemies.', cost: 20, defaults: { durationS: 4 }, maxPerS: 0.25, utility: true },
  freezeTime: { kind: 'freezeTime', meaning: 'Stops time for enemies and their shots while the player moves.', cost: 120, defaults: {}, maxPerS: 0.2, utility: true },
  reveal: { kind: 'reveal', meaning: 'Shows every enemy through walls for a while.', cost: 5, defaults: { durationS: 4 }, maxPerS: 0.25, utility: true },
  enlarge: { kind: 'enlarge', meaning: 'Makes the target big and slow (easier to hit) for a while.', cost: 15, defaults: {}, maxPerS: 0.75, utility: true },
  launchEnemy: { kind: 'launchEnemy', meaning: 'Launches the target high into the air, helpless.', cost: 20, defaults: {}, maxPerS: 1, utility: true },
  yank: { kind: 'yank', meaning: 'Yanks the target to just in front of the player.', cost: 12, defaults: {}, maxPerS: 1, utility: true },
  bounty: { kind: 'bounty', meaning: 'Puts a bounty on an enemy: killing it gives score and a pip.', cost: 20, defaults: {}, maxPerS: 0.2, utility: true },
  // ── Companions (power sets their damage; at most 4 at once) ──
  summonDrone: { kind: 'summonDrone', meaning: 'Summons a drone that follows the player and shoots enemies.', cost: 60, defaults: { durationS: 10 }, maxPerS: 0.25 },
  summonPet: { kind: 'summonPet', meaning: 'Summons a pet that runs at enemies and bites them.', cost: 50, defaults: { durationS: 10 }, maxPerS: 0.25 },
  summonTurret: { kind: 'summonTurret', meaning: 'Places a turret that stays and shoots enemies.', cost: 50, defaults: { durationS: 10 }, maxPerS: 0.25 },
  summonOrbs: { kind: 'summonOrbs', meaning: 'Orbs circle the player, block enemy shots and burn what they touch.', cost: 40, defaults: { durationS: 10 }, maxPerS: 0.25 },
  summonDecoy: { kind: 'summonDecoy', meaning: 'Leaves a decoy that enemies chase and shoot instead.', cost: 40, defaults: { durationS: 5 }, maxPerS: 0.25, utility: true },
  // ── Matter and creatures (sim/matter.ts) ──
  knockDown: { kind: 'knockDown', meaning: 'Knocks the target over: helpless for 0.6 to 2 s (bosses only stagger).', cost: 22, defaults: {}, maxPerS: 1, utility: true },
  glue: { kind: 'glue', meaning: 'Gums the target up: slower with each stack; three stacks root it for 1 s.', cost: 16, defaults: {}, maxPerS: 2, utility: true },
  repelAura: { kind: 'repelAura', meaning: 'A patch of radius enemies flee out of and will not attack from, for durationS.', cost: 14, defaults: { radius: 3, durationS: 3 }, area: true, maxPerS: 0.75, utility: true },
  shatter: { kind: 'shatter', meaning: 'The shot shatters into count small, short-lived shards.', cost: 2, defaults: { count: 4 }, shotShare: 0.35 },
  puddle: { kind: 'puddle', meaning: 'Leaves a slippery puddle of radius for durationS: enemies in it slow down and slide.', cost: 12, defaults: { radius: 2, durationS: 4 }, area: true, maxPerS: 1, utility: true },
  gasCloud: { kind: 'gasCloud', meaning: 'A lingering, drifting gas cloud; count: 1 chokes, 2 makes enemies flee, 3 makes them sleepy.', cost: 16, defaults: { radius: 3, durationS: 4, count: 1 }, area: true, maxPerS: 1, utility: true },
  poison: { kind: 'poison', meaning: 'Poisons the target: damage over durationS, stacking three times.', cost: 22, defaults: { durationS: 4 }, maxPerS: 2 },
  blind: { kind: 'blind', meaning: 'The target loses sight of the player: it wanders and does not attack for durationS.', cost: 24, defaults: { durationS: 2 }, maxPerS: 0.75, utility: true },
  critter: { kind: 'critter', meaning: 'The shot lands as a small creature that runs at the nearest enemy and bites for 3 to 5 s.', cost: 40, defaults: { durationS: 4 }, maxPerS: 0.6 },
  eat: { kind: 'eat', meaning: 'Eats a bite of the target: heals the player a share of the damage dealt.', cost: 6, defaults: {}, shotShare: 0.35 },
  slam: { kind: 'slam', meaning: 'A ground slam ring of radius: knocks back and briefly stuns everything in it.', cost: 14, defaults: { radius: 3 }, area: true, maxPerS: 1 },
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
  onDash: { trigger: 'onDash', meaning: 'When the player dashes.', freq: 0.3, per: 'second' },
  onJump: { trigger: 'onJump', meaning: 'When the player jumps.', freq: 0.4, per: 'second' },
  onDoubleJump: { trigger: 'onDoubleJump', meaning: 'When the player jumps again in mid-air.', freq: 0.15, per: 'second' },
  onLand: { trigger: 'onLand', meaning: 'When the player lands.', freq: 0.4, per: 'second' },
  onSlide: { trigger: 'onSlide', meaning: 'When the player starts a slide.', freq: 0.2, per: 'second' },
  whileMoving: { trigger: 'whileMoving', meaning: 'Only while the player is moving.', freq: 1.5, per: 'second' },
  whileStill: { trigger: 'whileStill', meaning: 'Only while the player stands still.', freq: 0.5, per: 'second' },
  whileSliding: { trigger: 'whileSliding', meaning: 'Only while the player slides.', freq: 0.3, per: 'second' },
  onHeadshot: { trigger: 'onHeadshot', meaning: 'When a shot hits an enemy\'s weak point.', freq: 0.15, per: 'shot' },
  onMultiKill: { trigger: 'onMultiKill', meaning: 'When two or more enemies die within a second.', freq: 0.05, per: 'second' },
  onRoomStart: { trigger: 'onRoomStart', meaning: 'When a fight starts.', freq: 0.02, per: 'second' },
  onPickup: { trigger: 'onPickup', meaning: 'When the player picks something up.', freq: 0.03, per: 'second' },
  onEnemyDeathNear: { trigger: 'onEnemyDeathNear', meaning: 'When an enemy dies near the player.', freq: 0.1, per: 'second' },
  whenFullHealth: { trigger: 'whenFullHealth', meaning: 'Only while the player is at full health.', freq: 0.8, per: 'second' },
  onShieldBreak: { trigger: 'onShieldBreak', meaning: 'When the player\'s shield or armour takes a hit.', freq: 0.03, per: 'second' },
  everyNthShot: { trigger: 'everyNthShot', meaning: 'Every n-th shot the gun fires.', freq: 1, per: 'shot' },
  onLastShot: { trigger: 'onLastShot', meaning: 'The last shot in the magazine.', freq: 1, per: 'reload' },
  onFirstShot: { trigger: 'onFirstShot', meaning: 'The first shot after a reload.', freq: 1, per: 'reload' },
  onMiss: { trigger: 'onMiss', meaning: 'When a shot ends without hitting anything.', freq: 0.3, per: 'shot' },
  onCrouch: { trigger: 'onCrouch', meaning: 'When the player crouches.', freq: 0.2, per: 'second' },
  whileCrouching: { trigger: 'whileCrouching', meaning: 'Only while the player crouches.', freq: 0.3, per: 'second' },
  onKillStreak: { trigger: 'onKillStreak', meaning: 'When the player kills n enemies (default 3) without being hit.', freq: 0.05, per: 'second' },
  whileAiming: { trigger: 'whileAiming', meaning: 'Only while the player aims down the sights.', freq: 0.3, per: 'second' },
  always: { trigger: 'always', meaning: 'All the time while the gun is held.', freq: 2, per: 'second' },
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
  sliding: { flight: 'sliding', meaning: 'Drops to the floor and skids along it, rebounding off walls and bowling over enemies.', mult: 1.15 },
};
