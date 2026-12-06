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
import type { EnemyRank, Vec3 } from './types';

export type HazardKind = 'lava' | 'spikes';
/** A floor rectangle in xz (y = 0). */
export interface Hazard { kind: HazardKind; min: [number, number]; max: [number, number] }

export type DropKind = 'pip' | 'overcharge';
export interface Drop { id: number; kind: DropKind; pos: Vec3; ageS: number }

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
  kind: 'spawn' | 'sniper' | 'charge' | 'lunge' | 'bomb' | 'fuse' | 'heal';
  pos: Vec3; to?: Vec3; radius: number;
  /** Seconds until it happens (0 for ongoing ones such as heal). */
  leftS: number;
  /** The enemy it belongs to, if any. */
  source?: number;
  locked?: boolean;
}

export interface FeedItem { t: 'pickup' | 'blast' | 'split' | 'phase' | 'heal' | 'hazard'; pos: Vec3; kind?: string; value?: number }

/** A blast waiting on its fuse: hurts the player within `radius`, and enemies too if `damage` > 0. */
export interface Blast { pos: Vec3; radius: number; leftS: number; damage: number }

export interface PendingSpawn { kind: string; pos: Vec3; room: number; rank?: EnemyRank; leftS: number; units: number }

/** What the room's modifiers change inside the sim (the run sets these). */
export interface SimMods {
  /** Enemy speed factor. */
  enemySpeed: number;
  /** Enemies burst (fuse EXPLODE_FUSE_S) where they die. */
  explosive: boolean;
  /** Upward acceleration added to the airborne player, m/s² (low gravity). */
  lift: number;
  /**
   * No enemy hit lands on the player (hazards, orbs, shells, blasts, contact): the run
   * sets it whenever it is not fighting, since the sim keeps stepping while a gun builds.
   */
  harmless: boolean;
}

export interface World {
  hazards: Hazard[];
  drops: Drop[];
  blasts: Blast[];
  spawns: PendingSpawn[];
  telegraphs: Telegraph[];
  feed: FeedItem[];
  mods: SimMods;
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
  nav: NavGrid | null;
  nextDropId: number;
}

const worlds = new WeakMap<object, World>();

export function worldOf(sim: Sim): World {
  let w = worlds.get(sim);
  if (!w) {
    w = {
      hazards: [], drops: [], blasts: [], spawns: [], telegraphs: [], feed: [],
      mods: { enemySpeed: 1, explosive: false, lift: 0, harmless: false },
      spikesUp: false, spent: new Set(), handled: new Set(), due: [], tellPool: [], tellTo: [],
      // Its own stream, so enemy choices never shift the gun's spread draws.
      rng: makeRng((sim.cfg.seed ^ 0x5eed1e55) >>> 0), nav: null, nextDropId: 1,
    };
    worlds.set(sim, w);
  }
  return w;
}
