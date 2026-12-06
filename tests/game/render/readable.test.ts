// Readability floors measured on screen (debug.measure) and held by these pure pieces:
// far robots never under ENEMY_MIN_PX tall (a boss BOSS_MIN_FRAC of the view), robots
// against the camera fade out, and the gun's cover estimate (hullArea) is a true area.

import { describe, expect, it } from 'vitest';
import { BOSS_MIN_FRAC, ENEMY_MIN_PX, NEAR_FADE_M, NEAR_FADE_MIN, farGrow, nearCameraFade } from '../../../src/game/render/robots';
import { hullArea } from '../../../src/game/render/gunview';

const TAN40 = Math.tan((40 * Math.PI) / 180);

describe('far robots keep a readable size', () => {
  it('a 1.8 m robot is drawn at least ENEMY_MIN_PX tall at any distance in the arena', () => {
    for (const h of [607, 720, 900]) {
      for (let d = 5; d <= 85; d += 5) {
        const px = ((1.8 * farGrow(1.8, d, false, TAN40, h)) / (2 * d * TAN40)) * h;
        expect(px).toBeGreaterThanOrEqual(ENEMY_MIN_PX - 1e-6);
      }
    }
  });
  it('near robots are not grown', () => {
    expect(farGrow(1.8, 8, false, TAN40, 720)).toBe(1);
  });
  it('a boss at its spawn range is at least BOSS_MIN_FRAC of the view tall', () => {
    for (const d of [16, 24, 32]) {
      const frac = (4 * farGrow(4, d, true, TAN40, 720)) / (2 * d * TAN40);
      expect(frac).toBeGreaterThanOrEqual(BOSS_MIN_FRAC - 1e-6);
    }
  });
});

describe('robots against the camera fade', () => {
  it('is opaque from NEAR_FADE_M, see-through at the melee stand-off and nearly gone at contact', () => {
    expect(nearCameraFade(NEAR_FADE_M)).toBe(1);
    expect(nearCameraFade(4)).toBe(1);
    expect(nearCameraFade(0)).toBeCloseTo(NEAR_FADE_MIN);
    expect(nearCameraFade(0.8)).toBeLessThan(0.6);
    // An enemy held at the 1 m stand-off (its surface ~1.3 m from the eye) no longer walls off the centre.
    expect(nearCameraFade(1.3)).toBeLessThan(0.5);
  });
});

describe('hullArea', () => {
  it('is the area of the convex hull, ignoring inner points', () => {
    const sq = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 1, y: 1 }, { x: 0.5, y: 1.5 }];
    expect(hullArea(sq)).toBeCloseTo(4);
    const tri = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }, { x: 1, y: 1 }];
    expect(hullArea(tri)).toBeCloseTo(6);
  });
});
