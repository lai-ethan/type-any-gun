// Map branching: every non-boss step offers a real choice. The judge's Act I map
// offered a single node at steps 1–3 (each node had one edge out about half the
// time); now every node leads to at least two nodes, and the options are not two
// of the same kind when the next step has another kind to offer.

import { describe, expect, it } from 'vitest';
import { ACTS, STEPS_PER_ACT } from '../../../src/game/progress/acts';
import { NODE_TYPES, choicesAfter, generateActMap, validateActMap, type ActMap, type MapNode } from '../../../src/game/progress/runmap';
import { nodeRisk } from '../../../src/game/progress/nodetext';
import { BASE_OBJECTIVES, UNLOCKABLE_OBJECTIVES } from '../../../src/game/progress/objectives';

const ALL_OBJECTIVES = [...BASE_OBJECTIVES, ...UNLOCKABLE_OBJECTIVES];

const SEEDS = Array.from({ length: 500 }, (_, i) => (i * 2654435761 + 17) >>> 0);

/** A path that ends at `n` (any legal one: every node has a way in). */
function pathTo(map: ActMap, n: MapNode): string[] {
  const path = [n.id];
  let cur = n;
  for (let s = n.step - 1; s >= 0; s--) {
    const prev = map.steps[s]!.find((p) => p.next.includes(cur.id))!;
    path.unshift(prev.id);
    cur = prev;
  }
  return path;
}

describe('map branching', () => {
  it('offers at least two options at every non-boss step, for every node, over 500 seeds × 3 acts', () => {
    for (const seed of SEEDS) {
      for (const act of ACTS) {
        const map = generateActMap(seed, act);
        expect(choicesAfter(map, []).length, `seed ${seed} act ${act} step 0`).toBeGreaterThanOrEqual(2);
        for (const n of map.steps.flat()) {
          if (n.step >= STEPS_PER_ACT - 1) continue; // the last step leads to the boss
          const c = choicesAfter(map, pathTo(map, n));
          expect(c.length, `seed ${seed} act ${act} after ${n.id}`).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it('never offers only one kind of node when the step has another kind (act I step 0 is the tutorial fight)', () => {
    for (const seed of SEEDS) {
      for (const act of ACTS) {
        const map = generateActMap(seed, act);
        map.steps.forEach((row, s) => {
          if (act === 1 && s === 0) return;
          expect(new Set(row.map((n) => n.type)).size, `seed ${seed} act ${act} step ${s}`).toBeGreaterThanOrEqual(2);
        });
        for (const n of map.steps.flat()) {
          if (n.step >= STEPS_PER_ACT - 1) continue;
          const kinds = new Set(choicesAfter(map, pathTo(map, n)).map((m) => m.type));
          expect(kinds.size, `seed ${seed} act ${act} after ${n.id}`).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it('still meets every older guarantee with the extra edges, with every objective unlocked too', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      for (const act of ACTS) {
        expect(validateActMap(generateActMap(seed, act)), `seed ${seed} act ${act}`).toEqual([]);
        const all = generateActMap(seed, act, { objectives: ALL_OBJECTIVES });
        expect(validateActMap(all, { objectives: ALL_OBJECTIVES }), `seed ${seed} act ${act} (all objectives)`).toEqual([]);
      }
    }
  });

  it('gives every node a one-line risk/reward text naming the node', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      for (const act of ACTS) {
        for (const n of generateActMap(seed, act).steps.flat()) {
          const t = nodeRisk(n, act);
          expect(t).not.toContain('\n');
          expect(t.length).toBeLessThanOrEqual(90);
          expect(t.split(':')[0]!.length).toBeGreaterThan(2);
        }
      }
    }
    const types = new Set(NODE_TYPES);
    for (const t of types) {
      const n: MapNode = { id: 'x', step: 2, lane: 0, type: t, next: [], layout: 'plaza', seed: 1, ...(t === 'challenge' ? { objective: 'survive' as const } : {}) };
      expect(nodeRisk(n, 1)).toMatch(/^[A-Z][a-z]+: /);
    }
    const elite: MapNode = { id: 'e', step: 2, lane: 0, type: 'elite', next: [], layout: 'plaza', seed: 1 };
    expect(nodeRisk(elite, 1)).toMatch(/^Elite: a harder fight.*perk.*\d+ scrap/);
  });
});
