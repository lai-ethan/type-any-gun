// Enemies follow the player up stairs, onto platforms and crate tops: no raised spot in any
// layout is a safe place to stand. The player's reach is measured here independently of the
// sim's nav (a heightmap over a fine grid, climbing what the player can: a step-up or a jump
// plus a ledge climb, PLAYER_CLIMB_M), so a nav bug cannot hide behind itself.

import { describe, expect, it } from 'vitest';
import { LAYOUTS, ARENA_BOUNDS, type Layout } from '../../src/game/rooms';
import { STARTER, normalize } from '../../src/recipe/schema';
import { spawnEnemy, type SpawnKind } from '../../src/sim/enemies';
import { buildGrid, navReachableFrom, nodeOf } from '../../src/sim/nav';
import { DT, Sim } from '../../src/sim/sim';
import type { AABB, SimEvent, Vec3 } from '../../src/sim/types';

/** The most the player climbs in one go: a jump (about 1.05 m) and the ledge assist (0.45 m). */
const PLAYER_CLIMB_M = 1.5;
const STEP = 0.5;
const BODY = 0.4;

/** Height of the surface a player standing at (x, z) with feet near `y` would be on (the highest top ≤ y + climb under its body), or -1 if blocked overhead. */
function surfaceAt(solids: readonly AABB[], x: number, z: number, y: number, climb: number): number {
  // What it stands on: the highest top in reach under its middle (a body hanging over an edge stands on the lower side).
  let top = 0;
  for (const b of solids) {
    if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2]) continue;
    if (b.max[1] <= y + climb + 1e-6 && b.max[1] > top) top = b.max[1];
  }
  // A wall in the body's way (something it could not climb, within its height): not standable here.
  for (const b of solids) {
    if (x + BODY <= b.min[0] || x - BODY >= b.max[0] || z + BODY <= b.min[2] || z - BODY >= b.max[2]) continue;
    if (b.min[1] < top + 1.8 - 1e-6 && b.max[1] > Math.max(top, y) + PLAYER_CLIMB_M + 1e-6) return -1;
  }
  return top;
}

interface Spot { x: number; z: number; y: number }

/** Every surface spot (grid points) the player can reach from the start: walk, step, jump, drop. */
function playerSpots(l: Layout): Spot[] {
  const b = ARENA_BOUNDS;
  const nx = Math.round((b.max[0] - b.min[0]) / STEP);
  const seen = new Map<string, Spot>();
  const start: Spot = { x: l.playerStart[0], z: l.playerStart[2], y: 0 };
  const queue: Spot[] = [start];
  seen.set(`${start.x},${start.z},0`, start);
  while (queue.length > 0) {
    const s = queue.shift()!;
    for (const [dx, dz] of [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP]]) {
      const x = Math.round((s.x + dx!) / STEP) * STEP;
      const z = Math.round((s.z + dz!) / STEP) * STEP;
      if (x < b.min[0] + 1 || x > b.max[0] - 1 || z < b.min[2] + 1 || z > b.max[2] - 1) continue;
      const y = surfaceAt(l.solids, x, z, s.y, PLAYER_CLIMB_M);
      if (y < 0) continue;
      const k = `${x},${z},${y.toFixed(2)}`;
      if (seen.has(k)) continue;
      const n = { x, z, y };
      seen.set(k, n);
      queue.push(n);
    }
  }
  void nx;
  return [...seen.values()];
}

/** The highest spot per raised area (one per distinct top height and solid), for the chase tests. */
function raisedSpots(l: Layout): Spot[] {
  const spots = playerSpots(l).filter((s) => s.y > 0.05);
  const out: Spot[] = [];
  for (const s of spots.sort((a, b) => b.y - a.y || a.x - b.x || a.z - b.z)) {
    // One per area: skip a spot within 4 m of one already taken at the same height.
    if (out.some((o) => Math.abs(o.y - s.y) < 0.05 && Math.hypot(o.x - s.x, o.z - s.z) < 4)) continue;
    // Away from edges (the middle of what it stands on): all 4 neighbours at the same height.
    const same = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => Math.abs(surfaceAt(l.solids, s.x + dx! * 0.6, s.z + dz! * 0.6, s.y, 0) - s.y) < 0.05);
    if (!same) continue;
    out.push(s);
  }
  return out;
}

function farSpawn(l: Layout, s: Spot): Vec3 {
  let best = l.spawns[0]!;
  let bd = -1;
  for (const p of l.spawns) {
    const d = Math.hypot(p[0] - s.x, p[2] - s.z);
    // Far enough to need the route, near enough to finish in time.
    const score = d > 14 ? 100 - d : d;
    if (score > bd) { bd = score; best = p; }
  }
  return best;
}

/** Seconds until an enemy of `kind` spawned on the floor lands a hit on a player standing still at `s`, or Infinity. */
function timeToHit(l: Layout, s: Spot, kind: SpawnKind, limitS: number): number {
  const sim = new Sim({ seed: 3, bounds: ARENA_BOUNDS, solids: l.solids });
  sim.setRecipe(normalize(STARTER));
  sim.player.pos = [s.x, s.y, s.z];
  sim.player.pips = 99;
  spawnEnemy(sim, kind, farSpawn(l, s), 1);
  for (let i = 0; i < limitS / DT; i++) {
    sim.player.pos[0] = s.x; sim.player.pos[1] = s.y; sim.player.pos[2] = s.z;
    sim.player.vel = [0, 0, 0];
    const ev: SimEvent[] = sim.step({ held: false, pressed: false, reload: false });
    if (ev.some((e) => e.t === 'playerHurt')) return i * DT;
  }
  return Infinity;
}

const KINDS: SpawnKind[] = ['chaser', 'charger', 'shield', 'swarm'];
const LIMIT_S = 30;

describe('enemies climb after the player', () => {
  for (const l of LAYOUTS) {
    const spots = raisedSpots(l);
    if (spots.length === 0) continue;
    it(`${l.name}: chaser, charger, shield and swarm reach the player on every raised spot (${spots.length})`, () => {
      const miss: string[] = [];
      for (const s of spots) {
        for (const kind of KINDS) {
          const t = timeToHit(l, s, kind, LIMIT_S);
          if (!(t < LIMIT_S)) miss.push(`${kind} never reached (${s.x}, ${s.y.toFixed(1)}, ${s.z}) from ${farSpawn(l, s).join(",")}`);
        }
      }
      expect(miss).toEqual([]);
    }, 120_000);
  }
});

describe('nav reaches every player-standable surface', () => {
  it('from the enemy spawn points, by walking, stepping, a leap or a drop', () => {
    const bad: string[] = [];
    for (const l of LAYOUTS) {
      const g = buildGrid(ARENA_BOUNDS, l.solids);
      const reach = navReachableFrom(g, l.spawns.map((p) => [p[0], p[2]] as const));
      for (const s of playerSpots(l)) {
        // The nav is 1 m cells: a reachable node within a metre, no more than a step off the spot's height,
        // puts an enemy in reach of a player standing there.
        const ok = [-1, -0.5, 0, 0.5, 1].flatMap((dx) => [-1, -0.5, 0, 0.5, 1].map((dz) => [dx, dz])).some(([dx, dz]) => {
          const node = nodeOf(g, s.x + dx!, s.y, s.z + dz!);
          return reach[node] && Math.abs(g.h[node]! - s.y) <= 0.75;
        });
        if (!ok) bad.push(`${l.name}: (${s.x}, ${s.y.toFixed(1)}, ${s.z})`);
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });
});
