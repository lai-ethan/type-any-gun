// The parts added from the mechanics sweep: phasing, accelerating and airdrop
// flights, and the emitter's desperation.
import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Flight, type Recipe, type Rule } from '../../src/recipe/schema';
import { DT, Sim, type SimConfig } from '../../src/sim/sim';
import { MAX_PIPS } from '../../src/sim/effect-handlers';
import { ACCEL_MAX, ACCEL_PER_S, AIRDROP_AHEAD, AIRDROP_HEIGHT, AIRDROP_SCATTER } from '../../src/sim/flight';
import type { FireInput, SimEvent, Vec3 } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const HOLD: FireInput = { held: true, pressed: false, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [], ...over };
}

function recipe(flight: Flight[], projectile: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}, rules: Rule[] = []): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, ...emitter }, projectile: { ...STARTER.projectile, ...projectile, flight }, rules });
}

function sim(r: Recipe, over: Partial<SimConfig> = {}): Sim {
  const s = new Sim(config(over));
  s.setRecipe(r);
  return s;
}

function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}

const fireOnce = (s: Sim, n: number): SimEvent[] => [...s.step(PRESS), ...run(s, IDLE, n)];
const hits = (ev: SimEvent[]) => ev.filter((e): e is Extract<SimEvent, { t: 'hit' }> => e.t === 'hit');
const speed = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

/** A wall 1 m thick across the aim, 5 m ahead. */
const WALL = { min: [-10, 0, -6] as Vec3, max: [10, 10, -5] as Vec3 };

describe('phasing', () => {
  it('passes through a wall that stops a straight shot, and hits the dummy behind it', () => {
    const straight = sim(recipe(['straight']), { solids: [WALL] });
    straight.addTarget({ kind: 'dummy', pos: [0, 1.6, -15] });
    expect(hits(fireOnce(straight, 60))).toHaveLength(0);

    const s = sim(recipe(['phasing']), { solids: [WALL] });
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -15] });
    expect(hits(fireOnce(s, 60))).toHaveLength(1);
  });

  it('is still stopped by the arena bounds', () => {
    const s = sim(recipe(['phasing'], { lifeS: 10 }), { bounds: { min: [-10, 0, -10], max: [10, 10, 10] }, solids: [WALL] });
    fireOnce(s, 60);
    expect(s.shots).toHaveLength(0);
  });
});

describe('accelerating', () => {
  it(`gains ${ACCEL_PER_S}× its launch speed per second, up to ${ACCEL_MAX}× it`, () => {
    const base = 10;
    const s = sim(recipe(['accelerating'], { speed: base, lifeS: 4 }));
    s.step(PRESS);
    run(s, IDLE, Math.round(0.5 / DT));
    const half = speed(s.shots[0]!.vel);
    expect(half).toBeGreaterThan(base * (1 + ACCEL_PER_S * 0.5) * 0.95);
    expect(half).toBeLessThan(base * (1 + ACCEL_PER_S * 0.5) * 1.05);
    run(s, IDLE, Math.round(1 / DT));
    expect(speed(s.shots[0]!.vel)).toBeCloseTo(ACCEL_MAX * base, 6);
  });

  it('reaches a far dummy sooner than the same shot without it', () => {
    const when = (flight: Flight[]): number => {
      const s = sim(recipe(flight, { speed: 15, lifeS: 4 }));
      s.addTarget({ kind: 'dummy', pos: [0, 1.6, -40] });
      s.step(PRESS);
      for (let i = 1; i < 300; i++) if (hits(s.step(IDLE)).length > 0) return i;
      return Infinity;
    };
    expect(when(['accelerating'])).toBeLessThan(when(['straight']));
    expect(when(['accelerating'])).toBeLessThan(Infinity);
  });
});

describe('airdrop', () => {
  it(`a gun's own shot falls from ${AIRDROP_HEIGHT} m onto the floor ${AIRDROP_AHEAD} m along the aim`, () => {
    const s = sim(recipe(['airdrop'], { lifeS: 3 }));
    s.step(PRESS);
    const shot = s.shots[0]!;
    expect(Math.abs(shot.pos[2] + AIRDROP_AHEAD)).toBeLessThanOrEqual(0.6); // from the muzzle, 0.5 m ahead of the eye
    expect(Math.abs(shot.pos[0])).toBeLessThan(0.5);
    expect(shot.pos[1]).toBeGreaterThan(AIRDROP_HEIGHT - 2); // after one step of falling
    expect(shot.vel[0]).toBe(0);
    expect(shot.vel[2]).toBe(0);
    expect(shot.vel[1]).toBeLessThan(0);
  });

  it('hits a dummy standing where it lands', () => {
    const s = sim(recipe(['airdrop'], { lifeS: 3, size: 0.4 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1, -AIRDROP_AHEAD] });
    expect(hits(fireOnce(s, 120))).toHaveLength(1);
  });

  it(`a spawned volley falls on a ring ${AIRDROP_SCATTER} m round the hit and can strike the target that was hit`, () => {
    const strike = recipe(['airdrop'], { lifeS: 3, size: 0.4, speed: 30 });
    const spawn: Rule = { trigger: 'onHit', effect: { kind: 'spawn', power: 0.5, radius: 0, durationS: 0, count: 3, child: strike }, everyS: 0 };
    const s = sim(recipe(['straight'], { lifeS: 2 }, {}, [spawn]));
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const ev = fireOnce(s, 120);
    const all = hits(ev).filter((h) => h.target === id);
    expect(all.length).toBeGreaterThanOrEqual(2); // the shot itself, then at least one strike
  });

  it('stays inside the bounds when it would land past a wall of the arena', () => {
    const s = sim(recipe(['airdrop'], { lifeS: 3 }), { bounds: { min: [-5, 0, -5], max: [5, 8, 5] } });
    s.step(PRESS);
    const p = s.shots[0]!.pos;
    expect(p[2]).toBeGreaterThanOrEqual(-5);
    expect(p[1]).toBeLessThanOrEqual(8);
  });
});

describe('desperation', () => {
  it('is 1 at full health and 1 + desperation at one pip', () => {
    const s = sim(recipe(['straight'], {}, { desperation: 0.6 }));
    expect(s.desperationFactor()).toBe(1);
    s.player.pips = 1;
    expect(s.desperationFactor()).toBeCloseTo(1.6, 12);
    s.player.pips = Math.ceil(MAX_PIPS / 2);
    expect(s.desperationFactor()).toBeGreaterThan(1);
    expect(s.desperationFactor()).toBeLessThan(1.6);
    expect(sim(recipe(['straight'])).desperationFactor()).toBe(1);
  });

  it('hits harder and fires faster when hurt', () => {
    const fire = (pips: number) => {
      const s = sim(recipe(['straight'], {}, { desperation: 1, magazine: 200 }));
      s.player.pips = pips;
      const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], hp: 1e6 });
      const ev = [...s.step(PRESS), ...run(s, HOLD, 120)];
      return { shots: ev.filter((e) => e.t === 'fire').length, hits: hits(ev).length, dmg: 1e6 - s.targets.find((t) => t.id === id)!.hp };
    };
    const full = fire(MAX_PIPS);
    const low = fire(1);
    expect(low.shots).toBeGreaterThan(full.shots * 1.6);
    expect(low.dmg / low.hits).toBeCloseTo(2 * (full.dmg / full.hits), 6);
  });
});
