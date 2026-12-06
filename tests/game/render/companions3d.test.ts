// Companions read at range: the pet and the drone are drawn COMPANION_SCALE times their
// critter model and carry an accent marker, so at 15 m they stand well over a dozen pixels.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';

const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};
beforeAll(() => {
  const ctx = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}),
    set: () => true,
  });
  for (const k of ['document', 'window']) saved[k] = g[k];
  g.document = g.document ?? { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  g.window = g.window ?? { addEventListener() {}, devicePixelRatio: 1 };
});
afterAll(() => { for (const k of Object.keys(saved)) g[k] = saved[k]; });

/** Screen pixels a span of `m` metres covers at `d` metres on a 900 px tall 80 degree view. */
const px = (m: number, d: number) => (m / (2 * d * Math.tan((40 * Math.PI) / 180))) * 900;

describe('companions read at 5-15 m', () => {
  it.each(['pet', 'drone'])('a %s is at least 20 px across at 15 m and has a marker', async (kind) => {
    const { CompanionLayer, COMPANION_POP_S } = await import('../../../src/game/render/companions3d');
    const scene = new THREE.Scene();
    const layer = new CompanionLayer(scene);
    const c = { id: 1, kind, pos: [0, 0.4, 0] as [number, number, number], lifeS: 10, angle: 0 };
    for (let i = 0; i < 40; i++) layer.sync([c], COMPANION_POP_S / 20);
    scene.updateMatrixWorld(true);
    const group = scene.children.find((o) => o.type === 'Group' && o.children.length > 1)!;
    expect(group).toBeTruthy();
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    expect(px(Math.max(size.x, size.y, size.z), 15)).toBeGreaterThan(20);
    expect(group.children.some((o) => (o as THREE.Mesh).geometry?.type === 'OctahedronGeometry')).toBe(true);
    layer.clear();
    expect(layer.count).toBe(0);
  });
});
