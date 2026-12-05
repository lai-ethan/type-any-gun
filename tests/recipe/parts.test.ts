import { describe, expect, it } from 'vitest';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../../src/recipe/parts';
import { EFFECT_KINDS, FLIGHTS as FLIGHT_KINDS, TRIGGERS as TRIGGER_KINDS } from '../../src/recipe/schema';

const sorted = (xs: readonly string[]) => [...xs].sort();

describe('parts catalogue', () => {
  it('covers every kind exactly once', () => {
    expect(EFFECT_KINDS).toHaveLength(25);
    expect(TRIGGER_KINDS).toHaveLength(12);
    expect(FLIGHT_KINDS).toHaveLength(6);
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

  it('holds the table costs, frequencies and multipliers', () => {
    expect(EFFECTS.spawn.cost).toBe(10);
    expect(EFFECTS.explode.cost).toBe(30);
    expect(EFFECTS.heal.cost).toBe(40);
    expect(EFFECTS.recoilJump.cost).toBe(5);
    expect(EFFECTS.confetti.cost).toBe(0);
    expect(EFFECTS.pull.cost).toBe(12);
    expect(EFFECTS.push.cost).toBe(12);
    expect(TRIGGERS.onHit.freq).toBe(0.8);
    expect(TRIGGERS.onTimer.freq).toBe(1); // balance divides by everyS
    expect(TRIGGERS.onReload.freq).toBe(0.15);
    expect(FLIGHTS.homing.mult).toBe(1.4);
    expect(FLIGHTS.piercing.mult).toBe(1.3);
    expect(FLIGHTS.straight.mult).toBe(1);
  });

  it('carries the table defaults', () => {
    expect(EFFECTS.explode.defaults).toEqual({ radius: 3 });
    expect(EFFECTS.pull.defaults).toEqual({ radius: 4 });
    expect(EFFECTS.push.defaults).toEqual({ radius: 4 });
    expect(EFFECTS.split.defaults).toEqual({ count: 3 });
  });
});
