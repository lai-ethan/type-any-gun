import { describe, expect, it } from 'vitest';
import {
  BOUNCE_SQUASH_S, TRAIL_MAX_M, TRAIL_POINTS, TrailHistory, bounceSquash, headPulse, pierceEchoBright, pierceEchoScale, pierceGap, speedStretch, stickyHz, streamDropLength, STREAM_DROP_MAX_M, stickyOn,
} from '../../../src/game/render/projectile';
import { DECAL_FADE_S, DecalPool, IMPACT_FLASH_S, RIPPLE_S, hitDebris, nearestMetal, overLava, setLavaRects } from '../../../src/game/render/impactpool';
import { FLASH_CAP_S, FLASH_LIGHT_S, FLASH_S, SMOKE_AFTER_S, addHeat, muzzleStyle, wispRate } from '../../../src/game/render/muzzlefx';
import { BLAST_FLASH_S } from '../../../src/game/render/feel';
import { BUILTIN_FAMILIES } from '../../../src/game/render/gunfamily';

describe('trail history', () => {
  it('keeps at most TRAIL_POINTS points, spaced, newest first', () => {
    const h = new TrailHistory(4);
    for (let i = 0; i < 100; i++) h.push(1, i * 0.5, 0, 0);
    expect(h.count(1)).toBe(TRAIL_POINTS);
    const p = [0, 0, 0];
    h.point(1, 0, p);
    expect(p[0]).toBeCloseTo(49.5);
    h.point(1, 1, p);
    expect(p[0]).toBeCloseTo(49);
    expect(h.count(0)).toBe(0);
  });

  it('skips points closer than its step and bounds its length', () => {
    const h = new TrailHistory(2);
    for (let i = 0; i < 50; i++) h.push(0, i * 0.01, 0, 0);
    expect(h.count(0)).toBe(2);
    for (let i = 0; i < 50; i++) h.push(1, i * 3, 0, 0);
    expect(h.length(1)).toBeLessThanOrEqual(TRAIL_MAX_M);
    h.reset(1);
    expect(h.count(1)).toBe(0);
  });
});

describe('projectile motion numbers', () => {
  it('squashes on a bounce and springs back within BOUNCE_SQUASH_S', () => {
    expect(bounceSquash(0)).toBeCloseTo(0.55);
    expect(bounceSquash(BOUNCE_SQUASH_S)).toBe(1);
    expect(bounceSquash(-1)).toBe(1);
    for (let t = 0; t < BOUNCE_SQUASH_S; t += 0.01) {
      expect(bounceSquash(t)).toBeGreaterThanOrEqual(0.4);
      expect(bounceSquash(t)).toBeLessThanOrEqual(1.3);
    }
  });

  it('stretches with speed, pulses around 1, blinks faster near the end', () => {
    expect(speedStretch(0)).toBe(1);
    expect(speedStretch(1000)).toBeCloseTo(2.2);
    for (let t = 0; t < 2; t += 0.05) expect(Math.abs(headPulse(t, 3) - 1)).toBeLessThanOrEqual(0.25 + 1e-9);
    expect(stickyHz(0, 5)).toBe(3);
    expect(stickyHz(5, 5)).toBe(12);
    expect(typeof stickyOn(1, 5)).toBe('boolean');
    expect(pierceGap(200, 0.1)).toBeLessThanOrEqual(1.4);
    expect(pierceEchoScale(3)).toBeLessThan(pierceEchoScale(1));
    expect(pierceEchoBright(3)).toBeLessThan(pierceEchoBright(1));
  });

  it('a stream\'s drops reach a little past the next one (one unbroken pour), up to a cap', () => {
    for (const [speed, rate] of [[33.5, 15.65], [20, 14], [30, 14], [30, 20], [60, 30]] as const) {
      const gap = speed / rate;
      const len = streamDropLength(speed, rate);
      expect(len, `${speed}/${rate}`).toBeGreaterThan(gap);
      expect(len).toBeLessThan(1.3 * gap);
      expect(len).toBeLessThanOrEqual(STREAM_DROP_MAX_M);
    }
    expect(streamDropLength(60, 5)).toBe(STREAM_DROP_MAX_M);
    expect(streamDropLength(0, 10)).toBe(0);
    expect(streamDropLength(30, 0)).toBe(0);
  });
});

describe('decal pool', () => {
  it('recycles the oldest decal when full and never holds more than its cap', () => {
    const pool = new DecalPool(4);
    const got = [pool.alloc(), pool.alloc(), pool.alloc(), pool.alloc()];
    expect(new Set(got).size).toBe(4);
    expect(pool.live).toBe(4);
    expect(pool.alloc()).toBe(got[0]);
    expect(pool.alloc()).toBe(got[1]);
    expect(pool.live).toBe(4);
  });

  it('fades decals out over their last DECAL_FADE_S and frees them', () => {
    const pool = new DecalPool(2, 3);
    const i = pool.alloc();
    expect(pool.scale(i)).toBe(1);
    pool.step(3 - DECAL_FADE_S / 2);
    expect(pool.scale(i)).toBeCloseTo(0.5);
    pool.step(1);
    expect(pool.scale(i)).toBe(0);
    expect(pool.live).toBe(0);
    expect(pool.alloc()).toBeGreaterThanOrEqual(0);
  });
});

describe('impacts', () => {
  it('keeps every flash under the 75 ms cap', () => {
    expect(FLASH_S).toBeLessThanOrEqual(0.075);
    expect(FLASH_LIGHT_S).toBeLessThanOrEqual(0.034);
    expect(IMPACT_FLASH_S).toBeLessThanOrEqual(0.075);
    expect(BLAST_FLASH_S).toBeLessThanOrEqual(0.075);
    expect(FLASH_CAP_S).toBe(0.075);
    expect(RIPPLE_S).toBeLessThan(0.5);
  });

  it('knows the lava pools: nothing lands on them', () => {
    setLavaRects([{ min: [0, 0], max: [2, 2] }]);
    expect(overLava(1, 1)).toBe(true);
    expect(overLava(3, 1)).toBe(false);
    setLavaRects([]);
    expect(overLava(1, 1)).toBe(false);
  });

  it('finds the nearest metal for a shock arc, within reach only', () => {
    const out = [0, 0, 0];
    const boxes = [{ min: [2, 0, -1], max: [3, 2, 1] }, { min: [10, 0, 0], max: [11, 1, 1] }];
    expect(nearestMetal(boxes, 0, 1, 0, 4, out)).toBe(true);
    expect(out).toEqual([2, 1, 0]);
    expect(nearestMetal(boxes, -5, 1, 0, 4, out)).toBe(false);
  });

  it('throws more debris for bigger hits, within caps', () => {
    expect(hitDebris(0)).toEqual({ chips: 2, sparks: 4 });
    expect(hitDebris(1e6)).toEqual({ chips: 8, sparks: 18 });
    expect(hitDebris(NaN).chips).toBe(2);
  });
});

describe('muzzle by family', () => {
  it('gives every family a flash shape and the ballistic ones a casing', () => {
    for (const f of BUILTIN_FAMILIES) expect(muzzleStyle(f).flash).toBeDefined();
    expect(muzzleStyle('shotgun').casing).toBe('hull');
    expect(muzzleStyle('pistol').casing).toBe('brass');
    expect(muzzleStyle('launcher').flash).toBe('backblast');
    expect(muzzleStyle('beam').flash).toBe('bloom');
    expect(muzzleStyle('rail').flash).toBe('ring');
    expect(muzzleStyle('beam').casing).toBe('none');
    expect(muzzleStyle('thrown').flash).toBe('none');
    expect(muzzleStyle('something new').flash).toBe('star');
  });

  it('smokes only after sustained fire, once the trigger is let go', () => {
    let h = 0;
    for (let i = 0; i < 3; i++) h = addHeat(h);
    expect(wispRate(h, 1)).toBe(0);
    for (let i = 0; i < 20; i++) h = addHeat(h);
    expect(h).toBeLessThanOrEqual(1.5);
    expect(wispRate(h, 0)).toBe(0);
    expect(wispRate(h, SMOKE_AFTER_S)).toBeGreaterThan(0);
  });
});
