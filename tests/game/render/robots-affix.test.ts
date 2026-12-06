// Every enemy kind × rank × affix builds (with the static merge on) and animates for
// 120 frames without throwing, warning or losing its marker parts: a marker that
// animates its own pieces must never be merged away (the 'splitting' halves were).
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AFFIX_IDS } from '../../../src/game/progress/acts';
import { RobotLayer } from '../../../src/game/render/robots';
import { ARENA_BOUNDS } from '../../../src/game/rooms';
import { normalize, STARTER } from '../../../src/recipe/schema';
import { ENEMY_STATS, spawnEnemy, type SpawnKind } from '../../../src/sim/enemies';
import { Sim } from '../../../src/sim/sim';
import type { Target } from '../../../src/sim/types';

const KINDS = (Object.keys(ENEMY_STATS) as (keyof typeof ENEMY_STATS)[]).filter((k) => k !== 'boss' && k !== 'swarm');
/** Real targets from the sim's own spawn path (kind, variant, ai as the game makes them). */
function targetsOf(): Target[] {
  const sim = new Sim({ seed: 1, bounds: ARENA_BOUNDS, solids: [] });
  sim.setRecipe(normalize(STARTER));
  const out: Target[] = [];
  let n = 0;
  for (const kind of KINDS) for (const rank of [undefined, 'elite', 'miniboss'] as const) for (const affix of [undefined, ...AFFIX_IDS]) {
    const before = sim.targets.length;
    spawnEnemy(sim, kind as SpawnKind, [(n % 12) * 3 - 18, 0, Math.floor(n / 12) * 3 - 18], 1, rank);
    n++;
    const t = sim.targets[before]!;
    if (affix) t.affix = affix;
    out.push(t);
  }
  return out;
}

// A canvas stand-in (the layer paints a blob-shadow texture at construction).
const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};
beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  for (const k of ['document', 'window']) saved[k] = g[k];
  g.document = g.document ?? { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  g.window = g.window ?? { addEventListener() {}, devicePixelRatio: 1 };
});
afterAll(() => { for (const k of Object.keys(saved)) g[k] = saved[k]; });

describe('robots with every rank and affix', () => {
  it('build and animate 120 frames without an error', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const layer = new RobotLayer(new THREE.Scene());
    const targets = targetsOf();
    expect(targets.length).toBe(KINDS.length * 3 * (AFFIX_IDS.length + 1));
    const cam = new THREE.Vector3(0, 1.6, 30);
    for (let f = 0; f < 120; f++) layer.sync(targets, 1 / 60, cam);
    expect(warn.mock.calls.map((c) => `${String(c[1])} ${String(c[2])} ${String(c[3])}: ${(c[4] as Error).stack?.split("\n").slice(0,3).join(" | ")}`)).toEqual([]);
    warn.mockRestore();
  });
});
