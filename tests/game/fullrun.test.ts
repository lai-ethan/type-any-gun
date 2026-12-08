// Full seeded runs played by a headless bot (tests/helpers/bot.ts) with the
// real Run, Sim, matcher and calibration, through the progression layer's three
// acts: map picks, PICK A CHANGE cards (seeded random), workshops and rests by a fixed rule. Difficulty is
// checked by numbers, per act.
//
// This bot aims perfectly, reads every boss tell and shops like a player: it is perfect play, and since the
// judge's round it wins most runs with a decent gun (the round's targets are for the imperfect profiles: the
// decent bot wins about one run in three, the novice about one in ten; helpers/fairness.ts and the round's
// tables). What is checked here: act I is cleared on 3 of 5 seeds with each decent gun (shotgun, minigun) and
// perfect play wins at least 2 of 5 with each, 6 of the 10 together (a run that cannot be won with perfect play is a broken curve);
// the sniper-swap gun is a hard gun for this bot (each hit teleports it into the crowd): it reaches act I's boss
// on 2 of 5, clears act I on 1, and loses at least 2 of 5. Over all fifteen runs at least one reaches act III,
// at least two lose, and at most one run wins without losing a pip. Every run ends in death or a win (never the time cap), every room stays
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
    it(`"${gun}": first room on every seed, act I cleared on 3 of 5, perfect play wins at least 2 (6 of the two guns' 10), inside the caps`, async () => {
      const rs = await runsOf(gun);
      const all = rs.map(describeResult).join('\n');
      checkEvery(rs);
      expect(rs.filter(clearedActI).length, all).toBeGreaterThanOrEqual(3);
      expect(rs.filter((r) => r.won).length, all).toBeGreaterThanOrEqual(2);
    }, 240_000);
  }

  it(`"${HARD}": first room on every seed, act I's boss reached on 2 of 5 and act I cleared on 1, lost at least twice, inside the caps`, async () => {
    const rs = await runsOf(HARD);
    const all = rs.map(describeResult).join('\n');
    checkEvery(rs);
    expect(rs.filter(reachedActIBoss).length, all).toBeGreaterThanOrEqual(2);
    expect(rs.filter(clearedActI).length, all).toBeGreaterThanOrEqual(1);
    expect(rs.filter((r) => r.died).length, all).toBeGreaterThanOrEqual(2);
  }, 240_000);

  it('act III is reached: by at least one of the fifteen runs, and at least two of them are lost', async () => {
    const rs = [...(await runsOf(DECENT[0]!)), ...(await runsOf(DECENT[1]!)), ...(await runsOf(HARD))];
    const all = rs.map(describeResult).join('\n');
    expect(rs.filter((r) => r.won || r.act >= 3).length, all).toBeGreaterThanOrEqual(1);
    expect(rs.filter((r) => !r.won).length, all).toBeGreaterThanOrEqual(2);
    // The two decent guns together: perfect play wins at least 6 of their 10 runs (each at least 2: one gun's last
    // boss fights sit at the edge, so a single seed's coin flip is not a broken curve).
    expect(rs.slice(0, 10).filter((r) => r.won).length, all).toBeGreaterThanOrEqual(6);
    // Perfect play (this bot) wins flawlessly now and then with a freezing gun since act II's door was eased; at most one
    // of the fifteen runs does (the imperfect profiles' tables are where difficulty is measured).
    expect(rs.filter((r) => r.won && r.rooms.reduce((n, l) => n + l.pipsLost, 0) === 0).length, all).toBeLessThanOrEqual(1);
  }, 300_000);

  it('is deterministic for a seed', async () => {
    const a = await playRun(DECENT[1]!, 7, { maxSimS: 120 });
    const b = await playRun(DECENT[1]!, 7, { maxSimS: 120 });
    expect(describeResult(a)).toBe(describeResult(b));
    // Two 120 s runs take about 5 s alone (rooms now clear sooner, so they reach act II): more under a full parallel run.
  }, 30_000);
});
