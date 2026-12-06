import { describe, expect, it } from 'vitest';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../../src/recipe/parts';
import { EFFECT_KINDS, FLIGHT_KINDS, TRIGGER_KINDS } from '../../src/recipe/schema';

const sorted = (xs: readonly string[]) => [...xs].sort();

describe('parts catalogue', () => {
  it('covers every kind exactly once', () => {
    expect(EFFECT_KINDS).toHaveLength(79);
    expect(TRIGGER_KINDS).toHaveLength(35); // onCrouch, whileCrouching, onKillStreak (read, not yet fired by the sim)
    expect(FLIGHT_KINDS).toHaveLength(11);
    expect(sorted(Object.keys(EFFECTS))).toEqual(sorted(EFFECT_KINDS));
    expect(sorted(Object.keys(TRIGGERS))).toEqual(sorted(TRIGGER_KINDS));
    expect(sorted(Object.keys(FLIGHTS))).toEqual(sorted(FLIGHT_KINDS));
  });

  it('each entry names its own key', () => {
    for (const [k, p] of Object.entries(EFFECTS)) expect(p.kind).toBe(k);
    for (const [k, p] of Object.entries(TRIGGERS)) expect(p.trigger).toBe(k);
    for (const [k, p] of Object.entries(FLIGHTS)) expect(p.flight).toBe(k);
  });

  it('every meaning is one short plain line', () => {
    const all = [...Object.values(EFFECTS), ...Object.values(TRIGGERS), ...Object.values(FLIGHTS)];
    for (const p of all) {
      expect(p.meaning.length).toBeGreaterThan(5);
      expect(p.meaning.length).toBeLessThanOrEqual(100);
      expect(p.meaning).not.toMatch(/\n/);
    }
  });

  it('holds the tuned costs, frequencies and multipliers (scripts/bulk-range.ts)', () => {
    expect(EFFECTS.spawn.cost).toBe(2);
    expect(EFFECTS.explode.cost).toBe(55);
    expect(EFFECTS.heal.cost).toBe(200);
    expect(EFFECTS.heal.maxPerS).toBe(0.1);
    expect(EFFECTS.shock.shotShare).toBe(1);
    expect(EFFECTS.recoilJump.cost).toBe(5.5);
    expect(EFFECTS.confetti.cost).toBe(0);
    expect(EFFECTS.pull.cost).toBe(11);
    expect(EFFECTS.push.cost).toBe(8);
    expect(EFFECTS.explode.area).toBe(true);
    expect(TRIGGERS.onHit).toMatchObject({ freq: 0.8, per: 'shot' });
    expect(TRIGGERS.onTimer).toMatchObject({ freq: 1, per: 'second' }); // balance divides by everyS
    expect(TRIGGERS.onReload).toMatchObject({ freq: 1, per: 'reload' });
    expect(TRIGGERS.whileHeld).toMatchObject({ freq: 8, per: 'second' });
    expect(FLIGHTS.homing.mult).toBe(0.45);
    expect(FLIGHTS.piercing.mult).toBe(1.25);
    expect(FLIGHTS.straight.mult).toBe(1);
  });

  it('every number is finite and non-negative; caps and shares are positive', () => {
    for (const p of Object.values(EFFECTS)) {
      expect(Number.isFinite(p.cost) && p.cost >= 0, p.kind).toBe(true);
      if (p.maxPerS !== undefined) expect(p.maxPerS, p.kind).toBeGreaterThan(0);
      if (p.shotShare !== undefined) expect(p.shotShare, p.kind).toBeGreaterThan(0);
    }
    for (const p of Object.values(TRIGGERS)) expect(p.freq, p.trigger).toBeGreaterThan(0);
    for (const p of Object.values(FLIGHTS)) expect(p.mult, p.flight).toBeGreaterThan(0);
  });

  it('carries the table defaults', () => {
    expect(EFFECTS.explode.defaults).toEqual({ radius: 3 });
    expect(EFFECTS.pull.defaults).toEqual({ radius: 4 });
    expect(EFFECTS.push.defaults).toEqual({ radius: 4 });
    expect(EFFECTS.split.defaults).toEqual({ count: 3 });
  });
});
