// Pure numbers for the looks of the newer flights (shots.ts draws them):
//   - phasing: a translucent ghost with echoes, flickering while it is inside a solid;
//   - accelerating: a streak that stretches and a glow that heats up with the speed gained;
//   - airdrop: a target marker on the floor under the falling shot, closing in as it nears;
//   - desperation: how hot the gun runs at the player's missing health.
// No three.js here: unit-testable.

import type { AABB } from '../../sim/types';
import { ACCEL_MAX } from '../../sim/flight';

const clamp01 = (x: number) => (x > 0 ? (x < 1 ? x : 1) : 0);

/**
 * How far an accelerating shot is through its speed-up: 0 at its launch speed,
 * 1 at ACCEL_MAX × it. Junk in gives 0.
 */
export function accelHeat(speed: number, launch: number): number {
  if (!(launch > 0) || !Number.isFinite(speed)) return 0;
  return clamp01((speed / launch - 1) / (ACCEL_MAX - 1));
}

/**
 * The accelerating streak for heat `u` (accelHeat) and shot radius `r`: its length
 * behind the shot (m), its width, and how far its colour has gone to white-hot (0..1).
 */
export function accelStreak(u: number, r: number): { len: number; width: number; hot: number; glow: number } {
  const k = clamp01(u);
  const rr = Math.max(0.03, r);
  return { len: rr * (3 + 22 * k), width: rr * (0.9 + 0.5 * k), hot: k * k, glow: 1.3 + 1.4 * k };
}

/**
 * The top of the floor under (x, z), at or below height `y`: the highest solid top
 * there no higher than `y`, else `floor`.
 */
export function floorBelow(solids: readonly AABB[], x: number, y: number, z: number, floor = 0): number {
  let best = floor;
  for (const b of solids) {
    if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2]) continue;
    const top = b.max[1];
    if (top <= y + 1e-6 && top > best) best = top;
  }
  return best;
}

/** True when a point is inside one of `solids` (a phasing shot passing through it). */
export function insideSolid(solids: readonly AABB[], x: number, y: number, z: number): boolean {
  for (const b of solids) {
    if (x > b.min[0] && x < b.max[0] && y > b.min[1] && y < b.max[1] && z > b.min[2] && z < b.max[2]) return true;
  }
  return false;
}

/** Height (m) over which an airdrop's floor marker closes from wide to tight. */
export const AIRDROP_MARK_FROM = 12;

/**
 * The floor marker under a falling airdrop shot `above` metres over the floor, of radius
 * `r`: the ring's radius (wide high up, tight at impact), its brightness (rising as the
 * shot nears) and the blink rate (Hz, faster as it nears).
 */
export function airdropMarker(above: number, r: number): { radius: number; alpha: number; blinkHz: number } {
  const n = 1 - clamp01((Number.isFinite(above) ? above : AIRDROP_MARK_FROM) / AIRDROP_MARK_FROM);
  const tight = Math.max(0.35, r * 2.2);
  return { radius: tight + (1 - n) * 1.6, alpha: 0.35 + 0.6 * n, blinkHz: 3 + 9 * n * n };
}

/** Seconds for a shot falling at `vy` (m/s, negative down) to drop `above` metres (clamped 0.05..3). */
export function fallSeconds(above: number, vy: number): number {
  const v = Math.abs(vy);
  if (!(v > 1e-3) || !(above > 0)) return 0.05;
  return Math.max(0.05, Math.min(3, above / v));
}

/** How far through a solid's flicker a phasing shot is drawn: visible on alternate 1/30 s beats. */
export function phaseVisible(time: number, id: number): boolean {
  return (Math.floor(time * 30) + id) % 2 === 0;
}

/**
 * The desperation look for an emitter with `desperation` d at pips `pips` of `maxPips`:
 * `level` 0..1 (missing health, 0 when the gun has none), and the gun's rate multiplier
 * (sim.desperationFactor's formula) that speeds the fire animation.
 */
export function desperationLook(d: number, pips: number, maxPips: number): { level: number; rate: number } {
  if (!(d > 0) || !(maxPips > 1)) return { level: 0, rate: 1 };
  const missing = clamp01((maxPips - pips) / (maxPips - 1));
  return { level: missing, rate: 1 + d * missing };
}

/** The HUD edge pulse for desperation level `l`: opacity (quantised to 0.05) and pulse period (s). */
export function desperationPulse(l: number): { opacity: number; periodS: number } {
  const k = clamp01(l);
  if (k <= 0) return { opacity: 0, periodS: 0 };
  return { opacity: Math.round((0.25 + 0.65 * k) * 20) / 20, periodS: Math.round((1.4 - 0.9 * k) * 20) / 20 };
}

/** Seconds a ricochet's fresh segment flares after a bounce. */
export const BOUNCE_FLARE_S = 0.25;

/**
 * A ricochet's streak after `bounces` bounces, `since` seconds after the last: each bounce leaves it
 * brighter (glow gain, up to three bounces) and whiter (core lerp to white), plus a short flare.
 */
export function bounceGlow(bounces: number, since: number): { gain: number; white: number } {
  if (bounces <= 0) return { gain: 1, white: 0 };
  const flare = since >= 0 && since < BOUNCE_FLARE_S ? 1 - since / BOUNCE_FLARE_S : 0;
  const n = Math.min(3, bounces);
  return { gain: 1 + 0.35 * n + 1.2 * flare, white: Math.min(0.85, 0.15 * n + 0.5 * flare) };
}
