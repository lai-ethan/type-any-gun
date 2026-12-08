// What each of the original 25 effect kinds does (the rest: extra-effects.ts) when a rule fires. effects.ts decides
// which rules run (dispatch, depth limits, the per-event budget) and steps the
// timed state; this module applies one effect at a time. p = effect.power (0-1).
//
// Targets: freeze, burn, shrink, charm and mark act on the event's target
// (`ctx.target`); with no living target they act on every living target within
// effect.radius of the event point. Areas (explode, pull, push, zone,
// gravityFlip) count a target as inside when its sphere reaches the radius
// (centre distance <= radius + target.radius).
//
// Every effect emits one `effect` event { kind, pos: event point, radius }
// first (radius 0 when it has none), so the renderer can draw it.
//
// Effect damage (explode, shock, burn, zone) is multiplied by the target's
// mark / shrink factor (`targetDamageTaken`), not by damageBoost (that is for
// shots). One-off damage (explode, shock) emits `hit`; ticks (burn, zone) do
// not. A kill emits `kill`; explode and shock kills also fire the recipe's
// onKill, burn and zone kills fire nothing.

import { LIMITS, type Effect, type EffectKind, type Recipe } from '../recipe/schema';
import { maxPips } from './buffs';
import { runExtraEffect } from './extra-effects';
import { igniteAt, runMatterEffect } from './matter';
import { FLIGHT_AIRDROP } from './flight';
import { EYE_HEIGHT, type Sim } from './sim';
import { tuneOf } from './world';
import { isEnemyTarget, type Shot, type ShotFx, type SimEvent, type Target, type TriggerCtx, type Vec3 } from './types';

export const EXPLODE_DAMAGE = 40;
export const FREEZE_BASE_S = 0.5;
export const FREEZE_PER_POWER_S = 2;
export const BURN_DPS = 5;
export const BURN_S = 3;
export const SHOCK_RANGE = 6;
export const SHOCK_CHAINS = 3;
/** A shock's count past SHOCK_CHAINS chains to more enemies ("chain lightning"), at most this many. */
export const SHOCK_CHAINS_MAX = 8;
export const SHOCK_DAMAGE_FRACTION = 0.5;
/** pull / push impulse at power 1, m/s. */
export const PUSH_SPEED = 12;
export const SHRINK_S = 4;
export const SHRINK_SCALE = 0.5;
export const SHRINK_DAMAGE_TAKEN = 1.5;
export const SLOW_TIME_SCALE = 0.3;
export const SLOW_TIME_PER_POWER_S = 2;
/** A ricochet jumps only to an enemy within this many metres of the shot. */
export const RICOCHET_RANGE = 15;
export const SPLIT_MIN = 2;
export const SPLIT_MAX = 5;
export const SPLIT_HALF_ANGLE_DEG = 15;
/** Split pieces share this multiple of the parent's damage. */
export const SPLIT_DAMAGE_TOTAL = 1.2;
export const MAX_PIPS = 5;
export const HEAL_COOLDOWN_S = 10;
/**
 * A gun's shield (a held shield's block, "shield on fire") blocks the next hit; once a hit breaks it, it
 * cannot be raised again for this long, so holding fire is a block every couple of seconds, not invulnerability.
 */
export const SHIELD_REARM_S = 2.5;
export const SHIELD_S = 5;
export const ZONE_DPS = 8;
export const MAX_ZONES = 24;
export const CHARM_PER_POWER_S = 4;
export const BOOST_S = 3;
export const RECOIL_JUMP_SPEED = 10;
/** leech: one pip per (this / power) damage dealt. */
export const LEECH_DAMAGE_PER_PIP = 500;
/** leech heals at most one pip in this many seconds. */
export const LEECH_COOLDOWN_S = 8;
export const MARK_BONUS = 0.5;
export const MARK_S = 5;
export const FLOAT_S = 3;
export const FLOAT_LIFT = 3;

const EPS = 1e-9;

/** Damage multiplier for a target from its statuses: mark (+bonus) and shrink (×1.5). */
export function targetDamageTaken(tg: Target): number {
  const st = tg.status;
  let m = 1;
  if (st.mark! > 0) m *= 1 + (tg.statusPower.mark ?? 0);
  if (st.shrink! > 0) m *= SHRINK_DAMAGE_TAKEN;
  return m;
}

/**
 * A boss takes full damage only up to a bucket that refills at maxHp / BOSS_MIN_FIGHT_S a second (holding at
 * most BOSS_CAP_BURST_S of it); damage past the bucket counts BOSS_OVERFLOW_TAKEN, and that overflow itself
 * comes from a second bucket at BOSS_OVERFLOW_SHARE of the rate. So a gun over the rate still kills a little
 * faster, but even a stacked one fights a boss for BOSS_MIN_FIGHT_S / (1 + BOSS_OVERFLOW_SHARE) or more, while a
 * plain gun (well under the rate) never meets the cap.
 */
export const BOSS_MIN_FIGHT_S = 45;
export const BOSS_CAP_BURST_S = 2;
export const BOSS_OVERFLOW_TAKEN = 0.05;
export const BOSS_OVERFLOW_SHARE = 0.4;

/** Damage `dmg` as a boss `tg` takes it at `time` (see BOSS_MIN_FIGHT_S); anything else takes it whole. */
export function bossCap(tg: Target, dmg: number, time: number): number {
  if (tg.kind !== 'boss' || !(dmg > 0) || !(tg.maxHp > 0)) return dmg;
  const rate = tg.maxHp / (tg.capFightS ?? BOSS_MIN_FIGHT_S);
  const dt = Math.max(0, time - (tg.capAt ?? time));
  const refill = (left: number | undefined, r: number): number => {
    const cap = r * BOSS_CAP_BURST_S;
    return left === undefined ? cap : Math.min(cap, left + r * dt);
  };
  const left = refill(tg.capLeft, rate);
  const overLeft = refill(tg.capOverLeft, rate * BOSS_OVERFLOW_SHARE);
  tg.capAt = time;
  const full = Math.min(dmg, left);
  const over = Math.min((dmg - full) * BOSS_OVERFLOW_TAKEN, overLeft);
  tg.capLeft = left - full;
  tg.capOverLeft = overLeft - over;
  return full + over;
}

/**
 * Deals effect damage `amount` (before the target's multiplier) to `tg`.
 * Emits `hit` when `hit` is true, and `kill` if it dies; a kill fires the
 * recipe's onKill when `recipe` and `ctx` are given. Returns the damage dealt.
 */
export function dealDamage(sim: Sim, tg: Target, amount: number, events: SimEvent[], hit: boolean, recipe?: Recipe, ctx?: TriggerCtx): number {
  const dmg = bossCap(tg, amount * targetDamageTaken(tg), sim.time);
  tg.hp -= dmg;
  if (hit) events.push({ t: 'hit', target: tg.id, pos: [tg.pos[0], tg.pos[1], tg.pos[2]], damage: dmg });
  if (tg.hp <= 0 && tg.alive) {
    tg.hp = 0;
    tg.alive = false;
    events.push({ t: 'kill', target: tg.id, pos: [tg.pos[0], tg.pos[1], tg.pos[2]] });
    if (recipe && ctx) sim.trigger(recipe, 'onKill', tg.pos, ctx.dir, ctx.depth, events, tg, ctx.shot, dmg);
  }
  return dmg;
}

/** Runs one effect of `recipe` for the event `ctx`. Depth and budget checks are the caller's (effects.ts). */
export function runEffect(sim: Sim, recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): void {
  // The run's effect power and radius (RunTune), applied at fire time: the recipe keeps its typed numbers.
  const tune = tuneOf(sim);
  if (tune.effectPowerMul !== 1 || tune.effectRadiusMul !== 1) e = { ...e, power: e.power * tune.effectPowerMul, radius: e.radius * tune.effectRadiusMul };
  const p = e.power;
  switch (e.kind) {
    case 'spawn': emit(events, e.kind, ctx.pos, 0); spawn(sim, recipe, e, ctx, events); return;
    case 'split': emit(events, e.kind, ctx.pos, 0); split(sim, recipe, e, ctx, events); return;
    case 'explode':
      emit(events, e.kind, ctx.pos, e.radius);
      explode(sim, recipe, p, e.radius, ctx, events);
      if (sim.patches.length > 0) igniteAt(sim, ctx.pos, e.radius, events);
      return;
    case 'shock': emit(events, e.kind, ctx.pos, SHOCK_RANGE); shock(sim, recipe, ctx, events, e.count); return;
    case 'pull':
      emit(events, e.kind, ctx.pos, e.radius);
      impulse(sim, ctx.pos, e.radius, -PUSH_SPEED * p);
      // A pull that is a thing (a black hole, a vortex) stays where it landed, drawn as itself, dragging enemies in.
      if (e.thing && e.durationS > 0) lastingPull(sim, e, ctx);
      return;
    case 'push': emit(events, e.kind, ctx.pos, e.radius); impulse(sim, ctx.pos, e.radius, PUSH_SPEED * p); return;
    case 'freeze': case 'burn': case 'shrink': case 'charm': case 'mark':
      emit(events, e.kind, ctx.pos, livingTarget(ctx) ? 0 : e.radius);
      targetStatus(sim, e, ctx);
      if (e.kind === 'burn' && sim.patches.length > 0) igniteAt(sim, ctx.pos, livingTarget(ctx) ? 0.5 : e.radius, events);
      return;
    case 'gravityFlip':
      emit(events, e.kind, ctx.pos, e.radius);
      for (const tg of sim.targets) if (tg.alive && inRange(ctx.pos, tg, e.radius)) setStatus(tg, 'gravityFlip', p);
      return;
    case 'zone': emit(events, e.kind, ctx.pos, e.radius); zone(sim, e, ctx); return;
    case 'swap': emit(events, e.kind, ctx.pos, 0); swap(sim, e, ctx, events); return;
    case 'teleport': emit(events, e.kind, ctx.pos, 0); teleport(sim, ctx, events); return;
    case 'recoilJump': emit(events, e.kind, ctx.pos, 0); recoilJump(sim, p, events); return;
    case 'grow': emit(events, e.kind, ctx.pos, 0); grow(ctx.shot, p); return;
    case 'ricochet': emit(events, e.kind, ctx.pos, 0); ricochet(sim, ctx, e.count); return;
    case 'slowTime':
      emit(events, e.kind, ctx.pos, 0);
      if (SLOW_TIME_PER_POWER_S * p > sim.slowTimeS) sim.slowTimeS = SLOW_TIME_PER_POWER_S * p;
      if (sim.slowTimeS > 0) sim.timeScale = SLOW_TIME_SCALE;
      return;
    case 'heal':
      emit(events, e.kind, ctx.pos, 0);
      if (sim.healCooldownS <= EPS && sim.player.pips < maxPips(sim)) {
        sim.player.pips++;
        sim.healCooldownS = HEAL_COOLDOWN_S;
      }
      return;
    case 'shield':
      emit(events, e.kind, ctx.pos, 0);
      if (sim.shieldRearmS <= EPS) sim.player.shieldS = Math.max(sim.player.shieldS, SHIELD_S);
      return;
    case 'damageBoost':
      emit(events, e.kind, ctx.pos, 0);
      sim.damageBoostMult = Math.max(sim.damageBoostS > 0 ? sim.damageBoostMult : 1, 1 + p);
      sim.damageBoostS = BOOST_S;
      return;
    case 'rateBoost':
      emit(events, e.kind, ctx.pos, 0);
      sim.rateBoostMult = Math.max(sim.rateBoostS > 0 ? sim.rateBoostMult : 1, 1 + p);
      sim.rateBoostS = BOOST_S;
      return;
    case 'leech':
      emit(events, e.kind, ctx.pos, 0);
      leech(sim, p, ctx.damage ?? 0);
      return;
    case 'confetti': emit(events, e.kind, ctx.pos, 0); return;
    default: if (!runExtraEffect(sim, recipe, e, ctx, events)) runMatterEffect(sim, recipe, e, ctx, events); return;
  }
}

function emit(events: SimEvent[], kind: EffectKind, pos: Vec3, radius: number): void {
  events.push({ t: 'effect', kind, pos: [pos[0], pos[1], pos[2]], radius });
}

function inRange(pos: Vec3, tg: Target, radius: number): boolean {
  const dx = tg.pos[0] - pos[0];
  const dy = tg.pos[1] - pos[1];
  const dz = tg.pos[2] - pos[2];
  const r = radius + tg.radius;
  return dx * dx + dy * dy + dz * dz <= r * r;
}

function livingTarget(ctx: TriggerCtx): Target | undefined {
  return ctx.target && ctx.target.alive ? ctx.target : undefined;
}

/** Unit direction of the event into `out`: ctx.dir normalized, or the player's aim if it is zero. */
function eventDir(sim: Sim, ctx: TriggerCtx, out: Vec3): Vec3 {
  const d = ctx.dir;
  const l = Math.hypot(d[0], d[1], d[2]);
  if (l < EPS) {
    const a = sim.player.aim;
    out[0] = a[0]; out[1] = a[1]; out[2] = a[2];
  } else {
    out[0] = d[0] / l; out[1] = d[1] / l; out[2] = d[2] / l;
  }
  return out;
}

function shotFx(s: Shot): ShotFx {
  if (s.fx === null) s.fx = { grow: 0, baseRadius: s.radius, hops: 0, keepOnce: false };
  return s.fx;
}

// ---------------------------------------------------------------- shots

/** `spawn` with no child: the parent's projectile at half size and half damage, with no rules. Cached per recipe. */
const halfCopies = new WeakMap<Recipe, Recipe>();
function halfCopy(r: Recipe): Recipe {
  let h = halfCopies.get(r);
  if (!h) {
    h = { ...r, projectile: { ...r.projectile, size: r.projectile.size / 2, damage: r.projectile.damage / 2 }, rules: [] };
    halfCopies.set(r, h);
  }
  return h;
}

/**
 * `count` copies of the child gun, each firing its emitter's `count` shots
 * within its `spreadDeg` around the event direction, at depth + 1. Each child
 * shot fires the child recipe's onFire. Children skip the target that was hit
 * (except airdrop children, which fall on it).
 */
function spawn(sim: Sim, recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): void {
  const child = e.child ?? halfCopy(recipe);
  const n = Math.min(LIMITS.maxLive, e.count * child.emitter.count);
  const depth = ctx.depth + 1;
  const hostile = ctx.shot ? ctx.shot.hostile : false;
  // Local vectors: the child's onFire may run another spawn before this loop ends.
  const base = eventDir(sim, ctx, [0, 0, 0]);
  const dir: Vec3 = [0, 0, 0];
  sim.makeRoom(n, events);
  for (let i = 0; i < n; i++) {
    sim.spreadDir(base, child.emitter.spreadDeg, dir);
    const s = sim.spawnShot(child, ctx.pos, dir, depth, hostile, events, i, n);
    // An airdrop child is the strike on the point: it may hit the target that was hit.
    if (ctx.target && !(s.flightFlags & FLIGHT_AIRDROP)) { s.hitIds.push(ctx.target.id); s.hitAt.push(sim.time); }
    sim.trigger(child, 'onFire', s.pos, dir, depth, events, undefined, s);
  }
}

/**
 * The event's projectile becomes `count` (2-5) pieces of the same recipe at
 * depth + 1, fanned evenly across ±15° (sideways) around the event direction,
 * each with 1.2 / count of its damage. The original shot is removed silently.
 * Pieces do not fire onFire and skip targets the original already hit.
 */
function split(sim: Sim, recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): void {
  const k = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, e.count));
  const src = ctx.shot;
  const damage = ((src ? src.damage : recipe.projectile.damage) * SPLIT_DAMAGE_TOTAL) / k;
  const hostile = src ? src.hostile : false;
  if (src) sim.removeShot(src);
  sim.makeRoom(k, events);
  const base = eventDir(sim, ctx, [0, 0, 0]);
  // Sideways axis: base × up, or x when the event points straight up or down.
  let sx = -base[2];
  let sz = base[0];
  const sl = Math.hypot(sx, sz);
  if (sl < 1e-6) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
  const dir: Vec3 = [0, 0, 0];
  for (let i = 0; i < k; i++) {
    const a = ((-SPLIT_HALF_ANGLE_DEG + (2 * SPLIT_HALF_ANGLE_DEG * i) / (k - 1)) * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    dir[0] = base[0] * c + sx * sn;
    dir[1] = base[1] * c;
    dir[2] = base[2] * c + sz * sn;
    const s = sim.spawnShot(recipe, ctx.pos, dir, ctx.depth + 1, hostile, events, i, k);
    s.damage = damage;
    if (src) {
      for (let j = 0; j < src.hitIds.length; j++) { s.hitIds.push(src.hitIds[j]!); s.hitAt.push(src.hitAt[j]!); }
    } else if (ctx.target) {
      s.hitIds.push(ctx.target.id); s.hitAt.push(sim.time);
    }
  }
}

/** The event's shot grows to (1 + p) × its size by the end of its life (effects.ts steps it). */
function grow(s: Shot | undefined, p: number): void {
  if (!s || s.dead) return;
  const fx = shotFx(s);
  if (p > fx.grow) fx.grow = p;
}

/**
 * Ricochet, enemy to enemy: the event's shot turns toward the nearest living enemy target (isEnemyTarget:
 * no barrels) it has not hit, within RICOCHET_RANGE m, leading it by where it will be when the shot gets
 * there, keeping its speed. A shot makes at most `hops` (the effect's count) of these. Raised by a target
 * hit, the shot also survives that hit (Sim.onShotHitTarget reads `keepOnce`). Nothing in range: it does
 * not turn (and flies on, or ends, as it would have).
 */
function ricochet(sim: Sim, ctx: TriggerCtx, hops: number): void {
  const s = ctx.shot;
  if (!s || s.dead) return;
  const fx = shotFx(s);
  if (fx.hops >= Math.max(1, hops)) return;
  let best: Target | null = null;
  let bestD2 = Infinity;
  const range = RICOCHET_RANGE;
  for (const tg of sim.targets) {
    if (!tg.alive || !isEnemyTarget(tg) || tg === ctx.target || s.hitIds.indexOf(tg.id) >= 0) continue;
    const dx = tg.pos[0] - s.pos[0];
    const dy = tg.pos[1] - s.pos[1];
    const dz = tg.pos[2] - s.pos[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    const r = range + tg.radius;
    if (d2 < bestD2 && d2 > EPS && d2 <= r * r) { bestD2 = d2; best = tg; }
  }
  if (!best) return;
  const v = s.vel;
  const speed = Math.hypot(v[0], v[1], v[2]) || s.recipe.projectile.speed;
  // Lead the target: where it will be when the shot arrives.
  const t = Math.sqrt(bestD2) / Math.max(1, speed);
  const ax = best.pos[0] + best.vel[0] * t - s.pos[0];
  const ay = best.pos[1] - s.pos[1];
  const az = best.pos[2] + best.vel[2] * t - s.pos[2];
  const d = Math.hypot(ax, ay, az) || 1;
  v[0] = (ax / d) * speed;
  v[1] = (ay / d) * speed;
  v[2] = (az / d) * speed;
  fx.hops++;
  if (ctx.target) fx.keepOnce = true;
}

// ---------------------------------------------------------------- damage

/** 40p to every living target within radius. */
function explode(sim: Sim, recipe: Recipe, p: number, radius: number, ctx: TriggerCtx, events: SimEvent[]): void {
  const dmg = EXPLODE_DAMAGE * p;
  const targets = sim.targets;
  for (let i = 0; i < targets.length; i++) {
    const tg = targets[i]!;
    if (tg.alive && inRange(ctx.pos, tg, radius)) dealDamage(sim, tg, dmg, events, true, recipe, ctx);
  }
}

/**
 * Lightning hops from the event point to the nearest living enemy target (no barrels) within 6 m
 * (centre to centre), then from there to the next, 3 hops, never the hit
 * target or one already struck. Each takes half the hit's damage (ctx.damage,
 * else the shot's or the projectile's damage).
 */
const shockSkip: number[] = [];
function shock(sim: Sim, recipe: Recipe, ctx: TriggerCtx, events: SimEvent[], count = 1): void {
  const dmg = SHOCK_DAMAGE_FRACTION * (ctx.damage ?? ctx.shot?.damage ?? recipe.projectile.damage);
  const hops = Math.min(SHOCK_CHAINS_MAX, Math.max(SHOCK_CHAINS, Math.round(count)));
  shockSkip.length = 0;
  if (ctx.target) shockSkip.push(ctx.target.id);
  let x = ctx.pos[0];
  let y = ctx.pos[1];
  let z = ctx.pos[2];
  for (let hop = 0; hop < hops; hop++) {
    let best: Target | null = null;
    let bestD2 = SHOCK_RANGE * SHOCK_RANGE;
    for (const tg of sim.targets) {
      if (!tg.alive || !isEnemyTarget(tg) || shockSkip.includes(tg.id)) continue;
      const dx = tg.pos[0] - x;
      const dy = tg.pos[1] - y;
      const dz = tg.pos[2] - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= bestD2) { bestD2 = d2; best = tg; }
    }
    if (!best) return;
    shockSkip.push(best.id);
    x = best.pos[0]; y = best.pos[1]; z = best.pos[2];
    dealDamage(sim, best, dmg, events, true, recipe, ctx);
  }
}

/** Adds `speed` m/s to living targets within radius, horizontally away from `pos` (negative pulls). */
function impulse(sim: Sim, pos: Vec3, radius: number, speed: number): void {
  for (const tg of sim.targets) {
    if (!tg.alive || !inRange(pos, tg, radius)) continue;
    const dx = tg.pos[0] - pos[0];
    const dz = tg.pos[2] - pos[2];
    const d = Math.hypot(dx, dz);
    if (d < EPS) continue;
    tg.vel[0] += (dx / d) * speed;
    tg.vel[2] += (dz / d) * speed;
  }
}

/** A damaging area of 8p/s for durationS; the oldest goes beyond MAX_ZONES. */
function zone(sim: Sim, e: Effect, ctx: TriggerCtx): void {
  if (e.durationS <= 0 || e.power <= 0) return;
  if (sim.zones.length >= MAX_ZONES) sim.zones.shift();
  sim.zones.push({ pos: [ctx.pos[0], ctx.pos[1], ctx.pos[2]], radius: e.radius, dps: ZONE_DPS * e.power, secondsLeft: e.durationS, ...(e.thing ? { thing: e.thing } : {}) });
}

/** A pull that lasts (Zone.pull): a harmless area where it landed that keeps dragging enemies toward its middle. */
export const LASTING_PULL_SPEED = 6;
function lastingPull(sim: Sim, e: Effect, ctx: TriggerCtx): void {
  if (sim.zones.length >= MAX_ZONES) sim.zones.shift();
  sim.zones.push({ pos: [ctx.pos[0], ctx.pos[1], ctx.pos[2]], radius: e.radius, dps: 0, secondsLeft: e.durationS, pull: LASTING_PULL_SPEED * e.power, ...(e.thing ? { thing: e.thing } : {}) });
}

/**
 * leech: credit damage × p / 500 pips (500 × the room's enemy hp scale: later acts' tougher enemies take more damage to
 * drain a pip); a whole pip heals, never above MAX_PIPS, at most one every LEECH_COOLDOWN_S (the judge's round: a
 * lifesteal card out-healed every hit an act II room dealt, so one card decided runs). Credit waits at one pip.
 */
function leech(sim: Sim, p: number, damage: number): void {
  sim.leechCredit = Math.min(1, sim.leechCredit + (damage * p) / (LEECH_DAMAGE_PER_PIP * Math.max(1, tuneOf(sim).enemyHpMul)));
  if (sim.leechCredit >= 1 - EPS && sim.leechCooldownS <= EPS && sim.player.pips < maxPips(sim)) {
    sim.leechCredit = 0;
    sim.player.pips++;
    sim.leechCooldownS = LEECH_COOLDOWN_S;
  }
}

// ---------------------------------------------------------------- statuses

/** freeze / burn / shrink / charm / mark on the event's living target, or on all living targets within radius. */
function targetStatus(sim: Sim, e: Effect, ctx: TriggerCtx): void {
  const t = livingTarget(ctx);
  if (t) { setStatus(t, e.kind, e.power); return; }
  for (const tg of sim.targets) if (tg.alive && inRange(ctx.pos, tg, e.radius)) setStatus(tg, e.kind, e.power);
}

/**
 * Starts or refreshes a status. Durations never shorten; strengths (burn dps,
 * mark bonus) keep the larger of the running and new value. shrink halves the
 * radius and gravityFlip (status `float`) lifts the target once, when they start;
 * effects.ts undoes both when they end.
 */
function setStatus(tg: Target, kind: EffectKind, p: number): void {
  const st = tg.status;
  const sp = tg.statusPower;
  switch (kind) {
    case 'freeze': {
      const s = FREEZE_BASE_S + FREEZE_PER_POWER_S * p;
      if (!(st.freeze! >= s)) st.freeze = s;
      tg.vel[0] = 0; tg.vel[1] = 0; tg.vel[2] = 0;
      return;
    }
    case 'burn': {
      if (p <= 0) return;
      const dps = BURN_DPS * p;
      sp.burn = st.burn! > 0 ? Math.max(sp.burn ?? 0, dps) : dps;
      st.burn = BURN_S;
      return;
    }
    case 'shrink':
      if (!(st.shrink! > 0)) tg.radius *= SHRINK_SCALE;
      st.shrink = SHRINK_S;
      return;
    case 'charm': {
      const s = CHARM_PER_POWER_S * p;
      if (s > 0 && !(st.charm! >= s)) st.charm = s;
      return;
    }
    case 'mark': {
      if (p <= 0) return;
      const bonus = MARK_BONUS * p;
      sp.mark = st.mark! > 0 ? Math.max(sp.mark ?? 0, bonus) : bonus;
      st.mark = MARK_S;
      return;
    }
    case 'gravityFlip':
      if (!(st.float! > 0)) { tg.pos[1] += FLOAT_LIFT; sp.float = FLOAT_LIFT; }
      st.float = FLOAT_S;
      return;
    default:
      return;
  }
}

// ---------------------------------------------------------------- player

function playerMove(sim: Sim, events: SimEvent[]): void {
  const p = sim.player;
  events.push({ t: 'playerMove', pos: [p.pos[0], p.pos[1], p.pos[2]], vel: [p.vel[0], p.vel[1], p.vel[2]] });
}

/**
 * The player and the event's living target (else the nearest living target
 * within radius; never a barrel) trade x and z; each keeps its own height.
 */
function swap(sim: Sim, e: Effect, ctx: TriggerCtx, events: SimEvent[]): void {
  let tg = livingTarget(ctx);
  if (!tg) {
    let bestD2 = Infinity;
    for (const t of sim.targets) {
      if (!t.alive || !isEnemyTarget(t) || !inRange(ctx.pos, t, e.radius)) continue;
      const dx = t.pos[0] - ctx.pos[0];
      const dy = t.pos[1] - ctx.pos[1];
      const dz = t.pos[2] - ctx.pos[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; tg = t; }
    }
  }
  if (!tg) return;
  const pp = sim.player.pos;
  const px = pp[0];
  const pz = pp[2];
  pp[0] = tg.pos[0]; pp[2] = tg.pos[2];
  tg.pos[0] = px; tg.pos[2] = pz;
  playerMove(sim, events);
}

/** Seconds between two teleports: a shotgun's pellets or a fast gun move the player once, not many times in a blink. */
const TELEPORT_GAP_S = 0.3;
const lastTeleport = new WeakMap<Sim, number>();

/** Whether the player's body, feet at (x, y, z), is inside the arena and clear of every solid and living enemy. */
function standable(sim: Sim, x: number, y: number, z: number): boolean {
  const bd = sim.cfg.bounds;
  if (x < bd.min[0] + 0.5 || x > bd.max[0] - 0.5 || z < bd.min[2] + 0.5 || z > bd.max[2] - 0.5) return false;
  for (const b of sim.cfg.solids) {
    if (x + 0.4 > b.min[0] && x - 0.4 < b.max[0] && z + 0.4 > b.min[2] && z - 0.4 < b.max[2] && y + 1.7 > b.min[1] && y + 0.05 < b.max[1]) return false;
  }
  for (const t of sim.targets) {
    if (!t.alive) continue;
    const r = t.radius + 0.6;
    if ((t.pos[0] - x) ** 2 + (t.pos[2] - z) ** 2 < r * r) return false;
  }
  return true;
}

/**
 * The player goes to the event point: the nearest free standing spot to it, stepping back along the shot's
 * path (never inside a wall, cover or an enemy, never outside the arena), standing still. A point with no
 * free spot within 6 m leaves the player where they are. At most one teleport every TELEPORT_GAP_S.
 */
function teleport(sim: Sim, ctx: TriggerCtx, events: SimEvent[]): void {
  const last = lastTeleport.get(sim);
  if (last !== undefined && sim.time >= last && sim.time - last < TELEPORT_GAP_S) return;
  const pl = sim.player;
  const pp = pl.pos;
  // Back toward where the shot came from: the shot's direction when it has one, else toward the player.
  let bx = -ctx.dir[0];
  let bz = -ctx.dir[2];
  let l = Math.hypot(bx, bz);
  if (l < 1e-6) { bx = pp[0] - ctx.pos[0]; bz = pp[2] - ctx.pos[2]; l = Math.hypot(bx, bz); }
  if (l < 1e-6) { bx = 0; bz = 1; l = 1; }
  bx /= l; bz /= l;
  const floor = sim.cfg.bounds.min[1];
  const high = Math.max(floor, ctx.pos[1] - EYE_HEIGHT);
  for (let s = 0; s <= 6 + 1e-9; s += 0.25) {
    const x = ctx.pos[0] + bx * s;
    const z = ctx.pos[2] + bz * s;
    // On the ground first; a point high up (a wall, the top of cover) is tried at its own height too.
    for (const y of high > floor + 0.3 ? [floor, high] : [floor]) {
      if (!standable(sim, x, y, z)) continue;
      pp[0] = x; pp[1] = y; pp[2] = z;
      pl.vel[0] = 0; pl.vel[1] = 0; pl.vel[2] = 0;
      lastTeleport.set(sim, sim.time);
      playerMove(sim, events);
      return;
    }
  }
}

/** The player's velocity becomes −aim × 10p. */
function recoilJump(sim: Sim, p: number, events: SimEvent[]): void {
  const pl = sim.player;
  const s = RECOIL_JUMP_SPEED * p;
  pl.vel[0] = -pl.aim[0] * s;
  pl.vel[1] = -pl.aim[1] * s;
  pl.vel[2] = -pl.aim[2] * s;
  playerMove(sim, events);
}
