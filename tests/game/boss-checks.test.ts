// The late bosses are skill checks that dodging answers, not walls of unreadable fire (the judge's round: half the runs
// that reached the Lamplighter died to its bombers' shells, and the Foundry Mind's sniper escorts landed the same SNIPER
// hit ten times in forty seconds). A plain pistol on the normal curve, in perfect hands from full health, beats the
// Foundry Mind about as often as before its rest was cut to 1.8 s; snipers and shells are a small share of what a
// boss fight costs.

import { describe, expect, it } from 'vitest';
import { DECENT_SKILL, playRun, type BotResult } from '../helpers/bot';

const CURVE: Record<2 | 3, string[]> = { 2: ['damage', 'rate', 'reload', 'big', 'homing'], 3: ['damage', 'rate', 'reload', 'big', 'homing', 'damage', 'rate', 'pierce'] };
const fight = (gun: string, act: 2 | 3, seed: number, decent: boolean) =>
  playRun(gun, seed, { ...(decent ? { skill: DECENT_SKILL } : {}), cards: CURVE[act], jump: { act, type: 'boss' }, stopAfterRooms: 1, maxSimS: 300 });
const causes = (rs: readonly BotResult[]) => rs.flatMap((r) => r.hurts.map((h) => h.split(':')[1]!));
const line = (rs: readonly BotResult[]) => rs.map((r) => `${r.gun} s${r.seed}: ${r.won || r.bosses.length > 0 ? 'won' : 'lost'} in ${r.rooms[0]!.seconds.toFixed(0)} s, ${r.hurts.map((h) => h.split(':')[1]).join(',')}`).join('\n');

describe('the Foundry Mind', () => {
  it('a plain pistol on the normal curve (perfect hands, full health) wins at least 5 of 8, and snipers land at most one hit a fight', async () => {
    const rs: BotResult[] = [];
    for (let seed = 1; seed <= 8; seed++) rs.push(await fight('pistol', 3, seed, false));
    const t = line(rs);
    expect(rs.filter((r) => r.bosses.includes(3)).length, t).toBeGreaterThanOrEqual(5);
    expect(causes(rs).filter((c) => c === 'SNIPER').length, t).toBeLessThanOrEqual(rs.length);
  }, 600_000);
});

describe('the Lamplighter', () => {
  it('its bombers\' shells are a small share of what it costs a decent player', async () => {
    const rs: BotResult[] = [];
    for (const gun of ['pistol', 'fridge', 'spider']) for (const seed of [1, 2]) rs.push(await fight(gun, 2, seed, true));
    const c = causes(rs);
    const t = line(rs);
    expect(c.filter((x) => x === 'BOMB').length, t).toBeLessThanOrEqual(Math.max(2, Math.round(c.length * 0.3)));
  }, 600_000);
});
