import { describe, expect, it } from 'vitest';
import { ClipPlayer, ease, sample, track } from '../../../src/game/render/curve';

describe('keyframe curves', () => {
  it('hits every key exactly and holds outside the keys', () => {
    const tr = track([0.1, 2, 0.5, -1, 0.9, 4]);
    expect(sample(tr, 0)).toBe(2);
    expect(sample(tr, 0.1)).toBe(2);
    expect(sample(tr, 0.5)).toBe(-1);
    expect(sample(tr, 0.9)).toBe(4);
    expect(sample(tr, 1)).toBe(4);
  });

  it('eases per segment: linear halfway is the midpoint, out is ahead of it, in behind', () => {
    expect(sample(track([0, 0, 1, 10], ['linear']), 0.5)).toBeCloseTo(5);
    expect(sample(track([0, 0, 1, 10], ['out']), 0.5)).toBeGreaterThan(5);
    expect(sample(track([0, 0, 1, 10], ['in']), 0.5)).toBeLessThan(5);
    expect(sample(track([0, 0, 1, 10]), 0.5)).toBeCloseTo(5); // smoothstep is symmetric
    expect(sample(track([0, 0, 1, 10], ['step']), 0.99)).toBe(0);
  });

  it('every ease runs 0 → 1 and stays in range', () => {
    for (const e of ['linear', 'in', 'out', 'inOut'] as const) {
      expect(ease(e, 0)).toBe(0);
      expect(ease(e, 1)).toBe(1);
      for (let u = 0; u <= 1; u += 0.05) {
        expect(ease(e, u)).toBeGreaterThanOrEqual(0);
        expect(ease(e, u)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('rejects odd key lists and falling times', () => {
    expect(() => track([0, 1, 0.5])).toThrow();
    expect(() => track([0.5, 0, 0.2, 1])).toThrow();
  });

  it('a player plays a clip over the length asked for, then stops at rest values', () => {
    const p = new ClipPlayer<'y'>();
    p.play({ seconds: 1, tracks: { y: track([0, 0, 0.5, 1, 1, 0]) } }, 0.5);
    expect(p.step(0.125)).toBeCloseTo(0.25);
    expect(p.value('y')).toBeCloseTo(0.5);
    p.step(0.125);
    expect(p.value('y')).toBeCloseTo(1);
    expect(p.step(0.3)).toBe(-1);
    expect(p.playing).toBe(false);
    expect(p.value('y')).toBe(0);
  });
});
