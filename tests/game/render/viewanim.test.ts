import { describe, expect, it } from 'vitest';
import { sample } from '../../../src/game/render/curve';
import {
  CLIMB_MAX, EQUIP, RELOAD_BEATS, STYLE_TUNE, animStyle, climbAfterShot, climbRecover, fireClip, fireClipSeconds, movePose,
  reloadBeatTimes, reloadClip, type AnimStyle,
} from '../../../src/game/render/viewanim';

const STYLES: AnimStyle[] = ['pistol', 'auto', 'pump', 'charge', 'beam', 'throw', 'sniper'];

describe('animation style', () => {
  it('follows the emitter kind and weight', () => {
    const pistol = { body: 'pistol' as const };
    expect(animStyle({ kind: 'single', rate: 4, kick: 0.3 }, pistol)).toBe('pistol');
    expect(animStyle({ kind: 'single', rate: 12, kick: 0.2 }, pistol)).toBe('auto');
    expect(animStyle({ kind: 'burst', rate: 3, kick: 0.3 }, pistol)).toBe('auto');
    expect(animStyle({ kind: 'spread', rate: 1.2, kick: 0.8 }, pistol)).toBe('pump');
    expect(animStyle({ kind: 'spread', rate: 10, kick: 0.3 }, pistol)).toBe('auto');
    expect(animStyle({ kind: 'charge', rate: 1, kick: 0.6 }, pistol)).toBe('charge');
    expect(animStyle({ kind: 'beam', rate: 20, kick: 0 }, pistol)).toBe('beam');
    expect(animStyle({ kind: 'thrown', rate: 1, kick: 0.5 }, pistol)).toBe('throw');
    expect(animStyle({ kind: 'single', rate: 0.8, kick: 0.9 }, pistol)).toBe('sniper');
    expect(animStyle({ kind: 'single', rate: 1, kick: 0.4 }, { body: 'long' })).toBe('sniper');
  });

  it('tightens the shotgun (stiffer, damped near critical, a smaller pitch than a pistol)', () => {
    expect(STYLE_TUNE.pump.k).toBeGreaterThan(STYLE_TUNE.pistol.k);
    expect(STYLE_TUNE.pump.c).toBeGreaterThan(STYLE_TUNE.pistol.c);
    expect(STYLE_TUNE.pump.pitch).toBeLessThan(STYLE_TUNE.pistol.pitch * 0.6);
    // The sniper kicks harder and settles slower than the pistol.
    expect(STYLE_TUNE.sniper.back).toBeGreaterThan(STYLE_TUNE.pistol.back);
    expect(STYLE_TUNE.sniper.k).toBeLessThan(STYLE_TUNE.pistol.k);
  });
});

describe('clips', () => {
  it('every reload has mag-out, mag-in and rack beats in order, timed by reloadS', () => {
    for (const s of STYLES) {
      const b = RELOAD_BEATS[s];
      expect(0 < b.out && b.out < b.in && b.in < b.rack && b.rack < 1, s).toBe(true);
      const t = reloadBeatTimes(s, 2);
      expect(t.out).toBeCloseTo(b.out * 2);
      expect(t.rack).toBeCloseTo(b.rack * 2);
    }
  });

  it('a magazine reload has the mag out between its beats and seated after', () => {
    const c = reloadClip('pistol');
    const b = RELOAD_BEATS.pistol;
    expect(sample(c.tracks.mag!, (b.out + b.in) / 2)).toBeLessThan(-0.2);
    expect(sample(c.tracks.mag!, b.in + 0.01)).toBeCloseTo(0, 2);
    expect(sample(c.tracks.pump!, b.rack + 0.05)).toBeCloseTo(1, 1);
  });

  it('every clip starts and ends at rest except the raise, which starts low', () => {
    for (const s of STYLES) {
      for (const clip of [reloadClip(s), fireClip(s)]) {
        if (!clip) continue;
        for (const [name, tr] of Object.entries(clip.tracks)) {
          expect(Math.abs(sample(tr!, 1)), `${s} ${name}`).toBeLessThan(1e-9);
        }
      }
    }
    expect(sample(EQUIP.tracks.y!, 0)).toBeLessThan(-0.1);
    expect(sample(EQUIP.tracks.y!, 1)).toBe(0);
  });

  it('fire clips play on pump, sniper, throw and charge, squeezed between shots', () => {
    expect(fireClip('pistol')).toBeNull();
    expect(fireClip('auto')).toBeNull();
    const pump = fireClip('pump')!;
    expect(fireClipSeconds(pump, 1)).toBeCloseTo(pump.seconds);
    expect(fireClipSeconds(pump, 5)).toBeCloseTo(0.18);
    expect(fireClipSeconds(pump, 100)).toBe(0.12);
  });
});

describe('automatic climb', () => {
  it('climbs with each shot up to a cap, holds briefly, then recovers to 0', () => {
    let c = 0;
    for (let i = 0; i < 100; i++) c = climbAfterShot(c);
    expect(c).toBeLessThanOrEqual(CLIMB_MAX);
    expect(c).toBeGreaterThan(CLIMB_MAX * 0.9);
    expect(climbRecover(c, 1 / 60, 0.02)).toBe(c);
    let t = 0.1;
    for (let i = 0; i < 120; i++) { c = climbRecover(c, 1 / 60, t); t += 1 / 60; }
    expect(c).toBe(0);
  });
});

describe('movement pose', () => {
  it('sprints past walking speed on the ground; slides drop it hard', () => {
    expect(movePose(4, 8.5, false, false).sprint).toBe(0);
    expect(movePose(14, 8.5, false, false).sprint).toBe(1);
    expect(movePose(14, 8.5, false, true).sprint).toBe(0);
    expect(movePose(12, 8.5, true, false)).toEqual({ sprint: 0, slide: 1 });
  });
});
