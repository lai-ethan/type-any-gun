import { describe, expect, it } from 'vitest';
import { sphereHit, sweepSphereAABB, sweepSphereExit, sweepSphereSphere } from '../../src/sim/collide';
import { makeRng } from '../../src/sim/rng';
import type { AABB, Vec3 } from '../../src/sim/types';

const box: AABB = { min: [-1, -1, -1], max: [1, 1, 1] };

describe('sweepSphereAABB', () => {
  it('sweepSphereAABB finds entry time and face normal', () => {
    // Sphere of radius 0.5 at x = -5 moving +x at 10 m/s: touches the -x face (x = -1) when centre reaches -1.5.
    const hit = sweepSphereAABB([-5, 0, 0], [10, 0, 0], 0.5, box, 1);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeCloseTo(0.35, 10);
    expect(hit!.normal).toEqual([-1, 0, 0]);

    // From above, moving down: hits the +y face.
    const top = sweepSphereAABB([0.2, 4, 0.3], [0, -2, 0], 0.25, box, 2);
    expect(top!.t).toBeCloseTo((4 - 1.25) / 2, 10);
    expect(top!.normal).toEqual([0, 1, 0]);

    // Diagonal approach enters through the face it crosses last.
    const diag = sweepSphereAABB([-3, 0, 6], [2, 0, -4], 0, box, 2);
    expect(diag!.t).toBeCloseTo(1.25, 10);
    expect(diag!.normal).toEqual([0, 0, 1]);
  });

  it('misses when the box is out of reach this step, off to the side, or behind', () => {
    expect(sweepSphereAABB([-5, 0, 0], [10, 0, 0], 0.5, box, 0.3)).toBeNull();
    expect(sweepSphereAABB([-5, 3, 0], [10, 0, 0], 0.5, box, 1)).toBeNull();
    expect(sweepSphereAABB([-5, 0, 0], [-10, 0, 0], 0.5, box, 1)).toBeNull();
    expect(sweepSphereAABB([-5, 0, 0], [0, 0, 0], 0.5, box, 1)).toBeNull();
  });

  it('reports t = 0 with the nearest face when already overlapping', () => {
    const hit = sweepSphereAABB([0.9, 0, 0], [0, 0, 0], 0.2, box, 1);
    expect(hit!.t).toBe(0);
    expect(hit!.normal).toEqual([1, 0, 0]);
  });
});

describe('sweepSphereExit', () => {
  const room: AABB = { min: [-10, 0, -10], max: [10, 5, 10] };
  it('finds when a sphere inside reaches a wall, with the inward normal', () => {
    const out: Vec3 = [0, 0, 0];
    const t = sweepSphereExit([0, 1, 0], [0, 0, -20], 0.5, room, 1, out);
    expect(t).toBeCloseTo(9.5 / 20, 10);
    expect(out).toEqual([0, 0, 1]);
    // The floor.
    expect(sweepSphereExit([0, 1, 0], [0, -10, 0], 0.5, room, 1, out)).toBeCloseTo(0.05, 10);
    expect(out).toEqual([0, 1, 0]);
  });
  it('returns -1 when the wall is not reached this step, 0 when already outside', () => {
    const out: Vec3 = [0, 0, 0];
    expect(sweepSphereExit([0, 1, 0], [0, 0, -20], 0.5, room, 0.1, out)).toBe(-1);
    expect(sweepSphereExit([0, 1, 12], [0, 0, 0], 0.5, room, 0.1, out)).toBe(0);
    expect(out).toEqual([0, 0, -1]);
  });
});

describe('sphere tests', () => {
  it('sphereHit is true for touching or overlapping spheres only', () => {
    expect(sphereHit([0, 0, 0], 1, [2, 0, 0], 1)).toBe(true);
    expect(sphereHit([0, 0, 0], 1, [1.5, 1.5, 0], 1)).toBe(false);
    expect(sphereHit([0, 0, 0], 0.1, [0, 0.05, 0], 0.1)).toBe(true);
  });
  it('sweepSphereSphere finds the first touch along the motion', () => {
    expect(sweepSphereSphere([0, 0, 0], [0, 0, -60], 0.1, [0, 0, -10], 0.5, 1)).toBeCloseTo(9.4 / 60, 10);
    expect(sweepSphereSphere([0, 0, 0], [0, 0, -60], 0.1, [0, 0, -10], 0.5, 0.1)).toBe(-1);
    expect(sweepSphereSphere([0, 0, 0], [0, 0, 60], 0.1, [0, 0, -10], 0.5, 1)).toBe(-1);
    expect(sweepSphereSphere([0, 0, 0], [0, 0, -60], 0.1, [2, 0, -10], 0.5, 1)).toBe(-1);
    expect(sweepSphereSphere([0, 0, -9.8], [0, 0, 60], 0.1, [0, 0, -10], 0.5, 1)).toBe(0);
  });
});

describe('makeRng', () => {
  it('is mulberry32: repeatable, in [0, 1), range scales', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    const xs = Array.from({ length: 1000 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b.next()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(makeRng(43).next()).not.toBe(makeRng(42).next());
    const r = makeRng(7);
    for (let i = 0; i < 100; i++) {
      const v = r.range(-3, 5);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(5);
    }
  });
});
