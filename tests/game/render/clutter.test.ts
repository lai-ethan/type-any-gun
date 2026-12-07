// A busy screen keeps enemies readable: the gun's own trails thin and shorten as its shots pile up, sparks and smoke
// live shorter, the particle pools are capped, and hostile orbs draw over every effect.

import { describe, expect, it } from 'vitest';
import { CLUTTER_FULL, clutter01, effectLife, trailScale, trailWidth } from '../../../src/game/render/feel';
import { SMOKE, SPARKS } from '../../../src/game/render/particles';
import { ORB_RENDER_ORDER } from '../../../src/game/render/scene';

describe('clutter', () => {
  it('a few shots change nothing; a hail of them thins the own-shot effects to about a third', () => {
    expect(clutter01(0)).toBe(0);
    expect(clutter01(20)).toBe(0);
    expect(clutter01(CLUTTER_FULL)).toBe(1);
    expect(clutter01(1e6)).toBe(1);
    expect(clutter01(Number.NaN)).toBe(0);
    for (let n = 0; n < 300; n += 10) expect(clutter01(n + 10)).toBeGreaterThanOrEqual(clutter01(n));
    expect(trailScale(0)).toBe(1);
    expect(trailScale(1)).toBeCloseTo(0.35, 5);
    expect(trailWidth(1)).toBeLessThan(0.6);
    expect(effectLife(1)).toBeLessThanOrEqual(0.5);
  });

  it('caps the live particles: a pool reuses its oldest slot past its size', () => {
    expect(SPARKS).toBeLessThanOrEqual(1200);
    expect(SMOKE).toBeLessThanOrEqual(400);
  });

  it('draws hostile orbs after the sparks, smoke and tracers', () => {
    // particles.ts puts smoke at 2 and sparks at 3; shots.ts its ribbons at 5.
    expect(ORB_RENDER_ORDER).toBeGreaterThan(5);
  });
});
