// Full seeded runs played by a headless bot (tests/helpers/bot.ts) with the
// real Run, Sim, matcher and calibration: difficulty checked by numbers.
//
// The intended curve (bigger arenas, pathing enemies, new kinds, elites): rooms 1–2
// are a warm-up the bot always clears, the middle rooms (4–6, mini-bosses, healers,
// snipers, bombers) are where a run usually ends, and the boss room is the late
// game. For each of three guns over five seeds: every run reaches room 3, at least
// three reach room 4, at least one reaches room 6, the median run ends between
// rooms 4 and 8, at most one clears the boss room, and none clears it without
// losing a pip. Every step stays inside the shot and orb caps and keeps the first
// prompt first.

import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/recipe/schema';
import { MAX_ORBS } from '../../src/sim/enemies';
import { BOSS_ROOM } from '../../src/game/rooms';
import { describeResult, playRun, type BotResult } from '../helpers/bot';

const GUNS = ['shotgun that fires smaller shotguns', 'freezing bouncy minigun', 'sniper that swaps places with what it hits'];
const SEEDS = [1, 2, 3, 4, 5];
/** 20 simulated minutes per run at most. */
const MAX_SIM_S = 20 * 60;

const pipsThroughBoss = (r: BotResult) => r.rooms.filter((l) => l.room <= BOSS_ROOM).reduce((n, l) => n + l.pipsLost, 0);

describe('full runs (bot)', () => {
  for (const gun of GUNS) {
    it(`"${gun}": room 3 on every seed, room 4 on 3 of 5, room 6 on one, median death in rooms 4–8, the boss rarely cleared and never cleanly, inside the caps`, async () => {
      const results: BotResult[] = [];
      for (const seed of SEEDS) results.push(await playRun(gun, seed, { maxSimS: MAX_SIM_S }));
      const all = results.map(describeResult).join('\n');
      for (const r of results) {
        const msg = describeResult(r);
        expect(r.error, msg).toBeNull();
        expect(r.died, `${msg}\n(the run should end in death, not the sim-time cap)`).toBe(true);
        expect(r.roomReached, msg).toBeGreaterThanOrEqual(3);
        if (r.roomCleared >= BOSS_ROOM) expect(pipsThroughBoss(r), msg).toBeGreaterThan(0);
        expect(r.maxLiveShots, msg).toBeLessThanOrEqual(LIMITS.maxLive);
        expect(r.maxLiveShots, msg).toBeLessThanOrEqual(400);
        expect(r.maxOrbs, msg).toBeLessThanOrEqual(MAX_ORBS);
        expect(r.maxOrbs, msg).toBeLessThanOrEqual(96);
        expect(r.promptsKeepFirst, msg).toBe(true);
      }
      expect(results.filter((r) => r.roomReached >= 4).length, all).toBeGreaterThanOrEqual(3);
      expect(results.filter((r) => r.roomReached >= 6).length, all).toBeGreaterThanOrEqual(1);
      const median = results.map((r) => r.roomReached).sort((a, b) => a - b)[2]!;
      expect(median, all).toBeGreaterThanOrEqual(4);
      expect(median, all).toBeLessThanOrEqual(BOSS_ROOM);
      expect(results.filter((r) => r.roomCleared >= BOSS_ROOM).length, all).toBeLessThanOrEqual(1);
    }, 40_000);
  }

  it('is deterministic for a seed', async () => {
    const a = await playRun(GUNS[1]!, 7, { maxSimS: 120 });
    const b = await playRun(GUNS[1]!, 7, { maxSimS: 120 });
    expect(describeResult(a)).toBe(describeResult(b));
  });
});
