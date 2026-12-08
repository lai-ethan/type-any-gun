// Start-gun parity across classes (the judge's round: a greatsword coasted through acts I-II while a charge crossbow
// died in an act II crowd: which gun was typed decided the run more than how it was played). The same imperfect
// player (DECENT_SKILL) fights the same act I and act II rooms with one start gun of each class, with the same picks;
// no class may lose much more health than the median gun, or much less, nor clear much slower.
//
// Health lost is compared as (mean health lost a room + 1): a gun that loses 0.2 a room and one that loses 0.6 are
// both "grazed", while one that loses 2 is not. The full table (both bosses too) is in the round's report.

import { describe, expect, it } from 'vitest';
import { DECENT_SKILL, playRun, type BotResult } from '../helpers/bot';

/** One start gun of each class a player types first. */
export const PARITY_GUNS: readonly string[] = [
  'pistol', 'smg', 'pump shotgun', 'bolt action sniper', 'bow', 'flaming crossbow', 'railgun', 'minigun', 'rocket launcher',
  'sword', 'war hammer', 'electric katana', 'huge flaming greatsword', 'a cannon that shoots angry chickens',
];
/** Ordinary picks a player has by act II. */
const PICKS2 = ['damage', 'rate', 'reload', 'big', 'homing'];
const ROOMS: readonly { act: 1 | 2; step: number; cards: readonly string[] }[] = [
  { act: 1, step: 1, cards: [] }, { act: 1, step: 3, cards: ['damage'] },
  { act: 2, step: 1, cards: PICKS2 }, { act: 2, step: 3, cards: PICKS2 },
];
const SEEDS = [1, 2];
/** No class's (health lost + 1) is more than this many times the median's, or less than the median's over it. */
export const PARITY_FACTOR = 1.8;
/** No class takes more than this many times the median's seconds to clear a room. */
export const CLEAR_FACTOR = 1.5;

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const median = (xs: readonly number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

describe('start-gun parity across classes (decent bot, act I and act II rooms)', () => {
  it(`no class loses more than ×${PARITY_FACTOR} (or less than ÷${PARITY_FACTOR}) the median gun's health (+1), nor clears ×${CLEAR_FACTOR} slower`, async () => {
    const rows: { gun: string; lost: number; secs: number; line: string }[] = [];
    for (const gun of PARITY_GUNS) {
      const rs: BotResult[] = [];
      for (const r of ROOMS) for (const seed of SEEDS) {
        rs.push(await playRun(gun, seed + 100 * r.step, { skill: DECENT_SKILL, cards: r.cards, jump: { act: r.act, type: 'fight', step: r.step }, stopAfterRooms: 1, maxSimS: 240 }));
      }
      const lost = mean(rs.map((r) => r.rooms[0]!.pipsLost));
      const secs = mean(rs.map((r) => r.rooms[0]!.seconds));
      rows.push({ gun, lost, secs, line: `${gun}: lost ${rs.map((r) => r.rooms[0]!.pipsLost).join(',')} (mean ${lost.toFixed(2)}) in ${secs.toFixed(0)} s${rs.some((r) => r.died) ? ' DIED' : ''}` });
    }
    const mLost = median(rows.map((r) => r.lost));
    const mSecs = median(rows.map((r) => r.secs));
    const t = `median lost ${mLost.toFixed(2)}, ${mSecs.toFixed(0)} s\n${rows.map((r) => r.line).join('\n')}`;
    for (const r of rows) {
      expect(r.lost + 1, `${r.gun} loses too much\n${t}`).toBeLessThanOrEqual((mLost + 1) * PARITY_FACTOR);
      expect(r.lost + 1, `${r.gun} loses too little\n${t}`).toBeGreaterThanOrEqual((mLost + 1) / PARITY_FACTOR);
      expect(r.secs, `${r.gun} clears too slowly\n${t}`).toBeLessThanOrEqual(mSecs * CLEAR_FACTOR);
    }
  }, 600_000);
});
