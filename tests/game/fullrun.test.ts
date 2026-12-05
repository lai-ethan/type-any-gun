// Full seeded runs played by a headless bot (tests/helpers/bot.ts) with the
// real Run, Sim, matcher and calibration: difficulty checked by numbers.

import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/recipe/schema';
import { MAX_ORBS } from '../../src/sim/enemies';
import { BOSS_ROOM } from '../../src/game/rooms';
import { describeResult, playRun, type BotResult } from '../helpers/bot';

const GUNS = ['shotgun that fires smaller shotguns', 'freezing bouncy minigun', 'sniper that swaps places with what it hits'];
const SEEDS = [1, 2, 3];
/** 20 simulated minutes per run at most. */
const MAX_SIM_S = 20 * 60;

describe('full runs (bot)', () => {
  const results: BotResult[] = [];

  for (const gun of GUNS) {
    it(`"${gun}" survives to room 3, never trivialises room 8, and stays inside the caps`, async () => {
      for (const seed of SEEDS) {
        const r = await playRun(gun, seed, { maxSimS: MAX_SIM_S });
        results.push(r);
        console.log(describeResult(r));
        expect(r.error, describeResult(r)).toBeNull();
        expect(r.roomReached, describeResult(r)).toBeGreaterThanOrEqual(3);
        const throughBoss = r.rooms.filter((l) => l.room <= BOSS_ROOM);
        if (r.roomCleared >= BOSS_ROOM) {
          expect(throughBoss.reduce((n, l) => n + l.pipsLost, 0), describeResult(r)).toBeGreaterThan(0);
        }
        expect(r.maxLiveShots).toBeLessThanOrEqual(LIMITS.maxLive);
        expect(r.maxLiveShots).toBeLessThanOrEqual(400);
        expect(r.maxOrbs).toBeLessThanOrEqual(MAX_ORBS);
        expect(r.maxOrbs).toBeLessThanOrEqual(96);
        expect(r.promptsKeepFirst).toBe(true);
        expect(r.simSeconds).toBeLessThanOrEqual(MAX_SIM_S + 1e-6);
      }
    }, 20_000);
  }

  it('is deterministic for a seed', async () => {
    const a = await playRun(GUNS[1]!, 7, { maxSimS: 120 });
    const b = await playRun(GUNS[1]!, 7, { maxSimS: 120 });
    expect(describeResult(a)).toBe(describeResult(b));
  });
});
