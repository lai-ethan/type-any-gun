// How shots fly: homing, bouncing, orbiting, boomerang and piercing on top of
// the core's straight flight and gravity. The Sim calls in through its hooks:
//   steerShot       -> stepFlight       (once per shot per step, after gravity, before motion)
//   onShotHitWall   -> flightHitWall    (a solid or the arena bounds)
//   onShotHitTarget -> flightHitTarget  (a living target the shot may hit)
//   findContact     -> ignoresWalls / canHitTarget
//
// Combinations: orbiting overrides homing and boomerang steering, ignores walls
// and is removed only at its lifetime. A returning boomerang flies straight at
// the player (no turn limit) and ignores homing. Orbiting and boomerang shots
// pass through targets with no cap (so piercing adds nothing to them). Bouncing
// applies to walls and piercing to targets, so they combine with everything else.
// Sticky shots (mines, sticky bombs) stop dead on the first solid they touch (after
// any bounces they have left) and sit there, ignoring walls and gravity, until a
// living target comes within MINE_TRIGGER_RADIUS or their life runs out; either way
// they expire, so their onExpire rules go off.
// Phasing shots pass through solids (walls, cover) but not the arena bounds.
// Accelerating shots gain ACCEL_PER_S × their launch speed every second, up to
// ACCEL_MAX × it (orbiting and returning boomerang shots set their own speed).
// Airdrop shots start AIRDROP_HEIGHT above where they are released and fall
// straight down onto it (a gun's own airdrop shots land on the enemy aimed at, within
// 12° and AIRDROP_REACH m, else AIRDROP_AHEAD m along the aim, on the floor); the first of a volley lands on that point and the rest
// round a ring AIRDROP_SCATTER m wide. Spawned
// airdrop shots may hit the target their parent hit (they are the strike on it).

import type { Recipe } from '../recipe/schema';
import { PUSH_SPEED, dealDamage } from './effect-handlers';
import { knockDownTarget } from './matter';
import { floorAt } from './nav';
import { stepTrap } from './traps';
import { DT, EYE_HEIGHT, shotLife, type Sim } from './sim';
import { isEnemyTarget, type Shot, type ShotFate, type SimEvent, type Target, type Vec3 } from './types';

// Flight flags, fixed per shot at spawn (`Shot.flightFlags`).
export const FLIGHT_HOMING = 1;
export const FLIGHT_BOUNCING = 2;
export const FLIGHT_ORBITING = 4;
export const FLIGHT_BOOMERANG = 8;
export const FLIGHT_PIERCING = 16;
export const FLIGHT_STICKY = 32;
export const FLIGHT_PHASING = 64;
export const FLIGHT_ACCELERATING = 128;
export const FLIGHT_AIRDROP = 256;
export const FLIGHT_SLIDING = 512;

/** Sliding: drops to the floor within this many seconds of leaving the muzzle... */
export const SLIDE_DROP_S = 0.2;
/** ...loses this share of its speed per second along it... */
export const SLIDE_FRICTION = 0.05;
/** ...rebounds off this many walls (angle in = angle out), and knocks down what it passes with this power. */
export const SLIDE_BOUNCES = 8;
export const SLIDE_KNOCK = 0.6;
/** A sound wave shoves what it sweeps along its travel at this share of PUSH_SPEED. */
export const WAVE_PUSH = 0.6;

/** Homing looks for targets within this many metres of the shot (an enemy's shot: of the player). */
export const HOMING_RANGE = 25;
/** Homing turns at most this fast, degrees per second (an enemy's shot). */
export const HOMING_TURN_DEG_PER_S = 180;
/**
 * The player's homing is a gentle assist, not a seeker: it only bends toward an enemy within
 * PLAYER_HOMING_RANGE m that is inside a cone of PLAYER_HOMING_CONE_DEG either side of where the shot is
 * flying now, turning at most PLAYER_HOMING_TURN_DEG_PER_S. No U-turns: an enemy that leaves the cone is let
 * go (the target is chosen afresh each step), so a shot fired well off its target still misses.
 */
export const PLAYER_HOMING_RANGE = 8;
export const PLAYER_HOMING_CONE_DEG = 12;
export const PLAYER_HOMING_TURN_DEG_PER_S = 45;
// (Per-step values are computed inside functions: sim.ts imports this module, so
// its constants such as DT are not yet defined while this module's top level runs.)
/** Bounces before the next solid contact expires the shot. */
export const MAX_BOUNCES = 4;
/** Targets a piercing shot damages; the next target contact removes it. */
export const PIERCE_MAX = 5;
/**
 * Orbit radius around the player, metres: where melee enemies stand to strike (enemies.ts minDist,
 * 1.65–2.1 m for the plain kinds), so whatever is close enough to hit the player is cut by the ring.
 */
export const ORBIT_RADIUS = 2;
/**
 * Orbiters circle this far below the eye (about chest height): each sweeps through the lower middle of
 * the view as it passes in front, never through the camera, at the height of the robots' bodies.
 */
export const ORBIT_BELOW_EYE = 0.35;
/** Orbiters go round at most this fast (rad/s, a little over a turn every two seconds): a ring you can read. */
export const ORBIT_MAX_W = 3.2;
/** An orbiter knocked off its slot (a re-spaced ring) glides back at most this fast, m/s. */
const ORBIT_CATCH_SPEED = 18;
/** At most this many orbiting shots of one recipe circle at once (the oldest goes); a gun's own ring keeps its count. */
export const ORBIT_MAX = 6;
/**
 * A boomerang goes out straight along the aim (it hits what it is thrown at), swings round in a tight
 * loop this wide (metres, to the left) at the far end, and flies home along nearly the same line, so it
 * hits what it passed on the way out again on the way back.
 */
export const BOOMERANG_LOOP_M = 1.2;
/** A boomerang on its way back may take this many times its life to get home before it is lost. */
export const BOOMERANG_HOME_LIFE = 2.5;
/** An orbiting shot hits the same target at most once per this many seconds. */
export const ORBIT_REHIT_S = 0.5;
/** A returning boomerang is caught within this distance of the player's eye. */
export const CATCH_RADIUS = 1;
/** A stuck sticky shot goes off when a living target's surface comes within this many metres of its centre. */
export const MINE_TRIGGER_RADIUS = 2;
/** Accelerating shots gain this many times their launch speed per second... */
export const ACCEL_PER_S = 1.5;
/** ...up to this many times it, and never past ACCEL_MAX_SPEED m/s. */
export const ACCEL_MAX = 3;
export const ACCEL_MAX_SPEED = 240;
/** Airdrop shots start this far above the point they fall on (below the arena's ceiling). */
export const AIRDROP_HEIGHT = 12;
/** A gun's own airdrop shots fall on the floor this far along the aim. */
export const AIRDROP_AHEAD = 12;
/** Radius of the ring an airdrop volley falls on. */
export const AIRDROP_SCATTER = 2;
/** Airdrop shots fall at least this fast, m/s. */
export const AIRDROP_MIN_SPEED = 20;
/** Pushes a bounced shot this far off the surface so the next sweep does not see it again. */
const BOUNCE_NUDGE = 1e-6;
const EPS = 1e-9;

const scratchTo: Vec3 = [0, 0, 0];

export function flightFlags(r: Recipe): number {
  let f = 0;
  for (const k of r.projectile.flight) {
    if (k === 'homing') f |= FLIGHT_HOMING;
    else if (k === 'bouncing') f |= FLIGHT_BOUNCING;
    else if (k === 'orbiting') f |= FLIGHT_ORBITING;
    else if (k === 'boomerang') f |= FLIGHT_BOOMERANG;
    else if (k === 'piercing') f |= FLIGHT_PIERCING;
    else if (k === 'sticky') f |= FLIGHT_STICKY;
    else if (k === 'phasing') f |= FLIGHT_PHASING;
    else if (k === 'accelerating') f |= FLIGHT_ACCELERATING;
    else if (k === 'airdrop') f |= FLIGHT_AIRDROP;
    else if (k === 'sliding') f |= FLIGHT_SLIDING;
  }
  // A laid trap sticks where it lands (traps.ts).
  if (r.emitter.trap) f |= FLIGHT_STICKY;
  return f;
}

/**
 * Sets a new shot's flight state. Orbiting starts at the angle of its offset
 * from the player's eye, plus `volleyIndex × 2π / volleyCount` so the shots of
 * one volley spread evenly around the circle instead of overlapping. Airdrop
 * moves the shot up into the sky over its landing point (see dropFromSky).
 */
export function initFlight(sim: Sim, s: Shot, volleyIndex = 0, volleyCount = 1): void {
  s.flightFlags = flightFlags(s.recipe);
  if (s.flightFlags & FLIGHT_AIRDROP) dropFromSky(sim, s, volleyIndex, volleyCount);
  if (s.flightFlags & FLIGHT_ORBITING) {
    const p = sim.player;
    let dx = s.pos[0] - p.pos[0];
    let dz = s.pos[2] - p.pos[2];
    if (dx * dx + dz * dz < EPS) { dx = p.aim[0]; dz = p.aim[2]; }
    s.orbitAngle = dx * dx + dz * dz < EPS ? 0 : Math.atan2(dz, dx);
    if (volleyCount > 1) s.orbitAngle += (volleyIndex * 2 * Math.PI) / volleyCount;
    if (s.orbitAngle > Math.PI) s.orbitAngle -= 2 * Math.PI;
  }
}

/**
 * Per-step steering (the `steerShot` hook). Runs after gravity and before
 * motion; changes `s.vel` only. Returns 'remove' when a returning boomerang
 * is caught (it emits `expire` first).
 */
export function stepFlight(sim: Sim, s: Shot, events: SimEvent[]): ShotFate {
  const f = s.flightFlags;
  if (f === 0) return 'keep';
  if (s.stuck) return stepStuck(sim, s, events);
  if (f & FLIGHT_ORBITING) {
    steerOrbit(sim, s);
    return 'keep';
  }
  if (f & FLIGHT_BOOMERANG) {
    if (!s.returning && s.age >= shotLife(s.recipe) / 2 - EPS) turnBack(s);
    if (s.returning) {
      // The loop at the far end first (orbitAngle counts its turn; a boomerang never orbits), then home.
      if (s.orbitAngle < Math.PI) { loop(s); return 'keep'; }
      return steerReturn(sim, s, events);
    }
  }
  if (f & FLIGHT_SLIDING) slide(sim, s);
  else if (f & FLIGHT_HOMING) steerHoming(sim, s);
  if (f & FLIGHT_ACCELERATING) accelerate(s);
  return 'keep';
}

/**
 * Sliding: off the floor, it drops onto it within SLIDE_DROP_S; on it, it skids, keeping its
 * horizontal speed less SLIDE_FRICTION per second (gravity undone).
 */
function slide(sim: Sim, s: Shot): void {
  const p = s.pos;
  const v = s.vel;
  const fy = Math.max(sim.cfg.bounds.min[1], floorAt(sim.cfg.solids, p[0], p[2], s.radius * 0.5, p[1] - s.radius)) + s.radius;
  if (p[1] > fy + 0.02) {
    v[1] = Math.min(v[1], -(p[1] - fy) / Math.max(DT, SLIDE_DROP_S - Math.min(s.age, SLIDE_DROP_S - DT)));
  } else {
    p[1] = fy + 1e-4;
    v[1] = 0;
  }
  const k = Math.max(0, 1 - SLIDE_FRICTION * DT);
  v[0] *= k; v[2] *= k;
}

/** A boomerang turns for home: it may hit everything again on the way back. */
function turnBack(s: Shot): void {
  s.returning = true;
  s.orbitAngle = 0;
  s.hitIds.length = 0;
  s.hitAt.length = 0;
}

/** One step of a boomerang's turn at the far end: its heading swings left at the rate of a BOOMERANG_LOOP_M wide loop. */
function loop(s: Shot): void {
  const v = s.vel;
  const speed = Math.hypot(v[0], v[2]);
  if (speed < EPS) { s.orbitAngle = Math.PI; return; }
  const a = Math.min(Math.PI - s.orbitAngle, (speed / (BOOMERANG_LOOP_M / 2)) * DT);
  s.orbitAngle += a;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const x = v[0];
  const z = v[2];
  // Left of a heading (x, z) is (z, -x) here (forward -z, right +x).
  v[0] = x * c + z * sn;
  v[2] = z * c - x * sn;
}

/** Bounces a bouncing shot may make: the recipe's typed count (Projectile.bounces), else MAX_BOUNCES. */
export function maxBounces(r: Recipe): number {
  return r.projectile.bounces ?? MAX_BOUNCES;
}

/** The `onShotHitWall` hook: bounce while bounces remain, otherwise expire. */
export function flightHitWall(sim: Sim, s: Shot, normal: Vec3, events: SimEvent[]): ShotFate {
  // A boomerang that meets a wall on its way out glances off it and comes home.
  if ((s.flightFlags & FLIGHT_BOOMERANG) && !(s.flightFlags & (FLIGHT_BOUNCING | FLIGHT_STICKY)) && !s.returning) {
    const v = s.vel;
    const vn = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
    if (vn >= 0) return 'keep';
    v[0] -= 2 * vn * normal[0]; v[1] -= 2 * vn * normal[1]; v[2] -= 2 * vn * normal[2];
    s.pos[0] += normal[0] * BOUNCE_NUDGE; s.pos[1] += normal[1] * BOUNCE_NUDGE; s.pos[2] += normal[2] * BOUNCE_NUDGE;
    events.push({ t: 'bounce', pos: [s.pos[0], s.pos[1], s.pos[2]], n: 1 });
    turnBack(s);
    s.orbitAngle = Math.PI;
    return 'keep';
  }
  if (s.flightFlags & FLIGHT_SLIDING) {
    const v = s.vel;
    const vn = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
    if (vn >= 0) return 'keep';
    // The floor (or a crate's top) carries it on; a wall turns it, angle in = angle out.
    if (normal[1] > 0.7) {
      v[1] = 0;
      s.pos[1] += normal[1] * BOUNCE_NUDGE;
      return 'keep';
    }
    if (s.bounces < SLIDE_BOUNCES) {
      v[0] -= 2 * vn * normal[0];
      v[2] -= 2 * vn * normal[2];
      if (v[1] > 0) v[1] = 0;
      s.bounces++;
      const pos: Vec3 = [s.pos[0], s.pos[1], s.pos[2]];
      s.pos[0] += normal[0] * BOUNCE_NUDGE;
      s.pos[2] += normal[2] * BOUNCE_NUDGE;
      events.push({ t: 'bounce', pos, n: s.bounces });
      sim.trigger(s.recipe, 'onBounce', pos, v, s.depth, events, undefined, s);
      return 'keep';
    }
    sim.expireShot(s, events, normal);
    return 'remove';
  }
  if (s.flightFlags & FLIGHT_BOUNCING) {
    const v = s.vel;
    const vn = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
    // Already moving off the surface (a resting overlap): no new bounce.
    if (vn >= 0) return 'keep';
    if (s.bounces < maxBounces(s.recipe)) {
      v[0] -= 2 * vn * normal[0];
      v[1] -= 2 * vn * normal[1];
      v[2] -= 2 * vn * normal[2];
      s.bounces++;
      const pos: Vec3 = [s.pos[0], s.pos[1], s.pos[2]];
      s.pos[0] += normal[0] * BOUNCE_NUDGE;
      s.pos[1] += normal[1] * BOUNCE_NUDGE;
      s.pos[2] += normal[2] * BOUNCE_NUDGE;
      events.push({ t: 'bounce', pos, n: s.bounces });
      sim.trigger(s.recipe, 'onBounce', pos, v, s.depth, events, undefined, s);
      return 'keep';
    }
  }
  const v = s.vel;
  const vn = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
  if (s.flightFlags & FLIGHT_STICKY) {
    if (vn >= 0) return 'keep';
    s.stuck = true;
    v[0] = 0; v[1] = 0; v[2] = 0;
    s.pos[0] += normal[0] * BOUNCE_NUDGE;
    s.pos[1] += normal[1] * BOUNCE_NUDGE;
    s.pos[2] += normal[2] * BOUNCE_NUDGE;
    return 'keep';
  }
  // What the shot releases as it ends starts just off the wall and flies back out, not into it.
  sim.expireShot(s, events, normal);
  return 'remove';
}

/**
 * The `onShotHitTarget` hook. Orbiting and boomerang shots damage and keep
 * flying with no cap (a boomerang hits each target at most once per leg, as
 * `hitIds` is cleared when it turns); piercing shots damage up to PIERCE_MAX
 * targets and expire on the next target contact; anything else damages and is
 * removed.
 */
export function flightHitTarget(sim: Sim, s: Shot, tg: Target, events: SimEvent[]): ShotFate {
  const f = s.flightFlags;
  // A sliding shell bowls through: everything it passes takes the hit and falls over.
  if (f & FLIGHT_SLIDING) {
    sim.damageTarget(s, tg, events);
    knockDownTarget(sim, tg, SLIDE_KNOCK, events);
    return 'keep';
  }
  // A sound wave sweeps through everything once, shoving it along.
  if (s.recipe.projectile.shape === 'wave') {
    sim.damageTarget(s, tg, events);
    const v = s.vel;
    const l = Math.hypot(v[0], v[2]);
    if (tg.alive && l > EPS && tg.kind !== 'dummy') { tg.vel[0] += (v[0] / l) * PUSH_SPEED * WAVE_PUSH; tg.vel[2] += (v[2] / l) * PUSH_SPEED * WAVE_PUSH; }
    return 'keep';
  }
  if (f & (FLIGHT_ORBITING | FLIGHT_BOOMERANG)) {
    sim.damageTarget(s, tg, events);
    return 'keep';
  }
  if (f & FLIGHT_PIERCING) {
    if (s.pierced >= PIERCE_MAX) {
      sim.expireShot(s, events);
      return 'remove';
    }
    sim.damageTarget(s, tg, events);
    if (s.carry && s.hitIds.length === 1 && s.recipe.emitter.kind === 'charge') chargeShock(sim, s, tg, events);
    s.pierced++;
    return 'keep';
  }
  const before = tg.hp;
  sim.damageTarget(s, tg, events);
  if (s.carry && s.hitIds.length === 1 && s.recipe.emitter.kind === 'charge') chargeShock(sim, s, tg, events);
  // A fully drawn charge shot that kills flies on with what the kill did not need (Shot.carry).
  if (s.carry && !tg.alive && before > 0 && sim.lastDealt > before) {
    const share = 1 - before / sim.lastDealt;
    if (share >= CARRY_MIN_SHARE) {
      s.damage *= share;
      return 'keep';
    }
  }
  return 'remove';
}

/** A charge shot's overkill carries on only while it keeps at least this share of its damage. */
export const CARRY_MIN_SHARE = 0.15;
/** A fully drawn charge shot's first hit sends a small shock: enemies within CHARGE_SHOCK_M of it take CHARGE_SHOCK_SHARE of the shot. */
export const CHARGE_SHOCK_M = 2.5;
export const CHARGE_SHOCK_SHARE = 0.3;

/** The small shock round a full draw's first hit (a crowd round one heavy bolt feels it). */
function chargeShock(sim: Sim, s: Shot, tg: Target, events: SimEvent[]): void {
  const p = tg.pos;
  events.push({ t: 'effect', kind: 'push', pos: [p[0], p[1], p[2]], radius: CHARGE_SHOCK_M });
  const amount = s.damage * CHARGE_SHOCK_SHARE;
  for (const o of sim.targets) {
    if (o === tg || !o.alive || !isEnemyTarget(o)) continue;
    const r = CHARGE_SHOCK_M + o.radius;
    if ((o.pos[0] - p[0]) ** 2 + (o.pos[1] - p[1]) ** 2 + (o.pos[2] - p[2]) ** 2 > r * r) continue;
    dealDamage(sim, o, amount, events, true);
  }
}

/** Orbiting shots and stuck sticky shots pass through solids and the bounds. */
export function ignoresWalls(s: Shot): boolean {
  return (s.flightFlags & FLIGHT_ORBITING) !== 0 || s.stuck;
}

/** Phasing shots pass through solids (still stopped by the bounds); so does a boomerang on its way home (it always gets back). */
export function ignoresSolids(s: Shot): boolean {
  return (s.flightFlags & FLIGHT_PHASING) !== 0 || (s.returning && (s.flightFlags & FLIGHT_BOOMERANG) !== 0);
}

/**
 * Whether shot `s` may hit living target `tg` now. A target in `hitIds` is
 * never hit again, except by an orbiting shot once ORBIT_REHIT_S has passed.
 */
export function canHitTarget(sim: Sim, s: Shot, tg: Target): boolean {
  // A trap never hits by touch: it springs on enemies near it (traps.ts).
  if (s.trap) return false;
  if (s.hitIds.length === 0) return true;
  const i = s.hitIds.indexOf(tg.id);
  if (i < 0) return true;
  return (s.flightFlags & FLIGHT_ORBITING) !== 0 && sim.time - s.hitAt[i]! >= ORBIT_REHIT_S - EPS;
}

// ---------------------------------------------------------------- steering

/**
 * A stuck sticky shot holds still (undoing this step's gravity) and expires when a
 * living enemy target (not a barrel) comes within MINE_TRIGGER_RADIUS of it (hostile shots: the player).
 */
function stepStuck(sim: Sim, s: Shot, events: SimEvent[]): ShotFate {
  s.vel[0] = 0; s.vel[1] = 0; s.vel[2] = 0;
  if (s.trap) return stepTrap(sim, s, events) ? 'remove' : 'keep';
  const p = s.pos;
  if (s.hostile) {
    const pp = sim.player.pos;
    const dx = pp[0] - p[0];
    const dy = pp[1] + EYE_HEIGHT / 2 - p[1];
    const dz = pp[2] - p[2];
    const r = MINE_TRIGGER_RADIUS + EYE_HEIGHT / 2;
    if (dx * dx + dy * dy + dz * dz > r * r) return 'keep';
  } else {
    const targets = sim.targets;
    let near = false;
    for (let i = 0; i < targets.length && !near; i++) {
      const tg = targets[i]!;
      if (!tg.alive || !isEnemyTarget(tg)) continue;
      const dx = tg.pos[0] - p[0];
      const dy = tg.pos[1] - p[1];
      const dz = tg.pos[2] - p[2];
      const r = MINE_TRIGGER_RADIUS + tg.radius;
      near = dx * dx + dy * dy + dz * dz <= r * r;
    }
    if (!near) return 'keep';
  }
  sim.expireShot(s, events);
  return 'remove';
}

/**
 * Airdrop: the shot's landing point is where it was released (a gun's own shot:
 * AIRDROP_AHEAD m along the aim, on the floor); the volley's first shot falls on
 * it and the rest round a ring of AIRDROP_SCATTER m, all kept inside the bounds. It
 * starts AIRDROP_HEIGHT above that (below the ceiling) and falls straight down at
 * its speed, at least AIRDROP_MIN_SPEED.
 */
function dropFromSky(sim: Sim, s: Shot, volleyIndex: number, volleyCount: number): void {
  const b = sim.cfg.bounds;
  const p = s.pos;
  let x = p[0];
  let y = p[1];
  let z = p[2];
  if (s.depth <= 1) {
    const a = sim.player.aim;
    const l = Math.hypot(a[0], a[2]);
    const aimed = l > EPS ? aimedTarget(sim, x, z, a[0] / l, a[2] / l) : undefined;
    if (aimed) { x = aimed.pos[0]; z = aimed.pos[2]; }
    else if (l > EPS) { x += (a[0] / l) * AIRDROP_AHEAD; z += (a[2] / l) * AIRDROP_AHEAD; }
    y = b.min[1];
  }
  if (volleyCount > 1 && volleyIndex > 0) {
    // The first of a volley falls on the point itself, the rest round the ring.
    const ang = ((volleyIndex - 1) * 2 * Math.PI) / (volleyCount - 1);
    x += Math.cos(ang) * AIRDROP_SCATTER;
    z += Math.sin(ang) * AIRDROP_SCATTER;
  }
  const r = s.radius + 0.01;
  p[0] = Math.min(b.max[0] - r, Math.max(b.min[0] + r, x));
  p[2] = Math.min(b.max[2] - r, Math.max(b.min[2] + r, z));
  p[1] = Math.max(b.min[1] + r, Math.min(b.max[1] - r, y + AIRDROP_HEIGHT));
  const v = s.vel;
  const speed = Math.max(AIRDROP_MIN_SPEED, Math.hypot(v[0], v[1], v[2]));
  v[0] = 0; v[1] = -speed; v[2] = 0;
}

/** Within this angle of the aim (and AIRDROP_REACH m), a gun's own airdrop falls on the enemy aimed at. */
const AIRDROP_CONE = Math.cos((12 * Math.PI) / 180);
export const AIRDROP_REACH = 40;

/** The living enemy nearest the aim's line, inside AIRDROP_CONE and AIRDROP_REACH (a storm falls on what it is aimed at). */
function aimedTarget(sim: Sim, x: number, z: number, ax: number, az: number): Target | undefined {
  let best: Target | undefined;
  let bestCos = AIRDROP_CONE;
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const dx = t.pos[0] - x;
    const dz = t.pos[2] - z;
    const d = Math.hypot(dx, dz);
    if (d < 1 || d > AIRDROP_REACH) continue;
    const c = (dx * ax + dz * az) / d;
    if (c > bestCos) { bestCos = c; best = t; }
  }
  return best;
}

/** Accelerating: speed grows by ACCEL_PER_S × launch speed per second, up to ACCEL_MAX × it (and ACCEL_MAX_SPEED). */
function accelerate(s: Shot): void {
  const v = s.vel;
  const speed = Math.hypot(v[0], v[1], v[2]);
  const base = s.recipe.projectile.speed;
  const cap = Math.min(ACCEL_MAX * base, ACCEL_MAX_SPEED);
  if (speed < EPS || speed >= cap) return;
  const k = Math.min(cap, speed + ACCEL_PER_S * base * DT) / speed;
  v[0] *= k; v[1] *= k; v[2] *= k;
}

/** How fast an orbiter of `r` goes round, rad/s: its speed over the radius, at most ORBIT_MAX_W. */
export function orbitRate(r: Recipe): number {
  return Math.min(ORBIT_MAX_W, r.projectile.speed / ORBIT_RADIUS);
}

/**
 * Sets the velocity that carries the shot to its next point on the orbit this step (waist high,
 * ORBIT_BELOW_EYE under the eye). It follows the player at once; an orbiter far off its point (a
 * re-spaced ring, a fresh one released away from the player) glides there at ORBIT_CATCH_SPEED.
 */
function steerOrbit(sim: Sim, s: Shot): void {
  const p = sim.player.pos;
  const pv = sim.player.vel;
  s.orbitAngle += orbitRate(s.recipe) * DT;
  if (s.orbitAngle > Math.PI) s.orbitAngle -= 2 * Math.PI;
  const tx = p[0] + ORBIT_RADIUS * Math.cos(s.orbitAngle);
  const ty = p[1] + EYE_HEIGHT - ORBIT_BELOW_EYE;
  const tz = p[2] + ORBIT_RADIUS * Math.sin(s.orbitAngle);
  let vx = (tx - s.pos[0]) / DT;
  let vy = (ty - s.pos[1]) / DT;
  let vz = (tz - s.pos[2]) / DT;
  // Off its point by more than the ring's own motion and the player's: glide, do not jump.
  const cap = ORBIT_CATCH_SPEED + orbitRate(s.recipe) * ORBIT_RADIUS + Math.hypot(pv[0], pv[1], pv[2]);
  const sp = Math.hypot(vx, vy, vz);
  if (sp > cap) { const k = cap / sp; vx *= k; vy *= k; vz *= k; }
  s.vel[0] = vx; s.vel[1] = vy; s.vel[2] = vz;
}

const ringScratch: Shot[] = [];
/**
 * A new orbiting shot `s` of recipe `r` joins the ring: at most `max` of that recipe circle at once (the
 * oldest goes), and the ring is spaced evenly from its first member's angle, so three are a triangle.
 */
export function joinRing(sim: Sim, s: Shot, max: number): void {
  const ring: Shot[] = [];
  const all = sim.allShots(ringScratch);
  for (let i = 0; i < all.length; i++) {
    const o = all[i]!;
    if (o !== s && !o.dead && o.recipe === s.recipe && (o.flightFlags & FLIGHT_ORBITING) !== 0 && o.hostile === s.hostile) ring.push(o);
  }
  // Oldest first (the highest age), then the newcomer last.
  ring.sort((a, b) => b.age - a.age);
  while (ring.length >= Math.max(1, max)) sim.removeShot(ring.shift()!);
  ring.push(s);
  if (ring.length < 2) return;
  const base = ring[0]!.orbitAngle;
  for (let i = 1; i < ring.length; i++) {
    let a = base + (i * 2 * Math.PI) / ring.length;
    while (a > Math.PI) a -= 2 * Math.PI;
    ring[i]!.orbitAngle = a;
  }
}

/** Returning boomerang: back to the throwing hand (a little under and right of the eye) at projectile speed; caught within CATCH_RADIUS. */
function steerReturn(sim: Sim, s: Shot, events: SimEvent[]): ShotFate {
  const p = sim.player.pos;
  const a = sim.player.aim;
  const al = Math.hypot(a[0], a[2]) || 1;
  const dx = p[0] - (a[2] / al) * 0.35 - s.pos[0];
  const dy = p[1] + EYE_HEIGHT - 0.35 - s.pos[1];
  const dz = p[2] + (a[0] / al) * 0.35 - s.pos[2];
  const d = Math.hypot(dx, dy, dz);
  if (d <= CATCH_RADIUS) {
    sim.expireShot(s, events);
    return 'remove';
  }
  // Never overshoot the hand: a fast shot lands on it and is caught next step.
  const speed = Math.min(s.recipe.projectile.speed, d / DT);
  s.vel[0] = (dx / d) * speed;
  s.vel[1] = (dy / d) * speed;
  s.vel[2] = (dz / d) * speed;
  return 'keep';
}

/** Turns the velocity toward the homing target by at most the turn rate × DT (the player's is gentler), keeping speed. */
function steerHoming(sim: Sim, s: Shot): void {
  const to = scratchTo;
  if (!homingTarget(sim, s, to)) return;
  const turn = s.hostile ? HOMING_TURN_DEG_PER_S : PLAYER_HOMING_TURN_DEG_PER_S;
  rotateToward(s.vel, to, (turn * Math.PI / 180) * DT);
}

/**
 * Unit direction from the shot to its homing target, into `out`: the nearest living enemy target (no
 * barrels) within PLAYER_HOMING_RANGE and inside the cone ahead of the shot (PLAYER_HOMING_CONE_DEG), or
 * the player's eye for hostile shots (within HOMING_RANGE). False when there is none (or it is at the shot's centre).
 */
function homingTarget(sim: Sim, s: Shot, out: Vec3): boolean {
  const sp = s.pos;
  const range2 = (s.hostile ? HOMING_RANGE : PLAYER_HOMING_RANGE) ** 2;
  let best = Infinity;
  const vs = Math.hypot(s.vel[0], s.vel[1], s.vel[2]);
  const cosCone = Math.cos((PLAYER_HOMING_CONE_DEG * Math.PI) / 180);
  if (s.hostile) {
    const p = sim.player.pos;
    out[0] = p[0] - sp[0]; out[1] = p[1] + EYE_HEIGHT - sp[1]; out[2] = p[2] - sp[2];
    best = out[0] * out[0] + out[1] * out[1] + out[2] * out[2];
    if (best > range2) return false;
  } else {
    const targets = sim.targets;
    for (let i = 0; i < targets.length; i++) {
      const tg = targets[i]!;
      // Skip targets this shot can no longer hit (a piercing shot passing through).
      if (!tg.alive || !isEnemyTarget(tg) || (s.hitIds.length > 0 && !canHitTarget(sim, s, tg))) continue;
      const dx = tg.pos[0] - sp[0];
      const dy = tg.pos[1] - sp[1];
      const dz = tg.pos[2] - sp[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      // Only ahead of the shot: the angle between its flight and the enemy within the cone.
      if (vs > EPS && d2 > EPS && (dx * s.vel[0] + dy * s.vel[1] + dz * s.vel[2]) / (vs * Math.sqrt(d2)) < cosCone) continue;
      if (d2 <= range2 && d2 < best) {
        best = d2;
        out[0] = dx; out[1] = dy; out[2] = dz;
      }
    }
    if (best === Infinity) return false;
  }
  const d = Math.sqrt(best);
  if (d < EPS) return false;
  out[0] /= d; out[1] /= d; out[2] /= d;
  return true;
}

/**
 * Rotates `v` toward unit direction `to` by at most `maxRad`, keeping |v|.
 * A zero `v` is left alone; an exactly opposite `to` turns about a fixed
 * perpendicular axis so the result stays finite and deterministic.
 */
export function rotateToward(v: Vec3, to: Vec3, maxRad: number): void {
  const speed = Math.hypot(v[0], v[1], v[2]);
  if (speed < EPS) return;
  const ux = v[0] / speed;
  const uy = v[1] / speed;
  const uz = v[2] / speed;
  const c = Math.max(-1, Math.min(1, ux * to[0] + uy * to[1] + uz * to[2]));
  const ang = Math.acos(c);
  if (ang <= maxRad) {
    v[0] = to[0] * speed; v[1] = to[1] * speed; v[2] = to[2] * speed;
    return;
  }
  // w: unit vector perpendicular to u, in the plane of u and `to`.
  let wx = to[0] - c * ux;
  let wy = to[1] - c * uy;
  let wz = to[2] - c * uz;
  let wl = Math.hypot(wx, wy, wz);
  if (wl < 1e-6) {
    // Opposite directions: any perpendicular will do; u × up, or u × x when u is near vertical.
    if (Math.abs(uy) < 0.9) { wx = -uz; wy = 0; wz = ux; } else { wx = 0; wy = uz; wz = -uy; }
    wl = Math.hypot(wx, wy, wz);
  }
  wx /= wl; wy /= wl; wz /= wl;
  const cm = Math.cos(maxRad) * speed;
  const sm = Math.sin(maxRad) * speed;
  v[0] = ux * cm + wx * sm;
  v[1] = uy * cm + wy * sm;
  v[2] = uz * cm + wz * sm;
}
