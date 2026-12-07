// Every start gun is viable in act I's first room for a first-time player (bot.ts NOVICE_SKILL): a railgun, a bow,
// a three-round cannon or a musket loses about what a pistol does, never most of the health bar. The full table over
// 25 guns and rooms 1-4 is in the round's report (scratchpad act1.mts); this is its quick guard.

import { describe, expect, it } from 'vitest';
import { noviceRuns } from '../helpers/fairness';

const SLOW = ['railgun', 'bow', 'a cannon that shoots angry chickens', 'musket', 'bolt action sniper', 'pistol'];
const SEEDS = [1, 2, 3, 4];

describe('act I room 1 is fair with any start gun (novice bot)', () => {
  it('no gun loses more than 1.5 health on average in the first room', async () => {
    const lines: string[] = [];
    const means: number[] = [];
    for (const g of SLOW) {
      const rs = await noviceRuns(g, SEEDS, 1);
      const lost = rs.map((r) => r.rooms[0]?.pipsLost ?? 0);
      const m = lost.reduce((a, b) => a + b, 0) / lost.length;
      means.push(m);
      lines.push(`${g}: ${lost.join(',')} mean ${m.toFixed(2)}`);
    }
    for (const m of means) expect(m, lines.join('\n')).toBeLessThanOrEqual(1.5);
  }, 600_000);
});
