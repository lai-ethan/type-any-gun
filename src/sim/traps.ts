// Laid traps (Emitter.trap: tripwires, landmines, bear traps, spike pits, banana peels).
// A trap is a gun shot that does not fly at anything: a placed one is set down on the floor
// TRAP_AHEAD_M in front of the player's feet (a volley side by side), a thrown one (a thrown
// emitter) flies and sticks where it lands. It arms after TRAP_ARM_S, then waits up to
// TRAP_LIFE_S for a living enemy to come within TRAP_TRIGGER_M; it then springs: every enemy
// within TRAP_RADIUS_M (or its widest onHit rule's radius) takes the shot's hit (damage and
// onHit rules, as if the shot had struck it), and the trap expires (its onExpire rules go off).
// It never hits by touch, before or after arming. At most TRAP_MAX live: laying another removes
// the oldest (no onExpire). Events: `trap` with state laid / armed / sprung / gone, the shot id
// and its position, for the renderer to draw a trap (the shot's own model) and its trigger ring.

import { floorAt } from './nav';
import type { Sim } from './sim';
import type { Shot, SimEvent, Target } from './types';
import { isEnemyTarget } from './types';

export const TRAP_ARM_S = 0.6;
export const TRAP_LIFE_S = 25;
export const TRAP_TRIGGER_M = 1.6;
export const TRAP_RADIUS_M = 2.2;
export const TRAP_MAX = 6;
export const TRAP_AHEAD_M = 1.2;
/** How far apart the traps of one volley are set down. */
const TRAP_GAP_M = 0.9;

/** Makes the gun's new shot `s` (the `index`th of `count`) a trap: set down (unless thrown) and counted against TRAP_MAX. */
export function layTrap(sim: Sim, s: Shot, index: number, count: number, events: SimEvent[]): void {
  const thrown = s.recipe.emitter.kind === 'thrown';
  s.trap = { armAt: s.age + TRAP_ARM_S, armed: false };
  if (!thrown) {
    const p = sim.player;
    const l = Math.hypot(p.aim[0], p.aim[2]) || 1;
    const ax = p.aim[0] / l;
    const az = p.aim[2] / l;
    const side = (index - (count - 1) / 2) * TRAP_GAP_M;
    const b = sim.cfg.bounds;
    const x = Math.min(b.max[0] - s.radius, Math.max(b.min[0] + s.radius, p.pos[0] + ax * TRAP_AHEAD_M - az * side));
    const z = Math.min(b.max[2] - s.radius, Math.max(b.min[2] + s.radius, p.pos[2] + az * TRAP_AHEAD_M + ax * side));
    s.pos[0] = x;
    s.pos[2] = z;
    s.pos[1] = floorAt(sim.cfg.solids, x, z, s.radius, p.pos[1]) + s.radius;
    s.vel[0] = 0; s.vel[1] = 0; s.vel[2] = 0;
    s.stuck = true;
  }
  events.push({ t: 'trap', shot: s.id, state: 'laid', pos: [s.pos[0], s.pos[1], s.pos[2]], radius: trapRadius(s) });
  // The oldest traps go past TRAP_MAX.
  const traps = sim.shots.filter((x) => x.trap && !x.dead && x !== s);
  for (let i = 0; i <= traps.length - TRAP_MAX; i++) {
    const old = traps[i]!;
    old.dead = true;
    events.push({ t: 'trap', shot: old.id, state: 'gone', pos: [old.pos[0], old.pos[1], old.pos[2]], radius: 0 });
  }
}

/** How wide a trap's spring reaches: TRAP_RADIUS_M or its widest onHit rule. */
export function trapRadius(s: Shot): number {
  let r = TRAP_RADIUS_M;
  for (const x of s.recipe.rules) if (x.trigger === 'onHit' && x.effect.radius > r) r = Math.min(6, x.effect.radius);
  return r;
}

/** A stuck trap's step: arms, then springs on the first enemy within TRAP_TRIGGER_M. Returns true when it sprang (the caller removes it). */
export function stepTrap(sim: Sim, s: Shot, events: SimEvent[]): boolean {
  const trap = s.trap!;
  if (s.age < trap.armAt) return false;
  if (!trap.armed) {
    trap.armed = true;
    events.push({ t: 'trap', shot: s.id, state: 'armed', pos: [s.pos[0], s.pos[1], s.pos[2]], radius: trapRadius(s) });
  }
  const near = (tg: Target, r: number): boolean => {
    const dx = tg.pos[0] - s.pos[0];
    const dz = tg.pos[2] - s.pos[2];
    const rr = r + tg.radius;
    return dx * dx + dz * dz <= rr * rr && Math.abs(tg.pos[1] - s.pos[1]) <= 2.5;
  };
  const targets = sim.targets;
  let sprung = false;
  for (let i = 0; i < targets.length && !sprung; i++) {
    const tg = targets[i]!;
    sprung = tg.alive && isEnemyTarget(tg) && near(tg, TRAP_TRIGGER_M);
  }
  if (!sprung) return false;
  const radius = trapRadius(s);
  events.push({ t: 'trap', shot: s.id, state: 'sprung', pos: [s.pos[0], s.pos[1], s.pos[2]], radius });
  for (let i = 0; i < targets.length; i++) {
    const tg = targets[i]!;
    if (tg.alive && isEnemyTarget(tg) && near(tg, radius)) sim.damageTarget(s, tg, events);
  }
  sim.expireShot(s, events);
  return true;
}
