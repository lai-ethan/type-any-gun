import { describe, expect, it } from 'vitest';
import {
  ARENA_BOUNDS, BOSS_ROOM, LAYOUTS, MIN_SPAWN_DIST, RANGE_LAYOUT, isBossRoom, layoutFor, layoutIndex, pickSpawn,
  roomLabel, spawnCalls, unitsPerSpawn, wavesFor, type WaveEntry,
} from '../../src/game/rooms';
import { PLAYER } from '../../src/game/player';
import { SWARM_GROUP } from '../../src/sim/enemies';
import type { AABB, Vec3 } from '../../src/sim/types';

const xz = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** Horizontal distance from a point to a box (0 inside). */
function toBox(p: Vec3, b: AABB): number {
  const dx = Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]);
  const dz = Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]);
  return Math.hypot(dx, dz);
}
const count = (w: WaveEntry[], kind: WaveEntry['kind']) => w.filter((e) => e.kind === kind).reduce((n, e) => n + e.count, 0);
const total = (w: WaveEntry[]) => w.reduce((n, e) => n + e.count, 0);
const plain = (w: WaveEntry[]) => w.map((e) => [e.kind, e.count, e.atS]);

describe('layouts', () => {
  it('has six distinct layouts in the 30 × 30 arena', () => {
    expect(LAYOUTS).toHaveLength(6);
    expect(new Set(LAYOUTS.map((l) => l.name)).size).toBe(6);
    expect(ARENA_BOUNDS.min).toEqual([-15, 0, -15]);
    expect(ARENA_BOUNDS.max[0]).toBe(15);
    expect(ARENA_BOUNDS.max[2]).toBe(15);
  });

  for (const layout of [...LAYOUTS, RANGE_LAYOUT]) {
    it(`${layout.name}: the start point is outside every solid and inside the arena`, () => {
      const s = layout.playerStart;
      expect(s[1]).toBe(0);
      for (const b of layout.solids) expect(toBox(s, b)).toBeGreaterThan(PLAYER.radius);
      expect(s[0] - PLAYER.radius).toBeGreaterThan(ARENA_BOUNDS.min[0]);
      expect(s[0] + PLAYER.radius).toBeLessThan(ARENA_BOUNDS.max[0]);
      expect(s[2] - PLAYER.radius).toBeGreaterThan(ARENA_BOUNDS.min[2]);
      expect(s[2] + PLAYER.radius).toBeLessThan(ARENA_BOUNDS.max[2]);
    });
  }

  for (const layout of LAYOUTS) {
    it(`${layout.name}: at least 6 spawns ≥ 8 m from the start, each clear of solids and walls`, () => {
      const far = layout.spawns.filter((p) => xz(p, layout.playerStart) >= MIN_SPAWN_DIST);
      expect(far.length).toBeGreaterThanOrEqual(6);
      for (const p of layout.spawns) {
        // A boss (radius 1.5) or a swarm ring (1.2 + 0.25) fits at every spawn.
        for (const b of layout.solids) expect(toBox(p, b)).toBeGreaterThanOrEqual(2);
        expect(p[0]).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[0] + 2);
        expect(p[0]).toBeLessThanOrEqual(ARENA_BOUNDS.max[0] - 2);
        expect(p[2]).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[2] + 2);
        expect(p[2]).toBeLessThanOrEqual(ARENA_BOUNDS.max[2] - 2);
      }
    });
  }

  it('room n of a run uses LAYOUTS[(seed + n) mod 6]', () => {
    expect(layoutFor(0, 1)).toBe(LAYOUTS[1]);
    expect(layoutFor(4, 3)).toBe(LAYOUTS[1]);
    expect(layoutFor(17, 8)).toBe(LAYOUTS[25 % 6]);
    expect(layoutIndex(-1, 0)).toBe(5);
  });

  it('never uses the same layout twice in a row, for any seed', () => {
    const seeds = [0, 1, 2, 3, 4, 5, 6, 7, 41, 1e6 + 3, 2 ** 31 - 1, 1733400000000, -1, -7];
    for (let s = 0; s < 200; s++) seeds.push(s * 7919);
    for (const seed of seeds) {
      for (let room = 1; room < 40; room++) expect(layoutIndex(seed, room + 1)).not.toBe(layoutIndex(seed, room));
    }
  });
});

describe('pickSpawn', () => {
  it('only picks spawns at least 8 m from the given position, cycling through them', () => {
    for (const layout of LAYOUTS) {
      for (let x = -14; x <= 14; x += 2) {
        for (let z = -14; z <= 14; z += 2) {
          const from: Vec3 = [x, 0, z];
          const far = layout.spawns.filter((p) => xz(p, from) >= MIN_SPAWN_DIST);
          const picked = new Set<Vec3>();
          for (let k = 0; k < 12; k++) {
            const p = pickSpawn(layout, from, k);
            if (far.length > 0) expect(xz(p, from)).toBeGreaterThanOrEqual(MIN_SPAWN_DIST);
            picked.add(p);
          }
          if (far.length > 0) expect(picked.size).toBe(Math.min(far.length, 12));
        }
      }
    }
  });

  it('falls back to the farthest spawn when none is 8 m away', () => {
    const layout = { name: 't', solids: [], spawns: [[1, 0, 0], [3, 0, 0], [-2, 0, 0]] as Vec3[], playerStart: [0, 0, 0] as Vec3 };
    expect(pickSpawn(layout, [0, 0, 0], 0)).toEqual([3, 0, 0]);
  });
});

describe('wavesFor', () => {
  it('rooms 1–7 send the table, later entries arriving at 0, 8 and 16 s', () => {
    expect(plain(wavesFor(1))).toEqual([['chaser', 5, 0]]);
    expect(plain(wavesFor(2))).toEqual([['chaser', 6, 0], ['shooter', 2, 8]]);
    expect(plain(wavesFor(3))).toEqual([['swarm', 16, 0], ['shooter', 2, 8]]);
    expect(plain(wavesFor(4))).toEqual([['chaser', 4, 0], ['shield', 2, 8], ['shooter', 2, 16]]);
    expect(plain(wavesFor(5))).toEqual([['swarm', 24, 0], ['shield', 3, 8]]);
    expect(plain(wavesFor(6))).toEqual([['chaser', 6, 0], ['shooter', 4, 8], ['shield', 2, 16]]);
    expect(plain(wavesFor(7))).toEqual([['swarm', 16, 0], ['shield', 4, 8], ['shooter', 4, 16]]);
  });

  it('room 8 is the boss, with 4 chasers at 20 s', () => {
    expect(BOSS_ROOM).toBe(8);
    expect(plain(wavesFor(8))).toEqual([['boss', 1, 0], ['chaser', 4, 20]]);
    expect(isBossRoom(8)).toBe(true);
    expect(roomLabel(8)).toBe('BOSS');
    expect(roomLabel(3)).toBe('ROOM 3');
  });

  it('overtime escalates room 7 by 1 + 0.25 × (n − 8), with a boss every fourth room', () => {
    expect(plain(wavesFor(9))).toEqual([['swarm', 24, 0], ['shield', 5, 8], ['shooter', 5, 16]]);
    expect(plain(wavesFor(10))).toEqual([['swarm', 24, 0], ['shield', 6, 8], ['shooter', 6, 16]]);
    expect(plain(wavesFor(12))).toEqual([['boss', 1, 0], ['swarm', 32, 0], ['shield', 8, 8], ['shooter', 8, 16]]);
    for (const n of [9, 10, 11, 13, 14, 15, 17]) {
      expect(count(wavesFor(n), 'boss')).toBe(0);
      expect(roomLabel(n)).toBe(`ROOM ${n}`);
    }
    for (const n of [12, 16, 20, 24]) {
      expect(count(wavesFor(n), 'boss')).toBe(1);
      expect(roomLabel(n)).toBe('BOSS');
    }
    for (let n = 9; n < 40; n++) {
      for (const kind of ['swarm', 'shield', 'shooter'] as const) expect(count(wavesFor(n + 1), kind)).toBeGreaterThanOrEqual(count(wavesFor(n), kind));
      expect(total(wavesFor(n + 1)) - count(wavesFor(n + 1), 'boss')).toBeGreaterThan(total(wavesFor(n)) - count(wavesFor(n), 'boss'));
    }
    expect(count(wavesFor(9), 'shield')).toBeGreaterThan(count(wavesFor(7), 'shield'));
  });

  it('counts individual enemies: swarm in whole groups of 8, converted to spawn calls', () => {
    expect(unitsPerSpawn('swarm')).toBe(SWARM_GROUP);
    expect(unitsPerSpawn('chaser')).toBe(1);
    for (let n = 1; n < 40; n++) {
      for (const e of wavesFor(n)) {
        expect(Number.isInteger(e.count)).toBe(true);
        expect(e.count).toBeGreaterThan(0);
        if (e.kind === 'swarm') expect(e.count % SWARM_GROUP).toBe(0);
        expect(spawnCalls(e) * unitsPerSpawn(e.kind)).toBe(e.count);
      }
    }
    expect(spawnCalls({ kind: 'swarm', count: 16, atS: 0 })).toBe(2);
    expect(spawnCalls({ kind: 'shooter', count: 4, atS: 0 })).toBe(4);
  });
});
