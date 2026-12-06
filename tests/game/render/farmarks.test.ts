// Enemies never shrink to specks: past FAR_MARK_M a small marker floats over each one at a fixed
// angular size (at least FAR_MARK_ANGLE), the boss's bigger and from nearer; up close, none.
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FAR_MARK_ANGLE, FAR_MARK_M, RobotLayer } from '../../../src/game/render/robots';
import { ARENA_BOUNDS } from '../../../src/game/rooms';
import { spawnEnemy } from '../../../src/sim/enemies';
import { Sim } from '../../../src/sim/sim';
import { worldOf } from '../../../src/sim/world';
import { BOSSES } from '../../../src/game/progress/acts';

const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};
beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  for (const k of ['document', 'window']) saved[k] = g[k];
  g.document = g.document ?? { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  g.window = g.window ?? { addEventListener() {}, devicePixelRatio: 1 };
});
afterAll(() => { for (const k of Object.keys(saved)) g[k] = saved[k]; });

function marks(dist: number, kind: 'chaser' | 'boss'): { n: number; size: number } {
  const sim = new Sim({ seed: 1, bounds: ARENA_BOUNDS, solids: [] });
  if (kind === 'boss') worldOf(sim).bossProgram = BOSSES[0]!;
  spawnEnemy(sim, kind, [0, 0, -dist], 1);
  const layer = new RobotLayer(new THREE.Scene());
  const cam = new THREE.Vector3(0, 1.6, 0);
  for (let f = 0; f < 3; f++) layer.sync(sim.targets, 1 / 60, cam);
  const m = layer.farMarks;
  if (m.count === 0) return { n: 0, size: 0 };
  const mat = new THREE.Matrix4();
  m.getMatrixAt(0, mat);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  mat.decompose(p, q, s);
  return { n: m.count, size: s.x / p.distanceTo(cam) };
}

describe('far markers', () => {
  it('none up close; one past FAR_MARK_M, at least FAR_MARK_ANGLE across', () => {
    expect(marks(8, 'chaser').n).toBe(0);
    const far = marks(FAR_MARK_M + 10, 'chaser');
    expect(far.n).toBe(1);
    expect(far.size).toBeGreaterThanOrEqual(FAR_MARK_ANGLE - 1e-6);
  });
  it('the boss is marked from nearer, and bigger', () => {
    const b = marks(FAR_MARK_M - 4, 'boss');
    expect(b.n).toBe(1);
    expect(b.size).toBeGreaterThan(FAR_MARK_ANGLE * 1.4);
  });
});
