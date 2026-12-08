// Act II is a ramp, not a wall (the judge's round: 7 of 8 runs died early in act II, its rooms jumping to 10-30
// enemies). Its first room is a little harder than act I's last, the act grows room by room, a room keeps at most a
// dozen alive (the rest come as others die) and sends a capped number in all, and a hit never follows another
// within the grace. A decent player with an ordinary five-pick gun loses about a health or so a room, a novice two.

import { describe, expect, it } from 'vitest';
import {
  ACT_SPECS, MAX_ROOM_UNITS, STEPS_PER_ACT, composeRoom, liveCapAt, makeRng, roomThreat, roomUnitsAt, type ActNumber,
} from '../../src/game/progress/index';
import { actHpRamp } from '../../src/game/run';
import { DECENT_SKILL, NOVICE_SKILL, playRun, type BotResult, type Skill } from '../helpers/bot';

describe('act II ramp (plans)', () => {
  it('act II opens a step above act I\'s last fight and grows through the act; act III opens above act II\'s last', () => {
    const fight = (act: ActNumber, step: number) => roomThreat({ act, step, node: 'fight' });
    expect(fight(2, 0)).toBeLessThanOrEqual(fight(1, 4) * 1.3);
    for (let s = 1; s < STEPS_PER_ACT; s++) expect(fight(2, s)).toBeGreaterThan(fight(2, s - 1));
    expect(fight(3, 0)).toBeLessThanOrEqual(fight(2, 4) * 1.15);
    for (let s = 1; s < STEPS_PER_ACT; s++) expect(actHpRamp(2, s)).toBeGreaterThanOrEqual(actHpRamp(2, s - 1));
    expect(actHpRamp(2, 0)).toBeLessThanOrEqual(0.85);
  });

  it('caps the alive (14 in act II, 17 in act III) and the room\'s total; the plan stays under the total', () => {
    for (let s = 0; s <= STEPS_PER_ACT; s++) {
      // Fewer, denser waves (the judge's pacing round: act II rooms were 40-60 s of waves): more alive at once (it was
      // a dozen in act II and 14 in act III), and an ordinary room sends at most two and a half times what it keeps
      // alive (it was four and four and a half). A boss room keeps its old caps.
      expect(liveCapAt(2, s)).toBeLessThanOrEqual(s < STEPS_PER_ACT ? 14 : 12);
      expect(liveCapAt(3, s)).toBeLessThanOrEqual(s < STEPS_PER_ACT ? 17 : 14);
      const k = s < STEPS_PER_ACT ? [2.5, 2.7] : [4, 4.5];
      expect(roomUnitsAt(2, s)).toBeLessThanOrEqual(Math.min(MAX_ROOM_UNITS, k[0]! * liveCapAt(2, s)));
      expect(roomUnitsAt(3, s)).toBeLessThanOrEqual(Math.min(MAX_ROOM_UNITS, k[1]! * liveCapAt(3, s)));
    }
    expect(liveCapAt(2, 0)).toBeLessThan(liveCapAt(2, 4));
    for (const act of [2, 3] as const) for (let s = 0; s < STEPS_PER_ACT; s++) for (const node of ['fight', 'elite', 'challenge'] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const plan = composeRoom(makeRng(seed * 31 + s), { act, step: s, node });
        expect(plan.units, `act ${act} step ${s} ${node} seed ${seed}`).toBeLessThanOrEqual(roomUnitsAt(act, s));
      }
    }
    expect(ACT_SPECS[2].maxSwarm).toBeLessThanOrEqual(2);
  });
});

/** Ordinary picks a player takes by act II (no shape, nothing rare): the gun is on the run's curve, not stacked. */
const PICKS = ['damage', 'rate', 'reload', 'big', 'homing'];
const GUNS = ['pistol', 'pump shotgun', 'smg', 'bow'];

async function act2Rooms(skill: Skill, steps: readonly number[], seeds: readonly number[]): Promise<BotResult[]> {
  const out: BotResult[] = [];
  for (const gun of GUNS) for (const step of steps) for (const seed of seeds) {
    out.push(await playRun(gun, seed, { skill, cards: PICKS, jump: { act: 2, type: 'fight', step }, stopAfterRooms: 1, maxSimS: 150 }));
  }
  return out;
}

const lostOf = (rs: readonly BotResult[]) => rs.map((r) => r.rooms[0]?.pipsLost ?? 0);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const table = (rs: readonly BotResult[]) => rs.map((r) => `${r.gun} s${r.seed} step ${r.rooms[0]?.step}: lost ${r.rooms[0]?.pipsLost} in ${r.rooms[0]?.seconds.toFixed(0)} s, alive ≤${r.rooms[0]?.maxAlive}${r.died ? ' DIED' : ''}`).join('\n');

describe('act II ramp (bots, an ordinary five-pick gun)', () => {
  it('a decent player loses about a health a room in act II\'s first rooms, the first the least; never more alive than the cap', async () => {
    const rs = await act2Rooms(DECENT_SKILL, [0, 1, 2], [1, 2]);
    const t = table(rs);
    expect(mean(lostOf(rs)), t).toBeLessThanOrEqual(1.5);
    expect(mean(lostOf(rs.filter((r) => r.rooms[0]?.step === 0))), t).toBeLessThanOrEqual(1.1);
    for (const r of rs) expect(r.rooms[0]!.maxAlive, t).toBeLessThanOrEqual(liveCapAt(2, r.rooms[0]!.step) + 1);
    // A hit never lands within the grace of the one before (5 health never vanish in a few seconds).
    for (const r of rs) {
      const ts = r.hurtAt.map((h) => h.t);
      for (let i = 1; i < ts.length; i++) expect(ts[i]! - ts[i - 1]!, `${r.gun} s${r.seed}: hurts at ${ts.map((x) => x.toFixed(2)).join(', ')}`).toBeGreaterThanOrEqual(0.8);
    }
  }, 600_000);

  // Act II bites harder now (a decent player loses a health or more a room, not under one), and its rooms are about
  // twice as long (more waves): a novice, who neither aims well nor dodges, loses about three and a half (it was 2.8;
  // loosened in the judge's skill round, the round's report says so). Then homing was halved (45 deg/s, 12 deg cone,
  // 8 m): the 3.6 had leaned on a homing pick doing the novice's aiming. With any ordinary fifth pick it is about 4.3.
  it('a novice loses about four and a third a room at most', async () => {
    const rs = await act2Rooms(NOVICE_SKILL, [0, 1, 2], [1, 2]);
    expect(mean(lostOf(rs)), table(rs)).toBeLessThanOrEqual(4.4);
  }, 600_000);
});
