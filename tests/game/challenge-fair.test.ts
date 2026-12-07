// Challenge rooms are understandable and fair (the judge's round: 4 of 8 deaths in challenges, 21 waves for a bot that
// ignored the pad). Failing the goal costs the bonus, never the run: an endless room stops sending after a few repeats
// and ends once they are dead; act II's challenges press about as hard as its ordinary fights.

import { describe, expect, it } from 'vitest';
import { ENDLESS_LOOPS } from '../../src/game/progress/index';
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
      // The act's waves and at most ENDLESS_LOOPS repeats of two waves each.
      expect(l.waves, t).toBeLessThanOrEqual(5 + 2 * ENDLESS_LOOPS[2]!);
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
