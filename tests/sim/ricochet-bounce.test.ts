// Wall bounce (Flight 'bouncing') and enemy-to-enemy ricochet (effect 'ricochet') are two different
// things. A bouncing shot reflects off walls, floor and cover (angle in = angle out) exactly the typed
// number of times (Projectile.bounces), never sticks in or tunnels through a corner, still damages
// after bouncing, and composes with onExpire/onBounce rules. A ricochet hops from the enemy it hits to
// the nearest other enemy in RICOCHET_RANGE, up to its count.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { Sim, type SimConfig } from '../../src/sim/sim';
import { MAX_BOUNCES } from '../../src/sim/flight';
import { RICOCHET_RANGE } from '../../src/sim/effect-handlers';
import type { FireInput, SimEvent, Vec3 } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function bouncy(bounces: number | undefined, rules: Recipe['rules'] = [], over: Partial<Recipe['projectile']> = {}): Recipe {
  return normalize({ ...STARTER, rules, projectile: { ...STARTER.projectile, speed: 30, lifeS: 6, gravity: 0, flight: ['bouncing'], ...(bounces === undefined ? {} : { bounces }), ...over } });
}

function sim(r: Recipe, over: Partial<SimConfig> = {}): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-40, 0, -40], max: [40, 20, 40] }, solids: [], ...over });
  s.setRecipe(r);
  s.player.pos = [0, 0, 0];
  s.player.aim = [0, 0, -1];
  return s;
}

function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...s.step(input));
  return out;
}

function ofType<T extends SimEvent['t']>(events: SimEvent[], t: T): Extract<SimEvent, { t: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { t: T }> => e.t === t);
}

const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };

/** Two facing walls 6 m apart: a shot fired along z between them bounces back and forth forever. */
const corridor = { solids: [{ min: [-5, 0, -9] as Vec3, max: [5, 10, -8] as Vec3 }, { min: [-5, 0, 3] as Vec3, max: [5, 10, 4] as Vec3 }] };

describe('wall bounce', () => {
  it('bounces exactly the typed number of times, then ends', () => {
    for (const n of [1, 2, 3, 5]) {
      const s = sim(bouncy(n), corridor);
      const ev = run(s, PRESS, 1).concat(run(s, IDLE, 300));
      expect(ofType(ev, 'bounce')).toHaveLength(n);
      expect(ofType(ev, 'bounce').map((b) => b.n)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
      expect(s.shots).toHaveLength(0);
    }
    // Untyped: the default.
    const d = sim(bouncy(undefined), corridor);
    expect(ofType(run(d, PRESS, 1).concat(run(d, IDLE, 300)), 'bounce')).toHaveLength(MAX_BOUNCES);
  });

  it('angle in equals angle out off a wall, off the floor and off cover', () => {
    // A wall at x = 6, hit at 45 degrees in plan.
    const w = sim(bouncy(3), { solids: [{ min: [6, 0, -20], max: [7, 10, 20] }] });
    w.player.aim = unit([1, 0, -1]);
    const ew = run(w, PRESS, 1).concat(run(w, IDLE, 40));
    expect(ofType(ew, 'bounce').length).toBeGreaterThanOrEqual(1);
    const sw = w.shots[0]!;
    const vw = unit(sw.vel);
    expect(vw[0]).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(vw[2]).toBeCloseTo(-Math.SQRT1_2, 6);
    // The floor, aimed down at 30 degrees: it comes up at 30 degrees.
    const f = sim(bouncy(3));
    f.player.aim = unit([0, -0.5, -Math.sqrt(3) / 2]);
    const ef = run(f, PRESS, 1).concat(run(f, IDLE, 20));
    expect(ofType(ef, 'bounce')).toHaveLength(1);
    const vf = unit(f.shots[0]!.vel);
    expect(vf[1]).toBeCloseTo(0.5, 6);
    expect(vf[2]).toBeCloseTo(-Math.sqrt(3) / 2, 6);
    // A low crate's top, from above.
    const c = sim(bouncy(3), { solids: [{ min: [-2, 0, -8], max: [2, 1, -4] }] });
    c.player.aim = unit([0, -0.1, -1]); // lands on its top about 6 m out
    const ec = run(c, PRESS, 1).concat(run(c, IDLE, 15));
    expect(ofType(ec, 'bounce')).toHaveLength(1);
    expect(ofType(ec, 'bounce')[0]!.pos[1]).toBeGreaterThan(0.95);
    expect(c.shots[0]!.vel[1]).toBeGreaterThan(0);
  });

  it('comes back out of an inside corner (two bounces), never stuck in it or through it', () => {
    const corner = { solids: [{ min: [5, 0, -20] as Vec3, max: [6, 10, 0] as Vec3 }, { min: [-20, 0, -11] as Vec3, max: [6, 10, -10] as Vec3 }] };
    const s = sim(bouncy(4), corner);
    s.player.aim = unit([0.5, 0, -1]);
    const ev = run(s, PRESS, 1).concat(run(s, IDLE, 50));
    expect(ofType(ev, 'bounce').length).toBeGreaterThanOrEqual(2);
    const sh = s.shots[0]!;
    // Out of the corner, heading back the way it came (both components reversed), inside the room.
    expect(sh.vel[0]).toBeLessThan(0);
    expect(sh.vel[2]).toBeGreaterThan(0);
    expect(sh.pos[0]).toBeLessThan(5);
    expect(sh.pos[2]).toBeGreaterThan(-10);
    expect(Math.hypot(sh.vel[0], sh.vel[1], sh.vel[2])).toBeCloseTo(30, 6);
  });

  it('a bounced shot still damages what it then hits', () => {
    const s = sim(bouncy(2), { solids: [{ min: [-5, 0, -9], max: [5, 10, -8] }] });
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, 2], hp: 100 });
    const ev = run(s, PRESS, 1).concat(run(s, IDLE, 60));
    expect(ofType(ev, 'bounce')).toHaveLength(1);
    const hit = ofType(ev, 'hit');
    expect(hit).toHaveLength(1);
    expect(hit[0]!.target).toBe(id);
    expect(s.targets[0]!.hp).toBeLessThan(100);
  });

  it('"bounces twice then explodes": two bounces, then one explosion where it ends', () => {
    const r = bouncy(2, [{ trigger: 'onExpire', effect: { kind: 'explode', power: 1, radius: 3, durationS: 1, count: 1 }, everyS: 1 }]);
    const s = sim(r, corridor);
    const ev = run(s, PRESS, 1).concat(run(s, IDLE, 200));
    expect(ofType(ev, 'bounce')).toHaveLength(2);
    const boom = ev.filter((e) => e.t === 'effect' && e.kind === 'explode');
    expect(boom).toHaveLength(1);
    // Where the third wall contact was: the far wall again.
    const at = (boom[0] as Extract<SimEvent, { t: 'effect' }>).pos;
    expect(at[2]).toBeLessThan(-7);
  });
});

describe('enemy-to-enemy ricochet', () => {
  const chain = (count: number): Recipe => normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'ricochet', power: 1, radius: 3, durationS: 1, count }, everyS: 1 }],
    projectile: { ...STARTER.projectile, speed: 40, lifeS: 3 } });

  it('hops to the nearest other enemy each time, up to its count, and not out of range', () => {
    const s = sim(chain(3));
    const first = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const far = s.addTarget({ kind: 'dummy', pos: [-9, 1.6, -10] });
    const near = s.addTarget({ kind: 'dummy', pos: [5, 1.6, -10] });
    const nextNear = s.addTarget({ kind: 'dummy', pos: [5, 1.6, -3] });
    const beyond = s.addTarget({ kind: 'dummy', pos: [5, 1.6, -3 + RICOCHET_RANGE + 8] });
    const ev = run(s, PRESS, 1).concat(run(s, IDLE, 120));
    const order = ofType(ev, 'hit').map((h) => h.target);
    expect(order.slice(0, 3)).toEqual([first, near, nextNear]);
    // Hop 3 goes to the far one (nearest left in range); the one out of range is never hit.
    expect(order).toContain(far);
    expect(order).not.toContain(beyond);
    expect(order).toHaveLength(4);
  });

  it('is not a wall bounce: a ricochet shot that meets a wall ends there', () => {
    const s = sim(chain(3), { solids: [{ min: [-5, 0, -9], max: [5, 10, -8] }] });
    const ev = run(s, PRESS, 1).concat(run(s, IDLE, 60));
    expect(ofType(ev, 'bounce')).toHaveLength(0);
    expect(s.shots).toHaveLength(0);
  });
});
