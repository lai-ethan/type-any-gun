// Boss arenas (rooms.ts BOSS_ARENAS) and enemy pathing in every room: from each spawn an
// enemy reaches the player at the start, over 50 seeds (each seed a different spawn pick
// and sim stream), in the ordinary layouts and the boss arenas alike.
import { describe, expect, it } from 'vitest';
import { ARENA_BOUNDS, BOSS_ARENAS, LAYOUTS, MIN_SPAWN_DIST, SPAWN_CLEARANCE, layoutNamed, pickSpawn, type Layout } from '../../src/game/rooms';
import { BOSSES } from '../../src/game/progress/acts';
import { BOSS_THEMES, themeFor } from '../../src/game/render/theme';
import { STARTER, normalize } from '../../src/recipe/schema';
import { spawnEnemy } from '../../src/sim/enemies';
import { buildGrid, cellOf, refreshField } from '../../src/sim/nav';
import { DT, Sim } from '../../src/sim/sim';
import type { AABB, Vec3 } from '../../src/sim/types';

const toBox = (p: Vec3, b: AABB) => Math.hypot(Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]), Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]));

describe('boss arenas', () => {
  it('each act boss has its own arena, palette and dressing', () => {
    const names = BOSSES.map((b) => b.arena);
    expect(new Set(names).size).toBe(3);
    for (const n of names) {
      const l = layoutNamed(n)!;
      expect(l, n).toBeTruthy();
      expect(LAYOUTS.includes(l)).toBe(false);
      expect(BOSS_THEMES[n], n).toBeTruthy();
      expect(themeFor(8, { name: n, boss: true })).toBe(BOSS_THEMES[n]);
      expect(l.landmark, n).toBeTruthy();
      expect((l.dress ?? []).length, n).toBeGreaterThan(0);
    }
    expect(new Set(names.map((n) => BOSS_THEMES[n]!.skyHorizon)).size).toBe(3);
  });

  it('the Warden fights among pillars, the Lamplighter among braziers, the Foundry Mind behind lava', () => {
    const col = layoutNamed('warden-coliseum')!;
    // Six tall pillars and two low ones between the gate and the Warden (so it is in view as the fight starts).
    expect(col.solids.filter((b) => b.max[1] >= 5 && b.max[0] - b.min[0] <= 3).length).toBeGreaterThanOrEqual(6);
    expect(col.solids.filter((b) => b.max[1] < 2.5 && b.max[1] > 1 && b.max[0] - b.min[0] <= 2.1 && b.max[2] - b.min[2] <= 2.1).length).toBeGreaterThanOrEqual(2);
    const bas = layoutNamed('lamplighter-bastion')!;
    expect((bas.dress ?? []).filter((d) => d.kind === 'brazier').length).toBe(4);
    expect((bas.dress ?? []).filter((d) => d.kind === 'lamppost').length).toBeGreaterThanOrEqual(4);
    const cal = layoutNamed('foundry-caldera')!;
    expect((cal.hazards ?? []).filter((h) => h.kind === 'lava').length).toBeGreaterThanOrEqual(8);
  });

  for (const l of BOSS_ARENAS) {
    it(`${l.name}: the boss arrives clear of solids and lava, far from the player, and the start is open`, () => {
      const b = l.bossSpawn!;
      expect(b).toBeTruthy();
      for (const s of l.solids) expect(toBox(b, s)).toBeGreaterThanOrEqual(SPAWN_CLEARANCE);
      for (const h of l.hazards ?? []) expect(b[0] < h.min[0] || b[0] > h.max[0] || b[2] < h.min[1] || b[2] > h.max[1]).toBe(true);
      expect(Math.hypot(b[0] - l.playerStart[0], b[2] - l.playerStart[2])).toBeGreaterThanOrEqual(MIN_SPAWN_DIST);
      for (const s of l.solids) expect(toBox(l.playerStart, s)).toBeGreaterThan(0.5);
      expect(l.spawns.filter((p) => Math.hypot(p[0] - l.playerStart[0], p[2] - l.playerStart[2]) >= MIN_SPAWN_DIST).length).toBeGreaterThanOrEqual(8);
      for (const s of l.solids) for (let i = 0; i < 3; i++) { expect(s.min[i]!).toBeGreaterThanOrEqual(ARENA_BOUNDS.min[i]!); expect(s.max[i]!).toBeLessThanOrEqual(ARENA_BOUNDS.max[i]!); }
    });
  }
});

/** Seconds until a chaser from `from` hurts a player standing at the start, or Infinity. */
function reach(l: Layout, from: Vec3, seed: number, limitS: number): number {
  const sim = new Sim({ seed, bounds: ARENA_BOUNDS, solids: l.solids });
  sim.setRecipe(normalize(STARTER));
  const s = l.playerStart;
  sim.player.pos = [s[0], s[1], s[2]];
  sim.player.pips = 99;
  spawnEnemy(sim, 'chaser', from, 1);
  for (let i = 0; i < limitS / DT; i++) {
    sim.player.pos[0] = s[0]; sim.player.pos[1] = s[1]; sim.player.pos[2] = s[2];
    sim.player.vel = [0, 0, 0];
    if (sim.step({ held: false, pressed: false, reload: false }).some((e) => e.t === 'playerHurt')) return i * DT;
  }
  return Infinity;
}

describe('every spawn point reaches the player start', () => {
  for (const l of [...LAYOUTS, ...BOSS_ARENAS]) {
    it(`${l.name}: the nav field is finite at every spawn, and a chaser gets there from the picked spawn over 50 seeds`, () => {
      const g = buildGrid(ARENA_BOUNDS, l.solids);
      refreshField(g, l.playerStart[0], l.playerStart[2], 0);
      for (const p of l.spawns) expect(Number.isFinite(g.cost[cellOf(g, p[0], p[2])]!), `${l.name} spawn ${p}`).toBe(true);
      const miss: string[] = [];
      for (let seed = 0; seed < 50; seed++) {
        const from = pickSpawn(l, l.playerStart, seed * 7 + 3);
        const t = reach(l, from, seed, 25);
        if (!(t < 25)) miss.push(`seed ${seed} from ${from.join(',')}`);
      }
      expect(miss).toEqual([]);
    }, 60_000);
  }
});
