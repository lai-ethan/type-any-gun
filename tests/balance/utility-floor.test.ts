// Calibration's utility discount, the own-shot damage floor, and melee on the range:
// utility is not free, every shot still hits for something, and a sword is measured
// where it is swung.

import { describe, expect, it } from 'vitest';
import { MELEE_PRICE, cost, fitToBudget, pullRate, utilityShare } from '../../src/balance/budget';
import { OWN_SHOT_SHARE, UTILITY_DISCOUNT_MAX, calibrate, measure, rangeTargetDps, targetDps, utilityDiscount } from '../../src/balance/range';
import { matchRecipe } from '../../src/interpret/matcher';
import { STARTER, normalize } from '../../src/recipe/schema';

describe('utility discount', () => {
  it('a gun with no utility is aimed at the full target', async () => {
    expect(utilityDiscount(await matchRecipe('explosive pistol'))).toBe(1);
  });

  it('a gun spending on utility is aimed lower, never more than UTILITY_DISCOUNT_MAX lower', async () => {
    const r = await matchRecipe('pistol that heals me, shields me when I reload and gives me a speed boost on kill');
    expect(utilityShare(r)).toBeGreaterThan(0);
    expect(utilityDiscount(r)).toBeLessThan(1);
    expect(utilityDiscount(r)).toBeGreaterThanOrEqual(1 - UTILITY_DISCOUNT_MAX);
    expect(rangeTargetDps(r, 100)).toBeCloseTo(targetDps(100) * utilityDiscount(r));
  });

  it('calibrated, the utility gun lands within ±25% of its lower target', async () => {
    const raw = await matchRecipe('pistol that heals me, shields me when I reload and makes me invisible on kill');
    expect(rangeTargetDps(raw, 100)).toBeLessThan(rangeTargetDps(await matchRecipe('pistol'), 100));
    const ratio = measure(calibrate(raw, 100)).dps / rangeTargetDps(raw, 100);
    expect(ratio).toBeGreaterThan(0.75);
    expect(ratio).toBeLessThan(1.25);
  });
});

describe('own-shot damage floor', () => {
  it.each(['nail gun that calls in an airstrike', 'burst rifle that calls in an airstrike', 'asplode laser'])('%s: its own shots deal their share', async (p) => {
    const raw = await matchRecipe(p);
    const r = calibrate(raw, 100);
    const own = r.projectile.damage * r.emitter.count * pullRate(r.emitter);
    expect(own).toBeGreaterThanOrEqual(OWN_SHOT_SHARE * rangeTargetDps(raw, 100) * 0.99);
    const dps = measure(r).dps;
    expect(dps / rangeTargetDps(raw, 100)).toBeGreaterThan(0.75);
    expect(dps / rangeTargetDps(raw, 100)).toBeLessThan(1.25);
  });
});

describe('melee on the range', () => {
  it('a sword is measured from beside its dummy and calibrates within ±25%', async () => {
    for (const p of ['katana', 'chainsaw', 'hammer', 'boxing glove']) {
      const raw = await matchRecipe(p);
      const r = calibrate(raw, 100);
      const ratio = measure(r).dps / rangeTargetDps(raw, 100);
      expect(ratio, p).toBeGreaterThan(0.75);
      expect(ratio, p).toBeLessThan(1.25);
    }
  });

  it('a swing prices every blade as landing, times MELEE_PRICE (and never reloads: no rounds spent, C12)', () => {
    const swing = normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'melee', count: 5, spreadDeg: 60 } });
    const point = normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'single', count: 5, spreadDeg: 0 } });
    expect(cost(swing)).toBeGreaterThan(cost(point) * MELEE_PRICE);
    // A gun that never reloads: the same as a swing's pulls.
    const endless = normalize({ ...point, emitter: { ...point.emitter, magazine: 200, reloadS: 0.2 } });
    expect(cost(swing) / (cost(endless) * MELEE_PRICE)).toBeCloseTo(1, 2);
  });

  it('fitted alone, a katana is within 2x of the target (cost predicts it)', async () => {
    const dps = measure(fitToBudget(await matchRecipe('katana'), 100)).dps;
    expect(dps / targetDps(100)).toBeLessThan(2);
    expect(dps / targetDps(100)).toBeGreaterThan(0.5);
  });

  it('a melee word on a ranged weapon noun keeps the bow a bow ("cleaver longbow")', async () => {
    const r = await matchRecipe('cleaver longbow');
    expect(r.emitter.kind).toBe('charge');
    expect(r.emitter.count).toBe(1);
    expect(measure(fitToBudget(r, 100)).dps).toBeGreaterThan(0);
  });
});
