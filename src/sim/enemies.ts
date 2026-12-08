// Enemies (Task 13, reworked for the bigger arenas): geometric robots that live in
// the deterministic sim. Each step (Sim.stepEnemies, after statuses, before shots):
//   1. dead enemies leave `sim.targets` (dummies stay; a dead barrel goes off once);
//      a dying splitter splits, and drops / room-modifier bursts are rolled
//   2. telegraphed spawns whose warning ran out arrive
//   3. the navigation field toward the player refreshes (low rate, nav.ts)
//   4. each living enemy picks a goal, steers round walls (straight when the way is
//      clear, else down the flow field), keeps apart from the others, moves, turns
//      and acts (contact, lunges, dashes, fire, heals, boss patterns)
//   5. enemies separate by radius, lift onto low solids (hop), slide out of walls
//   6. hostile orbs (and bomber shells) move; blasts, floor hazards, pickups and
//      the low-gravity lift apply; the renderer's warnings (world.ts) are rebuilt
//
// Kinds. The five base kinds (chaser, shooter, shield, swarm, boss) are `Target.kind`.
// Newer kinds borrow a base body as `kind` (ENEMY_BODY) and name themselves in
// `Target.variant`; `kindOf` gives the real kind. Ranks: `elite` (bigger, faster,
// tinted, drops a pickup) and `miniboss` (much bigger and tougher).
//
// Enemies hover at a per-kind height above the floor they are over: a solid no
// taller than HOP_H (crates, low steps) lifts them onto it; taller solids are
// walked round. Enemy time runs at sim.timeScale (0.3 while slowTime runs).
//
// Statuses: freeze and float stop an enemy completely. charm makes it chase the
// nearest other enemy and deal CHARM_DPS on contact; a charmed enemy never hurts
// the player and does not fire. shrink halves `radius`, which everything reads live.
//
// Hostile orbs are `sim.orbs`, capped at MAX_ORBS, never culled by the player's shot
// cap. Player hits (hitPlayer) respect invulnS and shieldS. Contact is horizontal,
// lands after the kind's CONTACT_WINDUP_S, and knocks the enemy back.

import { SHIELD_REARM_S, dealDamage } from './effect-handlers';
import { FLIGHT_PIERCING, flightHitWall } from './flight';
import { DT, MELEE_PARRY_DEG, type Sim } from './sim';
import { sweepSphereSphere } from './collide';
import { SLIP_KEEP, matterSpeed, repelFrom } from './matter';
import { NAV_BAND_TOP, NAV_MIN_S, NAV_REFRESH_S, buildGrid, floorAt, navStep, nodeOf, pathClear, refreshField, sightClear, surfaceLine, type NavMove } from './nav';
import { addDrop, tellOf, tuneOf, worldOf, type Drop, type PendingSpawn, type DropKind, type Hazard, type SimMods, type Telegraph, type World } from './world';
import { active, buff, buffsOf, maxPips, perksOf, power as buffPower } from './buffs';
import { decoyPoint } from './companions';
import { GUARD_PLATE_M, guardBlock, guardFaces } from './guard';
import { bossTelegraphs, stepBossProgram } from './bosses';
import type { Affix, EnemyAI, EnemyRank, EnemyVariant, Shot, ShotFate, SimEvent, Target, Vec3 } from './types';

export type BaseKind = Exclude<Target['kind'], 'dummy'>;
/** Every kind that can be spawned: the base kinds and the variants. */
export type SpawnKind = BaseKind | Exclude<EnemyVariant, 'barrel'>;
/**
 * The body kinds (`Target.kind` of an enemy), kept under this name for the
 * renderer, which keys its looks by `tg.kind`. Spawning takes a SpawnKind.
 */
export type EnemyKind = BaseKind;

/** Every kind spawnEnemy accepts (the debug surface checks against this). */
export const ENEMY_KINDS: readonly SpawnKind[] = [
  'chaser', 'shooter', 'shield', 'swarm', 'boss', 'bomber', 'sniper', 'splitter', 'splitling', 'charger', 'healer',
];

/** hp at room 1, speed m/s, hit radius m, hover height of the centre above the floor m. */
export const ENEMY_STATS: Record<SpawnKind, { hp: number; speed: number; radius: number; height: number }> = {
  chaser: { hp: 40, speed: 5.5, radius: 0.55, height: 1.2 },
  shooter: { hp: 30, speed: 3.5, radius: 0.45, height: 1.6 },
  shield: { hp: 60, speed: 3.2, radius: 0.7, height: 1.1 },
  // A swarm unit is small: 1.4 puts its top just above the eye line.
  swarm: { hp: 8, speed: 5.5, radius: 0.25, height: 1.4 },
  boss: { hp: 1500, speed: 2.5, radius: 1.5, height: 1.8 },
  bomber: { hp: 45, speed: 3, radius: 0.6, height: 1.8 },
  sniper: { hp: 28, speed: 3.2, radius: 0.4, height: 1.7 },
  splitter: { hp: 55, speed: 4.5, radius: 0.65, height: 1.2 },
  splitling: { hp: 12, speed: 6.5, radius: 0.3, height: 1.3 },
  charger: { hp: 80, speed: 3.5, radius: 0.75, height: 1.1 },
  healer: { hp: 40, speed: 4, radius: 0.45, height: 1.9 },
};

/** The base body each kind is drawn and treated as (`Target.kind`). */
export const ENEMY_BODY: Record<SpawnKind, BaseKind> = {
  chaser: 'chaser', shooter: 'shooter', shield: 'shield', swarm: 'swarm', boss: 'boss',
  bomber: 'shooter', sniper: 'shooter', splitter: 'chaser', splitling: 'swarm', charger: 'chaser', healer: 'shooter',
};

/** Rank multipliers: radius, hp, speed, fire rate. */
export const RANKS: Record<EnemyRank, { radius: number; hp: number; speed: number; fire: number }> = {
  elite: { radius: 1.3, hp: 2.5, speed: 1.2, fire: 1.35 },
  miniboss: { radius: 1.8, hp: 6, speed: 1.05, fire: 1.5 },
};

/** The enemy's real kind (its variant, else its base kind). */
export function kindOf(t: Target): SpawnKind {
  return t.variant && t.variant !== 'barrel' ? t.variant : (t.kind as BaseKind);
}

// ---------------------------------------------------------------- weak points

/**
 * Each kind's weak point (head, sensor or core): a sphere `up` m above and `fwd` m
 * ahead (along `facing`) of the body centre, radius `r` m, all at the kind's
 * standard radius (ENEMY_STATS) and scaled with the live radius, so ranks and
 * shrink scale it too. The robot rigs (render/robots.ts) put their heads exactly
 * here. Dummies and barrels have none. Every head sits above the body centre, so
 * a shot at the middle of the body is not a crit.
 */
export const HEAD_ZONES: Record<SpawnKind, { up: number; fwd: number; r: number }> = {
  chaser: { up: 0.42, fwd: 0.6, r: 0.25 },
  shooter: { up: 0.52, fwd: 0.02, r: 0.2 },
  shield: { up: 1.02, fwd: -0.08, r: 0.24 },
  swarm: { up: 0.04, fwd: 0.28, r: 0.13 },
  boss: { up: 1.35, fwd: 0.3, r: 0.42 },
  bomber: { up: 0.4, fwd: 0.26, r: 0.21 },
  sniper: { up: 0.42, fwd: 0.02, r: 0.22 },
  splitter: { up: 0.47, fwd: 0.66, r: 0.3 },
  splitling: { up: 0.05, fwd: 0.2, r: 0.13 },
  charger: { up: 0.6, fwd: 0.32, r: 0.24 },
  healer: { up: 0.62, fwd: 0, r: 0.2 },
};
/** Damage multiplier of a shot that hits the weak point; bosses take BOSS_CRIT_MULT. */
export const CRIT_MULT = 2;
export const BOSS_CRIT_MULT = 1.5;

/**
 * Writes the centre of `t`'s weak point into `out` and returns its radius, or 0
 * (out untouched) for a target with none (dummies, barrels).
 */
/**
 * A boss's weak point by phase: the face first (HEAD_ZONES.boss, where every rig draws its eye,
 * lantern or core), then a vent low on its back (go round it), then a crown vent on top behind
 * the face (shoot from above or the side). Never the body's centre: a body shot is not a crit.
 * The renderer lights the current one (robots.ts weak glow).
 */
export const BOSS_WEAK_ZONES: readonly { up: number; fwd: number; r: number }[] = [
  { up: 1.35, fwd: 0.3, r: 0.42 },
  { up: 0.75, fwd: -1.05, r: 0.48 },
  { up: 1.5, fwd: -0.5, r: 0.42 },
];

export function headZone(t: Target, out: Vec3): number {
  if (t.kind === 'dummy') return 0;
  const k = kindOf(t);
  const z = k === 'boss' && t.weak ? BOSS_WEAK_ZONES[t.weak % BOSS_WEAK_ZONES.length]! : HEAD_ZONES[k];
  const s = t.radius / ENEMY_STATS[k].radius;
  const f = t.facing;
  const fl = Math.hypot(f[0], f[2]);
  const fx = fl > EPS ? f[0] / fl : 0;
  const fz = fl > EPS ? f[2] / fl : 1;
  out[0] = t.pos[0] + fx * z.fwd * s;
  out[1] = t.pos[1] + z.up * s;
  out[2] = t.pos[2] + fz * z.fwd * s;
  return z.r * s;
}

const headAt: Vec3 = [0, 0, 0];
/** True if a sphere at `p` of radius `r` touches `t`'s weak point (false for targets with none). */
export function headHit(t: Target, p: Vec3, r: number): boolean {
  const hr = headZone(t, headAt);
  if (hr <= 0) return false;
  const dx = p[0] - headAt[0], dy = p[1] - headAt[1], dz = p[2] - headAt[2];
  const rr = (hr + r) * (1 + 1e-6) + 1e-9;
  return dx * dx + dy * dy + dz * dz <= rr * rr;
}

/** The damage multiplier of a weak-point hit on `t`. */
export function critMultiplier(t: Target): number {
  return t.kind === 'boss' ? BOSS_CRIT_MULT : CRIT_MULT;
}

/** hp × (1 + HP_PER_ROOM × (room − 1)). */
export const HP_PER_ROOM = 0.1;
/** Fire rates (shots, shells, sniper and charge cooldowns, heals) × (1 + FIRE_PER_ROOM × (room − 1)). */
export const FIRE_PER_ROOM = 0.04;
/** spawnEnemy('swarm') makes this many, in a ring of SWARM_RING metres. */
export const SWARM_GROUP = 8;
export const SWARM_RING = 1.2;
/** Swarm units nearer the player than this stop chasing and take a slot round it. */
export const SURROUND_FROM = 7;
/** Shooters stay between these distances from the player (xz), circling at SHOOTER_STRAFE × speed. */
/** Shooters hold this band from the player: inside most guns' effective range (a shotgun's reach is about 15 m). */
export const SHOOTER_MIN = 8;
export const SHOOTER_MAX = 15;
/** Rushing (EnemyAI.rush: the room's last one or two): this much faster, and shooters close to this band. */
export const RUSH_SPEED = 1.35;
/** Shooters do not fire at a player closer than this (m): the orb would land before it could be seen. */
export const SHOOTER_POINT_BLANK = 3.5;
export const RUSH_MIN = 4;
export const RUSH_MAX = 8;
export const SHOOTER_STRAFE = 0.7;
/**
 * A ranged enemy facing a player with a blade or a stream (a flamethrower) backs off only inside this (m): it holds its
 * ground and keeps shooting, so a short reach can close on it (it used to keep 8-40 m and a sword chased shooters round
 * the room for minutes).
 */
export const BLADE_BAND_MIN = 6;
/**
 * Against a blade a shooter still fires down to this (m; SHOOTER_POINT_BLANK otherwise): its wind-up ring is shown for
 * SHOOTER_TELL_S, so a blade that walks straight in is shot on the way, and one that sidesteps the tell is not.
 */
export const BLADE_POINT_BLANK = 2;
export const SHOOTER_FIRE_S = 1.2;
/** The last this many seconds before a shooter's orb, it shows a wind-up ring (world telegraph 'lunge'). */
export const SHOOTER_TELL_S = 0.45;
/** Shooters aim this fraction of the way to where the player will be when the orb arrives. */
export const SHOOTER_LEAD = 0;
export const ORB_SPEED = 9.5;
export const ORB_RADIUS = 0.3;
export const ORB_LIFE_S = 6;
/** Hostile orbs in flight at most. */
export const MAX_ORBS = 96;
/** Height above the feet that enemies aim at. */
export const AIM_HEIGHT = 1.0;
/**
 * Flankers: from FLANK_FROM_ROOM on (act II), FLANK_SHARE of chasers come in from the side of the player's view: they
 * walk to a point FLANK_M to that side of the player and only then close (and lunge) from there. Standing still and
 * facing one way lets them in; turning and moving keeps them in front.
 */
export const FLANK_FROM_ROOM = 7;
export const FLANK_SHARE = 0.5;
export const FLANK_M = 7;
/** Chasers within LUNGE_RANGE stop for LUNGE_TELL_S (the tell), then lunge at LUNGE_MUL × speed for LUNGE_S. */
export const LUNGE_RANGE = 6;
export const LUNGE_TELL_S = 0.5;
export const LUNGE_S = 0.35;
export const LUNGE_MUL = 2.6;
export const LUNGE_COOLDOWN_S = 1.6;
/** Chargers: lock a lane within CHARGE_RANGE, wind up CHARGE_TELL_S, dash at CHARGE_SPEED for up to CHARGE_MAX_S; a wall dazes them. */
export const CHARGE_RANGE = 20;
export const CHARGE_TELL_S = 0.8;
export const CHARGE_SPEED = 24;
export const CHARGE_MAX_S = 0.9;
export const CHARGE_DAZE_S = 1.2;
export const CHARGE_COOLDOWN_S = 2.6;
/** Snipers: keep SNIPER_MIN–SNIPER_MAX away, show a charge line SNIPER_TELL_S (tracking until the last SNIPER_LOCK_S), fire a fast orb. */
export const SNIPER_MIN = 18;
export const SNIPER_MAX = 40;
export const SNIPER_TELL_S = 1.5;
export const SNIPER_LOCK_S = 0.35;
export const SNIPER_SPEED = 40;
export const SNIPER_RADIUS = 0.22;
export const SNIPER_COOLDOWN_S = 2.8;
/**
 * In a boss room (the judge's round: the Foundry Mind's escorts landed the same SNIPER hit ten times in forty seconds)
 * snipers take turns: one aims at a time, its aim line shows BOSS_SNIPER_TELL_MUL times as long, and after a sniper's
 * round hits the player no sniper starts to aim for BOSS_SNIPER_REST_S.
 */
export const BOSS_SNIPER_TELL_MUL = 1.5;
export const BOSS_SNIPER_REST_S = 7;
/** A boss room's sniper round flies at this share of SNIPER_SPEED: seen leaving the muzzle, stepped out of. */
export const BOSS_SNIPER_SPEED_MUL = 0.6;
/**
 * In a boss room bomber shells are spaced (the judge's round: half the runs that reached the Lamplighter died to its
 * bombers' shells): at most one every BOSS_LOB_GAP_S across the room, none in the BOSS_SHELL_GRACE_S after the player
 * was hit, and only in the boss's lull between attacks, landing before its next tell (a mortar's rings, a sweep's line
 * are the floor to read, and the way out of them stays clear).
 */
export const BOSS_LOB_GAP_S = 3;
export const BOSS_SHELL_GRACE_S = 3;
/** Bombers: keep BOMBER_MIN–BOMBER_MAX away and lob a shell over cover every BOMBER_FIRE_S, landing where the player is heading. */
export const BOMBER_MIN = 9;
export const BOMBER_MAX = 20;
export const BOMBER_FIRE_S = 2.4;
export const BOMB_FLIGHT_S = 1.15;
export const BOMB_GRAVITY = 14;
export const BOMB_BLAST = 2.6;
export const BOMB_RADIUS = 0.35;
/** A shell leads the player by this share of their motion over its flight (0: it lands where they stand). */
export const BOMB_LEAD = 0;
/**
 * Healers mend allies within HEALER_RANGE by HEALER_FRACTION of their max hp, at most
 * HEALER_MAX_HP, every HEALER_EVERY_S, and back off from a player nearer than HEALER_FLEE.
 * They never mend a boss or a mini-boss (see healable).
 */
export const HEALER_RANGE = 7;
export const HEALER_EVERY_S = 1.2;
export const HEALER_FRACTION = 0.1;
export const HEALER_MAX_HP = 15;
export const HEALER_FLEE = 9;
/** A dying splitter leaves this many splitlings. */
export const SPLIT_COUNT = 2;

// Boss: three phases by hp (above 2/3, above 1/3, below), each its own orb pattern; a phase never goes back.
/** Phase 1: a ring of BOSS_RING orbs, then an aimed fan of BOSS_FAN, alternating every BOSS_RING_S. */
export const BOSS_RING = 14;
export const BOSS_RING_S = 2.4;
export const BOSS_FAN = 5;
export const BOSS_ORB_SPEED = 7;
/** Phase 2: two-arm spiral, one pair every BOSS_SPIRAL_EVERY for BOSS_SPIRAL_S, then BOSS_SPIRAL_REST_S of rest; swarm adds. */
export const BOSS_SPIRAL_EVERY = 0.14;
export const BOSS_SPIRAL_S = 3;
export const BOSS_SPIRAL_REST_S = 1.4;
export const BOSS_SPIRAL_STEP = 0.33;
/** Phase 3: a sweeping stream across the player (±BOSS_SWEEP_HALF rad over BOSS_SWEEP_PERIOD s) and gapped rings every BOSS_GAP_RING_S. */
export const BOSS_SWEEP_EVERY = 0.1;
export const BOSS_SWEEP_HALF = 1.1;
export const BOSS_SWEEP_PERIOD = 1.6;
export const BOSS_GAP_RING = 18;
export const BOSS_GAP = 4;
export const BOSS_GAP_RING_S = 3.2;
/** Seconds the boss holds fire after a phase change (it fires a ring of BOSS_PHASE_RING as it changes). */
export const BOSS_PHASE_PAUSE_S = 1.2;
export const BOSS_PHASE_RING = 24;
export const BOSS_SPAWN_S = 9;
export const BOSS_SPAWN_COUNT = 4;
/** A boss does not spawn more swarm while this many are alive. */
export const BOSS_SWARM_CAP = 16;
/** A boss does not spawn (and splitters do not split) while this many enemies are alive. */
export const MAX_ENEMIES = 64;
/** Shield enemies block shots arriving within 60° of their facing. */
export const SHIELD_BLOCK_COS = 0.5;
/** Shield enemies turn this fast, rad/s, so they can be flanked. */
export const SHIELD_TURN_RAD_S = 2;
export const CHARM_DPS = 20;
/** Velocity follows the wanted velocity at this rate per second (and impulses decay at it). */
export const STEER_RATE = 6;
/** Enemy speed limit, m/s, however much push stacks up. */
export const MAX_ENEMY_SPEED = 26;
/** Enemies steer apart when their bodies come within this gap. */
export const SEPARATION_GAP = 0.7;
/** Contact reaches this far past the closest an enemy may stand. */
export const CONTACT_SLACK = 0.1;
/**
 * Seconds an enemy must stay in contact, without a break, before its hit lands (enemy time). Every
 * melee attack is wound up at least this long (the renderer shows the wind-up on the body and a ring
 * at its feet); a lunge or a dash already told (ACT_GO) lands on touch.
 */
// A boss's touch is wound up a whole second (its feet ring shows it): a blade at its side has time to swing and step off.
export const CONTACT_WINDUP_S: Record<SpawnKind, number> = {
  chaser: 0.7, shooter: 0.4, shield: 0.7, swarm: 0.75, boss: 1, bomber: 0.4, sniper: 0.4, splitter: 0.6, splitling: 0.65, charger: 0.4, healer: 0.4,
};
/** After a contact hit an enemy waits this long (enemy seconds) before it may wind up again. */
export const ATTACK_COOLDOWN_S = 1.2;
/** A connecting melee hit from the player staggers a (non-boss) enemy this long: its wind-up is lost and it cannot start another. */
export const MELEE_STAGGER_S = 0.45;
/** Horizontal clearance kept between an enemy's body and the player's: melee enemies attack from just outside arm's reach. */
export const MIN_GAP = 1.0;
/** Speed of the knockback after a contact hit, m/s, and how long the enemy stops chasing. */
export const KNOCKBACK_SPEED = 15;
export const KNOCKBACK_S = 0.5;
export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
/**
 * Hit reactions. A player hit worth at least STAGGER_MIN_FRAC of an enemy's max hp staggers it for
 * HIT_STAGGER_S (enemy time): it moves at HIT_STAGGER_SLOW of its speed. A hit worth HEAVY_HIT_FRAC
 * or more also shoves it HEAVY_SHOVE m/s along the shot. Elites take STAGGER_ELITE of it, mini-bosses
 * STAGGER_MINIBOSS, bosses none. A beam's ticks are too small to stagger on their own.
 */
export const HIT_STAGGER_S = 0.16;
export const HIT_STAGGER_SLOW = 0.3;
export const STAGGER_MIN_FRAC = 0.08;
export const HEAVY_HIT_FRAC = 0.35;
export const HEAVY_SHOVE = 6;
export const STAGGER_ELITE = 0.6;
export const STAGGER_MINIBOSS = 0.3;

/** A player hit of `damage` on `t` along `dir` (xz used): its stagger and, if heavy, its shove. */
export function staggerHit(t: Target, damage: number, dir: Vec3): void {
  if (!t.alive || t.kind === 'dummy' || t.kind === 'boss' || !(t.maxHp > 0)) return;
  const frac = damage / t.maxHp;
  if (frac < STAGGER_MIN_FRAC) return;
  const k = t.rank === 'miniboss' ? STAGGER_MINIBOSS : t.rank === 'elite' ? STAGGER_ELITE : 1;
  t.staggerS = Math.max(t.staggerS ?? 0, HIT_STAGGER_S * k);
  if (frac >= HEAVY_HIT_FRAC) {
    const l = Math.hypot(dir[0], dir[2]);
    if (l > EPS) {
      t.vel[0] += (dir[0] / l) * HEAVY_SHOVE * k;
      t.vel[2] += (dir[2] / l) * HEAVY_SHOVE * k;
    }
  }
}

/**
 * Attack tokens (RunTune.attackTokens). Melee rushers without one hold off TOKEN_HOLD_M from the
 * player (circling) instead of making their attack run. A holder keeps its token while within
 * TOKEN_KEEP_M; after a bite lands it gives the token up and rests TOKEN_REST_S before taking one again.
 */
export const TOKEN_HOLD_M = 7.5;
export const TOKEN_KEEP_M = 11;
export const TOKEN_REST_S = 1.5;
/** What a rusher costs in tokens (swarm and splitlings half). Others never need one. */
export function tokenCost(kind: SpawnKind): number {
  switch (kind) {
    case 'chaser': case 'charger': case 'splitter': case 'shield': return 1;
    case 'swarm': case 'splitling': return 0.5;
    default: return 0;
  }
}

/**
 * Hands out the attack tokens for this step: holders still within TOKEN_KEEP_M keep theirs, then the
 * nearest rushers take what is left. Bosses, mini-bosses, the room's last rushers (ai.rush), charmed
 * and scared enemies are never held back (token left undefined).
 */
function assignTokens(sim: Sim, cap: number): void {
  const p = focus.pos;
  const cand: { t: Target; d: number; cost: number }[] = [];
  for (const t of sim.targets) {
    const ai = t.ai;
    if (!ai || !t.alive || t.kind === 'dummy') continue;
    const kind = kindOf(t);
    const cost = tokenCost(kind);
    if (cost <= 0 || t.rank === 'miniboss' || ai.rush || t.status.charm! > 0 || t.status.fear! > 0) { ai.token = undefined; continue; }
    if ((ai.tokenRestS ?? 0) > 0) ai.tokenRestS = Math.max(0, ai.tokenRestS! - DT * sim.timeScale);
    cand.push({ t, d: Math.hypot(t.pos[0] - p[0], t.pos[2] - p[2]), cost });
  }
  let used = 0;
  // Committed ones first (mid lunge or dash, or already holding and close), then by distance.
  for (const c of cand) {
    const ai = c.t.ai!;
    const busy = ai.act === ACT_TELL || ai.act === ACT_GO;
    if ((busy || (ai.token === true && c.d <= TOKEN_KEEP_M)) && used + c.cost <= cap + EPS) { ai.token = true; used += c.cost; }
    else ai.token = false;
  }
  cand.sort((a, b) => a.d - b.d || a.t.id - b.t.id);
  for (const c of cand) {
    const ai = c.t.ai!;
    if (ai.token || (ai.tokenRestS ?? 0) > 0) continue;
    if (used + c.cost <= cap + EPS) { ai.token = true; used += c.cost; }
  }
}

/** Seconds of invulnerability after any playerHurt. */
export const PLAYER_INVULN_S = 1;
/** Bosses and mini-bosses lose freeze and charm this many times faster. */
export const STUN_SHRUG = 4;
const SHRUGGED = ['freeze', 'charm'] as const;
/** Enemies leaving a lifted floor sink at this speed, m/s. */
export const FALL_SPEED = 10;
/** Leaps up onto higher surfaces (stairs too tall to step, crate tops, ledges): wind-up, airtime, arc height above the higher end. */
export const LEAP_TELL_S = 0.5;
export const LEAP_AIR_S = 0.45;
export const LEAP_ARC_M = 0.8;
/** A leap starts within this much (plus the body radius) of the higher cell's centre. */
export const LEAP_FROM_M = 1.3;
/** Anti-camp: seconds a player may stand above an enemy, within CAMP_RANGE_M, before it leaps up beside them (CAMP_LEAP_MAX_M at most). */
export const CAMP_S = 4;
export const CAMP_RANGE_M = 5;
export const CAMP_LEAP_MAX_M = 8;
/** Seconds a telegraphed spawn shows before the enemy arrives (queueSpawn default). */
export const SPAWN_TELL_S = 1;

// Room extras (world.ts).
/** The `explosive` modifier: dying enemies (not swarm) burst EXPLODE_RADIUS wide after EXPLODE_FUSE_S. */
export const EXPLODE_FUSE_S = 0.6;
export const EXPLODE_RADIUS = 2.5;
/** Barrels: dummy targets that burst BARREL_BLAST wide for BARREL_DAMAGE to enemies (and a pip from a near player). */
export const BARREL_HP = 20;
export const BARREL_RADIUS = 0.55;
export const BARREL_BLAST = 4.5;
export const BARREL_DAMAGE = 120;
/** Pickups: chance per normal kill, life, pickup reach; elites always drop, mini-bosses drop both kinds. */
// 3% (it was 5%): rooms send about twice the enemies they did, so a room drops about as many hearts as before.
export const DROP_PIP_CHANCE = 0.03;
export const DROP_OVERCHARGE_CHANCE = 0.04;
/** Chance per normal kill of one of the timed powerups (shield ... score, nuke), picked evenly. */
export const DROP_POWERUP_CHANCE = 0.04;
/** The powerups an enemy may drop beside pips and overcharge. */
export const POWERUP_DROPS: readonly DropKind[] = ['shield', 'speed', 'damage', 'rapid', 'ammo', 'magnet', 'star', 'slow', 'score', 'nuke'];
/** A barrel that goes off drops a pickup this often. */
export const DROP_BARREL_CHANCE = 0.25;
/** The luck effect multiplies drop chances by up to this (at power 1). */
export const LUCK_MAX = 4;
/** Timed pickups: seconds. */
export const PICKUP_S = 8;
export const PICKUP_LONG_S = 15;
export const STAR_S = 4;
export const NUKE_DAMAGE = 60;
export const NUKE_BOSS_DAMAGE = 20;
/** A magnet pulls pickups within this many metres at MAGNET_SPEED m/s. */
export const MAGNET_RADIUS = 10;
export const MAGNET_SPEED = 12;
/** Enemy statuses from the gun (extra-effects.ts): slow = speed × (1 − SLOW_FRACTION × power); big = × BIG_SPEED. */
export const SLOW_FRACTION = 0.6;
export const BIG_SPEED = 0.7;
export const CRITTER_SPEED = 0.5;
/** Dancing enemies turn this fast, rad/s. */
export const DANCE_SPIN = 9;
/** thorns: damage to an enemy whose contact hit lands, at power 0 and 1. */
export const THORNS_DAMAGE: readonly [number, number] = [20, 60];
/** Low gravity for everyone: enemies walk at this share of their speed, shells fall at gravityMul. */
export const GRAVITY_WORLD_SPEED = 0.85;
/** A volatile corpse (corpseExplode) bursts this hard for enemies (never the player). */
export const CORPSE_DAMAGE = 30;
/** chainOnDeath passes statuses this far. */
export const CHAIN_DEATH_RADIUS = 4;
/** A bounty pays this many score points (read by the run from the pickup feed) and a pip. */
export const BOUNTY_SCORE = 250;
export const DROP_LIFE_S = 15;
export const PICKUP_REACH = 1.3;
/** Most pips a pickup can take the player to. */
export const MAX_PIPS = 5;
/** Overcharge: damage × OVERCHARGE_DAMAGE and rate × OVERCHARGE_RATE for OVERCHARGE_S. */
export const OVERCHARGE_S = 6;
export const OVERCHARGE_DAMAGE = 1.5;
export const OVERCHARGE_RATE = 1.3;
/** Spikes are up for the last SPIKES_UP_S of every SPIKES_PERIOD_S. */
export const SPIKES_PERIOD_S = 3;
export const SPIKES_UP_S = 1;

const EPS = 1e-9;
const TAU = Math.PI * 2;
const ACT_IDLE = 0;
export const ACT_TELL = 1;
const ACT_GO = 2;
const ACT_DAZED = 3;

// ---------------------------------------------------------------- spawning

/**
 * Spawns an enemy of `kind` standing on the floor point `pos` (x, z; its centre
 * hovers at the kind's height above pos[1]), with hp scaled for `room` and
 * `rank`. A swarm spawns SWARM_GROUP robots in a ring around pos (never ranked).
 * Returns the (first) id.
 */
export function spawnEnemy(sim: Sim, kind: SpawnKind, pos: Vec3, room: number, rank?: EnemyRank): number {
  if (kind !== 'swarm') return spawnOne(sim, kind, pos[0], pos[1], pos[2], room, rank);
  let first = -1;
  for (let i = 0; i < SWARM_GROUP; i++) {
    const a = (i * TAU) / SWARM_GROUP;
    const id = spawnOne(sim, 'swarm', pos[0] + Math.sin(a) * SWARM_RING, pos[1], pos[2] + Math.cos(a) * SWARM_RING, room);
    if (first < 0) first = id;
  }
  return first;
}

/** Enemies one spawnEnemy call makes. */
export function unitsOf(kind: SpawnKind): number {
  return kind === 'swarm' ? SWARM_GROUP : 1;
}

/**
 * A telegraphed spawn: a `spawn` warning shows at `pos` for `delayS` (enemy
 * time), then spawnEnemy runs. Counted by pendingUnits until it arrives.
 */
export function queueSpawn(sim: Sim, kind: SpawnKind, pos: Vec3, room: number, delayS = SPAWN_TELL_S, rank?: EnemyRank, affix?: Affix): void {
  const s: PendingSpawn = { kind, pos: [pos[0], pos[1], pos[2]], room, rank, leftS: delayS, units: unitsOf(kind) };
  if (affix) s.affix = affix;
  worldOf(sim).spawns.push(s);
}

/** Enemies still to come from what is already under way: telegraphed spawns and dead splitters about to split. */
export function pendingUnits(sim: Sim): number {
  let n = 0;
  for (const s of worldOf(sim).spawns) n += s.units;
  for (const t of sim.targets) if (!t.alive && t.variant === 'splitter') n += SPLIT_COUNT;
  return n;
}

/** Enemies telegraphed and about to arrive (the world's spawn queue, in units). */
function queuedUnits(w: World): number {
  let n = 0;
  for (const s of w.spawns) n += s.units;
  return n;
}

/** Places a barrel (an exploding dummy) on the floor at (x, z). */
export function spawnBarrel(sim: Sim, x: number, z: number): number {
  const id = sim.addTarget({ kind: 'dummy', pos: [x, BARREL_RADIUS + 0.05, z], hp: BARREL_HP, radius: BARREL_RADIUS });
  sim.targets[sim.targets.length - 1]!.variant = 'barrel';
  return id;
}

/** A room's extras (the run calls this once per room's sim). */
export function setupRoom(sim: Sim, opts: {
  hazards?: readonly Hazard[]; barrels?: readonly Vec3[]; mods?: Partial<SimMods>;
  /** Pickups the room places on its highest ledges (risky spots reward movement): at most 3. */
  pickups?: number;
}): void {
  const w = worldOf(sim);
  w.hazards = (opts.hazards ?? []).map((h) => ({ kind: h.kind, min: [h.min[0], h.min[1]], max: [h.max[0], h.max[1]] }));
  for (const b of opts.barrels ?? []) spawnBarrel(sim, b[0], b[2]);
  Object.assign(w.mods, opts.mods ?? {});
  placePickups(sim, w, Math.min(3, Math.max(0, opts.pickups ?? 0)));
}

/** The kinds a room places, in turn: a heart only every third one, so ledges are mostly powerups. */
const PLACED: readonly DropKind[] = ['shield', 'speed', 'pip', 'damage', 'rapid', 'magnet', 'star', 'ammo', 'score', 'slow'];

/**
 * Puts `n` pickups on top of the room's highest solids (ledges, crates, a dais: reaching them takes a
 * jump), else on the floor at a hazard (a risky spot), else at the arena's corners. Kinds come from the
 * world's seeded rng.
 */
function placePickups(sim: Sim, w: World, n: number): void {
  if (n <= 0) return;
  const spots: Vec3[] = [];
  const tops = [...sim.cfg.solids].filter((b) => b.max[0] - b.min[0] >= 0.8 && b.max[2] - b.min[2] >= 0.8 && b.max[1] < sim.cfg.bounds.max[1] - 2.5)
    .sort((a, b) => b.max[1] - a.max[1] || a.min[0] - b.min[0] || a.min[2] - b.min[2]);
  for (const b of tops) spots.push([(b.min[0] + b.max[0]) / 2, b.max[1] + 0.5, (b.min[2] + b.max[2]) / 2]);
  for (const h of w.hazards) spots.push([(h.min[0] + h.max[0]) / 2, 0.5, (h.min[1] + h.max[1]) / 2]);
  const bd = sim.cfg.bounds;
  spots.push([bd.min[0] + 2, 0.5, bd.min[2] + 2], [bd.max[0] - 2, 0.5, bd.max[2] - 2], [bd.min[0] + 2, 0.5, bd.max[2] - 2]);
  const start = Math.floor(w.pickRng.next() * PLACED.length);
  for (let i = 0; i < n && i < spots.length; i++) addDrop(w, PLACED[(start + i * 3) % PLACED.length]!, spots[i]!, true);
}

function spawnOne(sim: Sim, kind: SpawnKind, x: number, floor: number, z: number, room: number, rank?: EnemyRank): number {
  const st = ENEMY_STATS[kind];
  const rk = rank ? RANKS[rank] : null;
  const r = Math.max(1, room);
  const radius = st.radius * (rk?.radius ?? 1);
  const tune = tuneOf(sim);
  const hp = st.hp * (1 + HP_PER_ROOM * (r - 1)) * (rk?.hp ?? 1) * tune.enemyHpMul * (kind === 'boss' ? tune.bossHpMul : 1);
  const hover = Math.max(st.height, radius + 0.1);
  // Facing the player from the start.
  const p = sim.player.pos;
  const fx = p[0] - x;
  const fz = p[2] - z;
  const fl = Math.hypot(fx, fz);
  const facing: Vec3 = fl > EPS ? [fx / fl, 0, fz / fl] : [0, 0, 1];
  const id = sim.addTarget({ kind: ENEMY_BODY[kind], pos: [x, floor + hover, z], hp, radius, facing });
  const tg = sim.targets[sim.targets.length - 1]!;
  if (ENEMY_BODY[kind] !== kind) tg.variant = kind as Exclude<EnemyVariant, 'barrel'>;
  if (rank) tg.rank = rank;
  if (kind === 'shield') { tg.plateMax = hp * PLATE_SHARE; tg.plate = tg.plateMax; }
  tg.ai = newAI(sim, kind, r, rank, hover);
  return id;
}

function newAI(sim: Sim, kind: SpawnKind, room: number, rank: EnemyRank | undefined, hover: number): EnemyAI {
  const rk = rank ? RANKS[rank] : null;
  const ai: EnemyAI = {
    room, fireS: 0, spawnS: 0, strafe: 1, bursts: 0, recoilS: 0, safeX: NaN, safeZ: NaN, contactS: 0,
    act: ACT_IDLE, actS: 0, actX: 0, actY: 0, actZ: 0, phase: 1, hover,
    speedMul: (rk?.speed ?? 1) * tuneOf(sim).enemySpeedMul, fireMul: (rk?.fire ?? 1) * (1 + FIRE_PER_ROOM * (room - 1)) * tuneOf(sim).enemyFireRateMul,
  };
  // Staggered so a pack does not act in step: the room's own seeded stream only.
  const rng = worldOf(sim).rng;
  switch (kind) {
    case 'shooter': ai.fireS = 1 + rng.next(); ai.strafe = rng.next() < 0.5 ? -1 : 1; ai.spawnS = 2 + 2 * rng.next(); break;
    case 'bomber': ai.fireS = 1.5 + 1.5 * rng.next(); ai.strafe = rng.next() < 0.5 ? -1 : 1; ai.spawnS = 3; break;
    case 'sniper': ai.fireS = 1.5 + rng.next(); ai.strafe = rng.next() < 0.5 ? -1 : 1; ai.spawnS = 3; break;
    case 'chaser': case 'splitter':
      ai.fireS = 0.8 * rng.next();
      if (kind === 'chaser' && room >= FLANK_FROM_ROOM && rng.next() < FLANK_SHARE) ai.flank = rng.next() < 0.5 ? -1 : 1;
      break;
    case 'charger': ai.fireS = 1 + rng.next(); break;
    case 'healer': ai.spawnS = HEALER_EVERY_S; ai.strafe = rng.next() < 0.5 ? -1 : 1; break;
    case 'boss': ai.fireS = 1.5; ai.spawnS = BOSS_SPAWN_S; ai.actY = 1.6; break;
    default: break;
  }
  return ai;
}

// ---------------------------------------------------------------- the step

/** One step of every enemy, hostile orb and room extra (Sim.stepEnemies). Plain dummies are never touched. */
/**
 * What the enemies chase and shoot at this step: the player, or a decoy companion, or (while the
 * player is invisible) where the player was when they vanished. Contact still needs the real player.
 */
const focus: { pos: Vec3; vel: Vec3 } = { pos: [0, 0, 0], vel: [0, 0, 0] };
const ZERO: Vec3 = [0, 0, 0];

function setFocus(sim: Sim): void {
  const decoy = decoyPoint(sim);
  if (decoy) { focus.pos = decoy; focus.vel = ZERO; return; }
  if (active(sim, 'invis')) { focus.pos = buffsOf(sim).lastSeen; focus.vel = ZERO; return; }
  focus.pos = sim.player.pos;
  focus.vel = sim.player.vel;
}

export function stepEnemies(sim: Sim, events: SimEvent[]): void {
  const w = worldOf(sim);
  setFocus(sim);
  gapNow = sim.player.pos[1] > 0.3 ? RAISED_GAP : MIN_GAP;
  w.feed.length = 0;
  const targets = sim.targets;
  let wr = 0;
  let enemies = 0;
  const n0 = targets.length;
  // Living enemies, counted before the list is compacted (mid-compaction it holds stale copies); splits add to it.
  let living = 0;
  for (let i = 0; i < n0; i++) { const t = targets[i]!; if (t.alive && t.kind !== 'dummy') living++; }
  for (let i = 0; i < n0; i++) {
    const t = targets[i]!;
    if (t.kind === 'dummy') {
      targets[wr++] = t;
      if (t.variant === 'barrel' && !t.alive && !w.spent.has(t.id)) {
        w.spent.add(t.id);
        w.blasts.push({ pos: [t.pos[0], t.pos[1], t.pos[2]], radius: BARREL_BLAST, leftS: 0, damage: BARREL_DAMAGE, src: 'BARREL' });
        if (w.pickRng.next() < DROP_BARREL_CHANCE * dropFactor(sim, w)) addDrop(w, randomPowerup(w), dropAt(sim, t.pos[0], t.pos[2]));
      }
    } else if (t.alive) { targets[wr++] = t; enemies++; }
    else living += onDeath(sim, w, t, living, events);
  }
  // Splits made above were pushed past the end: keep them.
  for (let i = n0; i < targets.length; i++) { targets[wr++] = targets[i]!; enemies++; }
  targets.length = wr;
  const edt = DT * sim.timeScale;

  if (w.spawns.length > 0) {
    let k = 0;
    for (const s of w.spawns) {
      s.leftS -= edt;
      if (s.leftS <= EPS) {
        const first = spawnEnemy(sim, s.kind as SpawnKind, s.pos, s.room, s.rank);
        if (s.affix) applyAffix(sim, first, s.affix);
        if (s.carrier) { const c = sim.targets.find((x) => x.id === first); if (c) c.carrier = true; }
        enemies += s.units;
        for (let id = first; id < first + s.units; id++) {
          const t = sim.targets.find((x) => x.id === id);
          if (t) events.push(s.rank ? { t: 'enemySpawn', target: id, kind: s.kind, pos: [t.pos[0], t.pos[1], t.pos[2]], rank: s.rank } : { t: 'enemySpawn', target: id, kind: s.kind, pos: [t.pos[0], t.pos[1], t.pos[2]] });
        }
      }
      else w.spawns[k++] = s;
    }
    w.spawns.length = k;
  }

  if (enemies > 0) {
    refreshNav(sim, w);
    const cap = w.tune.attackTokens;
    if (cap < Infinity) assignTokens(sim, cap);
    const n = targets.length;
    for (let i = 0; i < n; i++) {
      const t = targets[i]!;
      if (t.kind !== 'dummy' && t.alive) { orbSource = t.kind === 'boss' ? 'BOSS' : causeOf(kindOf(t)); stepEnemy(sim, w, t, edt, events); }
    }
    separate(sim);
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      if (t.kind !== 'dummy' && t.alive) place(sim, t);
    }
  }
  if (sim.orbs.length > 0) stepOrbs(sim, w, edt, events);
  if (w.blasts.length > 0) stepBlasts(sim, w, edt, events);
  stepRoom(sim, w, events);
  buildTelegraphs(sim, w);
}

function refreshNav(sim: Sim, w: World): void {
  if (!w.nav) w.nav = buildGrid(sim.cfg.bounds, sim.cfg.solids);
  const g = w.nav;
  const p = sim.player.pos;
  const since = sim.time - g.at;
  if (since >= NAV_REFRESH_S - EPS || (since >= NAV_MIN_S - EPS && nodeOf(g, p[0], p[1], p[2]) !== g.goal)) refreshField(g, p[0], p[2], sim.time, p[1]);
}

/** Speed factor from the gun's statuses: slow, big, critter; and low gravity for everyone. */
function statusSpeed(sim: Sim, t: Target): number {
  const st = t.status;
  let f = 1;
  if (st.slow! > 0) f *= 1 - SLOW_FRACTION * Math.min(1, t.statusPower.slow ?? 0.5);
  if (st.big! > 0) f *= BIG_SPEED;
  if (st.critter! > 0) f *= CRITTER_SPEED;
  if (active(sim, 'gravityWorld')) f *= GRAVITY_WORLD_SPEED;
  return f * matterSpeed(t);
}

function stunned(t: Target): boolean {
  return t.status.freeze! > 0 || t.status.float! > 0;
}

/** An enemy notices the player in sight within this range, or anywhere this close. */
export const ALERT_RANGE_M = 30;
export const ALERT_NEAR_M = 6;
/** A floor hazard's notice ('hazard' feed item: the HUD's LAVA · MOVE toast) at most this often per kind, s. */
export const HAZARD_NOTICE_S = 2.5;
/** Lava glows under a player who steps on it (the LAVA · MOVE notice) and burns only once they have stood on it this long, s. */
export const LAVA_STEP_GRACE_S = 0.6;
/** Lava burns a health at most this often, s (whatever else the room's grace allows). */
export const LAVA_EVERY_S = 2;
/** A player's shot is heard this far (metres): enemies that cannot see the player notice it. */
export const SHOT_ALERT_M = 22;
/** A silenced gun's (recipe look.silent) shot is heard only this close. */
export const SILENT_ALERT_M = 7.5;

/** The player fired: living enemies within earshot notice them (one 'alert' each, as on sight). */
export function shotNoise(sim: Sim, events: SimEvent[]): void {
  const r = sim.recipe.look.silent === 1 ? SILENT_ALERT_M : SHOT_ALERT_M;
  const p = sim.player.pos;
  for (const t of sim.targets) {
    const ai = t.ai;
    if (!t.alive || !ai || ai.alerted) continue;
    if (Math.hypot(t.pos[0] - p[0], t.pos[2] - p[2]) > r) continue;
    ai.alerted = true;
    events.push({ t: 'alert', target: t.id, pos: [t.pos[0], t.pos[1], t.pos[2]] });
  }
}

const move: NavMove = { dx: 0, dz: 0, tx: 0, tz: 0, th: 0, leap: false };

/** Where an enemy's feet are: its centre less its hover height. */
function feetOf(t: Target): number {
  return t.pos[1] - (t.ai?.hover ?? ENEMY_STATS[kindOf(t)].height);
}

/**
 * Unit xz direction from `t` toward (gx, gz) with feet at gy: straight when the way is clear
 * of walls for its height and needs no climb, else down the height-aware flow field toward the
 * player, into out. Where the field's next node is a leap up and the enemy is at its edge, a
 * leap starts (telegraphed: enemyWindup).
 */
function seek(sim: Sim, w: World, t: Target, gx: number, gz: number, out: [number, number], gy: number, events: SimEvent[]): void {
  const p = t.pos;
  const dx = gx - p[0];
  const dz = gz - p[2];
  const d = Math.hypot(dx, dz);
  if (d < EPS) { out[0] = 0; out[1] = 0; return; }
  const feet = feetOf(t);
  // Straight when the way is clear and level (a goal higher up is climbed to along the field, whose
  // steps are walkable: a straight line could step off a stair and meet the next step too tall).
  const level = gy <= feet + 0.6 || d < t.radius + 1;
  if ((level && pathClear(sim.cfg.solids, p[0], p[2], gx, gz, t.radius * 0.9, feet, gy) && (!w.nav || surfaceLine(w.nav, p[0], p[2], gx, gz, feet))) || !w.nav || !navStep(w.nav, p[0], feet, p[2], move)) {
    out[0] = dx / d; out[1] = dz / d;
    return;
  }
  out[0] = move.dx; out[1] = move.dz;
  if (move.leap && Math.hypot(move.tx - p[0], move.tz - p[2]) <= t.radius + LEAP_FROM_M) startLeap(t, move.tx, move.th, move.tz, events);
}

/** Is the point `p` (feet) about level with `t`'s feet (a lunge or a dash along the ground reaches it)? */
function sameLevel(t: Target, p: Vec3): boolean {
  return Math.abs(p[1] - feetOf(t)) <= 0.5;
}

/** Starts a telegraphed leap of `t` onto the surface at height `top` around (x, z). */
function startLeap(t: Target, x: number, top: number, z: number, events: SimEvent[]): void {
  const ai = t.ai!;
  if ((ai.leapS ?? 0) > 0 || (ai.leapAir ?? -1) >= 0) return;
  const hover = ai.hover ?? ENEMY_STATS[kindOf(t)].height;
  ai.leapS = LEAP_TELL_S;
  ai.leapAir = -1;
  ai.leapFrom = [t.pos[0], t.pos[1], t.pos[2]];
  ai.leapTo = [x, top + hover, z];
  t.vel[0] = 0; t.vel[1] = 0; t.vel[2] = 0;
  events.push({ t: 'enemyWindup', target: t.id, kind: kindOf(t), s: LEAP_TELL_S });
}

/** True while `t` is winding up or in the air on a leap. */
function leaping(t: Target): boolean {
  const ai = t.ai;
  return !!ai && ((ai.leapS ?? 0) > 0 || (ai.leapAir ?? -1) >= 0);
}

/** One step of a leap: the wind-up (standing, turning to it), then an arc to the landing point. */
function stepLeap(t: Target, dt: number): void {
  const ai = t.ai!;
  const from = ai.leapFrom!;
  const to = ai.leapTo!;
  if ((ai.leapS ?? 0) > 0) {
    ai.leapS = Math.max(0, ai.leapS! - dt);
    const fx = to[0] - from[0];
    const fz = to[2] - from[2];
    const fl = Math.hypot(fx, fz);
    if (fl > EPS) { t.facing[0] = fx / fl; t.facing[1] = 0; t.facing[2] = fz / fl; }
    if (ai.leapS <= 0) ai.leapAir = 0;
    return;
  }
  ai.leapAir = Math.min(LEAP_AIR_S, ai.leapAir! + dt);
  const k = ai.leapAir / LEAP_AIR_S;
  const peak = Math.max(from[1], to[1]) + LEAP_ARC_M;
  // A parabola through from (k 0), the peak and to (k 1): y = a + bk + ck² with the vertex at the peak.
  const y0 = from[1];
  const y1 = to[1];
  const s0 = Math.sqrt(Math.max(0, peak - y0));
  const s1 = Math.sqrt(Math.max(0, peak - y1));
  const kp = s0 + s1 > EPS ? s0 / (s0 + s1) : 0.5;
  const y = kp > EPS && kp < 1 - EPS
    ? peak - (k < kp ? (peak - y0) * ((kp - k) / kp) ** 2 : (peak - y1) * ((k - kp) / (1 - kp)) ** 2)
    : y0 + (y1 - y0) * k;
  t.pos[0] = from[0] + (to[0] - from[0]) * k;
  t.pos[1] = y;
  t.pos[2] = from[2] + (to[2] - from[2]) * k;
  t.vel[0] = 0; t.vel[1] = 0; t.vel[2] = 0;
  if (k >= 1) { ai.leapAir = -1; ai.leapS = 0; }
}

/**
 * Anti-camp: a player standing above an enemy, within CAMP_RANGE_M, out of its reach (the
 * field cannot get it there, or it is not getting there) for CAMP_S, is leapt at: the enemy
 * lands beside the player at the player's height (CAMP_LEAP_MAX_M at most), whatever it is.
 */
function antiCamp(sim: Sim, t: Target, d: number, dt: number, events: SimEvent[]): void {
  const ai = t.ai!;
  const p = sim.player.pos;
  const up = p[1] - feetOf(t);
  if (up <= 0.3 || d > CAMP_RANGE_M || up > CAMP_LEAP_MAX_M || leaping(t)) { ai.campS = 0; return; }
  ai.campS = (ai.campS ?? 0) + dt;
  if (ai.campS < CAMP_S) return;
  ai.campS = 0;
  const dx = t.pos[0] - p[0];
  const dz = t.pos[2] - p[2];
  const l = Math.hypot(dx, dz) || 1;
  const m = minDist(t) * 0.9;
  startLeap(t, p[0] + (dx / l) * m, p[1], p[2] + (dz / l) * m, events);
}

const dir2: [number, number] = [0, 0];

function stepEnemy(sim: Sim, w: World, t: Target, edt: number, events: SimEvent[]): void {
  const kind = kindOf(t);
  const ai = t.ai ?? (t.ai = newAI(sim, kind, 1, t.rank, ENEMY_STATS[kind].height));
  const v = t.vel;
  // Bosses and mini-bosses shake off freeze (and charm) STUN_SHRUG times faster; effects.ts
  // still owns the timers and clears them (they are only shortened here, never below a hair).
  if (kind === 'boss' || t.rank === 'miniboss') {
    const st = t.status;
    for (const k of SHRUGGED) if (st[k]! > 0) st[k] = Math.max(1e-6, st[k]! - (STUN_SHRUG - 1) * DT);
  }
  // Knocked over (matter.ts knockDown): it lies there, no moving, no attacking, until it gets up.
  if (stunned(t) || t.status.dance! > 0 || t.status.down! > 0) {
    v[0] = 0; v[1] = 0; v[2] = 0;
    if (ai.act === ACT_GO) ai.act = ACT_IDLE;
    // Dancing: spins on the spot (the renderer reads status.dance for the dance pose).
    if (t.status.dance! > 0) turnToward(t.facing, -t.facing[2], t.facing[0], DANCE_SPIN * edt);
    return;
  }
  const dt = edt;
  if (t.affix) stepAffix(sim, w, t, dt);
  if (leaping(t)) { stepLeap(t, dt); return; }
  const charmed = t.status.charm! > 0;
  // Scared or turned into a critter: runs from the player and never attacks.
  // A repel patch or a routing cloud (matter.ts): it gets out of it, away from its middle, and does not attack from inside.
  const repel = repelFrom(sim, t);
  // Blinded: it has lost the player and wanders.
  const blind = t.status.blind! > 0;
  const scared = t.status.fear! > 0 || t.status.critter! > 0 || repel !== null || blind;
  const pos = t.pos;
  const pl = focus.pos;
  const pdx = pl[0] - pos[0];
  const pdz = pl[2] - pos[2];
  const d = Math.hypot(pdx, pdz);
  const ux = d > EPS ? pdx / d : 0;
  const uz = d > EPS ? pdz / d : 0;
  let stagger = 1;
  if (t.staggerS !== undefined && t.staggerS > 0) { t.staggerS = Math.max(0, t.staggerS - dt); stagger = HIT_STAGGER_SLOW; }
  ai.aliveS = (ai.aliveS ?? 0) + dt;
  const approach = ai.aliveS < w.tune.approachS && !ai.rush && kind !== 'boss' ? w.tune.approachMul : 1;
  const speed = ENEMY_STATS[kind].speed * (ai.speedMul ?? 1) * (ai.enraged ? LAST_STAND_SPEED : ai.rush ? RUSH_SPEED : 1) * w.mods.enemySpeed * statusSpeed(sim, t) * stagger * approach;
  // No attack token (assignTokens): it holds off at range, circling, and starts no attack run.
  const waiting = ai.token === false && ai.act !== ACT_TELL && ai.act !== ACT_GO;
  if ((ai.cooldownS ?? 0) > 0) ai.cooldownS = Math.max(0, ai.cooldownS! - dt);
  const fireMul = ai.fireMul ?? 1;
  // First notice of the player (in sight within ALERT_RANGE_M, or close): one 'alert' for audio and the renderer.
  if (!ai.alerted && !charmed && (d < ALERT_NEAR_M || (d < ALERT_RANGE_M && canSee(sim, t)))) {
    ai.alerted = true;
    events.push({ t: 'alert', target: t.id, pos: [pos[0], pos[1], pos[2]] });
  }
  const reach = minDist(t);
  if (!charmed && !scared) {
    antiCamp(sim, t, d, dt, events);
    if (leaping(t)) return;
  }

  // Wanted direction (wx, wz), speed factor, and what to face.
  let wx = 0;
  let wz = 0;
  let sp = speed;
  let snap = false; // velocity set at once (lunges, dashes)
  let fx = ux;
  let fz = uz;
  let other: Target | null = null;

  const goToPlayer = () => { seek(sim, w, t, pl[0], pl[2], dir2, pl[1], events); wx = dir2[0]; wz = dir2[1]; };
  const strafe = (s: number) => { wx += -uz * ai.strafe * s; wz += ux * ai.strafe * s; };
  /** Keep between lo and hi from the player; walk to it when out of sight. Against a blade it stands its ground (BLADE_BAND_MIN). */
  const band = (lo0: number, hi: number, seen: boolean) => {
    const k = sim.recipe.emitter.kind;
    const lo = k === 'melee' || k === 'stream' ? Math.min(lo0, BLADE_BAND_MIN) : lo0;
    if (!seen || d > hi) goToPlayer();
    else if (d < lo) { wx = -ux; wz = -uz; strafe(0.5); }
    else strafe(SHOOTER_STRAFE);
    ai.spawnS -= dt;
    if (ai.spawnS <= 0) { ai.spawnS = 2 + 2 * w.rng.next(); ai.strafe = -ai.strafe; }
  };

  if (ai.recoilS > 0) {
    ai.recoilS -= dt; // knocked back: let the impulse play out
  } else if (blind && !repel && t.status.fear! <= 0) {
    // Wanders: a slow turn that depends only on who it is and the time.
    const a = t.id * 2.4 + sim.time * 0.9;
    wx = Math.cos(a); wz = Math.sin(a); fx = wx; fz = wz; sp = speed * 0.5;
  } else if (scared) {
    const rp = repel ? repel.pos : sim.player.pos;
    const ax = pos[0] - rp[0];
    const az = pos[2] - rp[2];
    const al = Math.hypot(ax, az);
    if (al > EPS) { wx = ax / al; wz = az / al; fx = wx; fz = wz; }
    // A challenge's carrier runs from a blade at a jog it can be caught at (a gun shoots it; a blade must reach it).
    if (t.carrier && sim.recipe.emitter.kind === 'melee') sp = Math.min(sp, CARRIER_VS_BLADE_MS);
  } else if (charmed) {
    other = nearestOther(sim, t);
    if (other) {
      const ox = other.pos[0] - pos[0];
      const oz = other.pos[2] - pos[2];
      const od = Math.hypot(ox, oz);
      if (od > t.radius + other.radius && od > EPS) { wx = ox / od; wz = oz / od; }
      if (od > EPS) { fx = ox / od; fz = oz / od; }
    }
  } else if (waiting) {
    // Waiting its turn: keep TOKEN_HOLD_M off (a little more for swarm's ring), circling; walk in when out of sight.
    const seen = canSee(sim, t);
    const hold = TOKEN_HOLD_M;
    if (!seen || d > hold + 3) goToPlayer();
    else if (d < hold) { wx = -ux; wz = -uz; strafe(0.6); }
    else strafe(0.7);
    sp = speed * 0.8;
    if (ai.act === ACT_DAZED) { ai.actS! -= dt; if (ai.actS! <= 0) ai.act = ACT_IDLE; }
    if (kind === 'chaser' || kind === 'charger' || kind === 'splitter') ai.fireS = Math.max(ai.fireS, 0.6);
  } else {
    switch (kind) {
      case 'chaser': {
        if (ai.act === ACT_TELL) {
          ai.actS! -= dt;
          ai.actX = ux; ai.actZ = uz; // tracks through the tell, locks as it goes
          if (ai.actS! <= 0) { ai.act = ACT_GO; ai.actS = LUNGE_S; }
        } else if (ai.act === ACT_GO) {
          ai.actS! -= dt;
          wx = ai.actX!; wz = ai.actZ!; sp = speed * LUNGE_MUL; snap = true;
          fx = wx; fz = wz;
          if (ai.actS! <= 0) { ai.act = ACT_IDLE; ai.fireS = LUNGE_COOLDOWN_S; }
        } else {
          ai.fireS -= dt;
          // A flanker walks round to the side of the player's view first (until it is there, or close).
          const aim = sim.player.aim;
          const al = Math.hypot(aim[0], aim[2]);
          if (ai.flank && al > EPS && d > LUNGE_RANGE) {
            const sx = (-aim[2] / al) * ai.flank;
            const sz = (aim[0] / al) * ai.flank;
            const gx = pl[0] + sx * FLANK_M;
            const gz = pl[2] + sz * FLANK_M;
            // Already off to that side (its bearing from the player's view over 50°): close in.
            const side = (pdx * -sx + pdz * -sz) / Math.max(EPS, d);
            if (side < 0.64) { seek(sim, w, t, gx, gz, dir2, pl[1], events); wx = dir2[0]; wz = dir2[1]; } else goToPlayer();
          } else if (d > reach) goToPlayer();
          if (ai.fireS <= 0 && d < LUNGE_RANGE && d > reach + 0.5 && sameLevel(t, pl) && pathClear(sim.cfg.solids, pos[0], pos[2], pl[0], pl[2], t.radius, feetOf(t))) {
            ai.act = ACT_TELL; ai.actS = tellOf(w.tune, LUNGE_TELL_S); ai.actX = ux; ai.actZ = uz;
            events.push({ t: 'enemyWindup', target: t.id, kind, s: ai.actS });
          }
        }
        break;
      }
      case 'charger': {
        if (ai.act === ACT_TELL) {
          ai.actS! -= dt;
          fx = ai.actX!; fz = ai.actZ!;
          if (ai.actS! <= 0) { ai.act = ACT_GO; ai.actS = CHARGE_MAX_S; }
        } else if (ai.act === ACT_GO) {
          ai.actS! -= dt;
          wx = ai.actX!; wz = ai.actZ!; sp = CHARGE_SPEED * w.mods.enemySpeed; snap = true;
          fx = wx; fz = wz;
          if (ai.actS! <= 0) { ai.act = ACT_IDLE; ai.fireS = CHARGE_COOLDOWN_S / fireMul; }
        } else if (ai.act === ACT_DAZED) {
          ai.actS! -= dt;
          if (ai.actS! <= 0) { ai.act = ACT_IDLE; ai.fireS = CHARGE_COOLDOWN_S / fireMul; }
        } else {
          ai.fireS -= dt;
          if (d > reach) goToPlayer();
          if (ai.fireS <= 0 && d < CHARGE_RANGE && d > 4 && sameLevel(t, pl) && pathClear(sim.cfg.solids, pos[0], pos[2], pl[0], pl[2], t.radius, feetOf(t))) {
            ai.act = ACT_TELL; ai.actS = tellOf(w.tune, CHARGE_TELL_S); ai.actX = ux; ai.actZ = uz;
            events.push({ t: 'enemyWindup', target: t.id, kind, s: ai.actS });
          }
        }
        break;
      }
      case 'splitter': case 'shield':
        if (d > reach) goToPlayer();
        break;
      case 'swarm': case 'splitling': {
        // The surround ring only on the player's level: one below climbs first.
        if (d > SURROUND_FROM || Math.abs(feetOf(t) - pl[1]) > 0.5) goToPlayer();
        else {
          // Each unit takes its own slot on the contact ring, the ring turning slowly: they surround.
          const a = t.id * 2.39996 + sim.time * 0.5;
          const gx = pl[0] + Math.sin(a) * reach;
          const gz = pl[2] + Math.cos(a) * reach;
          const ex = gx - pos[0];
          const ez = gz - pos[2];
          const el = Math.hypot(ex, ez);
          if (el > 0.15) { wx = ex / el; wz = ez / el; }
        }
        break;
      }
      case 'shooter': {
        const seen = canSee(sim, t);
        if (ai.rush) band(RUSH_MIN, RUSH_MAX, seen);
        else band(SHOOTER_MIN, SHOOTER_MAX, seen);
        ai.fireS -= dt;
        if (ai.fireS <= EPS) {
          // Never point-blank: a shot from this close could not be read or dodged (it backs off first).
          const k = sim.recipe.emitter.kind;
          if (seen && d >= (k === 'melee' ? BLADE_POINT_BLANK : SHOOTER_POINT_BLANK) && volleyOpen(sim, w)) {
            w.volleyAt = sim.time;
            ai.fireS += SHOOTER_FIRE_S / fireMul;
            fireAimed(sim, t, ORB_SPEED, ORB_RADIUS, SHOOTER_LEAD, t.rank ? 3 : 1, 0.12, events);
          } else ai.fireS = 0.3;
        }
        break;
      }
      case 'bomber': {
        if (ai.rush) band(RUSH_MIN * 1.5, RUSH_MAX * 1.5, d <= BOMBER_MAX + 2);
        else band(BOMBER_MIN, BOMBER_MAX, d <= BOMBER_MAX + 2);
        ai.fireS -= dt;
        if (ai.fireS <= EPS) {
          if (d <= BOMBER_MAX + 4 && !blinded(sim) && volleyOpen(sim, w) && bossLobOpen(sim, w)) {
            w.volleyAt = sim.time; w.bossLobAt = sim.time; ai.fireS += BOMBER_FIRE_S / fireMul; lob(sim, t, events);
          } else ai.fireS = 0.5;
        }
        break;
      }
      case 'sniper': {
        if (ai.act === ACT_TELL && w.bossProgram && sim.time - w.sniperHitAt < BOSS_SNIPER_REST_S - EPS) {
          // A boss room's sniper round just landed: every other aim is called off (BOSS_SNIPER_REST_S).
          ai.act = ACT_IDLE;
          ai.fireS = SNIPER_COOLDOWN_S / fireMul;
        } else if (ai.act === ACT_TELL) {
          ai.actS! -= dt;
          if (ai.actS! > SNIPER_LOCK_S) { ai.actX = pl[0]; ai.actY = pl[1] + AIM_HEIGHT; ai.actZ = pl[2]; }
          wx = 0; wz = 0;
          fx = ai.actX! - pos[0]; fz = ai.actZ! - pos[2];
          const fl = Math.hypot(fx, fz) || 1;
          fx /= fl; fz /= fl;
          if (ai.actS! <= 0) {
            ai.act = ACT_IDLE;
            ai.fireS = SNIPER_COOLDOWN_S / fireMul;
            fireAt(sim, t, ai.actX!, ai.actY!, ai.actZ!, SNIPER_SPEED * (w.bossProgram ? BOSS_SNIPER_SPEED_MUL : 1), SNIPER_RADIUS, events);
          }
        } else {
          const seen = canSee(sim, t);
          if (ai.rush) band(RUSH_MIN * 2, RUSH_MAX * 2, seen);
          else band(SNIPER_MIN, SNIPER_MAX, seen);
          ai.fireS -= dt;
          if (ai.fireS <= 0 && seen && d <= SNIPER_MAX + 6 && bossSniperOpen(sim, w, t)) {
            ai.act = ACT_TELL; ai.actS = tellOf(w.tune, SNIPER_TELL_S) * (w.bossProgram ? BOSS_SNIPER_TELL_MUL : 1);
            events.push({ t: 'enemyWindup', target: t.id, kind, s: ai.actS });
            ai.actX = pl[0]; ai.actY = pl[1] + AIM_HEIGHT; ai.actZ = pl[2];
          }
        }
        break;
      }
      case 'healer': {
        const ally = neediest(sim, t);
        // The room's last ones stop running (a pair of healers mending each other at the walls never ends a room).
        if (ai.rush) band(8, 12, canSee(sim, t));
        else if (d < HEALER_FLEE) { wx = -ux; wz = -uz; strafe(0.6); }
        else if (ally) {
          const ax = ally.pos[0] - pos[0];
          const az = ally.pos[2] - pos[2];
          const ad = Math.hypot(ax, az);
          if (ad > HEALER_RANGE * 0.5) { seek(sim, w, t, ally.pos[0], ally.pos[2], dir2, feetOf(ally), events); wx = dir2[0]; wz = dir2[1]; }
          else strafe(0.4);
        } else band(12, 18, canSee(sim, t));
        ai.spawnS -= dt;
        if (ai.spawnS <= 0) { ai.spawnS += HEALER_EVERY_S / fireMul; heal(sim, w, t); }
        break;
      }
      case 'boss': {
        if (w.bossProgram) {
          // A data-driven boss (bosses.ts): it holds still to tell and attack, strides when an attack says so.
          const m = stepBossProgram(sim, w.bossProgram, t, dt, events);
          if (m.t === 'hold') { wx = 0; wz = 0; sp = 0; snap = true; }
          else if (m.t === 'stride') {
            const sx = m.x - pos[0];
            const sz = m.z - pos[2];
            const sl = Math.hypot(sx, sz);
            if (sl > 0.3) { wx = sx / sl; wz = sz / sl; sp = m.speed; snap = true; } else { wx = 0; wz = 0; sp = 0; snap = true; }
          } else {
            if (d > reach + 6) goToPlayer();
            else strafe(0.6);
            sp = speed * (w.bossProgram.speed / ENEMY_STATS.boss.speed);
          }
          break;
        }
        stepBoss(sim, w, t, ai, d, ux, uz, dt, events);
        if (d > reach + 5) goToPlayer();
        else strafe(0.5);
        sp = speed * (ai.phase === 3 ? 1.5 : ai.phase === 2 ? 1.15 : 1);
        break;
      }
    }
  }

  // Keep apart from the others (not mid-dash).
  if (!snap && (wx !== 0 || wz !== 0)) {
    let sx = 0;
    let sz = 0;
    const targets = sim.targets;
    for (let i = 0; i < targets.length; i++) {
      const o = targets[i]!;
      if (o === t || !o.alive || o.kind === 'dummy') continue;
      const ox = pos[0] - o.pos[0];
      const oz = pos[2] - o.pos[2];
      const rr = t.radius + o.radius + SEPARATION_GAP;
      const d2 = ox * ox + oz * oz;
      if (d2 >= rr * rr || d2 < 1e-12) continue;
      const od = Math.sqrt(d2);
      const k = (rr - od) / rr;
      sx += (ox / od) * k;
      sz += (oz / od) * k;
    }
    wx += sx * 1.5;
    wz += sz * 1.5;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
  }

  // Steer, then move.
  // Slipping in a puddle: it keeps SLIP_KEEP of its old velocity when it tries to turn.
  const k = snap ? 1 : Math.min(1, STEER_RATE * dt) * (t.status.slip! > 0 ? 1 - SLIP_KEEP : 1);
  v[0] += (wx * sp - v[0]) * k;
  v[2] += (wz * sp - v[2]) * k;
  v[1] = 0;
  const vs = Math.hypot(v[0], v[2]);
  if (vs > MAX_ENEMY_SPEED) { v[0] *= MAX_ENEMY_SPEED / vs; v[2] *= MAX_ENEMY_SPEED / vs; }
  pos[0] += v[0] * dt;
  pos[2] += v[2] * dt;

  // Face (shields turn at a limited rate).
  if (fx !== 0 || fz !== 0) {
    const f = t.facing;
    if (kind === 'shield') turnToward(f, fx, fz, SHIELD_TURN_RAD_S * dt);
    else { f[0] = fx; f[1] = 0; f[2] = fz; }
  }

  // Act.
  if (scared) { ai.contactS = 0; return; }
  if (charmed) {
    if (other && touching(t, other)) dealDamage(sim, other, CHARM_DPS * dt, events, false);
    return;
  }
  // A lunge or a dash (already told) lands on touch; any other touch winds up first, and not again
  // until its cooldown (after a hit, or a melee stagger) has run out.
  const going = ai.act === ACT_GO;
  if (waiting || !touchesPlayer(sim, t) || ((ai.cooldownS ?? 0) > 0 && !going)) ai.contactS = 0;
  else {
    ai.contactS += dt;
    if (ai.contactS >= (going ? 0 : CONTACT_WINDUP_S[kind]) - EPS && hitPlayer(sim, events, t.pos, undefined, causeOf(kind))) {
      ai.contactS = 0;
      ai.cooldownS = ATTACK_COOLDOWN_S;
      // A bite landed: its token goes back, and it waits a moment before it may take one again.
      if (ai.token === true) { ai.token = false; ai.tokenRestS = TOKEN_REST_S; }
      if (active(sim, 'thorns')) {
        const tp = buffPower(sim, 'thorns');
        dealDamage(sim, t, THORNS_DAMAGE[0] + (THORNS_DAMAGE[1] - THORNS_DAMAGE[0]) * tp, events, true);
        events.push({ t: 'effect', kind: 'thorns', pos: [t.pos[0], t.pos[1], t.pos[2]], radius: 0 });
      }
      if (ai.act === ACT_GO) { ai.act = ACT_IDLE; ai.fireS = kind === 'charger' ? CHARGE_COOLDOWN_S : LUNGE_COOLDOWN_S; }
      knockBack(sim, t, ai);
    }
  }
}

/** In a boss room: a bomber may lob now (BOSS_LOB_GAP_S, BOSS_SHELL_GRACE_S, no mortar or slam being told). Elsewhere always. */
function bossLobOpen(sim: Sim, w: World): boolean {
  if (!w.bossProgram) return true;
  if (sim.time - w.bossLobAt < BOSS_LOB_GAP_S - EPS || sim.time - w.playerHitAt < BOSS_SHELL_GRACE_S - EPS) return false;
  // Only in the boss's lull, and only when the shell lands before its next tell: the boss's attacks and the shells
  // never ask for two dodges at once.
  for (const b of w.bosses.values()) if (b.state !== 'rest' || b.leftS < BOMB_FLIGHT_S + 0.1) return false;
  return true;
}

/** In a boss room: sniper `t` may start to aim now (no other sniper aiming, none landed a round in BOSS_SNIPER_REST_S). */
function bossSniperOpen(sim: Sim, w: World, t: Target): boolean {
  if (!w.bossProgram) return true;
  if (sim.time - w.sniperHitAt < BOSS_SNIPER_REST_S - EPS) return false;
  for (const o of sim.targets) if (o !== t && o.alive && kindOf(o) === 'sniper' && o.ai?.act === ACT_TELL) return false;
  return true;
}

/** True when the room's ranged fire may shoot again (RunTune.volleyGapS since the last shot). */
function volleyOpen(sim: Sim, w: World): boolean {
  return sim.time - w.volleyAt >= w.tune.volleyGapS - EPS;
}

/** Invisible: nobody sees the player (a decoy is seen wherever it stands). */
function blinded(sim: Sim): boolean {
  return active(sim, 'invis') && !decoyPoint(sim);
}

/** Line of sight from the enemy's centre to the player's chest (or the decoy). */
function canSee(sim: Sim, t: Target): boolean {
  if (blinded(sim)) return false;
  const p = focus.pos;
  return sightClear(sim.cfg.solids, t.pos[0], t.pos[1], t.pos[2], p[0], p[1] + AIM_HEIGHT, p[2]);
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

/** Can a healer mend `o`? Living enemies other than the boss and mini-bosses (two healers would out-heal any gun on them). */
function healable(o: Target): boolean {
  return o.alive && o.kind !== 'dummy' && o.kind !== 'boss' && o.rank !== 'miniboss';
}

/** The healable ally (not a healer) with the lowest hp fraction below full within 25 m, else the nearest such ally. */
function neediest(sim: Sim, t: Target): Target | null {
  let best: Target | null = null;
  let bestF = Infinity;
  let near: Target | null = null;
  let nearD = Infinity;
  for (const o of sim.targets) {
    if (o === t || !healable(o) || o.variant === 'healer') continue;
    const d = Math.hypot(o.pos[0] - t.pos[0], o.pos[2] - t.pos[2]);
    if (d < nearD) { nearD = d; near = o; }
    const f = o.hp / o.maxHp;
    if (d <= 25 && f < 0.999 && f < bestF) { bestF = f; best = o; }
  }
  return best ?? near;
}

/** Heals every other healable enemy within HEALER_RANGE by HEALER_FRACTION of its max hp, at most HEALER_MAX_HP (never above max). */
function heal(sim: Sim, w: World, t: Target): void {
  for (const o of sim.targets) {
    if (o === t || !healable(o) || o.hp >= o.maxHp) continue;
    if (Math.hypot(o.pos[0] - t.pos[0], o.pos[2] - t.pos[2]) > HEALER_RANGE) continue;
    const add = Math.min(o.maxHp - o.hp, o.maxHp * HEALER_FRACTION, HEALER_MAX_HP);
    o.hp += add;
    w.feed.push({ t: 'heal', pos: [o.pos[0], o.pos[1], o.pos[2]], value: add });
  }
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
  return PLAYER_RADIUS + t.radius + gapNow + (t.kind === 'boss' ? BOSS_GAP_EXTRA : 0);
}
/**
 * A boss keeps this much more room from the player than other enemies: a blade fighting it close still sees it whole
 * (the view never sits inside its body), and a melee swing (MELEE_REACH_M from the eye to its surface) still reaches.
 */
export const BOSS_GAP_EXTRA = 1;
/**
 * The gap kept this step: MIN_GAP on the ground; RAISED_GAP while the player stands up on
 * something (a crate top, a spire: there may be no floor MIN_GAP away for a climber to stand on).
 */
let gapNow = MIN_GAP;
export const RAISED_GAP = 0.6;

/**
 * Horizontal contact: within minDist + CONTACT_SLACK, its body overlapping the
 * player's height, and no solid between them (a tall enemy passing under a bridge
 * the player stands on does not reach up through it): the line from the enemy's
 * centre to the nearest point of the player's body at that height must be clear.
 */
function touchesPlayer(sim: Sim, t: Target): boolean {
  const p = sim.player.pos;
  if (t.pos[1] - t.radius >= p[1] + PLAYER_HEIGHT || t.pos[1] + t.radius <= p[1]) return false;
  const r = minDist(t) + CONTACT_SLACK;
  const dx = t.pos[0] - p[0];
  const dz = t.pos[2] - p[2];
  if (dx * dx + dz * dz > r * r) return false;
  const lo = p[1] + CONTACT_FEET;
  const hi = p[1] + PLAYER_HEIGHT;
  const y = t.pos[1] < lo ? lo : t.pos[1] > hi ? hi : t.pos[1];
  // Reaching up to a player standing higher (on a crate it is beside): from the top of its body.
  const from = y > t.pos[1] ? Math.min(t.pos[1] + t.radius * 0.9, y) : t.pos[1];
  if (from !== t.pos[1] && !sightClear(sim.cfg.solids, t.pos[0], t.pos[1], t.pos[2], t.pos[0], from, t.pos[2])) return false;
  return sightClear(sim.cfg.solids, t.pos[0], from, t.pos[2], p[0], y, p[2]);
}

/** touchesPlayer aims its clear-line check no lower than this above the player's feet (just above what they stand on). */
const CONTACT_FEET = 0.05;

/**
 * A connecting melee hit from the player: a (non-boss, non-mini-boss) enemy loses its contact
 * wind-up, cannot start another for MELEE_STAGGER_S, drops a lunge it was telling, and is shoved
 * back a little. Close-range guns get a fair exchange instead of trading hits.
 */
export function staggerEnemy(sim: Sim, t: Target): void {
  const ai = t.ai;
  if (!ai || !t.alive || t.kind === 'boss' || t.kind === 'dummy' || t.rank === 'miniboss') return;
  ai.contactS = 0;
  ai.cooldownS = Math.max(ai.cooldownS ?? 0, MELEE_STAGGER_S);
  if (ai.act === ACT_TELL && kindOf(t) === 'chaser') { ai.act = ACT_IDLE; ai.fireS = Math.max(ai.fireS, MELEE_STAGGER_S); }
  const p = sim.player.pos;
  const dx = t.pos[0] - p[0];
  const dz = t.pos[2] - p[2];
  const d = Math.hypot(dx, dz);
  if (d > EPS && ai.act !== ACT_GO) {
    t.vel[0] = (dx / d) * STAGGER_PUSH;
    t.vel[2] = (dz / d) * STAGGER_PUSH;
    ai.recoilS = Math.max(ai.recoilS, MELEE_STAGGER_S * 0.5);
  }
}
/** The shove of a melee stagger, m/s (decays at STEER_RATE). */
export const STAGGER_PUSH = 5;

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
 * An enemy hit on the player (contact, orb, blast, hazard). Does nothing while
 * invulnerable or while the room is harmless (SimMods.harmless); a running shield absorbs it (shieldS → 0, playerHurt with
 * absorbed: true, no pip lost); otherwise removes one pip through
 * Sim.hurtPlayer. Either way the player is invulnerable for PLAYER_INVULN_S.
 * Returns true if the hit landed or was absorbed.
 */
export function hitPlayer(sim: Sim, events: SimEvent[], from?: Vec3, vel?: Vec3, cause?: string): boolean {
  const p = sim.player;
  if (p.invulnS > 0 || worldOf(sim).mods.harmless) return false;
  // A raised shield (guard.ts) stops what comes at it from the front: `from` is where the hit came from.
  if (from !== undefined && guardFaces(sim, from)) {
    guardBlock(sim, from, events, vel);
    return true;
  }
  // A blade closing in (its lunge) is not hit on the way; just after a swing, what comes from the front is turned aside.
  if (sim.lunging) return false;
  if (sim.swingGuardS > 0 && from !== undefined && swingFaces(sim, from)) {
    events.push({ t: 'blocked', target: -1, pos: [from[0], from[1], from[2]] });
    return true;
  }
  const b = buffsOf(sim);
  if (b.armor > 0) {
    b.armor--;
    p.invulnS = PLAYER_INVULN_S;
    events.push({ t: 'playerHurt', pips: p.pips, absorbed: true });
    if (b.armor === 0 && !(p.shieldS > 0)) sim.trigger(sim.recipe, 'onShieldBreak', sim.muzzlePos(), p.aim, 1, events);
    return true;
  }
  if (p.shieldS > 0) {
    p.shieldS = 0;
    sim.shieldRearmS = SHIELD_REARM_S;
    p.invulnS = PLAYER_INVULN_S;
    events.push({ t: 'playerHurt', pips: p.pips, absorbed: true });
    sim.trigger(sim.recipe, 'onShieldBreak', sim.muzzlePos(), p.aim, 1, events);
    return true;
  }
  const n0 = events.length;
  sim.hurtPlayer(1, events);
  const w = worldOf(sim);
  w.playerHitAt = sim.time;
  if (cause === 'SNIPER') w.sniperHitAt = sim.time;
  // The hit says what it was and where it came from (the HUD's "HIT · LASER" and its arrow).
  for (let i = n0; i < events.length; i++) {
    const e = events[i]!;
    if (e.t !== 'playerHurt' || e.absorbed) continue;
    if (cause) e.cause = cause;
    if (from) e.from = [from[0] - (vel ? vel[0] * 0.3 : 0), from[1], from[2] - (vel ? vel[2] * 0.3 : 0)];
    break;
  }
  return true;
}

/** The caps cause an orb spawned now carries (spawnOrb): set by whoever fires before it fires. */
let orbSource = '';
export function setOrbSource(src: string): void { orbSource = src; }
/** A kind's caps name as a hit's cause ('CHARGER'). */
export const causeOf = (kind: string): string => kind.toUpperCase();

/** `from` lies inside MELEE_PARRY_DEG of the aim (level), or right on the player. */
function swingFaces(sim: Sim, from: Vec3): boolean {
  const p = sim.player;
  const dx = from[0] - p.pos[0];
  const dz = from[2] - p.pos[2];
  const d = Math.hypot(dx, dz);
  const al = Math.hypot(p.aim[0], p.aim[2]);
  if (d < 0.05) return true;
  if (al < 1e-9) return false;
  return (dx * p.aim[0] + dz * p.aim[2]) / (d * al) >= Math.cos((MELEE_PARRY_DEG * Math.PI) / 180);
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
/** A last-stand enemy (EnemyAI.enraged) moves this much faster. */
export const LAST_STAND_SPEED = 1.7;
/** Seconds a room may be held by shields alone (no kill, nothing left to arrive) before they make their last stand. */
export const LAST_STAND_S = 25;

/** A shield's plate takes this share of the shield's hp in blocked hits before it breaks. */
export const PLATE_SHARE = 0.75;
/** True while a shield's plate still stands (a plate that has taken PLATE_SHARE of its hp is broken). */
export const plateUp = (tg: Target): boolean => tg.plateMax === undefined || (tg.plate ?? 0) > 0;

export function shieldBlocks(tg: Target, vel: Vec3): boolean {
  if (tg.kind !== 'shield' || tg.ai?.enraged || !plateUp(tg)) return false;
  const l = Math.hypot(vel[0], vel[1], vel[2]);
  if (l < EPS) return false;
  const f = tg.facing;
  return -(vel[0] * f[0] + vel[1] * f[1] + vel[2] * f[2]) / l >= SHIELD_BLOCK_COS;
}

/** A shield's plate stopped a melee cut (melee.ts): `blocked`, and the cut does not touch it again (the plate wears down). */
export function blockShotQuiet(sim: Sim, s: Shot, tg: Target, events: SimEvent[]): void {
  events.push({ t: 'blocked', target: tg.id, pos: [s.pos[0], s.pos[1], s.pos[2]] });
  if (s.hitIds.indexOf(tg.id) < 0) { s.hitIds.push(tg.id); s.hitAt.push(sim.time); }
  wearPlate(sim, tg, s.damage * sim.damageBoostMult * sim.playerDamageMult() * tuneOf(sim).damageMul, s.pos, events);
}

/**
 * `damage` comes off shield `tg`'s plate (a blocked shot, a blast's share); at 0 it breaks (`plateBreak`) and the shield
 * is open from every side. True when this broke it.
 */
export function wearPlate(sim: Sim, tg: Target, damage: number, pos: Vec3, events: SimEvent[]): boolean {
  if (tg.plateMax === undefined || !((tg.plate ?? 0) > 0) || !(damage > 0)) return false;
  tg.plate = Math.max(0, (tg.plate ?? 0) - damage);
  if (tg.plate > 0) return false;
  events.push({ t: 'plateBreak', target: tg.id, pos: [pos[0], pos[1], pos[2]] });
  void sim;
  return true;
}

const blockNormal: Vec3 = [0, 0, 0];
/**
 * A shield's plate stopped shot `s` (Sim.onShotHitTarget): emits `blocked`, marks
 * the target hit so the shot does not touch it again, then treats the plate as a
 * wall: bouncing shots bounce off, others expire there.
 */
export function blockShot(sim: Sim, s: Shot, tg: Target, events: SimEvent[]): ShotFate {
  events.push({ t: 'blocked', target: tg.id, pos: [s.pos[0], s.pos[1], s.pos[2]] });
  const i = s.hitIds.indexOf(tg.id);
  if (i < 0) { s.hitIds.push(tg.id); s.hitAt.push(sim.time); } else s.hitAt[i] = sim.time;
  // The plate wears down: what the shot would have dealt comes off it, and at 0 it breaks.
  if (wearPlate(sim, tg, s.damage * sim.damageBoostMult * sim.playerDamageMult() * tuneOf(sim).damageMul, s.pos, events)
    || (s.flightFlags & FLIGHT_PIERCING) !== 0) {
    // A broken plate, or a piercing shot (it punches through the plate, spending its hit on it): the shot flies on.
    return 'keep';
  }
  let nx = s.pos[0] - tg.pos[0];
  let ny = s.pos[1] - tg.pos[1];
  let nz = s.pos[2] - tg.pos[2];
  const l = Math.hypot(nx, ny, nz);
  if (l > EPS) { nx /= l; ny /= l; nz /= l; } else { nx = tg.facing[0]; ny = tg.facing[1]; nz = tg.facing[2]; }
  blockNormal[0] = nx; blockNormal[1] = ny; blockNormal[2] = nz;
  return flightHitWall(sim, s, blockNormal, events);
}

// ---------------------------------------------------------------- fire

/** Adds an orb at (x, y, z) with velocity (vx, vy, vz); false at the cap. */
export function spawnOrb(sim: Sim, x: number, y: number, z: number, vx: number, vy: number, vz: number, radius = ORB_RADIUS, gravity?: number, blast?: number): boolean {
  if (sim.orbs.length >= MAX_ORBS) return false;
  // The run's orbSpeedMul (RunTune) on straight orbs; a shell's arc is aimed at its landing point and keeps its speed.
  const k = gravity === undefined ? tuneOf(sim).orbSpeedMul : 1;
  if (k !== 1) { vx *= k; vy *= k; vz *= k; }
  const o = { id: sim.nextOrbId++, pos: [x, y, z] as Vec3, vel: [vx, vy, vz] as Vec3, radius, age: 0, src: gravity === undefined ? orbSource : 'BOMB' };
  sim.orbs.push(gravity === undefined ? o : { ...o, gravity, blast });
  return true;
}

/** One orb from `t`'s surface at `speed` toward the point (x, y, z); emits enemyFire unless `events` is null. True if it flew. */
function fireAt(sim: Sim, t: Target, x: number, y: number, z: number, speed: number, radius: number, events: SimEvent[] | null): boolean {
  const dx = x - t.pos[0];
  const dy = y - t.pos[1];
  const dz = z - t.pos[2];
  const l = Math.hypot(dx, dy, dz);
  if (l < EPS) return false;
  const r = t.radius;
  const ox = t.pos[0] + (dx / l) * r;
  const oy = t.pos[1] + (dy / l) * r;
  const oz = t.pos[2] + (dz / l) * r;
  if (!spawnOrb(sim, ox, oy, oz, (dx / l) * speed, (dy / l) * speed, (dz / l) * speed, radius)) return false;
  events?.push({ t: 'enemyFire', target: t.id, pos: [ox, oy, oz], count: 1 });
  return true;
}

/**
 * Fires `count` orbs (spread `spread` rad apart in yaw) at where the player will
 * be: the player's horizontal velocity × flight time × `lead` ahead.
 */
function fireAimed(sim: Sim, t: Target, speed: number, radius: number, lead: number, count: number, spread: number, events: SimEvent[]): void {
  const p = focus;
  const d = Math.hypot(p.pos[0] - t.pos[0], p.pos[2] - t.pos[2]);
  const T = d / speed;
  const ax = p.pos[0] + p.vel[0] * T * lead;
  const az = p.pos[2] + p.vel[2] * T * lead;
  const ay = p.pos[1] + AIM_HEIGHT;
  if (count === 1) { fireAt(sim, t, ax, ay, az, speed, radius, events); return; }
  const dx = ax - t.pos[0];
  const dz = az - t.pos[2];
  const base = Math.atan2(dx, dz);
  const hd = Math.hypot(dx, dz);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * spread;
    if (fireAt(sim, t, t.pos[0] + Math.sin(a) * hd, ay, t.pos[2] + Math.cos(a) * hd, speed, radius, null)) n++;
  }
  if (n > 0) events.push({ t: 'enemyFire', target: t.id, pos: [t.pos[0], t.pos[1], t.pos[2]], count: n });
}

/** A bomber's shell: a ballistic arc landing in BOMB_FLIGHT_S where the player is heading. */
function lob(sim: Sim, t: Target, events: SimEvent[]): void {
  const p = focus;
  const T = BOMB_FLIGHT_S;
  // It lands where the player stands now (its ground marker shows where): moving off the spot is the dodge.
  const tx = p.pos[0] + p.vel[0] * T * BOMB_LEAD;
  const tz = p.pos[2] + p.vel[2] * T * BOMB_LEAD;
  const ty = p.pos[1] + BOMB_RADIUS;
  const x = t.pos[0];
  const y = t.pos[1] + t.radius;
  const z = t.pos[2];
  const vx = (tx - x) / T;
  const vz = (tz - z) / T;
  const vy = (ty - y + 0.5 * BOMB_GRAVITY * T * T) / T;
  if (spawnOrb(sim, x, y, z, vx, vy, vz, BOMB_RADIUS, BOMB_GRAVITY, BOMB_BLAST)) {
    events.push({ t: 'enemyFire', target: t.id, pos: [x, y, z], count: 1 });
  }
}

/** `count` orbs evenly round `t` in the xz plane from angle a0, skipping `gap` orbs centred on angle `gapAt` (if given). */
function ring(sim: Sim, t: Target, count: number, speed: number, a0: number, events: SimEvent[], gap = 0, gapAt = 0): void {
  const step = TAU / count;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = a0 + i * step;
    if (gap > 0) {
      let da = Math.abs(((a - gapAt) % TAU + TAU) % TAU);
      if (da > Math.PI) da = TAU - da;
      if (da < (gap * step) / 2) continue;
    }
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    if (spawnOrb(sim, t.pos[0] + dx * t.radius, t.pos[1], t.pos[2] + dz * t.radius, dx * speed, 0, dz * speed)) n++;
  }
  if (n > 0) events.push({ t: 'enemyFire', target: t.id, pos: [t.pos[0], t.pos[1], t.pos[2]], count: n });
}

/** The boss's phase (by hp) and its orb patterns. */
function stepBoss(sim: Sim, w: World, t: Target, ai: EnemyAI, d: number, ux: number, uz: number, dt: number, events: SimEvent[]): void {
  const frac = t.hp / t.maxHp;
  // The phase only ever rises: hp regained (a heal) does not bring an earlier pattern back.
  const ph = Math.max(frac > 2 / 3 ? 1 : frac > 1 / 3 ? 2 : 3, ai.phase ?? 1);
  const toPlayer = Math.atan2(ux, uz);
  if (ph > (ai.phase ?? 1)) {
    ai.phase = ph;
    ai.fireS = BOSS_PHASE_PAUSE_S;
    ai.actS = 0;
    ai.actY = BOSS_PHASE_PAUSE_S + 1.5;
    ai.bursts = 0;
    ring(sim, t, BOSS_PHASE_RING, BOSS_ORB_SPEED * 0.8, toPlayer + Math.PI / BOSS_PHASE_RING, events);
    w.feed.push({ t: 'phase', pos: [t.pos[0], t.pos[1], t.pos[2]], value: ph });
    events.push({ t: 'bossPhase', target: t.id, phase: ph });
  }
  ai.fireS -= dt;
  if (ph === 1) {
    if (ai.fireS <= EPS) {
      ai.fireS += BOSS_RING_S;
      if (ai.bursts % 2 === 0) ring(sim, t, BOSS_RING, BOSS_ORB_SPEED, ai.bursts * (Math.PI / BOSS_RING) * 0.5, events);
      else fireAimed(sim, t, BOSS_ORB_SPEED * 1.4, ORB_RADIUS, 0.5, BOSS_FAN, 0.2, events);
      ai.bursts++;
    }
    return;
  }
  if (ph === 2) {
    ai.actS! += dt;
    const inSpiral = ai.actS! % (BOSS_SPIRAL_S + BOSS_SPIRAL_REST_S) < BOSS_SPIRAL_S;
    if (!inSpiral) ai.fireS = Math.max(ai.fireS, 0);
    else if (ai.fireS <= EPS) {
      ai.fireS += BOSS_SPIRAL_EVERY;
      ai.actX! += BOSS_SPIRAL_STEP;
      ring(sim, t, 2, BOSS_ORB_SPEED * 0.95, ai.actX!, events);
    }
    ai.spawnS -= dt;
    if (ai.spawnS <= EPS) {
      ai.spawnS += BOSS_SPAWN_S;
      const n = spawnSwarm(sim, t, ai);
      if (n > 0) events.push({ t: 'bossSummon', target: t.id, count: n });
    }
    return;
  }
  // Phase 3: a stream sweeping across the player, and rings with a gap toward the player.
  ai.actS! += dt;
  if (ai.fireS <= EPS) {
    ai.fireS += BOSS_SWEEP_EVERY;
    const a = toPlayer + BOSS_SWEEP_HALF * Math.sin((TAU * ai.actS!) / BOSS_SWEEP_PERIOD);
    const s = BOSS_ORB_SPEED * 1.2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    if (spawnOrb(sim, t.pos[0] + dx * t.radius, t.pos[1], t.pos[2] + dz * t.radius, dx * s, 0, dz * s)) {
      events.push({ t: 'enemyFire', target: t.id, pos: [t.pos[0], t.pos[1], t.pos[2]], count: 1 });
    }
  }
  ai.actY! -= dt;
  if (ai.actY! <= EPS) {
    ai.actY! += BOSS_GAP_RING_S;
    ring(sim, t, BOSS_GAP_RING, BOSS_ORB_SPEED, toPlayer, events, BOSS_GAP, toPlayer);
  }
  void d;
}

/** BOSS_SPAWN_COUNT swarm around the boss, unless too many are alive. */
function spawnSwarm(sim: Sim, t: Target, ai: EnemyAI): number {
  let alive = 0;
  let swarm = 0;
  const targets = sim.targets;
  for (let i = 0; i < targets.length; i++) {
    const o = targets[i]!;
    if (!o.alive || o.kind === 'dummy') continue;
    alive++;
    if (o.kind === 'swarm') swarm++;
  }
  const w = worldOf(sim);
  // The run's room cap (RunTune.summonBudget): a boss room never sends more than its unit cap in all.
  const n = Math.max(0, Math.min(BOSS_SPAWN_COUNT, MAX_ENEMIES - alive, BOSS_SWARM_CAP - swarm, w.tune.summonBudget, w.tune.liveCap - alive - queuedUnits(w)));
  w.tune.summonBudget -= n;
  const r = t.radius + 1;
  const floor = t.pos[1] - (ai.hover ?? ENEMY_STATS.boss.height);
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / BOSS_SPAWN_COUNT + ai.bursts * 0.5;
    spawnOne(sim, 'swarm', t.pos[0] + Math.sin(a) * r, floor, t.pos[2] + Math.cos(a) * r, ai.room);
  }
  ai.bursts++;
  return Math.max(0, n);
}

// ---------------------------------------------------------------- affixes

/** A carrier fleeing a melee weapon runs no faster than this, m/s (the player walks 8.5): it can be run down. */
export const CARRIER_VS_BLADE_MS = 4;

/** hasted: moves and winds up this much faster. */
export const HASTED_MUL = 1.25;
/** armored: takes this share of a hit that misses its weak point. */
export const ARMORED_TAKEN = 0.7;
/** volatile: on death a blast of this radius after this fuse (hurts the player, not enemies). */
export const VOLATILE_RADIUS = 3.5;
export const VOLATILE_FUSE_S = 0.8;
/** regenerating: heals this share of max hp a second once it has not been hit for REGEN_QUIET_S. */
export const REGEN_PER_S = 0.02;
export const REGEN_QUIET_S = 2;
/** warding: every WARD_EVERY_S gives allies within WARD_RADIUS a one-hit ward. */
export const WARD_EVERY_S = 8;
export const WARD_RADIUS = 6;
/** shielded: its own one-hit ward comes back this long after it breaks. */
export const SHIELD_BACK_S = 5;

/** Gives target `id` its affix (an elite from a room plan). */
export function applyAffix(sim: Sim, id: number, affix: Affix): void {
  const t = sim.targets.find((x) => x.id === id);
  if (!t || !t.ai) return;
  t.affix = affix;
  if (affix === 'hasted') { t.ai.speedMul = (t.ai.speedMul ?? 1) * HASTED_MUL; t.ai.fireMul = (t.ai.fireMul ?? 1) * HASTED_MUL; }
  if (affix === 'warding') t.ai.wardS = WARD_EVERY_S / 2;
  if (affix === 'shielded') { t.ward = true; t.ai.wardS = SHIELD_BACK_S; }
}

function stepAffix(sim: Sim, w: World, t: Target, dt: number): void {
  if (t.affix === 'shielded' && t.ai) {
    if (t.ward) { t.ai.wardS = SHIELD_BACK_S; return; }
    t.ai.wardS = (t.ai.wardS ?? SHIELD_BACK_S) - dt;
    if (t.ai.wardS <= 0) {
      t.ward = true;
      t.ai.wardS = SHIELD_BACK_S;
      w.feed.push({ t: 'heal', pos: [t.pos[0], t.pos[1], t.pos[2]], kind: 'ward' });
    }
    return;
  }
  if (t.affix === 'regenerating' && sim.time - (t.hurtAt ?? -Infinity) >= REGEN_QUIET_S) {
    t.hp = Math.min(t.maxHp, t.hp + t.maxHp * REGEN_PER_S * dt);
  } else if (t.affix === 'warding' && t.ai) {
    t.ai.wardS = (t.ai.wardS ?? WARD_EVERY_S) - dt;
    if (t.ai.wardS <= 0) {
      t.ai.wardS += WARD_EVERY_S;
      for (const o of sim.targets) {
        if (o === t || !o.alive || o.kind === 'dummy') continue;
        if (Math.hypot(o.pos[0] - t.pos[0], o.pos[2] - t.pos[2]) <= WARD_RADIUS) o.ward = true;
      }
      w.feed.push({ t: 'heal', pos: [t.pos[0], t.pos[1], t.pos[2]], kind: 'ward' });
    }
  }
}

// ---------------------------------------------------------------- deaths

/**
 * A dead enemy leaves the list: splitters split (no further than MAX_ENEMIES given
 * `living`, the enemies alive now), the explosive modifier arms a blast, a pickup may
 * drop. Returns the enemies it added (splitlings).
 */
function onDeath(sim: Sim, w: World, t: Target, living: number, events: SimEvent[]): number {
  const kind = kindOf(t);
  const pos = t.pos;
  let added = 0;
  if (kind === 'splitter' || t.affix === 'splitting') {
    // A full room (RunTune.liveCap, every body counted) gets fewer splitlings: the cap holds.
    const n = Math.max(0, Math.min(SPLIT_COUNT, MAX_ENEMIES - living, w.tune.liveCap - living - queuedUnits(w)));
    added = n;
    const floor = pos[1] - (t.ai?.hover ?? ENEMY_STATS[kind === 'splitter' ? 'splitter' : kind].height);
    for (let i = 0; i < n; i++) {
      const s = i === 0 ? 1 : -1;
      const id = spawnOne(sim, 'splitling', pos[0] - t.facing[2] * 0.7 * s, floor, pos[2] + t.facing[0] * 0.7 * s, t.ai?.room ?? 1);
      const c = sim.targets[sim.targets.length - 1]!;
      events.push({ t: 'enemySpawn', target: id, kind: 'splitling', pos: [c.pos[0], c.pos[1], c.pos[2]] });
    }
    w.feed.push({ t: 'split', pos: [pos[0], pos[1], pos[2]] });
  }
  if (w.mods.explosive && kind !== 'swarm' && kind !== 'splitling') {
    w.blasts.push({ pos: [pos[0], pos[1], pos[2]], radius: EXPLODE_RADIUS, leftS: EXPLODE_FUSE_S, damage: 0 });
  }
  if (t.affix === 'volatile') w.blasts.push({ pos: [pos[0], pos[1], pos[2]], radius: VOLATILE_RADIUS, leftS: VOLATILE_FUSE_S, damage: 0 });
  deathEffects(sim, w, t, events);
  let drop: DropKind | null = null;
  let second: DropKind | null = null;
  // Elites and minibosses always drop (unless the room turns drops off: dropChance 0).
  if (w.mods.dropChance <= 0) drop = null;
  else if (t.rank === 'miniboss') { drop = 'pip'; second = w.pickRng.next() < 0.5 ? 'overcharge' : randomPowerup(w); }
  else if (t.rank === 'elite') drop = w.rng.next() < 0.5 ? 'pip' : w.pickRng.next() < 0.5 ? 'overcharge' : randomPowerup(w);
  else if (kind !== 'swarm' && kind !== 'splitling') drop = rollDrop(sim, w);
  if (drop) addDrop(w, drop, dropAt(sim, pos[0], pos[2]));
  if (second) addDrop(w, second, dropAt(sim, pos[0] + 1, pos[2]));
  return added;
}

/** One powerup kind from the world's rng (overcharge included). */
function randomPowerup(w: World): DropKind {
  const k = Math.floor(w.pickRng.next() * (POWERUP_DROPS.length + 1));
  return POWERUP_DROPS[k] ?? 'overcharge';
}

/** How much more often enemies drop pickups: the room's dropChance × the luck buff. */
function dropFactor(sim: Sim, w: World): number {
  const luck = active(sim, 'luck') ? 1 + (LUCK_MAX - 1) * buffPower(sim, 'luck') : 1;
  return Math.max(0, w.mods.dropChance) * w.tune.dropChanceMul * luck;
}

/** A normal enemy's drop: a pip, overcharge or another powerup by chance (× dropFactor), or nothing. */
function rollDrop(sim: Sim, w: World): DropKind | null {
  const f = dropFactor(sim, w);
  const r = w.rng.next();
  const top = maxPips(sim);
  const missing = top > 1 ? Math.max(0, Math.min(1, (top - sim.player.pips) / (top - 1))) : 0;
  const pip = DROP_PIP_CHANCE * f * (1 + w.tune.lowHealthPipBoost * missing);
  const over = DROP_OVERCHARGE_CHANCE * f;
  const pow = DROP_POWERUP_CHANCE * f;
  if (r < pip) return 'pip';
  if (r < pip + over) return 'overcharge';
  if (r < pip + over + pow) return randomPowerup(w);
  return null;
}

/**
 * What the gun's statuses do when `t` dies (extra-effects.ts sets them): a volatile corpse bursts
 * (enemies only, never the player); a contagious one passes its statuses to enemies within
 * CHAIN_DEATH_RADIUS; a bounty pays score (a `pickup` feed item, kind 'bounty') and a pip.
 */
function deathEffects(sim: Sim, w: World, t: Target, events: SimEvent[]): void {
  const st = t.status;
  const sp = t.statusPower;
  const pos = t.pos;
  if (st.volatile! > 0) {
    const r = sp.volatile ?? 3;
    events.push({ t: 'effect', kind: 'corpseExplode', pos: [pos[0], pos[1], pos[2]], radius: r });
    for (const o of sim.targets) {
      if (o === t || !o.alive || o.kind === 'dummy') continue;
      const rr = r + o.radius;
      if ((o.pos[0] - pos[0]) ** 2 + (o.pos[1] - pos[1]) ** 2 + (o.pos[2] - pos[2]) ** 2 <= rr * rr) dealDamage(sim, o, CORPSE_DAMAGE * (sp.volatileP ?? 1), events, true);
    }
  }
  if (st.contagious! > 0) {
    events.push({ t: 'effect', kind: 'chainOnDeath', pos: [pos[0], pos[1], pos[2]], radius: CHAIN_DEATH_RADIUS });
    for (const o of sim.targets) {
      if (o === t || !o.alive || o.kind === 'dummy') continue;
      if (Math.hypot(o.pos[0] - pos[0], o.pos[2] - pos[2]) > CHAIN_DEATH_RADIUS + o.radius) continue;
      for (const k of ['burn', 'freeze', 'mark', 'slow', 'charm', 'dance', 'fear', 'volatile'] as const) {
        if (!(st[k]! > 0)) continue;
        o.status[k] = Math.max(o.status[k] ?? 0, st[k]!);
        if (sp[k] !== undefined) o.statusPower[k] = Math.max(o.statusPower[k] ?? 0, sp[k]!);
        if (k === 'volatile') { o.statusPower.volatileP = sp.volatileP ?? 1; }
      }
    }
  }
  if (st.bounty! > 0) {
    const pl = sim.player;
    if (pl.pips > 0 && pl.pips < maxPips(sim)) pl.pips++;
    w.feed.push({ t: 'pickup', pos: [pos[0], pos[1], pos[2]], kind: 'bounty', value: BOUNTY_SCORE });
    events.push({ t: 'pickup', kind: 'bounty', pos: [pos[0], pos[1], pos[2]] });
  }
}

/** Drops keep this far inside the bounds and outside solids (xz), so the player can reach them. */
const DROP_MARGIN = 0.5;
/** A drop's height above the floor. */
const DROP_Y = 0.5;

/**
 * Where a drop at (x, z) lies: inside the bounds by DROP_MARGIN and pushed out of any
 * solid at its height (through the nearest side, DROP_MARGIN clear of it).
 */
function dropAt(sim: Sim, x: number, z: number): Vec3 {
  const bd = sim.cfg.bounds;
  const solids = sim.cfg.solids;
  const clampX = (v: number) => Math.min(bd.max[0] - DROP_MARGIN, Math.max(bd.min[0] + DROP_MARGIN, v));
  const clampZ = (v: number) => Math.min(bd.max[2] - DROP_MARGIN, Math.max(bd.min[2] + DROP_MARGIN, v));
  x = clampX(x);
  z = clampZ(z);
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i]!;
      if (b.min[1] > DROP_Y || b.max[1] < DROP_Y) continue;
      const x0 = b.min[0] - DROP_MARGIN;
      const x1 = b.max[0] + DROP_MARGIN;
      const z0 = b.min[2] - DROP_MARGIN;
      const z1 = b.max[2] + DROP_MARGIN;
      if (x <= x0 || x >= x1 || z <= z0 || z >= z1) continue;
      const l = x - x0;
      const h = x1 - x;
      const n = z - z0;
      const f = z1 - z;
      const m = Math.min(l, h, n, f);
      if (m === l) x = x0; else if (m === h) x = x1; else if (m === n) z = z0; else z = z1;
      x = clampX(x);
      z = clampZ(z);
      moved = true;
    }
    if (!moved) break;
  }
  return [x, DROP_Y, z];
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
 * Keeps an enemy out of the player's personal space, at its hover height over
 * whatever low solid it is above, out of solids and inside the bounds. If it is
 * still inside a solid (wedged), it goes back to the last clear place it stood.
 * A dashing charger that meets a wall is dazed.
 */
function place(sim: Sim, t: Target): void {
  const ai = t.ai!;
  if (leaping(t)) return;
  keepClearOfPlayer(sim, t);
  if (!stunned(t)) {
    const hover = ai.hover ?? ENEMY_STATS[kindOf(t)].height;
    const want = floorAt(sim.cfg.solids, t.pos[0], t.pos[2], t.radius, t.pos[1] - hover) + hover;
    if (t.pos[1] < want) t.pos[1] = want;
    else if (t.pos[1] > want) t.pos[1] = Math.max(want, t.pos[1] - FALL_SPEED * DT * sim.timeScale);
  }
  const x0 = t.pos[0];
  const z0 = t.pos[2];
  for (let pass = 0; pass < 3; pass++) if (!slideOut(sim, t)) break;
  if (ai.act === ACT_GO && t.variant === 'charger' && Math.hypot(t.pos[0] - x0, t.pos[2] - z0) > 1e-3) {
    ai.act = ACT_DAZED;
    ai.actS = CHARGE_DAZE_S;
    t.vel[0] = 0; t.vel[2] = 0;
  }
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
  // Not when one is well above the other (the player on a tower).
  if (t.pos[1] - t.radius >= p[1] + PLAYER_HEIGHT || t.pos[1] + t.radius <= p[1]) return;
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
    if (p[1] - r >= b.max[1] || p[1] + r <= b.min[1] || b.min[1] >= NAV_BAND_TOP) continue;
    const cx = p[0] < b.min[0] ? b.min[0] : p[0] > b.max[0] ? b.max[0] : p[0];
    const cz = p[2] < b.min[2] ? b.min[2] : p[2] > b.max[2] ? b.max[2] : p[2];
    const dx = p[0] - cx;
    const dz = p[2] - cz;
    if (dx * dx + dz * dz < r * r - 1e-9) return true;
  }
  return false;
}

/**
 * One pass: slides an enemy out of every solid its height overlaps (bridges,
 * starting at NAV_BAND_TOP or higher, are passed under even by the boss) (circle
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
    if (p[1] - r >= b.max[1] || p[1] + r <= b.min[1] || b.min[1] >= NAV_BAND_TOP) continue;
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

/** Orbs move in sub-steps of at most this many metres, so fast sniper orbs do not tunnel. */
const ORB_SUBSTEP_M = 0.25;

/**
 * Moves every orb by `edt`. An orb is gone when it touches the player
 * (hitPlayer, even while invulnerable), a solid, the bounds, or ages out. A
 * shell (blast > 0) falls under its gravity and bursts where it lands or hits.
 */
function stepOrbs(sim: Sim, w: World, edt: number, events: SimEvent[]): void {
  const orbs = sim.orbs;
  const solids = sim.cfg.solids;
  const bd = sim.cfg.bounds;
  let wr = 0;
  for (let i = 0; i < orbs.length; i++) {
    const o = orbs[i]!;
    o.age += edt;
    const p = o.pos;
    const v = o.vel;
    const g = (o.gravity ?? 0) * (sim.player.mods?.gravityMul ?? 1);
    const r = o.radius;
    const speed = Math.hypot(v[0], v[1], v[2]);
    const n = Math.max(1, Math.ceil((speed * edt) / ORB_SUBSTEP_M));
    const h = edt / n;
    let gone = false;
    let burst = false;
    for (let k = 0; k < n && !gone; k++) {
      v[1] -= g * h;
      p[0] += v[0] * h;
      p[1] += v[1] * h;
      p[2] += v[2] * h;
      if (p[0] - r <= bd.min[0] || p[0] + r >= bd.max[0] || p[1] - r <= bd.min[1] || p[1] + r >= bd.max[1]
        || p[2] - r <= bd.min[2] || p[2] + r >= bd.max[2]) { gone = true; burst = true; break; }
      for (let j = 0; j < solids.length; j++) {
        const b = solids[j]!;
        const cx = p[0] < b.min[0] ? b.min[0] : p[0] > b.max[0] ? b.max[0] : p[0];
        const cy = p[1] < b.min[1] ? b.min[1] : p[1] > b.max[1] ? b.max[1] : p[1];
        const cz = p[2] < b.min[2] ? b.min[2] : p[2] > b.max[2] ? b.max[2] : p[2];
        const dx = p[0] - cx;
        const dy = p[1] - cy;
        const dz = p[2] - cz;
        if (dx * dx + dy * dy + dz * dz <= r * r) { gone = true; burst = true; break; }
      }
      if (gone) break;
      const hr = r + PLAYER_RADIUS * (sim.player.mods?.size ?? 1);
      // A raised shield stands GUARD_PLATE_M out in front: an orb meets the plate before the body.
      const gr = hr + GUARD_PLATE_M;
      if (sim.guardUp && !o.blast && capsuleD2(sim, p[0], p[1], p[2]) <= gr * gr && guardFaces(sim, p)) {
        gone = true;
        if (!(sim.player.invulnS > 0)) guardBlock(sim, p, events, v);
        else events.push({ t: 'blocked', target: -1, pos: [p[0], p[1], p[2]] });
        break;
      }
      if (capsuleD2(sim, p[0], p[1], p[2]) <= hr * hr) {
        gone = true;
        if (o.blast) burst = true;
        else hitPlayer(sim, events, p, v, o.src || 'SHOT');
      }
    }
    if (gone) {
      if (burst && o.blast) w.blasts.push({ pos: [p[0], p[1], p[2]], radius: o.blast, leftS: 0, damage: 0, src: o.src || 'BOMB' });
      continue;
    }
    if (o.age >= ORB_LIFE_S - EPS) continue;
    orbs[wr++] = o;
  }
  orbs.length = wr;
}

// ---------------------------------------------------------------- blasts, hazards, pickups

/** Blasts whose fuse ran out: a hit on a player within reach, damage to enemies and barrels within reach. */
function stepBlasts(sim: Sim, w: World, edt: number, events: SimEvent[]): void {
  let k = 0;
  const due = w.due;
  due.length = 0;
  for (const b of w.blasts) {
    b.leftS -= edt;
    if (b.leftS <= EPS) due.push(b);
    else w.blasts[k++] = b;
  }
  w.blasts.length = k;
  for (const b of due) {
    const p = b.pos;
    w.feed.push({ t: 'blast', pos: [p[0], p[1], p[2]], value: b.radius });
    events.push({ t: 'effect', kind: 'explode', pos: [p[0], p[1], p[2]], radius: b.radius });
    const hr = b.floor ? b.radius : b.radius + PLAYER_RADIUS;
    if (capsuleD2(sim, p[0], p[1], p[2]) <= hr * hr) hitPlayer(sim, events, p, undefined, b.src ?? 'BLAST');
    if (b.damage <= 0) continue;
    for (const t of sim.targets) {
      if (!t.alive || (t.kind === 'dummy' && t.variant !== 'barrel')) continue;
      const rr = b.radius + t.radius;
      const dx = t.pos[0] - p[0];
      const dy = t.pos[1] - p[1];
      const dz = t.pos[2] - p[2];
      if (dx * dx + dy * dy + dz * dz <= rr * rr) dealDamage(sim, t, b.damage, events, true);
    }
  }
}

/** Floor hazards hurt a player standing on them; pickups age and are collected; low gravity lifts. */
function stepRoom(sim: Sim, w: World, events: SimEvent[]): void {
  const pl = sim.player;
  const p = pl.pos;
  if (w.hazards.length > 0) {
    w.spikesUp = sim.time % SPIKES_PERIOD_S >= SPIKES_PERIOD_S - SPIKES_UP_S - EPS;
    let onLava = false;
    if (p[1] < 0.1) {
      for (const h of w.hazards) {
        if (h.inert || (h.kind === 'spikes' && !w.spikesUp)) continue;
        if (p[0] >= h.min[0] && p[0] <= h.max[0] && p[2] >= h.min[1] && p[2] <= h.max[1]) {
          // One notice per stay (LAVA · MOVE): said when the player steps on, repeated at most every HAZARD_NOTICE_S.
          const notice = !(sim.time - (w.hazardNoticeAt[h.kind] ?? -Infinity) < HAZARD_NOTICE_S);
          if (h.kind === 'lava') {
            // Lava glows first: it burns once stood on for LAVA_STEP_GRACE_S, then at most every LAVA_EVERY_S.
            onLava = true;
            w.lavaStoodS += DT;
            if (notice) { w.hazardNoticeAt[h.kind] = sim.time; w.feed.push({ t: 'hazard', pos: [p[0], p[1], p[2]], kind: h.kind }); }
            if (w.lavaStoodS >= LAVA_STEP_GRACE_S - EPS && sim.time - w.lavaBurnAt >= LAVA_EVERY_S - EPS && hitPlayer(sim, events, undefined, undefined, causeOf(h.kind))) w.lavaBurnAt = sim.time;
          } else if (hitPlayer(sim, events, undefined, undefined, causeOf(h.kind)) && notice) {
            w.hazardNoticeAt[h.kind] = sim.time;
            w.feed.push({ t: 'hazard', pos: [p[0], p[1], p[2]], kind: h.kind });
          }
          break;
        }
      }
    }
    if (!onLava) w.lavaStoodS = 0;
  }
  if (w.drops.length > 0) {
    let k = 0;
    const magnet = active(sim, 'magnet');
    for (const d of w.drops) {
      d.ageS += DT;
      // Placed pickups wait for the player; dropped ones fade.
      if (d.ageS >= DROP_LIFE_S && !d.placed) continue;
      if (magnet) pullDrop(d, p);
      if (Math.hypot(d.pos[0] - p[0], d.pos[2] - p[2]) <= PICKUP_REACH && Math.abs(d.pos[1] - (p[1] + 0.5)) < 2 && !w.mods.harmless) {
        pickUp(sim, w, d, events);
        continue;
      }
      w.drops[k++] = d;
    }
    w.drops.length = k;
  }
  if (w.mods.lift > 0 && pl.airborne && pl.pips > 0) {
    pl.vel[1] += w.mods.lift * DT;
    events.push({ t: 'playerMove', pos: [p[0], p[1], p[2]], vel: [pl.vel[0], pl.vel[1], pl.vel[2]] });
  }
}

/** A magnet slides a pickup toward the player's chest within MAGNET_RADIUS. */
function pullDrop(d: Drop, p: Vec3): void {
  const dx = p[0] - d.pos[0];
  const dy = p[1] + 0.5 - d.pos[1];
  const dz = p[2] - d.pos[2];
  const l = Math.hypot(dx, dy, dz);
  if (l > MAGNET_RADIUS || l < 1e-6) return;
  const step = Math.min(l, MAGNET_SPEED * DT);
  d.pos[0] += (dx / l) * step; d.pos[1] += (dy / l) * step; d.pos[2] += (dz / l) * step;
}

/** The player takes drop `d` (applyPickup), with a `pickup` notice and event. */
function pickUp(sim: Sim, w: World, d: Drop, events: SimEvent[] | null): void {
  const value = applyPickup(sim, d.kind, events);
  w.feed.push({ t: 'pickup', pos: [d.pos[0], d.pos[1], d.pos[2]], kind: d.kind, value });
  events?.push({ t: 'pickup', kind: d.kind, pos: [d.pos[0], d.pos[1], d.pos[2]] });
}

/** True for a pickup whose effect is timed (banked at a fight's end instead of wasted). */
export function timedPickup(kind: DropKind): boolean {
  return kind !== 'pip' && kind !== 'nuke' && kind !== 'shield';
}

/**
 * What pickup `kind` does to the player and the room (see world.ts DropKind). Timed ones use the
 * shared buff table (buffs.ts), so a speed pickup and a speed boost from the gun stack by its rules.
 * Returns 1 when it did something (a heart at full health does nothing).
 */
export function applyPickup(sim: Sim, kind: DropKind, events: SimEvent[] | null): number {
  const pl = sim.player;
  switch (kind) {
    case 'pip':
      if (pl.pips > 0 && pl.pips < maxPips(sim)) { pl.pips++; return 1; }
      return 0;
    case 'shield': pl.shieldS = Math.max(pl.shieldS, PICKUP_LONG_S); return 1;
    case 'speed': buff(sim, 'speed', PICKUP_S, 1); return 1;
    case 'damage':
      sim.damageBoostS = Math.max(sim.damageBoostS, PICKUP_S);
      sim.damageBoostMult = Math.max(sim.damageBoostMult, 2);
      return 1;
    case 'rapid':
      sim.rateBoostS = Math.max(sim.rateBoostS, PICKUP_S);
      sim.rateBoostMult = Math.max(sim.rateBoostMult, 1.6);
      return 1;
    case 'ammo': buff(sim, 'infiniteAmmo', PICKUP_S, 1); sim.ammo = sim.magazine; return 1;
    case 'magnet': buff(sim, 'magnet', PICKUP_LONG_S, 1); return 1;
    case 'star': pl.invulnS = Math.max(pl.invulnS, STAR_S); return 1;
    case 'slow':
      sim.slowTimeS = Math.max(sim.slowTimeS, 4);
      if (sim.timeScale > 0.3) sim.timeScale = 0.3;
      return 1;
    case 'score': buff(sim, 'score', PICKUP_LONG_S, 1); return 1;
    case 'nuke':
      for (const t of sim.targets) {
        if (!t.alive || t.kind === 'dummy') continue;
        dealDamage(sim, t, t.kind === 'boss' || t.rank === 'miniboss' ? NUKE_BOSS_DAMAGE : NUKE_DAMAGE, events ?? [], true);
      }
      events?.push({ t: 'effect', kind: 'explode', pos: [pl.pos[0], pl.pos[1] + 1, pl.pos[2]], radius: 30 });
      return 1;
    case 'overcharge':
      sim.damageBoostS = Math.max(sim.damageBoostS, OVERCHARGE_S);
      sim.damageBoostMult = Math.max(sim.damageBoostMult, OVERCHARGE_DAMAGE);
      sim.rateBoostS = Math.max(sim.rateBoostS, OVERCHARGE_S);
      sim.rateBoostMult = Math.max(sim.rateBoostMult, OVERCHARGE_RATE);
      return 1;
  }
}

/**
 * True while a kill is still being dealt with: a dead enemy (or an unspent dead
 * barrel) still in sim.targets, whose drops, splits and blasts come on the next
 * step, or a blast still on its fuse. The run does not clear a room until false.
 */
export function deathsPending(sim: Sim): boolean {
  const w = worldOf(sim);
  if (w.blasts.length > 0) return true;
  for (const t of sim.targets) {
    if (t.alive) continue;
    if (t.kind !== 'dummy' || (t.variant === 'barrel' && !w.spent.has(t.id))) return true;
  }
  return false;
}

/**
 * The room is won: hostile orbs (and shells) and blasts still on a fuse go, and every
 * drop still on the floor is picked up, since the next room is a new sim. Returns the
 * number of drops taken.
 */
export function endFight(sim: Sim): number {
  const w = worldOf(sim);
  sim.orbs.length = 0;
  w.blasts.length = 0;
  let n = 0;
  // Hearts and shields now; timed pickups wait for the next fight (collected at the clear, they would run out unused).
  // Pickups the room placed on its ledges stay there: reaching them is the point.
  for (const d of w.drops) {
    if (d.placed) continue;
    // A heart left on the floor is not taken at the clear: the clear's own +1 is the room's heal (health never refills by itself).
    if (d.kind === 'pip') continue;
    n++;
    if (timedPickup(d.kind)) {
      perksOf(sim).banked.push(d.kind);
      w.feed.push({ t: 'pickup', pos: [d.pos[0], d.pos[1], d.pos[2]], kind: d.kind, value: 0 });
    } else pickUp(sim, w, d, null);
  }
  w.drops.length = 0;
  return n;
}

/**
 * Rebuilds the renderer's warnings from the state this step ends with. The array
 * and its objects are reused step to step (w.tellPool): read them within the step,
 * never keep one.
 */
function buildTelegraphs(sim: Sim, w: World): void {
  const out = w.telegraphs;
  out.length = 0;
  for (const s of w.spawns) tell(w, 'spawn', s.pos[0], 0, s.pos[2], s.units > 1 ? SWARM_RING + 0.5 : 1, s.leftS);
  for (const t of sim.targets) {
    if (!t.alive || t.kind === 'dummy' || !t.ai) continue;
    const ai = t.ai;
    const k = kindOf(t);
    const p = t.pos;
    if (ai.act === ACT_TELL) {
      if (k === 'chaser') tell(w, 'lunge', p[0], p[1], p[2], t.radius, ai.actS!, t.id);
      else if (k === 'charger') {
        const len = CHARGE_SPEED * CHARGE_MAX_S;
        tell(w, 'charge', p[0], p[1], p[2], t.radius, ai.actS!, t.id, p[0] + ai.actX! * len, p[1], p[2] + ai.actZ! * len);
      } else if (k === 'sniper') {
        tell(w, 'sniper', p[0], p[1], p[2], SNIPER_RADIUS, ai.actS!, t.id, ai.actX!, ai.actY!, ai.actZ!).locked = ai.actS! <= SNIPER_LOCK_S;
      }
    } else if (k === 'shooter' && ai.fireS <= SHOOTER_TELL_S && ai.fireS > 0 && t.status.charm === undefined && t.status.freeze === undefined) {
      // The shot's wind-up: a ring under the shooter the last SHOOTER_TELL_S before its orb leaves.
      tell(w, 'lunge', p[0], p[1], p[2], t.radius, ai.fireS, t.id);
    } else if (k === 'healer') {
      for (const o of sim.targets) {
        if (o === t || !healable(o) || o.hp >= o.maxHp) continue;
        if (Math.hypot(o.pos[0] - p[0], o.pos[2] - p[2]) > HEALER_RANGE) continue;
        tell(w, 'heal', p[0], p[1], p[2], 0.1, 0, t.id, o.pos[0], o.pos[1], o.pos[2]);
      }
    }
  }
  for (const o of sim.orbs) {
    if (!o.blast) continue;
    const g = o.gravity ?? 0;
    const y = o.pos[1] - o.radius;
    const vy = o.vel[1];
    // Time to reach the floor: y + vy·t − g·t²/2 = 0.
    const tl = g > 0 ? (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * y))) / g : 0;
    tell(w, 'bomb', o.pos[0] + o.vel[0] * tl, 0, o.pos[2] + o.vel[2] * tl, o.blast, tl);
  }
  for (const b of w.blasts) tell(w, 'fuse', b.pos[0], b.pos[1], b.pos[2], b.radius, b.leftS);
  // Lava underfoot glows before it burns: a pulsing ring at the player's feet while they stand on it.
  if (w.lavaStoodS > 0) { const p = sim.player.pos; tell(w, 'bomb', p[0], 0, p[2], 0.6, Math.max(0, LAVA_STEP_GRACE_S - w.lavaStoodS)); }
  if (w.bosses.size > 0) bossTelegraphs(sim, (k, x, y, z, r, s, tx, tz) => { tell(w, k, x, y, z, r, s, undefined, tx, tx === undefined ? undefined : 0.06, tz); });
}

/** Appends the next pooled telegraph to w.telegraphs, filled in (`to` only when tx is given), and returns it. */
function tell(
  w: World, kind: Telegraph['kind'], x: number, y: number, z: number, radius: number, leftS: number,
  source?: number, tx?: number, ty?: number, tz?: number,
): Telegraph {
  const out = w.telegraphs;
  const i = out.length;
  let g = w.tellPool[i];
  if (!g) {
    // Every field present from the start, so the objects keep one shape.
    g = { kind, pos: [0, 0, 0], to: undefined, radius: 0, leftS: 0, source: undefined, locked: undefined };
    w.tellPool.push(g);
    w.tellTo.push([0, 0, 0]);
  }
  g.kind = kind;
  g.pos[0] = x; g.pos[1] = y; g.pos[2] = z;
  g.radius = radius;
  g.leftS = leftS;
  g.source = source;
  if (tx === undefined) g.to = undefined;
  else { const to = w.tellTo[i]!; to[0] = tx; to[1] = ty!; to[2] = tz!; g.to = to; }
  g.locked = undefined;
  out.push(g);
  return g;
}
