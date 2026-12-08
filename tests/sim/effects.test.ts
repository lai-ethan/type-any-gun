import { describe, expect, it } from 'vitest';
import { EFFECT_KINDS, STARTER, normalize, type EffectKind, type Recipe, type Trigger } from '../../src/recipe/schema';
import { DT, Sim, type SimConfig } from '../../src/sim/sim';
import { MAX_CHAIN_EFFECTS, fireTrigger } from '../../src/sim/effects';
import { LEECH_COOLDOWN_S, MAX_ZONES } from '../../src/sim/effect-handlers';
import { hitPlayer } from '../../src/sim/enemies';
import type { FireInput, SimEvent, TriggerCtx, Vec3 } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const HOLD: FireInput = { held: true, pressed: false, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [], ...over };
}

interface RuleIn { trigger: Trigger; kind: EffectKind; power?: number; radius?: number; durationS?: number; count?: number; child?: unknown; everyS?: number }

function rule(r: RuleIn) {
  return {
    trigger: r.trigger,
    effect: { kind: r.kind, power: r.power ?? 1, radius: r.radius ?? 3, durationS: r.durationS ?? 2, count: r.count ?? 1, child: r.child },
    everyS: r.everyS ?? 1,
  };
}

/** A recipe (raw, not normalized) with the given rules on top of STARTER. */
function raw(rules: RuleIn[], projectile: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}) {
  return {
    ...STARTER,
    emitter: { ...STARTER.emitter, ...emitter },
    projectile: { ...STARTER.projectile, ...projectile },
    rules: rules.map(rule),
  };
}

function recipe(rules: RuleIn[], projectile: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize(raw(rules, projectile, emitter));
}

function sim(r: Recipe = recipe([]), over: Partial<SimConfig> = {}): Sim {
  const s = new Sim(config(over));
  s.setRecipe(r);
  return s;
}

function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}

function ofType<T extends SimEvent['t']>(events: SimEvent[], t: T): Extract<SimEvent, { t: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { t: T }> => e.t === t);
}

/** Runs the rules of `r` for `trigger` once, directly, with the given context. */
function fire(s: Sim, r: Recipe, ctx: Partial<TriggerCtx> = {}, trigger: Trigger = 'onHit'): SimEvent[] {
  const events: SimEvent[] = [];
  fireTrigger(s, r, trigger, { pos: [0, 1, 0], dir: [0, 0, -1], depth: 1, ...ctx }, events);
  return events;
}

/** A sim with one rule (power p, onHit) and the recipe that holds it. */
function one(kind: EffectKind, over: Partial<RuleIn> = {}): { s: Sim; r: Recipe } {
  const r = recipe([{ trigger: 'onHit', kind, ...over }]);
  return { s: sim(), r };
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

describe('effects: one test per kind', () => {
  it('spawn fires count copies of the child gun from the event point, at depth + 1', () => {
    const child = { ...STARTER, emitter: { ...STARTER.emitter, kind: 'spread', count: 3, spreadDeg: 0 }, projectile: { ...STARTER.projectile, damage: 5, speed: 20 } };
    const { s, r } = one('spawn', { count: 2, child });
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -1] }) - 1]!;
    const ev = fire(s, r, { pos: [1, 2, 3], dir: [0, 0, -5], target: tg, depth: 1 });
    expect(s.shots).toHaveLength(6);
    for (const sh of s.shots) {
      expect(sh.depth).toBe(2);
      expect(sh.recipe).toBe(r.rules[0]!.effect.child);
      expect(sh.pos).toEqual([1, 2, 3]);
      expect(sh.vel[2]).toBeCloseTo(-20, 9);
      expect(sh.damage).toBe(5);
      expect(sh.hitIds).toEqual([tg.id]); // children fly past the target that was hit
    }
    expect(ofType(ev, 'spawn')).toHaveLength(6);
  });

  it('spawn with no child fires the parent projectile at half size and damage, with no rules', () => {
    const { s, r } = one('spawn', { count: 2 });
    fire(s, r, { depth: 1 });
    expect(s.shots).toHaveLength(2);
    const sh = s.shots[0]!;
    expect(sh.damage).toBe(STARTER.projectile.damage / 2);
    expect(sh.radius).toBeCloseTo(STARTER.projectile.size / 4, 12);
    expect(sh.recipe.rules).toEqual([]);
    expect(sh.depth).toBe(2);
  });

  it('explode power 1 deals 40 within radius 3 and 0 outside', () => {
    const { s, r } = one('explode', { power: 1, radius: 3 });
    const inside = s.targets[s.addTarget({ kind: 'dummy', pos: [3.4, 1, 0] }) - 1]!; // surface 2.9 m from the point
    const outside = s.targets[s.addTarget({ kind: 'dummy', pos: [3.6, 1, 0] }) - 1]!; // surface 3.1 m away
    const ev = fire(s, r);
    expect(inside.hp).toBeCloseTo(60, 9);
    expect(outside.hp).toBe(100);
    expect(ofType(ev, 'hit')).toEqual([{ t: 'hit', target: inside.id, pos: [3.4, 1, 0], damage: 40 }]);
    const half = one('explode', { power: 0.5 });
    const t2 = half.s.targets[half.s.addTarget({ kind: 'dummy', pos: [0, 1, 1] }) - 1]!;
    fire(half.s, half.r);
    expect(t2.hp).toBeCloseTo(80, 9);
  });

  it('freeze power 0.5 holds velocity at zero for 1.5 s', () => {
    const { s, r } = one('freeze', { power: 0.5 });
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -1], vel: [3, 0, 0] }) - 1]!;
    fire(s, r, { target: tg });
    expect(tg.status.freeze).toBeCloseTo(1.5, 12);
    expect(tg.vel).toEqual([0, 0, 0]);
    for (let i = 0; i < 90; i++) {
      tg.vel[0] = 3; // as an enemy AI would every step
      s.step(IDLE);
      expect(tg.vel[0]).toBe(0);
    }
    expect(tg.status.freeze).toBeUndefined();
    tg.vel[0] = 3;
    s.step(IDLE);
    expect(tg.vel[0]).toBe(3);
  });

  it('burn power 1 deals 5/s for 3 s (15 in all)', () => {
    const { s, r } = one('burn', { power: 1 });
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -1] }) - 1]!;
    fire(s, r, { target: tg });
    run(s, IDLE, 60);
    expect(tg.hp).toBeCloseTo(95, 6);
    run(s, IDLE, 120);
    expect(tg.hp).toBeCloseTo(85, 6);
    expect(tg.status.burn).toBeUndefined();
    run(s, IDLE, 60);
    expect(tg.hp).toBeCloseTo(85, 6);
  });

  it('shock chains to 3 targets within 6 m at half the hit damage', () => {
    const { s, r } = one('shock');
    const hit = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, 0] }) - 1]!;
    const a = s.targets[s.addTarget({ kind: 'dummy', pos: [4, 1, 0] }) - 1]!;
    const b = s.targets[s.addTarget({ kind: 'dummy', pos: [9, 1, 0] }) - 1]!; // 5 m from a, 9 m from the hit
    const c = s.targets[s.addTarget({ kind: 'dummy', pos: [14, 1, 0] }) - 1]!;
    const d = s.targets[s.addTarget({ kind: 'dummy', pos: [19, 1, 0] }) - 1]!; // a 4th hop: never reached
    const far = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, 30] }) - 1]!;
    const ev = fire(s, r, { pos: [0, 1, 0], target: hit, damage: 20 });
    expect(hit.hp).toBe(100);
    expect([a.hp, b.hp, c.hp]).toEqual([90, 90, 90]);
    expect(d.hp).toBe(100);
    expect(far.hp).toBe(100);
    expect(ofType(ev, 'hit').map((h) => h.target)).toEqual([a.id, b.id, c.id]);
    expect(ofType(ev, 'effect')[0]).toMatchObject({ kind: 'shock', radius: 6 });
  });

  it('pull and push give 12p m/s toward / away from the point within radius', () => {
    for (const kind of ['pull', 'push'] as const) {
      const { s, r } = one(kind, { power: 0.5, radius: 4 });
      const near = s.targets[s.addTarget({ kind: 'dummy', pos: [3, 1, 0] }) - 1]!;
      const out = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, 5] }) - 1]!;
      fire(s, r, { pos: [0, 1, 0] });
      expect(near.vel[0]).toBeCloseTo(kind === 'pull' ? -6 : 6, 12);
      expect(near.vel[1]).toBe(0);
      expect(out.vel).toEqual([0, 0, 0]);
    }
  });

  it('swap exchanges positions and emits playerMove', () => {
    const { s, r } = one('swap');
    s.player.pos = [1, 0, 2];
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [5, 1, -7] }) - 1]!;
    const ev = fire(s, r, { target: tg });
    expect(s.player.pos).toEqual([5, 0, -7]);
    expect(tg.pos).toEqual([1, 1, 2]);
    expect(ofType(ev, 'playerMove')).toEqual([{ t: 'playerMove', pos: [5, 0, -7], vel: [0, 0, 0] }]);
  });

  it('shrink halves the target for 4 s and it takes ×1.5 damage meanwhile', () => {
    const r = recipe([{ trigger: 'onHit', kind: 'shrink' }, { trigger: 'onKill', kind: 'explode', power: 1, radius: 0 }]);
    const s = sim();
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -1] }) - 1]!;
    fire(s, r, { target: tg });
    expect(tg.radius).toBe(0.25);
    fire(s, r, { target: tg }); // refresh: not halved again
    expect(tg.radius).toBe(0.25);
    fire(s, r, { pos: tg.pos }, 'onKill');
    expect(tg.hp).toBeCloseTo(40, 9); // 40 × 1.5
    run(s, IDLE, 239);
    expect(tg.radius).toBe(0.25);
    run(s, IDLE, 1);
    expect(tg.radius).toBe(0.5);
    expect(tg.status.shrink).toBeUndefined();
    fire(s, r, { pos: tg.pos }, 'onKill');
    expect(tg.hp).toBeCloseTo(0, 9); // plain 40 now
  });

  it('grow makes the projectile size ×(1+p) over its life', () => {
    const r = recipe([{ trigger: 'onFire', kind: 'grow', power: 1 }], { lifeS: 2, speed: 2 });
    const s = sim(r);
    s.step(PRESS);
    const sh = s.shots[0]!;
    const r0 = STARTER.projectile.size / 2;
    run(s, IDLE, 59); // age 1 s
    s.step(IDLE); // growth is applied at the start of a step, from the age so far
    expect(sh.radius).toBeCloseTo(r0 * 1.5, 9);
    run(s, IDLE, 59);
    expect(sh.radius).toBeCloseTo(r0 * (1 + 119 / 120), 9);
  });

  it('slowTime runs enemies at 0.3 speed for 2p s', () => {
    const { s, r } = one('slowTime', { power: 1 });
    fire(s, r);
    expect(s.timeScale).toBe(0.3);
    run(s, IDLE, 119);
    expect(s.timeScale).toBe(0.3);
    run(s, IDLE, 1);
    expect(s.timeScale).toBe(1);
  });

  it('split turns the shot into count pieces at ±15°, each 1.2/count of its damage', () => {
    const r = recipe([{ trigger: 'onFire', kind: 'split', count: 3 }]);
    const s = sim(r);
    const ev = s.step(PRESS);
    // The original is gone; three pieces at depth 2.
    expect(s.shots).toHaveLength(3);
    expect(ofType(ev, 'spawn')).toHaveLength(4);
    const yaw = s.shots.map((sh) => (Math.atan2(sh.vel[0], -sh.vel[2]) * 180) / Math.PI).sort((a, b) => a - b);
    expect(yaw[0]).toBeCloseTo(-15, 9);
    expect(yaw[1]).toBeCloseTo(0, 9);
    expect(yaw[2]).toBeCloseTo(15, 9);
    for (const sh of s.shots) {
      expect(sh.depth).toBe(2);
      expect(sh.damage).toBeCloseTo(12 * 1.2 / 3, 12);
      expect(len(sh.vel)).toBeCloseTo(60, 9);
    }
    // count is clamped to 2..5
    const two = sim(recipe([{ trigger: 'onFire', kind: 'split', count: 1 }]));
    two.step(PRESS);
    expect(two.shots).toHaveLength(2);
    expect(two.shots[0]!.damage).toBeCloseTo(12 * 0.6, 12);
    const five = sim(recipe([{ trigger: 'onFire', kind: 'split', count: 9 }]));
    five.step(PRESS);
    expect(five.shots).toHaveLength(5);
  });

  it('teleport stands the player on the ground at the event point and emits playerMove', () => {
    const { s, r } = one('teleport');
    s.player.vel = [3, 0, 3];
    const ev = fire(s, r, { pos: [4, 2.5, -9] });
    expect(s.player.pos).toEqual([4, 0, -9]);
    expect(s.player.vel).toEqual([0, 0, 0]);
    expect(ofType(ev, 'playerMove')).toHaveLength(1);
    expect(ofType(ev, 'playerMove')[0]!.pos).toEqual(s.player.pos);
  });

  it('teleport never lands inside a wall, an enemy or outside the arena, and moves once per burst', () => {
    const r = recipe([{ trigger: 'onHit', kind: 'teleport' }]);
    const s = sim(r, { bounds: { min: [-20, 0, -20], max: [20, 30, 20] }, solids: [{ min: [-2, 0, -12], max: [2, 4, -10] }] });
    // A shot flying −z hits the wall's near face: the player lands in front of it, clear of it.
    fire(s, r, { pos: [0, 1, -10], dir: [0, 0, -1] });
    expect(s.player.pos[2]).toBeGreaterThanOrEqual(-10 + 0.4);
    expect(s.player.pos[2]).toBeLessThan(-8);
    // A second impact in the same instant (a shotgun's other pellets) does not move the player again.
    const z = s.player.pos[2];
    expect(ofType(fire(s, r, { pos: [8, 1, 8], dir: [0, 0, 1] }), 'playerMove')).toHaveLength(0);
    expect(s.player.pos[2]).toBe(z);
    for (let i = 0; i < 30; i++) s.step(IDLE);
    // Past the arena's edge: stepped back inside.
    fire(s, r, { pos: [0, 1, 20], dir: [0, 0, 1] });
    expect(s.player.pos[2]).toBeLessThanOrEqual(19.5);
    for (let i = 0; i < 30; i++) s.step(IDLE);
    // On an enemy: short of it, not inside it.
    const id = s.addTarget({ kind: 'dummy', pos: [10, 0, 0], hp: 100, radius: 0.5 });
    const t = s.targets.find((x) => x.id === id)!;
    fire(s, r, { pos: [10, 1, 0], dir: [1, 0, 0], target: t });
    expect(Math.hypot(s.player.pos[0] - 10, s.player.pos[2])).toBeGreaterThanOrEqual(1.1);
    expect(Math.hypot(s.player.pos[0] - 10, s.player.pos[2])).toBeLessThan(2);
  });

  it('heal is limited to once per 10 s and never above 5 pips', () => {
    const { s, r } = one('heal');
    s.player.pips = 3;
    fire(s, r);
    expect(s.player.pips).toBe(4);
    fire(s, r);
    expect(s.player.pips).toBe(4);
    run(s, IDLE, 599);
    fire(s, r);
    expect(s.player.pips).toBe(4);
    run(s, IDLE, 1);
    fire(s, r);
    expect(s.player.pips).toBe(5);
    run(s, IDLE, 600);
    fire(s, r);
    expect(s.player.pips).toBe(5);
  });

  it('shield gives a 5 s shield that absorbs the next hit', () => {
    const { s, r } = one('shield');
    fire(s, r);
    expect(s.player.shieldS).toBe(5);
    run(s, IDLE, 299);
    expect(s.player.shieldS).toBeGreaterThan(0);
    run(s, IDLE, 1);
    expect(s.player.shieldS).toBe(0);
    // The next enemy hit is absorbed: no pip lost, the shield is used up.
    fire(s, r);
    const ev: SimEvent[] = [];
    hitPlayer(s, ev);
    expect(s.player.pips).toBe(5);
    expect(s.player.shieldS).toBe(0);
    expect(ev).toEqual([{ t: 'playerHurt', pips: 5, absorbed: true }]);
  });

  it('zone deals 8p/s within radius for durationS', () => {
    const { s, r } = one('zone', { power: 1, radius: 3, durationS: 2 });
    const inside = s.targets[s.addTarget({ kind: 'dummy', pos: [2, 1, 0] }) - 1]!;
    const outside = s.targets[s.addTarget({ kind: 'dummy', pos: [4, 1, 0] }) - 1]!;
    fire(s, r, { pos: [0, 1, 0] });
    expect(s.zones).toHaveLength(1);
    run(s, IDLE, 119);
    expect(s.zones).toHaveLength(1);
    run(s, IDLE, 1);
    expect(s.zones).toHaveLength(0);
    expect(inside.hp).toBeCloseTo(84, 6);
    expect(outside.hp).toBe(100);
    run(s, IDLE, 60);
    expect(inside.hp).toBeCloseTo(84, 6);
  });

  it(`zones are capped at ${MAX_ZONES}, oldest removed`, () => {
    const { s, r } = one('zone', { durationS: 5 });
    for (let i = 0; i < 30; i++) fire(s, r, { pos: [i, 0, 0] });
    expect(s.zones).toHaveLength(MAX_ZONES);
    expect(s.zones[0]!.pos[0]).toBe(30 - MAX_ZONES);
  });

  it('charm sets the charm status for 4p s', () => {
    const { s, r } = one('charm', { power: 0.5 });
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -1] }) - 1]!;
    fire(s, r, { target: tg });
    expect(tg.status.charm).toBeCloseTo(2, 12);
    run(s, IDLE, 119);
    expect(tg.status.charm).toBeGreaterThan(0);
    run(s, IDLE, 1);
    expect(tg.status.charm).toBeUndefined();
  });

  it('damageBoost: shots deal ×(1+p) damage for 3 s', () => {
    const { s, r } = one('damageBoost', { power: 1 });
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] }) - 1]!;
    fire(s, r);
    expect(ofType([...s.step(PRESS), ...run(s, IDLE, 20)], 'hit')[0]!.damage).toBe(24);
    expect(tg.hp).toBe(76);
    run(s, IDLE, 180 - 21);
    expect(s.damageBoostS).toBe(0);
    expect(ofType([...s.step(PRESS), ...run(s, IDLE, 20)], 'hit')[0]!.damage).toBe(12);
  });

  it('rateBoost: the gun fires at rate ×(1+p) for 3 s', () => {
    const { s, r } = one('rateBoost', { power: 1 });
    s.setRecipe(recipe([], {}, { rate: 4, magazine: 200 }));
    fire(s, r);
    const boosted = ofType(run(s, HOLD, 60), 'fire').length;
    expect(boosted).toBe(8);
    run(s, IDLE, 180);
    expect(s.rateBoostS).toBe(0);
    expect(ofType(run(s, HOLD, 60), 'fire').length).toBe(4);
  });

  it('recoilJump launches the player opposite the aim at 10p m/s', () => {
    const { s, r } = one('recoilJump', { power: 0.5 });
    s.player.aim = [0, -0.6, -0.8];
    s.player.pos = [1, 0, 1];
    const ev = fire(s, r);
    expect(s.player.vel[0]).toBeCloseTo(0, 12);
    expect(s.player.vel[1]).toBeCloseTo(3, 12);
    expect(s.player.vel[2]).toBeCloseTo(4, 12);
    expect(ofType(ev, 'playerMove')).toEqual([{ t: 'playerMove', pos: [1, 0, 1], vel: s.player.vel }]);
  });

  it('ricochet retargets the nearest enemy once', () => {
    const r = recipe([{ trigger: 'onHit', kind: 'ricochet' }]);
    const s = sim(r);
    const a = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10] }) - 1]!;
    const b = s.targets[s.addTarget({ kind: 'dummy', pos: [6, 1.6, -10] }) - 1]!;
    const c = s.targets[s.addTarget({ kind: 'dummy', pos: [12, 1.6, -10] }) - 1]!;
    const ev = [...s.step(PRESS), ...run(s, IDLE, 60)];
    expect(ofType(ev, 'hit').map((h) => h.target)).toEqual([a.id, b.id]);
    expect([a.hp, b.hp, c.hp]).toEqual([88, 88, 100]); // once only: the shot stops at b
    expect(s.shots).toHaveLength(0);
  });

  it('leech heals +1 pip per 500/p damage dealt, at most one every LEECH_COOLDOWN_S, never above 5', () => {
    const r = recipe([{ trigger: 'onHit', kind: 'leech', power: 1 }], { damage: 100 });
    const s = sim(r);
    s.player.pips = 3;
    for (let i = 0; i < 12; i++) s.addTarget({ kind: 'dummy', pos: [0, 1.6, -5 - i * 2], hp: 1000 });
    s.setRecipe(recipe([{ trigger: 'onHit', kind: 'leech', power: 1 }], { damage: 100, flight: ['piercing'] }));
    s.step(PRESS); // one piercing shot, 5 hits of 100
    run(s, IDLE, 30);
    expect(s.player.pips).toBe(4);
    run(s, IDLE, 15);
    s.step(PRESS);
    run(s, IDLE, 30);
    // A second pip's worth inside the cooldown waits (the credit holds at one pip) and heals once it is over.
    expect(s.player.pips).toBe(4);
    run(s, IDLE, Math.ceil(LEECH_COOLDOWN_S / DT));
    s.step(PRESS);
    run(s, IDLE, 30);
    expect(s.player.pips).toBe(5);
    run(s, IDLE, Math.ceil(LEECH_COOLDOWN_S / DT));
    run(s, IDLE, 15);
    s.step(PRESS);
    run(s, IDLE, 30);
    expect(s.player.pips).toBe(5);
    // power 0.5: 1000 damage per pip
    const h = sim(recipe([{ trigger: 'onHit', kind: 'leech', power: 0.5 }]));
    h.player.pips = 1;
    fire(h, h.recipe, { damage: 999 });
    expect(h.player.pips).toBe(1);
    fire(h, h.recipe, { damage: 1 });
    expect(h.player.pips).toBe(2);
  });

  it('mark: the target takes +50p % damage for 5 s', () => {
    const r = recipe([{ trigger: 'onHit', kind: 'mark', power: 1 }]);
    const boom = recipe([{ trigger: 'onHit', kind: 'explode', power: 1, radius: 0 }]);
    const s = sim();
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], hp: 1000 }) - 1]!;
    fire(s, r, { target: tg });
    expect(tg.status.mark).toBe(5);
    expect(ofType(fire(s, boom, { pos: tg.pos }), 'hit')[0]!.damage).toBeCloseTo(60, 12);
    // Shots too: 12 × 1.5.
    expect(ofType([...s.step(PRESS), ...run(s, IDLE, 20)], 'hit')[0]!.damage).toBe(18);
    run(s, IDLE, 300 - 22);
    expect(tg.status.mark).toBeGreaterThan(0);
    run(s, IDLE, 1);
    expect(tg.status.mark).toBeUndefined();
    expect(ofType(fire(s, boom, { pos: tg.pos }), 'hit')[0]!.damage).toBe(40);
    // power 0.5 is +25 %
    const h = sim();
    const t2 = h.targets[h.addTarget({ kind: 'dummy', pos: [0, 1, 0] }) - 1]!;
    fire(h, recipe([{ trigger: 'onHit', kind: 'mark', power: 0.5 }]), { target: t2 });
    expect(ofType(fire(h, boom, { pos: t2.pos }), 'hit')[0]!.damage).toBeCloseTo(50, 12);
  });

  it('gravityFlip floats enemies in radius 3 m up for 3 s', () => {
    const { s, r } = one('gravityFlip', { radius: 4 });
    const a = s.targets[s.addTarget({ kind: 'dummy', pos: [2, 1, 0] }) - 1]!;
    const out = s.targets[s.addTarget({ kind: 'dummy', pos: [8, 1, 0] }) - 1]!;
    fire(s, r, { pos: [0, 1, 0] });
    expect(a.status.float).toBe(3);
    expect(a.pos[1]).toBe(4);
    expect(out.pos[1]).toBe(1);
    run(s, IDLE, 179);
    expect(a.pos[1]).toBe(4);
    run(s, IDLE, 1);
    expect(a.pos[1]).toBe(1);
    expect(a.status.float).toBeUndefined();
  });

  it('confetti changes no state', () => {
    const { s, r } = one('confetti');
    s.addTarget({ kind: 'dummy', pos: [0, 1, -1] });
    s.spawnShot(s.recipe, [0, 1, 0], [0, 0, -1], 1, false);
    const before = JSON.stringify([s.player, s.targets, s.shots, s.zones, s.timeScale, s.damageBoostS, s.rateBoostS]);
    const ev = fire(s, r, { target: s.targets[0], shot: s.shots[0] });
    expect(ev).toEqual([{ t: 'effect', kind: 'confetti', pos: [0, 1, 0], radius: 0 }]);
    expect(JSON.stringify([s.player, s.targets, s.shots, s.zones, s.timeScale, s.damageBoostS, s.rateBoostS])).toBe(before);
  });

  it('every effect kind emits one effect event with its kind first', () => {
    for (const kind of EFFECT_KINDS) {
      const { s, r } = one(kind, { radius: 5 });
      const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1, -1] }) - 1]!;
      const ev = fire(s, r, { pos: [1, 2, 3], target: tg, damage: 10 });
      const fx = ofType(ev, 'effect');
      expect(fx, kind).toHaveLength(1);
      expect(ev[0], kind).toEqual(fx[0]);
      expect(fx[0]!.kind).toBe(kind);
      expect(fx[0]!.pos).toEqual([1, 2, 3]);
      const areal = ['explode', 'pull', 'push', 'zone', 'gravityFlip', 'repelAura', 'puddle', 'gasCloud', 'slam'].includes(kind);
      expect(fx[0]!.radius, kind).toBe(areal ? 5 : kind === 'shock' ? 6 : 0);
    }
  });
});

describe('target effects without a target', () => {
  it('apply to every living target within radius of the event point', () => {
    const { s, r } = one('freeze', { radius: 2 });
    const a = s.targets[s.addTarget({ kind: 'dummy', pos: [1, 1, 0] }) - 1]!;
    const b = s.targets[s.addTarget({ kind: 'dummy', pos: [5, 1, 0] }) - 1]!;
    const ev = fire(s, r, { pos: [0, 1, 0] }); // onHit with no target, as on an expiry
    expect(a.status.freeze).toBeGreaterThan(0);
    expect(b.status.freeze).toBeUndefined();
    expect(ofType(ev, 'effect')[0]!.radius).toBe(2);
  });
});

describe('nesting', () => {
  it('a shot hit carries its own recipe look.primary; a child spawned on hit carries the child colour', () => {
    const child = {
      ...STARTER,
      look: { ...STARTER.look, primary: '#12ab34' },
      projectile: { ...STARTER.projectile, damage: 5 },
    };
    const r = normalize({ ...raw([{ trigger: 'onHit', kind: 'spawn', count: 1, child }]), look: { ...STARTER.look, primary: '#ff0066' } });
    const s = sim(r);
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], radius: 1, hp: 1000 });
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -16], radius: 1, hp: 1000 });
    const hits = ofType([...s.step(PRESS), ...run(s, IDLE, 40)], 'hit');
    expect(hits.find((h) => h.damage === 12)?.color).toBe('#ff0066');
    expect(hits.find((h) => h.damage === 5)?.color).toBe('#12ab34');
  });

  it('shotgun of shotguns: each parent pellet spawns child pellets on hit', () => {
    const child = {
      ...STARTER,
      emitter: { ...STARTER.emitter, kind: 'spread', count: 3, spreadDeg: 20 },
      projectile: { ...STARTER.projectile, damage: 5 },
    };
    const r = recipe([{ trigger: 'onHit', kind: 'spawn', count: 1, child }], {}, { kind: 'spread', count: 4, spreadDeg: 6 });
    const s = sim(r);
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], radius: 2, hp: 1000 }) - 1]!;
    const ev = [...s.step(PRESS), ...run(s, IDLE, 10)];
    expect(ofType(ev, 'hit').filter((h) => h.damage === 12)).toHaveLength(4);
    const kids = s.shots.filter((sh) => sh.depth === 2);
    expect(kids).toHaveLength(12);
    expect(ofType(ev, 'spawn')).toHaveLength(16);
    for (const k of kids) {
      expect(k.recipe).toBe(s.recipe.rules[0]!.effect.child);
      expect(k.hitIds).toContain(tg.id);
    }
    // Children leave the parent's target alone and fly on.
    expect(tg.hp).toBe(1000 - 48);
  });

  it('depth 3 children do not spawn further', () => {
    const c3 = raw([{ trigger: 'onFire', kind: 'spawn' }, { trigger: 'onFire', kind: 'split', count: 3 }]);
    const c2 = raw([{ trigger: 'onFire', kind: 'spawn', child: c3 }]);
    const r = recipe([{ trigger: 'onFire', kind: 'spawn', child: c2 }]);
    const s = sim(r);
    const ev = s.step(PRESS);
    expect(s.shots.map((sh) => sh.depth).sort()).toEqual([1, 2, 3]);
    expect(ofType(ev, 'effect').map((e) => e.kind)).toEqual(['spawn', 'spawn']);
    run(s, IDLE, 200);
    expect(Math.max(0, ...s.shots.map((sh) => sh.depth))).toBeLessThanOrEqual(3);
  });

  it('a child shot fires its own recipe rules, not the parent rules', () => {
    const child = raw([{ trigger: 'onHit', kind: 'confetti' }]);
    const r = recipe([{ trigger: 'onFire', kind: 'spawn', child }, { trigger: 'onHit', kind: 'explode', power: 0.1 }]);
    const s = sim(r);
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -10], radius: 0.4, hp: 1000 });
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -40], radius: 0.4, hp: 1000 });
    const ev = [...s.step(PRESS), ...run(s, IDLE, 60)];
    // The gun shot hits the first dummy (explode); the child, spawned at the muzzle, also hits it first: confetti.
    const kinds = ofType(ev, 'effect').map((e) => e.kind);
    expect(kinds.filter((k) => k === 'explode')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'confetti')).toHaveLength(1);
  });

  it(`one event runs at most ${MAX_CHAIN_EFFECTS} effects`, () => {
    // onKill explode with 100 targets in a line, each kill setting off the next.
    const r = recipe([{ trigger: 'onKill', kind: 'explode', power: 1, radius: 0.6 }]);
    const s = sim(r);
    for (let i = 0; i < 100; i++) s.addTarget({ kind: 'dummy', pos: [i, 1, 0], hp: 30, radius: 0.5 });
    const ev = fire(s, r, { pos: [-1, 1, 0], target: s.targets[0] }, 'onKill');
    expect(ofType(ev, 'effect')).toHaveLength(MAX_CHAIN_EFFECTS);
    // The next originating event gets a fresh budget.
    expect(ofType(fire(s, r, { pos: [-1, 1, 0] }, 'onKill'), 'effect')).toHaveLength(1);
  });
});

describe('time-based and gun-level triggers', () => {
  it('onTimer fires every everyS while the gun is equipped', () => {
    const r = recipe([{ trigger: 'onTimer', kind: 'confetti', everyS: 0.5 }, { trigger: 'onTimer', kind: 'heal', everyS: 2 }]);
    const s = sim(r);
    const counts = (ev: SimEvent[]) => ofType(ev, 'effect').map((e) => e.kind);
    const steps: number[] = [];
    for (let i = 0; i < 180; i++) if (counts(s.step(IDLE)).includes('confetti')) steps.push(i);
    expect(steps).toEqual([29, 59, 89, 119, 149, 179]);
    s.setRecipe(recipe([]));
    expect(ofType(run(s, IDLE, 120), 'effect')).toHaveLength(0);
    // Re-equipping starts the timer over.
    s.setRecipe(r);
    expect(counts(run(s, IDLE, 29))).toEqual([]);
    expect(counts(s.step(IDLE))).toEqual(['confetti']);
  });

  it('onTimer effects fire at the muzzle along the aim', () => {
    const s = sim(recipe([{ trigger: 'onTimer', kind: 'spawn', everyS: 0.2 }]));
    s.player.pos = [3, 0, 4];
    s.player.aim = [1, 0, 0];
    run(s, IDLE, 12);
    expect(s.shots).toHaveLength(1);
    expect(s.shots[0]!.depth).toBe(2);
    expect(s.shots[0]!.vel[0]).toBeGreaterThan(0);
    expect(dist(ofType(run(s, IDLE, 12), 'effect')[0]!.pos, [3.5, 1.6, 4])).toBeLessThan(1e-12);
  });

  it('whenLowHealth only fires at 2 pips or fewer, at 2 per second', () => {
    const s = sim(recipe([{ trigger: 'whenLowHealth', kind: 'confetti' }]));
    s.player.pips = 3;
    expect(ofType(run(s, IDLE, 120), 'effect')).toHaveLength(0);
    s.player.pips = 2;
    expect(ofType(run(s, IDLE, 120), 'effect')).toHaveLength(4);
    s.player.pips = 1;
    expect(ofType(run(s, IDLE, 60), 'effect')).toHaveLength(2);
    s.player.pips = 5;
    expect(ofType(run(s, IDLE, 60), 'effect')).toHaveLength(0);
  });

  it('whileHeld fires while the button is down, at most 10 per second', () => {
    const s = sim(recipe([{ trigger: 'whileHeld', kind: 'confetti' }]));
    expect(ofType(run(s, IDLE, 60), 'effect')).toHaveLength(0);
    expect(ofType(run(s, HOLD, 60), 'effect')).toHaveLength(10);
    // Tapping cannot beat the limit.
    let n = 0;
    for (let i = 0; i < 60; i++) n += ofType(s.step(i % 2 ? IDLE : PRESS), 'effect').length;
    expect(n).toBeLessThanOrEqual(10);
  });

  it('whenAirborne fires twice a second while airborne', () => {
    const s = sim(recipe([{ trigger: 'whenAirborne', kind: 'confetti' }]));
    expect(ofType(run(s, IDLE, 60), 'effect')).toHaveLength(0);
    s.player.airborne = true;
    expect(ofType(run(s, IDLE, 60), 'effect')).toHaveLength(2);
  });

  it('onEmpty, onReload and onDamaged fire the equipped recipe at the muzzle', () => {
    const r = recipe(
      [{ trigger: 'onEmpty', kind: 'confetti' }, { trigger: 'onReload', kind: 'heal' }, { trigger: 'onDamaged', kind: 'shield' }],
      {}, { magazine: 1, selfDamage: 1 },
    );
    const s = sim(r);
    const ev = s.step(PRESS);
    expect(ofType(ev, 'effect').map((e) => e.kind)).toEqual(['shield', 'confetti', 'heal']);
    for (const e of ofType(ev, 'effect')) expect(e.pos).toEqual([0, 1.6, -0.5]);
    expect(s.player.shieldS).toBeCloseTo(5 - 1 / 60, 12); // already ticked once this step
  });

  it('onBounce, onExpire and onKill fire the shot recipe at the event', () => {
    const r = recipe(
      [{ trigger: 'onBounce', kind: 'confetti' }, { trigger: 'onExpire', kind: 'mark', radius: 0 }, { trigger: 'onKill', kind: 'zone' }],
      { flight: ['bouncing'], speed: 60, lifeS: 3 },
    );
    const s = sim(r, { bounds: { min: [-5, 0, -5], max: [5, 10, 5] } });
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, 3], hp: 12 });
    const ev = [...s.step(PRESS), ...run(s, IDLE, 200)];
    const kinds = ofType(ev, 'effect').map((e) => e.kind);
    expect(kinds[0]).toBe('confetti'); // bounced off the far wall
    expect(kinds).toContain('zone'); // killed the dummy behind the player on the way back
    expect(ofType(ev, 'kill')).toHaveLength(1);
  });
});

describe('runaway guards', () => {
  it('a step stays finite with every effect kind on every trigger', () => {
    const rules: RuleIn[] = [];
    const kinds = [...EFFECT_KINDS];
    for (let i = 0; i < 8; i++) rules.push({ trigger: (['onFire', 'onHit', 'onBounce', 'onKill', 'onExpire', 'onTimer', 'whileHeld', 'whenAirborne'] as Trigger[])[i]!, kind: kinds[(i * 3) % kinds.length]!, count: 4, everyS: 0.2 });
    const s = sim(recipe(rules, { flight: ['bouncing', 'homing'], lifeS: 3 }, { kind: 'spread', count: 6, spreadDeg: 30, rate: 10, magazine: 200 }), { bounds: { min: [-15, 0, -15], max: [15, 8, 15] } });
    s.player.airborne = true;
    for (let i = 0; i < 20; i++) s.addTarget({ kind: 'dummy', pos: [-10 + i, 1, -8], hp: 400 });
    for (let i = 0; i < 600; i++) {
      s.step(HOLD);
      expect(s.shots.length).toBeLessThanOrEqual(400);
    }
    expect(s.shots.every((sh) => [...sh.pos, ...sh.vel, sh.radius].every(Number.isFinite))).toBe(true);
    expect([...s.player.pos, ...s.player.vel].every(Number.isFinite)).toBe(true);
  });
});
