// Timed buffs on the player and the world, shared by the gun's effects (extra-effects.ts)
// and by pickups (world.ts / enemies.ts pickUp): one table of seconds left and strength per
// buff, counted down each step in real sim seconds, and the PlayerMods that game/player.ts
// reads, rebuilt from it every step. Stacking: a refresh keeps the longer time and the
// stronger power; every buff has a cap (BUFF_CAPS). Pure and deterministic.

import { MAX_PIPS } from './effect-handlers';
import type { Sim } from './sim';
import { freshPerks, neutralMods, type Perks, type PlayerMods } from './types';

export type BuffName = 'speed' | 'jump' | 'lowGrav' | 'glide' | 'jetpack' | 'dash' | 'reload' | 'invis' | 'grow' | 'shrink'
  | 'magnet' | 'score' | 'thorns' | 'luck' | 'gravityWorld' | 'freezeTime' | 'reveal' | 'infiniteAmmo';

export const BUFF_NAMES: readonly BuffName[] = ['speed', 'jump', 'lowGrav', 'glide', 'jetpack', 'dash', 'reload', 'invis', 'grow',
  'shrink', 'magnet', 'score', 'thorns', 'luck', 'gravityWorld', 'freezeTime', 'reveal', 'infiniteAmmo'];

/** Longest a buff may run, seconds. */
export const BUFF_MAX_S = 20;
/** freezeTime never runs longer than this (it would stop the room). */
export const FREEZE_TIME_MAX_S = 4;
/** Player speed multiplier at most (speed pickups and speed boosts do not stack past it). */
export const SPEED_MUL_MAX = 1.6;
export const JUMP_MUL_MAX = 1.5;
export const DASH_MUL_MAX = 1.6;
/** Low gravity on the player: gravity × this at power 1 (× 0.75 at power 0). */
export const LOW_GRAVITY_MIN = 0.4;
/** Jetpack thrust at power 1, m/s² (gravity is 26). */
export const JETPACK_THRUST = 44;
/** growSelf: body scale and damage dealt. shrinkSelf: body scale. */
export const GROW_SIZE = 1.4;
export const GROW_DAMAGE = 1.25;
export const SHRINK_SIZE = 0.6;
/** Extra max pips maxPipUp can give in a run; spare lives at once. */
export const BONUS_PIPS_MAX = 3;
export const LIVES_MAX = 1;
/** rampDamage: × (1 + RAMP_STEP × power) per firing, up to RAMP_MAX for the run. */
export const RAMP_STEP = 0.1;
export const RAMP_MAX = 2;
/** Armour pips at most. */
export const ARMOR_MAX = 2;

export interface BuffState {
  /** Seconds left per buff (absent = off). */
  s: Partial<Record<BuffName, number>>;
  /** Strength 0-1 per buff while it runs. */
  p: Partial<Record<BuffName, number>>;
  /** Armour pips: each takes one enemy hit. */
  armor: number;
  /** The player's position when invisibility started (enemies chase it instead). */
  lastSeen: [number, number, number];
}

const states = new WeakMap<object, BuffState>();

export function buffsOf(sim: Sim): BuffState {
  let b = states.get(sim);
  if (!b) {
    b = { s: {}, p: {}, armor: 0, lastSeen: [0, 0, 0] };
    states.set(sim, b);
  }
  return b;
}

/** Starts or refreshes `name` for `seconds` at strength `power` (longer time and stronger power win). */
export function buff(sim: Sim, name: BuffName, seconds: number, power: number): void {
  const b = buffsOf(sim);
  const cap = name === 'freezeTime' ? FREEZE_TIME_MAX_S : BUFF_MAX_S;
  const s = Math.min(cap, Math.max(0, seconds));
  if (s <= 0) return;
  if (name === 'invis' && !(b.s.invis! > 0)) {
    const p = sim.player.pos;
    b.lastSeen = [p[0], p[1], p[2]];
  }
  b.s[name] = Math.max(b.s[name] ?? 0, s);
  b.p[name] = Math.max(b.p[name] ?? 0, Math.min(1, Math.max(0, power)));
}

export function active(sim: Sim, name: BuffName): boolean {
  return (buffsOf(sim).s[name] ?? 0) > 0;
}

export function power(sim: Sim, name: BuffName): number {
  const b = buffsOf(sim);
  return (b.s[name] ?? 0) > 0 ? b.p[name] ?? 0 : 0;
}

export function secondsLeft(sim: Sim, name: BuffName): number {
  return buffsOf(sim).s[name] ?? 0;
}

/** The run-long perks of the sim's player (created on first use). */
export function perksOf(sim: Sim): Perks {
  const p = sim.player;
  if (!p.perks) p.perks = freshPerks();
  return p.perks;
}

/** Most pips the player may have: MAX_PIPS plus maxPipUp's bonus. */
export function maxPips(sim: Sim): number {
  return MAX_PIPS + (sim.player.perks?.bonusPips ?? 0);
}

/** The sim player's PlayerMods (created on first use). */
export function modsOf(sim: Sim): PlayerMods {
  const p = sim.player;
  if (!p.mods) p.mods = neutralMods();
  return p.mods;
}

/** Counts every buff down by `dt` and rebuilds the player's mods from what is left. */
export function stepBuffs(sim: Sim, dt: number): void {
  const b = buffsOf(sim);
  for (const name of BUFF_NAMES) {
    const left = b.s[name];
    if (left === undefined) continue;
    if (left - dt <= 1e-9) { delete b.s[name]; delete b.p[name]; } else b.s[name] = left - dt;
  }
  const m = modsOf(sim);
  const pw = (n: BuffName): number => ((b.s[n] ?? 0) > 0 ? b.p[n] ?? 0 : -1);
  const sp = pw('speed');
  m.speedMul = sp < 0 ? 1 : Math.min(SPEED_MUL_MAX, 1 + 0.2 + 0.4 * sp);
  const jp = pw('jump');
  m.jumpMul = jp < 0 ? 1 : Math.min(JUMP_MUL_MAX, 1.15 + 0.35 * jp);
  m.airJumps = jp < 0 ? 0 : jp >= 0.75 ? 2 : 1;
  const lg = Math.max(pw('lowGrav'), pw('gravityWorld'));
  m.gravityMul = lg < 0 ? 1 : 0.75 - (0.75 - LOW_GRAVITY_MIN) * lg;
  m.glide = pw('glide') >= 0;
  const jet = pw('jetpack');
  m.jetpack = jet < 0 ? 0 : JETPACK_THRUST * (0.6 + 0.4 * jet);
  const dp = pw('dash');
  m.dashMul = dp < 0 ? 1 : Math.min(DASH_MUL_MAX, 1.2 + 0.4 * dp);
  m.size = pw('grow') >= 0 ? GROW_SIZE : pw('shrink') >= 0 ? SHRINK_SIZE : 1;
}

/** True while a buff of any kind runs (for the HUD row). */
export function activeBuffs(sim: Sim): { name: BuffName; s: number }[] {
  const b = buffsOf(sim);
  return BUFF_NAMES.filter((n) => (b.s[n] ?? 0) > 0).map((n) => ({ name: n, s: b.s[n]! }));
}
