import { describe, expect, it } from 'vitest';
import {
  CLOSE_FADE_FAR_M, CLOSE_FADE_MIN, CLOSE_FADE_NEAR_M, PUFF_INSIDE, PUFF_NEAR_M, puffNearFade, FIRE_TRAUMA_CAP, NUMBER_LIFE_S, NUMBER_MAX_AGE_S, NUMBER_MERGE_S,
  SHAKE_DECAY, ZONE_FADE_S, CROWD_ALPHA, CROWD_FROM, CROWD_N, RATE_FROM, RATE_MIN_SCALE, RateMeter, crowd01, crowdAlpha, effectLife, rateScale, canMergeNumber, closeFade, decayTrauma, fireTrauma, numberOpacity, shakeOf, zoneOpacity,
} from '../../src/game/render/feel';

/** Peak shake (trauma²) over `s` seconds of holding the trigger at `rate` shots/s with `kick`, stepped at 60 Hz. */
function sustainedPeak(rate: number, kick: number, s = 5): number {
  const dt = 1 / 60;
  let trauma = 0;
  let cooldown = 0;
  let peak = 0;
  for (let t = 0; t < s; t += dt) {
    cooldown -= dt;
    while (cooldown <= 0) {
      trauma = fireTrauma(trauma, kick, rate);
      cooldown += 1 / rate;
    }
    peak = Math.max(peak, shakeOf(trauma));
    trauma = decayTrauma(trauma, dt);
  }
  return peak;
}

describe('fire trauma (D1)', () => {
  it('a single heavy shot keeps its full kick: 0.12 + 0.45·kick', () => {
    expect(fireTrauma(0, 1, 1)).toBeCloseTo(0.57, 12);
    expect(fireTrauma(0, 0.3, 4)).toBeCloseTo(0.255, 12);
    expect(fireTrauma(0, 1, 2)).toBeCloseTo(0.57, 12);
  });

  it('scales each shot by min(1, 4 / rate) above 4 shots/s', () => {
    expect(fireTrauma(0, 0.3, 8)).toBeCloseTo(0.255 / 2, 12);
    expect(fireTrauma(0, 0.3, 20)).toBeCloseTo(0.255 / 5, 12);
  });

  it('sustained fire never passes about 35% of maximum shake, at any rate and kick', () => {
    for (const rate of [4, 6, 10, 15, 20]) {
      for (const kick of [0, 0.3, 0.6, 1]) {
        expect(sustainedPeak(rate, kick)).toBeLessThanOrEqual(0.35 + 1e-9);
      }
    }
    // The old maths (0.12 + 0.45·kick per shot, cap 1) saturated a 10/s gun with kick 0.6.
    expect(FIRE_TRAUMA_CAP ** 2).toBeCloseTo(0.35, 2);
  });

  it('a light 20/s gun stays subtle, well under the cap', () => {
    expect(sustainedPeak(20, 0.2)).toBeLessThan(0.05);
  });

  it('firing never lowers trauma already raised by a kill or a hurt', () => {
    expect(fireTrauma(0.9, 1, 10)).toBe(0.9);
    expect(fireTrauma(0.5, 1, 1)).toBe(FIRE_TRAUMA_CAP);
  });

  it('decays linearly at SHAKE_DECAY per second, not below 0', () => {
    expect(decayTrauma(1, 0.1)).toBeCloseTo(1 - SHAKE_DECAY * 0.1, 12);
    expect(decayTrauma(0.05, 1)).toBe(0);
  });

  it('a bad rate (0, NaN) counts as one shot', () => {
    expect(fireTrauma(0, 1, 0)).toBeCloseTo(0.57, 12);
    expect(fireTrauma(0, 1, Number.NaN)).toBeCloseTo(0.57, 12);
  });
});

describe('damage number timing (D2)', () => {
  it('merges hits while they keep coming and the number is young', () => {
    expect(canMergeNumber(0.1, 0.05)).toBe(true);
    expect(canMergeNumber(0.1, NUMBER_MERGE_S)).toBe(false);
  });

  it('a continuous beam restarts the number after NUMBER_MAX_AGE_S (0.6 s)', () => {
    expect(NUMBER_MAX_AGE_S).toBe(0.6);
    expect(canMergeNumber(0.59, 0.01)).toBe(true);
    expect(canMergeNumber(0.6, 0.01)).toBe(false);
  });

  it('a beam hitting every step makes a new number about every 0.6 s, and each old one fades out', () => {
    const dt = 1 / 60;
    let age = Infinity;
    let since = Infinity;
    let starts = 0;
    for (let t = 0; t < 3; t += dt) {
      if (canMergeNumber(age, since)) { since = 0; } else { starts++; age = 0; since = 0; }
      age += dt; since += dt;
    }
    expect(starts).toBeGreaterThanOrEqual(5);
    expect(starts).toBeLessThanOrEqual(6);
  });

  it('opacity holds near full, then fades to 0 by NUMBER_LIFE_S since the last hit', () => {
    expect(numberOpacity(0)).toBe(1);
    expect(numberOpacity(NUMBER_LIFE_S * 0.5)).toBe(1);
    expect(numberOpacity(NUMBER_LIFE_S * 0.9)).toBeCloseTo(0.3, 9);
    expect(numberOpacity(NUMBER_LIFE_S)).toBe(0);
    expect(numberOpacity(NUMBER_LIFE_S + 1)).toBe(0);
  });
});

describe('close fade (D3)', () => {
  it('full opacity from 1.1 m out, 45% within 0.5 m (a melee robot at arm\'s length stays solid)', () => {
    expect(CLOSE_FADE_NEAR_M).toBe(0.5);
    expect(CLOSE_FADE_FAR_M).toBe(1.1);
    expect(CLOSE_FADE_MIN).toBe(0.45);
    expect(closeFade(5)).toBe(1);
    expect(closeFade(1.1)).toBe(1);
    expect(closeFade(1.5)).toBe(1);
    expect(closeFade(0.5)).toBeCloseTo(0.45, 12);
    expect(closeFade(0.2)).toBeCloseTo(0.45, 12);
    expect(closeFade(-1)).toBeCloseTo(0.45, 12);
  });

  it('is smooth and monotonic in between (no popping)', () => {
    let prev = closeFade(CLOSE_FADE_NEAR_M);
    for (let d = CLOSE_FADE_NEAR_M; d <= CLOSE_FADE_FAR_M + 1e-9; d += 0.01) {
      const f = closeFade(d);
      expect(f).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(f - prev).toBeLessThan(0.02);
      prev = f;
    }
  });
});

describe('explosion puffs near the eye', () => {
  it('full strength from PUFF_NEAR_M out, PUFF_INSIDE once the eye is a metre inside', () => {
    expect(puffNearFade(PUFF_NEAR_M)).toBe(1);
    expect(puffNearFade(10)).toBe(1);
    expect(puffNearFade(-1)).toBe(PUFF_INSIDE);
    expect(puffNearFade(-5)).toBe(PUFF_INSIDE);
  });
  it('is monotonic in between', () => {
    let prev = puffNearFade(-1);
    for (let g = -1; g <= PUFF_NEAR_M; g += 0.05) {
      const f = puffNearFade(g);
      expect(f).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = f;
    }
  });
});

describe('zone ring opacity (D4)', () => {
  it('full until the last ZONE_FADE_S (0.5 s), then down to 0', () => {
    expect(ZONE_FADE_S).toBe(0.5);
    expect(zoneOpacity(4)).toBe(1);
    expect(zoneOpacity(0.5)).toBe(1);
    expect(zoneOpacity(0.25)).toBeCloseTo(0.5, 12);
    expect(zoneOpacity(0)).toBe(0);
    expect(zoneOpacity(-0.1)).toBe(0);
  });
});

describe('explosions never flood the screen', () => {
  it('a point-blank blast is drawn no wider than BLAST_MAX_ANGLE, a far one still boosted', async () => {
    const { blastDrawScale, BLAST_MAX_ANGLE, BLAST_FLASH_S } = await import('../../src/game/render/feel');
    for (const r of [0.5, 1.5, 3, 6]) {
      for (const d of [0.5, 1, 2, 4, 8]) {
        const drawn = r * blastDrawScale(r, d);
        // Its angular radius stays under the cap, unless the quarter-size floor holds it (it still reads as a blast).
        if (blastDrawScale(r, d) > 0.25) expect(drawn / d, `${r} @ ${d}`).toBeLessThanOrEqual(BLAST_MAX_ANGLE + 1e-9);
      }
    }
    expect(blastDrawScale(1, 30)).toBeGreaterThan(1);
    expect(BLAST_FLASH_S).toBeLessThanOrEqual(0.1);
  });

  it('overlapping blasts share a budget and the stack dims instead of whiting out', async () => {
    const { blastBudget, puffCrowdFade, PUFF_PEAK, puffNearFade } = await import('../../src/game/render/feel');
    expect(blastBudget(0)).toBe(1);
    expect(blastBudget(80)).toBeLessThan(0.6);
    expect(blastBudget(1000)).toBe(0.25);
    expect(puffCrowdFade(10)).toBe(1);
    // A hundred live puffs together add up to no more than ~60 at full strength.
    expect(100 * puffCrowdFade(100) * PUFF_PEAK).toBeLessThan(60 * 0.8 + 1e-9);
    expect(puffNearFade(-2)).toBeLessThanOrEqual(0.05);
  });
});

describe('screen noise budget (the judge\'s round: sparks and beams buried the boss)', () => {
  it('a crowded screen draws the gun\'s own new particles at 40% at most, and shorter-lived', () => {
    expect(crowd01(CROWD_FROM)).toBe(0);
    expect(crowdAlpha(crowd01(10))).toBe(1);
    expect(crowdAlpha(crowd01(CROWD_N + 1))).toBeLessThanOrEqual(0.4 + 1e-9);
    expect(crowdAlpha(crowd01(5000))).toBeCloseTo(CROWD_ALPHA);
    expect(effectLife(crowd01(CROWD_N))).toBeLessThan(0.6);
  });

  it('chain lightning and blasts many times a second are drawn smaller and shorter', () => {
    expect(rateScale(1)).toBe(1);
    expect(rateScale(RATE_FROM)).toBe(1);
    expect(rateScale(10)).toBeLessThan(1);
    expect(rateScale(100)).toBeCloseTo(RATE_MIN_SCALE);
    // A split gun bursting 20 times a second settles near that rate on the meter.
    const m = new RateMeter();
    for (let i = 0; i < 120; i++) { if (i % 3 === 0) m.hit(); m.decay(1 / 60); }
    expect(m.perS).toBeGreaterThan(12);
    expect(rateScale(m.perS)).toBeLessThan(0.7);
  });
});
