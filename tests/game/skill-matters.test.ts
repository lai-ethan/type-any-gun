// Skill matters in ordinary rooms (the judge: "a bot that never dodged cleared whole acts at full health"). The same
// rooms, the same built guns, played by a player who aims well but never moves off the spot (NO_DODGE_SKILL) and one
// who moves and reads the tells (DECENT_SKILL): standing still costs clearly more health in every act.

import { describe, expect, it } from 'vitest';
import { DECENT_SKILL, NO_DODGE_SKILL, playRun, type BotResult, type Skill } from '../helpers/bot';

const PICKS: Record<1 | 2 | 3, string[]> = { 1: ['damage'], 2: ['damage', 'rate', 'reload', 'big', 'homing'], 3: ['damage', 'rate', 'reload', 'big', 'homing', 'damage', 'rate', 'pierce'] };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

async function rooms(act: 1 | 2 | 3, skill: Skill): Promise<BotResult[]> {
  const out: BotResult[] = [];
  for (const gun of ['pistol', 'pump shotgun', 'smg']) for (const seed of [1, 2]) {
    // Healthy enough to finish the room either way: the health it loses is what is measured.
    out.push(await playRun(gun, seed + 10 * act, { skill, cards: PICKS[act], jump: { act, type: 'fight', step: 3 }, stopAfterRooms: 1, maxSimS: 200 }));
  }
  return out;
}
const lost = (rs: BotResult[]) => mean(rs.map((r) => r.rooms[0]!.pipsLost));
const line = (rs: BotResult[]) => rs.map((r) => `${r.gun} s${r.seed}: lost ${r.rooms[0]!.pipsLost} in ${r.rooms[0]!.seconds.toFixed(0)} s${r.died ? ' DIED' : ''}`).join('\n');

describe('act I: skill matters from the first rooms (the judge: a bot that never moved lost nothing in act I)', () => {
  // Plain start guns, no picks in the first two steps: what a first run meets.
  async function act1(skill: Skill): Promise<BotResult[]> {
    const out: BotResult[] = [];
    for (const gun of ['pistol', 'pump shotgun', 'smg']) for (const seed of [1, 2]) for (const step of [0, 1, 2, 3]) {
      out.push(await playRun(gun, seed + 100 * step, { skill, cards: step >= 2 ? ['damage'] : [], jump: { act: 1, type: 'fight', step }, stopAfterRooms: 1, maxSimS: 200 }));
    }
    return out;
  }
  it('across act I\'s rooms the player who stands loses health, one who moves loses little', async () => {
    const still = await act1(NO_DODGE_SKILL);
    const moving = await act1(DECENT_SKILL);
    const t = `still:\n${line(still)}\nmoving:\n${line(moving)}`;
    expect(lost(still), t).toBeGreaterThanOrEqual(0.8);
    expect(lost(moving), t).toBeLessThanOrEqual(0.5);
    expect(lost(still), t).toBeGreaterThanOrEqual(3 * Math.max(0.1, lost(moving)));
    // Most of the rooms cost the one who stands something.
    expect(still.filter((r) => r.rooms[0]!.pipsLost > 0).length, t).toBeGreaterThanOrEqual(Math.ceil(still.length / 2));
  }, 600_000);

  it('the Warden beats the player who stands (its stomp ring lands where they stand); one who reads its tells loses little', async () => {
    const fight = async (skill: Skill) => {
      const out: BotResult[] = [];
      for (const gun of ['pistol', 'pump shotgun', 'smg']) for (const seed of [1, 2]) {
        out.push(await playRun(gun, seed, { skill, cards: ['damage', 'rate'], jump: { act: 1, type: 'boss' }, stopAfterRooms: 1, maxSimS: 300 }));
      }
      return out;
    };
    const still = await fight(NO_DODGE_SKILL);
    const moving = await fight(DECENT_SKILL);
    const t = `still:\n${line(still)}\nmoving:\n${line(moving)}`;
    expect(lost(still), t).toBeGreaterThanOrEqual(3.5);
    expect(still.filter((r) => r.bosses.includes(1)).length, t).toBeLessThanOrEqual(2);
    expect(lost(moving), t).toBeLessThanOrEqual(1.5);
    expect(moving.filter((r) => r.bosses.includes(1)).length, t).toBe(moving.length);
    // Nobody who stands goes untouched.
    expect(still.every((r) => r.rooms[0]!.pipsLost >= 2), t).toBe(true);
  }, 600_000);
});

describe('standing still is punished in ordinary fights', () => {
  for (const act of [1, 2, 3] as const) {
    it(`act ${act}: the player who never dodges loses at least twice what one who moves does`, async () => {
      const still = await rooms(act, NO_DODGE_SKILL);
      const moving = await rooms(act, DECENT_SKILL);
      const t = `still:\n${line(still)}\nmoving:\n${line(moving)}`;
      expect(lost(still), t).toBeGreaterThanOrEqual(act === 1 ? 1 : 2);
      expect(lost(still), t).toBeGreaterThanOrEqual(2 * lost(moving));
    }, 600_000);
  }
});
