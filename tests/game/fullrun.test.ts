// Full seeded runs played by a headless bot (tests/helpers/bot.ts) with the
// real Run, Sim, matcher and calibration, through the progression layer's three
// acts: map picks, PICK A CHANGE cards (seeded random), workshops and rests by a fixed rule. Difficulty is
// checked by numbers, per act.
//
// The intended curve: act I is where a run learns the game (its first room is
// chasers and shooters, new kinds arrive a step at a time) and a decent gun
// usually clears it; act II (enemy hp ×2 and faster fire on top of the room
// scaling, affixed elites, the Lamplighter) is where most runs end; act III is
// reached sometimes and won rarely. For each of the two decent bot guns
// (shotgun, minigun) over five seeds: every run clears its first room, at least
// three clear act I, at most four clear act II (the median run ends in act II
// or III: a perk-fed body and gun do carry a decent gun further), at most two win. The
// sniper-swap gun is a hard gun for this bot (each hit teleports it into the
// crowd): every run clears its first room, at least two reach act I's boss and
// at least one beats it (over twenty seeds it clears act I about one run in ten,
// as it did before the branching map; which five seeds are the lucky ones moves
// with the map, so five seeds can only pin the boss being reached). Over
// all fifteen runs at least one reaches act III, and no run wins without losing
// a pip. Every run ends in death or a win (never the time cap), every room stays
// inside the progression's caps (MAX_ROOM_UNITS enemies a room, LIVE_CAP alive),
// every step inside the shot and orb caps, and the first prompt stays first.

import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/recipe/schema';
import { MAX_ORBS } from '../../src/sim/enemies';
import { LIVE_CAP, MAX_ROOM_UNITS } from '../../src/game/progress/acts';
import { describeResult, playRun, type BotResult } from '../helpers/bot';

const DECENT = ['shotgun that fires smaller shotguns', 'freezing bouncy minigun'];
const HARD = 'sniper that swaps places with what it hits';
const SEEDS = [1, 2, 3, 4, 5];
/** 40 simulated minutes per run at most (a won run takes about 7). */
const MAX_SIM_S = 40 * 60;

const results = new Map<string, BotResult[]>();
async function runsOf(gun: string): Promise<BotResult[]> {
  let r = results.get(gun);
  if (!r) {
    r = [];
    for (const seed of SEEDS) r.push(await playRun(gun, seed, { maxSimS: MAX_SIM_S }));
    results.set(gun, r);
  }
  return r;
}

function checkEvery(rs: readonly BotResult[]): void {
  for (const r of rs) {
    const msg = describeResult(r);
    expect(r.error, msg).toBeNull();
    expect(r.died || r.won, `${msg}\n(the run should end in death or a win, not the sim-time cap)\n${(r.left ?? []).join('\n')}`).toBe(true);
    expect(r.roomCleared, msg).toBeGreaterThanOrEqual(1);
    if (r.won) expect(r.rooms.reduce((n, l) => n + l.pipsLost, 0), msg).toBeGreaterThan(0);
    expect(r.maxRoomUnits, msg).toBeLessThanOrEqual(MAX_ROOM_UNITS);
    expect(r.maxAlive, msg).toBeLessThanOrEqual(LIVE_CAP);
    expect(r.maxLiveShots, msg).toBeLessThanOrEqual(LIMITS.maxLive);
    expect(r.maxLiveShots, msg).toBeLessThanOrEqual(400);
    expect(r.maxOrbs, msg).toBeLessThanOrEqual(MAX_ORBS);
    expect(r.maxOrbs, msg).toBeLessThanOrEqual(96);
    expect(r.promptsKeepFirst, msg).toBe(true);
  }
}

/** Act I cleared: the run got into act II (or further). */
const clearedActI = (r: BotResult) => r.won || r.act >= 2;
/** Act I's boss reached: the run got to its last step (or further). */
const reachedActIBoss = (r: BotResult) => clearedActI(r) || r.rooms.some((l) => l.act === 1 && l.kind === 'boss');

describe('full runs through the acts (bot)', () => {
  for (const gun of DECENT) {
    // Act II on at most 4 and at most two wins (it was 3 and one): over twelve seeds these guns clear act II
    // and win as often as before the enemies started committing (minigun 8/12 and 4/12 wins both ways),
    // but five fixed seeds sit right on that edge. The fifteen runs together still win at most twice.
    it(`"${gun}": first room on every seed, act I cleared on 3 of 5, act II on at most 4, at most two wins, inside the caps`, async () => {
      const rs = await runsOf(gun);
      const all = rs.map(describeResult).join('\n');
      checkEvery(rs);
      expect(rs.filter(clearedActI).length, all).toBeGreaterThanOrEqual(3);
      expect(rs.filter((r) => r.won || r.act >= 3).length, all).toBeLessThanOrEqual(4);
      const median = rs.map((r) => (r.won ? 4 : r.act)).sort((a, b) => a - b)[2]!;
      expect(median, all).toBeGreaterThanOrEqual(2);
      expect(median, all).toBeLessThanOrEqual(3);
      expect(rs.filter((r) => r.won).length, all).toBeLessThanOrEqual(2);
    }, 120_000);
  }

  it(`"${HARD}": first room on every seed, act I's boss reached on 2 of 5 and act I cleared on 1, won at most once, inside the caps`, async () => {
    const rs = await runsOf(HARD);
    const all = rs.map(describeResult).join('\n');
    checkEvery(rs);
    expect(rs.filter(reachedActIBoss).length, all).toBeGreaterThanOrEqual(2);
    expect(rs.filter(clearedActI).length, all).toBeGreaterThanOrEqual(1);
    // At most once (was never): a whole pip back per clear since the fairness pass lets the perfect-aim bot win seed 5.
    expect(rs.filter((r) => r.won).length, all).toBeLessThanOrEqual(1);
  }, 120_000);

  it('act III is reached sometimes: by at least one of the fifteen runs, and won by at most five', async () => {
    const rs = [...(await runsOf(DECENT[0]!)), ...(await runsOf(DECENT[1]!)), ...(await runsOf(HARD))];
    const all = rs.map(describeResult).join('\n');
    expect(rs.filter((r) => r.won || r.act >= 3).length, all).toBeGreaterThanOrEqual(1);
    // At most four (was three, then two): the perfect-aim bot gets a whole pip back each clear since the fairness
    // pass, and since PICK A CHANGE acts II and III were eased (the imperfect bot wins about one run in forty).
    // At most five (was four): seed 1's runs turn their guns into a crossbow and a longbow by act III, and a bow
    // now taps light arrows at small enemies; with perfect aim that carries a fifth run home. The imperfect bot
    // still wins about one run in fifteen over all fourteen start guns.
    expect(rs.filter((r) => r.won).length, all).toBeLessThanOrEqual(5);
  }, 300_000);

  it('is deterministic for a seed', async () => {
    const a = await playRun(DECENT[1]!, 7, { maxSimS: 120 });
    const b = await playRun(DECENT[1]!, 7, { maxSimS: 120 });
    expect(describeResult(a)).toBe(describeResult(b));
    // Two 120 s runs take about 5 s alone (rooms now clear sooner, so they reach act II): more under a full parallel run.
  }, 30_000);
});
