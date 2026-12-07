// The handling floor: a start gun that fires slowly (a railgun's long charge, a musket's long reload, a
// three-round cannon) is raised so it pulls the trigger often enough to fight a room of act I's enemies, which
// die to one good hit each. Calibration prices a gun's damage a second on dummies that never die, so a slow gun
// with huge shots looks as strong as a pistol there and is far weaker against a crowd (most of each shot is
// overkill). The floor never lowers anything a gun is good at: the wind-up, the reload and the magazine move
// toward quicker handling, and the shot keeps most of its punch (its damage falls only by the square root of
// the pull gain, so the gun's damage a second goes up). Pure arithmetic.

import { CHARGE_MIN_S, LIMITS, type Recipe } from '../recipe/schema';
import { pullRate } from './budget';

/** Trigger pulls a second (reload included) a single-shot gun is raised to. */
export const PULL_FLOOR = 1.1;
/** A gun whose pull already hits several enemies (a spread of pellets, a blast) is raised to this. */
export const PULL_FLOOR_WIDE = 0.85;
/** The floor never shortens a reload below this, s. */
export const RELOAD_FLOOR_S = 0.8;
/** A blast at least this wide (m) makes a gun wide (PULL_FLOOR_WIDE). */
export const WIDE_BLAST_M = 2.5;

/** A spread of this many shots or more makes a gun wide. */
const WIDE_COUNT = 4;

/** True when one pull of `r` can hit several enemies (pellets, a blast where it lands). */
export function isWide(r: Recipe): boolean {
  if (r.emitter.count >= WIDE_COUNT) return true;
  return r.rules.some((x) => x.effect.kind === 'explode' && (x.trigger === 'onHit' || x.trigger === 'onExpire') && x.effect.radius >= WIDE_BLAST_M);
}

/** The pull rate `r` is raised to (melee and continuous weapons have none). */
export function pullFloor(r: Recipe): number {
  if (r.emitter.kind === 'melee' || r.emitter.kind === 'beam' || r.emitter.kind === 'stream') return 0;
  return isWide(r) ? PULL_FLOOR_WIDE : PULL_FLOOR;
}

/**
 * `r` with its handling raised to pullFloor (pullsFloor) and a slow single-shot gun's shot widened (shotFloor): the charge first (down to CHARGE_MIN_S), then the reload (down to
 * RELOAD_FLOOR_S, a one-round gun gets a second round), then the fire rate; damage a shot × √(old pulls / new).
 * `r` itself when it already pulls that often.
 */
export function handlingFloor(r: Recipe): Recipe {
  return shotFloor(pullsFloor(r));
}

/** A slow single-shot gun's shot is at least this wide (m): each of its few shots should land. */
export const SLOW_SHOT_SIZE = 0.3;
/** Under this many pulls a second, a single-shot gun is slow (SLOW_SHOT_SIZE). */
export const SLOW_PULLS = 2;

/** `r` with a slow single-shot gun's shot widened to SLOW_SHOT_SIZE. */
function shotFloor(r: Recipe): Recipe {
  const want = r.emitter.kind === 'charge' ? CHARGED_SHOT_SIZE : SLOW_SHOT_SIZE;
  if (pullFloor(r) <= 0 || isWide(r) || pullRate(r.emitter) >= SLOW_PULLS || r.projectile.size >= want) return r;
  return { ...r, projectile: { ...r.projectile, size: want } };
}
/** A charged shot (it fires when the charge fills, wherever the crosshair is) is wider still, m. */
export const CHARGED_SHOT_SIZE = 0.5;

function pullsFloor(r: Recipe): Recipe {
  const want = pullFloor(r);
  const p0 = pullRate(r.emitter);
  if (!(want > 0) || !(p0 > 0) || p0 >= want) return r;
  const e = { ...r.emitter };
  const now = () => pullRate(e);
  for (let i = 0; i < 40 && now() < want; i++) {
    if (e.kind === 'charge' && e.chargeS > CHARGE_MIN_S + 1e-6) { e.chargeS = Math.max(CHARGE_MIN_S, e.chargeS * 0.9); continue; }
    if (e.magazine < 2) { e.magazine = 2; continue; }
    if (e.reloadS > RELOAD_FLOOR_S + 1e-6) { e.reloadS = Math.max(RELOAD_FLOOR_S, e.reloadS * 0.9); continue; }
    if (e.rate < LIMITS.rate[1]) { e.rate = Math.min(LIMITS.rate[1], e.rate * 1.1); continue; }
    break;
  }
  const p1 = now();
  if (!(p1 > p0)) return r;
  return { ...r, emitter: e, projectile: { ...r.projectile, damage: r.projectile.damage * Math.sqrt(p0 / p1) } };
}

/** The tempo a gun is measured against for act I's rooms: a pistol's pulls a second, about. */
export const TEMPO_REF = 1.8;
/** A charge gun's pulls count this much toward its tempo. */
export const CHARGE_TEMPO = 0.6;
/** Act I never sends less than this share of a room's threat for a slow gun. */
export const GUN_THREAT_MIN = 0.55;

/**
 * The share of act I's threat a room sends for gun `r` (GUN_THREAT_MIN..1): the square root of tempo / TEMPO_REF,
 * where tempo is its pulls a second (twice for a gun whose pull hits several, a swing's rate for a blade). A
 * pistol, a smg or a shotgun meets the full room; a railgun, a bow or a musket fewer enemies, each still one hit.
 */
export function gunThreat(r: Recipe): number {
  const e = r.emitter;
  // A blade must walk into reach; a stream of fire reaches only a few metres: both meet a lighter room.
  // A charged shot commits before it flies (a miss costs a whole draw): its pulls count for less.
  const tempo = e.kind === 'melee' ? e.rate * 0.9 : e.kind === 'stream' ? TEMPO_REF * 0.6 : e.kind === 'beam' ? TEMPO_REF
    : pullRate(e) * (isWide(r) ? 2 : 1) * (e.kind === 'charge' ? CHARGE_TEMPO : 1);
  // A spray of light rounds (three hits or more for an act I chaser) needs the aim held on a moving body: a little lighter.
  const spray = e.kind !== 'melee' && r.projectile.damage * Math.max(1, Math.min(2, e.count)) * SPRAY_HITS <= ACT1_CHASER_HP ? SPRAY_THREAT : 1;
  return Math.max(GUN_THREAT_MIN, Math.min(1, Math.sqrt(tempo / TEMPO_REF)) * spray);
}
/** An act I chaser's hp (sim chaser 40 × act I's 0.85), and the hits at or past which a gun is a spray. */
export const ACT1_CHASER_HP = 34;
export const SPRAY_HITS = 3;
/** A spray gun's share of act I's threat. */
export const SPRAY_THREAT = 0.85;

/**
 * The classes that fell behind on the room-clear table (the judge's round: 36 start guns, a decent player): a thrown
 * shot arcs and misses at range, a stream reaches a few metres, a harpoon draws long, a blade walks into every fight
 * and few picks feed it later. Each is lifted after calibration by its CLASS_LIFT (a blade by MELEE_LIFT in acts II and
 * III), so the slowest class clears about as fast as the rest. Never lowers anything.
 */
export const CLASS_LIFT: Readonly<Partial<Record<string, { damage: number; speed?: number }>>> = {
  thrown: { damage: 1.3, speed: 1.25 }, harpoon: { damage: 1.3 },
  /** A plain thrown shot (a stone, a ball: no blast to forgive a miss). */
  rock: { damage: 1.6, speed: 1.3 },
};
/** A blade's damage by act (it walks up to every enemy, and few picks feed it). */
export const MELEE_LIFT: Readonly<Record<number, number>> = { 1: 1.1, 2: 1.4, 3: 1.5 };
/** A stream's (a flamethrower's: a few metres of reach) by act. */
export const STREAM_LIFT: Readonly<Record<number, number>> = { 1: 1.25, 2: 1.4, 3: 1.5 };

export function classLift(r: Recipe, act = 1): Recipe {
  const e = r.emitter;
  const rock = e.kind === 'thrown' && !r.rules.some((x) => x.effect.kind === 'explode');
  const lift = e.kind === 'melee' ? { damage: MELEE_LIFT[act] ?? 1 } : e.kind === 'stream' ? { damage: STREAM_LIFT[act] ?? 1 } : CLASS_LIFT[r.cls === 'harpoon' ? 'harpoon' : rock ? 'rock' : e.kind];
  if (!lift || (lift.damage <= 1 && (lift.speed ?? 1) <= 1)) return r;
  return { ...r, projectile: { ...r.projectile, damage: r.projectile.damage * lift.damage, speed: r.projectile.speed * (lift.speed ?? 1) } };
}
