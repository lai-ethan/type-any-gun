// What makes a bow, a sniper and a blade play like one: a bow taps light arrows and its full draw goes through,
// a sniper's round goes through, a blade's swing turns aside what comes at its front.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { BOW_TAP_MIN_S, BOW_TAP_MUL, DT, SWING_GUARD_S, Sim } from '../../src/sim/sim';
import { hitPlayer } from '../../src/sim/enemies';
import { FLIGHT_PIERCING } from '../../src/sim/flight';
import type { FireInput, SimEvent } from '../../src/sim/types';

const HOLD: FireInput = { held: true, pressed: false, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function sim(r: Recipe): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [] });
  s.setRecipe(r);
  return s;
}
const make = (cls: string, emitter: Partial<Recipe['emitter']>): Recipe =>
  normalize({ ...STARTER, cls, emitter: { ...STARTER.emitter, ...emitter } } as Recipe);

function steps(s: Sim, input: FireInput, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...s.step(input));
  return out;
}

describe('class traits', () => {
  const bow = make('bow', { kind: 'charge', chargeS: 0.6, rate: 4, magazine: 1, reloadS: 0.3 });

  it('a bow let go early looses a lighter arrow that does not pierce', () => {
    const s = sim(bow);
    steps(s, HOLD, Math.ceil(BOW_TAP_MIN_S / DT) + 1);
    s.step(IDLE);
    expect(s.shots).toHaveLength(1);
    const full = bow.projectile.damage;
    expect(s.shots[0]!.damage).toBeGreaterThanOrEqual(full * BOW_TAP_MUL - 1e-6);
    expect(s.shots[0]!.damage).toBeLessThan(full * 0.7);
    expect(s.shots[0]!.flightFlags & FLIGHT_PIERCING).toBe(0);
  });

  it('a bow barely touched fires nothing', () => {
    const s = sim(bow);
    s.step(HOLD);
    s.step(IDLE);
    expect(s.shots).toHaveLength(0);
  });

  it("a bow's full draw pierces at full damage", () => {
    const s = sim(bow);
    steps(s, HOLD, Math.ceil(0.6 / DT) + 1);
    expect(s.shots).toHaveLength(1);
    expect(s.shots[0]!.damage).toBeCloseTo(bow.projectile.damage, 6);
    expect(s.shots[0]!.flightFlags & FLIGHT_PIERCING).not.toBe(0);
  });

  it("a sniper's round pierces; a pistol's does not", () => {
    const sn = sim(make('sniper', { kind: 'single', rate: 1, magazine: 5 }));
    sn.step({ held: true, pressed: true, reload: false });
    expect(sn.shots[0]!.flightFlags & FLIGHT_PIERCING).not.toBe(0);
    const p = sim(make('pistol', { kind: 'single', rate: 4 }));
    p.step({ held: true, pressed: true, reload: false });
    expect(p.shots[0]!.flightFlags & FLIGHT_PIERCING).toBe(0);
  });

  it("a blade's swing turns aside a hit from the front for a moment, not one from behind", () => {
    const s = sim(make('', { kind: 'melee', rate: 1.4 }));
    s.step({ held: true, pressed: true, reload: false });
    expect(s.swingGuardS).toBeGreaterThan(0);
    expect(s.swingGuardS).toBeLessThanOrEqual(SWING_GUARD_S);
    const front = [s.player.pos[0] + s.player.aim[0] * 3, 1, s.player.pos[2] + s.player.aim[2] * 3] as [number, number, number];
    const ev: SimEvent[] = [];
    const pips = s.player.pips;
    hitPlayer(s, ev, front);
    expect(s.player.pips).toBe(pips);
    expect(ev.some((e) => e.t === 'blocked')).toBe(true);
    const back = [s.player.pos[0] - s.player.aim[0] * 3, 1, s.player.pos[2] - s.player.aim[2] * 3] as [number, number, number];
    hitPlayer(s, [], back);
    expect(s.player.pips).toBe(pips - 1);
  });
});
