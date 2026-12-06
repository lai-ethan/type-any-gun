import { describe, expect, it } from 'vitest';
import { sample } from '../../../src/game/render/curve';
import {
  ANIM_STYLES, CLIMB_MAX, EMPTY_CLICK, EQUIP, INSPECT, RELOAD_BEATS, STYLE_TUNE, animStyle, climbAfterShot, climbRecover, fireClip, fireClipSeconds, movePose,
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

describe('pose continuity (no pops between states)', () => {
  const all = (): [string, import('../../../src/game/render/curve').Clip<string>][] => {
    const out: [string, import('../../../src/game/render/curve').Clip<string>][] = [];
    for (const s of ANIM_STYLES) {
      out.push([`reload ${s}`, reloadClip(s)]);
      const f = fireClip(s);
      if (f) out.push([`fire ${s}`, f]);
    }
    out.push(['inspect', INSPECT], ['empty', EMPTY_CLICK]);
    return out;
  };

  it('every fire, reload, inspect and dry-click clip starts and ends at the rest pose (a full turn counts as rest)', () => {
    for (const [name, c] of all()) {
      for (const [ch, tr] of Object.entries(c.tracks)) {
        if (!tr) continue;
        const a = sample(tr, 0), b = sample(tr, 1);
        const wrap = (v: number) => (ch === 'roll' || ch === 'yaw' || ch === 'pitch' ? Math.abs(Math.sin(v / 2)) : Math.abs(v));
        expect(wrap(a), `${name} ${ch} start`).toBeLessThan(1e-6);
        expect(wrap(b), `${name} ${ch} end`).toBeLessThan(1e-6);
      }
    }
  });

  it('no channel jumps between neighbouring samples (smooth at 144 Hz over the shortest clip)', () => {
    for (const [name, c] of all()) {
      for (const [ch, tr] of Object.entries(c.tracks)) {
        if (!tr) continue;
        const steps = Math.ceil(c.seconds * 144);
        let prev = sample(tr, 0);
        for (let i = 1; i <= steps; i++) {
          const v = sample(tr, i / steps);
          const limit = ch === 'roll' ? 0.6 : ch === 'pump' || ch === 'lower' ? 0.5 : 0.35;
          expect(Math.abs(v - prev), `${name} ${ch} @${i}`).toBeLessThan(limit);
          prev = v;
        }
      }
    }
  });

  it('every style has ordered reload beats inside the reload, scaled to any reload length', () => {
    for (const s of ANIM_STYLES) {
      const b = RELOAD_BEATS[s];
      expect(0 < b.out && b.out < b.in && b.in < b.rack && b.rack < 1, s).toBe(true);
      for (const reloadS of [0.2, 1.3, 8]) {
        const t = reloadBeatTimes(s, reloadS);
        expect(t.rack).toBeLessThan(reloadS);
        expect(t.out + (t.in - t.out) + (t.rack - t.in) + (reloadS - t.rack)).toBeCloseTo(reloadS, 9);
      }
    }
  });

  it('the magazine (or cell, or warhead) is out between the out and in beats for every family that has one', () => {
    for (const s of ['pistol', 'auto', 'sniper', 'charge', 'beam', 'launcher'] as const) {
      const c = reloadClip(s);
      const b = RELOAD_BEATS[s];
      expect(sample(c.tracks.mag!, (b.out + b.in) / 2), s).toBeLessThan(-0.15);
      expect(Math.abs(sample(c.tracks.mag!, Math.min(0.999, b.in + 0.02))), s).toBeLessThan(0.05);
    }
  });
});
