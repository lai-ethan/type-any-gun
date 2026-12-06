import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { Sim, type SimConfig } from '../../src/sim/sim';
import { fireTrigger } from '../../src/sim/effects';
import {
  BOSS_CRIT_MULT, CRIT_MULT, ENEMY_KINDS, ENEMY_STATS, HEAD_ZONES, RANKS, critMultiplier, headHit, headZone, spawnEnemy, type SpawnKind,
} from '../../src/sim/enemies';
import type { FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 7, bounds: { min: [-40, 0, -40], max: [40, 30, 40] }, solids: [], ...over };
}

function sim(): Sim {
  const s = new Sim(config());
  s.player.pos = [0, 0, 30];
  return s;
}

/** A fast, thin, straight bullet doing `damage`. */
function bullet(damage = 10, over: Partial<Recipe['projectile']> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, spreadDeg: 0 },
    projectile: { ...STARTER.projectile, damage, speed: 120, size: 0.06, gravity: 0, lifeS: 2, flight: [], ...over },
    rules: [],
  });
}

/** Spawns `kind` at (x, z), facing +z (toward the player), frozen in place. */
function enemy(s: Sim, kind: SpawnKind, x = 0, z = 0, rank?: 'elite' | 'miniboss'): Target {
  const id = spawnEnemy(s, kind, [x, 0, z], 1, rank);
  const t = s.targets.find((q) => q.id === id)!;
  t.facing = [0, 0, 1];
  t.status.freeze = 1000;
  return t;
}

/** Fires a shot of `r` from `from` straight at `to`; steps until it hits or 60 steps pass. */
function shoot(s: Sim, r: Recipe, from: Vec3, to: Vec3): SimEvent[] {
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const l = Math.hypot(...d);
  s.spawnShot(r, from, [d[0] / l, d[1] / l, d[2] / l], 1, false);
  const out: SimEvent[] = [];
  for (let i = 0; i < 60; i++) {
    const ev = s.step(IDLE);
    out.push(...ev);
    if (ev.some((e) => e.t === 'hit' || e.t === 'blocked')) break;
  }
  return out;
}

const hits = (ev: SimEvent[]) => ev.filter((e): e is Extract<SimEvent, { t: 'hit' }> => e.t === 'hit');

function headOf(t: Target): { c: Vec3; r: number } {
  const c: Vec3 = [0, 0, 0];
  const r = headZone(t, c);
  return { c, r };
}

describe('weak points: the table', () => {
  it('every enemy kind has a head zone above its centre, and dummies have none', () => {
    for (const k of ENEMY_KINDS) {
      const z = HEAD_ZONES[k];
      expect(z.r).toBeGreaterThan(0);
      expect(z.up).toBeGreaterThan(0);
      // A centre shot on the level is not a crit for the bigger bodies: the zone's bottom is above the centre.
      if (k !== 'swarm' && k !== 'splitling') expect(z.up - z.r).toBeGreaterThan(0.1);
      // The head pokes out of the body sphere: a level shot from the front at head height meets it first.
      const R = ENEMY_STATS[k].radius;
      const surface = z.up < R ? Math.sqrt(R * R - z.up * z.up) : -Infinity;
      expect(z.fwd + z.r, k).toBeGreaterThan(surface);
    }
    const s = sim();
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1, 0] });
    const d = s.targets.find((t) => t.id === id)!;
    expect(headZone(d, [0, 0, 0])).toBe(0);
    expect(headHit(d, [0, 1, 0], 1)).toBe(false);
  });

  it('scales with rank (and the live radius) and turns with the facing', () => {
    const s = sim();
    const n = enemy(s, 'chaser', 0, 0);
    const e = enemy(s, 'chaser', 10, 0, 'elite');
    const hn = headOf(n);
    const he = headOf(e);
    expect(hn.r).toBeCloseTo(HEAD_ZONES.chaser.r, 9);
    expect(he.r).toBeCloseTo(HEAD_ZONES.chaser.r * RANKS.elite.radius, 9);
    expect(he.c[1] - e.pos[1]).toBeCloseTo(HEAD_ZONES.chaser.up * RANKS.elite.radius, 9);
    expect(hn.c[2] - n.pos[2]).toBeCloseTo(HEAD_ZONES.chaser.fwd, 9);
    n.facing = [1, 0, 0];
    const turned = headOf(n);
    expect(turned.c[0] - n.pos[0]).toBeCloseTo(HEAD_ZONES.chaser.fwd, 9);
    expect(turned.c[2] - n.pos[2]).toBeCloseTo(0, 9);
    n.radius *= 0.5; // shrink
    expect(headOf(n).r).toBeCloseTo(HEAD_ZONES.chaser.r * 0.5, 9);
    expect(ENEMY_STATS.chaser.radius).toBeGreaterThan(0);
  });

  it('bosses take ×1.5 on the weak point, everything else ×2', () => {
    expect(CRIT_MULT).toBe(2);
    expect(BOSS_CRIT_MULT).toBe(1.5);
    const s = sim();
    expect(critMultiplier(enemy(s, 'boss', 0, -10))).toBe(1.5);
    expect(critMultiplier(enemy(s, 'chaser', 5, 0))).toBe(2);
    expect(critMultiplier(enemy(s, 'shooter', -5, 0, 'miniboss'))).toBe(2);
  });
});

describe('weak points: shots', () => {
  it('a body hit deals plain damage; a head hit deals ×2 with crit: true (hit and kill)', () => {
    const s = sim();
    const t = enemy(s, 'chaser');
    const body = hits(shoot(s, bullet(10), [0, t.pos[1], 10], t.pos));
    expect(body).toHaveLength(1);
    expect(body[0]!.damage).toBeCloseTo(10, 9);
    expect(body[0]!.crit).toBeUndefined();
    const h = headOf(t);
    const head = hits(shoot(s, bullet(10), [h.c[0], h.c[1], 10], h.c));
    expect(head).toHaveLength(1);
    expect(head[0]!.damage).toBeCloseTo(20, 9);
    expect(head[0]!.crit).toBe(true);
    expect(t.hp).toBeCloseTo(40 - 30, 9);
    // The killing blow on the head: the kill carries crit too.
    const kill = shoot(s, bullet(10), [h.c[0], h.c[1], 10], h.c);
    const k = kill.find((e) => e.t === 'kill') as Extract<SimEvent, { t: 'kill' }> | undefined;
    expect(k?.crit).toBe(true);
  });

  it('the head is hit test-ed on its own: a shot over the body sphere but through the head still lands', () => {
    const s = sim();
    const t = enemy(s, 'shield');
    const h = headOf(t);
    // The shield's head stands well above its body sphere.
    expect(h.c[1] - h.r).toBeGreaterThan(t.pos[1] + t.radius - 0.1);
    const from: Vec3 = [h.c[0], h.c[1] + h.r * 0.5, 10];
    const ev = hits(shoot(s, bullet(10), from, [h.c[0], h.c[1] + h.r * 0.5, h.c[2]]));
    expect(ev).toHaveLength(1);
    expect(ev[0]!.crit).toBe(true);
  });

  it('a shield blocks body shots from the front but not head shots; from behind both land', () => {
    const s = sim();
    const t = enemy(s, 'shield');
    const front = shoot(s, bullet(10), [0, t.pos[1], 10], t.pos);
    expect(front.some((e) => e.t === 'blocked')).toBe(true);
    expect(hits(front)).toHaveLength(0);
    const h = headOf(t);
    const headFront = shoot(s, bullet(10), [h.c[0], h.c[1], 10], h.c);
    expect(headFront.some((e) => e.t === 'blocked')).toBe(false);
    expect(hits(headFront)[0]?.crit).toBe(true);
    expect(hits(headFront)[0]?.damage).toBeCloseTo(20, 9);
    const back = hits(shoot(s, bullet(10), [0, t.pos[1], -10], t.pos));
    expect(back).toHaveLength(1);
    expect(back[0]!.crit).toBeUndefined();
    const headBack = hits(shoot(s, bullet(10), [h.c[0], h.c[1], -10], h.c));
    expect(headBack[0]?.crit).toBe(true);
  });

  it('a boss head hit deals ×1.5', () => {
    const s = sim();
    const t = enemy(s, 'boss');
    const h = headOf(t);
    const ev = hits(shoot(s, bullet(10), [h.c[0], h.c[1], 12], h.c));
    expect(ev[0]!.crit).toBe(true);
    expect(ev[0]!.damage).toBeCloseTo(15, 9);
  });

  it('a level shot at the centre of every bigger enemy is not a crit', () => {
    for (const k of ENEMY_KINDS) {
      if (k === 'swarm' || k === 'splitling') continue;
      const s = sim();
      const t = enemy(s, k);
      const ev = hits(shoot(s, bullet(1), [0, t.pos[1], 15], t.pos));
      if (k === 'shield') continue; // blocked from the front
      expect(ev, k).toHaveLength(1);
      expect(ev[0]!.crit, k).toBeUndefined();
    }
  });

  it('dummies are never crit, wherever the shot lands', () => {
    const s = sim();
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.2, 0], radius: 0.6, hp: 1000 });
    const d = s.targets.find((t) => t.id === id)!;
    for (const y of [0.7, 1.2, 1.7]) {
      const ev = hits(shoot(s, bullet(10), [0, y, 10], [0, y, 0]));
      expect(ev).toHaveLength(1);
      expect(ev[0]!.crit).toBeUndefined();
      expect(ev[0]!.damage).toBeCloseTo(10, 9);
    }
    expect(d.hp).toBeCloseTo(970, 9);
  });

  it('orbiting and airdrop shots never crit', () => {
    for (const flight of [['orbiting'], ['airdrop']] as const) {
      const s = sim();
      const t = enemy(s, 'chaser');
      const h = headOf(t);
      // Start the shot right on the head: any contact there would be a crit if it could be.
      const r = bullet(10, { flight: [...flight] });
      const shot = s.spawnShot(r, [h.c[0], h.c[1], h.c[2] + 1], [0, 0, -1], 1, false);
      shot.pos = [h.c[0], h.c[1], h.c[2] + 1];
      shot.vel = [0, 0, -60];
      shot.flightFlags = flight[0] === 'orbiting' ? 4 : 256;
      const ev: SimEvent[] = [];
      for (let i = 0; i < 3; i++) ev.push(...s.step(IDLE));
      for (const e of hits(ev)) expect(e.crit).toBeUndefined();
    }
  });

  it('explosions and other effect damage never crit', () => {
    const s = sim();
    const t = enemy(s, 'chaser');
    const h = headOf(t);
    const events: SimEvent[] = [];
    const r = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'explode', power: 1, radius: 3 } }] } as Recipe);
    fireTrigger(s, r, 'onHit', { pos: [h.c[0], h.c[1], h.c[2]], dir: [0, 0, -1], depth: 1 }, events);
    const hs = hits(events);
    expect(hs.length).toBeGreaterThan(0);
    for (const e of hs) expect(e.crit).toBeUndefined();
    // Shock chains too.
    const ev2: SimEvent[] = [];
    enemy(s, 'chaser', 2, 0);
    const shock = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'shock', power: 1, radius: 0 } }] } as Recipe);
    fireTrigger(s, shock, 'onHit', { pos: [h.c[0], h.c[1], h.c[2]], dir: [0, 0, -1], depth: 1, target: t, damage: 40 }, ev2);
    for (const e of hits(ev2)) expect(e.crit).toBeUndefined();
  });

  it('the same shots give the same crits and damage on a replay (deterministic)', () => {
    const play = () => {
      const s = sim();
      const t = enemy(s, 'shooter');
      const h = headOf(t);
      const a = hits(shoot(s, bullet(7), [h.c[0], h.c[1] + 0.1, 10], h.c));
      const b = hits(shoot(s, bullet(7), [0, t.pos[1] - 0.2, 10], t.pos));
      return [...a, ...b].map((e) => `${e.damage}:${e.crit ?? false}`);
    };
    expect(play()).toEqual(play());
  });
});
