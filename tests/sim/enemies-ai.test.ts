// Enemy behaviour beyond the basics (enemies.test.ts): navigation round walls,
// spacing, the newer kinds, ranks, the boss's phases, and the room extras
// (hazards, pickups, barrels, blasts, modifiers, telegraphs).

import { describe, expect, it } from 'vitest';
import { DT, Sim, type SimConfig } from '../../src/sim/sim';
import {
  BOMB_GRAVITY, BOSS_GAP, BOSS_GAP_RING, CHARGE_SPEED, ENEMY_KINDS, ENEMY_STATS, EXPLODE_FUSE_S, HEALER_FRACTION, LUNGE_MUL, MAX_ENEMIES,
  OVERCHARGE_DAMAGE, RANKS, SNIPER_SPEED, SPLIT_COUNT, kindOf, pendingUnits, queueSpawn, setupRoom, spawnBarrel, spawnEnemy, type SpawnKind,
  LAVA_STEP_GRACE_S,
} from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { AABB, FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';
import { LAYOUTS, ARENA_BOUNDS } from '../../src/game/rooms';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

function sim(over: Partial<SimConfig> = {}): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [], ...over });
  s.player.pos = [0, 0, 0];
  return s;
}
function run(s: Sim, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(IDLE));
  return all;
}
const byId = (s: Sim, id: number): Target => s.targets.find((t) => t.id === id)!;
const xz = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const alive = (s: Sim, kind?: string) => s.targets.filter((t) => t.alive && t.kind !== 'dummy' && (kind === undefined || kindOf(t) === kind));
const count = (ev: SimEvent[], t: SimEvent['t']) => ev.filter((e) => e.t === t).length;

describe('navigation', () => {
  /** A long wall between the enemy (north) and the player (south), open only at its far ends. */
  const WALL: AABB = { min: [-24, 0, -6], max: [24, 4, -5] };
  /** A cup open to the north, the enemy inside it, the player south of it. */
  const CUP: AABB[] = [
    { min: [-6, 0, -4], max: [6, 4, -3] },
    { min: [-7, 0, -14], max: [-6, 4, -3] },
    { min: [6, 0, -14], max: [7, 4, -3] },
  ];

  for (const kind of ['chaser', 'shield', 'swarm', 'splitter', 'charger', 'boss'] as const) {
    it(`a ${kind} walks round a wall to reach the player instead of wedging on it`, () => {
      const s = sim({ solids: [WALL] });
      s.player.pos = [0, 0, 4];
      const t = byId(s, spawnEnemy(s, kind, [0, 0, -14], 1));
      let reached = false;
      for (let i = 0; i < 60 * 30 && !reached; i++) {
        s.player.invulnS = 1e9;
        s.step(IDLE);
        // The boss holds off a few metres to fire; it only has to get round to the player's side.
        reached = xz(t.pos, s.player.pos) < t.radius + (kind === 'boss' ? 8 : 2) && t.pos[2] > -3;
      }
      expect(reached).toBe(true);
    });

    it(`a ${kind} gets out of a cup that opens away from the player`, () => {
      const s = sim({ solids: CUP });
      s.player.pos = [0, 0, 4];
      const t = byId(s, spawnEnemy(s, kind, [0, 0, -8], 1));
      let reached = false;
      for (let i = 0; i < 60 * 30 && !reached; i++) {
        s.player.invulnS = 1e9;
        s.step(IDLE);
        // The boss holds off a few metres to fire; it only has to get round to the player's side.
        reached = xz(t.pos, s.player.pos) < t.radius + (kind === 'boss' ? 8 : 2) && t.pos[2] > -3;
      }
      expect(reached).toBe(true);
    });
  }

  it('in every layout, a chaser from every spawn reaches the player start', () => {
    for (const layout of LAYOUTS) {
      for (const sp of layout.spawns.filter((_, i) => i % 3 === 0)) {
        const s = new Sim({ seed: 2, bounds: ARENA_BOUNDS, solids: layout.solids });
        s.player.pos = [...layout.playerStart];
        const t = byId(s, spawnEnemy(s, 'chaser', sp, 1));
        let reached = false;
        for (let i = 0; i < 60 * 30 && !reached; i++) {
          s.player.invulnS = 1e9;
          s.step(IDLE);
          reached = xz(t.pos, s.player.pos) < 3;
        }
        expect(reached, `${layout.name} from ${sp}`).toBe(true);
      }
    }
  });

  it('enemies hop onto low crates (hover over the crate top) and walk round tall walls', () => {
    const crate: AABB = { min: [-3, 0, -6], max: [3, 1.2, -4] };
    const s = sim({ solids: [crate] });
    s.player.pos = [0, 0, 4];
    const t = byId(s, spawnEnemy(s, 'chaser', [0, 0, -12], 1));
    let highest = 0;
    for (let i = 0; i < 60 * 4; i++) { s.player.invulnS = 1e9; s.step(IDLE); highest = Math.max(highest, t.pos[1]); }
    expect(highest).toBeCloseTo(1.2 + ENEMY_STATS.chaser.height, 6);
    expect(t.pos[1]).toBeCloseTo(ENEMY_STATS.chaser.height, 6); // back down past it
  });

  it('enemies keep apart: a pack spawned on one spot spreads out', () => {
    const s = sim();
    s.player.pos = [0, 0, 20];
    for (let i = 0; i < 10; i++) spawnEnemy(s, 'chaser', [0, 0, -10], 1);
    run(s, 120);
    const es = alive(s);
    let closest = Infinity;
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) closest = Math.min(closest, xz(es[i]!.pos, es[j]!.pos));
    expect(closest).toBeGreaterThanOrEqual(2 * ENEMY_STATS.chaser.radius - 0.05);
  });

  it('a swarm surrounds the player instead of queueing on one side', () => {
    const s = sim();
    spawnEnemy(s, 'swarm', [0, 0, -12], 1);
    for (let i = 0; i < 60 * 6; i++) { s.player.invulnS = 1e9; s.step(IDLE); }
    const angles = alive(s, 'swarm').map((t) => Math.atan2(t.pos[0], t.pos[2])).sort((a, b) => a - b);
    expect(angles.length).toBe(8);
    let gap = 0;
    for (let i = 0; i < angles.length; i++) gap = Math.max(gap, ((angles[(i + 1) % angles.length]! - angles[i]! + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI);
    expect(gap).toBeLessThan(Math.PI); // no half-circle left open
  });

  it('a shooter behind a wall moves until it can see the player, then fires', () => {
    const s = sim({ solids: [{ min: [-10, 0, -6], max: [10, 4, -5] }] });
    spawnEnemy(s, 'shooter', [0, 0, -14], 1);
    const ev = run(s, 60 * 12);
    expect(count(ev, 'enemyFire')).toBeGreaterThan(0);
  });
});

describe('enemy kinds', () => {
  it('every kind spawns with its stats, borrows a base body and names itself in variant', () => {
    const s = sim();
    for (const k of ENEMY_KINDS) {
      const id = spawnEnemy(s, k, [5, 0, -20], 1);
      const t = byId(s, id);
      expect(kindOf(t)).toBe(k);
      expect(['chaser', 'shooter', 'shield', 'swarm', 'boss']).toContain(t.kind);
      expect(t.radius).toBe(ENEMY_STATS[k].radius);
      expect(t.pos[1]).toBeCloseTo(Math.max(ENEMY_STATS[k].height, ENEMY_STATS[k].radius + 0.1), 9);
    }
  });

  it('a chaser shows its tell (a lunge warning), stops, then lunges fast', () => {
    const s = sim();
    const t = byId(s, spawnEnemy(s, 'chaser', [0, 0, -12], 1));
    let told = false;
    let fastest = 0;
    for (let i = 0; i < 60 * 4; i++) {
      s.player.invulnS = 1e9;
      s.step(IDLE);
      if (worldOf(s).telegraphs.some((g) => g.kind === 'lunge' && g.source === t.id)) told = true;
      if (told) fastest = Math.max(fastest, Math.hypot(t.vel[0], t.vel[2]));
    }
    expect(told).toBe(true);
    expect(fastest).toBeGreaterThan(ENEMY_STATS.chaser.speed * (LUNGE_MUL - 0.5));
  });

  it('a charger winds up with a lane warning, dashes at CHARGE_SPEED, and a wall dazes it', () => {
    const s = sim({ solids: [{ min: [-10, 0, 8], max: [10, 4, 9] }] });
    s.player.pos = [0, 0, 6];
    const t = byId(s, spawnEnemy(s, 'charger', [0, 0, -10], 1));
    let lane = false;
    let fastest = 0;
    let dazed = false;
    for (let i = 0; i < 60 * 6; i++) {
      s.player.invulnS = 1e9;
      s.step(IDLE);
      if (worldOf(s).telegraphs.some((g) => g.kind === 'charge' && g.source === t.id)) lane = true;
      fastest = Math.max(fastest, Math.hypot(t.vel[0], t.vel[2]));
      if (t.ai!.act === 3) dazed = true;
      // Step aside once the lane is locked so it runs on into the wall.
      if (lane) s.player.pos = [6, 0, 6];
    }
    expect(lane).toBe(true);
    expect(fastest).toBeGreaterThan(CHARGE_SPEED * 0.9);
    expect(dazed).toBe(true);
  });

  it('a sniper shows a charge line that locks before it fires; stepping aside after the lock dodges it', () => {
    const s = sim();
    spawnEnemy(s, 'sniper', [0, 0, -25], 1);
    let locked = false;
    let fired = false;
    for (let i = 0; i < 60 * 8 && !fired; i++) {
      const tg = worldOf(s).telegraphs.find((g) => g.kind === 'sniper');
      if (tg?.locked) { locked = true; s.player.pos = [3, 0, 0]; }
      for (const e of s.step(IDLE)) if (e.t === 'enemyFire') fired = true;
    }
    expect(locked).toBe(true);
    expect(fired).toBe(true);
    expect(Math.hypot(...s.orbs[0]!.vel)).toBeCloseTo(SNIPER_SPEED, 6);
    run(s, 120);
    expect(s.player.pips).toBe(5);
  });

  it('a sniper that is not dodged hits', () => {
    const s = sim();
    spawnEnemy(s, 'sniper', [0, 0, -25], 1);
    run(s, 60 * 6);
    expect(s.player.pips).toBeLessThan(5);
  });

  it('a bomber lobs a falling shell with a landing warning; it bursts where it lands and hurts a player who stays', () => {
    const s = sim();
    spawnEnemy(s, 'bomber', [0, 0, -14], 1);
    let warned = false;
    let shell = false;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      ev.push(...s.step(IDLE));
      if (s.orbs.some((o) => o.gravity === BOMB_GRAVITY && (o.blast ?? 0) > 0)) shell = true;
      if (worldOf(s).telegraphs.some((g) => g.kind === 'bomb')) warned = true;
    }
    expect(shell).toBe(true);
    expect(warned).toBe(true);
    expect(ev.some((e) => e.t === 'effect' && e.kind === 'explode')).toBe(true);
    expect(s.player.pips).toBeLessThan(5);
  });

  it('a splitter splits into splitlings when it dies (counted as pending until then)', () => {
    const s = sim();
    s.player.pos = [0, 0, 25];
    const t = byId(s, spawnEnemy(s, 'splitter', [0, 0, -10], 1));
    const ev: SimEvent[] = [];
    s.killEnemies(ev);
    expect(t.alive).toBe(false);
    expect(pendingUnits(s)).toBe(SPLIT_COUNT);
    s.step(IDLE);
    expect(alive(s, 'splitling')).toHaveLength(SPLIT_COUNT);
    expect(pendingUnits(s)).toBe(0);
    // Splitlings do not split again.
    s.killEnemies(ev);
    s.step(IDLE);
    expect(alive(s)).toHaveLength(0);
  });

  it('a healer mends a hurt ally nearby and stays back from the player', () => {
    const s = sim();
    s.player.pos = [0, 0, 20];
    const ally = byId(s, spawnEnemy(s, 'shield', [0, 0, -10], 1));
    const h = byId(s, spawnEnemy(s, 'healer', [3, 0, -12], 1));
    ally.hp = ally.maxHp * 0.3;
    run(s, 60 * 3);
    expect(ally.hp).toBeGreaterThanOrEqual(ally.maxHp * (0.3 + HEALER_FRACTION) - 1e-6);
    expect(worldOf(s).feed.length + 1).toBeGreaterThan(0);
    expect(xz(h.pos, s.player.pos)).toBeGreaterThan(8);
  });

  it('elites and mini-bosses are bigger, tougher and ranked', () => {
    const s = sim();
    const e = byId(s, spawnEnemy(s, 'chaser', [0, 0, -10], 1, 'elite'));
    const m = byId(s, spawnEnemy(s, 'charger', [5, 0, -10], 1, 'miniboss'));
    expect(e.rank).toBe('elite');
    expect(e.radius).toBeCloseTo(ENEMY_STATS.chaser.radius * RANKS.elite.radius, 9);
    expect(e.hp).toBeCloseTo(ENEMY_STATS.chaser.hp * RANKS.elite.hp, 9);
    expect(m.rank).toBe('miniboss');
    expect(m.hp).toBeCloseTo(ENEMY_STATS.charger.hp * RANKS.miniboss.hp, 9);
    expect(m.radius).toBeGreaterThan(ENEMY_STATS.charger.radius * 1.5);
  });

  it('is deterministic: the same seed and spawns give the same state', () => {
    const play = () => {
      const s = sim({ solids: LAYOUTS[3]!.solids, bounds: ARENA_BOUNDS });
      s.player.pos = [0, 0, 20];
      ENEMY_KINDS.forEach((k: SpawnKind, i) => spawnEnemy(s, k, [-20 + i * 4, 0, -20], 3, i % 3 === 0 && k !== 'swarm' ? 'elite' : undefined));
      run(s, 600);
      return JSON.stringify([s.targets.map((t) => [t.id, t.pos, t.hp]), s.orbs, s.player.pips]);
    };
    expect(play()).toBe(play());
  });

  it(`never splits past MAX_ENEMIES (${MAX_ENEMIES})`, () => {
    const s = sim();
    s.player.pos = [0, 0, 28];
    for (let i = 0; i < MAX_ENEMIES; i++) spawnEnemy(s, 'splitter', [-28 + (i % 16) * 3.5, 0, -28 + Math.floor(i / 16) * 3], 1);
    const ev: SimEvent[] = [];
    s.killEnemies(ev);
    s.targets[0]!.alive = true; // one survivor keeps the count near the cap
    s.targets[0]!.hp = 10;
    s.step(IDLE);
    expect(alive(s).length).toBeLessThanOrEqual(MAX_ENEMIES);
  });
});

describe('boss phases', () => {
  it('changes phase at 2/3 and 1/3 hp, announcing each with a ring', () => {
    const s = sim();
    s.player.invulnS = 1e9;
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 1));
    run(s, 30);
    expect(b.ai!.phase).toBe(1);
    b.hp = b.maxHp * 0.6;
    s.step(IDLE);
    expect(b.ai!.phase).toBe(2);
    expect(worldOf(s).feed.some((f) => f.t === 'phase' && f.value === 2)).toBe(true);
    b.hp = b.maxHp * 0.3;
    s.step(IDLE);
    expect(b.ai!.phase).toBe(3);
  });

  it('phase 2 fires a two-arm spiral (pairs of orbs, turning)', () => {
    const s = sim();
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 1));
    b.hp = b.maxHp * 0.5;
    const pairs: number[] = [];
    for (let i = 0; i < 60 * 4; i++) {
      s.player.invulnS = 1e9;
      for (const e of s.step(IDLE)) if (e.t === 'enemyFire') pairs.push(e.count);
    }
    expect(pairs.filter((c) => c === 2).length).toBeGreaterThan(10);
  });

  it('phase 3 rings leave a gap toward the player (dodgeable)', () => {
    const s = sim();
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 1));
    b.hp = b.maxHp * 0.2;
    let ring: number[] | null = null;
    for (let i = 0; i < 60 * 8 && !ring; i++) {
      s.player.invulnS = 1e9;
      const before = new Set(s.orbs.map((o) => o.id));
      for (const e of s.step(IDLE)) {
        if (e.t === 'enemyFire' && e.count === BOSS_GAP_RING - BOSS_GAP) ring = s.orbs.filter((o) => !before.has(o.id)).map((o) => Math.atan2(o.vel[0], o.vel[2]));
      }
    }
    expect(ring).not.toBeNull();
    const toPlayer = Math.atan2(s.player.pos[0] - b.pos[0], s.player.pos[2] - b.pos[2]);
    const nearest = Math.min(...ring!.map((a) => Math.abs(Math.atan2(Math.sin(a - toPlayer), Math.cos(a - toPlayer)))));
    expect(nearest).toBeGreaterThan(0.3);
  });

  it('keeps the orb cap through every phase', () => {
    const s = sim();
    const b = byId(s, spawnEnemy(s, 'boss', [0, 0, -20], 1));
    let most = 0;
    for (let i = 0; i < 60 * 30; i++) {
      s.player.invulnS = 1e9;
      if (i === 600) b.hp = b.maxHp * 0.5;
      if (i === 1200) b.hp = b.maxHp * 0.2;
      s.step(IDLE);
      most = Math.max(most, s.orbs.length);
    }
    expect(most).toBeLessThanOrEqual(96);
    expect(most).toBeGreaterThan(20);
  });
});

describe('room extras', () => {
  it('telegraphed spawns show a warning, then arrive', () => {
    const s = sim();
    queueSpawn(s, 'chaser', [0, 0, -15], 1, 0.5);
    s.step(IDLE);
    expect(worldOf(s).telegraphs.filter((g) => g.kind === 'spawn')).toHaveLength(1);
    expect(alive(s)).toHaveLength(0);
    expect(pendingUnits(s)).toBe(1);
    run(s, 30);
    expect(alive(s)).toHaveLength(1);
    expect(pendingUnits(s)).toBe(0);
  });

  it('emits enemySpawn on arrival, enemyWindup on a tell, bossPhase and bossSummon', () => {
    const s = sim();
    queueSpawn(s, 'charger', [0, 0, -12], 1, 0.2, 'elite');
    const ev = run(s, 60 * 3);
    expect(ev.find((e) => e.t === 'enemySpawn')).toMatchObject({ kind: 'charger', rank: 'elite' });
    expect(ev.find((e) => e.t === 'enemyWindup')).toMatchObject({ kind: 'charger' });
    const b = sim();
    const boss = byId(b, spawnEnemy(b, 'boss', [0, 0, -20], 1));
    boss.hp = boss.maxHp * 0.5;
    b.player.invulnS = 1e9;
    const bev = run(b, 60 * 10);
    expect(bev.some((e) => e.t === 'bossPhase' && e.phase === 2)).toBe(true);
    expect(bev.some((e) => e.t === 'bossSummon' && e.count > 0)).toBe(true);
  });

  it('lava hurts a player on the floor over it; spikes only while up; a jump clears both', () => {
    const s = sim();
    setupRoom(s, { hazards: [{ kind: 'lava', min: [-1, -1], max: [1, 1] }, { kind: 'spikes', min: [5, -1], max: [7, 1] }] });
    s.player.pos = [0, 0.5, 0];
    run(s, 30);
    expect(s.player.pips).toBe(5);
    // Lava glows under the feet first (LAVA_STEP_GRACE_S), then burns.
    s.player.pos = [0, 0, 0];
    s.step(IDLE);
    expect(s.player.pips).toBe(5);
    run(s, Math.ceil(LAVA_STEP_GRACE_S / DT));
    expect(s.player.pips).toBe(4);
    s.player.pos = [6, 0, 0];
    s.player.invulnS = 0;
    let hurtWhileDown = false;
    for (let i = 0; i < 60 * 3; i++) {
      const before = s.player.pips;
      const up = worldOf(s).spikesUp;
      s.step(IDLE);
      if (s.player.pips < before && !up && !worldOf(s).spikesUp) hurtWhileDown = true;
    }
    expect(s.player.pips).toBeLessThan(4);
    expect(hurtWhileDown).toBe(false);
  });

  it('an elite drops a pickup; walking over a pip pickup adds a pip, an overcharge boosts damage', () => {
    const s = sim();
    s.player.pos = [0, 0, 25];
    spawnEnemy(s, 'chaser', [0, 0, -10], 1, 'elite');
    s.killEnemies([]);
    s.step(IDLE);
    const drops = worldOf(s).drops;
    expect(drops).toHaveLength(1);
    s.player.pips = 3;
    const w = worldOf(s);
    w.drops = [{ id: 90, kind: 'pip', pos: [0, 0.5, 0], ageS: 0 }, { id: 91, kind: 'overcharge', pos: [0.5, 0.5, 0], ageS: 0 }];
    s.player.pos = [0, 0, 0];
    s.step(IDLE);
    expect(s.player.pips).toBe(4);
    expect(s.damageBoostMult).toBe(OVERCHARGE_DAMAGE);
    expect(w.drops).toHaveLength(0);
    expect(w.feed.filter((f) => f.t === 'pickup')).toHaveLength(2);
  });

  it('a barrel shot dead bursts, damaging enemies near it', () => {
    const s = sim();
    s.player.pos = [0, 0, 25];
    const b = byId(s, spawnBarrel(s, 0, -10));
    const e = byId(s, spawnEnemy(s, 'shooter', [2, 0, -10], 1));
    b.hp = 0; b.alive = false;
    const ev = run(s, 2);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(ev.some((x) => x.t === 'effect' && x.kind === 'explode')).toBe(true);
    // Only once.
    const hp = e.hp;
    run(s, 10);
    expect(e.hp).toBe(hp);
  });

  it('the explosive modifier: a dying enemy bursts after a fuse, hurting a player close by', () => {
    const s = sim();
    setupRoom(s, { mods: { explosive: true } });
    s.player.pos = [0, 0, 0];
    spawnEnemy(s, 'shooter', [0, 0, -2.5], 1);
    s.player.invulnS = 0;
    s.killEnemies([]);
    s.step(IDLE);
    expect(worldOf(s).telegraphs.some((g) => g.kind === 'fuse')).toBe(true);
    expect(s.player.pips).toBe(5);
    run(s, Math.ceil(EXPLODE_FUSE_S / DT) + 1);
    expect(s.player.pips).toBe(4);
  });

  it('low gravity lifts an airborne player and tells the game through playerMove', () => {
    const s = sim();
    setupRoom(s, { mods: { lift: 10 } });
    s.player.airborne = true;
    s.player.vel = [0, 2, 0];
    const ev = s.step(IDLE);
    expect(s.player.vel[1]).toBeCloseTo(2 + 10 * DT, 9);
    expect(ev.some((e) => e.t === 'playerMove')).toBe(true);
    s.player.airborne = false;
    expect(s.step(IDLE).some((e) => e.t === 'playerMove')).toBe(false);
  });

  it('the swift modifier speeds enemies up', () => {
    const go = (speed: number) => {
      const s = sim();
      setupRoom(s, { mods: { enemySpeed: speed } });
      s.player.pos = [0, 0, 25];
      const t = byId(s, spawnEnemy(s, 'shield', [0, 0, -20], 1));
      run(s, 60);
      return t.pos[2];
    };
    expect(go(1.25)).toBeGreaterThan(go(1) + 0.5);
  });
});
