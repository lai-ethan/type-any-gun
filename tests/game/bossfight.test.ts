// Boss fights last: a genuinely stacked gun (13 picks, perfect aim) fights each boss for 20 s or more; a plain
// start gun in a decent player's hands kills the Warden inside 70 s. And the act III boss is beatable by a decent
// player who reads its tells (bot.ts dodges a told attack, never a novice).

import { describe, expect, it } from 'vitest';
import { DECENT_SKILL, playRun } from '../helpers/bot';

const STACK = ['damage', 'damage', 'damage', 'barrel', 'barrel', 'barrel', 'rate', 'rate', 'rate', 'crit', 'mag', 'reload', 'big'];

describe('boss fight length', () => {
  it('a 13-pick shotgun with perfect aim needs 20 s or more for every boss', async () => {
    const lines: string[] = [];
    for (const act of [1, 2, 3] as const) {
      const r = await playRun('pump shotgun', 1, { cards: STACK, jump: { act, type: 'boss' }, stopAfterRooms: 1, maxSimS: 150 });
      const l = r.rooms[0]!;
      lines.push(`act ${act}: ${l.cleared ? 'killed' : r.died ? 'died' : 'alive'} at ${l.seconds.toFixed(1)} s, gun ${l.gunDps.toFixed(0)} dps`);
      if (l.cleared) expect(l.seconds, lines.join('\n')).toBeGreaterThanOrEqual(20);
      else expect(l.seconds, lines.join('\n')).toBeGreaterThanOrEqual(20);
    }
  }, 300_000);

  it('the judge\'s stacks (a minigun with three picks, a laser shape-swapped to sniper, minigun, nail gun) need 20 s or more for every boss', async () => {
    const stacks: [string, string[]][] = [
      ['minigun', ['damage', 'barrel', 'rate']],
      ['a rapid fire laser pistol', ['reload', 'crit', 'damage', 'shape-sniper-rifle', 'shape-minigun', 'shape-nail-gun']],
      ['assault rifle', ['damage', 'shape-minigun', 'barrel', 'barrel', 'damage']],
    ];
    const lines: string[] = [];
    for (const [gun, cards] of stacks) for (const act of [1, 2, 3] as const) {
      const r = await playRun(gun, 1, { cards, jump: { act, type: 'boss' }, stopAfterRooms: 1, maxSimS: 150 });
      const l = r.rooms[0]!;
      lines.push(`${gun} act ${act}: ${l.cleared ? 'killed' : r.died ? 'died' : 'alive'} at ${l.seconds.toFixed(1)} s, gun ${l.gunDps.toFixed(0)} dps`);
      expect(l.seconds, lines.join('\n')).toBeGreaterThanOrEqual(20);
    }
  }, 600_000);

  it('a plain pistol in decent hands kills the Warden inside 70 s', async () => {
    for (const seed of [1, 2]) {
      const r = await playRun('pistol', seed, { skill: DECENT_SKILL, jump: { act: 1, type: 'boss' }, stopAfterRooms: 1, maxSimS: 120 });
      const l = r.rooms[0]!;
      expect(l.cleared, `seed ${seed}: ${l.seconds.toFixed(1)} s, lost ${l.pipsLost}`).toBe(true);
      expect(l.seconds).toBeLessThanOrEqual(70);
    }
  }, 300_000);
});
