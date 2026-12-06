import { describe, expect, it } from 'vitest';
import { impactSurface } from '../../../src/game/render/surface';

const bounds = { min: [-30, 0, -30], max: [30, 20, 30] };
const crate = { min: [2, 0, 2], max: [4, 1, 4] };

describe('impactSurface', () => {
  it('finds the floor, the arena walls and block faces', () => {
    expect(impactSurface([0, 0.1, 0], bounds, [], 0.3)?.normal).toEqual([0, 1, 0]);
    expect(impactSurface([29.9, 3, 0], bounds, [], 0.3)?.normal).toEqual([-1, 0, 0]);
    expect(impactSurface([0, 3, -29.8], bounds, [], 0.3)?.normal).toEqual([0, 0, 1]);
    expect(impactSurface([1.9, 0.5, 3], bounds, [crate], 0.3)?.normal).toEqual([-1, 0, 0]);
    expect(impactSurface([3, 1.1, 3], bounds, [crate], 0.3)?.normal).toEqual([0, 1, 0]);
  });

  it('puts the point on the face and returns null in open air', () => {
    expect(impactSurface([1.9, 0.5, 3], bounds, [crate], 0.3)?.point).toEqual([2, 0.5, 3]);
    expect(impactSurface([0, 5, 0], bounds, [crate], 0.3)).toBeNull();
    // Beside a face's rectangle, not over it: no hit on that face.
    expect(impactSurface([1.9, 5, 3], bounds, [crate], 0.3)).toBeNull();
  });
});
