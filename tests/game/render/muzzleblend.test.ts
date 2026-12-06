import { describe, expect, it } from 'vitest';
import {
  BEAM_MIN_LEN, BLEND_M, BLEND_S, END_ON_FAR_M, END_ON_MIN, NEAR_FULL_M, NEAR_MIN_SCALE,
  beamLength, endOnWidth, muzzleBlend, nearScale,
} from '../../../src/game/render/muzzleblend';
import { tracerGeometry } from '../../../src/game/render/shots';

describe('muzzleBlend', () => {
  it('is the whole gap at the muzzle and none once the shot is BLEND_M out or BLEND_S old', () => {
    expect(muzzleBlend(0, 0)).toBe(1);
    expect(muzzleBlend(0.01, BLEND_M)).toBe(0);
    expect(muzzleBlend(BLEND_S, 0.5)).toBe(0);
    expect(muzzleBlend(1, 100)).toBe(0);
  });
  it('falls steadily in between', () => {
    let last = 1;
    for (let d = 0.5; d < BLEND_M; d += 0.5) {
      const b = muzzleBlend(0, d);
      expect(b).toBeLessThan(last);
      expect(b).toBeGreaterThan(0);
      last = b;
    }
  });
  it('a slow lobbed shot closes the gap by age', () => {
    expect(muzzleBlend(BLEND_S / 2, 1)).toBeCloseTo(0.5, 6);
  });
});

describe('endOnWidth', () => {
  it('leaves side-on and far tracers alone', () => {
    expect(endOnWidth(0, 1)).toBe(1);
    expect(endOnWidth(0.5, 1)).toBe(1);
    expect(endOnWidth(1, END_ON_FAR_M)).toBe(1);
    expect(endOnWidth(1, 50)).toBe(1);
  });
  it('thins a close tracer seen end-on, from either end', () => {
    expect(endOnWidth(1, 1)).toBeCloseTo(END_ON_MIN, 9);
    expect(endOnWidth(-1, 1)).toBeCloseTo(END_ON_MIN, 9);
    expect(endOnWidth(0.95, 1)).toBeGreaterThan(END_ON_MIN);
    expect(endOnWidth(0.95, 1)).toBeLessThan(1);
    expect(endOnWidth(1, 5)).toBeGreaterThan(endOnWidth(1, 1));
  });
});

describe('beamLength', () => {
  it('joins one beam shot to the next, within limits', () => {
    expect(beamLength(120, 10)).toBeCloseTo(13.8, 6);
    expect(beamLength(30, 10)).toBe(BEAM_MIN_LEN);
    expect(beamLength(400, 1)).toBe(40);
    expect(beamLength(120, 0)).toBe(BEAM_MIN_LEN);
  });
});

describe('nearScale', () => {
  it('shrinks a shot right against the eye, not one further out', () => {
    expect(nearScale(NEAR_FULL_M)).toBe(1);
    expect(nearScale(20)).toBe(1);
    expect(nearScale(0)).toBe(NEAR_MIN_SCALE);
    expect(nearScale(1.5)).toBeGreaterThan(NEAR_MIN_SCALE);
    expect(nearScale(1.5)).toBeLessThan(1);
  });
});

describe('tracerGeometry', () => {
  it('is wide at the shot (z = 0) and a point behind it (z = 1)', () => {
    const pos = tracerGeometry().getAttribute('position');
    let wideAt0 = 0;
    let wideAt1 = 0;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      const z = pos.getZ(i);
      expect(z).toBeGreaterThanOrEqual(-1e-6);
      expect(z).toBeLessThanOrEqual(1 + 1e-6);
      if (Math.abs(z) < 1e-6) wideAt0 = Math.max(wideAt0, r);
      if (Math.abs(z - 1) < 1e-6) wideAt1 = Math.max(wideAt1, r);
    }
    expect(wideAt0).toBeCloseTo(0.5, 6);
    expect(wideAt1).toBeCloseTo(0, 6);
  });
});
