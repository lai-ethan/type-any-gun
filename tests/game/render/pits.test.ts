import { describe, expect, it } from 'vitest';
import { edgeField, floorRects, insideAny, openEdges, type Rect } from '../../../src/game/render/pits';
import { LAYOUTS } from '../../../src/game/rooms';

const R = (x0: number, z0: number, x1: number, z1: number): Rect => ({ min: [x0, z0], max: [x1, z1] });
const area = (rs: readonly Rect[]) => rs.reduce((a, r) => a + (r.max[0] - r.min[0]) * (r.max[1] - r.min[1]), 0);
const overlaps = (a: Rect, b: Rect) => a.min[0] < b.max[0] - 1e-9 && b.min[0] < a.max[0] - 1e-9 && a.min[1] < b.max[1] - 1e-9 && b.min[1] < a.max[1] - 1e-9;

const caldera = LAYOUTS.find((l) => l.name === 'caldera')!.hazards!.filter((h) => h.kind === 'lava').map((h) => R(h.min[0], h.min[1], h.max[0], h.max[1]));

describe('floorRects', () => {
  it('is the whole floor with no holes', () => {
    expect(floorRects(R(-5, -5, 5, 5), [])).toEqual([R(-5, -5, 5, 5)]);
  });

  it('covers the floor minus the holes exactly, without overlaps or pieces inside a hole', () => {
    const outer = R(-30.6, -30.6, 30.6, 30.6);
    const rects = floorRects(outer, caldera);
    expect(area(rects)).toBeCloseTo(area([outer]) - area(caldera), 6);
    for (let i = 0; i < rects.length; i++) {
      for (const h of caldera) expect(overlaps(rects[i]!, h)).toBe(false);
      for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i]!, rects[j]!)).toBe(false);
    }
  });

  it('clips holes that reach past the floor', () => {
    const rects = floorRects(R(0, 0, 10, 10), [R(-2, -2, 2, 2)]);
    expect(area(rects)).toBeCloseTo(100 - 4, 6);
  });
});

describe('openEdges', () => {
  it('rings a single pool all the way round in short pieces', () => {
    const pieces = openEdges([R(0, 0, 4, 2)], 0.5);
    const len = pieces.reduce((a, p) => a + Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), 0);
    expect(len).toBeCloseTo(12, 6);
    for (const p of pieces) expect(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1])).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  it('leaves out the edges two touching pools share, so a moat has no ridge down it', () => {
    const pieces = openEdges(caldera, 0.5);
    for (const p of pieces) {
      const mx = (p.a[0] + p.b[0]) / 2, mz = (p.a[1] + p.b[1]) / 2;
      expect(insideAny(caldera, mx + p.out[0] * 0.05, mz + p.out[1] * 0.05)).toBe(false);
      expect(insideAny(caldera, mx - p.out[0] * 0.05, mz - p.out[1] * 0.05)).toBe(true);
    }
    // Two strips touching along x = 0..1: the shared edge is gone.
    const two = openEdges([R(0, 0, 1, 1), R(1, 0, 2, 1)], 1);
    expect(two.length).toBe(6);
  });
});

describe('edgeField', () => {
  it('is zero outside, grows toward the middle and ignores shared edges', () => {
    const f = edgeField([R(0, 0, 2, 4), R(2, 0, 4, 4)], 8, 1.5);
    const at = (x: number, z: number) => f.dist[Math.floor((z - f.origin[1]) * f.res) * f.nx + Math.floor((x - f.origin[0]) * f.res)]!;
    expect(at(-0.05, 2)).toBe(0);
    expect(at(0.06, 2)).toBeLessThan(0.1);
    // On the seam between the two strips, 2 m from the nearest bank: capped, not zero.
    expect(at(2.01, 2)).toBeGreaterThan(1.4);
    expect(at(1, 2)).toBeGreaterThan(0.85);
    expect(at(1, 2)).toBeLessThan(1.15);
  });
});

describe('floorGeometry', () => {
  it('is a flat, upward sheet at the floor height with the pools cut out', async () => {
    const { floorGeometry } = await import('../../../src/game/render/world');
    const geo = floorGeometry([-30.6, -30.6], [30.6, 30.6], 0, caldera, 4);
    const pos = geo.getAttribute('position');
    const idx = geo.getIndex()!;
    let a = 0;
    for (let t = 0; t < idx.count; t += 3) {
      const [i, j, k] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const ux = pos.getX(j) - pos.getX(i), uz = pos.getZ(j) - pos.getZ(i);
      const vx = pos.getX(k) - pos.getX(i), vz = pos.getZ(k) - pos.getZ(i);
      const cy = uz * vx - ux * vz; // y of u × v: positive faces up
      expect(cy).toBeGreaterThan(0);
      a += cy / 2;
    }
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBe(0);
    expect(a).toBeCloseTo(61.2 * 61.2 - area(caldera), 2); // float32 positions
  });
});
