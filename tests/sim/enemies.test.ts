import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, Sim, type SimConfig } from '../../src/sim/sim';
import { fireTrigger } from '../../src/sim/effects';
import { worldOf } from '../../src/sim/world';
import {
  ATTACK_COOLDOWN_S, BOSS_RING, CHARM_DPS, CONTACT_WINDUP_S, ENEMY_STATS, HP_PER_ROOM, MAX_ORBS, MIN_GAP, ORB_RADIUS, ORB_SPEED, PLAYER_RADIUS, SHOOTER_FIRE_S,
  SHOOTER_MAX, SHOOTER_MIN, SWARM_GROUP, PLATE_SHARE, hitPlayer, plateUp, shieldBlocks, spawnEnemy,
} from '../../src/sim/enemies';
import type { AABB, FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const PRESS: FireInput = { held: true, pressed: true, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [], ...over };
}

function sim(over: Partial<SimConfig> = {}): Sim {
  const s = new Sim(config(over));
  s.player.pos = [0, 0, 0];
  return s;
}

function run(s: Sim, n: number, input: FireInput = IDLE): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}

function byId(s: Sim, id: number): Target {
  const t = s.targets.find((x) => x.id === id);
  if (!t) throw new Error(`no target ${id}`);
  return t;
}

const count = (ev: SimEvent[], t: SimEvent['t']) => ev.filter((e) => e.t === t).length;
const xzDist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const living = (s: Sim, kind: Target['kind']) => s.targets.filter((t) => t.alive && t.kind === kind);

/** A one-shot gun: a single slow-ish straight bullet with lots of damage headroom. */
function gun(over: Partial<Recipe['projectile']> = {}): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, spreadDeg: 0 }, projectile: { ...STARTER.projectile, lifeS: 3, ...over } });
}

/** Aims the player from the muzzle at a point. */
function aimAt(s: Sim, p: Vec3): void {
  const e: Vec3 = [s.player.pos[0], s.player.pos[1] + EYE_HEIGHT, s.player.pos[2]];
  const d: Vec3 = [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
  const l = Math.hypot(...d);
  s.player.aim = [d[0] / l, d[1] / l, d[2] / l];
}

describe('enemies: spawning', () => {
  it('uses the table values, and hp scales by 1 + 0.1 × (room − 1)', () => {
    const s = sim();
    const c1 = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1));
    expect(c1.hp).toBe(40);
    expect(c1.maxHp).toBe(40);
    const c3 = byId(s, spawnEnemy(s, 'chaser', [5, 0, -10], 3));
    expect(HP_PER_ROOM).toBe(0.1);
    expect(c3.hp).toBeCloseTo(48, 9);
    expect(byId(s, spawnEnemy(s, 'shooter', [0, 0, -20], 1)).hp).toBe(30);
    expect(byId(s, spawnEnemy(s, 'shield', [-5, 0, -20], 1)).hp).toBe(60);
    expect(byId(s, spawnEnemy(s, 'boss', [10, 0, 10], 5)).hp).toBeCloseTo(ENEMY_STATS.boss.hp * 1.4, 9);
    expect(ENEMY_STATS.swarm.speed).toBeLessThan(8.5); // slower than the player's run, so a swarm can be outrun
  });

  it('a swarm spawns as a group of 8 of radius 0.25 and hp 8', () => {
    const s = sim();
    const first = spawnEnemy(s, 'swarm', [0, 0, -10], 1);
    const sw = living(s, 'swarm');
    expect(SWARM_GROUP).toBe(8);
    expect(sw).toHaveLength(8);
    expect(sw[0]!.id).toBe(first);
    for (const t of sw) {
      expect(t.radius).toBe(0.25);
      expect(t.hp).toBe(8);
      expect(xzDist(t.pos, [0, 0, -10])).toBeLessThan(2);
    }
    // They start apart, not stacked.
    for (let i = 0; i < sw.length; i++) for (let j = i + 1; j < sw.length; j++) expect(xzDist(sw[i]!.pos, sw[j]!.pos)).toBeGreaterThan(0.4);
  });
});

describe('enemies: chaser and the player', () => {
  it('reaches the player, removes one pip, then invulnerability holds for 1 s', () => {
    const s = sim();
    spawnEnemy(s, 'chaser', [0, 0, -8], 1);
    let hurtAt = -1;
    for (let i = 0; i < 300 && hurtAt < 0; i++) if (count(s.step(IDLE), 'playerHurt') > 0) hurtAt = i;
    expect(hurtAt).toBeGreaterThan(0);
    expect(s.player.pips).toBe(4);
    expect(s.player.invulnS).toBeCloseTo(1, 9);
    // Nothing more for just under a second...
    const quiet = run(s, 59);
    expect(count(quiet, 'playerHurt')).toBe(0);
    expect(s.player.pips).toBe(4);
    // ...then, once it has come back from the knockback, the next pip goes.
    let next = -1;
    for (let i = 0; i < 180 && next < 0; i++) if (count(s.step(IDLE), 'playerHurt') > 0) next = i;
    expect(next).toBeGreaterThanOrEqual(0);
    expect(s.player.pips).toBe(3);
  });

  it('invulnerability and the attacker\'s cooldown hold off a second hit for at least 1 s against an enemy kept in contact', () => {
    const s = sim();
    const c = byId(s, spawnEnemy(s, 'chaser', [0, 0, -8], 1));
    for (let i = 0; i < 300 && s.player.pips === 5; i++) s.step(IDLE);
    expect(s.player.pips).toBe(4);
    // Hold it at touching distance from now on.
    const gap = PLAYER_RADIUS + c.radius + MIN_GAP;
    const hurts: number[] = [];
    for (let i = 0; i < 120; i++) {
      c.pos[0] = 0; c.pos[2] = -gap; c.vel[0] = 0; c.vel[2] = 0;
      if (count(s.step(IDLE), 'playerHurt') > 0) hurts.push(i);
    }
    // The cooldown runs out, then a fresh wind-up: ATTACK_COOLDOWN_S + CONTACT_WINDUP_S after the first hit.
    expect(hurts.length).toBe(1);
    expect(hurts[0]! * DT).toBeGreaterThanOrEqual(1 - 1e-9);
    expect(hurts[0]! * DT).toBeCloseTo(ATTACK_COOLDOWN_S + CONTACT_WINDUP_S.chaser, 1);
  });

  it('a contact hit knocks the enemy back at least 2 m within 0.5 s, also when absorbed', () => {
    for (const shield of [0, 5]) {
      const s = sim();
      const c = byId(s, spawnEnemy(s, 'chaser', [0, 0, -8], 1));
      let hit = false;
      for (let i = 0; i < 300 && !hit; i++) {
        if (i === 60) s.player.shieldS = shield;
        hit = count(s.step(IDLE), 'playerHurt') > 0;
      }
      expect(hit).toBe(true);
      run(s, 30);
      expect(xzDist(c.pos, s.player.pos)).toBeGreaterThanOrEqual(2);
    }
  });

  it('knockback is blocked by solids', () => {
    const wall: AABB = { min: [-5, 0, -3.2], max: [5, 6, -2.8] };
    const s = sim({ solids: [wall] });
    const c = byId(s, spawnEnemy(s, 'chaser', [0, 0, -1.5], 1));
    s.player.pos = [0, 0, 0];
    run(s, 60);
    expect(c.pos[2]).toBeGreaterThanOrEqual(-2.8 + c.radius - 1e-6);
    expect(s.player.pips).toBe(4);
  });

  it('keeps the nearest surface of every enemy at least 1.4 m from the player (the camera axis): melee attacks from just outside arm\'s reach', () => {
    expect(PLAYER_RADIUS + MIN_GAP).toBeGreaterThanOrEqual(1.4 - 1e-9);
    const s = sim();
    s.player.invulnS = 1e9;
    spawnEnemy(s, 'chaser', [0, 0, -8], 1);
    spawnEnemy(s, 'shield', [5, 0, -6], 1);
    spawnEnemy(s, 'swarm', [0, 0, 8], 1);
    spawnEnemy(s, 'boss', [-8, 0, 8], 1);
    let closest = Infinity;
    for (let i = 0; i < 600; i++) {
      s.step(IDLE);
      for (const t of s.targets) if (t.alive) closest = Math.min(closest, xzDist(t.pos, s.player.pos) - t.radius);
    }
    expect(closest).toBeGreaterThanOrEqual(1.4 - 1e-9);
    expect(closest).toBeLessThan(1.5); // they do come right up to the gap
  });

  it('contact still lands from the keep-out distance for every kind that chases', () => {
    for (const kind of ['chaser', 'shield', 'swarm', 'boss'] as const) {
      const s = sim();
      spawnEnemy(s, kind, [0, 0, -8], 1);
      let hurt = false;
      for (let i = 0; i < 600 && !hurt; i++) hurt = count(s.step(IDLE), 'playerHurt') > 0;
      expect(hurt, kind).toBe(true);
    }
  });

  it('every contact attack winds up at least 0.35 s before it lands (the body and a ring show it)', () => {
    for (const k of Object.keys(CONTACT_WINDUP_S) as (keyof typeof CONTACT_WINDUP_S)[]) expect(CONTACT_WINDUP_S[k], k).toBeGreaterThanOrEqual(0.35);
    for (const kind of ['chaser', 'shield'] as const) {
      const s = sim();
      const id = spawnEnemy(s, kind, [0, 0, -1], 1);
      const t = byId(s, id);
      const gap = PLAYER_RADIUS + t.radius + MIN_GAP;
      // Held at touching distance from the first step: the hit lands after the wind-up.
      let hitAt = -1;
      for (let i = 0; i < 120 && hitAt < 0; i++) {
        t.pos[0] = 0; t.pos[2] = -gap; t.vel[0] = 0; t.vel[2] = 0;
        if (count(s.step(IDLE), 'playerHurt') > 0) hitAt = i;
      }
      expect(hitAt, kind).toBe(Math.max(0, Math.ceil(CONTACT_WINDUP_S[kind] / DT - 1e-9) - 1));
    }
  });

  it('breaking contact resets the wind-up: a swarm robot that touches for under 0.4 s at a time never hits', () => {
    const s = sim();
    const sw = byId(s, spawnEnemy(s, 'swarm', [20, 0, 20], 1));
    for (const t of s.targets) if (t !== sw) t.alive = false; // one robot of the group
    const gap = PLAYER_RADIUS + sw.radius + MIN_GAP;
    let hurts = 0;
    for (let i = 0; i < 600; i++) {
      // 0.3 s touching, then 0.2 s away.
      const touching = i % 30 < 18;
      sw.pos[0] = 0; sw.pos[2] = touching ? -gap : -5; sw.vel[0] = 0; sw.vel[2] = 0;
      hurts += count(s.step(IDLE), 'playerHurt');
    }
    expect(hurts).toBe(0);
    // Held for the full wind-up, it does hit.
    for (let i = 0; i < Math.ceil(CONTACT_WINDUP_S.swarm / DT) + 5; i++) { sw.pos[0] = 0; sw.pos[2] = -gap; sw.vel[0] = 0; sw.vel[2] = 0; hurts += count(s.step(IDLE), 'playerHurt'); }
    expect(hurts).toBe(1);
  });

  it('no enemy ends a step closer than player radius + its radius + MIN_GAP', () => {
    const s = sim();
    s.player.invulnS = 1e9;
    spawnEnemy(s, 'chaser', [0, 0, -8], 1);
    spawnEnemy(s, 'chaser', [3, 0, -6], 1);
    spawnEnemy(s, 'shield', [-4, 0, -6], 1);
    spawnEnemy(s, 'swarm', [0, 0, 8], 1);
    spawnEnemy(s, 'boss', [8, 0, 8], 1);
    for (let i = 0; i < 600; i++) {
      s.step(IDLE);
      for (const t of s.targets) {
        if (t.alive) expect(xzDist(t.pos, s.player.pos)).toBeGreaterThanOrEqual(PLAYER_RADIUS + t.radius + MIN_GAP - 1e-9);
      }
    }
  });

  it('a shield absorbs an enemy hit: no pip lost, shield cleared, absorbed playerHurt', () => {
    const s = sim();
    s.player.shieldS = 5;
    const ev: SimEvent[] = [];
    hitPlayer(s, ev);
    expect(s.player.pips).toBe(5);
    expect(s.player.shieldS).toBe(0);
    expect(ev).toEqual([{ t: 'playerHurt', pips: 5, absorbed: true }]);
    expect(s.player.invulnS).toBeCloseTo(1, 9);
    // While invulnerable a hit does nothing at all.
    const ev2: SimEvent[] = [];
    hitPlayer(s, ev2);
    expect(ev2).toEqual([]);
    s.player.invulnS = 0;
    hitPlayer(s, ev2);
    expect(s.player.pips).toBe(4);
    expect(ev2).toEqual([{ t: 'playerHurt', pips: 4 }]);
  });

  it('invulnerability counts down in the sim, once per step', () => {
    const s = sim();
    s.player.invulnS = 1;
    run(s, 30);
    expect(s.player.invulnS).toBeCloseTo(0.5, 9);
    run(s, 31);
    expect(s.player.invulnS).toBe(0);
  });
});

describe('enemies: shooter and hostile orbs', () => {
  it(`holds ${SHOOTER_MIN}-${SHOOTER_MAX} m from the player and its orb hurts`, () => {
    const near = sim();
    const a = byId(near, spawnEnemy(near, 'shooter', [0, 0, -4], 1));
    const far = sim();
    const b = byId(far, spawnEnemy(far, 'shooter', [0, 0, -28], 1));
    const evNear = run(near, 600);
    const evFar = run(far, 600);
    for (const t of [a, b]) {
      const d = xzDist(t.pos, [0, 0, 0]);
      expect(d).toBeGreaterThanOrEqual(SHOOTER_MIN - 0.5);
      expect(d).toBeLessThanOrEqual(SHOOTER_MAX + 0.5);
    }
    expect(count(evNear, 'enemyFire')).toBeGreaterThan(0);
    expect(count(evNear, 'playerHurt') + count(evFar, 'playerHurt')).toBeGreaterThan(0);
    expect(near.player.pips).toBeLessThan(5);
  });

  it(`orbs fly at ORB_SPEED with radius 0.3, one every ${SHOOTER_FIRE_S} s`, () => {
    const s = sim();
    spawnEnemy(s, 'shooter', [0, 0, -15], 1);
    const ev = run(s, 60 * 6);
    const fires = count(ev, 'enemyFire');
    // The first shot 1-2 s in, then one every SHOOTER_FIRE_S.
    expect(fires).toBeGreaterThanOrEqual(1 + Math.floor((6 - 2) / SHOOTER_FIRE_S));
    expect(fires).toBeLessThanOrEqual(1 + Math.ceil((6 - 1) / SHOOTER_FIRE_S));
    expect(ORB_SPEED).toBe(10.5);
    expect(ORB_RADIUS).toBe(0.3);
    const s2 = sim();
    spawnEnemy(s2, 'shooter', [0, 0, -15], 1);
    for (let i = 0; i < 300 && s2.orbs.length === 0; i++) s2.step(IDLE);
    const o = s2.orbs[0]!;
    expect(Math.hypot(...o.vel)).toBeCloseTo(ORB_SPEED, 9);
    expect(o.radius).toBe(0.3);
  });

  it('aims at where the player is, not where they are going: a moving player is missed by moving on', () => {
    const s = sim();
    spawnEnemy(s, 'shooter', [0, 0, -15], 1);
    s.player.vel = [6, 0, 0];
    for (let i = 0; i < 300 && s.orbs.length === 0; i++) { s.player.pos = [0, 0, 0]; s.step(IDLE); }
    const o = s.orbs[0]!;
    // The orb heads at the player's spot (x = 0), not ahead of it.
    const tx = 0 - o.pos[0];
    const tz = 0 - o.pos[2];
    const cross = Math.abs(o.vel[0] * tz - o.vel[2] * tx) / (Math.hypot(o.vel[0], o.vel[2]) * Math.hypot(tx, tz));
    expect(cross).toBeLessThan(0.02);
  });

  it('a solid blocks hostile orbs', () => {
    const wall: AABB = { min: [-25, 0, -6], max: [25, 6, -5] };
    const s = sim({ solids: [wall] });
    spawnEnemy(s, 'shooter', [0, 0, -14], 1);
    const ev: SimEvent[] = [];
    for (let i = 0; i < 600; i++) {
      ev.push(...s.step(IDLE));
      for (const o of s.orbs) expect(o.pos[2]).toBeLessThan(-5 + o.radius);
    }
    expect(count(ev, 'enemyFire')).toBeGreaterThan(0);
    expect(s.player.pips).toBe(5);
  });

  it('a hostile sim shot hits the player', () => {
    const s = sim();
    s.spawnShot(gun({ speed: 30 }), [0, 1, -10], [0, 0, 1], 1, true);
    const ev = run(s, 60);
    expect(count(ev, 'playerHurt')).toBe(1);
    expect(s.player.pips).toBe(4);
    expect(s.liveShots).toBe(0);
  });

  it('orbs are capped and never touch the player shot count', () => {
    const s = sim();
    for (let i = 0; i < 12; i++) spawnEnemy(s, 'boss', [-20 + (i % 4) * 12, 0, -20 + Math.floor(i / 4) * 6], 1);
    s.player.invulnS = 1e9;
    let max = 0;
    for (let i = 0; i < 60 * 9; i++) {
      s.step(IDLE);
      max = Math.max(max, s.orbs.length);
      expect(s.liveShots).toBe(0);
    }
    expect(max).toBeLessThanOrEqual(MAX_ORBS);
    expect(max).toBeGreaterThan(BOSS_RING * 4);
  });
});

describe('enemies: shield', () => {
  function setup(facing: Vec3) {
    const s = sim();
    s.setRecipe(gun({ speed: 40, damage: 10 }));
    const tg = byId(s, spawnEnemy(s, 'shield', [0, 0, -8], 1));
    tg.pos[1] = 1.6;
    tg.facing = facing;
    tg.status.freeze = 10; // holds still and keeps its facing
    aimAt(s, tg.pos);
    const ev = [...s.step(PRESS), ...run(s, 30)];
    return { tg, ev };
  }

  it('blocks a shot arriving within 60° of its facing', () => {
    const { tg, ev } = setup([0, 0, 1]);
    expect(tg.hp).toBe(60);
    expect(count(ev, 'blocked')).toBe(1);
    expect(count(ev, 'hit')).toBe(0);
    const { tg: t2 } = setup([Math.sin(1), 0, Math.cos(1)]); // 57° off
    expect(t2.hp).toBe(60);
  });

  it('its plate wears down from the front and breaks: then every shot lands', () => {
    const s = sim();
    s.setRecipe(gun({ speed: 40, damage: 10 }));
    const tg = byId(s, spawnEnemy(s, 'shield', [0, 0, -8], 1));
    tg.pos[1] = 1.6;
    tg.facing = [0, 0, 1];
    tg.status.freeze = 30;
    expect(tg.plateMax).toBeCloseTo(60 * PLATE_SHARE, 6);
    aimAt(s, tg.pos);
    const ev: SimEvent[] = [];
    // Each 10-damage shot comes off the plate (45): five blocked, the fifth breaks it, then the body takes the rest.
    for (let k = 0; k < 8; k++) { ev.push(...s.step(PRESS)); ev.push(...run(s, 30)); }
    expect(count(ev, 'plateBreak')).toBe(1);
    expect(count(ev, 'blocked')).toBe(Math.ceil((60 * PLATE_SHARE) / 10));
    expect(plateUp(tg)).toBe(false);
    expect(tg.hp).toBeLessThan(60);
    expect(shieldBlocks(tg, [0, 0, -40])).toBe(false);
  });

  it('takes a shot from behind or the side', () => {
    const { tg, ev } = setup([0, 0, -1]);
    expect(tg.hp).toBe(50);
    expect(count(ev, 'blocked')).toBe(0);
    const { tg: t2 } = setup([1, 0, 0]);
    expect(t2.hp).toBe(50);
  });

  it('area effects still hurt it', () => {
    const s = sim();
    const tg = byId(s, spawnEnemy(s, 'shield', [0, 0, -8], 1));
    const r = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'explode', power: 1, radius: 3, durationS: 1, count: 1 }, everyS: 1 }] });
    fireTrigger(s, r, 'onHit', { pos: [tg.pos[0], tg.pos[1], tg.pos[2] + 1], dir: [0, 0, -1], depth: 1 }, []);
    expect(tg.hp).toBe(20);
  });

  it('turns toward the player over time', () => {
    const s = sim();
    const tg = byId(s, spawnEnemy(s, 'shield', [0, 0, -8], 1));
    tg.facing = [0, 0, -1];
    run(s, 5);
    expect(tg.facing[2]).toBeLessThan(0); // not instant
    run(s, 180);
    expect(tg.facing[2]).toBeGreaterThan(0.95);
  });
});

describe('enemies: boss', () => {
  it(`phase 1: a ring of ${BOSS_RING} orbs, then an aimed fan, every BOSS_RING_S`, () => {
    const s = sim();
    spawnEnemy(s, 'boss', [0, 0, -20], 1);
    s.player.invulnS = 1e9;
    const fires: number[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      for (const e of s.step(IDLE)) if (e.t === 'enemyFire') fires.push(e.count);
    }
    expect(fires[0]).toBe(BOSS_RING);
    expect(fires.slice(1, 6)).toContain(5);
  });

  it('spawns swarm in phase 2 only', () => {
    const s = sim();
    s.player.pos = [0, 0, 25];
    s.player.invulnS = 1e9;
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 1));
    run(s, 60 * 12);
    expect(living(s, 'swarm')).toHaveLength(0);
    b.hp = b.maxHp * 0.5;
    run(s, 60 * 10);
    expect(living(s, 'swarm').length).toBeGreaterThanOrEqual(4);
  });
});

describe('enemies: statuses', () => {
  it('frozen and floating enemies do not move', () => {
    const s = sim();
    const fr = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1));
    const fl = byId(s, spawnEnemy(s, 'chaser', [6, 0, -10], 1));
    fr.status.freeze = 5;
    fl.status.float = 3; fl.statusPower.float = 3; fl.pos[1] += 3;
    const a: Vec3 = [...fr.pos];
    const b: Vec3 = [...fl.pos];
    run(s, 120);
    expect(fr.pos).toEqual(a);
    expect(fl.pos).toEqual(b);
    expect(s.player.pips).toBe(5);
  });

  it('push and pull impulses move an enemy, then wear off', () => {
    const base = sim();
    const pushed = sim();
    const pulled = sim();
    const t0 = byId(base, spawnEnemy(base, 'shield', [0, 0, -12], 1));
    const t1 = byId(pushed, spawnEnemy(pushed, 'shield', [0, 0, -12], 1));
    const t2 = byId(pulled, spawnEnemy(pulled, 'shield', [0, 0, -12], 1));
    const rule = (kind: 'push' | 'pull') => normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind, power: 1, radius: 4, durationS: 1, count: 1 }, everyS: 1 }] });
    fireTrigger(pushed, rule('push'), 'onHit', { pos: [-2, t1.pos[1], -12], dir: [0, 0, -1], depth: 1 }, []);
    fireTrigger(pulled, rule('pull'), 'onHit', { pos: [-2, t2.pos[1], -12], dir: [0, 0, -1], depth: 1 }, []);
    run(base, 60); run(pushed, 60); run(pulled, 60);
    expect(t1.pos[0] - t0.pos[0]).toBeGreaterThan(1);
    expect(t2.pos[0] - t0.pos[0]).toBeLessThan(-1);
    // Worn off: moving like the unpushed one again.
    expect(Math.hypot(t1.vel[0], t1.vel[2])).toBeLessThan(ENEMY_STATS.shield.speed + 0.2);
  });

  it('time slow (sim.timeScale 0.3) slows enemy movement', () => {
    const fast = sim();
    const slow = sim();
    slow.timeScale = 0.3;
    const a = byId(fast, spawnEnemy(fast, 'chaser', [0, 0, -20], 1));
    const b = byId(slow, spawnEnemy(slow, 'chaser', [0, 0, -20], 1));
    run(fast, 120); run(slow, 120);
    const ratio = (b.pos[2] + 20) / (a.pos[2] + 20);
    expect(ratio).toBeGreaterThan(0.2);
    expect(ratio).toBeLessThan(0.35);
  });

  it('time slow stretches enemy fire', () => {
    const fast = sim();
    const slow = sim();
    slow.timeScale = 0.3;
    spawnEnemy(fast, 'shooter', [0, 0, -12], 1);
    spawnEnemy(slow, 'shooter', [0, 0, -12], 1);
    const nFast = count(run(fast, 60 * 6), 'enemyFire');
    const nSlow = count(run(slow, 60 * 6), 'enemyFire');
    expect(nFast).toBeGreaterThanOrEqual(2);
    expect(nSlow).toBeLessThanOrEqual(1);
    // Slow time is still time: 20 s at 0.3 is 6 enemy seconds.
    expect(count(run(slow, 60 * 14), 'enemyFire')).toBeGreaterThanOrEqual(1);
  });

  it('a charmed chaser hunts the nearest other enemy for 20 damage per second and spares the player', () => {
    const s = sim();
    s.player.pos = [0, 0, 3];
    const a = byId(s, spawnEnemy(s, 'chaser', [0, 0, -4], 1));
    const b = byId(s, spawnEnemy(s, 'shield', [6, 0, -4], 1));
    const c = byId(s, spawnEnemy(s, 'shield', [-15, 0, -20], 1));
    a.status.charm = 4;
    b.status.freeze = 4;
    c.status.freeze = 4;
    run(s, 180);
    expect(CHARM_DPS).toBe(20);
    expect(b.hp).toBeLessThan(60 - 20);
    expect(b.hp).toBeGreaterThan(60 - 20 * 3 - 1e-6);
    expect(c.hp).toBe(60);
    expect(s.player.pips).toBe(5);
  });

  it('shrink halves the radius enemies collide with, and it comes back', () => {
    const s = sim();
    const t = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1));
    const r0 = t.radius;
    const r = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'shrink', power: 1, radius: 1, durationS: 1, count: 1 }, everyS: 1 }] });
    fireTrigger(s, r, 'onHit', { pos: t.pos, dir: [0, 0, -1], depth: 1, target: t }, []);
    expect(t.radius).toBe(r0 / 2);
    run(s, 60 * 5);
    expect(t.radius).toBe(r0);
  });
});

describe('enemies: solids, separation, determinism', () => {
  const pillar: AABB = { min: [-1.5, 0, -6], max: [1.5, 6, -4] };
  const crate: AABB = { min: [4, 0, -6], max: [6, 0.7, -4] };

  function inside(t: Target, b: AABB): boolean {
    if (t.pos[1] - t.radius >= b.max[1] || t.pos[1] + t.radius <= b.min[1]) return false;
    const cx = Math.max(b.min[0], Math.min(t.pos[0], b.max[0]));
    const cz = Math.max(b.min[2], Math.min(t.pos[2], b.max[2]));
    return Math.hypot(t.pos[0] - cx, t.pos[2] - cz) < t.radius - 1e-6;
  }

  it('enemies do not pass through solids over 600 steps, even when pushed', () => {
    const s = sim({ solids: [pillar, crate] });
    spawnEnemy(s, 'chaser', [0, 0, -12], 1);
    spawnEnemy(s, 'chaser', [5, 0, -12], 1);
    spawnEnemy(s, 'shield', [-1, 0, -14], 1);
    spawnEnemy(s, 'swarm', [2, 0, -16], 1);
    spawnEnemy(s, 'boss', [0, 0, -22], 1);
    s.player.invulnS = 1e9;
    const push = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'pull', power: 1, radius: 30, durationS: 1, count: 1 }, everyS: 1 }] });
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0) fireTrigger(s, push, 'onHit', { pos: [0, 1, 0], dir: [0, 0, -1], depth: 1 }, []);
      s.step(IDLE);
      for (const t of s.targets) {
        if (!t.alive) continue;
        if (inside(t, pillar) || inside(t, crate)) throw new Error(`step ${i}: ${t.kind} ${t.id} at ${t.pos} r ${t.radius}`);
        expect(inside(t, pillar)).toBe(false);
        expect(inside(t, crate)).toBe(false);
        expect(t.pos[0]).toBeGreaterThanOrEqual(-30 + t.radius - 1e-9);
        expect(t.pos[2]).toBeLessThanOrEqual(30 - t.radius + 1e-9);
      }
    }
    // Something got round the pillar.
    expect(s.targets.some((t) => t.alive && t.pos[2] > -4)).toBe(true);
  });

  it('enemies keep apart by radius', () => {
    const s = sim();
    s.player.invulnS = 1e9;
    for (let i = 0; i < 6; i++) spawnEnemy(s, 'chaser', [i * 0.1, 0, -10 - i * 0.1], 1);
    run(s, 240);
    const t = s.targets.filter((x) => x.alive);
    for (let i = 0; i < t.length; i++) {
      for (let j = i + 1; j < t.length; j++) {
        expect(xzDist(t[i]!.pos, t[j]!.pos)).toBeGreaterThan((t[i]!.radius + t[j]!.radius) * 0.8);
      }
    }
  });

  it('is deterministic for a seed', () => {
    function play(): string {
      const s = sim({ solids: [pillar, crate] });
      spawnEnemy(s, 'chaser', [0, 0, -12], 2);
      spawnEnemy(s, 'shooter', [8, 0, -16], 2);
      spawnEnemy(s, 'shield', [-6, 0, -14], 2);
      spawnEnemy(s, 'swarm', [2, 0, -18], 2);
      spawnEnemy(s, 'boss', [0, 0, -24], 2);
      s.setRecipe(gun({ speed: 40 }));
      const ev: SimEvent[] = [];
      for (let i = 0; i < 900; i++) {
        s.player.pos[0] = Math.sin(i / 50) * 6;
        aimAt(s, [0, 1, -12]);
        ev.push(...s.step(i % 7 === 0 ? PRESS : IDLE));
      }
      return JSON.stringify({ t: s.targets.map((t) => [t.id, t.kind, t.pos, t.hp, t.facing]), o: s.orbs, p: s.player.pips, ev });
    }
    expect(play()).toBe(play());
  });

  it('dead enemies leave the target list; dummies stay', () => {
    const s = sim();
    const dummy = s.addTarget({ kind: 'dummy', pos: [10, 1, 10], alive: false });
    const c = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1));
    c.hp = 0; c.alive = false;
    run(s, 2);
    expect(s.targets.map((t) => t.id)).toEqual([dummy]);
  });

  it('dummies never move or act', () => {
    const s = sim();
    const d = byId(s, s.addTarget({ kind: 'dummy', pos: [0, 1, -3] }));
    d.vel = [5, 0, 0];
    const ev = run(s, 300);
    expect(d.pos).toEqual([0, 1, -3]);
    expect(ev).toEqual([]);
    expect(s.orbs).toEqual([]);
  });
});

describe('enemies: a level shot hits them', () => {
  function levelShot(kind: 'chaser' | 'swarm', z: number): Target {
    const s = sim();
    s.setRecipe(gun({ speed: 60, damage: 1 }));
    const tg = byId(s, spawnEnemy(s, kind, [0, 0, z], 1));
    tg.status.freeze = 5; // stays where it was put
    s.player.aim = [0, 0, -1];
    s.player.invulnS = 1e9;
    s.step(PRESS);
    run(s, 20);
    return tg;
  }

  it('a chaser 5 m ahead', () => {
    const tg = levelShot('chaser', -5);
    expect(tg.hp).toBeLessThan(tg.maxHp);
  });

  it('one swarm unit 5 m ahead', () => {
    const s = sim();
    s.setRecipe(gun({ speed: 60, damage: 1 }));
    spawnEnemy(s, 'swarm', [0, 0, -5 - 1.2], 1); // the ring's first unit sits at +z of the centre
    const first = s.targets[0]!;
    for (const t of s.targets) t.status.freeze = 5;
    expect(first.pos[2]).toBeCloseTo(-5, 9);
    expect(first.pos[0]).toBeCloseTo(0, 9);
    s.player.aim = [0, 0, -1];
    s.step(PRESS);
    run(s, 20);
    expect(first.hp).toBeLessThan(first.maxHp);
  });

  it('a chaser in contact range', () => {
    const tg = levelShot('chaser', -(PLAYER_RADIUS + ENEMY_STATS.chaser.radius + MIN_GAP));
    expect(tg.hp).toBeLessThan(tg.maxHp);
  });

  it('every kind but the shooter spans eye height (the shooter floats at it)', () => {
    for (const k of ['chaser', 'shield', 'swarm', 'boss', 'shooter'] as const) {
      const st = ENEMY_STATS[k];
      expect(st.height - st.radius).toBeLessThan(EYE_HEIGHT);
      expect(st.height + st.radius).toBeGreaterThan(EYE_HEIGHT);
    }
  });

  it('float lifts 3 m and puts it back at its hover height', () => {
    const s = sim();
    const t = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1));
    const r = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'gravityFlip', power: 1, radius: 1, durationS: 1, count: 1 }, everyS: 1 }] });
    fireTrigger(s, r, 'onHit', { pos: t.pos, dir: [0, 0, -1], depth: 1, target: t }, []);
    expect(t.pos[1]).toBeCloseTo(ENEMY_STATS.chaser.height + 3, 9);
    run(s, 60 * 4);
    expect(t.pos[1]).toBeCloseTo(ENEMY_STATS.chaser.height, 9);
  });
});

describe('the live cap holds in the sim (RunTune.liveCap, every body counted)', () => {
  it('splitters dying in a full room leave only the splitlings that fit', () => {
    const s = sim();
    worldOf(s).tune.liveCap = 5;
    const ids = [0, 1, 2, 3].map((i) => spawnEnemy(s, 'splitter', [-6 + i * 4, 0, -12], 1));
    for (const id of ids) { const t = byId(s, id); t.hp = 0; t.alive = false; }
    let most = 0;
    for (let i = 0; i < 30; i++) { s.step(IDLE); most = Math.max(most, s.targets.filter((t) => t.alive && t.kind !== 'dummy').length); }
    expect(most).toBeLessThanOrEqual(5);
    expect(s.targets.filter((t) => t.alive && t.variant === 'splitling').length).toBe(5);
  });
});

describe('enemies: shield against piercing and wall-ignoring shots', () => {
  it('a piercing shot punches through the plate: the plate wears, the body is spared, the shot flies on', () => {
    const s = sim();
    const tg = byId(s, spawnEnemy(s, 'shield', [0, 0, -8], 1));
    tg.facing = [0, 0, 1];
    const shot = s.spawnShot(gun({ flight: ['piercing'] }), [0, tg.pos[1], -7], [0, 0, -1], 1, false);
    shot.vel = [0, 0, -40];
    const ev: SimEvent[] = [];
    expect(s.onShotHitTarget(shot, tg, ev)).toBe('keep');
    expect(count(ev, 'blocked')).toBe(1);
    expect(tg.hp).toBe(60);
    expect(tg.plate!).toBeLessThan(tg.plateMax!);
  });
  for (const flight of ['orbiting'] as const) {
    it(`a blocked ${flight} shot is consumed`, () => {
      const s = sim();
      const tg = byId(s, spawnEnemy(s, 'shield', [0, 0, -8], 1));
      tg.facing = [0, 0, 1];
      const r = gun({ flight: [flight] });
      const shot = s.spawnShot(r, [0, tg.pos[1], -7], [0, 0, -1], 1, false);
      shot.vel = [0, 0, -40];
      const ev: SimEvent[] = [];
      expect(s.onShotHitTarget(shot, tg, ev)).toBe('remove');
      expect(count(ev, 'blocked')).toBe(1);
      expect(count(ev, 'hit')).toBe(0);
      expect(tg.hp).toBe(60);
    });
  }
});
