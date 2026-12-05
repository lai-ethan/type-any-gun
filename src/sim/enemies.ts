// Enemies (Task 13): geometric robots that live in the deterministic sim. Each
// step (Sim.stepEnemies, after statuses and before shots):
//   1. dead enemies leave `sim.targets` (dummies stay; the game respawns them)
//   2. each living enemy picks a goal, steers, moves, turns and acts (contact,
//      firing, spawning)
//   3. enemies separate from each other by radius, then slide out of solids and
//      stay inside the bounds
//   4. hostile orbs move and hit the player, solids or the bounds
//
// Enemies hover at a fixed height per kind, their bodies across the eye line
// (EYE_HEIGHT 1.6) so a level shot hits them, and move only in x and z, so the
// `float` status (gravityFlip lifts 3 m and effects.ts puts them back) and
// low crates work without gravity. `vel` is the enemy's whole horizontal
// velocity: steering pulls it toward the wanted velocity at STEER_RATE per
// second, so a push or pull impulse written into it carries the enemy and then
// wears off.
//
// Enemy time runs at sim.timeScale (0.3 while slowTime runs): movement,
// steering, fire and spawn timers, charm damage and orb flight all scale. Player-side
// timers (invulnS, shieldS) count real sim seconds in effects.ts.
//
// Statuses: freeze and float stop an enemy completely (no movement, turning,
// contact damage or timers). charm makes it chase the nearest other enemy and
// deal CHARM_DPS to it on contact; a charmed enemy never hurts the player and
// does not fire. shrink halves `radius`, which everything here reads live.
//
// Hostile orbs are a separate list, `sim.orbs`, not Sim shots: the player's
// 400-shot cap never culls them and they never cull player shots. At most
// MAX_ORBS fly at once; an enemy that fires at the cap loses the orbs that do
// not fit.
//
// Player hits (hitPlayer) respect invulnS and shieldS: invulnerable = nothing;
// shield up = the hit is absorbed (shieldS cleared, playerHurt with absorbed:
// true, no pip lost); otherwise Sim.hurtPlayer removes one pip. Both start
// PLAYER_INVULN_S of invulnerability, which effects.ts counts down each step.
// The player is a capsule PLAYER_RADIUS wide and PLAYER_HEIGHT tall from the feet.
//
// Personal space: an enemy's centre never ends a step closer to the player
// horizontally than PLAYER_RADIUS + its radius + MIN_GAP (it is pushed out), so
// it never sits inside the camera. Contact is horizontal: within that distance
// + CONTACT_SLACK, with its body overlapping the player's height. The hit lands
// once the enemy has stayed in contact for its CONTACT_WINDUP_S (0 for chasers,
// so swarm and shield bodies can be shaken off by moving away). A contact hit
// that lands (or is absorbed) knocks the enemy back KNOCKBACK_SPEED along the
// line from the player, through `vel`, and it stops chasing for KNOCKBACK_S, so
// it slides about KNOCKBACK_SPEED / STEER_RATE = 2.5 m (less against a solid).

import { dealDamage } from './effect-handlers';
import { flightHitWall } from './flight';
import { DT, type Sim } from './sim';
import { sweepSphereSphere } from './collide';
import type { EnemyAI, Shot, ShotFate, SimEvent, Target, Vec3 } from './types';

export type EnemyKind = Exclude<Target['kind'], 'dummy'>;

/** hp at room 1, speed m/s, hit radius m, hover height of the centre above the floor m. */
export const ENEMY_STATS: Record<EnemyKind, { hp: number; speed: number; radius: number; height: number }> = {
  chaser: { hp: 40, speed: 4, radius: 0.55, height: 1.2 },
  shooter: { hp: 30, speed: 2, radius: 0.45, height: 1.6 },
  shield: { hp: 60, speed: 2.5, radius: 0.7, height: 1.1 },
  // A swarm unit is small: 1.4 puts its top just above the eye line.
  swarm: { hp: 8, speed: 4.5, radius: 0.25, height: 1.4 },
  boss: { hp: 1200, speed: 2, radius: 1.5, height: 1.8 },
};

/** hp × (1 + HP_PER_ROOM × (room − 1)). */
export const HP_PER_ROOM = 0.1;
/** spawnEnemy('swarm') makes this many, in a ring of SWARM_RING metres. */
export const SWARM_GROUP = 8;
export const SWARM_RING = 1.2;
/** Shooters stay between these distances from the player (xz), circling at SHOOTER_STRAFE × speed. */
export const SHOOTER_MIN = 10;
export const SHOOTER_MAX = 16;
export const SHOOTER_STRAFE = 0.5;
export const SHOOTER_FIRE_S = 2;
export const ORB_SPEED = 8;
export const ORB_RADIUS = 0.3;
export const ORB_LIFE_S = 6;
/** Hostile orbs in flight at most. */
export const MAX_ORBS = 96;
/** Height above the feet that shooters aim at. */
export const AIM_HEIGHT = 1.0;
export const BOSS_BURST = 12;
export const BOSS_BURST_S = 4;
export const BOSS_SPAWN_S = 10;
export const BOSS_SPAWN_COUNT = 4;
/** A boss does not spawn more swarm while this many are alive. */
export const BOSS_SWARM_CAP = 24;
/** A boss does not spawn while this many enemies are alive. */
export const MAX_ENEMIES = 64;
/** Shield enemies block shots arriving within 60° of their facing. */
export const SHIELD_BLOCK_COS = 0.5;
/** Shield enemies turn this fast, rad/s, so they can be flanked. Others face their goal at once. */
export const SHIELD_TURN_RAD_S = 2;
export const CHARM_DPS = 20;
/** Velocity follows the wanted velocity at this rate per second (and impulses decay at it). */
export const STEER_RATE = 6;
/** Enemy speed limit, m/s, however much push stacks up. */
export const MAX_ENEMY_SPEED = 20;
/** Contact reaches this far past the closest an enemy may stand. */
export const CONTACT_SLACK = 0.1;
/**
 * Seconds an enemy must stay in contact, without a break, before its hit lands
 * (enemy time), by kind. Swarm and shield wind up (Task 15 tuning: a 16-robot
 * swarm otherwise took a pip a second from anyone it reached).
 */
export const CONTACT_WINDUP_S: Record<EnemyKind, number> = { chaser: 0, shooter: 0, shield: 0.3, swarm: 0.4, boss: 0 };
/**
 * Horizontal clearance kept between an enemy's body and the player's. With
 * PLAYER_RADIUS this keeps an enemy's nearest surface 1.0 m from the player's
 * axis (the camera), so a chaser at its closest no longer fills the view.
 */
export const MIN_GAP = 0.6;
/** Speed of the knockback after a contact hit, m/s, and how long the enemy stops chasing. */
export const KNOCKBACK_SPEED = 15;
export const KNOCKBACK_S = 0.5;
export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
/** Seconds of invulnerability after any playerHurt. */
export const PLAYER_INVULN_S = 1;

const EPS = 1e-9;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- spawning

/**
 * Spawns an enemy of `kind` standing on the floor point `pos` (x, z; its centre
 * hovers at the kind's height above pos[1]), with hp scaled for `room`. A swarm
 * spawns SWARM_GROUP robots in a ring around pos. Returns the (first) id.
 */
export function spawnEnemy(sim: Sim, kind: EnemyKind, pos: Vec3, room: number): number {
  if (kind !== 'swarm') return spawnOne(sim, kind, pos[0], pos[1], pos[2], room);
  let first = -1;
  for (let i = 0; i < SWARM_GROUP; i++) {
    const a = (i * TAU) / SWARM_GROUP;
    const id = spawnOne(sim, 'swarm', pos[0] + Math.sin(a) * SWARM_RING, pos[1], pos[2] + Math.cos(a) * SWARM_RING, room);
    if (first < 0) first = id;
  }
  return first;
}

function spawnOne(sim: Sim, kind: EnemyKind, x: number, floor: number, z: number, room: number): number {
  const st = ENEMY_STATS[kind];
  const r = Math.max(1, room);
  const hp = st.hp * (1 + HP_PER_ROOM * (r - 1));
  // Facing the player from the start.
  const p = sim.player.pos;
  const fx = p[0] - x;
  const fz = p[2] - z;
  const fl = Math.hypot(fx, fz);
  const facing: Vec3 = fl > EPS ? [fx / fl, 0, fz / fl] : [0, 0, 1];
  const id = sim.addTarget({ kind, pos: [x, floor + st.height, z], hp, radius: st.radius, facing });
  const tg = sim.targets[sim.targets.length - 1]!;
  tg.ai = newAI(sim, kind, r);
  return id;
}

function newAI(sim: Sim, kind: EnemyKind, room: number): EnemyAI {
  const ai: EnemyAI = { room, fireS: 0, spawnS: 0, strafe: 1, bursts: 0, recoilS: 0, safeX: NaN, safeZ: NaN, contactS: 0 };
  if (kind === 'shooter') {
    // Staggered so a pack does not fire in step; the sim's seeded RNG only.
    ai.fireS = 1 + sim.rng.next();
    ai.strafe = sim.rng.next() < 0.5 ? -1 : 1;
  } else if (kind === 'boss') {
    ai.fireS = BOSS_BURST_S;
    ai.spawnS = BOSS_SPAWN_S;
  }
  return ai;
}

// ---------------------------------------------------------------- the step

/** One step of every enemy and hostile orb (Sim.stepEnemies). Dummies are never touched. */
export function stepEnemies(sim: Sim, events: SimEvent[]): void {
  const targets = sim.targets;
  let w = 0;
  let enemies = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    if (t.kind === 'dummy') targets[w++] = t;
    else if (t.alive) { targets[w++] = t; enemies++; }
  }
  targets.length = w;
  const edt = DT * sim.timeScale;
  if (enemies > 0) {
    // Spawns during the loop join next step.
    const n = targets.length;
    for (let i = 0; i < n; i++) {
      const t = targets[i]!;
      if (t.kind !== 'dummy' && t.alive) stepEnemy(sim, t, edt, events);
    }
    separate(sim);
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      if (t.kind !== 'dummy' && t.alive) place(sim, t);
    }
  }
  if (sim.orbs.length > 0) stepOrbs(sim, edt, events);
}

function stunned(t: Target): boolean {
  return t.status.freeze! > 0 || t.status.float! > 0;
}

function stepEnemy(sim: Sim, t: Target, edt: number, events: SimEvent[]): void {
  const kind = t.kind as EnemyKind;
  const ai = t.ai ?? (t.ai = newAI(sim, kind, 1));
  const v = t.vel;
  if (stunned(t)) {
    v[0] = 0; v[1] = 0; v[2] = 0;
    return;
  }
  const dt = edt;
  const charmed = t.status.charm! > 0;
  const pos = t.pos;

  // Goal: the player, or (charmed) the nearest other enemy.
  let other: Target | null = null;
  let gx: number;
  let gz: number;
  let reach: number;
  if (charmed) {
    other = nearestOther(sim, t);
    if (other) { gx = other.pos[0]; gz = other.pos[2]; reach = t.radius + other.radius; }
    else { gx = pos[0]; gz = pos[2]; reach = 0; }
  } else {
    const p = sim.player.pos;
    gx = p[0]; gz = p[2]; reach = minDist(t);
  }
  const dx = gx - pos[0];
  const dz = gz - pos[2];
  const d = Math.hypot(dx, dz);
  const ux = d > EPS ? dx / d : 0;
  const uz = d > EPS ? dz / d : 0;

  // Wanted velocity.
  const speed = ENEMY_STATS[kind].speed;
  let wx = 0;
  let wz = 0;
  if (ai.recoilS > 0) {
    ai.recoilS -= dt; // knocked back: let the impulse play out
  } else if (kind === 'shooter' && !charmed) {
    if (d < SHOOTER_MIN) { wx = -ux; wz = -uz; }
    else if (d > SHOOTER_MAX) { wx = ux; wz = uz; }
    else { wx = -uz * SHOOTER_STRAFE * ai.strafe; wz = ux * SHOOTER_STRAFE * ai.strafe; }
  } else if (d > reach) {
    wx = ux; wz = uz;
  }

  // Steer, then move.
  const k = Math.min(1, STEER_RATE * dt);
  v[0] += (wx * speed - v[0]) * k;
  v[2] += (wz * speed - v[2]) * k;
  v[1] = 0;
  const sp = Math.hypot(v[0], v[2]);
  if (sp > MAX_ENEMY_SPEED) { v[0] *= MAX_ENEMY_SPEED / sp; v[2] *= MAX_ENEMY_SPEED / sp; }
  pos[0] += v[0] * dt;
  pos[2] += v[2] * dt;

  // Face the goal (shields turn at a limited rate).
  if (d > EPS) {
    const f = t.facing;
    if (kind === 'shield') turnToward(f, ux, uz, SHIELD_TURN_RAD_S * dt);
    else { f[0] = ux; f[1] = 0; f[2] = uz; }
  }

  // Act.
  if (charmed) {
    if (other && touching(t, other)) dealDamage(sim, other, CHARM_DPS * dt, events, false);
    return;
  }
  if (!touchesPlayer(sim, t)) ai.contactS = 0;
  else {
    ai.contactS += dt;
    if (ai.contactS >= CONTACT_WINDUP_S[kind] - EPS && hitPlayer(sim, events)) { ai.contactS = 0; knockBack(sim, t, ai); }
  }
  if (kind === 'shooter') {
    ai.fireS -= dt;
    if (ai.fireS <= EPS) { ai.fireS += SHOOTER_FIRE_S; fireAtPlayer(sim, t, events); }
  } else if (kind === 'boss') {
    ai.fireS -= dt;
    if (ai.fireS <= EPS) { ai.fireS += BOSS_BURST_S; burst(sim, t, ai, events); }
    ai.spawnS -= dt;
    if (ai.spawnS <= EPS) { ai.spawnS += BOSS_SPAWN_S; spawnSwarm(sim, t, ai); }
  }
}

/** Rotates the unit xz vector `f` toward unit (ux, uz) by at most `maxRad`. */
function turnToward(f: Vec3, ux: number, uz: number, maxRad: number): void {
  const cross = f[0] * uz - f[2] * ux;
  const dot = f[0] * ux + f[2] * uz;
  const ang = Math.atan2(cross, dot);
  if (Math.abs(ang) <= maxRad) { f[0] = ux; f[1] = 0; f[2] = uz; return; }
  const th = ang >= 0 ? maxRad : -maxRad;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const nx = f[0] * c - f[2] * s;
  const nz = f[0] * s + f[2] * c;
  const l = Math.hypot(nx, nz) || 1;
  f[0] = nx / l; f[1] = 0; f[2] = nz / l;
}

function nearestOther(sim: Sim, t: Target): Target | null {
  let best: Target | null = null;
  let bestD2 = Infinity;
  const targets = sim.targets;
  for (let i = 0; i < targets.length; i++) {
    const o = targets[i]!;
    if (o === t || !o.alive || o.kind === 'dummy') continue;
    const dx = o.pos[0] - t.pos[0];
    const dy = o.pos[1] - t.pos[1];
    const dz = o.pos[2] - t.pos[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = o; }
  }
  return best;
}

function touching(a: Target, b: Target): boolean {
  const dx = a.pos[0] - b.pos[0];
  const dy = a.pos[1] - b.pos[1];
  const dz = a.pos[2] - b.pos[2];
  const r = a.radius + b.radius + CONTACT_SLACK;
  return dx * dx + dy * dy + dz * dz <= r * r;
}

/** Squared distance from (x, y, z) to the player's capsule axis. */
function capsuleD2(sim: Sim, x: number, y: number, z: number): number {
  const p = sim.player.pos;
  const lo = p[1] + PLAYER_RADIUS;
  const hi = p[1] + PLAYER_HEIGHT - PLAYER_RADIUS;
  const cy = y < lo ? lo : y > hi ? hi : y;
  const dx = x - p[0];
  const dy = y - cy;
  const dz = z - p[2];
  return dx * dx + dy * dy + dz * dz;
}

/** The closest an enemy's centre may stand to the player, horizontally. */
function minDist(t: Target): number {
  return PLAYER_RADIUS + t.radius + MIN_GAP;
}

/** Horizontal contact: within minDist + CONTACT_SLACK, its body overlapping the player's height. */
function touchesPlayer(sim: Sim, t: Target): boolean {
  const p = sim.player.pos;
  if (t.pos[1] - t.radius >= p[1] + PLAYER_HEIGHT || t.pos[1] + t.radius <= p[1]) return false;
  const r = minDist(t) + CONTACT_SLACK;
  const dx = t.pos[0] - p[0];
  const dz = t.pos[2] - p[2];
  return dx * dx + dz * dz <= r * r;
}

/** After a contact hit: an impulse away from the player and a pause in chasing. */
function knockBack(sim: Sim, t: Target, ai: EnemyAI): void {
  const p = sim.player.pos;
  let dx = t.pos[0] - p[0];
  let dz = t.pos[2] - p[2];
  const d = Math.hypot(dx, dz);
  if (d > EPS) { dx /= d; dz /= d; } else { dx = -t.facing[0]; dz = -t.facing[2]; }
  t.vel[0] = dx * KNOCKBACK_SPEED;
  t.vel[2] = dz * KNOCKBACK_SPEED;
  ai.recoilS = KNOCKBACK_S;
}

// ---------------------------------------------------------------- the player

/**
 * An enemy hit on the player (contact or orb). Does nothing while invulnerable;
 * a running shield absorbs it (shieldS → 0, playerHurt with absorbed: true, no
 * pip lost, no onDamaged); otherwise removes one pip through Sim.hurtPlayer.
 * Either way the player is invulnerable for PLAYER_INVULN_S. Returns true if
 * the hit landed or was absorbed.
 */
export function hitPlayer(sim: Sim, events: SimEvent[]): boolean {
  const p = sim.player;
  if (p.invulnS > 0) return false;
  if (p.shieldS > 0) {
    p.shieldS = 0;
    p.invulnS = PLAYER_INVULN_S;
    events.push({ t: 'playerHurt', pips: p.pips, absorbed: true });
    return true;
  }
  sim.hurtPlayer(1, events);
  return true;
}

const sweepCentre: Vec3 = [0, 0, 0];
/** Sim.sweepPlayer: earliest time within maxT that hostile shot `s` touches the player's capsule, or -1. */
export function sweepPlayerShot(sim: Sim, s: Shot, maxT: number): number {
  const p = sim.player.pos;
  const lo = p[1] + PLAYER_RADIUS;
  const hi = p[1] + PLAYER_HEIGHT - PLAYER_RADIUS;
  const y = s.pos[1];
  sweepCentre[0] = p[0];
  sweepCentre[1] = y < lo ? lo : y > hi ? hi : y;
  sweepCentre[2] = p[2];
  return sweepSphereSphere(s.pos, s.vel, s.radius, sweepCentre, PLAYER_RADIUS, maxT);
}

// ---------------------------------------------------------------- shield enemy

/** True if a shot moving along `vel` arrives within 60° of the shield enemy's facing. */
export function shieldBlocks(tg: Target, vel: Vec3): boolean {
  if (tg.kind !== 'shield') return false;
  const l = Math.hypot(vel[0], vel[1], vel[2]);
  if (l < EPS) return false;
  const f = tg.facing;
  return -(vel[0] * f[0] + vel[1] * f[1] + vel[2] * f[2]) / l >= SHIELD_BLOCK_COS;
}

const blockNormal: Vec3 = [0, 0, 0];
/**
 * A shield's plate stopped shot `s` (Sim.onShotHitTarget): emits `blocked`, marks
 * the target hit so the shot does not touch it again, then treats the plate as a
 * wall: bouncing shots bounce off, others expire there (onExpire runs, so an
 * explosive round still goes off).
 */
export function blockShot(sim: Sim, s: Shot, tg: Target, events: SimEvent[]): ShotFate {
  events.push({ t: 'blocked', target: tg.id, pos: [s.pos[0], s.pos[1], s.pos[2]] });
  const i = s.hitIds.indexOf(tg.id);
  if (i < 0) { s.hitIds.push(tg.id); s.hitAt.push(sim.time); } else s.hitAt[i] = sim.time;
  let nx = s.pos[0] - tg.pos[0];
  let ny = s.pos[1] - tg.pos[1];
  let nz = s.pos[2] - tg.pos[2];
  const l = Math.hypot(nx, ny, nz);
  if (l > EPS) { nx /= l; ny /= l; nz /= l; } else { nx = tg.facing[0]; ny = tg.facing[1]; nz = tg.facing[2]; }
  blockNormal[0] = nx; blockNormal[1] = ny; blockNormal[2] = nz;
  return flightHitWall(sim, s, blockNormal, events);
}

// ---------------------------------------------------------------- fire

/** Adds an orb at (x, y, z) moving along unit (dx, dy, dz); false at the cap. */
function spawnOrb(sim: Sim, x: number, y: number, z: number, dx: number, dy: number, dz: number): boolean {
  if (sim.orbs.length >= MAX_ORBS) return false;
  sim.orbs.push({ id: sim.nextOrbId++, pos: [x, y, z], vel: [dx * ORB_SPEED, dy * ORB_SPEED, dz * ORB_SPEED], radius: ORB_RADIUS, age: 0 });
  return true;
}

function fireAtPlayer(sim: Sim, t: Target, events: SimEvent[]): void {
  const p = sim.player.pos;
  const dx = p[0] - t.pos[0];
  const dy = p[1] + AIM_HEIGHT - t.pos[1];
  const dz = p[2] - t.pos[2];
  const l = Math.hypot(dx, dy, dz);
  if (l < EPS) return;
  const r = t.radius;
  const x = t.pos[0] + (dx / l) * r;
  const y = t.pos[1] + (dy / l) * r;
  const z = t.pos[2] + (dz / l) * r;
  if (spawnOrb(sim, x, y, z, dx / l, dy / l, dz / l)) events.push({ t: 'enemyFire', target: t.id, pos: [x, y, z], count: 1 });
}

/** BOSS_BURST orbs evenly round the boss in the xz plane; each burst turns by half a spacing. */
function burst(sim: Sim, t: Target, ai: EnemyAI, events: SimEvent[]): void {
  const step = TAU / BOSS_BURST;
  const a0 = ai.bursts * step * 0.5;
  ai.bursts++;
  let n = 0;
  for (let i = 0; i < BOSS_BURST; i++) {
    const a = a0 + i * step;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    if (spawnOrb(sim, t.pos[0] + dx * t.radius, t.pos[1], t.pos[2] + dz * t.radius, dx, 0, dz)) n++;
  }
  if (n > 0) events.push({ t: 'enemyFire', target: t.id, pos: [t.pos[0], t.pos[1], t.pos[2]], count: n });
}

/** BOSS_SPAWN_COUNT swarm around the boss, unless too many are alive. */
function spawnSwarm(sim: Sim, t: Target, ai: EnemyAI): void {
  let alive = 0;
  let swarm = 0;
  const targets = sim.targets;
  for (let i = 0; i < targets.length; i++) {
    const o = targets[i]!;
    if (!o.alive || o.kind === 'dummy') continue;
    alive++;
    if (o.kind === 'swarm') swarm++;
  }
  const n = Math.min(BOSS_SPAWN_COUNT, MAX_ENEMIES - alive, BOSS_SWARM_CAP - swarm);
  const ring = t.radius + 1;
  const floor = t.pos[1] - ENEMY_STATS.boss.height;
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / BOSS_SPAWN_COUNT + ai.bursts * 0.5;
    spawnOne(sim, 'swarm', t.pos[0] + Math.sin(a) * ring, floor, t.pos[2] + Math.cos(a) * ring, ai.room);
  }
}

// ---------------------------------------------------------------- placement

/** Frozen and floating enemies hold their place; dummies never move. */
function movable(t: Target): boolean {
  return t.kind !== 'dummy' && !stunned(t);
}

/** Pushes overlapping enemies apart in xz (two passes); targets that cannot move are pushed against, not moved. */
function separate(sim: Sim): void {
  const targets = sim.targets;
  const n = targets.length;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const a = targets[i]!;
      if (!a.alive) continue;
      const ma = movable(a);
      for (let j = i + 1; j < n; j++) {
        const b = targets[j]!;
        if (!b.alive) continue;
        const mb = movable(b);
        if (!ma && !mb) continue;
        const rr = a.radius + b.radius;
        const dy = b.pos[1] - a.pos[1];
        if (dy >= rr || dy <= -rr) continue;
        let dx = b.pos[0] - a.pos[0];
        let dz = b.pos[2] - a.pos[2];
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2);
        const overlap = rr - d;
        // Stacked exactly: a goes -x, b goes +x.
        if (d < 1e-6) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
        const sa = ma ? (mb ? 0.5 : 1) : 0;
        const sb = mb ? (ma ? 0.5 : 1) : 0;
        a.pos[0] -= dx * overlap * sa; a.pos[2] -= dz * overlap * sa;
        b.pos[0] += dx * overlap * sb; b.pos[2] += dz * overlap * sb;
      }
    }
  }
}

/**
 * Keeps an enemy out of the player's personal space, out of solids and inside
 * the bounds: slides it out (a few passes, for corners). If it is still inside
 * a solid (wedged in a gap narrower than itself), it goes back to the last
 * clear place it stood.
 */
function place(sim: Sim, t: Target): void {
  const ai = t.ai!;
  keepClearOfPlayer(sim, t);
  for (let pass = 0; pass < 3; pass++) if (!slideOut(sim, t)) break;
  if (!overlapsSolid(sim, t)) { ai.safeX = t.pos[0]; ai.safeZ = t.pos[2]; return; }
  if (!Number.isNaN(ai.safeX)) {
    t.pos[0] = ai.safeX; t.pos[2] = ai.safeZ;
    t.vel[0] = 0; t.vel[2] = 0;
  }
}

/** Pushes the centre out to minDist from the player horizontally, removing velocity toward the player. */
function keepClearOfPlayer(sim: Sim, t: Target): void {
  const p = sim.player.pos;
  const m = minDist(t);
  let dx = t.pos[0] - p[0];
  let dz = t.pos[2] - p[2];
  const d2 = dx * dx + dz * dz;
  if (d2 >= m * m) return;
  const d = Math.sqrt(d2);
  if (d > 1e-6) { dx /= d; dz /= d; } else { dx = -t.facing[0]; dz = -t.facing[2]; if (dx === 0 && dz === 0) dz = -1; }
  t.pos[0] = p[0] + dx * m;
  t.pos[2] = p[2] + dz * m;
  const vn = t.vel[0] * dx + t.vel[2] * dz;
  if (vn < 0) { t.vel[0] -= vn * dx; t.vel[2] -= vn * dz; }
}

function overlapsSolid(sim: Sim, t: Target): boolean {
  const p = t.pos;
  const r = t.radius;
  const solids = sim.cfg.solids;
  for (let i = 0; i < solids.length; i++) {
    const b = solids[i]!;
    if (p[1] - r >= b.max[1] || p[1] + r <= b.min[1]) continue;
    const cx = p[0] < b.min[0] ? b.min[0] : p[0] > b.max[0] ? b.max[0] : p[0];
    const cz = p[2] < b.min[2] ? b.min[2] : p[2] > b.max[2] ? b.max[2] : p[2];
    const dx = p[0] - cx;
    const dz = p[2] - cz;
    if (dx * dx + dz * dz < r * r - 1e-9) return true;
  }
  return false;
}

/**
 * One pass: slides an enemy out of every solid its height overlaps (circle
 * against the box in xz), removing velocity into the face, then into the
 * bounds. Returns true if it moved.
 */
function slideOut(sim: Sim, t: Target): boolean {
  const p = t.pos;
  const v = t.vel;
  const r = t.radius;
  const solids = sim.cfg.solids;
  let moved = false;
  for (let i = 0; i < solids.length; i++) {
    const b = solids[i]!;
    if (p[1] - r >= b.max[1] || p[1] + r <= b.min[1]) continue;
    const cx = p[0] < b.min[0] ? b.min[0] : p[0] > b.max[0] ? b.max[0] : p[0];
    const cz = p[2] < b.min[2] ? b.min[2] : p[2] > b.max[2] ? b.max[2] : p[2];
    let nx = p[0] - cx;
    let nz = p[2] - cz;
    const d2 = nx * nx + nz * nz;
    if (d2 >= r * r) continue;
    let push: number;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      nx /= d; nz /= d;
      push = r - d;
    } else {
      // Centre inside the box: out through the nearest face.
      const l = p[0] - b.min[0];
      const h = b.max[0] - p[0];
      const n = p[2] - b.min[2];
      const f = b.max[2] - p[2];
      const m = Math.min(l, h, n, f);
      nx = 0; nz = 0;
      if (m === l) nx = -1; else if (m === h) nx = 1; else if (m === n) nz = -1; else nz = 1;
      push = m + r;
    }
    p[0] += nx * push;
    p[2] += nz * push;
    moved = true;
    const vn = v[0] * nx + v[2] * nz;
    if (vn < 0) { v[0] -= vn * nx; v[2] -= vn * nz; }
  }
  const bd = sim.cfg.bounds;
  if (p[0] < bd.min[0] + r) { p[0] = bd.min[0] + r; if (v[0] < 0) v[0] = 0; }
  if (p[0] > bd.max[0] - r) { p[0] = bd.max[0] - r; if (v[0] > 0) v[0] = 0; }
  if (p[2] < bd.min[2] + r) { p[2] = bd.min[2] + r; if (v[2] < 0) v[2] = 0; }
  if (p[2] > bd.max[2] - r) { p[2] = bd.max[2] - r; if (v[2] > 0) v[2] = 0; }
  return moved;
}

// ---------------------------------------------------------------- orbs

/**
 * Moves every orb by `edt` (orbs move under 0.14 m a step against a 0.3 m radius,
 * so overlap tests do not tunnel). An orb is gone when it touches the player
 * (hitPlayer, even while invulnerable), a solid, the bounds, or ages out.
 */
function stepOrbs(sim: Sim, edt: number, events: SimEvent[]): void {
  const orbs = sim.orbs;
  const solids = sim.cfg.solids;
  const bd = sim.cfg.bounds;
  let w = 0;
  for (let i = 0; i < orbs.length; i++) {
    const o = orbs[i]!;
    o.age += edt;
    const p = o.pos;
    p[0] += o.vel[0] * edt;
    p[1] += o.vel[1] * edt;
    p[2] += o.vel[2] * edt;
    const r = o.radius;
    if (o.age >= ORB_LIFE_S - EPS) continue;
    if (p[0] - r <= bd.min[0] || p[0] + r >= bd.max[0] || p[1] - r <= bd.min[1] || p[1] + r >= bd.max[1]
      || p[2] - r <= bd.min[2] || p[2] + r >= bd.max[2]) continue;
    let blocked = false;
    for (let j = 0; j < solids.length && !blocked; j++) {
      const b = solids[j]!;
      const cx = p[0] < b.min[0] ? b.min[0] : p[0] > b.max[0] ? b.max[0] : p[0];
      const cy = p[1] < b.min[1] ? b.min[1] : p[1] > b.max[1] ? b.max[1] : p[1];
      const cz = p[2] < b.min[2] ? b.min[2] : p[2] > b.max[2] ? b.max[2] : p[2];
      const dx = p[0] - cx;
      const dy = p[1] - cy;
      const dz = p[2] - cz;
      blocked = dx * dx + dy * dy + dz * dz <= r * r;
    }
    if (blocked) continue;
    const hr = r + PLAYER_RADIUS;
    if (capsuleD2(sim, p[0], p[1], p[2]) <= hr * hr) {
      hitPlayer(sim, events);
      continue;
    }
    orbs[w++] = o;
  }
  orbs.length = w;
}
