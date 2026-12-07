// A held shield (Emitter.guard): raised while the player holds aim (FireInput.ads) or crouches, it
// stops what reaches the player from the front: enemy orbs, hostile shots and contact hits (a
// chaser's bite is pushed back off it). Each stop costs one of GUARD_HITS; the last one breaks it,
// and a broken shield stays down for GUARD_REARM_S, then comes back whole. Lowered, it regains a
// point every GUARD_REGEN_S. guard 2 (reflects) sends each orb it stops back at the enemies as the
// player's own shot. Hits from behind or the side get through: the shield is a plate, not a bubble.
// The gun still fires while it is raised (crouch to hold it up and shoot over it). Blocks within
// GUARD_MERGE_S of each other (a volley) cost one point, and a broken plate re-arms in GUARD_REARM_S.
//
// Sim.guardUp, guardHits and the 'guard' event are what the renderer reads (gunview's raised plate,
// its cracks and the block flash).

import { normalize, STARTER, type Recipe } from '../recipe/schema';
import { DT, EYE_HEIGHT, type Sim } from './sim';
import { isEnemyTarget, type SimEvent, type Vec3 } from './types';

/** Blocks a raised shield takes before it breaks. */
export const GUARD_HITS = 5;
/** A broken shield stays down this long, then comes back whole. */
export const GUARD_REARM_S = 3;
/** Blocks this close together (a volley, a triple shot) cost one point between them. */
export const GUARD_MERGE_S = 0.2;
/** The plate stands this far out in front of the body: orbs stop on it, short of the player. */
export const GUARD_PLATE_M = 0.5;
/** Half-angle of the front the raised shield covers (horizontal, from the aim). */
export const GUARD_ARC_DEG = 70;
/** Lowered and whole again one point at a time, this often. */
export const GUARD_REGEN_S = 1.5;
/** A reflected orb flies back this fast and hits this hard. */
export const REFLECT_SPEED = 40;
export const REFLECT_DAMAGE = 24;
/** A reflected orb turns to the enemy nearest its way back within this cone and range. */
const REFLECT_CONE = Math.cos((40 * Math.PI) / 180);
const REFLECT_RANGE = 40;
const EPS = 1e-9;

/** The player's own shot a reflected orb becomes: a bright bolt with no rules. */
export const REFLECT_RECIPE: Recipe = normalize({
  ...STARTER,
  emitter: { ...STARTER.emitter, kind: 'single', count: 1, spreadDeg: 0 },
  projectile: { ...STARTER.projectile, shape: 'sphere', size: 0.22, speed: REFLECT_SPEED, lifeS: 1.5, damage: REFLECT_DAMAGE, flight: ['straight'] },
  rules: [],
  look: { ...STARTER.look, name: 'Reflected Shot', primary: '#9fe8ff', secondary: '#ffffff' },
});

/** Sets Sim.guardUp for this step: a shield gun, aim held or crouching, not broken. Refills while lowered. */
export function stepGuard(sim: Sim, ads: boolean): void {
  const g = sim.recipe.emitter.guard ?? 0;
  if (g <= 0) { sim.guardUp = false; sim.guardHits = GUARD_HITS; return; }
  const broken = sim.shieldRearmS > EPS;
  if (!broken && sim.guardHits <= 0) sim.guardHits = GUARD_HITS; // re-armed whole
  const crouching = sim.player.motion?.crouching === true;
  sim.guardUp = !broken && (ads || crouching);
  if (!sim.guardUp && !broken && sim.guardHits < GUARD_HITS) {
    sim.guardRegen += DT;
    if (sim.guardRegen >= GUARD_REGEN_S) { sim.guardRegen = 0; sim.guardHits++; }
  } else sim.guardRegen = 0;
}

/** True when the raised shield faces `from` (a point in the world): within GUARD_ARC_DEG of the aim, horizontally. */
export function guardFaces(sim: Sim, from: Vec3): boolean {
  if (!sim.guardUp) return false;
  const p = sim.player;
  const dx = from[0] - p.pos[0];
  const dz = from[2] - p.pos[2];
  const d = Math.hypot(dx, dz);
  const al = Math.hypot(p.aim[0], p.aim[2]);
  if (al < EPS) return false;
  // Right on top of the player: whatever it is, it came in over the plate's edge.
  if (d < 0.05) return true;
  return (dx * p.aim[0] + dz * p.aim[2]) / (d * al) >= Math.cos((GUARD_ARC_DEG * Math.PI) / 180);
}

/**
 * The raised shield stops something arriving at `at`: one point spent (the last breaks it, starting
 * the re-arm and the onShieldBreak rules). Emits 'guard' and 'blocked'. `vel` (an orb's) with a
 * reflecting shield: the orb comes back as the player's shot.
 */
export function guardBlock(sim: Sim, at: Vec3, events: SimEvent[], vel?: Vec3): void {
  if (!(sim.time - sim.guardLastAt < GUARD_MERGE_S - EPS)) {
    sim.guardHits = Math.max(0, sim.guardHits - 1);
    sim.guardLastAt = sim.time;
  }
  const pos: Vec3 = [at[0], at[1], at[2]];
  const broke = sim.guardHits === 0;
  const reflect = vel !== undefined && (sim.recipe.emitter.guard ?? 0) >= 2;
  events.push({ t: 'guard', pos, left: sim.guardHits, ...(broke ? { broke: true as const } : {}), ...(reflect ? { reflected: true as const } : {}) });
  events.push({ t: 'blocked', target: -1, pos: [at[0], at[1], at[2]] });
  if (reflect) reflectOrb(sim, at, vel!, events);
  if (broke) {
    sim.guardUp = false;
    sim.shieldRearmS = GUARD_REARM_S;
    sim.trigger(sim.recipe, 'onShieldBreak', sim.muzzlePos(), sim.player.aim, 1, events);
  }
}

const reflectDir: Vec3 = [0, 0, 0];
/** Sends a stopped orb back: toward the enemy nearest its way back, else straight back the way it came. */
function reflectOrb(sim: Sim, at: Vec3, vel: Vec3, events: SimEvent[]): void {
  const sp = Math.hypot(vel[0], vel[1], vel[2]);
  if (sp < EPS) return;
  const bx = -vel[0] / sp; const by = -vel[1] / sp; const bz = -vel[2] / sp;
  let best = REFLECT_CONE;
  reflectDir[0] = bx; reflectDir[1] = by; reflectDir[2] = bz;
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const dx = t.pos[0] - at[0]; const dy = t.pos[1] - at[1]; const dz = t.pos[2] - at[2];
    const d = Math.hypot(dx, dy, dz);
    if (d < EPS || d > REFLECT_RANGE) continue;
    const c = (dx * bx + dy * by + dz * bz) / d;
    if (c > best) { best = c; reflectDir[0] = dx / d; reflectDir[1] = dy / d; reflectDir[2] = dz / d; }
  }
  sim.makeRoom(1, events);
  // Out from the plate, a little in front of the player so it does not start inside them.
  const p = sim.player.pos;
  const start: Vec3 = [at[0], Math.max(at[1], p[1] + 0.5), at[2]];
  if (Math.hypot(start[0] - p[0], start[2] - p[2]) < 0.9) {
    start[0] = p[0] + reflectDir[0] * 0.9; start[2] = p[2] + reflectDir[2] * 0.9; start[1] = p[1] + EYE_HEIGHT - 0.3;
  }
  sim.spawnShot(REFLECT_RECIPE, start, reflectDir, 1, false, events);
}
