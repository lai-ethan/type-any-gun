// The score rewards skill (the daily's TO BEAT is chased with it): a room cleared faster, with more health held,
// without a hit, an Elite room taken and a boss felled each pay their own part, and the parts (RunState.scoreParts,
// for the end card) always sum to the score.

import { describe, expect, it } from 'vitest';
import { BOSS_ROOM_POINTS, CLEAR_POINTS, ELITE_ROOM_POINTS, HEALTH_POINTS, ROOM_PAR_S, Run, SPEED_POINTS, type ScoreParts } from '../../src/game/run';
import { DECENT_SKILL, NOVICE_SKILL, playRun } from '../helpers/bot';
import { fakeHud, makeSim } from './fakes';

const sum = (p: ScoreParts) => Object.values(p).reduce((a, b) => a + b, 0);

/** A room of `type` in act `act` cleared after `seconds` with `pips` health, having lost `lost` in it. */
async function clearAfter(type: 'fight' | 'elite' | 'boss', act: 1 | 2 | 3, seconds: number, pips: number, lost = 0): Promise<ScoreParts> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(7, 0);
  await run.answer('pistol');
  run.debugJump(act, type, 2);
  const r = run as unknown as { fightStartS: number; pipsAtFight: number; clear(): void };
  const before = { ...run.state.scoreParts };
  r.fightStartS = run.sim.time - seconds;
  run.sim.player.pips = pips;
  r.pipsAtFight = pips + lost;
  r.clear();
  const out = { ...run.state.scoreParts };
  for (const k of Object.keys(out) as (keyof ScoreParts)[]) out[k] -= before[k];
  return out;
}

describe('the score rewards skill', () => {
  it('speed: a room cleared under its par pays for each second under it; at par or over, nothing', async () => {
    const fast = await clearAfter('fight', 2, 15, 4);
    const slow = await clearAfter('fight', 2, ROOM_PAR_S[2]! + 10, 4);
    expect(fast.speed).toBe(SPEED_POINTS * 2 * (ROOM_PAR_S[2]! - 15));
    expect(slow.speed).toBe(0);
  });

  it('health held at a clear, no hit, an Elite room and a boss each pay', async () => {
    const whole = await clearAfter('fight', 2, 30, 5);
    const hurt = await clearAfter('fight', 2, 30, 2, 2);
    expect(whole.health).toBe(HEALTH_POINTS * 2 * 5);
    expect(hurt.health).toBe(HEALTH_POINTS * 2 * 2);
    expect(whole.noHit).toBeGreaterThan(0);
    expect(whole.noHit).toBe(whole.clears);
    expect(hurt.noHit).toBe(0);
    expect(whole.clears % CLEAR_POINTS).toBe(0);
    const elite = await clearAfter('elite', 2, 30, 5);
    expect(elite.elites).toBe(ELITE_ROOM_POINTS * 2);
    expect(whole.elites).toBe(0);
    const boss = await clearAfter('boss', 3, 60, 3);
    expect(boss.bosses).toBe(BOSS_ROOM_POINTS * 3);
  });

  it('the parts sum to the score through real rooms, and a decent player earns more of the skill parts a room than a novice', async () => {
    let decent = 0, novice = 0, rooms = 0, nRooms = 0;
    for (const gun of ['pistol', 'pump shotgun', 'smg']) for (const seed of [1, 2]) {
      const d = await playRun(gun, seed, { skill: DECENT_SKILL, stopAfterRooms: 4, maxSimS: 600 });
      const n = await playRun(gun, seed, { skill: NOVICE_SKILL, stopAfterRooms: 4, maxSimS: 600 });
      for (const r of [d, n]) expect(sum(r.scoreParts!), `${gun} s${seed}`).toBe(r.score);
      const skill = (p: ScoreParts) => p.speed + p.health + p.noHit;
      decent += skill(d.scoreParts!) / Math.max(1, d.rooms.filter((l) => l.cleared).length);
      novice += skill(n.scoreParts!) / Math.max(1, n.rooms.filter((l) => l.cleared).length);
      rooms++; nRooms++;
    }
    expect(decent / rooms).toBeGreaterThan(novice / nRooms);
  }, 300_000);
});
