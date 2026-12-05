import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { makeRng } from '../../src/sim/rng';
import { DT, Sim, type SimConfig } from '../../src/sim/sim';
import type { FireInput, SimEvent, Vec3 } from '../../src/sim/types';

const HOLD: FireInput = { held: true, pressed: false, reload: false };
const PRESS: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };
const RELOAD: FireInput = { held: false, pressed: false, reload: true };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [], ...over };
}

/** STARTER with emitter/projectile fields overridden, through normalize. */
function recipe(emitter: Partial<Recipe['emitter']> = {}, projectile: Partial<Recipe['projectile']> = {}): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, ...emitter }, projectile: { ...STARTER.projectile, ...projectile } });
}

function sim(r: Recipe = STARTER, over: Partial<SimConfig> = {}): Sim {
  const s = new Sim(config(over));
  s.setRecipe(r);
  return s;
}

/** Runs `n` steps with the same input, returning every event. */
function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}

function count(events: SimEvent[], t: SimEvent['t']): number {
  return events.filter((e) => e.t === t).length;
}

/** Steps (0-based) at which a `fire` event happened. */
function fireSteps(s: Sim, inputs: FireInput[]): number[] {
  const out: number[] = [];
  inputs.forEach((input, i) => {
    if (s.step(input).some((e) => e.t === 'fire')) out.push(i);
  });
  return out;
}

function angleDeg(a: Vec3, b: Vec3): number {
  const la = Math.hypot(...a);
  const lb = Math.hypot(...b);
  const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
}

describe('Sim basics', () => {
  it('starts with the documented player and gun state', () => {
    const s = new Sim(config());
    expect(s.player).toEqual({ pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 });
    expect(s.time).toBe(0);
    expect(s.timeScale).toBe(1);
    expect(s.shots).toEqual([]);
    expect(s.targets).toEqual([]);
    expect(s.ammo).toBe(STARTER.emitter.magazine);
    s.step(IDLE);
    expect(s.time).toBeCloseTo(DT, 12);
    expect(DT).toBe(1 / 60);
  });

  it('addTarget fills defaults and returns increasing ids', () => {
    const s = new Sim(config());
    const pos: Vec3 = [1, 2, 3];
    const a = s.addTarget({ kind: 'dummy', pos });
    const b = s.addTarget({ kind: 'chaser', pos: [0, 0, 0], hp: 40, radius: 0.8 });
    expect(b).toBeGreaterThan(a);
    expect(s.targets[0]).toEqual({ id: a, kind: 'dummy', pos: [1, 2, 3], vel: [0, 0, 0], radius: 0.5, hp: 100, maxHp: 100, alive: true, status: {}, facing: [0, 0, 1], statusPower: {} });
    expect(s.targets[0]!.pos).not.toBe(pos);
    expect(s.targets[1]).toMatchObject({ hp: 40, maxHp: 40, radius: 0.8 });
  });

  it('setRecipe normalizes, resets ammo, and keeps live shots', () => {
    const s = sim();
    run(s, HOLD, 20);
    expect(s.ammo).toBe(10);
    const live = s.shots.length;
    expect(live).toBeGreaterThan(0);
    s.setRecipe({ emitter: { magazine: 500, rate: 2 } } as unknown as Recipe);
    expect(s.ammo).toBe(200); // clamped by normalize
    expect(s.reloadLeft).toBe(0);
    expect(s.shots.length).toBe(live);
  });

  it('shots start at the eye plus 0.5 m along aim, at projectile speed', () => {
    const s = sim();
    s.player.pos = [2, 0, 3];
    s.player.aim = [1, 0, 0];
    const ev = s.step(PRESS);
    const spawn = ev.find((e) => e.t === 'spawn');
    expect(spawn).toBeDefined();
    const shot = s.shots[0]!;
    // It has already moved one step.
    expect(shot.pos[0]).toBeCloseTo(2 + 0.5 + 60 * DT, 9);
    expect(shot.pos[1]).toBeCloseTo(1.6, 9);
    expect(shot.pos[2]).toBeCloseTo(3, 9);
    expect(shot.vel).toEqual([60, 0, 0]);
    expect(shot.radius).toBeCloseTo(STARTER.projectile.size / 2, 12);
    expect(shot).toMatchObject({ damage: 12, depth: 1, bounces: 0, hitIds: [], hostile: false });
  });
});

describe('Sim firing', () => {
  it('is deterministic for a seed', () => {
    const r = recipe({ kind: 'spread', count: 6, spreadDeg: 25, rate: 3, magazine: 5, selfDamage: 0.1 }, { speed: 30, lifeS: 3 });
    const make = () => {
      const s = sim(r, { seed: 99, solids: [{ min: [4, 0, -20], max: [6, 4, -18] }] });
      for (let i = 0; i < 8; i++) s.addTarget({ kind: 'dummy', pos: [-8 + i * 2, 1.6, -15], hp: 30 });
      return s;
    };
    const a = make();
    const b = make();
    const inputs = makeRng(5);
    const evA: SimEvent[] = [];
    const evB: SimEvent[] = [];
    for (let i = 0; i < 600; i++) {
      const held = inputs.next() < 0.6;
      const input: FireInput = { held, pressed: held && inputs.next() < 0.2, reload: inputs.next() < 0.01 };
      const yaw = inputs.range(-0.6, 0.6);
      const aim: Vec3 = [Math.sin(yaw), 0, -Math.cos(yaw)];
      a.player.aim = [...aim];
      b.player.aim = [...aim];
      evA.push(...a.step(input));
      evB.push(...b.step(input));
    }
    expect(count(evA, 'spawn')).toBeGreaterThan(50);
    expect(count(evA, 'hit')).toBeGreaterThan(0);
    expect(a.shots).toEqual(b.shots);
    expect(a.targets).toEqual(b.targets);
    expect(evA).toEqual(evB);
    expect(a.player).toEqual(b.player);

    // A different seed gives different pellets.
    const c = sim(r, { seed: 100 });
    const d = sim(r, { seed: 99 });
    c.step(PRESS);
    d.step(PRESS);
    expect(c.shots.map((s) => s.vel)).not.toEqual(d.shots.map((s) => s.vel));
  });

  it('STARTER hits a dummy 10 m ahead and removes 12 hp', () => {
    const s = sim();
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const events = [...s.step(PRESS), ...run(s, IDLE, 30)];
    const hits = events.filter((e) => e.t === 'hit');
    expect(hits).toHaveLength(1);
    const hit = hits[0] as Extract<SimEvent, { t: 'hit' }>;
    expect(hit.target).toBe(id);
    expect(hit.damage).toBe(12);
    // Contact point: shot surface touches the dummy surface, 10 - 0.5 - 0.075 m out.
    expect(hit.pos[2]).toBeCloseTo(-(10 - 0.5 - 0.075), 6);
    expect(s.targets[0]!.hp).toBe(88);
    expect(s.targets[0]!.alive).toBe(true);
    expect(s.shots).toHaveLength(0);
    expect(count(events, 'expire')).toBe(0);
  });

  it('fires at the recipe rate', () => {
    const s = sim(recipe({ rate: 4, magazine: 100 }));
    const steps = fireSteps(s, Array(60).fill(HOLD));
    expect(steps).toEqual([0, 15, 30, 45]);
    // A rate that is not a whole number of steps keeps its average.
    const t = sim(recipe({ rate: 7, magazine: 200 }));
    expect(fireSteps(t, Array(600).fill(HOLD))).toHaveLength(70);
    // Releasing and re-pressing cannot beat the rate.
    const u = sim(recipe({ rate: 2, magazine: 100 }));
    const taps = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? PRESS : IDLE));
    expect(fireSteps(u, taps)).toEqual([0, 30]);
  });

  it('empties the magazine, emits empty, reloads for reloadS, then fires again', () => {
    const s = sim(recipe({ rate: 10, magazine: 3, reloadS: 1 }));
    const events: SimEvent[][] = [];
    for (let i = 0; i < 80; i++) events.push(s.step(HOLD));
    const firesAt = events.flatMap((ev, i) => (ev.some((e) => e.t === 'fire') ? [i] : []));
    const emptyAt = events.flatMap((ev, i) => (ev.some((e) => e.t === 'empty') ? [i] : []));
    const reloads = events.flat().filter((e) => e.t === 'reload');
    expect(firesAt.slice(0, 3)).toEqual([0, 6, 12]);
    expect(emptyAt).toEqual([12]);
    expect(reloads).toEqual([{ t: 'reload', s: 1 }]);
    // 1 s = 60 steps after the empty step, the gun is full and fires.
    expect(firesAt[3]).toBe(72);
    expect(firesAt.slice(3)).toEqual([72, 78]);
    expect(s.ammo).toBe(1);
    // Manual reload with a partly used magazine.
    const m = sim(recipe({ rate: 10, magazine: 5, reloadS: 0.5 }));
    m.step(PRESS);
    expect(m.ammo).toBe(4);
    const ev = m.step(RELOAD);
    expect(ev).toContainEqual({ t: 'reload', s: 0.5 });
    expect(m.reloadLeft).toBeGreaterThan(0);
    // 0.5 s = 30 steps: refilled and firing on the 30th step after the reload started.
    expect(fireSteps(m, Array(29).fill(HOLD))).toEqual([]);
    expect(m.ammo).toBe(4);
    expect(count(m.step(HOLD), 'fire')).toBe(1);
    expect(m.reloadLeft).toBe(0);
    expect(m.ammo).toBe(4); // 5 after the reload, minus the shot just fired
    // No reload when full.
    const f = sim();
    expect(count(f.step(RELOAD), 'reload')).toBe(0);
  });

  it('charge emitter only fires after chargeS held', () => {
    const s = sim(recipe({ kind: 'charge', chargeS: 1, rate: 20 }));
    expect(s.chargeLeft).toBe(1);
    // Held 59 steps (just short of 1 s), then released: nothing.
    expect(fireSteps(s, [...Array(59).fill(HOLD), IDLE])).toEqual([]);
    expect(s.chargeLeft).toBe(1);
    // Held 60 steps: still nothing while held, fires on release.
    const steps = fireSteps(s, [...Array(60).fill(HOLD), IDLE, IDLE]);
    expect(steps).toEqual([60]);
    expect(s.chargeLeft).toBe(1);
    expect(s.shots.length).toBe(1);
  });

  it('spread fires count shots within spreadDeg', () => {
    const s = sim(recipe({ kind: 'spread', count: 8, spreadDeg: 20 }));
    const ev = s.step(PRESS);
    expect(count(ev, 'fire')).toBe(1);
    expect(count(ev, 'spawn')).toBe(8);
    expect(s.shots).toHaveLength(8);
    expect(s.ammo).toBe(11); // one shell
    const angles = s.shots.map((shot) => angleDeg(shot.vel, [0, 0, -1]));
    for (const a of angles) expect(a).toBeLessThanOrEqual(10 + 1e-9);
    expect(new Set(angles.map((a) => a.toFixed(6))).size).toBe(8);
    for (const shot of s.shots) expect(Math.hypot(...shot.vel)).toBeCloseTo(60, 9);
    // Zero spread goes straight down the aim.
    const z = sim(recipe({ kind: 'spread', count: 3, spreadDeg: 0 }));
    z.step(PRESS);
    for (const shot of z.shots) expect(shot.vel).toEqual([0, 0, -60]);
  });

  it('burst fires its count 0.05 s apart from one pull', () => {
    const s = sim(recipe({ kind: 'burst', count: 3, rate: 1 }));
    const steps = fireSteps(s, [PRESS, ...Array(20).fill(IDLE)]);
    expect(steps).toEqual([0, 3, 6]);
    expect(s.ammo).toBe(11);
  });

  it('beam fires while held at rate with life capped at 0.15 s', () => {
    const s = sim(recipe({ kind: 'beam', rate: 20, magazine: 200 }, { lifeS: 5 }));
    const ev = run(s, HOLD, 60);
    expect(count(ev, 'fire')).toBe(20);
    expect(count(ev, 'expire')).toBeGreaterThanOrEqual(18);
    for (const shot of s.shots) expect(shot.age).toBeLessThanOrEqual(0.15 + 1e-9);
  });

  it('thrown adds 4 m/s upward and falls with gravity at least 1', () => {
    const s = sim(recipe({ kind: 'thrown' }, { speed: 10, gravity: 0, lifeS: 10 }));
    s.step(PRESS);
    const shot = s.shots[0]!;
    expect(shot.vel[1]).toBeCloseTo(4 - 9.8 * DT, 9);
    let landed = false;
    for (let i = 0; i < 120 && !landed; i++) landed = s.step(IDLE).some((e) => e.t === 'expire');
    expect(landed).toBe(true); // hit the floor (bounds min y = 0)
  });

  it('fire events carry the recipe kick', () => {
    const s = sim(recipe({ kick: 0.7 }));
    expect(s.step(PRESS)).toContainEqual({ t: 'fire', kick: 0.7 });
  });
});

describe('Sim projectiles and hits', () => {
  it('shots stop at solids and expire after lifeS', () => {
    const wall = { min: [-5, 0, -6] as Vec3, max: [5, 5, -5] as Vec3 };
    const s = sim(STARTER, { solids: [wall] });
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const ev = [...s.step(PRESS), ...run(s, IDLE, 30)];
    expect(count(ev, 'hit')).toBe(0);
    const exp = ev.find((e) => e.t === 'expire') as Extract<SimEvent, { t: 'expire' }>;
    expect(exp.pos[2]).toBeCloseTo(-5 + 0.075, 6);
    expect(s.shots).toHaveLength(0);
    expect(s.targets[0]!.hp).toBe(100);

    // Life: 0.5 s at 2 m/s in open space -> removed after exactly 30 steps.
    const l = sim(recipe({}, { lifeS: 0.5, speed: 2 }));
    l.step(PRESS);
    const lifeEvents = run(l, IDLE, 28);
    expect(count(lifeEvents, 'expire')).toBe(0);
    expect(l.shots).toHaveLength(1);
    expect(count(l.step(IDLE), 'expire')).toBe(1);
    expect(l.shots).toHaveLength(0);

    // Bounds act like a solid.
    const b = sim(recipe({}, { lifeS: 10 }), { bounds: { min: [-3, 0, -3], max: [3, 3, 3] } });
    b.step(PRESS);
    const bev = run(b, IDLE, 10);
    const bexp = bev.find((e) => e.t === 'expire') as Extract<SimEvent, { t: 'expire' }>;
    expect(bexp.pos[2]).toBeCloseTo(-3 + 0.075, 6);
    expect(b.shots).toHaveLength(0);
  });

  it('kill emits once and marks the target dead', () => {
    const s = sim(recipe({ rate: 20, magazine: 200 }, { damage: 30 }));
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const behind = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -20] });
    const ev = run(s, HOLD, 120);
    const kills = ev.filter((e) => e.t === 'kill') as Extract<SimEvent, { t: 'kill' }>[];
    expect(kills.filter((k) => k.target === id)).toHaveLength(1);
    expect(s.targets[0]!.alive).toBe(false);
    expect(s.targets[0]!.hp).toBe(0);
    expect(s.targets).toHaveLength(2); // dead targets stay
    // Hits on the first dummy stop at four; later shots pass through to the one behind.
    expect(ev.filter((e) => e.t === 'hit' && e.target === id)).toHaveLength(4);
    expect(ev.some((e) => e.t === 'hit' && e.target === behind)).toBe(true);
    // Hit comes before kill in the same step.
    const killIdx = ev.findIndex((e) => e.t === 'kill');
    expect(ev[killIdx - 1]).toMatchObject({ t: 'hit', target: id });
  });

  it('selfDamage 0.5 removes one pip every two shots', () => {
    const s = sim(recipe({ selfDamage: 0.5, rate: 20, magazine: 200 }));
    const pips: number[] = [];
    const hurts: SimEvent[] = [];
    for (let i = 0; i < 4; i++) {
      const ev = [...s.step(PRESS), ...s.step(IDLE), ...s.step(IDLE)];
      hurts.push(...ev.filter((e) => e.t === 'playerHurt'));
      pips.push(s.player.pips);
    }
    expect(pips).toEqual([5, 4, 4, 3]);
    expect(hurts).toEqual([{ t: 'playerHurt', pips: 4 }, { t: 'playerHurt', pips: 3 }]);
    // Never below zero.
    const k = sim(recipe({ selfDamage: 2, rate: 20, magazine: 200 }));
    run(k, HOLD, 60);
    expect(k.player.pips).toBe(0);
  });

  it('player shots never hit the player, and dead targets are not hit', () => {
    const s = sim(recipe({}, { lifeS: 10 }));
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], alive: false });
    s.player.aim = [0, 0, -1];
    const ev = [...s.step(PRESS), ...run(s, IDLE, 30)];
    expect(count(ev, 'hit')).toBe(0);
    expect(count(ev, 'playerHurt')).toBe(0);
  });

  it('a fast shot does not tunnel through a thin wall or a small target', () => {
    const s = sim(recipe({}, { speed: 120, size: 0.05 }), { solids: [{ min: [-1, 0, -30.01], max: [1, 5, -30] }] });
    s.addTarget({ kind: 'dummy', pos: [3, 1.6, -15], radius: 0.1 });
    s.step(PRESS);
    const ev = run(s, IDLE, 60);
    expect(count(ev, 'expire')).toBe(1);
    const e = ev.find((x) => x.t === 'expire') as Extract<SimEvent, { t: 'expire' }>;
    expect(e.pos[2]).toBeCloseTo(-30 + 0.025, 6);
    const t = sim(recipe({}, { speed: 120, size: 0.05 }));
    t.addTarget({ kind: 'dummy', pos: [0, 1.6, -15], radius: 0.1 });
    t.step(PRESS);
    expect(count(run(t, IDLE, 60), 'hit')).toBe(1);
  });
});

describe('Sim performance and purity', () => {
  it('steps 400 live shots well under 8 ms', () => {
    const s = sim(recipe({}, { lifeS: 10, speed: 2 }), {
      solids: Array.from({ length: 12 }, (_, i) => ({ min: [-60 + i * 10, 0, 60] as Vec3, max: [-58 + i * 10, 4, 62] as Vec3 })),
    });
    for (let i = 0; i < 30; i++) s.addTarget({ kind: 'dummy', pos: [-30 + i * 2, 1.6, 40] });
    const rng = makeRng(3);
    for (let i = 0; i < 400; i++) {
      const yaw = rng.range(-1.1, 1.1); // towards -z, away from the targets and solids
      s.spawnShot(s.recipe, [0, 1.6, 0], [Math.sin(yaw), 0, -Math.cos(yaw)], 1, false);
    }
    run(s, IDLE, 20); // warm up
    expect(s.shots).toHaveLength(400);
    // Best of up to 5 batches of 100 steps (stopping once one is under the limit), so a
    // neighbouring test file hogging the CPU cannot fail it; the limit itself is unchanged.
    // 20 + 5 × 100 steps stays under the shots' 600-step life.
    const n = 100;
    let mean = Infinity;
    for (let batch = 0; batch < 5 && mean >= 2; batch++) {
      const t0 = performance.now();
      run(s, IDLE, n);
      mean = Math.min(mean, (performance.now() - t0) / n);
    }
    expect(s.shots).toHaveLength(400);
    expect(mean).toBeLessThan(2);
  });

  it('sim code imports only recipe and sim modules and has no clock, randomness or DOM', async () => {
    // Loaded at run time: the project has no Node type definitions.
    const fsModule = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (p: URL, enc: 'utf8') => string };
    for (const file of ['rng.ts', 'types.ts', 'collide.ts', 'sim.ts', 'flight.ts', 'effects.ts', 'effect-handlers.ts']) {
      // Code only: comments may mention what the sim avoids.
      const src = readFileSync(new URL(`../../src/sim/${file}`, import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const m of src.matchAll(/from ['"]([^'"]+)['"]/g)) {
        expect(m[1], file).toMatch(/^\.\/|^\.\.\/recipe\//);
      }
      expect(src, file).not.toMatch(/\b(?:document|window|Math\.random|Date\.now|performance\.now)\b/);
    }
  });
});

describe('Sim: target upkeep for the game (Task 14)', () => {
  it('reviveTarget brings a dead dummy back at a position with full hp, no statuses and no velocity', () => {
    const s = sim();
    const id = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], hp: 50 });
    const tg = s.targets[0]!;
    tg.hp = 0; tg.alive = false; tg.vel = [1, 2, 3]; tg.status = { burn: 2 }; tg.statusPower = { burn: 5 };
    tg.pos = [4, 4, 4];
    expect(s.reviveTarget(id, [1, 1.3, -5])).toBe(true);
    expect(tg).toMatchObject({ alive: true, hp: 50, pos: [1, 1.3, -5], vel: [0, 0, 0], status: {}, statusPower: {} });
    // Living or unknown targets are left alone.
    expect(s.reviveTarget(id, [9, 9, 9])).toBe(false);
    expect(tg.pos).toEqual([1, 1.3, -5]);
    expect(s.reviveTarget(999, [0, 0, 0])).toBe(false);
  });

  it('killEnemies kills every living enemy through the damage path (hit and kill events), not dummies', () => {
    const s = sim();
    const dummy = s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] });
    const a = s.addTarget({ kind: 'chaser', pos: [3, 1.2, -10], hp: 40 });
    const b = s.addTarget({ kind: 'shield', pos: [-3, 1.1, -10], hp: 60, status: { mark: 3 }, statusPower: { mark: 0.5 } });
    const dead = s.addTarget({ kind: 'shooter', pos: [6, 1.6, -10], hp: 30, alive: false });
    const events: SimEvent[] = [];
    expect(s.killEnemies(events)).toBe(2);
    const kills = events.filter((e) => e.t === 'kill').map((e) => (e as { target: number }).target);
    expect(kills).toEqual([a, b]);
    expect(events.filter((e) => e.t === 'hit')).toHaveLength(2);
    for (const t of s.targets) {
      if (t.id === dummy) expect(t.alive).toBe(true);
      else expect(t.alive).toBe(false);
      if (t.id === a || t.id === b) expect(t.hp).toBe(0);
    }
    expect(dead).toBeGreaterThan(0);
    expect(s.killEnemies([])).toBe(0);
  });
});
