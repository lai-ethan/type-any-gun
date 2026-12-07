// A boss takes full damage only up to a per-second bucket (effect-handlers.ts bossCap): a stacked gun cannot melt
// it in a few seconds, a plain gun under the rate never meets the cap, and other enemies are never capped.
import { describe, expect, it } from 'vitest';
import { BOSS_CAP_BURST_S, BOSS_MIN_FIGHT_S, BOSS_OVERFLOW_SHARE, BOSS_OVERFLOW_TAKEN, bossCap, dealDamage } from '../../src/sim/effect-handlers';
import { spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import type { SimEvent, Target } from '../../src/sim/types';

function sim(): Sim {
  return new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
}

describe('the boss damage cap', () => {
  const killTime = (times: number): number => {
    const s = sim();
    const id = spawnEnemy(s, 'boss', [0, 0, -20], 1);
    const b = s.targets.find((t) => t.id === id)!;
    const events: SimEvent[] = [];
    // `times` the rate, in ten hits a second.
    const perHit = (b.maxHp / BOSS_MIN_FIGHT_S) * times / 10;
    let t = 0;
    while (b.alive && t < 300) {
      s.time = t;
      dealDamage(s, b, perHit, events, false);
      t += 0.1;
    }
    expect(b.alive).toBe(false);
    return t;
  };

  it('a gun many times over the rate needs about BOSS_MIN_FIGHT_S or more to kill a boss; a stacked one at least 20 s', () => {
    // Ten times the rate: full damage at the rate (plus the opening burst), the rest at BOSS_OVERFLOW_TAKEN
    // (here near its own ceiling).
    const ten = killTime(10);
    expect(ten).toBeGreaterThan(((BOSS_MIN_FIGHT_S - BOSS_CAP_BURST_S) / (1 + 9 * BOSS_OVERFLOW_TAKEN)) * 0.9);
    expect(ten).toBeGreaterThan(18);
    // A hundred and a thousand times (a gun stacked with every pick): the overflow has its own ceiling.
    const floor = (BOSS_MIN_FIGHT_S - 2 * BOSS_CAP_BURST_S) / (1 + BOSS_OVERFLOW_SHARE);
    expect(killTime(100)).toBeGreaterThan(floor);
    expect(killTime(1000)).toBeGreaterThan(floor);
    expect(floor).toBeGreaterThanOrEqual(18);
    // More power still kills sooner, up to the ceiling: an upgrade is never wasted on a boss below it.
    expect(killTime(2)).toBeLessThan(killTime(1));
    expect(killTime(10)).toBeLessThan(killTime(2));
  });

  it('damage at or under the rate is never cut; other enemies are never capped', () => {
    const boss = { kind: 'boss', maxHp: 2400, hp: 2400 } as Target;
    const rate = boss.maxHp / BOSS_MIN_FIGHT_S;
    for (let i = 0; i < 100; i++) expect(bossCap(boss, rate * 0.1, i * 0.1)).toBeCloseTo(rate * 0.1, 9);
    const chaser = { kind: 'chaser', maxHp: 50, hp: 50 } as Target;
    expect(bossCap(chaser, 1e6, 0)).toBe(1e6);
  });

  it('a big opening hit lands whole up to the burst; the bucket refills over time', () => {
    const boss = { kind: 'boss', maxHp: 2400, hp: 2400 } as Target;
    const burst = (boss.maxHp / BOSS_MIN_FIGHT_S) * BOSS_CAP_BURST_S;
    expect(bossCap(boss, burst, 0)).toBeCloseTo(burst, 9);
    expect(bossCap(boss, 100, 0)).toBeCloseTo(100 * BOSS_OVERFLOW_TAKEN, 9);
    expect(bossCap(boss, burst, 10)).toBeCloseTo(burst, 9);
  });
});
