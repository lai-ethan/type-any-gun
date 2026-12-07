import { describe, expect, it } from 'vitest';
import { ACTS, BIOME_BY_ID, STEPS_PER_ACT } from '../../../src/game/progress/acts';
import {
  MAX_ATTEMPTS, MIN_PATH_FIGHTS, NODE_TYPES, choicesAfter, fewestFights, generateActMap, isValidPath, nodeById, reachableFrom, validateActMap, type ActMap, type NodeType,
} from '../../../src/game/progress/runmap';
import { BASE_OBJECTIVES } from '../../../src/game/progress/objectives';
import { makeRng } from '../../../src/game/progress/rng';

const SEEDS = Array.from({ length: 500 }, (_, i) => i * 2654435761 >>> 0);

describe('no act can be walked without fighting', () => {
  // The reported "act II's boss straight to act III's boss": seed 5's act III map let a hurt bot walk
  // cache, cache, cache, workshop, workshop to the boss. Every walk now meets MIN_PATH_FIGHTS combat rooms.
  it('every walk through every act meets at least MIN_PATH_FIGHTS fights', () => {
    for (const seed of [...SEEDS.slice(0, 200), 1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const act of ACTS) {
        const map = generateActMap(seed, act);
        expect(fewestFights(map).fights, `seed ${seed} act ${act}`).toBeGreaterThanOrEqual(MIN_PATH_FIGHTS);
      }
    }
  });
});

function randomWalk(map: ActMap, seed: number): string[] {
  const rng = makeRng(seed);
  const path: string[] = [];
  for (;;) {
    const c = choicesAfter(map, path);
    if (c.length === 0) return path;
    path.push(c[Math.floor(rng.next() * c.length)]!.id);
  }
}

describe('act map', () => {
  it('meets every guarantee over 500 seeds × 3 acts, without the fallback', () => {
    let attempts = 0;
    for (const seed of SEEDS) {
      for (const act of ACTS) {
        const map = generateActMap(seed, act);
        expect(validateActMap(map), `seed ${seed} act ${act}`).toEqual([]);
        expect(map.attempts, `seed ${seed} act ${act}`).toBeLessThanOrEqual(MAX_ATTEMPTS);
        attempts += map.attempts;
      }
    }
    // Generation is cheap: well under 3 attempts a map on average.
    expect(attempts / (SEEDS.length * 3)).toBeLessThan(3);
  });

  it('checks the guarantees explicitly (not only through validateActMap)', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      for (const act of ACTS) {
        const map = generateActMap(seed, act);
        expect(map.steps.length).toBe(STEPS_PER_ACT);
        for (const step of map.steps) { expect(step.length).toBeGreaterThanOrEqual(2); expect(step.length).toBeLessThanOrEqual(3); }
        for (const start of map.steps[0]!) {
          expect(start.type).not.toBe('elite');
          if (act === 1) expect(start.type).toBe('fight');
          const types = [...reachableFrom(map, start.id)].map((id) => nodeById(map, id)!.type);
          expect(types).toContain('rest');
          expect(types).toContain('workshop');
        }
        for (const step of map.steps.slice(0, 2)) {
          for (const n of step) {
            if (n.type !== 'elite') continue;
            for (const id of n.next) expect(nodeById(map, id)!.type, `${n.id} → ${id}`).not.toBe('elite');
          }
        }
      }
    }
  });

  it('is deterministic for a seed and differs between seeds', () => {
    for (const act of ACTS) {
      expect(generateActMap(42, act)).toEqual(generateActMap(42, act));
      expect(JSON.stringify(generateActMap(42, act))).not.toEqual(JSON.stringify(generateActMap(43, act)));
    }
  });

  it('every random walk is a valid path that reaches the boss in five picks', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      for (const act of ACTS) {
        const map = generateActMap(seed, act);
        const path = randomWalk(map, seed);
        expect(path.length).toBe(STEPS_PER_ACT);
        expect(isValidPath(map, path)).toBe(true);
        expect(choicesAfter(map, path)).toEqual([]);
        // Every step offered a real choice somewhere along the way.
        expect(choicesAfter(map, []).length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('rejects illegal paths', () => {
    const map = generateActMap(7, 2);
    const ok = randomWalk(map, 1);
    expect(isValidPath(map, ok.slice(0, 3))).toBe(true);
    expect(isValidPath(map, [ok[1]!])).toBe(false);
    expect(isValidPath(map, ['nope'])).toBe(false);
    expect(isValidPath(map, [...ok, ok[0]!])).toBe(false);
    // A node two steps on is never a choice.
    expect(choicesAfter(map, [ok[0]!]).every((n) => n.step === 1)).toBe(true);
  });

  it('uses every node type, in sensible proportions', () => {
    const counts = Object.fromEntries(NODE_TYPES.map((t) => [t, 0])) as Record<NodeType, number>;
    let total = 0;
    for (const seed of SEEDS) for (const act of ACTS) for (const n of generateActMap(seed, act).steps.flat()) { counts[n.type]++; total++; }
    for (const t of NODE_TYPES) expect(counts[t] / total, t).toBeGreaterThan(0.04);
    expect(counts.fight / total).toBeGreaterThan(0.25);
    expect(counts.fight / total).toBeLessThan(0.55);
  });

  it('challenge nodes only use unlocked objectives; layouts come from the act\'s biome', () => {
    for (const seed of SEEDS.slice(0, 100)) {
      for (const act of ACTS) {
        const base = generateActMap(seed, act);
        for (const n of base.steps.flat()) {
          if (n.type === 'challenge') expect(BASE_OBJECTIVES).toContain(n.objective);
          expect(BIOME_BY_ID.get(base.biome)!.layouts).toContain(n.layout);
        }
        const only = generateActMap(seed, act, { objectives: ['speedrun'] });
        for (const n of only.steps.flat()) if (n.type === 'challenge') expect(n.objective).toBe('speedrun');
        expect(validateActMap(only, { objectives: ['speedrun'] })).toEqual([]);
      }
    }
  });

  it('unlocked biomes join the act\'s rotation; locked ones never appear', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS.slice(0, 100)) {
      expect(generateActMap(seed, 1).biome).toBe('yards');
      seen.add(generateActMap(seed, 1, { biomes: new Set(['glasshouse']) }).biome);
    }
    expect([...seen].sort()).toEqual(['glasshouse', 'yards']);
  });
});

describe('act I eases in', () => {
  it('no elite or challenge on act I\'s first three steps, on any seed', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const map = generateActMap(seed, 1);
      for (let step = 0; step < 3; step++) {
        for (const n of map.steps[step]!) expect(['elite', 'challenge'], `seed ${seed} step ${step}`).not.toContain(n.type);
      }
    }
  });
});
