import { describe, expect, it } from 'vitest';
import { arm, RANGE_ROOM } from '../../src/game/arm';
import { budgetForRoom } from '../../src/balance/budget';
import { measure, targetDps } from '../../src/balance/range';
import { matchRecipe } from '../../src/interpret/matcher';
import { STARTER, normalize } from '../../src/recipe/schema';

describe('arm', () => {
  it('calibrates a typed gun for the range (room 1) before it is equipped', async () => {
    expect(RANGE_ROOM).toBe(1);
    const typed = await matchRecipe('kills everything instantly');
    const armed = arm(typed);
    const target = targetDps(budgetForRoom(1));
    expect(Math.abs(measure(armed).dps - target)).toBeLessThanOrEqual(0.25 * target);
    // Still the slow heavy one-shot: a charge shot buys its dps with damage (past 100) before its wind-up.
    expect(armed.emitter.kind).toBe('charge');
    expect(armed.projectile.damage).toBeGreaterThanOrEqual(typed.projectile.damage);
    expect(armed.emitter.chargeS).toBeGreaterThanOrEqual(0.8);
    expect(armed.description).toMatch(/charge/);
  });

  it('uses the given room budget and is deterministic', async () => {
    const typed = await matchRecipe('pistol');
    expect(arm(typed, 8)).toEqual(arm(typed, 8));
    expect(measure(arm(typed, 8)).dps).toBeGreaterThan(measure(arm(typed)).dps);
  });

  it('calibrates through the given calibrator at the room budget (the run and range inject one in tests)', () => {
    const seen: number[] = [];
    const r = normalize(STARTER);
    expect(arm(r, 3, (x, b) => { seen.push(b); return x; })).toBe(r);
    expect(seen).toEqual([budgetForRoom(3)]);
  });
});

describe('arm: explosives are not charged twice', () => {
  it('"shoots bombs" at room 1 keeps a magazine of 6 or more and still lands within ±25% of the target', async () => {
    const armed = arm(await matchRecipe('shoots bombs'), 1);
    expect(armed.emitter.magazine).toBeGreaterThanOrEqual(6);
    const target = targetDps(budgetForRoom(1));
    expect(Math.abs(measure(armed).dps - target)).toBeLessThanOrEqual(0.25 * target);
  });
});
