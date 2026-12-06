// Matter and creatures: what a THING does when it lands or touches (the concept engine's
// wishes, made real). effect-handlers.ts runEffect hands these kinds here:
//
//   knockDown  the target falls over (status `down`) for 0.6 + 1.4p s: no moving, no attacking; bosses stagger 0.3 s
//   glue       stacks (status `glue`, statusPower.glueN 1-3): speed × (1 − 0.5p) per stack; 3 stacks root it 1 s (`root`)
//   repelAura  a patch enemies flee out of and do not attack from (a gun-level rule's patch follows the player)
//   shatter    the shot breaks into `count` small, short-lived shards (depth + 1, like split)
//   puddle     a floor patch: enemies in it slow to (1 − 0.6p) and slide (`slip`); a fuel puddle ignites
//   gasCloud   swells from 0.5 m to radius in 0.4 s, drifts along the shot at 1 m/s (decaying), every 0.5 s
//              chokes (count 1: damage), routs (2: fear) or lulls (3: heavy slow) what is inside; a fuel cloud ignites
//   poison     damage over durationS (status `poison`), stacking to 3
//   blind      status `blind`: the enemy loses the player, wanders and does not attack
//   critter    the shot lands as a short-lived creature (3-5 s) that runs at the nearest enemy and bites
//   eat        heals the player a share of the damage dealt (a chomp)
//   slam       a ring on the floor: pushes everything in it out and stuns it briefly
// plus the flight 'sliding' (flight.ts calls knockDownTarget), the melee lunge (Sim.launch calls lunge)
// and ignition: fire (an explode or burn effect, or a shot carrying one) touching a fuel patch sets
// it off as an explosion of its radius that burns what it catches.
//
// Caps: MAX_PUDDLES, MAX_CLOUDS, MAX_REPELS patches and MAX_CRITTERS critters (the oldest of a
// kind goes first). Every effect emits its `effect` event first (effect-handlers.ts convention);
// `matter` events name what happened for the renderer and audio (string kinds below).
// Pure and deterministic: no randomness here at all.

import { parseModel } from '../recipe/model';
import type { Effect, Recipe } from '../recipe/schema';
import { maxPips } from './buffs';
import { BURN_DPS, BURN_S, EXPLODE_DAMAGE, PUSH_SPEED, dealDamage } from './effect-handlers';
import { floorAt } from './nav';
import { DT, EYE_HEIGHT, type Sim } from './sim';
import { isEnemyTarget, type SimEvent, type Target, type TriggerCtx, type Vec3 } from './types';

export type PatchKind = 'puddle' | 'cloud' | 'repel';
/** A lingering patch of matter. `status` (clouds): 1 choke, 2 flee, 3 sleep. */
export interface Patch {
  id: number; kind: PatchKind; pos: Vec3; vel: Vec3; radius: number; maxRadius: number; age: number; life: number;
  power: number; status: number; fuel: boolean; follow: boolean; color: string; tickS: number;
}
/** A short-lived creature a shot became. `model` is the shot's model descriptor ('' for none). */
export interface Critter { id: number; pos: Vec3; facing: Vec3; lifeS: number; power: number; model: string; color: string; biteS: number }

export const MAX_PUDDLES = 12;
export const MAX_CLOUDS = 10;
export const MAX_REPELS = 6;
export const MAX_CRITTERS = 6;

export const DOWN_S: readonly [number, number] = [0.6, 2];
export const STAGGER_S = 0.3;
export const GLUE_S = 3;
export const GLUE_STACKS = 3;
export const ROOT_S = 1;
export const SLIP_S = 0.3;
/** A slipping enemy keeps this share of its velocity when it turns. */
export const SLIP_KEEP = 0.7;
export const CLOUD_GROW_S = 0.4;
export const CLOUD_START_R = 0.5;
export const CLOUD_DRIFT = 1;
export const CLOUD_TICK_S = 0.5;
/** Choke damage per second at power 1. */
export const CHOKE_DPS = 10;
export const POISON_DPS = 4;
export const POISON_STACKS = 3;
export const CRITTER_S: readonly [number, number] = [3, 5];
export const CRITTER_SPEED = 8;
export const CRITTER_BITE: readonly [number, number] = [6, 16];
export const CRITTER_BITE_S = 0.5;
/** eat: pips healed per damage at power 1 (a share of the damage dealt). */
export const EAT_DAMAGE_PER_PIP = 80;
export const SLAM_STUN_S = 0.4;
export const SHARD_LIFE_S = 0.35;
export const SHARDS: readonly [number, number] = [2, 8];
/** Lunge: only enemies within this cone of the crosshair and this far are lunged at. */
export const LUNGE_CONE_DEG = 25;
export const LUNGE_RANGE_M = 6;
/** A puddle this close to a new one's point (× radius) is topped up instead (a stream's drops make one puddle). */
const MERGE_SHARE = 0.6;
const IGNITE_POWER = 0.7;

const EPS = 1e-9;
const lerp = ([a, b]: readonly [number, number], p: number): number => a + (b - a) * p;

interface MatterState { nextId: number; leech: number }
const states = new WeakMap<object, MatterState>();
function stateOf(sim: Sim): MatterState {
  let s = states.get(sim);
  if (!s) { s = { nextId: 1, leech: 0 }; states.set(sim, s); }
  return s;
}

function emit(events: SimEvent[], e: Effect, pos: Vec3, radius: number): void {
  events.push({ t: 'effect', kind: e.kind, pos: [pos[0], pos[1], pos[2]], radius });
}
function note(events: SimEvent[], kind: string, pos: Vec3, radius = 0, target?: number): void {
  const ev: SimEvent = { t: 'matter', kind, pos: [pos[0], pos[1], pos[2]], radius };
  if (target !== undefined) ev.target = target;
  events.push(ev);
}

/** Bosses and mini-bosses shrug these off (stagger only, half blind, no root). */
function big(t: Target): boolean {
  return t.kind === 'boss' || t.rank === 'miniboss';
}

/** The event's living target, or every living enemy within `radius` of the event point. */
function targetsOf(sim: Sim, ctx: TriggerCtx, radius: number): Target[] {
  if (ctx.target && ctx.target.alive) return [ctx.target];
  const out: Target[] = [];
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const r = radius + t.radius;
    if ((t.pos[0] - ctx.pos[0]) ** 2 + (t.pos[1] - ctx.pos[1]) ** 2 + (t.pos[2] - ctx.pos[2]) ** 2 <= r * r) out.push(t);
  }
  return out;
}

function floorUnder(sim: Sim, p: Vec3): number {
  return Math.max(sim.cfg.bounds.min[1], floorAt(sim.cfg.solids, p[0], p[2], 0.05, p[1]));
}

// ---------------------------------------------------------------- statuses

/** Knocks `t` over for 0.6 + 1.4p s (a boss staggers STAGGER_S). Emits matter 'knockDown'. */
export function knockDownTarget(_sim: Sim, t: Target, p: number, events: SimEvent[]): void {
  if (!t.alive) return;
  const s = big(t) ? STAGGER_S : lerp(DOWN_S, Math.min(1, Math.max(0, p)));
  if (!(t.status.down! >= s)) t.status.down = s;
  t.vel[0] = 0; t.vel[2] = 0;
  note(events, 'knockDown', t.pos, 0, t.id);
}

function glue(t: Target, p: number, events: SimEvent[]): void {
  const sp = t.statusPower;
  const n = Math.min(GLUE_STACKS, (t.status.glue! > 0 ? sp.glueN ?? 0 : 0) + 1);
  sp.glueN = n;
  sp.glue = Math.max(t.status.glue! > 0 ? sp.glue ?? 0 : 0, p);
  t.status.glue = GLUE_S;
  if (n >= GLUE_STACKS && !big(t)) {
    t.status.root = ROOT_S;
    sp.glueN = 0;
    note(events, 'root', t.pos, 0, t.id);
  }
}

/** Speed factor from matter statuses (enemies.ts statusSpeed): glue stacks and root. */
export function matterSpeed(t: Target): number {
  if (t.status.root! > 0) return 0;
  if (t.status.glue! > 0) return Math.pow(1 - 0.5 * Math.min(1, t.statusPower.glue ?? 0.5), t.statusPower.glueN ?? 1);
  return 1;
}

/** Counts matter statuses down (effects.ts stepTarget): down, glue, root, blind, slip; poison ticks its damage. */
export function stepMatterStatus(sim: Sim, t: Target, events: SimEvent[]): void {
  const st = t.status;
  const sp = t.statusPower;
  if (st.poison !== undefined) {
    if (t.alive) dealDamage(sim, t, (sp.poison ?? 0) * DT, events, false);
    if (tick(st, 'poison')) { delete sp.poison; delete sp.poisonN; }
  }
  if (st.down !== undefined && tick(st, 'down')) note(events, 'standUp', t.pos, 0, t.id);
  if (st.glue !== undefined && tick(st, 'glue')) { delete sp.glue; delete sp.glueN; }
  if (st.root !== undefined) tick(st, 'root');
  if (st.blind !== undefined) tick(st, 'blind');
  if (st.slip !== undefined) tick(st, 'slip');
}

function tick(st: Record<string, number>, name: string): boolean {
  const v = st[name]! - DT;
  if (v <= EPS) { delete st[name]; return true; }
  st[name] = v;
  return false;
}

// ---------------------------------------------------------------- effects

/** Runs one matter effect. Returns false for a kind it does not own. */
export function runMatterEffect(sim: Sim, recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): boolean {
  const p = e.power;
  switch (e.kind) {
    case 'knockDown':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) knockDownTarget(sim, t, p, events);
      return true;
    case 'glue':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) { glue(t, p, events); note(events, 'glue', t.pos, 0, t.id); }
      return true;
    case 'repelAura': {
      emit(events, e, ctx.pos, e.radius);
      // A gun-level rule (no shot, no target) keeps a patch around the player.
      const follow = !ctx.shot && !ctx.target;
      const at: Vec3 = follow ? [sim.player.pos[0], sim.player.pos[1] + 0.05, sim.player.pos[2]] : [ctx.pos[0], floorUnder(sim, ctx.pos) + 0.05, ctx.pos[2]];
      addPatch(sim, 'repel', at, e, recipe, follow, events);
      return true;
    }
    case 'shatter': emit(events, e, ctx.pos, 0); shatter(sim, recipe, e, ctx, events); return true;
    case 'puddle': {
      emit(events, e, ctx.pos, e.radius);
      const at: Vec3 = [ctx.pos[0], floorUnder(sim, ctx.pos) + 0.02, ctx.pos[2]];
      if (ctx.pos[1] - at[1] > 4) return true;
      addPatch(sim, 'puddle', at, e, recipe, false, events);
      return true;
    }
    case 'gasCloud': {
      emit(events, e, ctx.pos, e.radius);
      const c = addPatch(sim, 'cloud', [ctx.pos[0], Math.max(ctx.pos[1], floorUnder(sim, ctx.pos) + 0.8), ctx.pos[2]], e, recipe, false, events);
      if (c) {
        const d = ctx.dir;
        const l = Math.hypot(d[0], d[2]);
        if (l > EPS) { c.vel[0] = (d[0] / l) * CLOUD_DRIFT; c.vel[2] = (d[2] / l) * CLOUD_DRIFT; }
      }
      return true;
    }
    case 'poison':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) {
        if (p <= 0) break;
        const sp = t.statusPower;
        const n = Math.min(POISON_STACKS, (t.status.poison! > 0 ? sp.poisonN ?? 0 : 0) + 1);
        sp.poisonN = n;
        sp.poison = POISON_DPS * p * n;
        t.status.poison = Math.max(t.status.poison ?? 0, e.durationS > 0 ? e.durationS : 4);
      }
      return true;
    case 'blind':
      emit(events, e, ctx.pos, ctx.target ? 0 : e.radius);
      for (const t of targetsOf(sim, ctx, e.radius)) {
        const s = (e.durationS > 0 ? e.durationS : 2) * (big(t) ? 0.5 : 1);
        t.status.blind = Math.max(t.status.blind ?? 0, s);
        note(events, 'blind', t.pos, 0, t.id);
      }
      return true;
    case 'critter': emit(events, e, ctx.pos, 0); addCritter(sim, recipe, e, ctx, events); return true;
    case 'eat': {
      emit(events, e, ctx.pos, 0);
      const st = stateOf(sim);
      st.leech += ((ctx.damage ?? 0) * (0.5 + 0.5 * p)) / EAT_DAMAGE_PER_PIP;
      let healed = false;
      while (st.leech >= 1 - EPS) {
        st.leech -= 1;
        if (sim.player.pips < maxPips(sim)) { sim.player.pips++; healed = true; }
      }
      note(events, healed ? 'eatHeal' : 'chomp', ctx.pos, 0, ctx.target?.id);
      return true;
    }
    case 'slam': {
      const at: Vec3 = [ctx.pos[0], floorUnder(sim, ctx.pos), ctx.pos[2]];
      emit(events, e, ctx.pos, e.radius);
      note(events, 'slam', at, e.radius);
      for (const t of sim.targets) {
        if (!t.alive || !isEnemyTarget(t)) continue;
        const dx = t.pos[0] - at[0];
        const dz = t.pos[2] - at[2];
        const d = Math.hypot(dx, dz);
        if (d > e.radius + t.radius) continue;
        if (d > EPS) { t.vel[0] += (dx / d) * PUSH_SPEED * p; t.vel[2] += (dz / d) * PUSH_SPEED * p; }
        if (!big(t)) t.status.down = Math.max(t.status.down ?? 0, SLAM_STUN_S);
      }
      return true;
    }
    default:
      return false;
  }
}

function addPatch(sim: Sim, kind: PatchKind, at: Vec3, e: Effect, recipe: Recipe, follow: boolean, events: SimEvent[]): Patch | null {
  if (e.durationS <= 0 || e.radius <= 0) return null;
  const patches = sim.patches;
  if (follow) {
    const mine = patches.find((x) => x.kind === kind && x.follow);
    if (mine) { mine.life = Math.max(mine.life, mine.age + e.durationS); mine.radius = Math.max(mine.radius, e.radius); return mine; }
  }
  if (kind === 'puddle') {
    // A drop on a puddle tops it up: a stream makes one growing puddle, not hundreds.
    const near = patches.find((x) => x.kind === 'puddle' && Math.hypot(x.pos[0] - at[0], x.pos[2] - at[2]) < x.radius * MERGE_SHARE + 0.3 && Math.abs(x.pos[1] - at[1]) < 0.5);
    if (near) {
      near.life = Math.max(near.life, near.age + e.durationS);
      near.radius = Math.min(near.maxRadius, near.radius + 0.1);
      near.power = Math.max(near.power, e.power);
      if (e.fuel) near.fuel = true;
      return near;
    }
  }
  const cap = kind === 'puddle' ? MAX_PUDDLES : kind === 'cloud' ? MAX_CLOUDS : MAX_REPELS;
  let n = 0;
  for (const x of patches) if (x.kind === kind) n++;
  if (n >= cap) {
    const i = patches.findIndex((x) => x.kind === kind);
    const old = patches.splice(i, 1)[0]!;
    note(events, `${kind}Gone`, old.pos, old.radius);
  }
  const st = stateOf(sim);
  const patch: Patch = {
    id: st.nextId++, kind, pos: [at[0], at[1], at[2]], vel: [0, 0, 0],
    radius: kind === 'cloud' ? Math.min(CLOUD_START_R, e.radius) : e.radius,
    maxRadius: kind === 'puddle' ? e.radius * 1.5 : e.radius,
    age: 0, life: e.durationS, power: e.power, status: kind === 'cloud' ? Math.min(3, Math.max(1, Math.round(e.count))) : 0,
    fuel: e.fuel === 1, follow, color: matterColour(recipe), tickS: 0,
  };
  patches.push(patch);
  note(events, kind, patch.pos, e.radius);
  return patch;
}

/** The shot's projectile, as small short-lived shards (cached per recipe). */
const shardCopies = new WeakMap<Recipe, Recipe>();
function shardOf(r: Recipe): Recipe {
  let s = shardCopies.get(r);
  if (!s) {
    const pj = r.projectile;
    s = {
      ...r, rules: [],
      emitter: { ...r.emitter, kind: 'single', count: 1, spreadDeg: 0 },
      projectile: { ...pj, shape: 'shard', size: Math.max(0.05, pj.size * 0.35), damage: pj.damage * 0.25, lifeS: SHARD_LIFE_S,
        speed: Math.max(20, pj.speed * 0.6), gravity: 0.5, flight: ['straight'] },
    };
    shardCopies.set(r, s);
  }
  return s;
}

function shatter(sim: Sim, recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): void {
  const k = Math.round(Math.min(SHARDS[1], Math.max(SHARDS[0], e.count)));
  const src = ctx.shot;
  const hostile = src ? src.hostile : false;
  if (src) sim.removeShot(src);
  const child = shardOf(recipe);
  sim.makeRoom(k, events);
  const d = ctx.dir;
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  // Shards burst back and out from the point of impact.
  const base: Vec3 = [-d[0] / l, 0.4, -d[2] / l];
  const bl = Math.hypot(base[0], base[1], base[2]);
  base[0] /= bl; base[1] /= bl; base[2] /= bl;
  const dir: Vec3 = [0, 0, 0];
  for (let i = 0; i < k; i++) {
    sim.spreadDir(base, 140, dir);
    const s = sim.spawnShot(child, ctx.pos, dir, ctx.depth + 1, hostile, events, i, k);
    s.damage = (src ? src.damage : recipe.projectile.damage) * 0.25;
    if (ctx.target) { s.hitIds.push(ctx.target.id); s.hitAt.push(sim.time); }
  }
  note(events, 'shatter', ctx.pos, 1);
}

/** What a patch or creature is coloured: the payload's own first colour, else the gun's. */
function matterColour(recipe: Recipe): string {
  return parseModel(recipe.projectile.model)?.colours[0] ?? recipe.look.primary;
}

function addCritter(sim: Sim, recipe: Recipe, e: Effect, ctx: TriggerCtx, events: SimEvent[]): void {
  const list = sim.critters;
  if (list.length >= MAX_CRITTERS) {
    const old = list.shift()!;
    note(events, 'critterGone', old.pos);
  }
  const st = stateOf(sim);
  const pos: Vec3 = [ctx.pos[0], floorUnder(sim, ctx.pos) + 0.3, ctx.pos[2]];
  const life = Math.min(CRITTER_S[1], Math.max(CRITTER_S[0], e.durationS > 0 ? e.durationS : 4));
  list.push({ id: st.nextId++, pos, facing: [0, 0, 1], lifeS: life, power: e.power, model: recipe.projectile.model ?? '', color: matterColour(recipe), biteS: 0 });
  note(events, 'critter', pos);
}

// ---------------------------------------------------------------- per step

/** Patches and critters, once a step (effects.ts stepStatuses, after zones). */
export function stepMatter(sim: Sim, events: SimEvent[]): void {
  if (sim.patches.length > 0) stepPatches(sim, events);
  if (sim.critters.length > 0) stepCritters(sim, events);
}

function inside(p: Patch, t: Target): boolean {
  const dx = t.pos[0] - p.pos[0];
  const dz = t.pos[2] - p.pos[2];
  const r = p.radius + t.radius;
  if (dx * dx + dz * dz > r * r) return false;
  // Puddles and repel patches are on the floor; clouds are a ball.
  const dy = t.pos[1] - p.pos[1];
  return p.kind === 'cloud' ? Math.abs(dy) <= r + 1 : dy > -1 && dy < 3;
}

function stepPatches(sim: Sim, events: SimEvent[]): void {
  const patches = sim.patches;
  const pl = sim.player.pos;
  let w = 0;
  for (let i = 0; i < patches.length; i++) {
    const p = patches[i]!;
    p.age += DT;
    if (p.age >= p.life - EPS) { note(events, `${p.kind}Gone`, p.pos, p.radius); continue; }
    patches[w++] = p;
    if (p.follow) { p.pos[0] = pl[0]; p.pos[1] = pl[1] + 0.05; p.pos[2] = pl[2]; }
    if (p.kind === 'cloud') {
      p.radius = Math.min(p.maxRadius, CLOUD_START_R + (p.maxRadius - CLOUD_START_R) * Math.min(1, p.age / CLOUD_GROW_S));
      p.pos[0] += p.vel[0] * DT; p.pos[2] += p.vel[2] * DT;
      const k = Math.max(0, 1 - 0.8 * DT);
      p.vel[0] *= k; p.vel[2] *= k;
      p.tickS -= DT;
      if (p.tickS <= EPS) {
        p.tickS += CLOUD_TICK_S;
        for (const t of sim.targets) {
          if (!t.alive || !isEnemyTarget(t) || !inside(p, t)) continue;
          if (p.status === 1) dealDamage(sim, t, CHOKE_DPS * p.power * CLOUD_TICK_S, events, true);
          else if (p.status === 2) { if (!big(t)) t.status.fear = Math.max(t.status.fear ?? 0, 1.5); }
          else { t.status.slow = Math.max(t.status.slow ?? 0, 1); t.statusPower.slow = Math.max(t.statusPower.slow ?? 0, 1); }
        }
      }
    } else if (p.kind === 'puddle') {
      for (const t of sim.targets) {
        if (!t.alive || t.kind === 'dummy' || !inside(p, t)) continue;
        t.status.slow = Math.max(t.status.slow ?? 0, SLIP_S);
        t.statusPower.slow = Math.max(t.status.slow > SLIP_S ? t.statusPower.slow ?? 0 : 0, p.power);
        t.status.slip = Math.max(t.status.slip ?? 0, SLIP_S);
      }
    }
  }
  patches.length = w;
  // Fire touching fuel: a shot that burns or explodes, passing through a flammable patch.
  if (patches.some((p) => p.fuel)) {
    for (const s of sim.shots) {
      if (s.dead || s.hostile || !carriesFire(s.recipe)) continue;
      igniteAt(sim, s.pos, s.radius, events);
    }
  }
}

/** A recipe whose shots carry fire: it burns or explodes on hit. */
export function carriesFire(r: Recipe): boolean {
  for (const rule of r.rules) if ((rule.trigger === 'onHit' || rule.trigger === 'onExpire') && (rule.effect.kind === 'burn' || rule.effect.kind === 'explode')) return true;
  return false;
}

/**
 * Fire at `pos` (a burn or explosion of `radius`): every flammable patch it touches goes up as an
 * explosion of the patch's radius that burns what it catches; the blast can set off the next one.
 */
export function igniteAt(sim: Sim, pos: Vec3, radius: number, events: SimEvent[]): void {
  const queue: Vec3[] = [[pos[0], pos[1], pos[2]]];
  const radii = [radius];
  for (let q = 0; q < queue.length && q < 16; q++) {
    const at = queue[q]!;
    const rr = radii[q]!;
    for (let i = 0; i < sim.patches.length; i++) {
      const p = sim.patches[i]!;
      if (!p.fuel) continue;
      const dy = p.kind === 'cloud' ? at[1] - p.pos[1] : 0;
      if (Math.hypot(at[0] - p.pos[0], dy, at[2] - p.pos[2]) > p.radius + rr) continue;
      sim.patches.splice(i--, 1);
      const c: Vec3 = [p.pos[0], p.pos[1] + 0.5, p.pos[2]];
      events.push({ t: 'effect', kind: 'explode', pos: c, radius: p.radius });
      note(events, 'ignite', c, p.radius);
      for (const t of sim.targets) {
        if (!t.alive) continue;
        const r = p.radius + t.radius;
        if ((t.pos[0] - c[0]) ** 2 + (t.pos[2] - c[2]) ** 2 > r * r) continue;
        dealDamage(sim, t, EXPLODE_DAMAGE * IGNITE_POWER, events, true);
        if (t.alive) { t.status.burn = BURN_S; t.statusPower.burn = Math.max(t.statusPower.burn ?? 0, BURN_DPS * IGNITE_POWER); }
      }
      queue.push(c);
      radii.push(p.radius);
    }
  }
}

function stepCritters(sim: Sim, events: SimEvent[]): void {
  const list = sim.critters;
  let w = 0;
  for (const c of list) {
    c.lifeS -= DT;
    if (c.lifeS <= EPS) { note(events, 'critterGone', c.pos); continue; }
    list[w++] = c;
    c.biteS = Math.max(0, c.biteS - DT);
    let best: Target | null = null;
    let bestD2 = 30 * 30;
    for (const t of sim.targets) {
      if (!t.alive || !isEnemyTarget(t)) continue;
      const d2 = (t.pos[0] - c.pos[0]) ** 2 + (t.pos[2] - c.pos[2]) ** 2;
      if (d2 < bestD2) { bestD2 = d2; best = t; }
    }
    if (!best) continue;
    const dx = best.pos[0] - c.pos[0];
    const dz = best.pos[2] - c.pos[2];
    const d = Math.hypot(dx, dz);
    const reach = best.radius + 0.35;
    if (d > EPS) { c.facing[0] = dx / d; c.facing[2] = dz / d; }
    if (d > reach) {
      const s = Math.min(d - reach, CRITTER_SPEED * DT);
      c.pos[0] += (dx / d) * s; c.pos[2] += (dz / d) * s;
    } else if (c.biteS <= EPS) {
      c.biteS = CRITTER_BITE_S;
      dealDamage(sim, best, lerp(CRITTER_BITE, Math.min(1, c.power)), events, true);
      note(events, 'bite', c.pos, 0, best.id);
    }
    c.pos[1] = floorUnder(sim, c.pos) + 0.3;
  }
  list.length = w;
}

/**
 * The patch an enemy should flee out of (a repel patch, or a cloud that routs), or null.
 * enemies.ts steers it straight away from the returned centre and keeps it from attacking.
 */
export function repelFrom(sim: Sim, t: Target): Patch | null {
  if (big(t)) return null;
  for (const p of sim.patches) {
    if ((p.kind === 'repel' || (p.kind === 'cloud' && p.status === 2)) && inside(p, t)) return p;
  }
  return null;
}

/** Clears patches and critters (a new room). */
export function clearMatter(sim: Sim): void {
  sim.patches.length = 0;
  sim.critters.length = 0;
}

// ---------------------------------------------------------------- lunge

const lungeTo: Vec3 = [0, 0, 0];
/**
 * A melee lunge: the player dashes up to `m` metres toward the living enemy nearest the
 * crosshair within LUNGE_CONE_DEG and LUNGE_RANGE_M + m, stopping just short of it and of any
 * solid. Nothing to lunge at, no lunge. Returns true when the player moved.
 */
export function lunge(sim: Sim, m: number, events: SimEvent[]): boolean {
  const to: Vec3 = [0, 0, 0];
  if (!lungePlan(sim, m, to, events)) return false;
  const pl = sim.player;
  pl.pos[0] = to[0]; pl.pos[2] = to[2];
  events.push({ t: 'playerMove', pos: [to[0], pl.pos[1], to[2]], vel: [pl.vel[0], pl.vel[1], pl.vel[2]] });
  return true;
}

/**
 * Where a lunge of up to `m` metres would carry the player (the same rules as `lunge`), into `to`;
 * emits the 'lunge' matter note. False (and nothing emitted) when there is nothing to lunge at or
 * no room to move. Does not move the player.
 */
export function lungePlan(sim: Sim, m: number, to: Vec3, events: SimEvent[], reach = 0): boolean {
  if (m <= 0) return false;
  const pl = sim.player;
  const a = pl.aim;
  const eye: Vec3 = [pl.pos[0], pl.pos[1] + EYE_HEIGHT, pl.pos[2]];
  const cosMax = Math.cos((LUNGE_CONE_DEG * Math.PI) / 180);
  let best: Target | null = null;
  let bestCos = cosMax;
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const dx = t.pos[0] - eye[0];
    const dy = t.pos[1] - eye[1];
    const dz = t.pos[2] - eye[2];
    const d = Math.hypot(dx, dy, dz);
    if (d < EPS || d > LUNGE_RANGE_M + m) continue;
    const c = (dx * a[0] + dy * a[1] + dz * a[2]) / d;
    if (c > bestCos) { bestCos = c; best = t; }
  }
  if (!best) return false;
  const dx = best.pos[0] - pl.pos[0];
  const dz = best.pos[2] - pl.pos[2];
  const d = Math.hypot(dx, dz);
  // A swing with a reach (melee.ts) lunges only at what it cannot reach from here but can after the lunge,
  // and stops just inside that reach (a spear stays at spear's length); otherwise a metre short of the body.
  if (reach > 0 && (d - best.radius <= reach || d - best.radius - m > reach)) return false;
  const want = Math.min(m, d - best.radius - Math.max(1, reach * 0.75));
  if (want <= 0.05) return false;
  const ux = dx / d;
  const uz = dz / d;
  const bd = sim.cfg.bounds;
  let x = pl.pos[0];
  let z = pl.pos[2];
  for (let s = 0.25; s <= want + 1e-9; s += 0.25) {
    const nx = pl.pos[0] + ux * Math.min(s, want);
    const nz = pl.pos[2] + uz * Math.min(s, want);
    if (nx < bd.min[0] + 0.5 || nx > bd.max[0] - 0.5 || nz < bd.min[2] + 0.5 || nz > bd.max[2] - 0.5) break;
    let hit = false;
    for (const b of sim.cfg.solids) {
      if (nx + 0.4 > b.min[0] && nx - 0.4 < b.max[0] && nz + 0.4 > b.min[2] && nz - 0.4 < b.max[2]
        && pl.pos[1] + 1.7 > b.min[1] && pl.pos[1] + 0.3 < b.max[1]) { hit = true; break; }
    }
    if (hit) break;
    x = nx; z = nz;
  }
  if (x === pl.pos[0] && z === pl.pos[2]) return false;
  lungeTo[0] = x; lungeTo[1] = pl.pos[1]; lungeTo[2] = z;
  to[0] = x; to[1] = pl.pos[1]; to[2] = z;
  note(events, 'lunge', lungeTo, 0, best.id);
  return true;
}
