// The matter and creature parts (sim/matter.ts, flight 'sliding', shape 'wave', emitter 'stream',
// melee lunge, fuel): each does what it says, deterministically, within its caps.
import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type EffectKind, type Recipe, type Trigger } from '../../src/recipe/schema';
import { DT, Sim, type SimConfig } from '../../src/sim/sim';
import { fireTrigger } from '../../src/sim/effects';
import { spawnEnemy } from '../../src/sim/enemies';
import { CRITTER_S, MAX_CLOUDS, MAX_CRITTERS, MAX_PUDDLES } from '../../src/sim/matter';
import type { FireInput, SimEvent, Target, TriggerCtx, Vec3 } from '../../src/sim/types';

const HOLD: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [], ...over };
}
interface RuleIn { trigger?: Trigger; kind: EffectKind; power?: number; radius?: number; durationS?: number; count?: number; fuel?: 1 }
function recipe(rules: RuleIn[], projectile: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize({
    ...STARTER, emitter: { ...STARTER.emitter, ...emitter }, projectile: { ...STARTER.projectile, ...projectile },
    rules: rules.map((r) => ({ trigger: r.trigger ?? 'onHit', everyS: 1,
      effect: { kind: r.kind, power: r.power ?? 1, radius: r.radius ?? 3, durationS: r.durationS ?? 4, count: r.count ?? 1, ...(r.fuel ? { fuel: 1 } : {}) } })),
  });
}
function sim(r: Recipe, over: Partial<SimConfig> = {}): Sim {
  const s = new Sim(config(over));
  s.setRecipe(r);
  return s;
}
function enemy(s: Sim, pos: Vec3, kind: Parameters<typeof spawnEnemy>[1] = 'chaser'): Target {
  const id = spawnEnemy(s, kind, pos, 1);
  return s.targets.find((t) => t.id === id)!;
}
function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}
function fire(s: Sim, r: Recipe, ctx: Partial<TriggerCtx>, trigger: Trigger = 'onHit'): SimEvent[] {
  const ev: SimEvent[] = [];
  fireTrigger(s, r, trigger, { pos: [0, 1, -5], dir: [0, 0, -1], depth: 1, ...ctx }, ev);
  return ev;
}
const matter = (ev: SimEvent[], kind: string) => ev.filter((e) => e.t === 'matter' && e.kind === kind);

describe('knockDown', () => {
  it('knocks an enemy over: it stops and does not reach the player until it stands up', () => {
    const r = recipe([{ kind: 'knockDown', power: 1 }]);
    const s = sim(r);
    const t = enemy(s, [0, 0, -4]);
    const ev = fire(s, r, { target: t });
    expect(matter(ev, 'knockDown')).toHaveLength(1);
    expect(t.status.down).toBeCloseTo(2, 5);
    const z0 = t.pos[2];
    const later = run(s, IDLE, 60);
    expect(Math.abs(t.pos[2] - z0)).toBeLessThan(0.05);
    expect(later.some((e) => e.t === 'playerHurt')).toBe(false);
    run(s, IDLE, 70);
    expect(t.status.down).toBeUndefined();
  });
  it('a boss only staggers', () => {
    const r = recipe([{ kind: 'knockDown', power: 1 }]);
    const s = sim(r);
    const b = enemy(s, [0, 0, -10], 'boss');
    fire(s, r, { target: b });
    expect(b.status.down).toBeCloseTo(0.3, 5);
  });
});

describe('glue', () => {
  it('slows with each stack and roots at three', () => {
    const r = recipe([{ kind: 'glue', power: 1 }]);
    const s = sim(r);
    const t = enemy(s, [0, 0, -15]);
    fire(s, r, { target: t });
    expect(t.statusPower.glueN).toBe(1);
    fire(s, r, { target: t });
    expect(t.statusPower.glueN).toBe(2);
    const ev = fire(s, r, { target: t });
    expect(matter(ev, 'root')).toHaveLength(1);
    expect(t.status.root).toBeGreaterThan(0);
    const before: Vec3 = [...t.pos];
    run(s, IDLE, 30);
    expect(Math.hypot(t.pos[0] - before[0], t.pos[2] - before[2])).toBeLessThan(0.05);
  });
});

describe('repelAura', () => {
  it('enemies inside walk out of it and do not hurt the player', () => {
    const r = recipe([{ kind: 'repelAura', radius: 4, durationS: 4 }]);
    const s = sim(r);
    const t = enemy(s, [0.5, 0, -1.5]);
    fire(s, r, { pos: [0, 1, -1], target: undefined });
    expect(s.patches.filter((p) => p.kind === 'repel')).toHaveLength(1);
    let far = 0;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 90; i++) { ev.push(...s.step(IDLE)); far = Math.max(far, Math.hypot(t.pos[0], t.pos[2] + 1)); }
    // It walks out to the edge of the patch (radius 4, less its own reach), never in to the player.
    expect(far).toBeGreaterThan(3.5);
    expect(ev.some((e) => e.t === 'playerHurt')).toBe(false);
  });
  it('a gun-level rule keeps one patch around the player', () => {
    const r = recipe([{ trigger: 'always', kind: 'repelAura', radius: 3, durationS: 1 }]);
    const s = sim(r);
    run(s, IDLE, 120);
    const mine = s.patches.filter((p) => p.kind === 'repel');
    expect(mine).toHaveLength(1);
    expect(mine[0]!.follow).toBe(true);
  });
});

describe('shatter', () => {
  it('the shot becomes small short-lived shards that skip the target it broke on', () => {
    const r = recipe([{ kind: 'shatter', count: 5 }]);
    const s = sim(r);
    const t = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1.6, -6], hp: 1000 }) - 1]!;
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 20));
    expect(matter(ev, 'shatter').length).toBeGreaterThanOrEqual(1);
    const shards = s.shots.filter((x) => x.recipe.projectile.shape === 'shard');
    expect(shards.length).toBeGreaterThanOrEqual(1);
    for (const sh of shards) expect(sh.hitIds).toContain(t.id);
    run(s, IDLE, 40);
    expect(s.shots.filter((x) => x.recipe.projectile.shape === 'shard')).toHaveLength(0);
  });
});

describe('puddle', () => {
  it('lies on the floor, slows and makes enemies slide', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'puddle', power: 1, radius: 3, durationS: 5 }]);
    const s = sim(r);
    fire(s, r, { pos: [0, 1.5, -8] }, 'onExpire');
    const p = s.patches[0]!;
    expect(p.kind).toBe('puddle');
    expect(p.pos[1]).toBeLessThan(0.1);
    const t = enemy(s, [0, 0, -9]);
    run(s, IDLE, 2);
    expect(t.status.slip).toBeGreaterThan(0);
    expect(t.status.slow).toBeGreaterThan(0);
  });
  it('is the colour of what made it (the payload model), else the gun\'s', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'puddle' }, { trigger: 'onExpire', kind: 'critter' }], { model: 'blob.goo.st.a.6b4423.462c17' });
    const s = sim(r);
    fire(s, r, { pos: [0, 1.5, -8] }, 'onExpire');
    expect(s.patches[0]!.color).toBe('#6b4423');
    expect(s.critters[0]!.color).toBe('#6b4423');
    const plain = recipe([{ trigger: 'onExpire', kind: 'puddle' }]);
    const s2 = sim(plain);
    fire(s2, plain, { pos: [0, 1.5, -8] }, 'onExpire');
    expect(s2.patches[0]!.color).toBe(plain.look.primary);
  });
  it('drops on a puddle top it up; at most MAX_PUDDLES', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'puddle', radius: 1, durationS: 5 }]);
    const s = sim(r);
    for (let i = 0; i < 10; i++) fire(s, r, { pos: [0.1 * i, 0.2, -8] }, 'onExpire');
    expect(s.patches).toHaveLength(1);
    for (let i = 0; i < 30; i++) fire(s, r, { pos: [i * 3 - 40, 0.2, 5] }, 'onExpire');
    expect(s.patches.filter((x) => x.kind === 'puddle').length).toBe(MAX_PUDDLES);
  });
  it('a fuel puddle goes up when fire touches it', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'puddle', radius: 2, durationS: 5, fuel: 1 }]);
    const s = sim(r);
    fire(s, r, { pos: [0, 0.2, -8] }, 'onExpire');
    const t = enemy(s, [0, 0, -8]);
    const hp = t.hp;
    const boom = recipe([{ kind: 'explode', power: 0.2, radius: 1 }]);
    const ev = fire(s, boom, { pos: [0.5, 0.5, -8] });
    expect(matter(ev, 'ignite')).toHaveLength(1);
    expect(s.patches).toHaveLength(0);
    expect(t.hp).toBeLessThan(hp);
    expect(t.status.burn).toBeGreaterThan(0);
  });
});

describe('gasCloud', () => {
  it('grows, drifts along the shot, lingers, and makes enemies inside flee (count 2)', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'gasCloud', radius: 3, durationS: 4, count: 2 }]);
    const s = sim(r);
    fire(s, r, { pos: [0, 1, -6], dir: [1, 0, 0] }, 'onExpire');
    const c = s.patches[0]!;
    expect(c.radius).toBeLessThan(1);
    run(s, IDLE, 30);
    expect(c.radius).toBeCloseTo(3, 5);
    expect(c.pos[0]).toBeGreaterThan(0.2);
    const t = enemy(s, [c.pos[0], 0, -6]);
    run(s, IDLE, 40);
    expect(t.status.fear ?? 0).toBeGreaterThan(0);
    run(s, IDLE, 200);
    expect(s.patches).toHaveLength(0);
  });
  it('count 1 chokes what is inside; at most MAX_CLOUDS', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'gasCloud', radius: 3, durationS: 4, count: 1 }]);
    const s = sim(r);
    const t = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -6], hp: 100 }) - 1]!;
    fire(s, r, { pos: [0, 1, -6] }, 'onExpire');
    run(s, IDLE, 60);
    expect(t.hp).toBeLessThan(100);
    for (let i = 0; i < 20; i++) fire(s, r, { pos: [i * 2 - 20, 1, 6] }, 'onExpire');
    expect(s.patches.length).toBe(MAX_CLOUDS);
  });
  it('a fuel cloud ignites from a burning shot passing through', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'gasCloud', radius: 3, durationS: 4, count: 2, fuel: 1 }]);
    const s = sim(recipe([{ kind: 'burn' }]));
    fire(s, r, { pos: [0, 1.6, -6] }, 'onExpire');
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 30));
    expect(matter(ev, 'ignite')).toHaveLength(1);
  });
});

describe('poison and blind', () => {
  it('poison deals damage over time and stacks to three', () => {
    const r = recipe([{ kind: 'poison', power: 1, durationS: 4 }]);
    const s = sim(r);
    const t = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -6], hp: 100 }) - 1]!;
    for (let i = 0; i < 5; i++) fire(s, r, { target: t });
    expect(t.statusPower.poisonN).toBe(3);
    run(s, IDLE, 60);
    expect(t.hp).toBeCloseTo(100 - 12, 0);
  });
  it('a blinded enemy wanders and does not hurt the player', () => {
    const r = recipe([{ kind: 'blind', durationS: 3 }]);
    const s = sim(r);
    const t = enemy(s, [0, 0, -2.5]);
    fire(s, r, { target: t });
    const ev = run(s, IDLE, 120);
    expect(ev.some((e) => e.t === 'playerHurt')).toBe(false);
  });
});

describe('critter', () => {
  it('a shot lands as a creature that runs at an enemy and bites it, then goes', () => {
    const r = recipe([{ kind: 'critter', durationS: 4, power: 1 }], { model: 'creature.flesh.so.a.e08040.804020' });
    const s = sim(r);
    const t = s.targets[s.addTarget({ kind: 'chaser', pos: [6, 1, -6], hp: 500 }) - 1]!;
    fire(s, r, { pos: [0, 1, -6] });
    expect(s.critters).toHaveLength(1);
    expect(s.critters[0]!.model).toBe('creature.flesh.so.a.e08040.804020');
    const ev = run(s, IDLE, Math.round(CRITTER_S[1] / DT) + 5);
    expect(matter(ev, 'bite').length).toBeGreaterThan(2);
    expect(t.hp).toBeLessThan(500);
    expect(s.critters).toHaveLength(0);
  });
  it('at most MAX_CRITTERS', () => {
    const r = recipe([{ kind: 'critter' }]);
    const s = sim(r);
    for (let i = 0; i < 12; i++) fire(s, r, { pos: [i, 1, -6] });
    expect(s.critters).toHaveLength(MAX_CRITTERS);
  });
});

describe('eat, slam, lunge', () => {
  it('eat heals a share of the damage dealt', () => {
    const r = recipe([{ kind: 'eat', power: 1 }]);
    const s = sim(r);
    s.player.pips = 2;
    fire(s, r, { damage: 100 });
    expect(s.player.pips).toBe(3);
  });
  it('slam pushes and stuns everything in its ring', () => {
    const r = recipe([{ kind: 'slam', radius: 3, power: 1 }]);
    const s = sim(r);
    const t = enemy(s, [2, 0, 0]);
    fire(s, r, { pos: [0, 1, 0] });
    expect(t.status.down).toBeGreaterThan(0);
    expect(t.vel[0]).toBeGreaterThan(5);
  });
  it('a lunging bite dashes the player at the enemy under the crosshair, then bites it', () => {
    const r = recipe([{ kind: 'eat' }], { speed: 30, lifeS: 0.15, damage: 30 }, { kind: 'melee', lunge: 4, rate: 1 });
    const s = sim(r);
    const t = s.targets[s.addTarget({ kind: 'chaser', pos: [0, 1, -6], hp: 500 }) - 1]!;
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 12));
    expect(matter(ev, 'lunge')).toHaveLength(1);
    // It stops inside the swing's reach of the body (melee.ts), not right up against it.
    expect(s.player.pos[2]).toBeLessThan(-2.5);
    expect(t.hp).toBeLessThan(500);
  });
  it('no target, no lunge', () => {
    const r = recipe([], {}, { kind: 'melee', lunge: 4 });
    const s = sim(r);
    run(s, HOLD, 1);
    expect(s.player.pos).toEqual([0, 0, 0]);
  });
});

describe('sliding flight', () => {
  it('drops to the floor, slides, rebounds off a wall and knocks over what it passes', () => {
    const r = recipe([], { speed: 20, lifeS: 6, size: 0.4, flight: ['sliding'] });
    const s = sim(r, { solids: [{ min: [-5, 0, -14], max: [5, 3, -13] }] });
    s.player.aim = [0, -0.05, -1];
    const a = s.targets[s.addTarget({ kind: 'chaser', pos: [0, 0.6, -6], hp: 500 }) - 1]!;
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 12));
    const shot = s.shots[0]!;
    expect(shot.pos[1]).toBeLessThan(0.3);
    const rest = run(s, IDLE, 90);
    expect([...ev, ...rest].some((e) => e.t === 'bounce')).toBe(true);
    expect(a.hp).toBeLessThan(500);
    expect([...ev, ...rest].some((e) => e.t === 'matter' && e.kind === 'knockDown' && e.target === a.id)).toBe(true);
    // After the wall it comes back toward the player.
    expect(s.shots[0]!.vel[2]).toBeGreaterThan(0);
  });
});

describe('sound wave shape', () => {
  it('widens as it goes and sweeps through every enemy in its path, shoving it', () => {
    const r = recipe([], { shape: 'wave', speed: 30, lifeS: 0.6, size: 0.5, damage: 5 });
    const s = sim(r);
    const a = enemy(s, [0, 0, -4]);
    const b = enemy(s, [1.2, 0, -9]);
    const ah = a.hp, bh = b.hp;
    run(s, HOLD, 1);
    run(s, IDLE, 30);
    expect(a.hp).toBeLessThan(ah);
    expect(b.hp).toBeLessThan(bh);
  });
});

describe('stream emitter', () => {
  it('fires a held arc of droplets that fall', () => {
    const r = recipe([], { speed: 25, gravity: 0, lifeS: 1.5, size: 0.1 }, { kind: 'stream', rate: 14, magazine: 100 });
    const s = sim(r);
    run(s, HOLD, 30);
    expect(s.shots.length).toBeGreaterThan(4);
    const low = Math.min(...s.shots.map((x) => x.vel[1]));
    expect(low).toBeLessThan(-1);
  });
});

describe('floatUp', () => {
  it('a shot with negative gravity rises', () => {
    const r = recipe([], { gravity: -0.4, speed: 10, lifeS: 2 });
    expect(r.projectile.gravity).toBe(-0.4);
    const s = sim(r);
    run(s, HOLD, 1);
    run(s, IDLE, 30);
    expect(s.shots[0]!.pos[1]).toBeGreaterThan(1.7);
  });
});

describe('determinism', () => {
  it('the same seed and inputs give the same matter', () => {
    const r = recipe([{ trigger: 'onExpire', kind: 'gasCloud', count: 2 }, { kind: 'critter' }, { trigger: 'onExpire', kind: 'puddle' }],
      { flight: ['sliding'], lifeS: 1 });
    const go = () => { const s = sim(r); enemy(s, [2, 0, -8]); run(s, HOLD, 200); return JSON.stringify([s.patches, s.critters, s.targets.map((t) => t.pos)]); };
    expect(go()).toBe(go());
  });
});
