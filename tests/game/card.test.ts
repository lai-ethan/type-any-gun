import { describe as group, expect, it } from 'vitest';
import { cardLines, formatTime, CARD_MAX_PROMPTS } from '../../src/game/card';
import type { RunState } from '../../src/game/run';
import { describe } from '../../src/recipe/describe';
import { STARTER, normalize } from '../../src/recipe/schema';

function state(over: Partial<RunState> = {}): RunState {
  const recipe = normalize({ ...STARTER, look: { ...STARTER.look, name: 'Shotgun of Shotguns' } });
  return { phase: 'dead', room: 5, prompts: ['shotgun that fires smaller shotguns', 'it also bounces', 'bigger bullets'], recipe, kills: 42, startedAt: 1_000, seed: 3, ...over };
}

group('cardLines', () => {
  it('has the gun name, every prompt in order, the description, the room, kills and m:ss', () => {
    const s = state();
    const lines = cardLines(s, 1_000 + 187_000);
    expect(lines[0]).toBe('Shotgun of Shotguns');
    const i = lines.indexOf('“shotgun that fires smaller shotguns”');
    expect(i).toBeGreaterThan(0);
    expect(lines.slice(i, i + 3)).toEqual(['“shotgun that fires smaller shotguns”', '+ it also bounces', '+ bigger bullets']);
    expect(lines).toContain(describe(s.recipe));
    const stats = lines.find((l) => l.includes('Room 5'));
    expect(stats).toBeDefined();
    expect(stats).toContain('42 kills');
    expect(stats).toContain('3:07');
  });

  it('cuts long prompt lists to the first and the last four, with a "+N more" line', () => {
    const prompts = ['first gun', ...Array.from({ length: 9 }, (_, k) => `change ${k + 1}`)];
    const lines = cardLines(state({ prompts }), 1_000);
    const i = lines.indexOf('“first gun”');
    expect(lines.slice(i, i + 6)).toEqual(['“first gun”', '+5 more', '+ change 6', '+ change 7', '+ change 8', '+ change 9']);
    expect(lines.some((l) => l === '+ change 5')).toBe(false);
    // At the limit nothing is cut.
    const five = prompts.slice(0, CARD_MAX_PROMPTS);
    const all = cardLines(state({ prompts: five }), 1_000);
    expect(all.filter((l) => l.startsWith('+')).length).toBe(CARD_MAX_PROMPTS - 1);
    expect(all.some((l) => l.endsWith('more'))).toBe(false);
  });

  it('says BOSS for the boss room, 1 kill in the singular, and a run with no prompt yet', () => {
    expect(cardLines(state({ room: 8, kills: 1 }), 1_000).find((l) => l.includes('Room 8'))).toMatch(/Room 8 \(boss\).*1 kill\b/);
    const lines = cardLines(state({ prompts: [], room: 1, kills: 0 }), 1_000);
    expect(lines[0]).toBe('Shotgun of Shotguns');
    expect(lines.find((l) => l.includes('Room 1'))).toContain('0 kills');
  });

  it('formats time as m:ss, never negative', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(59_999)).toBe('0:59');
    expect(formatTime(60_000)).toBe('1:00');
    expect(formatTime(3_725_000)).toBe('62:05');
    expect(formatTime(-5)).toBe('0:00');
  });
});
