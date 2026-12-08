// The start screen says each thing once, and the typed words are never cut where the player reads them whole.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';
import { FIRST_PROMPT_LINES, cardParts, layoutCard } from '../../src/game/card';
import { STARTER, normalize } from '../../src/recipe/schema';
import type { RunState } from '../../src/game/run';

const read = (t: string) => interpret(t, undefined, {});

describe('readback said once', () => {
  it('"twin revolvers, one in each hand": the twin is said by the gun\'s name, not again as a note', async () => {
    const t = 'twin revolvers, one in each hand';
    const { result } = await capStartGun(t, await read(t), read);
    const p = budgetPanel(result, t, null, result.recipe)!;
    expect(result.recipe.look.name).toMatch(/Twin/);
    expect(p.notes.filter((n) => /TWIN|AKIMBO/.test(n.said))).toEqual([]);
  });
});

describe('the card says the typed gun whole', () => {
  const mono = (t: string, px: number, bold: boolean) => t.length * px * (bold ? 0.64 : 0.6);
  it('a long typed gun is wrapped in smaller type, never cut with an ellipsis', () => {
    const typed = 'a cathedral organ that fires hymns of molten brass at anything that moves and sings while it reloads, twin barrels, bouncing notes that freeze';
    const s = { prompts: [typed], recipe: normalize(STARTER), phase: 'dead', act: 1, step: 2, kills: 3, fightS: 60, score: 100, bestCombo: 0 } as unknown as RunState;
    const first = layoutCard(cardParts(s), mono).filter((b) => b.role === 'first');
    expect(first.length).toBeLessThanOrEqual(FIRST_PROMPT_LINES);
    const joined = first.map((b) => b.text).join(' ');
    expect(joined).not.toMatch(/…/);
    expect(joined.replace(/[“”]/g, '').replace(/\s+/g, ' ')).toContain('sings while it reloads, twin barrels, bouncing notes that freeze');
  });
});
