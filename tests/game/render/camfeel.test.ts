import { describe, expect, it } from 'vitest';
import {
  CamFeel, FOV_FROM, FOV_FULL, FOV_MAX_DEG, fovCurve, LINES_FROM, LINES_FULL, MAX_ROLL_RAD, SLIDE_DROP_M, speedLines,
} from '../../../src/game/render/camfeel';
import { PLAYER } from '../../../src/game/player';

const run = (f: CamFeel, s: number, m: Parameters<CamFeel['step']>[1], side = 0) => { for (let t = 0; t < s; t += 1 / 60) f.step(1 / 60, m, side); };

describe('FOV curve', () => {
  it('is flat at a walk, rises through slide-hop speeds, caps', () => {
    expect(fovCurve(0, 0)).toBe(0);
    expect(fovCurve(FOV_FROM, 0)).toBe(0);
    let prev = 0;
    for (let v = FOV_FROM + 1; v <= FOV_FULL; v++) { const f = fovCurve(v, 0); expect(f).toBeGreaterThan(prev); prev = f; }
    // Stronger than player.ts's own kick at top speed.
    expect(fovCurve(PLAYER.maxSpeed, 0)).toBeGreaterThan(PLAYER.fovKickDeg);
    expect(fovCurve(40, 0.5)).toBeLessThanOrEqual(FOV_MAX_DEG);
    // Most of it comes past a run: the curve is eased in.
    expect(fovCurve(PLAYER.speed, 0)).toBeLessThan(fovCurve(FOV_FULL, 0) * 0.35);
  });
  it('a dash adds a swell that peaks mid-dash', () => {
    expect(fovCurve(8, 0.5)).toBeGreaterThan(fovCurve(8, 0.1));
    expect(fovCurve(8, 0.5)).toBeGreaterThan(fovCurve(8, 0));
    expect(fovCurve(Number.NaN, 0)).toBe(0);
  });
});

describe('speed lines', () => {
  it('start above 11 m/s and are full at slide-hop speed', () => {
    expect(speedLines(LINES_FROM)).toBe(0);
    expect(speedLines(10)).toBe(0);
    expect(speedLines(LINES_FULL)).toBe(1);
    expect(speedLines((LINES_FROM + LINES_FULL) / 2)).toBeCloseTo(0.5);
    expect(LINES_FROM).toBe(11);
  });
});

describe('CamFeel', () => {
  it('eases toward the speed FOV and the lines, and back', () => {
    const f = new CamFeel();
    run(f, 1.5, { hSpeed: 16, dashT: 0, strafeTilt: 0 });
    expect(f.fov).toBeCloseTo(fovCurve(16, 0), 1);
    expect(f.lines).toBeGreaterThan(0.6);
    run(f, 3, { hSpeed: 0, dashT: 0, strafeTilt: 0 });
    expect(f.fov).toBeLessThan(0.1);
    expect(f.lines).toBeLessThan(0.01);
  });
  it('drops and cants while sliding, with the roll clamped', () => {
    const f = new CamFeel();
    run(f, 1, { hSpeed: 14, dashT: 0, strafeTilt: 0, sliding: true });
    expect(f.drop).toBeCloseTo(-SLIDE_DROP_M, 3);
    expect(f.roll).toBeGreaterThan(0.03);
    run(f, 1, { hSpeed: 14, dashT: 0, strafeTilt: 0, sliding: true }, -5);
    expect(f.roll).toBeLessThan(-0.03);
    run(f, 1, { hSpeed: 14, dashT: 0, strafeTilt: -1, sliding: true }, -5);
    expect(Math.abs(f.roll)).toBeLessThanOrEqual(MAX_ROLL_RAD);
    run(f, 1, { hSpeed: 4, dashT: 0, strafeTilt: 0 });
    expect(Math.abs(f.drop)).toBeLessThan(1e-3);
    expect(Math.abs(f.roll)).toBeLessThan(1e-3);
  });
  it('a hard landing thumps the view down and it settles level; soft ones do nothing', () => {
    const f = new CamFeel();
    f.land(0.05);
    run(f, 0.1, { hSpeed: 0, dashT: 0, strafeTilt: 0 });
    expect(f.pitch).toBe(0);
    f.land(1);
    let lowest = 0;
    for (let i = 0; i < 60; i++) { f.step(1 / 60, { hSpeed: 0, dashT: 0, strafeTilt: 0 }, 0); lowest = Math.min(lowest, f.pitch); }
    expect(lowest).toBeLessThan(-0.01);
    expect(lowest).toBeGreaterThanOrEqual(-0.08);
    expect(Math.abs(f.pitch)).toBeLessThan(0.002);
  });
  it('is stable with a long frame', () => {
    const f = new CamFeel();
    f.land(1);
    f.step(0.25, { hSpeed: 30, dashT: 0, strafeTilt: 0 }, 0);
    for (const v of [f.fov, f.pitch, f.roll, f.drop, f.lines]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(f.pitch)).toBeLessThanOrEqual(0.08);
  });
});
