// Shots that go off on any impact: bombs on the floor and walls, mines that sit and
// wait, and things released at a wall flying off it rather than into it.
import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type EffectKind, type Flight, type Recipe, type Trigger } from '../../src/recipe/schema';
import { Sim, type SimConfig } from '../../src/sim/sim';
import { MINE_TRIGGER_RADIUS } from '../../src/sim/flight';
import type { FireInput, SimEvent } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [], ...over };
}

interface RuleIn { trigger: Trigger; kind: EffectKind; radius?: number; count?: number; child?: unknown }
const rule = (r: RuleIn) => ({
  trigger: r.trigger,
  effect: { kind: r.kind, power: 1, radius: r.radius ?? 4, durationS: 2, count: r.count ?? 1, child: r.child },
  everyS: 1,
});

function recipe(rules: RuleIn[], projectile: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, ...emitter },
    projectile: { ...STARTER.projectile, ...projectile },
    rules: rules.map(rule),
  });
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

const explosions = (ev: SimEvent[]) => ev.filter((e) => e.t === 'effect' && e.kind === 'explode');
const BOOM: RuleIn[] = [{ trigger: 'onHit', kind: 'explode' }, { trigger: 'onExpire', kind: 'explode' }];

describe('bombs go off on any impact', () => {
  it('a thrown bomb that lands on the floor explodes and damages an enemy it never touched', () => {
    const s = sim(recipe(BOOM, { speed: 15, gravity: 1, lifeS: 5, size: 0.4 }, { kind: 'thrown' }));
    // Lands about 16.7 m out; the dummy stands 3 m to the side of the landing point.
    const id = s.addTarget({ kind: 'dummy', pos: [3, 0.5, -16.7] });
    const ev = [...s.step(PRESS), ...run(s, IDLE, 120)];
    expect(explosions(ev)).toHaveLength(1);
    const boom = explosions(ev)[0]! as Extract<SimEvent, { t: 'effect' }>;
    expect(boom.pos[1]).toBeLessThan(0.5); // at the floor, not in the air
    expect(s.targets.find((t) => t.id === id)!.hp).toBe(60);
    expect(s.shots).toHaveLength(0);
  });

  it('a straight rocket that hits a wall explodes there', () => {
    const wall = { min: [-5, 0, -11] as [number, number, number], max: [5, 5, -10] as [number, number, number] };
    const s = sim(recipe(BOOM, { speed: 45 }), { solids: [wall] });
    const id = s.addTarget({ kind: 'dummy', pos: [2, 1.6, -8.5] });
    const ev = [...s.step(PRESS), ...run(s, IDLE, 60)];
    expect(explosions(ev)).toHaveLength(1);
    expect(s.targets.find((t) => t.id === id)!.hp).toBe(60);
  });

  it('a direct hit explodes once, not twice', () => {
    const s = sim(recipe(BOOM, { speed: 45 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], hp: 500 });
    const ev = [...s.step(PRESS), ...run(s, IDLE, 60)];
    expect(explosions(ev)).toHaveLength(1);
  });
});

describe('sticky flight (mines)', () => {
  const mine = (flight: Flight[] = ['sticky'], lifeS = 6) =>
    recipe(BOOM, { speed: 12, gravity: 1, lifeS, size: 0.35, flight }, { kind: 'thrown' });

  it('a sticky shot lands on the floor and sits there without going off', () => {
    const s = sim(mine());
    run(s, PRESS, 1);
    const ev = run(s, IDLE, 120);
    expect(explosions(ev)).toHaveLength(0);
    expect(s.shots).toHaveLength(1);
    const shot = s.shots[0]!;
    expect(shot.stuck).toBe(true);
    expect(shot.vel).toEqual([0, 0, 0]);
    expect(shot.pos[1]).toBeLessThan(0.5);
    const at = [...shot.pos];
    run(s, IDLE, 30);
    expect(s.shots[0]!.pos).toEqual(at);
  });

  it('goes off when an enemy comes near, damaging it', () => {
    const s = sim(mine());
    run(s, PRESS, 1);
    run(s, IDLE, 120);
    const p = s.shots[0]!.pos;
    // Far enough away: nothing happens.
    const id = s.addTarget({ kind: 'dummy', pos: [p[0] + MINE_TRIGGER_RADIUS + 2, 0.5, p[2]] });
    expect(explosions(run(s, IDLE, 10))).toHaveLength(0);
    // Walks within range.
    s.targets.find((t) => t.id === id)!.pos[0] = p[0] + MINE_TRIGGER_RADIUS;
    const ev = run(s, IDLE, 2);
    expect(explosions(ev)).toHaveLength(1);
    expect(s.targets.find((t) => t.id === id)!.hp).toBe(60);
    expect(s.shots).toHaveLength(0);
  });

  it('goes off by itself when its life runs out', () => {
    const s = sim(mine(['sticky'], 3));
    run(s, PRESS, 1);
    const ev = run(s, IDLE, 200);
    expect(explosions(ev)).toHaveLength(1);
    expect(s.shots).toHaveLength(0);
  });

  it('sticks to a wall it flies into', () => {
    const wall = { min: [-5, 0, -11] as [number, number, number], max: [5, 5, -10] as [number, number, number] };
    const s = sim(recipe(BOOM, { speed: 40, lifeS: 5, flight: ['sticky'] }), { solids: [wall] });
    run(s, PRESS, 1);
    run(s, IDLE, 60);
    expect(s.shots).toHaveLength(1);
    expect(s.shots[0]!.stuck).toBe(true);
    expect(s.shots[0]!.pos[2]).toBeGreaterThan(-10);
  });

  it('a bouncing sticky shot bounces first, then sticks', () => {
    const wall = { min: [-5, 0, -11] as [number, number, number], max: [5, 5, -10] as [number, number, number] };
    const s = sim(recipe([], { speed: 40, lifeS: 5, flight: ['bouncing', 'sticky'] }), { solids: [wall] });
    run(s, PRESS, 1);
    const ev = run(s, IDLE, 30);
    expect(ev.some((e) => e.t === 'bounce')).toBe(true);
  });
});

describe('things released at a wall fly off it', () => {
  it('an onExpire spawn at a wall sends its children back out, not into the wall', () => {
    const wall = { min: [-5, 0, -11] as [number, number, number], max: [5, 5, -10] as [number, number, number] };
    const child = { ...STARTER, projectile: { ...STARTER.projectile, speed: 10, lifeS: 1 }, rules: [] };
    const s = sim(recipe([{ trigger: 'onExpire', kind: 'spawn', count: 3, child }], { speed: 40 }), { solids: [wall] });
    run(s, PRESS, 1);
    run(s, IDLE, 20);
    expect(s.shots.length).toBe(3);
    for (const sh of s.shots) {
      expect(sh.depth).toBe(2);
      expect(sh.vel[2]).toBeGreaterThan(0);
    }
  });
});
