// Challenge rooms are understandable and fair (the judge's round: 4 of 8 deaths in challenges, 21 waves for a bot that
// ignored the pad). Failing the goal costs the bonus, never the run: an endless room stops sending after a few repeats
// and ends once they are dead; act II's challenges press about as hard as its ordinary fights.

import { describe, expect, it } from 'vitest';
import { ACT_SPECS, CHALLENGE_WAVES, ENDLESS_LOOPS, composeRoom, liveCapAt, makeRng, roomThreat } from '../../src/game/progress/index';
import { PAD_LIVE_SHARE, Run } from '../../src/game/run';
import { fakeHud, makeSim } from './fakes';
import { DECENT_SKILL, playRun, type BotResult } from '../helpers/bot';

const PICKS = ['damage', 'rate', 'reload', 'big', 'homing'];
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const line = (r: BotResult) => { const l = r.rooms[0]!; return `${r.gun} s${r.seed} ${l.objective ?? l.kind}: lost ${l.pipsLost} in ${l.seconds.toFixed(0)} s, ${l.waves} waves, goal ${l.objectiveWon}${r.died ? ' DIED' : ''}`; };

describe('challenge rooms', () => {
  it('a pad left alone ends the room after a few waves, its bonus lost (never an endless stream)', async () => {
    const rs: BotResult[] = [];
    for (const seed of [1, 2, 3]) {
      rs.push(await playRun('smg', seed, { skill: DECENT_SKILL, cards: PICKS, goals: false, jump: { act: 2, type: 'challenge', step: 2, objective: 'holdPad' }, stopAfterRooms: 1, maxSimS: 240 }));
    }
    const t = rs.map(line).join('\n');
    for (const r of rs) {
      const l = r.rooms[0]!;
      expect(l.objective, t).toBe('holdPad');
      if (r.died) continue;
      expect(l.cleared, t).toBe(true);
      expect(l.objectiveWon, t).toBe(false);
      // The challenge's waves (acts.ts CHALLENGE_WAVES, the act's old spread) and at most ENDLESS_LOOPS repeats of two waves each.
      expect(l.waves, t).toBeLessThanOrEqual((CHALLENGE_WAVES[2] ?? ACT_SPECS[2].waves) + 2 * ENDLESS_LOOPS[2]!);
      expect(l.seconds, t).toBeLessThan(150);
    }
    expect(rs.filter((r) => !r.died).length, t).toBeGreaterThanOrEqual(2);
  }, 600_000);

  it('a player who goes for the goal mostly wins it; act II\'s challenges cost about what its fights do (≤ 1.3×)', async () => {
    const ch: BotResult[] = [];
    const fights: BotResult[] = [];
    for (const gun of ['pistol', 'pump shotgun', 'smg']) for (const seed of [1, 2]) {
      for (const objective of ['holdPad', 'survive', 'carrier', 'noHit'] as const) {
        ch.push(await playRun(gun, seed, { skill: DECENT_SKILL, cards: PICKS, jump: { act: 2, type: 'challenge', step: 2, objective }, stopAfterRooms: 1, maxSimS: 240 }));
      }
      for (const step of [1, 2, 3]) fights.push(await playRun(gun, seed, { skill: DECENT_SKILL, cards: PICKS, jump: { act: 2, type: 'fight', step }, stopAfterRooms: 1, maxSimS: 240 }));
    }
    const t = [...ch, ...fights].map(line).join('\n');
    const lostCh = mean(ch.map((r) => r.rooms[0]!.pipsLost));
    const lostF = mean(fights.map((r) => r.rooms[0]!.pipsLost));
    expect(lostCh, t).toBeLessThanOrEqual(Math.max(0.5, lostF * 1.3));
    const timed = ch.filter((r) => r.rooms[0]!.objective === 'holdPad' || r.rooms[0]!.objective === 'survive');
    expect(timed.filter((r) => r.rooms[0]!.objectiveWon).length, t).toBeGreaterThanOrEqual(Math.ceil(timed.length * 0.6));
    expect(ch.filter((r) => r.died).length, t).toBeLessThanOrEqual(1);
  }, 900_000);
});

describe('a challenge is never deadlier than a fight for its goal', () => {
  it('TAKE NO HITS sends the act\'s own roster at the challenge\'s lighter threat (its goal only forfeits a bonus)', () => {
    let shields = 0;
    for (let seed = 0; seed < 200; seed++) {
      for (const act of [1, 2] as const) {
        const nh = composeRoom(makeRng(seed), { act, step: 4, node: 'challenge', objective: 'noHit' });
        const f = roomThreat({ act, step: 4, node: 'fight' });
        expect(nh.threat).toBeLessThanOrEqual(f + 1e-9);
        if (nh.rows.some((r) => r.kind === 'shield' || r.kind === 'bomber')) shields++;
      }
    }
    // The timed goals skip shields and bombers in acts I and II; TAKE NO HITS is a plain fight's mix.
    expect(shields).toBeGreaterThan(50);
  });

  it('a pad room keeps at most PAD_LIVE_SHARE of the act\'s live cap alive (the pad is never swarmed past it)', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(4, 0);
    await run.answer('pistol');
    run.debugJump(2, 'challenge', 2, undefined, ['swarm'], 'holdPad');
    expect(run.liveCap()).toBe(Math.floor(liveCapAt(2, 2) * PAD_LIVE_SHARE));
    const plain = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await plain.start(4, 0);
    await plain.answer('pistol');
    plain.debugJump(2, 'challenge', 2, undefined, ['swarm'], 'survive');
    expect(plain.liveCap()).toBe(liveCapAt(2, 2));
  });
});
