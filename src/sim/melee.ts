// Melee swings (Emitter kind 'melee') and bayonets (Emitter.bayonet). A swing is not a spray of
// little shots: it is one arc in front of the eye, `reach` metres out (Emitter.reach, else
// MELEE_REACH_M) and meleeArcDeg(spreadDeg) wide, tilted with the aim. Everything whose body
// reaches into that arc is cut at once, which is what the swing animation and its arc show:
// enemies at the edge of reach, fliers the player looks up at, two enemies side by side.
//
// To close distance fairly, a swing at an enemy under the crosshair that is out of reach first
// carries the player toward it (the lunge, matter.ts lungePlan) over LUNGE_STEPS steps; the cut
// lands where the lunge ends. Every melee weapon lunges at least MELEE_LUNGE_M (Emitter.lunge
// sets more). No movement tech: it only happens on a swing, only toward an enemy, never past it.
//
// The swing's 'shot' (what its on-hit rules see) lives only for the step of the cut.

import type { Recipe } from '../recipe/schema';
import { blockShotQuiet, headHit, shieldBlocks } from './enemies';
import { DT, EYE_HEIGHT, MELEE_REACH_M, type Sim } from './sim';
import { isEnemyTarget, type Shot, type SimEvent, type Target, type Vec3 } from './types';

/** Every melee swing lunges at least this far toward an enemy under the crosshair that is out of reach. */
export const MELEE_LUNGE_M = 3.5;
/** A lunge takes this many steps (about 0.12 s): a quick carry, not a teleport. */
export const LUNGE_STEPS = 7;
/** The swing's band above and below the aim line, at the player and widening with distance (tan). */
export const SWING_BAND_M = 0.9;
export const SWING_BAND_TAN = 0.45;
/**
 * The swing reaches this much further up than down: an overhead arc. A flier hovering over the player's head (a
 * shooter on a crate, a carrier above) is cut by a level swing without looking up at it. Height only: it never
 * reaches further out.
 */
export const SWING_UP_M = 1.4;
/** A bayonet stabs an enemy within this far (body surface) and this half-angle of the aim. */
export const BAYONET_REACH_M = 2.6;
export const BAYONET_HALF_DEG = 35;
/** A bayonet stab hits this many times as hard as one of the gun's shots, and at least BAYONET_MIN_DAMAGE. */
export const BAYONET_MULT = 2.5;
export const BAYONET_MIN_DAMAGE = 30;

const EPS = 1e-9;

/** Weapons that reach at least this far (spear, whip) may swing a narrow line; shorter ones always sweep MELEE_MIN_ARC_DEG. */
export const MELEE_LONG_M = 4.5;
export const MELEE_MIN_ARC_DEG = 45;

/** A melee weapon's full arc, degrees, from its spreadDeg (0-60): a spear's 8 → 24°, a sword's 60 → 115°; a short weapon at least 45°. */
export function meleeArcDeg(spreadDeg: number, reach = MELEE_REACH_M): number {
  return Math.min(120, Math.max(reach >= MELEE_LONG_M ? 16 : MELEE_MIN_ARC_DEG, 10 + 1.75 * spreadDeg));
}

/** How far a melee recipe's swing reaches, metres. */
export function meleeReach(r: Recipe): number {
  return r.emitter.reach ?? MELEE_REACH_M;
}

/**
 * Where a swing from `eye` along unit `aim`, `reach` m out and `arcDeg` wide, first touches target
 * `tg` (its body sphere), into `out`; false when it is outside the arc.
 */
export function swingTouches(eye: Vec3, aim: Vec3, reach: number, arcDeg: number, tg: Target, out: Vec3): boolean {
  const dx = tg.pos[0] - eye[0];
  const dy = tg.pos[1] - eye[1];
  const dz = tg.pos[2] - eye[2];
  const hd = Math.hypot(dx, dz);
  const r = tg.radius;
  // In reach: the nearest point of its body within reach (horizontally; the band handles height).
  if (hd - r > reach) return false;
  const al = Math.hypot(aim[0], aim[2]);
  if (hd > r * 0.5) {
    // Inside the arc: its bearing within half the arc of the aim's, widened by how wide it looks.
    const ax = al > EPS ? aim[0] / al : 0;
    const az = al > EPS ? aim[2] / al : -1;
    const c = (dx * ax + dz * az) / hd;
    const half = (arcDeg * Math.PI) / 360 + Math.asin(Math.min(1, r / hd));
    if (c < Math.cos(Math.min(Math.PI, half))) return false;
  }
  // Inside the band: the aim line's height out at that distance, give or take the band.
  const pitchY = al > EPS ? (aim[1] / al) * hd : 0;
  const band = SWING_BAND_M + SWING_BAND_TAN * hd + r;
  if (dy - pitchY > band + SWING_UP_M || pitchY - dy > band) return false;
  // The cut lands on the body's near side, toward the eye.
  const d = Math.hypot(dx, dy, dz);
  const k = d > EPS ? Math.max(0, d - r) / d : 0;
  out[0] = eye[0] + dx * k; out[1] = eye[1] + dy * k; out[2] = eye[2] + dz * k;
  return true;
}

const contact: Vec3 = [0, 0, 0];
const eyeAt: Vec3 = [0, 0, 0];

/**
 * Cuts everything in the arc in front of the eye with `shot` (the swing's carrier: its damage and its
 * recipe's on-hit rules). A shield enemy's plate turned toward the cut stops it (its head does not).
 * Emits 'swing'. Returns how many it cut.
 */
export function cutArc(sim: Sim, shot: Shot, aim: Vec3, reach: number, arcDeg: number, events: SimEvent[]): number {
  const p = sim.player.pos;
  eyeAt[0] = p[0]; eyeAt[1] = p[1] + EYE_HEIGHT; eyeAt[2] = p[2];
  let hits = 0;
  const targets = sim.targets;
  const n = targets.length;
  for (let i = 0; i < n; i++) {
    const tg = targets[i]!;
    if (!tg.alive || shot.hitIds.indexOf(tg.id) >= 0) continue;
    if (!swingTouches(eyeAt, aim, reach, arcDeg, tg, contact)) continue;
    shot.pos[0] = contact[0]; shot.pos[1] = contact[1]; shot.pos[2] = contact[2];
    if (tg.kind === 'shield' && shieldBlocks(tg, shot.vel) && !headHit(tg, shot.pos, shot.radius)) {
      blockShotQuiet(sim, shot, tg, events);
      continue;
    }
    sim.damageTarget(shot, tg, events);
    hits++;
  }
  events.push({ t: 'swing', pos: [eyeAt[0], eyeAt[1], eyeAt[2]], dir: [aim[0], aim[1], aim[2]], reach, arcDeg, hits });
  return hits;
}

/** The living enemy a bayonet would stab now: within BAYONET_REACH_M of the eye and BAYONET_HALF_DEG of the aim. */
export function bayonetTarget(sim: Sim, aim: Vec3): Target | null {
  const p = sim.player.pos;
  const ex = p[0]; const ey = p[1] + EYE_HEIGHT; const ez = p[2];
  const cos = Math.cos((BAYONET_HALF_DEG * Math.PI) / 180);
  let best: Target | null = null;
  let bestD = Infinity;
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const dx = t.pos[0] - ex; const dy = t.pos[1] - ey; const dz = t.pos[2] - ez;
    const d = Math.hypot(dx, dy, dz);
    if (d - t.radius > BAYONET_REACH_M || d < EPS) continue;
    if ((dx * aim[0] + dy * aim[1] + dz * aim[2]) / d < cos && d > t.radius) continue;
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

const stabs = new WeakMap<Recipe, Recipe>();
/** The stab a bayonet gun makes: one hard cut (BAYONET_MULT × its shot, at least BAYONET_MIN_DAMAGE), no rules. Cached. */
export function bayonetRecipe(r: Recipe): Recipe {
  let s = stabs.get(r);
  if (!s) {
    const dmg = Math.max(BAYONET_MIN_DAMAGE, r.projectile.damage * r.emitter.count * BAYONET_MULT);
    const { bayonet: _b, ...emitter } = r.emitter;
    s = {
      ...r, emitter: { ...emitter, kind: 'melee', count: 1, spreadDeg: 10 }, rules: [],
      projectile: { ...r.projectile, damage: dmg, speed: 40, size: 0.3, flight: ['piercing'] },
      look: { ...r.look, primary: '#d8dde2', secondary: '#8a8f96' },
    };
    stabs.set(r, s);
  }
  return s;
}

/** A pending lunge: the player is carried from `from` to `to` over LUNGE_STEPS steps, then the swing lands. */
export interface Lunge { from: Vec3; to: Vec3; left: number }

/** Moves the player one step along a lunge (emits playerMove). True on its last step. */
export function stepLunge(sim: Sim, l: Lunge, events: SimEvent[]): boolean {
  l.left--;
  const t = 1 - l.left / LUNGE_STEPS;
  const pl = sim.player;
  const x = l.from[0] + (l.to[0] - l.from[0]) * t;
  const z = l.from[2] + (l.to[2] - l.from[2]) * t;
  const vx = (l.to[0] - l.from[0]) / (LUNGE_STEPS * DT);
  const vz = (l.to[2] - l.from[2]) / (LUNGE_STEPS * DT);
  pl.pos[0] = x; pl.pos[2] = z;
  const done = l.left <= 0;
  // Carried along while it lasts; it ends at a walk, not a skid.
  events.push({ t: 'playerMove', pos: [x, pl.pos[1], z], vel: done ? [vx * 0.15, pl.vel[1], vz * 0.15] : [vx, pl.vel[1], vz] });
  return done;
}
