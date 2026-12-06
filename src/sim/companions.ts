// Companions: helpers a gun summons (summonDrone, summonPet, summonTurret, summonOrbs,
// summonDecoy). At most MAX_COMPANIONS live at once; a summon past that refreshes the
// oldest of the same kind (else replaces the oldest). Each lives `lifeS` seconds (effect
// durationS × LIFE_PER_DURATION; a rule that fires again refreshes it, so "always" keeps
// one for the whole room). Pure and deterministic: no randomness at all.
//
//   drone   hovers beside the player, shoots the nearest enemy within DRONE_RANGE every DRONE_EVERY_S
//   pet     runs at the nearest enemy and bites it (PET_DPS while touching)
//   turret  stays where it was placed, shoots like a drone, a bit faster
//   orbs    ORB_COUNT orbs circle the player: they destroy hostile orbs they touch and burn enemies
//   decoy   stands where it was placed: enemies chase and shoot it instead (enemies.ts focus)
//
// Companion shots are ordinary player shots (Sim.spawnShot, depth LIMITS.maxDepth, no rules),
// so they hit, crit and count like the gun's own. The renderer reads `companionsOf(sim)`.

import { LIMITS, STARTER, normalize, type EffectKind, type Recipe } from '../recipe/schema';
import { dealDamage } from './effect-handlers';
import { DT, EYE_HEIGHT, type Sim } from './sim';
import { isEnemyTarget, type SimEvent, type Target, type Vec3 } from './types';

export type CompanionKind = 'drone' | 'pet' | 'turret' | 'orbs' | 'decoy';
export interface Companion {
  id: number; kind: CompanionKind; pos: Vec3; lifeS: number; power: number;
  /** Seconds until it may shoot or bite again. */
  cooldown: number;
  /** orbs: angle of the first orb, radians. */
  angle: number;
}

export const MAX_COMPANIONS = 4;
export const LIFE_PER_DURATION = 3;
export const DRONE_RANGE = 18;
export const DRONE_EVERY_S = 0.7;
export const TURRET_EVERY_S = 0.5;
/** A companion shot's damage at power 0 and 1. */
export const COMPANION_DAMAGE: readonly [number, number] = [4, 14];
export const PET_SPEED = 9;
export const PET_DPS: readonly [number, number] = [10, 30];
export const ORB_COUNT = 3;
export const ORB_RADIUS_M = 1.6;
export const ORB_SPIN = 3;
export const ORB_HIT_M = 0.6;
export const ORB_DPS: readonly [number, number] = [8, 20];

const KIND_OF: Partial<Record<EffectKind, CompanionKind>> = {
  summonDrone: 'drone', summonPet: 'pet', summonTurret: 'turret', summonOrbs: 'orbs', summonDecoy: 'decoy',
};

interface CompanionState { list: Companion[]; nextId: number }
const states = new WeakMap<object, CompanionState>();

function stateOf(sim: Sim): CompanionState {
  let s = states.get(sim);
  if (!s) { s = { list: [], nextId: 1 }; states.set(sim, s); }
  return s;
}

/** The living companions (read-only for the renderer). */
export function companionsOf(sim: Sim): readonly Companion[] {
  return stateOf(sim).list;
}

/** A companion's shot: a small, fast, rule-less bullet. Cached by damage. */
const shotCache = new Map<number, Recipe>();
function companionShot(damage: number): Recipe {
  const key = Math.round(damage * 100) / 100;
  let r = shotCache.get(key);
  if (!r) {
    r = normalize({
      ...STARTER, rules: [],
      projectile: { ...STARTER.projectile, size: 0.1, speed: 70, lifeS: 0.6, damage: key },
      look: { ...STARTER.look, name: 'Companion', primary: '#7df9ff', secondary: '#ffffff' },
    });
    shotCache.set(key, r);
  }
  return r;
}

const lerp = ([a, b]: readonly [number, number], p: number): number => a + (b - a) * p;

/** Summons the companion of effect `kind` at `at` (turret, decoy) or by the player, for `durationS` × LIFE_PER_DURATION. */
export function summon(sim: Sim, kind: EffectKind, power: number, durationS: number, at: Vec3, events: SimEvent[]): void {
  const k = KIND_OF[kind];
  if (!k) return;
  const st = stateOf(sim);
  const life = Math.max(1, durationS) * LIFE_PER_DURATION;
  const p = sim.player.pos;
  const placed: Vec3 = k === 'turret' || k === 'decoy' ? [at[0], Math.max(sim.cfg.bounds.min[1] + 0.5, at[1] - 1), at[2]] : [p[0] + 1, p[1] + EYE_HEIGHT, p[2]];
  // A full roster: the same kind is refreshed (an "always" rule keeps one alive), else the oldest goes.
  if (st.list.length >= MAX_COMPANIONS) {
    const same = st.list.find((c) => c.kind === k);
    if (same) { same.lifeS = Math.max(same.lifeS, life); same.power = Math.max(same.power, power); return; }
    const old = st.list.shift()!;
    events.push({ t: 'companion', kind: old.kind, pos: [old.pos[0], old.pos[1], old.pos[2]], gone: true });
  } else if (k !== 'turret' && k !== 'decoy') {
    // Followers of one kind do not pile up from a rule firing every half second: refresh one instead.
    const same = st.list.filter((c) => c.kind === k);
    if (same.length > 0 && same.some((c) => c.lifeS > life * 0.5)) { for (const c of same) c.lifeS = Math.max(c.lifeS, life); return; }
  }
  st.list.push({ id: st.nextId++, kind: k, pos: placed, lifeS: life, power, cooldown: 0, angle: 0 });
  events.push({ t: 'companion', kind: k, pos: [placed[0], placed[1], placed[2]] });
}

/** The decoy enemies chase, if one stands (newest). */
export function decoyPoint(sim: Sim): Vec3 | null {
  const st = states.get(sim);
  if (!st) return null;
  for (let i = st.list.length - 1; i >= 0; i--) if (st.list[i]!.kind === 'decoy') return st.list[i]!.pos;
  return null;
}

function nearestEnemy(sim: Sim, from: Vec3, range: number): Target | null {
  let best: Target | null = null;
  let bestD2 = range * range;
  for (const t of sim.targets) {
    if (!t.alive || !isEnemyTarget(t)) continue;
    const d2 = (t.pos[0] - from[0]) ** 2 + (t.pos[1] - from[1]) ** 2 + (t.pos[2] - from[2]) ** 2;
    if (d2 < bestD2) { bestD2 = d2; best = t; }
  }
  return best;
}

function shootAt(sim: Sim, c: Companion, t: Target, events: SimEvent[]): void {
  const dx = t.pos[0] - c.pos[0];
  const dy = t.pos[1] - c.pos[1];
  const dz = t.pos[2] - c.pos[2];
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-6) return;
  sim.makeRoom(1, events);
  sim.spawnShot(companionShot(lerp(COMPANION_DAMAGE, c.power)), c.pos, [dx / l, dy / l, dz / l], LIMITS.maxDepth, false, events);
}

/** One step of every companion (Sim.stepCompanions, after statuses and before enemies). */
export function stepCompanions(sim: Sim, events: SimEvent[]): void {
  const st = states.get(sim);
  if (!st || st.list.length === 0) return;
  const p = sim.player.pos;
  let w = 0;
  for (const c of st.list) {
    c.lifeS -= DT;
    if (c.lifeS <= 1e-9) {
      events.push({ t: 'companion', kind: c.kind, pos: [c.pos[0], c.pos[1], c.pos[2]], gone: true });
      continue;
    }
    st.list[w++] = c;
    c.cooldown = Math.max(0, c.cooldown - DT);
    switch (c.kind) {
      case 'drone': {
        // Hovers at the player's right shoulder, easing toward it.
        const k = Math.min(1, 8 * DT);
        c.pos[0] += (p[0] + 1 - c.pos[0]) * k; c.pos[1] += (p[1] + EYE_HEIGHT + 0.6 - c.pos[1]) * k; c.pos[2] += (p[2] - c.pos[2]) * k;
        if (c.cooldown <= 0) { const t = nearestEnemy(sim, c.pos, DRONE_RANGE); if (t) { shootAt(sim, c, t, events); c.cooldown = DRONE_EVERY_S; } }
        break;
      }
      case 'turret':
        if (c.cooldown <= 0) { const t = nearestEnemy(sim, c.pos, DRONE_RANGE); if (t) { shootAt(sim, c, t, events); c.cooldown = TURRET_EVERY_S; } }
        break;
      case 'pet': {
        const t = nearestEnemy(sim, c.pos, 40);
        const gx = t ? t.pos[0] : p[0] + 1.5;
        const gz = t ? t.pos[2] : p[2] + 1.5;
        const dx = gx - c.pos[0];
        const dz = gz - c.pos[2];
        const d = Math.hypot(dx, dz);
        const reach = t ? t.radius + 0.5 : 0.5;
        if (d > reach) { const s = Math.min(d - reach, PET_SPEED * DT); c.pos[0] += (dx / d) * s; c.pos[2] += (dz / d) * s; }
        c.pos[1] = sim.cfg.bounds.min[1] + 0.4;
        if (t && d <= reach + 0.1) dealDamage(sim, t, lerp(PET_DPS, c.power) * DT, events, false);
        break;
      }
      case 'orbs': {
        c.angle += ORB_SPIN * DT;
        c.pos[0] = p[0]; c.pos[1] = p[1] + 1.2; c.pos[2] = p[2];
        for (let i = 0; i < ORB_COUNT; i++) {
          const a = c.angle + (i * Math.PI * 2) / ORB_COUNT;
          const ox = p[0] + Math.cos(a) * ORB_RADIUS_M;
          const oy = p[1] + 1.2;
          const oz = p[2] + Math.sin(a) * ORB_RADIUS_M;
          // Hostile orbs that touch an orb are destroyed.
          let k = 0;
          for (const o of sim.orbs) {
            const hit = (o.pos[0] - ox) ** 2 + (o.pos[1] - oy) ** 2 + (o.pos[2] - oz) ** 2 <= (ORB_HIT_M + o.radius) ** 2;
            if (!hit) sim.orbs[k++] = o;
          }
          sim.orbs.length = k;
          for (const t of sim.targets) {
            if (!t.alive || !isEnemyTarget(t)) continue;
            if ((t.pos[0] - ox) ** 2 + (t.pos[1] - oy) ** 2 + (t.pos[2] - oz) ** 2 <= (ORB_HIT_M + t.radius) ** 2) {
              dealDamage(sim, t, lerp(ORB_DPS, c.power) * DT, events, false);
            }
          }
        }
        break;
      }
      case 'decoy': break;
    }
  }
  st.list.length = w;
}

/** Every companion leaves (a new room). */
export function clearCompanions(sim: Sim): void {
  const st = states.get(sim);
  if (st) st.list.length = 0;
}
