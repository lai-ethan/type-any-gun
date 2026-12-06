// The effects beyond the shot: what a rule does to the player (speed, jumps, gravity, dash,
// ammo, health, defence, economy, movement tech), to enemies (drops, slow, dance, critters,
// fear, volatile corpses, contagion, launch, yank, bounty), to the world (low gravity, frozen
// time, reveal) and the companions it summons. effect-handlers.ts runEffect hands every kind
// it does not know to runExtraEffect. p = effect.power (0-1); durations are effect.durationS
// (or a kind's own) and every timed state goes through buffs.ts, which caps and stacks it.
// Each effect emits one `effect` event first (effect-handlers.ts convention), so nothing is
// invisible to the renderer even before it has a dedicated look.

import type { Effect, Recipe } from '../recipe/schema';
import {
  ARMOR_MAX, BONUS_PIPS_MAX, LIVES_MAX, RAMP_MAX, RAMP_STEP, buff, buffsOf, modsOf, perksOf,
} from './buffs';
import { summon } from './companions';
import { EYE_HEIGHT, type Sim } from './sim';
import { isEnemyTarget, type SimEvent, type Target, type TriggerCtx, type Vec3 } from './types';
import { PICKUP_KINDS, addDrop, worldOf } from './world';

/** Seconds a status from these effects lasts at power 0 and 1. */
export const DANCE_S: readonly [number, number] = [1.5, 3.5];
export const CRITTER_S: readonly [number, number] = [2, 5];
export const FEAR_S: readonly [number, number] = [1.5, 4];
export const BIG_S = 4;
export const BIG_SCALE = 1.5;
export const CRITTER_SCALE = 0.5;
export const VOLATILE_S = 10;
export const CONTAGIOUS_S = 10;
export const BOUNTY_S = 30;
/** launchEnemy: lift at power 0 and 1, metres, held this long (helpless). */
export const LAUNCH_LIFT: readonly [number, number] = [2, 5];
export const LAUNCH_S = 1.2;
/** yank: the target lands this far in front of the player. */
export const YANK_TO_M = 2.5;
/** invulnerable: seconds at power 0 and 1. */
export const INVULN_S: readonly [number, number] = [0.5, 2];
/** freezeTime: seconds at power 0 and 1 (buffs.ts caps it). */
export const FREEZE_TIME_S: readonly [number, number] = [1, 3];
/** rocketJump: launch speed at power 1, m/s. grapple: pull speed at power 1. blink: distance at power 0 and 1. */
export const ROCKET_JUMP_SPEED = 14;
export const GRAPPLE_SPEED = 20;
export const BLINK_M: readonly [number, number] = [4, 8];
/** A drop effect's chance to drop at power 0 and 1. */
export const DROP_CHANCE: readonly [number, number] = [0.25, 0.75];

const lerp = ([a, b]: readonly [number, number], p: number): number => a + (b - a) * p;

function emit(events: SimEvent[], e: Effect, pos: Vec3, radius: number): void {
  events.push({ t: 'effect', kind: e.kind, pos: [pos[0], pos[1], pos[2]], radius });
}

function playerMove(sim: Sim, events: SimEvent[]): void {
  const p = sim.player;
  events.push({ t: 'playerMove', pos: [p.pos[0], p.pos[1], p.pos[2]], vel: [p.vel[0], p.vel[1], p.vel[2]] });
}

/** The event's living enemy target, or every living enemy within `radius` of the event point. */
function targetsOf(sim: Sim, ctx: TriggerCtx, radius: number): Target[] {
  if (ctx.target && ctx.target.alive && ctx.target.kind !== 'dummy') return [ctx.target];
  if (ctx.target && ctx.target.alive) return [ctx.target];
  const out: Target[] = [];
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const r = radius + t.radius;
    if ((t.pos[0] - ctx.pos[0]) ** 2 + (t.pos[1] - ctx.pos[1]) ** 2 + (t.pos[2] - ctx.pos[2]) ** 2 <= r * r) out.push(t);
  }
  return out;
}

/** Bosses shrug off what would take them out of the fight (dance, critter, fear, launch, yank). */
function big(t: Target): boolean {
  return t.kind === 'boss' || t.rank === 'miniboss';
}

function status(t: Target, name: string, seconds: number, strength?: number): void {
  t.status[name] = Math.max(t.status[name] ?? 0, seconds);
  if (strength !== undefined) t.statusPower[name] = Math.max(t.statusPower[name] ?? 0, strength);
}

/** Runs one of the effects this module owns. Returns false for a kind it does not know. */
export function runExtraEffect(sim: Sim, _recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): boolean {
  const p = e.power;
  const d = e.durationS > 0 ? e.durationS : 2;
  const pl = sim.player;
  switch (e.kind) {
    // ── on the player
    case 'speedBoost': emit(events, e, ctx.pos, 0); buff(sim, 'speed', d, p); return true;
    case 'jumpBoost': emit(events, e, ctx.pos, 0); buff(sim, 'jump', d, p); return true;
    case 'lowGravitySelf': emit(events, e, ctx.pos, 0); buff(sim, 'lowGrav', d, p); return true;
    case 'glide': emit(events, e, ctx.pos, 0); buff(sim, 'glide', d, p); return true;
    case 'jetpack': emit(events, e, ctx.pos, 0); buff(sim, 'jetpack', d, p); return true;
    case 'dashBoost': emit(events, e, ctx.pos, 0); buff(sim, 'dash', d, p); return true;
    case 'reloadBoost':
      emit(events, e, ctx.pos, 0);
      buff(sim, 'reload', d, p);
      if (sim.reloadLeft > 0) sim.reloadLeft *= 1 - 0.5 * p;
      return true;
    case 'invisibility': emit(events, e, ctx.pos, 0); buff(sim, 'invis', d, p); return true;
    case 'growSelf': emit(events, e, ctx.pos, 0); buff(sim, 'grow', d, p); return true;
    case 'shrinkSelf': emit(events, e, ctx.pos, 0); buff(sim, 'shrink', d, p); return true;
    case 'magnet': emit(events, e, ctx.pos, 0); buff(sim, 'magnet', d, p); return true;
    case 'scoreMult': emit(events, e, ctx.pos, 0); buff(sim, 'score', d, p); return true;
    case 'thorns': emit(events, e, ctx.pos, 0); buff(sim, 'thorns', d, p); return true;
    case 'luck': emit(events, e, ctx.pos, 0); buff(sim, 'luck', d, p); return true;
    case 'dashReset': emit(events, e, ctx.pos, 0); modsOf(sim).dashResets++; return true;
    case 'ammoRefill': {
      emit(events, e, ctx.pos, 0);
      const mag = sim.recipe.emitter.magazine;
      sim.ammo = Math.min(mag, sim.ammo + Math.max(1, Math.round(p * mag)));
      // A refill that fills the magazine ends a reload in progress.
      if (sim.ammo >= mag && sim.reloadLeft > 0) sim.reloadLeft = 1e-6;
      return true;
    }
    case 'maxPipUp': {
      emit(events, e, ctx.pos, 0);
      const perks = perksOf(sim);
      if (perks.bonusPips < BONUS_PIPS_MAX) { perks.bonusPips++; if (pl.pips > 0) pl.pips++; }
      return true;
    }
    case 'extraLife': {
      emit(events, e, ctx.pos, 0);
      const perks = perksOf(sim);
      perks.lives = Math.min(LIVES_MAX, perks.lives + 1);
      return true;
    }
    case 'invulnerable': emit(events, e, ctx.pos, 0); pl.invulnS = Math.max(pl.invulnS, lerp(INVULN_S, p)); return true;
    case 'armor': {
      emit(events, e, ctx.pos, 0);
      const b = buffsOf(sim);
      b.armor = Math.min(ARMOR_MAX, b.armor + 1);
      return true;
    }
    case 'rampDamage': {
      emit(events, e, ctx.pos, 0);
      const perks = perksOf(sim);
      perks.ramp = Math.min(RAMP_MAX, perks.ramp * (1 + RAMP_STEP * p));
      return true;
    }
    case 'rocketJump': {
      emit(events, e, ctx.pos, 0);
      // A blast within radius of the player's middle throws them away from it (and up), unhurt.
      const cx = pl.pos[0];
      const cy = pl.pos[1] + 0.9;
      const cz = pl.pos[2];
      const dx = cx - ctx.pos[0];
      const dy = cy - ctx.pos[1];
      const dz = cz - ctx.pos[2];
      const l = Math.hypot(dx, dy, dz);
      if (l > e.radius + 0.5) return true;
      const s = ROCKET_JUMP_SPEED * (0.4 + 0.6 * p) * (1 - 0.5 * Math.min(1, l / (e.radius + 0.5)));
      const ux = l > 1e-6 ? dx / l : 0;
      const uz = l > 1e-6 ? dz / l : 0;
      pl.vel[0] += ux * s;
      pl.vel[1] = Math.max(pl.vel[1], 0) + s * 0.8;
      pl.vel[2] += uz * s;
      pl.airborne = true;
      playerMove(sim, events);
      return true;
    }
    case 'grapple': {
      emit(events, e, ctx.pos, 0);
      const dx = ctx.pos[0] - pl.pos[0];
      const dy = ctx.pos[1] - (pl.pos[1] + EYE_HEIGHT);
      const dz = ctx.pos[2] - pl.pos[2];
      const l = Math.hypot(dx, dy, dz);
      if (l < 1) return true;
      const s = GRAPPLE_SPEED * (0.5 + 0.5 * p);
      pl.vel[0] = (dx / l) * s;
      pl.vel[1] = Math.max(4, (dy / l) * s + 3);
      pl.vel[2] = (dz / l) * s;
      pl.airborne = true;
      playerMove(sim, events);
      return true;
    }
    case 'blink': {
      emit(events, e, ctx.pos, 0);
      blink(sim, lerp(BLINK_M, p));
      playerMove(sim, events);
      return true;
    }
    // ── enemies and the world
    case 'dropPickup': {
      emit(events, e, ctx.pos, 0);
      const w = worldOf(sim);
      if (w.rng.next() < lerp(DROP_CHANCE, p)) {
        const kind = PICKUP_KINDS[Math.min(PICKUP_KINDS.length, Math.max(1, e.count)) - 1]!;
        const at = ctx.target ? ctx.target.pos : ctx.pos;
        addDrop(w, kind, [at[0], 0.5, at[2]]);
      }
      return true;
    }
    case 'slowEnemies':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) status(t, 'slow', d, Math.max(0.3, p));
      return true;
    case 'stunDance':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) if (!big(t)) status(t, 'dance', lerp(DANCE_S, p));
      return true;
    case 'polymorph':
      emit(events, e, ctx.pos, 0);
      for (const t of targetsOf(sim, ctx, e.radius)) {
        if (big(t)) continue;
        if (!(t.status.critter! > 0)) t.radius *= CRITTER_SCALE;
        status(t, 'critter', lerp(CRITTER_S, p));
      }
      return true;
    case 'fear':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) if (!big(t)) status(t, 'fear', lerp(FEAR_S, p));
      return true;
    case 'enlarge':
      emit(events, e, ctx.pos, 0);
      for (const t of targetsOf(sim, ctx, e.radius)) {
        if (!(t.status.big! > 0)) t.radius *= BIG_SCALE;
        status(t, 'big', BIG_S);
      }
      return true;
    case 'corpseExplode':
      emit(events, e, ctx.pos, 0);
      for (const t of targetsOf(sim, ctx, e.radius)) { status(t, 'volatile', VOLATILE_S, e.radius); t.statusPower.volatileP = Math.max(t.statusPower.volatileP ?? 0, 0.5 + p); }
      return true;
    case 'chainOnDeath':
      emit(events, e, ctx.pos, 0);
      for (const t of targetsOf(sim, ctx, e.radius)) status(t, 'contagious', CONTAGIOUS_S);
      return true;
    case 'launchEnemy':
      emit(events, e, ctx.pos, 0);
      for (const t of targetsOf(sim, ctx, e.radius)) {
        if (big(t) || t.kind === 'dummy') continue;
        if (!(t.status.float! > 0)) { const lift = lerp(LAUNCH_LIFT, p); t.pos[1] += lift; t.statusPower.float = lift; }
        t.status.float = Math.max(t.status.float ?? 0, LAUNCH_S);
        // 'launch' drives the renderer's flailing pose (render/rigmotion.ts ENEMY_STATES 'launched').
        t.status.launch = Math.max(t.status.launch ?? 0, LAUNCH_S);
      }
      return true;
    case 'yank': {
      emit(events, e, ctx.pos, 0);
      const a = pl.aim;
      const al = Math.hypot(a[0], a[2]) || 1;
      for (const t of targetsOf(sim, ctx, e.radius)) {
        if (big(t) || t.kind === 'dummy') continue;
        t.pos[0] = pl.pos[0] + (a[0] / al) * YANK_TO_M;
        t.pos[2] = pl.pos[2] + (a[2] / al) * YANK_TO_M;
        t.vel[0] = 0; t.vel[2] = 0;
        status(t, 'freeze', 0.3);
      }
      return true;
    }
    case 'bounty': {
      emit(events, e, ctx.pos, 0);
      let t: Target | null = ctx.target && ctx.target.alive && ctx.target.kind !== 'dummy' ? ctx.target : null;
      if (!t) {
        let best = Infinity;
        for (const o of sim.targets) {
          if (!o.alive || o.kind === 'dummy' || o.status.bounty! > 0) continue;
          const d2 = (o.pos[0] - pl.pos[0]) ** 2 + (o.pos[2] - pl.pos[2]) ** 2;
          if (d2 < best) { best = d2; t = o; }
        }
      }
      if (t) status(t, 'bounty', BOUNTY_S);
      return true;
    }
    case 'gravityWorld': emit(events, e, ctx.pos, 0); buff(sim, 'gravityWorld', d, p); return true;
    case 'freezeTime': emit(events, e, ctx.pos, 0); buff(sim, 'freezeTime', lerp(FREEZE_TIME_S, p), p); return true;
    case 'reveal': emit(events, e, ctx.pos, 0); buff(sim, 'reveal', d, p); return true;
    // ── companions
    case 'summonDrone': case 'summonPet': case 'summonTurret': case 'summonOrbs': case 'summonDecoy':
      emit(events, e, ctx.pos, 0);
      for (let i = 0; i < Math.max(1, Math.min(4, e.count)); i++) summon(sim, e.kind, p, e.durationS, ctx.pos, events);
      return true;
    default:
      return false;
  }
}

/**
 * Moves the player up to `m` metres along the aim, horizontally, stopping short of any solid
 * and inside the bounds (checked every 0.25 m at knee and head height).
 */
function blink(sim: Sim, m: number): void {
  const pl = sim.player;
  const a = pl.aim;
  const l = Math.hypot(a[0], a[2]);
  if (l < 1e-6) return;
  const ux = a[0] / l;
  const uz = a[2] / l;
  const bd = sim.cfg.bounds;
  let x = pl.pos[0];
  let z = pl.pos[2];
  for (let s = 0.25; s <= m + 1e-9; s += 0.25) {
    const nx = pl.pos[0] + ux * s;
    const nz = pl.pos[2] + uz * s;
    if (nx < bd.min[0] + 0.5 || nx > bd.max[0] - 0.5 || nz < bd.min[2] + 0.5 || nz > bd.max[2] - 0.5) break;
    let hit = false;
    for (const b of sim.cfg.solids) {
      if (nx + 0.4 > b.min[0] && nx - 0.4 < b.max[0] && nz + 0.4 > b.min[2] && nz - 0.4 < b.max[2]
        && pl.pos[1] + 1.7 > b.min[1] && pl.pos[1] + 0.3 < b.max[1]) { hit = true; break; }
    }
    if (hit) break;
    x = nx; z = nz;
  }
  pl.pos[0] = x;
  pl.pos[2] = z;

}
