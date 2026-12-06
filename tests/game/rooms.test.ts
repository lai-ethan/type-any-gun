import { describe, expect, it } from 'vitest';
import {
  ARENA_BOUNDS, BOSS_ROOM, LAYOUTS, MIN_SPAWN_DIST, MODIFIERS, MODIFIER_INFO, RANGE_LAYOUT, SPAWN_CLEARANCE, STEP_H,
  eliteChance, freeSpot, isBossRoom, layoutFor, layoutIndex, modifiersFor, pickSpawn, roomLabel, SPAWN_NEAR_M, SPAWN_FRONT_RAD, spawnCalls, unitsPerSpawn, wavesFor, type WaveEntry,
} from '../../src/game/rooms';
import { PLAYER } from '../../src/game/player';
import { BARREL_RADIUS, ENEMY_KINDS, SWARM_GROUP } from '../../src/sim/enemies';
import { buildGrid, cellOf, refreshField } from '../../src/sim/nav';
import type { AABB, Vec3 } from '../../src/sim/types';
import { BIOMES } from '../../src/game/progress/acts';

const xz = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** Horizontal distance from a point to a box (0 inside). */
function toBox(p: Vec3, b: AABB): number {
  const dx = Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]);
  const dz = Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]);
  return Math.hypot(dx, dz);
}
const count = (w: WaveEntry[], kind: WaveEntry['kind']) => w.filter((e) => e.kind === kind).reduce((n, e) => n + e.count, 0);
const total = (w: WaveEntry[]) => w.reduce((n, e) => n + e.count, 0);

describe('layouts', () => {
  it('has at least twelve distinct layouts in the 60 × 60 arena', () => {
    expect(LAYOUTS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(LAYOUTS.map((l) => l.name)).size).toBe(LAYOUTS.length);
    expect(ARENA_BOUNDS.min).toEqual([-30, 0, -30]);
    expect(ARENA_BOUNDS.max[0]).toBe(30);
    expect(ARENA_BOUNDS.max[2]).toBe(30);
  });

  it('every solid is a proper box inside the arena', () => {
    for (const l of LAYOUTS) {
      for (const b of l.solids) {
        for (let i = 0; i < 3; i++) {
          expect(b.max[i]!, l.name).toBeGreaterThan(b.min[i]!);
          expect(b.min[i]!, l.name).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[i]!);
          expect(b.max[i]!, l.name).toBeLessThanOrEqual(ARENA_BOUNDS.max[i]!);
        }
      }
    }
  });

  it('has verticality: most layouts have somewhere to stand at least 1.4 m up, reached by steps the player can jump', () => {
    // A climb is a chain of solid tops from the floor, each at most a jump (≈1 m) above one that touches it.
    const climbable = (solids: AABB[]) => {
      const reach = new Set<number>();
      let grew = true;
      while (grew) {
        grew = false;
        solids.forEach((b, i) => {
          if (reach.has(i)) return;
          const fromFloor = b.min[1] <= 0.05 && b.max[1] <= STEP_H + 0.31;
          const fromStep = [...reach].some((j) => {
            const a = solids[j]!;
            const touch = a.min[0] <= b.max[0] + 0.6 && b.min[0] <= a.max[0] + 0.6 && a.min[2] <= b.max[2] + 0.6 && b.min[2] <= a.max[2] + 0.6;
            return touch && b.max[1] - a.max[1] <= 1.0 && b.max[1] > a.max[1];
          });
          if (fromFloor || fromStep) { reach.add(i); grew = true; }
        });
      }
      return Math.max(0, ...[...reach].map((i) => solids[i]!.max[1]));
    };
    const high = LAYOUTS.filter((l) => climbable(l.solids) >= 1.4 - 1e-9);
    expect(high.length).toBeGreaterThanOrEqual(8);
  });

  for (const layout of [...LAYOUTS, RANGE_LAYOUT]) {
    it(`${layout.name}: the start point is outside every solid and hazard and inside the arena`, () => {
      const s = layout.playerStart;
      expect(s[1]).toBe(0);
      for (const b of layout.solids) expect(toBox(s, b)).toBeGreaterThan(PLAYER.radius);
      for (const h of layout.hazards ?? []) expect(s[0] < h.min[0] - 1 || s[0] > h.max[0] + 1 || s[2] < h.min[1] - 1 || s[2] > h.max[1] + 1).toBe(true);
      expect(s[0] - PLAYER.radius).toBeGreaterThan(ARENA_BOUNDS.min[0]);
      expect(s[0] + PLAYER.radius).toBeLessThan(ARENA_BOUNDS.max[0]);
      expect(s[2] - PLAYER.radius).toBeGreaterThan(ARENA_BOUNDS.min[2]);
      expect(s[2] + PLAYER.radius).toBeLessThan(ARENA_BOUNDS.max[2]);
    });
  }

  /** The start faces -z (yaw 0); this much of the view straight ahead must be open. */
  const CLEAR_AHEAD = 8;
  for (const layout of [...LAYOUTS, RANGE_LAYOUT]) {
    it(`${layout.name}: nothing solid within ${CLEAR_AHEAD} m straight ahead of the start (along -z, a body wide, up to head height)`, () => {
      const s = layout.playerStart;
      const half = PLAYER.radius + 0.1;
      for (const b of layout.solids) {
        const inLane = b.min[0] < s[0] + half && b.max[0] > s[0] - half && b.min[1] < 2 && b.max[1] > 0;
        const ahead = b.min[2] < s[2] && b.max[2] > s[2] - CLEAR_AHEAD;
        expect(inLane && ahead, `${layout.name}: solid ${JSON.stringify(b)} blocks the start`).toBe(false);
      }
      for (const p of layout.barrels ?? []) {
        const inLane = Math.abs(p[0] - s[0]) < half + BARREL_RADIUS;
        const ahead = p[2] < s[2] && p[2] + BARREL_RADIUS > s[2] - CLEAR_AHEAD;
        expect(inLane && ahead, `${layout.name}: barrel ${JSON.stringify(p)} blocks the start`).toBe(false);
      }
    });
  }

  /** Act I's rooms keep the view from the start open: nothing over chest height in the middle of the view. */
  const CHEST_M = 1.4, OPEN_AHEAD_M = 15, OPEN_HALF_DEG = 20;
  const actOne = new Set(BIOMES.filter((b) => b.act === 1).flatMap((b) => b.layouts));
  for (const layout of LAYOUTS.filter((l) => actOne.has(l.name))) {
    it(`${layout.name} (act I): nothing over ${CHEST_M} m within ${OPEN_AHEAD_M} m and ${OPEN_HALF_DEG}° of straight ahead of the start`, () => {
      const s = layout.playerStart;
      for (const b of layout.solids) {
        if (b.max[1] <= CHEST_M) continue;
        // Every corner and the nearest point of the box: any inside the wedge ahead counts.
        const cx = Math.max(b.min[0], Math.min(s[0], b.max[0])), cz = Math.max(b.min[2], Math.min(s[2], b.max[2]));
        const pts: [number, number][] = [[cx, cz], [b.min[0], b.min[2]], [b.max[0], b.min[2]], [b.min[0], b.max[2]], [b.max[0], b.max[2]], [s[0], Math.min(b.max[2], s[2])]];
        const inside = pts.some(([x, z]) => {
          if (z >= s[2]) return false; // beside or behind the start
          if (x === s[0] && !(b.min[0] <= s[0] && b.max[0] >= s[0])) return false;
          const d = Math.hypot(x - s[0], z - s[2]);
          const ang = Math.abs(Math.atan2(x - s[0], s[2] - z)) * 180 / Math.PI;
          return d < OPEN_AHEAD_M && ang < OPEN_HALF_DEG;
        });
        expect(inside, `${layout.name}: ${JSON.stringify(b)} stands tall in front of the start`).toBe(false);
      }
    });
  }

  for (const layout of LAYOUTS) {
    it(`${layout.name}: at least 8 spawns ≥ ${MIN_SPAWN_DIST} m from the start, each clear of solids, hazards and walls`, () => {
      const far = layout.spawns.filter((p) => xz(p, layout.playerStart) >= MIN_SPAWN_DIST);
      expect(far.length).toBeGreaterThanOrEqual(8);
      for (const p of layout.spawns) {
        // A boss (radius 1.5) or a swarm ring (1.2 + 0.25) fits at every spawn.
        for (const b of layout.solids) expect(toBox(p, b)).toBeGreaterThanOrEqual(SPAWN_CLEARANCE);
        for (const h of layout.hazards ?? []) expect(p[0] < h.min[0] || p[0] > h.max[0] || p[2] < h.min[1] || p[2] > h.max[1]).toBe(true);
        expect(p[0]).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[0] + 2);
        expect(p[0]).toBeLessThanOrEqual(ARENA_BOUNDS.max[0] - 2);
        expect(p[2]).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[2] + 2);
        expect(p[2]).toBeLessThanOrEqual(ARENA_BOUNDS.max[2] - 2);
      }
    });

    it(`${layout.name}: enemies can walk from every spawn to the player start (no sealed pockets)`, () => {
      const g = buildGrid(ARENA_BOUNDS, layout.solids);
      // Flood fill over open cells (4-way) from the start.
      const seen = new Uint8Array(g.nx * g.nz);
      const start = cellOf(g, layout.playerStart[0], layout.playerStart[2]);
      expect(g.blocked[start]).toBe(0);
      const stack = [start];
      seen[start] = 1;
      while (stack.length > 0) {
        const c = stack.pop()!;
        const i = c % g.nx;
        const j = (c - i) / g.nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.nz) continue;
          const n = jj * g.nx + ii;
          if (seen[n] || g.blocked[n]) continue;
          seen[n] = 1;
          stack.push(n);
        }
      }
      refreshField(g, layout.playerStart[0], layout.playerStart[2], 0);
      for (const p of layout.spawns) {
        const c = cellOf(g, p[0], p[2]);
        expect(g.blocked[c]).toBe(0);
        expect(seen[c], `spawn ${p} sealed off`).toBe(1);
        expect(Number.isFinite(g.cost[c]!)).toBe(true);
      }
    });

    it(`${layout.name}: hazards and barrels sit on open floor inside the arena`, () => {
      for (const h of layout.hazards ?? []) {
        expect(h.max[0]).toBeGreaterThan(h.min[0]);
        expect(h.max[1]).toBeGreaterThan(h.min[1]);
        expect(h.min[0]).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[0]);
        expect(h.max[1]).toBeLessThanOrEqual(ARENA_BOUNDS.max[2]);
      }
      for (const b of layout.barrels ?? []) for (const s of layout.solids) expect(toBox(b, s)).toBeGreaterThan(1);
    });
  }

  it('some layouts carry hazards and some barrels', () => {
    expect(LAYOUTS.filter((l) => (l.hazards ?? []).length > 0).length).toBeGreaterThanOrEqual(2);
    expect(LAYOUTS.filter((l) => (l.barrels ?? []).length > 0).length).toBeGreaterThanOrEqual(2);
  });

  it('room n of a run uses LAYOUTS[(seed + n) mod LAYOUTS.length]', () => {
    const n = LAYOUTS.length;
    expect(layoutFor(0, 1)).toBe(LAYOUTS[1]);
    expect(layoutFor(4, 3)).toBe(LAYOUTS[7 % n]);
    expect(layoutFor(17, 8)).toBe(LAYOUTS[25 % n]);
    expect(layoutIndex(-1, 0)).toBe(n - 1);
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
  it(`only picks spawns at least ${MIN_SPAWN_DIST} m from the given position, cycling through them`, () => {
    for (const layout of LAYOUTS) {
      for (let x = -28; x <= 28; x += 4) {
        for (let z = -28; z <= 28; z += 4) {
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

  it('falls back to the farthest spawn when none is far enough', () => {
    const layout = { name: 't', solids: [], spawns: [[1, 0, 0], [3, 0, 0], [-2, 0, 0]] as Vec3[], playerStart: [0, 0, 0] as Vec3 };
    expect(pickSpawn(layout, [0, 0, 0], 0)).toEqual([3, 0, 0]);
  });
});

describe('pickSpawn near band and facing', () => {
  const ang = (p: Vec3, from: Vec3, f: Vec3) => {
    const dx = p[0] - from[0], dz = p[2] - from[2];
    return Math.acos((dx * f[0] + dz * f[2]) / (Math.hypot(dx, dz) * Math.hypot(f[0], f[2])));
  };
  it(`with near: picks spawns between ${MIN_SPAWN_DIST} m and SPAWN_NEAR_M from the player whenever any exist (every layout, its start)`, () => {
    for (const layout of LAYOUTS) {
      const from = layout.playerStart;
      const band = layout.spawns.filter((p) => xz(p, from) >= MIN_SPAWN_DIST && xz(p, from) <= SPAWN_NEAR_M);
      expect(band.length, layout.name).toBeGreaterThan(0);
      for (let k = 0; k < 12; k++) {
        const p = pickSpawn(layout, from, k, { near: true });
        expect(xz(p, from), layout.name).toBeGreaterThanOrEqual(MIN_SPAWN_DIST);
        expect(xz(p, from), layout.name).toBeLessThanOrEqual(SPAWN_NEAR_M);
      }
    }
  });
  it('with facing: the opening spawns are in front of the player at the start of every layout', () => {
    for (const layout of LAYOUTS) {
      const from = layout.playerStart;
      const facing: Vec3 = [0, 0, -1];
      for (let k = 0; k < 4; k++) {
        const p = pickSpawn(layout, from, k, { near: true, facing });
        expect(ang(p, from, facing), `${layout.name} k${k} at ${p}`).toBeLessThanOrEqual(SPAWN_FRONT_RAD + 1e-9);
        expect(xz(p, from), layout.name).toBeLessThanOrEqual(SPAWN_NEAR_M);
      }
    }
  });
  it('without options it behaves as before (any far spawn, cycling)', () => {
    const layout = LAYOUTS[0]!;
    const from = layout.playerStart;
    const far = layout.spawns.filter((p) => xz(p, from) >= MIN_SPAWN_DIST);
    expect(pickSpawn(layout, from, 0)).toBe(far[0]);
  });
});

describe('wavesFor', () => {
  it('rooms 1–7 escalate within the room (several timed entries) and across rooms (more enemies, new kinds)', () => {
    const seen = new Set<string>();
    let prevKinds = 0;
    for (let n = 1; n < BOSS_ROOM; n++) {
      const w = wavesFor(n);
      expect(w.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < w.length; i++) expect(w[i]!.atS).toBeGreaterThanOrEqual(w[i - 1]!.atS);
      expect(w[0]!.atS).toBe(0);
      for (const e of w) seen.add(e.kind);
      expect(seen.size).toBeGreaterThanOrEqual(prevKinds);
      prevKinds = seen.size;
    }
    expect(total(wavesFor(7))).toBeGreaterThan(total(wavesFor(1)));
    // Every kind but the boss shows up before the boss room.
    for (const k of ENEMY_KINDS) if (k !== 'boss' && k !== 'splitling') expect(seen.has(k), k).toBe(true);
  });

  it('room 1 is gentle: chasers and two shooters', () => {
    expect(wavesFor(1).map((e) => e.kind)).toEqual(['chaser', 'chaser', 'shooter']);
  });

  it('rooms 4 and 6 end with a mini-boss', () => {
    expect(wavesFor(4).some((e) => e.rank === 'miniboss')).toBe(true);
    expect(wavesFor(6).some((e) => e.rank === 'miniboss')).toBe(true);
  });

  it('room 8 is the boss, with chasers and snipers later', () => {
    expect(BOSS_ROOM).toBe(8);
    expect(wavesFor(8)[0]).toEqual({ kind: 'boss', count: 1, atS: 0 });
    expect(count(wavesFor(8), 'boss')).toBe(1);
    expect(isBossRoom(8)).toBe(true);
    expect(roomLabel(8)).toBe('BOSS');
    expect(roomLabel(3)).toBe('ROOM 3');
  });

  it('overtime cycles rooms 5–7 scaled up, with a boss every fourth room', () => {
    for (const n of [9, 10, 11, 13, 14, 15, 17]) {
      expect(count(wavesFor(n), 'boss')).toBe(0);
      expect(roomLabel(n)).toBe(`ROOM ${n}`);
    }
    for (const n of [12, 16, 20, 24]) {
      expect(count(wavesFor(n), 'boss')).toBe(1);
      expect(roomLabel(n)).toBe('BOSS');
    }
    const minions = (n: number) => total(wavesFor(n)) - count(wavesFor(n), 'boss');
    for (let n = 9; n < 40; n++) expect(minions(n + 3)).toBeGreaterThan(minions(n));
    expect(minions(9)).toBeGreaterThan(total(wavesFor(5)));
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

describe('modifiers and elites', () => {
  it('rooms 1–2 and the boss room are plain; rooms 3–7 sometimes carry one', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(modifiersFor(seed, 1)).toEqual([]);
      expect(modifiersFor(seed, 2)).toEqual([]);
      expect(modifiersFor(seed, 8)).toEqual([]);
      for (let n = 3; n < 8; n++) expect(modifiersFor(seed, n).length).toBeLessThanOrEqual(1);
    }
    let some = 0;
    for (let seed = 0; seed < 50; seed++) for (let n = 3; n < 8; n++) some += modifiersFor(seed, n).length;
    expect(some).toBeGreaterThan(50);
    expect(some).toBeLessThan(200);
  });

  it('overtime keeps adding modifiers, each room keeping the last one\'s', () => {
    for (let seed = 0; seed < 20; seed++) {
      let prev: string[] = [];
      for (let n = 9; n < 25; n++) {
        const m = modifiersFor(seed, n);
        expect(m.length).toBeGreaterThanOrEqual(1);
        expect(m.slice(0, prev.length)).toEqual(prev);
        expect(new Set(m).size).toBe(m.length);
        prev = m;
      }
      expect(prev.length).toBe(Math.min(MODIFIERS.length, 8));
    }
    for (const m of MODIFIERS) expect(MODIFIER_INFO[m].label.length).toBeGreaterThan(0);
  });

  it('is deterministic for a seed', () => {
    expect(modifiersFor(7, 5)).toEqual(modifiersFor(7, 5));
    expect(modifiersFor(7, 15)).toEqual(modifiersFor(7, 15));
  });

  it('elites start in room 3 and grow more common; the elites modifier adds more', () => {
    expect(eliteChance(1)).toBe(0);
    expect(eliteChance(2)).toBe(0);
    expect(eliteChance(3)).toBeGreaterThan(0);
    expect(eliteChance(7)).toBeGreaterThan(eliteChance(3));
    expect(eliteChance(5, ['elites'])).toBeGreaterThan(eliteChance(5));
    expect(eliteChance(100, ['elites'])).toBeLessThanOrEqual(0.6);
  });
});

describe('freeSpot', () => {
  it('moves a point inside a pillar to its side, and leaves an open point alone', () => {
    const pillar = { min: [-1, 0, -1], max: [1, 0, 1] } as AABB;
    pillar.max[1] = 5;
    const [x, z] = freeSpot([pillar], 0, 0, 0, 0.4);
    expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThanOrEqual(1.4 - 1e-9);
    expect(freeSpot([pillar], 5, 0, 5, 0.4)).toEqual([5, 5]);
    // Standing on top of it (feet at its top) is free.
    expect(freeSpot([pillar], 0, 5, 0, 0.4)).toEqual([0, 0]);
  });
});
