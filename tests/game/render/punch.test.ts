import { describe, expect, it } from 'vitest';
import {
  BLAST_MAX_BOOST, BLAST_MIN_ANGLE, HIT_STOP_SCALE, MULTI_KILL_S, MultiKill, blastScale, enemyFar01, hitMarkerScale, hitStopScale,
  multiKillName, outlineMetres, screenSizeClamp,
} from '../../../src/game/render/feel';

describe('on-screen size', () => {
  it('clamps a chunk next to the camera to the largest angle allowed, leaves far ones alone', () => {
    expect(screenSizeClamp(0.3, 10, 0.1)).toBe(1);
    expect(screenSizeClamp(0.3, 0.5, 0.1)).toBeCloseTo(0.05 / 0.3);
    expect(screenSizeClamp(0.3, 0, 0.1)).toBe(0);
    expect(screenSizeClamp(0, 0.1, 0.1)).toBe(1);
  });

  it('blasts get a floor on screen at distance, never shrink, and are capped', () => {
    expect(blastScale(3, 2)).toBe(1);
    const far = blastScale(3, 25);
    expect(far).toBeGreaterThan(1);
    expect(far * 3).toBeCloseTo(BLAST_MIN_ANGLE * 25);
    expect(blastScale(1, 200)).toBe(BLAST_MAX_BOOST);
    expect(blastScale(3, 30)).toBeGreaterThanOrEqual(blastScale(3, 15));
  });
});

describe('enemy readability', () => {
  it('ramps from nothing up close to full far away, monotonic', () => {
    expect(enemyFar01(3)).toBe(0);
    expect(enemyFar01(100)).toBe(1);
    let last = 0;
    for (let d = 0; d < 40; d += 0.5) { const v = enemyFar01(d); expect(v).toBeGreaterThanOrEqual(last); last = v; }
  });

  it('outlines keep a roughly constant pixel width: thickness grows with distance', () => {
    expect(outlineMetres(30)).toBeGreaterThan(outlineMetres(10));
    expect(outlineMetres(0)).toBeGreaterThan(0);
  });
});

describe('hit and kill punch', () => {
  it('hit markers grow with damage, capped', () => {
    expect(hitMarkerScale(0)).toBe(1);
    expect(hitMarkerScale(20)).toBeGreaterThan(hitMarkerScale(5));
    expect(hitMarkerScale(1e6)).toBeCloseTo(1.8);
    expect(hitMarkerScale(Number.NaN)).toBe(1);
  });

  it('hit-stop slows render time only while it lasts', () => {
    expect(hitStopScale(0.03)).toBe(HIT_STOP_SCALE);
    expect(hitStopScale(0)).toBe(1);
  });

  it('kills in quick succession chain into named multi-kills', () => {
    const m = new MultiKill();
    expect(m.kill()).toBe(1);
    m.step(0.3);
    expect(m.kill()).toBe(2);
    m.step(0.3);
    expect(m.kill()).toBe(3);
    m.step(MULTI_KILL_S + 0.01);
    expect(m.count).toBe(0);
    expect(m.kill()).toBe(1);
    expect(multiKillName(1)).toBe('');
    expect(multiKillName(2)).toBe('DOUBLE KILL');
    expect(multiKillName(3)).toBe('TRIPLE KILL');
    expect(multiKillName(9)).toBe('RAMPAGE ×9');
  });
});
