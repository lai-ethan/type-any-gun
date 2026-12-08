// Regressions from the code review of the enemy sim: healers and bosses, deaths
// near the enemy cap, drops, barrels as targets, contact through bridges, the
// boss's phase after healing, calm (no harm) outside a fight, a child shot
// bigger than its parent released off a wall, and per-step reuse.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type EffectKind, type Recipe, type Rule, type Trigger } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, Sim, type SimConfig } from '../../src/sim/sim';
import { fireTrigger } from '../../src/sim/effects';
import {
  BARREL_HP, BOSS_RING, HEALER_MAX_HP, MAX_ENEMIES, ORB_RADIUS, SPLIT_COUNT, kindOf, spawnBarrel, spawnEnemy,
} from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import { sightClear } from '../../src/sim/nav';
import { makeRng } from '../../src/sim/rng';
import { isEnemyTarget, type AABB, type FireInput, type SimEvent, type Target, type Vec3 } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const PRESS: FireInput = { held: true, pressed: true, reload: false };
const BOUNDS: AABB = { min: [-30, 0, -30], max: [30, 20, 30] };

function sim(over: Partial<SimConfig> = {}): Sim {
  const s = new Sim({ seed: 1, bounds: BOUNDS, solids: [], ...over });
  s.player.pos = [0, 0, 0];
  return s;
}
function run(s: Sim, n: number, input: FireInput = IDLE): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}
const byId = (s: Sim, id: number): Target => s.targets.find((t) => t.id === id)!;
const alive = (s: Sim, kind?: string) => s.targets.filter((t) => t.alive && t.kind !== 'dummy' && (kind === undefined || kindOf(t) === kind));
const rule = (trigger: Trigger, kind: EffectKind, over: Partial<Rule['effect']> = {}): Rule =>
  ({ trigger, effect: { kind, power: 1, radius: 5, durationS: 2, count: 1, ...over }, everyS: 1 });
const gun = (rules: Rule[], projectile: Partial<Recipe['projectile']> = {}): Recipe =>
  normalize({ ...STARTER, emitter: { ...STARTER.emitter, spreadDeg: 0 }, projectile: { ...STARTER.projectile, lifeS: 3, ...projectile }, rules });
/** A plain range dummy (no variant). */
const dummy = (s: Sim, pos: Vec3): Target => byId(s, s.addTarget({ kind: 'dummy', pos, hp: 1000, radius: 0.5 }));
const kill = (t: Target) => { t.hp = 0; t.alive = false; };

describe('healers', () => {
  it('never heal a boss: two healers in room 12 cannot keep it alive', () => {
    const s = sim();
    s.player.pos = [0, 0, 28];
    const boss = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 12));
    boss.ai!.fireS = 1e9; boss.ai!.spawnS = 1e9;
    spawnEnemy(s, 'healer', [2.5, 0, -20], 12);
    spawnEnemy(s, 'healer', [-2.5, 0, -20], 12);
    boss.hp = boss.maxHp * 0.8;
    const before = boss.hp;
    for (let i = 0; i < 60 * 5; i++) { s.player.invulnS = 1e9; s.step(IDLE); }
    expect(boss.hp).toBe(before);
  });

  it('never heal a mini-boss', () => {
    const s = sim();
    s.player.pos = [0, 0, 28];
    const mb = byId(s, spawnEnemy(s, 'chaser', [0, 0, -20], 6, 'miniboss'));
    spawnEnemy(s, 'healer', [2.5, 0, -20], 6);
    for (let i = 0; i < 60 * 3; i++) {
      s.player.invulnS = 1e9;
      mb.hp = mb.maxHp * 0.5;
      const was = mb.hp;
      s.step(IDLE);
      expect(mb.hp).toBe(was);
    }
  });

  it('heal at most HEALER_MAX_HP (15) a tick, even on a big elite', () => {
    expect(HEALER_MAX_HP).toBe(15);
    const s = sim();
    s.player.pos = [0, 0, 28];
    const e = byId(s, spawnEnemy(s, 'charger', [0, 0, -20], 12, 'elite'));
    expect(e.maxHp * 0.1).toBeGreaterThan(15);
    spawnEnemy(s, 'healer', [2.5, 0, -20], 12);
    let most = 0;
    let healed = 0;
    for (let i = 0; i < 60 * 3; i++) {
      s.player.invulnS = 1e9;
      e.hp = e.maxHp * 0.3;
      s.step(IDLE);
      const add = e.hp - e.maxHp * 0.3;
      if (add > 0) healed++;
      most = Math.max(most, add);
    }
    expect(healed).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(15 + 1e-9);
  });
});

describe('boss phase', () => {
  it('a boss healed back above 2/3 keeps its phase-2 pattern (the phase never goes back)', () => {
    const s = sim();
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 1));
    b.hp = b.maxHp * 0.5;
    run(s, 5);
    expect(b.ai!.phase).toBe(2);
    b.hp = b.maxHp;
    const counts: number[] = [];
    for (let i = 0; i < 60 * 5; i++) {
      s.player.invulnS = 1e9;
      for (const e of s.step(IDLE)) if (e.t === 'enemyFire' && e.target === b.id) counts.push(e.count);
    }
    expect(counts.filter((c) => c === 2).length).toBeGreaterThan(10);
    expect(counts.filter((c) => c === BOSS_RING).length).toBe(0);
  });
});

describe('splitters near the enemy cap', () => {
  it('count the living once: dead entries before the splitter do not eat its splits', () => {
    const s = sim();
    s.player.pos = [0, 0, 28];
    const DEAD = 5;
    const dead: Target[] = [];
    for (let i = 0; i < DEAD; i++) dead.push(byId(s, spawnEnemy(s, 'chaser', [-25 + i * 2, 0, -25], 1)));
    const living = MAX_ENEMIES - SPLIT_COUNT - 1;
    for (let i = 0; i < living; i++) spawnEnemy(s, 'shooter', [-24 + (i % 12) * 4, 0, -20 + Math.floor(i / 12) * 4], 1);
    const sp = byId(s, spawnEnemy(s, 'splitter', [0, 0, 10], 1));
    for (const d of dead) kill(d);
    kill(sp);
    s.step(IDLE);
    expect(alive(s, 'splitling')).toHaveLength(SPLIT_COUNT);
    expect(alive(s).length).toBeLessThanOrEqual(MAX_ENEMIES);
  });

  it('still stop at the cap', () => {
    const s = sim();
    s.player.pos = [0, 0, 28];
    for (let i = 0; i < MAX_ENEMIES - 1; i++) spawnEnemy(s, 'shooter', [-24 + (i % 12) * 4, 0, -24 + Math.floor(i / 12) * 4], 1);
    const sp = byId(s, spawnEnemy(s, 'splitter', [0, 0, 10], 1));
    kill(sp);
    s.step(IDLE);
    expect(alive(s, 'splitling')).toHaveLength(1);
  });
});

describe('drops', () => {
  it('stay inside the bounds when the enemy dies against the arena wall', () => {
    const s = sim();
    s.player.pos = [0, 0, 0];
    const mb = byId(s, spawnEnemy(s, 'chaser', [29.5, 0, 0], 1, 'miniboss'));
    s.step(IDLE);
    kill(mb);
    s.step(IDLE);
    const drops = worldOf(s).drops;
    expect(drops).toHaveLength(2);
    for (const d of drops) {
      expect(d.pos[0]).toBeLessThanOrEqual(BOUNDS.max[0] - 0.4);
      expect(d.pos[0]).toBeGreaterThanOrEqual(BOUNDS.min[0] + 0.4);
    }
  });

  it('are pushed out of a solid beside the enemy', () => {
    const wall: AABB = { min: [1.5, 0, -2], max: [4, 3, 2] };
    const s = sim({ solids: [wall] });
    s.player.pos = [-10, 0, 0];
    const mb = byId(s, spawnEnemy(s, 'chaser', [0, 0, 0], 1, 'miniboss'));
    mb.ai!.fireS = 1e9;
    s.step(IDLE);
    mb.pos[0] = wall.min[0] - mb.radius; mb.pos[2] = 0;
    kill(mb);
    s.step(IDLE);
    const drops = worldOf(s).drops;
    expect(drops).toHaveLength(2);
    for (const d of drops) {
      const inside = d.pos[0] > wall.min[0] - 0.3 && d.pos[0] < wall.max[0] + 0.3 && d.pos[2] > wall.min[2] - 0.3 && d.pos[2] < wall.max[2] + 0.3;
      expect(inside, `drop at ${d.pos.join(', ')}`).toBe(false);
    }
  });
});

describe('contact through a bridge', () => {
  /** A bridge slab like "twin spires": enemies pass under it (it starts at NAV_BAND_TOP). */
  const BRIDGE: AABB = { min: [-6, 2.4, -6], max: [6, 2.8, 6] };

  const standOver = (bridge: boolean) => {
    const s = sim({ solids: bridge ? [BRIDGE] : [] });
    s.player.pos = [0, 2.8, 0];
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -4], 1));
    b.ai!.fireS = 1e9; b.ai!.spawnS = 1e9;
    let hurt = 0;
    for (let i = 0; i < 60 * 4; i++) {
      s.player.pos = [0, 2.8, 0];
      s.player.vel = [0, 0, 0];
      // Held right beside the player (a boss otherwise keeps its distance), and kept from leaping
      // up beside them (the anti-camp leap, enemies.ts): this is about reaching through the slab.
      b.pos[0] = 0; b.pos[2] = -2.2;
      b.ai!.campS = -1e9;
      for (const e of s.step(IDLE)) if (e.t === 'playerHurt') hurt++;
    }
    return hurt;
  };

  it('a boss under a bridge does not hit the player standing on it', () => {
    expect(standOver(true)).toBe(0);
  });

  it('(the same boss does reach a player at that height with nothing between)', () => {
    expect(standOver(false)).toBeGreaterThan(0);
  });
});

describe('barrels are not enemies', () => {
  it('isEnemyTarget: enemies and plain dummies yes, barrels no', () => {
    const s = sim();
    const c = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1));
    const d = dummy(s, [5, 1, -10]);
    const b = byId(s, spawnBarrel(s, -5, -10));
    expect(isEnemyTarget(c)).toBe(true);
    expect(isEnemyTarget(d)).toBe(true);
    expect(isEnemyTarget(b)).toBe(false);
  });

  it('homing shots do not steer toward a barrel', () => {
    const s = sim();
    const b = byId(s, spawnBarrel(s, 4, -8));
    s.setRecipe(gun([], { flight: ['homing'], speed: 15 }));
    s.player.aim = [0, 0, -1];
    s.step(PRESS);
    run(s, 20);
    const shot = s.shots[0]!;
    expect(shot).toBeDefined();
    expect(Math.abs(shot.pos[0])).toBeLessThan(0.05);
    expect(b.hp).toBe(BARREL_HP);
  });

  it('ricochet turns toward an enemy, never a barrel', () => {
    const s = sim();
    spawnBarrel(s, 2, -10);
    const far = dummy(s, [-8, 1, -10]);
    const r = gun([rule('onHit', 'ricochet')]);
    const shot = s.spawnShot(r, [0, 1, -9], [0, 0, -1], 1, false);
    fireTrigger(s, r, 'onHit', { pos: [0, 1, -9], dir: [0, 0, -1], depth: 1, shot }, []);
    const v = shot.vel;
    const l = Math.hypot(v[0], v[1], v[2]);
    const to = [far.pos[0] - 0, far.pos[1] - 1, far.pos[2] + 9];
    const tl = Math.hypot(to[0]!, to[1]!, to[2]!);
    expect((v[0] * to[0]! + v[1] * to[1]! + v[2] * to[2]!) / (l * tl)).toBeCloseTo(1, 6);
  });

  it('a shock chain skips barrels', () => {
    const s = sim();
    const b = byId(s, spawnBarrel(s, 1.5, -10));
    const d = dummy(s, [-2, 1, -10]);
    fireTrigger(s, gun([rule('onHit', 'shock')]), 'onHit', { pos: [0, 1, -10], dir: [0, 0, -1], depth: 1 }, []);
    expect(b.hp).toBe(BARREL_HP);
    expect(d.hp).toBeLessThan(1000);
  });

  it('swap with no hit target swaps with the nearest enemy, not a barrel', () => {
    const s = sim();
    spawnBarrel(s, 1, -10);
    const d = dummy(s, [-3, 1, -10]);
    fireTrigger(s, gun([rule('onExpire', 'swap', { radius: 6 })]), 'onExpire', { pos: [0, 1, -10], dir: [0, 0, -1], depth: 1 }, []);
    expect(s.player.pos[0]).toBeCloseTo(-3, 9);
    expect(d.pos[0]).toBeCloseTo(0, 9);
  });

  it('a sticky mine does not go off for a barrel, but does for an enemy', () => {
    const mine = gun([rule('onExpire', 'explode', { radius: 1 })], { flight: ['sticky'], lifeS: 8, speed: 4, size: 0.3 });
    const s = sim();
    const b = byId(s, spawnBarrel(s, 1, -10));
    s.spawnShot(mine, [0, 0.4, -10], [0, -1, 0], 1, false);
    run(s, 60);
    expect(s.shots).toHaveLength(1);
    expect(b.alive).toBe(true);
    dummy(s, [0.5, 1, -10.5]);
    run(s, 2);
    expect(s.shots).toHaveLength(0);
  });

  it('direct hits and explosions still set barrels off', () => {
    const s = sim();
    const b = byId(s, spawnBarrel(s, 0, -10));
    fireTrigger(s, gun([rule('onHit', 'explode', { radius: 3 })]), 'onHit', { pos: [0, 0.6, -9], dir: [0, 0, -1], depth: 1 }, []);
    expect(b.alive).toBe(false);

    const s2 = sim();
    const b2 = byId(s2, spawnBarrel(s2, 0, -10));
    s2.setRecipe(gun([], { damage: 50 }));
    const e: Vec3 = [0, EYE_HEIGHT, 0];
    const d: Vec3 = [b2.pos[0] - e[0], b2.pos[1] - e[1], b2.pos[2] - e[2]];
    const l = Math.hypot(...d);
    s2.player.aim = [d[0] / l, d[1] / l, d[2] / l];
    s2.step(PRESS);
    run(s2, 60);
    expect(b2.alive).toBe(false);
  });
});

describe('calm: no harm to the player outside a fight', () => {
  const calm = (s: Sim) => { worldOf(s).mods.harmless = true; };

  it('lava does not hurt', () => {
    const s = sim();
    worldOf(s).hazards = [{ kind: 'lava', min: [-2, -2], max: [2, 2] }];
    calm(s);
    const ev = run(s, 60);
    expect(ev.filter((e) => e.t === 'playerHurt')).toHaveLength(0);
    expect(s.player.pips).toBe(5);
  });

  it('a hostile orb does not hurt', () => {
    const s = sim();
    calm(s);
    s.orbs.push({ id: s.nextOrbId++, pos: [0, 1, -3], vel: [0, 0, 10], radius: ORB_RADIUS, age: 0 });
    const ev = run(s, 60);
    expect(ev.filter((e) => e.t === 'playerHurt')).toHaveLength(0);
  });

  it('a pending blast does not hurt', () => {
    const s = sim();
    calm(s);
    worldOf(s).blasts.push({ pos: [0, 1, 0], radius: 3, leftS: 0.1, damage: 0 });
    const ev = run(s, 30);
    expect(ev.filter((e) => e.t === 'playerHurt')).toHaveLength(0);
  });

  it('(lava does hurt in a fight)', () => {
    const s = sim();
    worldOf(s).hazards = [{ kind: 'lava', min: [-2, -2], max: [2, 2] }];
    const ev = run(s, 60);
    expect(ev.filter((e) => e.t === 'playerHurt').length).toBeGreaterThan(0);
  });
});

describe('a child shot bigger than its parent, released off a wall', () => {
  it('flies back out instead of dying where it spawns', () => {
    const WALL: AABB = { min: [5, 0, -10], max: [6, 10, 10] };
    const s = sim({ solids: [WALL] });
    const child = normalize({
      ...STARTER, emitter: { ...STARTER.emitter, spreadDeg: 0, count: 1 },
      projectile: { ...STARTER.projectile, size: 1.6, speed: 6, lifeS: 2, damage: 1 }, rules: [],
    });
    s.setRecipe(gun([rule('onExpire', 'spawn', { child, count: 1 })], { size: 0.1, speed: 30 }));
    s.player.aim = [1, 0, 0];
    s.step(PRESS);
    let spawnedAt = -1;
    for (let i = 0; i < 60 && spawnedAt < 0; i++) {
      s.step(IDLE);
      if (s.shots.some((x) => x.recipe === s.recipe.rules[0]!.effect.child)) spawnedAt = i;
    }
    expect(spawnedAt).toBeGreaterThanOrEqual(0);
    run(s, 20);
    const c = s.shots.find((x) => x.radius === 0.8);
    expect(c, 'the child is still flying').toBeDefined();
    expect(c!.pos[0]).toBeLessThan(WALL.min[0] - 0.8);
  });
});

describe('per-step reuse', () => {
  /** The slab test as it was written with arrays, for comparison. */
  function sightClearRef(solids: readonly AABB[], a: Vec3, b: Vec3): boolean {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    outer: for (const box of solids) {
      let t0 = 0;
      let t1 = 1;
      for (let i = 0; i < 3; i++) {
        const di = d[i]!;
        const ai = a[i]!;
        if (Math.abs(di) < 1e-12) { if (ai <= box.min[i]! || ai >= box.max[i]!) continue outer; continue; }
        let u0 = (box.min[i]! - ai) / di;
        let u1 = (box.max[i]! - ai) / di;
        if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
        t0 = Math.max(t0, u0);
        t1 = Math.min(t1, u1);
        if (t0 >= t1) continue outer;
      }
      return false;
    }
    return true;
  }

  it('sightClear (scalars, no arrays) answers as the array version did', () => {
    const rng = makeRng(7);
    const r = (lo: number, hi: number) => lo + (hi - lo) * rng.next();
    let blocked = 0;
    for (let n = 0; n < 2000; n++) {
      const solids: AABB[] = [];
      for (let k = 0; k < 3; k++) {
        const x = r(-10, 10); const y = r(0, 3); const z = r(-10, 10);
        solids.push({ min: [x, y, z], max: [x + r(0.5, 4), y + r(0.5, 4), z + r(0.5, 4)] });
      }
      const a: Vec3 = [r(-12, 12), n % 5 === 0 ? 1 : r(0, 5), r(-12, 12)];
      const b: Vec3 = [n % 7 === 0 ? a[0] : r(-12, 12), n % 5 === 0 ? 1 : r(0, 5), r(-12, 12)];
      const want = sightClearRef(solids, a, b);
      if (!want) blocked++;
      expect(sightClear(solids, a[0], a[1], a[2], b[0], b[1], b[2])).toBe(want);
    }
    expect(blocked).toBeGreaterThan(100);
  });

  it('telegraphs are rebuilt into the same array and objects each step', () => {
    const s = sim();
    s.player.pos = [0, 0, 28];
    spawnEnemy(s, 'healer', [2, 0, -20], 1);
    const hurt = byId(s, spawnEnemy(s, 'chaser', [0, 0, -20], 1));
    hurt.ai!.fireS = 1e9;
    worldOf(s).blasts.push({ pos: [10, 1, 10], radius: 2, leftS: 100, damage: 0 });
    hurt.hp = 1;
    s.step(IDLE);
    const w = worldOf(s);
    const arr = w.telegraphs;
    const first = arr.find((t) => t.kind === 'fuse')!;
    expect(first).toBeDefined();
    hurt.hp = 1;
    s.step(IDLE);
    expect(w.telegraphs).toBe(arr);
    expect(w.telegraphs.includes(first)).toBe(true);
    void DT;
  });
});
