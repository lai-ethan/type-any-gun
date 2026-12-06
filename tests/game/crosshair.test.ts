import { describe, expect, it } from 'vitest';
import { CROSS_MIN_PX, RING_MAX_FRAC, RING_MAX_PX, coneRadiusPx, crosshairShape, lobLandingNdcY } from '../../src/game/hudmodel';

describe('crosshair shapes', () => {
  it('picks a shape per emitter kind', () => {
    expect(crosshairShape('single')).toBe('lines');
    expect(crosshairShape('burst')).toBe('lines');
    expect(crosshairShape('beam')).toBe('lines');
    expect(crosshairShape('spread')).toBe('circle');
    expect(crosshairShape('charge')).toBe('bracket');
    expect(crosshairShape('thrown')).toBe('lob');
  });

  it('sizes the spread circle to the cone on screen', () => {
    // A 6° cone (3° half-angle) with a 90° fov on a 400 px view: tan(3°) / tan(45°) × 200 px.
    expect(coneRadiusPx(6, 90, 400)).toBeCloseTo(Math.tan(Math.PI / 60) * 200, 3);
    expect(coneRadiusPx(6, 90, 400, CROSS_MIN_PX + 10)).toBeCloseTo(Math.tan(Math.PI / 60) * 200 + 10, 3);
    expect(coneRadiusPx(0, 80, 800)).toBe(8);
    expect(coneRadiusPx(60, 80, 800)).toBeLessThanOrEqual(800 * 0.45);
    // A wide cone's ring is capped: a sixth of the screen height at most, RING_MAX_PX (~90 px across) on any screen.
    expect(coneRadiusPx(60, 80, 600)).toBeCloseTo(Math.min(600 * RING_MAX_FRAC, RING_MAX_PX), 5);
    expect(coneRadiusPx(60, 80, 2000)).toBe(RING_MAX_PX);
  });

  it('puts a lob landing below the crosshair, nearer the crosshair when aimed higher', () => {
    const flat = lobLandingNdcY(14, 4, 9.8, 0, 1.6, 80, 6);
    const up = lobLandingNdcY(14, 4, 9.8, 0.3, 1.6, 80, 6);
    expect(flat).toBeLessThan(0);
    expect(up).toBeLessThan(0);
    // Aimed down at the floor close by, the landing sits within the view.
    expect(lobLandingNdcY(14, 4, 9.8, -0.6, 1.6, 80, 6)).toBeGreaterThan(-1);
    expect(Number.isNaN(lobLandingNdcY(14, 4, 0, 0, 1.6, 80, 6))).toBe(true);
    expect(Number.isNaN(lobLandingNdcY(14, 4, 9.8, 0, 1.6, 80, 0.1))).toBe(true);
  });
});
