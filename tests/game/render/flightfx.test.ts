import { describe, expect, it } from 'vitest';
import {
  accelHeat, accelStreak, airdropMarker, BOUNCE_FLARE_S, bounceGlow, AIRDROP_MARK_FROM, desperationLook, desperationPulse, fallSeconds, floorBelow,
  insideSolid, phaseVisible,
} from '../../../src/game/render/flightfx';
import { ACCEL_MAX } from '../../../src/sim/flight';
import type { AABB } from '../../../src/sim/types';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): AABB => ({ min: [x0, y0, z0], max: [x1, y1, z1] });

describe('accelerating look', () => {
  it('heat runs 0 at launch speed to 1 at ACCEL_MAX × it, clamped', () => {
    expect(accelHeat(40, 40)).toBe(0);
    expect(accelHeat(40 * ACCEL_MAX, 40)).toBe(1);
    expect(accelHeat(40 * (1 + (ACCEL_MAX - 1) / 2), 40)).toBeCloseTo(0.5);
    expect(accelHeat(500, 40)).toBe(1);
    expect(accelHeat(10, 40)).toBe(0);
    expect(accelHeat(50, 0)).toBe(0);
    expect(accelHeat(Number.NaN, 40)).toBe(0);
  });
  it('the streak stretches, widens and heats with speed', () => {
    let prev = accelStreak(0, 0.1);
    for (const u of [0.25, 0.5, 0.75, 1]) {
      const s = accelStreak(u, 0.1);
      expect(s.len).toBeGreaterThan(prev.len);
      expect(s.width).toBeGreaterThan(prev.width);
      expect(s.hot).toBeGreaterThan(prev.hot);
      expect(s.glow).toBeGreaterThan(prev.glow);
      prev = s;
    }
    expect(accelStreak(1, 0.1).len / accelStreak(0, 0.1).len).toBeGreaterThan(5);
  });
});

describe('airdrop marker', () => {
  it('floor is the highest solid top under the point, not above it', () => {
    const solids = [box(-1, 0, -1, 1, 2, 1), box(-1, 0, -1, 1, 5, 1), box(5, 0, 5, 6, 3, 6)];
    expect(floorBelow(solids, 0, 10, 0)).toBe(5);
    expect(floorBelow(solids, 0, 4, 0)).toBe(2); // the 5 m box top is above the point
    expect(floorBelow(solids, 3, 10, 3)).toBe(0);
    expect(floorBelow([], 0, 10, 0, -1)).toBe(-1);
  });
  it('closes in, brightens and blinks faster as the shot nears the floor', () => {
    let prev = airdropMarker(AIRDROP_MARK_FROM, 0.2);
    for (const h of [9, 6, 3, 1, 0]) {
      const m = airdropMarker(h, 0.2);
      expect(m.radius).toBeLessThan(prev.radius);
      expect(m.alpha).toBeGreaterThan(prev.alpha);
      expect(m.blinkHz).toBeGreaterThan(prev.blinkHz);
      prev = m;
    }
    expect(airdropMarker(40, 0.2)).toEqual(airdropMarker(AIRDROP_MARK_FROM, 0.2));
    expect(airdropMarker(0, 0.2).alpha).toBeLessThanOrEqual(1);
    // Never smaller than the shot's own footprint.
    expect(airdropMarker(0, 1).radius).toBeGreaterThanOrEqual(2);
  });
  it('fall time is height over fall speed, clamped', () => {
    expect(fallSeconds(12, -20)).toBeCloseTo(0.6);
    expect(fallSeconds(12, 0)).toBe(0.05);
    expect(fallSeconds(1000, -1)).toBe(3);
    expect(fallSeconds(-1, -20)).toBe(0.05);
  });
});

describe('phasing look', () => {
  it('knows when a point is inside a solid (strictly)', () => {
    const solids = [box(0, 0, 0, 2, 3, 2)];
    expect(insideSolid(solids, 1, 1, 1)).toBe(true);
    expect(insideSolid(solids, 2, 1, 1)).toBe(false);
    expect(insideSolid(solids, 1, 4, 1)).toBe(false);
    expect(insideSolid([], 1, 1, 1)).toBe(false);
  });
  it('flickers: visible on alternate 1/30 s beats', () => {
    expect(phaseVisible(0, 0)).not.toBe(phaseVisible(1 / 30 + 1e-6, 0));
    expect(phaseVisible(0, 0)).not.toBe(phaseVisible(0, 1));
  });
});

describe('desperation look', () => {
  it('level is missing health, rate matches sim.desperationFactor', () => {
    expect(desperationLook(0, 1, 5)).toEqual({ level: 0, rate: 1 });
    expect(desperationLook(1, 5, 5)).toEqual({ level: 0, rate: 1 });
    expect(desperationLook(1, 1, 5)).toEqual({ level: 1, rate: 2 });
    expect(desperationLook(2, 3, 5).level).toBeCloseTo(0.5);
    expect(desperationLook(2, 3, 5).rate).toBeCloseTo(2);
    expect(desperationLook(1, 0, 5).level).toBe(1);
  });
  it('the HUD pulse is off at full health and brighter and faster as health goes (quantised)', () => {
    expect(desperationPulse(0)).toEqual({ opacity: 0, periodS: 0 });
    const a = desperationPulse(0.25), b = desperationPulse(1);
    expect(b.opacity).toBeGreaterThan(a.opacity);
    expect(b.periodS).toBeLessThan(a.periodS);
    for (const l of [0.1, 0.33, 0.77]) {
      const p = desperationPulse(l);
      expect(Math.abs(p.opacity * 20 - Math.round(p.opacity * 20))).toBeLessThan(1e-9);
    }
  });
});

describe('ricochet streak', () => {
  it('is plain before a bounce, brighter after each (up to three), and flares just after one', () => {
    expect(bounceGlow(0, 0)).toEqual({ gain: 1, white: 0 });
    const late = (n: number) => bounceGlow(n, BOUNCE_FLARE_S + 1);
    expect(late(1).gain).toBeGreaterThan(1);
    expect(late(2).gain).toBeGreaterThan(late(1).gain);
    expect(late(3).gain).toBeGreaterThan(late(2).gain);
    expect(late(9).gain).toBe(late(3).gain);
    expect(bounceGlow(1, 0).gain).toBeGreaterThan(late(1).gain);
    expect(bounceGlow(1, 0).white).toBeGreaterThan(late(1).white);
    expect(bounceGlow(3, 0).white).toBeLessThanOrEqual(0.85);
  });
});
