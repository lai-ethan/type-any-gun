// Act I is fair to a decent, imperfect player: the bot with DECENT_SKILL (aim lag, ~0.7° of wobble,
// strafing, no use of cover) gets through the first three fights with each plain starting gun most of
// the time, losing a little health a room, not none (helpers/fairness.ts has the full table).
import { describe, expect, it } from 'vitest';
import { PLAIN_GUNS, imperfectRuns } from '../helpers/fairness';
import type { BotResult } from '../helpers/bot';

const SEEDS = [1, 2, 3, 4];

describe('act I fairness (imperfect bot)', () => {
  it('each plain gun gets through act I\'s first three fights most of the time, losing some health but not much', async () => {
    const byGun = new Map<string, BotResult[]>();
    for (const g of PLAIN_GUNS) byGun.set(g, await imperfectRuns(g, SEEDS, 3));
    const all = [...byGun.values()].flat();
    const lines = all.map((r) => `${r.gun} s${r.seed}: ${r.died ? 'died' : 'alive'} act ${r.act} step ${r.step} lost ${r.rooms.map((l) => l.pipsLost).join(',')}`).join('\n');
    // Through the first three map steps: not dead in act I's steps 0-2 (a death later counts as through).
    const through = (r: BotResult) => !(r.died && r.act === 1 && r.step <= 2);
    // About 80% over twelve seeds (the full table); four seeds a gun here, so the band is 75%.
    expect(all.filter(through).length, lines).toBeGreaterThanOrEqual(Math.ceil(all.length * 0.75));
    for (const [g, rs] of byGun) expect(rs.filter(through).length, `${g}\n${lines}`).toBeGreaterThanOrEqual(SEEDS.length / 2);
    const rooms = all.flatMap((r) => r.rooms.filter((l) => l.act === 1 && l.step <= 2));
    const lost = rooms.reduce((a, l) => a + l.pipsLost, 0) / rooms.length;
    expect(lost, lines).toBeLessThanOrEqual(1.5);
    expect(lost, lines).toBeGreaterThan(0.15); // not trivial
  }, 600_000);
});
