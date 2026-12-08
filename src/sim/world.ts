// Room state that lives beside a Sim without being a Sim field (enemies.ts owns
// it): floor hazards, pickups, delayed blasts, telegraphed spawns, room
// modifiers, the navigation grid and what the renderer should draw as warnings.
// Pure: no clock, no randomness beyond its own seeded Rng.
//
// The renderer reads `worldOf(sim)`:
//   hazards      floor tiles (lava always hurts; spikes hurt while `spikesUp`)
//   drops        pickups on the floor (pip = +1 pip, overcharge = damage and rate boost)
//   telegraphs   warnings rebuilt every step (see Telegraph); the array and its
//                objects are reused, so read them within the frame, never keep one
//   feed         one-step notices (pickups, blasts, splits, boss phase changes, heals)

import { makeRng, type Rng } from './rng';
import type { NavGrid } from './nav';
import type { Sim } from './sim';
import type { BossBrain, BossProgram } from './bosses';
import type { Affix, EnemyRank, Vec3 } from './types';

export type HazardKind = 'lava' | 'spikes';
/** A floor rectangle in xz (y = 0). */
/** inert: drawn but harmless yet (lava still creeping in, its grace period: run.ts LAVA TIDE). */
export interface Hazard { kind: HazardKind; min: [number, number]; max: [number, number]; inert?: boolean }

/**
 * Pickups: pip (a heart: +1 pip), shield (blocks the next hit, 15 s), speed (run faster, 8 s), damage (×2 damage,
 * 8 s), rapid (×1.6 fire rate, 8 s), ammo (no ammo used, 8 s), magnet (pickups fly to you, 15 s), star
 * (invulnerable, 4 s), slow (time slows for enemies, 4 s), score (kills score double, 15 s), nuke (60 damage
 * to every enemy, bosses 20), overcharge (damage ×1.5 and fire rate ×1.4, 8 s). Order = PICKUP_KINDS and the
 * dropPickup effect's count (1 = pip ... 12 = overcharge).
 */
export type DropKind = 'pip' | 'shield' | 'speed' | 'damage' | 'rapid' | 'ammo' | 'magnet' | 'star' | 'slow' | 'score' | 'nuke'
  | 'overcharge';
export const PICKUP_KINDS: readonly DropKind[] = ['pip', 'shield', 'speed', 'damage', 'rapid', 'ammo', 'magnet', 'star', 'slow',
  'score', 'nuke', 'overcharge'];
/** Most pickups on the floor at once; a new one past this replaces the oldest. */
export const MAX_DROPS = 12;
/** `placed`: put there by the room (setupRoom), not dropped by an enemy. */
export interface Drop { id: number; kind: DropKind; pos: Vec3; ageS: number; placed?: boolean }

/**
 * Something about to happen, for the renderer to show:
 *   spawn   an enemy arrives at `pos` in `leftS` (a floor ring of `radius`)
 *   sniper  a sniper's charge line from `pos` to `to`; `locked` once it will no longer track
 *   charge  a charger's dash lane from `pos` to `to`
 *   lunge   a chaser about to lunge (`pos` the enemy)
 *   bomb    where a bomber's shell will land (`radius` the blast)
 *   fuse    a blast about to go off at `pos`
 *   heal    a healer's beam from `pos` to `to`
 */
export interface Telegraph {
  /** boss: a flare round a boss winding up; aim: a floor line along a boss attack's path (bosses.ts). */
  kind: 'spawn' | 'sniper' | 'charge' | 'lunge' | 'bomb' | 'fuse' | 'heal' | 'boss' | 'aim';
  pos: Vec3; to?: Vec3; radius: number;
  /** Seconds until it happens (0 for ongoing ones such as heal). */
  leftS: number;
  /** The enemy it belongs to, if any. */
  source?: number;
  locked?: boolean;
}

export interface FeedItem { t: 'pickup' | 'blast' | 'split' | 'phase' | 'heal' | 'hazard'; pos: Vec3; kind?: string; value?: number }

/** A blast waiting on its fuse: hurts the player within `radius`, and enemies too if `damage` > 0. */
/** `src`: what it is, as a hit's caps cause ('BOMB', 'BARREL', 'SLAM'). */
/**
 * `floor`: a landing ring drawn on the floor first (a boss's stomp, mortar, slam): it hits a player whose feet are
 * inside the drawn ring, never one whose body only brushes its edge from outside (stepping out of the ring escapes it).
 */
export interface Blast { pos: Vec3; radius: number; leftS: number; damage: number; src?: string; floor?: boolean }

/** `carrier`: a challenge's carrier (the target it becomes is marked Target.carrier). */
export interface PendingSpawn { kind: string; pos: Vec3; room: number; rank?: EnemyRank; affix?: Affix; leftS: number; units: number; carrier?: boolean }

/** What the room's modifiers change inside the sim (the run sets these). */
export interface SimMods {
  /** Enemy speed factor. */
  enemySpeed: number;
  /** Enemies burst (fuse EXPLODE_FUSE_S) where they die. */
  explosive: boolean;
  /** Upward acceleration added to the airborne player, m/s² (low gravity). */
  lift: number;
  /** Multiplies every enemy drop chance (typed "more powerups", "enemies drop hearts"; the luck effect adds to it). */
  dropChance: number;
  /**
   * No enemy hit lands on the player (hazards, orbs, shells, blasts, contact): the run
   * sets it whenever it is not fighting, since the sim keeps stepping while a gun builds.
   */
  harmless: boolean;
}

/**
 * The run's progression numbers the sim honours (the game folds its RunMods into
 * these; neutral = the game as it was). Gun numbers apply at fire time on top of
 * the calibrated recipe, never written back into it.
 */
export interface RunTune {
  /** Most pips the player may hold (pickups and heals stop here); perks' bonusPips add to it. */
  maxPips: number;
  damageMul: number; fireRateMul: number; reloadSpeedMul: number; magazineMul: number; critMul: number;
  spreadMul: number; shotSpeedMul: number; effectPowerMul: number; effectRadiusMul: number;
  enemyHpMul: number; bossHpMul: number; enemySpeedMul: number; enemyFireRateMul: number; orbSpeedMul: number;
  /** Every enemy and boss wind-up × this, never below TELL_MIN_S. */
  telegraphMul: number;
  dropChanceMul: number;
  /** Enemies the room may still add past its plan (boss summons): the run keeps a room at its unit cap. Infinity = no cap. */
  summonBudget: number;
  /**
   * Most enemies alive at once, every body counted (splitlings and boss calls included): a splitter that dies in a
   * full room leaves fewer splitlings, a boss's call waits. Infinity = no cap.
   */
  liveCap: number;
  /**
   * Burst grace: at most `burstPips` pips lost within any `burstWindowS` seconds (0 = off). Past the
   * cap the player stays invulnerable until the oldest hit in the window ages out (Sim.hurtPlayer).
   */
  burstPips: number;
  burstWindowS: number;
  /**
   * Attack tokens: at most this many melee rushers (chasers, chargers, splitters, shields; swarm and
   * splitlings count half) may be in their attack run at once; the rest hold off at range. Infinity = no cap.
   */
  attackTokens: number;
  /** A new arrival moves at approachMul of its speed for its first approachS seconds (a slow first approach). */
  approachS: number;
  approachMul: number;
  /** Seconds at least between any two ranged enemy shots (shooters' orbs, bombers' shells) across the room; 0 = no gap. */
  volleyGapS: number;
  /** A boss's lull between one attack's end and the next tell, s (bosses.ts BOSS_REST_S when 0). */
  bossRestS: number;
  /** A boss's first this-many seconds are calm: rests × BOSS_CALM_REST, tells × BOSS_CALM_TELL (0 = none). */
  bossCalmS: number;
  /** A charge gun draws this much faster than its chargeS (the run's later acts: its few heavy shots keep up with the crowds). */
  chargeDrawMul: number;
  /** A hurt player's kills drop pips more often: the pip chance × (1 + this × the share of health missing); 0 = never. */
  lowHealthPipBoost: number;
}

export const NEUTRAL_TUNE: Readonly<RunTune> = Object.freeze({
  maxPips: 5, damageMul: 1, fireRateMul: 1, reloadSpeedMul: 1, magazineMul: 1, critMul: 1, spreadMul: 1, shotSpeedMul: 1,
  effectPowerMul: 1, effectRadiusMul: 1, enemyHpMul: 1, bossHpMul: 1, enemySpeedMul: 1, enemyFireRateMul: 1, orbSpeedMul: 1,
  chargeDrawMul: 1, lowHealthPipBoost: 0, telegraphMul: 1, dropChanceMul: 1, summonBudget: Infinity, liveCap: Infinity, burstPips: 0, burstWindowS: 0,
  attackTokens: Infinity, approachS: 0, approachMul: 1, volleyGapS: 0, bossRestS: 0, bossCalmS: 0,
});

/** No wind-up is ever shorter than this, whatever the tune (the progression layer's accessibility floor). */
export const TELL_MIN_S = 0.35;

/** A wind-up of `baseS` under the tune: × telegraphMul, floored at TELL_MIN_S (a base already shorter stays as it is). */
export function tellOf(t: Pick<RunTune, 'telegraphMul'>, baseS: number): number {
  if (t.telegraphMul === 1) return baseS;
  return Math.max(Math.min(baseS, TELL_MIN_S), baseS * t.telegraphMul);
}

export interface World {
  /** Progression numbers (RunTune); the run writes them after each room's setup. */
  tune: RunTune;
  hazards: Hazard[];
  drops: Drop[];
  blasts: Blast[];
  spawns: PendingSpawn[];
  telegraphs: Telegraph[];
  feed: FeedItem[];
  /** sim.time of the last 'hazard' notice per hazard kind (enemies.ts HAZARD_NOTICE_S). */
  hazardNoticeAt: Partial<Record<string, number>>;
  /** Lava: seconds the player has stood on it without a break, and the sim time it last burned them (enemies.ts LAVA_*). */
  lavaStoodS: number;
  lavaBurnAt: number;
  /** sim.time of the last ranged enemy shot (shooter orb or bomber shell): RunTune.volleyGapS spaces them. */
  volleyAt: number;
  /** sim.time the player last lost health (enemies.ts hitPlayer), and the last time a sniper's round did it. */
  playerHitAt: number;
  sniperHitAt: number;
  /** sim.time of the last bomber shell lobbed in a boss room (enemies.ts BOSS_LOB_GAP_S spaces them). */
  bossLobAt: number;
  mods: SimMods;
  /** The room's boss program (bosses.ts); null: the built-in Warden patterns (stepBoss). The run sets it. */
  bossProgram: BossProgram | null;
  /** Boss state machines by target id. */
  bosses: Map<number, BossBrain>;
  /** Spikes are up (hurting) now. */
  spikesUp: boolean;
  /** Barrels already gone off (target ids). */
  spent: Set<number>;
  /** Dead enemies already handled (split, burst, drop), until they leave the target list. */
  handled: Set<number>;
  /** stepBlasts' list of blasts going off this step, reused. */
  due: Blast[];
  /** buildTelegraphs' objects and their `to` points, reused step to step (`telegraphs` holds the first ones in use). */
  tellPool: Telegraph[];
  tellTo: Vec3[];
  rng: Rng;
  /** Pickups' own random stream (which powerup, barrel drops, placed kinds), so adding pickups leaves the enemies' rolls as they were. */
  pickRng: Rng;
  nav: NavGrid | null;
  nextDropId: number;
}

const worlds = new WeakMap<object, World>();

/** Adds a pickup, replacing the oldest past MAX_DROPS. */
export function addDrop(w: World, kind: DropKind, pos: Vec3, placed = false): Drop {
  if (w.drops.length >= MAX_DROPS) w.drops.shift();
  const d: Drop = { id: w.nextDropId++, kind, pos: [pos[0], pos[1], pos[2]], ageS: 0 };
  if (placed) d.placed = true;
  w.drops.push(d);
  return d;
}

/** The sim's RunTune (shorthand for worldOf(sim).tune). */
export function tuneOf(sim: Sim): RunTune {
  return worldOf(sim).tune;
}

export function worldOf(sim: Sim): World {
  let w = worlds.get(sim);
  if (!w) {
    w = {
      tune: { ...NEUTRAL_TUNE },
      hazards: [], drops: [], blasts: [], spawns: [], telegraphs: [], feed: [], hazardNoticeAt: {}, lavaStoodS: 0, lavaBurnAt: -Infinity, volleyAt: -Infinity, playerHitAt: -Infinity, sniperHitAt: -Infinity, bossLobAt: -Infinity,
      mods: { enemySpeed: 1, explosive: false, lift: 0, harmless: false, dropChance: 1 },
      spikesUp: false, spent: new Set(), handled: new Set(), due: [], tellPool: [], tellTo: [],
      // Its own stream, so enemy choices never shift the gun's spread draws.
      bossProgram: null, bosses: new Map(),
      rng: makeRng((sim.cfg.seed ^ 0x5eed1e55) >>> 0), pickRng: makeRng((sim.cfg.seed ^ 0x9d2c5680) >>> 0), nav: null, nextDropId: 1,
    };
    worlds.set(sim, w);
  }
  return w;
}
