import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Flight, type Recipe } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, GRAVITY, Sim, type SimConfig } from '../../src/sim/sim';
import { BOOMERANG_HOME_LIFE, HOMING_TURN_DEG_PER_S, MAX_BOUNCES, PLAYER_HOMING_CONE_DEG, PLAYER_HOMING_RANGE, PLAYER_HOMING_TURN_DEG_PER_S, ORBIT_BELOW_EYE, ORBIT_RADIUS, PIERCE_MAX, orbitRate } from '../../src/sim/flight';
import type { FireInput, SimEvent, Vec3 } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const HOLD: FireInput = { held: true, pressed: false, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [], ...over };
}

function recipe(flight: Flight[], projectile: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, ...emitter },
    projectile: { ...STARTER.projectile, ...projectile, flight },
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

/** Fires one volley, then idles `n` steps; returns all events. */
function fireOnce(s: Sim, n: number): SimEvent[] {
  return [...s.step(PRESS), ...run(s, IDLE, n)];
}

function ofType<T extends SimEvent['t']>(events: SimEvent[], t: T): Extract<SimEvent, { t: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { t: T }> => e.t === t);
}

const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function angle(a: Vec3, b: Vec3): number {
  const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b));
  return Math.acos(Math.min(1, Math.max(-1, c)));
}
function eye(s: Sim): Vec3 {
  return [s.player.pos[0], s.player.pos[1] + EYE_HEIGHT, s.player.pos[2]];
}
/** The centre of the orbit: under the eye by ORBIT_BELOW_EYE (chest high). */
function ring(s: Sim): Vec3 {
  return [s.player.pos[0], s.player.pos[1] + EYE_HEIGHT - ORBIT_BELOW_EYE, s.player.pos[2]];
}
function allFinite(s: Sim): boolean {
  return s.shots.every((sh) => [...sh.pos, ...sh.vel].every(Number.isFinite));
}

const HOMING_TURN_RAD_PER_STEP = (Math.PI / 180) * 0.75; // the player's 45°/s at 60 steps/s

describe('homing', () => {
  it('homing bends toward an off-axis dummy and hits it', () => {
    const target: Vec3 = [0.9, 1.6, -7.5]; // about 7 degrees off the aim, within 8 m
    const straight = sim(recipe(['straight']));
    straight.addTarget({ kind: 'dummy', pos: target });
    expect(ofType(fireOnce(straight, 60), 'hit')).toHaveLength(0);

    const s = sim(recipe(['homing']));
    const id = s.addTarget({ kind: 'dummy', pos: target });
    const ev = fireOnce(s, 60);
    const hits = ofType(ev, 'hit');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.target).toBe(id);
    expect(s.targets[0]!.hp).toBe(88);
    expect(s.shots).toHaveLength(0);
  });

  it('turns at most 0.75 degrees per step and keeps speed', () => {
    const s = sim(recipe(['homing'], { speed: 10 }));
    s.addTarget({ kind: 'dummy', pos: [1, 1.6, -6] }); // about 9 degrees off the aim, within 8 m
    s.step(PRESS);
    expect(PLAYER_HOMING_TURN_DEG_PER_S).toBe(45);
    expect(HOMING_TURN_DEG_PER_S).toBe(180);
    let prev: Vec3 = [...s.shots[0]!.vel];
    for (let i = 0; i < 10; i++) {
      s.step(IDLE);
      const v = s.shots[0]!.vel;
      expect(angle(prev, v)).toBeLessThanOrEqual(HOMING_TURN_RAD_PER_STEP + 1e-9);
      expect(angle(prev, v)).toBeGreaterThan(HOMING_TURN_RAD_PER_STEP - 1e-9);
      expect(len(v)).toBeCloseTo(10, 9);
      prev = [...v];
    }
  });

  it('flies straight with no living target within range ahead, and picks the nearest', () => {
    expect(PLAYER_HOMING_RANGE).toBe(8);
    const s = sim(recipe(['homing'], { speed: 10 }));
    s.addTarget({ kind: 'dummy', pos: [3, 1.6, -20] }); // ahead, out of range
    s.addTarget({ kind: 'dummy', pos: [-3, 1.6, -2], alive: false }); // dead
    s.step(PRESS);
    run(s, IDLE, 5);
    expect(s.shots[0]!.vel).toEqual([0, 0, -10]);

    const t = sim(recipe(['homing'], { speed: 10 }));
    t.addTarget({ kind: 'dummy', pos: [1, 1.6, -6] });
    t.addTarget({ kind: 'dummy', pos: [-0.8, 1.6, -5] }); // nearer, to the left
    t.step(PRESS);
    t.step(IDLE);
    expect(t.shots[0]!.vel[0]).toBeLessThan(0);
  });

  it('hostile homing shots steer toward the player', () => {
    const s = sim(recipe(['homing'], { speed: 10 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -12] });
    const shot = s.spawnShot(s.recipe, [0, 1.6, -10], [1, 0, 0], 1, true);
    run(s, IDLE, 5);
    expect(shot.vel[2]).toBeGreaterThan(0); // turned toward the player at z = 0, away from the dummy
    expect(len(shot.vel)).toBeCloseTo(10, 9);
  });

  it('homing + piercing flies on after passing through its only target', () => {
    const s = sim(recipe(['homing', 'piercing']));
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    s.step(PRESS);
    let hits: SimEvent[] = [];
    while (hits.length === 0) hits = ofType(s.step(IDLE), 'hit');
    expect((hits[0] as { target: number }).target).toBe(id);
    // No target it can still hit: it keeps flying straight on, away from the dummy.
    for (let i = 0; i < 30; i++) {
      expect(ofType(s.step(IDLE), 'hit')).toHaveLength(0);
      expect(s.shots[0]!.vel[0]).toBeCloseTo(0, 9);
      expect(s.shots[0]!.vel[2]).toBeCloseTo(-60, 9);
    }
    expect(s.shots[0]!.pos[2]).toBeLessThan(-30);
    expect(s.targets[0]!.hp).toBe(88);
  });

  it('homing + piercing goes on to the next target after the first', () => {
    const straight = sim(recipe(['piercing']));
    straight.addTarget({ kind: 'dummy', pos: [0, 1.6, -6] });
    straight.addTarget({ kind: 'dummy', pos: [0.9, 1.6, -13.5] });
    expect(ofType(fireOnce(straight, 60), 'hit')).toHaveLength(1);

    const s = sim(recipe(['homing', 'piercing']));
    const a = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -6] });
    const b = s.addTarget({ kind: 'dummy', pos: [0.9, 1.6, -13.5] });
    const ev = fireOnce(s, 60);
    expect(ofType(ev, 'hit').map((h) => h.target)).toEqual([a, b]);
    expect(s.targets.map((t) => t.hp)).toEqual([88, 88]);
  });

  it('is an assist, not a seeker: a shot fired 60 degrees or more off its target misses (no U-turn)', () => {
    expect(PLAYER_HOMING_CONE_DEG).toBeLessThan(60);
    for (const deg of [60, 75, 90, 135]) {
      for (const d of [4, 8, 11]) {
        const a = (deg * Math.PI) / 180;
        const s = sim(recipe(['homing'], { speed: 30 }));
        s.addTarget({ kind: 'dummy', pos: [Math.sin(a) * d, 1.6, -Math.cos(a) * d] });
        expect(ofType(fireOnce(s, 120), 'hit'), `${deg}° at ${d} m`).toHaveLength(0);
      }
    }
  });

  it('lets go of an enemy that leaves the cone ahead of the shot', () => {
    // Close and well to the side: the shot cannot turn fast enough, the enemy slips out of the cone, the shot flies on.
    const s = sim(recipe(['homing'], { speed: 30 }));
    s.addTarget({ kind: 'dummy', pos: [2.2, 1.6, -5] });
    s.step(PRESS);
    run(s, IDLE, 40);
    expect(s.targets[0]!.hp).toBe(100);
  });

  it('a target directly behind gives a finite turn', () => {
    const s = sim(recipe(['homing'], { speed: 10 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, 5] });
    s.step(PRESS);
    run(s, IDLE, 120);
    expect(allFinite(s)).toBe(true);
  });
});

describe('bouncing', () => {
  // A corridor along z: a solid wall at z = -10 and the arena bound at z = +10.
  const corridor: Partial<SimConfig> = {
    bounds: { min: [-5, 0, -20], max: [5, 10, 10] },
    solids: [{ min: [-5, 0, -10.5], max: [5, 10, -10] }],
  };

  it('bouncing reflects off a wall, emits bounce, stops after 4', () => {
    const s = sim(recipe(['bouncing'], { lifeS: 10 }), corridor);
    const ev = fireOnce(s, 120);
    const bounces = ofType(ev, 'bounce');
    expect(MAX_BOUNCES).toBe(4);
    expect(bounces).toHaveLength(4);
    const r = STARTER.projectile.size / 2;
    // Solid face, bound, solid face, bound; each at the contact point.
    expect(bounces.map((b) => b.pos[2])).toEqual([
      expect.closeTo(-10 + r, 6), expect.closeTo(10 - r, 6), expect.closeTo(-10 + r, 6), expect.closeTo(10 - r, 6),
    ]);
    // The 5th contact (the solid again) expires it.
    const expires = ofType(ev, 'expire');
    expect(expires).toHaveLength(1);
    expect(expires[0]!.pos[2]).toBeCloseTo(-10 + r, 6);
    expect(ev.indexOf(expires[0]!)).toBeGreaterThan(ev.indexOf(bounces[3]!));
    expect(s.shots).toHaveLength(0);
  });

  it('reflects about the normal, keeps speed and counts bounces', () => {
    const s = sim(recipe(['bouncing'], { lifeS: 10 }), { solids: [{ min: [-50, 0, -10.5], max: [50, 10, -10] }] });
    s.player.aim = [Math.SQRT1_2, 0, -Math.SQRT1_2];
    s.step(PRESS);
    let ev: SimEvent[] = [];
    while (s.shots[0]!.bounces === 0) ev = s.step(IDLE);
    expect(ofType(ev, 'bounce')).toHaveLength(1);
    const v = s.shots[0]!.vel;
    expect(v[0]).toBeCloseTo(60 * Math.SQRT1_2, 9);
    expect(v[1]).toBe(0);
    expect(v[2]).toBeCloseTo(60 * Math.SQRT1_2, 9);
    expect(len(v)).toBeCloseTo(60, 9);
  });

  it('bounces off the floor (arena bound)', () => {
    const s = sim(recipe(['bouncing'], { speed: 10, gravity: 1, lifeS: 3 }));
    const ev = fireOnce(s, 100);
    const b = ofType(ev, 'bounce');
    expect(b.length).toBeGreaterThan(0);
    expect(b[0]!.pos[1]).toBeCloseTo(STARTER.projectile.size / 2, 6);
  });

  it('a bouncing shot that hits a target damages it and is removed', () => {
    const s = sim(recipe(['bouncing']), { solids: [{ min: [-5, 0, -10.5], max: [5, 10, -10] }] });
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -5] });
    const ev = fireOnce(s, 60);
    expect(ofType(ev, 'hit')).toHaveLength(1);
    expect(ofType(ev, 'bounce')).toHaveLength(0);
    expect(s.shots).toHaveLength(0);
  });
});

describe('piercing', () => {
  it('piercing damages three dummies in a line once each', () => {
    const s = sim(recipe(['piercing']));
    const ids = [-5, -10, -15].map((z) => s.addTarget({ kind: 'dummy', pos: [0, 1.6, z] }));
    const ev = fireOnce(s, 130);
    const hits = ofType(ev, 'hit');
    expect(hits.map((h) => h.target)).toEqual(ids);
    expect(s.targets.map((t) => t.hp)).toEqual([88, 88, 88]);
    // It flew on past them and expired at the far bound, not on a target.
    const exp = ofType(ev, 'expire');
    expect(exp).toHaveLength(1);
    expect(exp[0]!.pos[2]).toBeCloseTo(-100 + STARTER.projectile.size / 2, 6);
    expect(s.shots).toHaveLength(0);
  });

  it('stops on the 6th target without damaging it', () => {
    const s = sim(recipe(['piercing']));
    for (let i = 0; i < 7; i++) s.addTarget({ kind: 'dummy', pos: [0, 1.6, -4 - i * 2] });
    const ev = fireOnce(s, 60);
    expect(PIERCE_MAX).toBe(5);
    expect(ofType(ev, 'hit')).toHaveLength(5);
    expect(s.targets.map((t) => t.hp)).toEqual([88, 88, 88, 88, 88, 100, 100]);
    const exp = ofType(ev, 'expire');
    expect(exp).toHaveLength(1);
    expect(exp[0]!.pos[2]).toBeCloseTo(-14 + 0.5 + STARTER.projectile.size / 2, 6);
    expect(s.shots).toHaveLength(0);
  });
});

describe('boomerang', () => {
  it('boomerang returns to the player and is removed', () => {
    const s = sim(recipe(['boomerang'], { speed: 20, lifeS: 4 }));
    s.step(PRESS);
    const shot = s.shots[0]!;
    let far = 0;
    let steps = 1;
    let ev: SimEvent[] = [];
    while (s.shots.length > 0 && steps < 300) {
      far = Math.max(far, dist(shot.pos, eye(s)));
      ev = s.step(IDLE);
      steps++;
    }
    expect(s.shots).toHaveLength(0);
    expect(far).toBeGreaterThan(39); // 0.5 m + 20 m/s × 2 s out
    // Home in an arc (a little longer than the way out), well before it would be lost.
    expect(steps * DT).toBeLessThan(4 * BOOMERANG_HOME_LIFE);
    const exp = ofType(ev, 'expire');
    expect(exp).toHaveLength(1);
    expect(dist(exp[0]!.pos, eye(s))).toBeLessThanOrEqual(1.5);
  });

  it('follows a moving player and is caught even when fast', () => {
    const s = sim(recipe(['boomerang'], { speed: 120, lifeS: 1 }));
    s.step(PRESS);
    let n = 0;
    while (s.shots.length > 0 && n < 150) {
      s.player.pos = [n * 0.1, 0, 0];
      s.step(IDLE);
      n++;
    }
    expect(s.shots).toHaveLength(0);
    expect(n).toBeLessThan(75);
  });

  it('a plain boomerang passes through a target, hitting it out and back, and returns', () => {
    const s = sim(recipe(['boomerang'], { speed: 20, lifeS: 4 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    // 2 s out, a short loop at the far end, 2 s back.
    const ev = fireOnce(s, 300);
    const hits = ofType(ev, 'hit');
    expect(hits).toHaveLength(2);
    expect(hits[0]!.pos[2]).toBeLessThan(-9); // out: the near side
    expect(s.targets[0]!.hp).toBe(76);
    expect(s.shots).toHaveLength(0);
    const exp = ofType(ev, 'expire');
    expect(exp).toHaveLength(1);
    expect(dist(exp[0]!.pos, eye(s))).toBeLessThanOrEqual(1.5);
  });

  it('a plain boomerang that meets a wall on the way out glances off it and still comes home', () => {
    const s = sim(recipe(['boomerang'], { speed: 20, lifeS: 4 }), { solids: [{ min: [-5, 0, -10.5], max: [5, 10, -10] }] });
    const ev = fireOnce(s, 40);
    expect(ofType(ev, 'bounce')).toHaveLength(1);
    expect(ofType(ev, 'bounce')[0]!.pos[2]).toBeCloseTo(-10 + STARTER.projectile.size / 2, 5);
    // Straight back from the wall: home in about as long as it took to get there.
    const home = run(s, IDLE, 60);
    expect(s.shots).toHaveLength(0);
    const exp = ofType(home, 'expire');
    expect(exp).toHaveLength(1);
    expect(dist(exp[0]!.pos, eye(s))).toBeLessThanOrEqual(1.5);
  });

  it('a one-boomerang gun cannot throw again until it is back in the hand', () => {
    const s = sim(recipe(['boomerang'], { speed: 20, lifeS: 1.5 }, { rate: 2, magazine: 10 }));
    const ev = run(s, HOLD, 1);
    let fires = ofType(ev, 'fire').length;
    let caughtAt = -1;
    for (let i = 1; i < 200; i++) {
      const e = s.step(HOLD);
      if (caughtAt < 0 && ofType(e, 'expire').length > 0) caughtAt = i;
      const f = ofType(e, 'fire').length;
      if (f > 0 && fires === 1) expect(caughtAt).toBeGreaterThan(0); // the second throw only once caught
      fires += f;
    }
    expect(fires).toBeGreaterThan(1);
  });

  it('can hit a target on the way out and again on the way back', () => {
    const s = sim(recipe(['boomerang', 'piercing'], { speed: 20, lifeS: 4 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const ev = fireOnce(s, 240);
    expect(ofType(ev, 'hit')).toHaveLength(2);
    expect(s.targets[0]!.hp).toBe(76);
  });
});

describe('orbiting', () => {
  it('orbiting glides out to a ring ORBIT_RADIUS (2 m) round the player at chest height, goes round at a readable rate, and follows', () => {
    const s = sim(recipe(['orbiting'], { speed: 20, lifeS: 3 }), {
      solids: [{ min: [2, 0, -1], max: [3, 5, 1] }], // a pillar across the orbit: ignored
    });
    s.step(PRESS);
    const shot = s.shots[0]!;
    // Out of the muzzle and onto the ring within a few steps (a glide, not a jump).
    run(s, IDLE, 15);
    let prevAngle = Math.atan2(shot.pos[2] - ring(s)[2], shot.pos[0] - ring(s)[0]);
    let steps = 16;
    let settle = 0;
    while (s.shots.length > 0) {
      const c = ring(s);
      if (settle === 0) {
        const d = dist(shot.pos, c);
        expect(d).toBeGreaterThanOrEqual(ORBIT_RADIUS - 0.1);
        expect(d).toBeLessThanOrEqual(ORBIT_RADIUS + 0.1);
        expect(shot.pos[1]).toBeCloseTo(c[1], 6);
        // Under the eye line: never through the camera.
        expect(shot.pos[1]).toBeLessThan(eye(s)[1] - 0.3);
      }
      if (steps === 60) { s.player.pos = [3, 0, -2]; settle = 12; } // it follows the player
      s.step(IDLE);
      steps++;
      if (settle > 0) { settle--; prevAngle = Math.atan2(shot.pos[2] - ring(s)[2], shot.pos[0] - ring(s)[0]); continue; }
      if (s.shots.length > 0) {
        const a = Math.atan2(shot.pos[2] - ring(s)[2], shot.pos[0] - ring(s)[0]);
        let da = a - prevAngle;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        expect(Math.abs(da)).toBeCloseTo(orbitRate(s.recipe) * DT, 6);
        prevAngle = a;
      }
    }
    expect(orbitRate(s.recipe)).toBeLessThan(20 / ORBIT_RADIUS);
    expect(steps).toBe(180); // removed only at lifeS = 3 s
  });

  it('a volley of 4 orbiting shots settles about 90 degrees apart and stays apart', () => {
    for (const spreadDeg of [0, 10]) {
      const s = sim(recipe(['orbiting'], { speed: 20, lifeS: 3 }, { kind: 'spread', count: 4, spreadDeg }));
      s.step(PRESS);
      run(s, IDLE, 20);
      for (let k = 0; k < 2; k++) {
        expect(s.shots).toHaveLength(4);
        const e = ring(s);
        const angles = s.shots.map((sh) => Math.atan2(sh.pos[2] - e[2], sh.pos[0] - e[0])).sort((x, y) => x - y);
        const gaps = angles.map((a, i) => (i < 3 ? angles[i + 1]! - a : angles[0]! + 2 * Math.PI - a));
        for (const g of gaps) expect(Math.abs(g - Math.PI / 2)).toBeLessThan(spreadDeg === 0 ? 1e-6 : 0.15);
        run(s, IDLE, 50);
      }
    }
  });

  it('the gun keeps its ring at its count: firing again refreshes it instead of stacking more', () => {
    const s = sim(recipe(['orbiting'], { speed: 20, lifeS: 3 }, { kind: 'spread', count: 3, rate: 4 }));
    run(s, HOLD, 120);
    expect(s.shots.filter((x) => !x.dead)).toHaveLength(3);
  });

  it('a lone orbiting shot (spawnShot defaults) starts at its offset angle', () => {
    const s = sim(recipe(['orbiting'], { speed: 20 }));
    const shot = s.spawnShot(s.recipe, [0, 1.6, -0.5], [0, 0, -1], 1, false);
    expect(shot.orbitAngle).toBeCloseTo(-Math.PI / 2, 12);
    const second = s.spawnShot(s.recipe, [0, 1.6, -0.5], [0, 0, -1], 2, false, undefined, 1, 2);
    expect(second.orbitAngle).toBeCloseTo(Math.PI / 2, 12);
  });

  it('damages a target it touches at most once per 0.5 s and is not removed by it', () => {
    const s = sim(recipe(['orbiting', 'piercing'], { speed: 20, lifeS: 10 }));
    // A target round the ring's centre that the orbit never leaves.
    const big = s.addTarget({ kind: 'dummy', pos: [0, EYE_HEIGHT - ORBIT_BELOW_EYE, 0], radius: 2.6, hp: 1e6 });
    // A small one on the circle, passed once per lap (2π / ORBIT_MAX_W ≈ 2 s).
    const small = s.addTarget({ kind: 'dummy', pos: [ORBIT_RADIUS, EYE_HEIGHT - ORBIT_BELOW_EYE, 0], radius: 0.3, hp: 1e6 });
    const hits: { step: number; target: number }[] = [];
    let step = 0;
    let ev = s.step(PRESS);
    while (s.shots.length > 0) {
      for (const e of ev) if (e.t === 'hit') hits.push({ step, target: e.target });
      ev = s.step(IDLE);
      step++;
    }
    expect(step).toBe(599); // removed at lifeS only
    const bigSteps = hits.filter((h) => h.target === big).map((h) => h.step);
    expect(bigSteps).toEqual(Array.from({ length: 20 }, (_, i) => i * 30));
    const smallSteps = hits.filter((h) => h.target === small).map((h) => h.step);
    expect(smallSteps.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < smallSteps.length; i++) expect(smallSteps[i]! - smallSteps[i - 1]!).toBeGreaterThanOrEqual(30);
    // Far more than PIERCE_MAX hits: orbiting is not capped by piercing.
    expect(hits.length).toBeGreaterThan(PIERCE_MAX);
  });
});

describe('gravity', () => {
  it('gravity 1 drops a slow shot to the floor', () => {
    const s = sim(recipe(['straight'], { speed: 5, gravity: 1, lifeS: 5 }));
    s.step(PRESS);
    const shot = s.shots[0]!;
    expect(shot.vel[1]).toBeCloseTo(-GRAVITY * DT, 12);
    const ev = run(s, IDLE, 60);
    const exp = ofType(ev, 'expire');
    expect(exp).toHaveLength(1);
    const r = STARTER.projectile.size / 2;
    expect(exp[0]!.pos[1]).toBeCloseTo(r, 6);
    // Fell 1.6 − r m at 9.8 m/s²: about 0.565 s, about 2.8 m further on.
    expect(exp[0]!.pos[2]).toBeGreaterThan(-0.5 - 5 * 0.6);
    expect(exp[0]!.pos[2]).toBeLessThan(-0.5 - 5 * 0.53);
    expect(s.shots).toHaveLength(0);
  });
});

describe('combinations', () => {
  it('homing + bouncing + piercing together stay finite for 600 steps', () => {
    const s = sim(recipe(['homing', 'bouncing', 'piercing'], { lifeS: 10, speed: 40 }, { rate: 10, magazine: 200 }), {
      bounds: { min: [-8, 0, -8], max: [8, 6, 8] },
      solids: [{ min: [-1, 0, -5], max: [1, 3, -4] }],
    });
    for (let i = 0; i < 6; i++) s.addTarget({ kind: 'dummy', pos: [-6 + i * 2.4, 1.6, -6], hp: 1e6 });
    const ev: SimEvent[] = [];
    for (let i = 0; i < 600; i++) {
      ev.push(...s.step(HOLD));
      expect(allFinite(s)).toBe(true);
      for (const sh of s.shots) expect(len(sh.vel)).toBeCloseTo(40, 6);
    }
    expect(ofType(ev, 'bounce').length).toBeGreaterThan(0);
    expect(ofType(ev, 'hit').length).toBeGreaterThan(0);
    for (const e of ev) if ('pos' in e) expect(e.pos.every(Number.isFinite)).toBe(true);
    for (const sh of s.shots) expect(sh.bounces).toBeLessThanOrEqual(4);
  });

  it('all six behaviours together stay finite, and orbiting wins', () => {
    const s = sim(
      recipe(['straight', 'homing', 'bouncing', 'orbiting', 'boomerang', 'piercing'], { lifeS: 10, speed: 30, gravity: 2 }, { rate: 10, magazine: 200 }),
      { bounds: { min: [-8, 0, -8], max: [8, 6, 8] } },
    );
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -2.5], hp: 1e6 });
    for (let i = 0; i < 600; i++) {
      s.step(HOLD);
      expect(allFinite(s)).toBe(true);
      // One shot per pull, so a ring of one: each new one replaces the last.
      expect(s.shots.filter((x) => !x.dead).length).toBeLessThanOrEqual(1);
    }
    run(s, IDLE, 30);
    for (const sh of s.shots) expect(dist(sh.pos, ring(s))).toBeCloseTo(ORBIT_RADIUS, 6);
  });

  it('bouncing + boomerang returns after bouncing and the run is deterministic', () => {
    const make = () => {
      const s = sim(recipe(['bouncing', 'boomerang', 'homing'], { lifeS: 6, speed: 25 }, { rate: 5, spreadDeg: 30 }), {
        seed: 7, bounds: { min: [-10, 0, -10], max: [10, 8, 10] },
      });
      s.addTarget({ kind: 'dummy', pos: [3, 1.6, -6], hp: 1e6 });
      return s;
    };
    const a = make();
    const b = make();
    const ea = run(a, HOLD, 300);
    const eb = run(b, HOLD, 300);
    expect(ea).toEqual(eb);
    expect(a.shots).toEqual(b.shots);
    expect(allFinite(a)).toBe(true);
  });
});
