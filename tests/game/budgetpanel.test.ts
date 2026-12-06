// The gun card's budget panel model (hudmodel.budgetPanel) and the example prompt chips.
import { describe, expect, it } from 'vitest';
import { arm } from '../../src/game/arm';
import { PROMPT_EXAMPLES, budgetPanel, pickExamples } from '../../src/game/hudmodel';
import { interpret } from '../../src/interpret/index';

describe('budget panel', () => {
  it('rebuilds the typed sentence exactly, span by span', async () => {
    const t = 'rapid-fire laser rifle with big magazine that sings opera';
    const r = await interpret(t, undefined, {});
    const p = budgetPanel(r, t, null, arm(r.recipe))!;
    expect(p.sentence.map((s) => s.text).join('')).toBe(t);
    expect(p.segments.reduce((a, s) => a + s.w, 0)).toBeCloseTo(1, 9);
    expect(p.items[0]!.base).toBe(true);
    expect(p.diff).toEqual([]);
  });

  it('an edit shows before → after with arrows, and what paid for it', async () => {
    const base = await interpret('rapid-fire laser rifle with big magazine', undefined, {});
    const armed = arm(base.recipe);
    const e = await interpret('make it explode on impact', base.recipe, {});
    const p = budgetPanel(e, 'make it explode on impact', armed, arm(e.recipe))!;
    expect(p.diff.length).toBeGreaterThan(0);
    expect(p.diff.every((d) => d.arrow === '▲' || d.arrow === '▼')).toBe(true);
    expect(p.trade).toMatch(/to pay for/);
  });

  it('lists words nothing read as not understood', () => {
    const p = budgetPanel({ readback: [{ text: 'pistol', start: 0, end: 6, status: 'applied', became: 'x' }, { text: 'zork', start: 7, end: 11, status: 'unknown', became: 'not understood' }],
      budget: { total: 100, spent: 100, items: [{ words: 'pistol', became: 'b', cost: 100, share: 1, kind: 'damage', base: true }] } }, 'pistol zork', null, null)!;
    expect(p.unknown).toEqual(['zork']);
  });

  it('is null without a budget', () => {
    expect(budgetPanel(null, 'x', null, null)).toBeNull();
    expect(budgetPanel({}, 'x', null, null)).toBeNull();
  });
});

describe('example prompts', () => {
  it('has 30 distinct examples, and picks 3 distinct ones', () => {
    expect(PROMPT_EXAMPLES).toHaveLength(30);
    expect(new Set(PROMPT_EXAMPLES).size).toBe(30);
    let x = 0.1;
    const pick = pickExamples(() => (x = (x * 7.31) % 1));
    expect(pick).toHaveLength(3);
    expect(new Set(pick).size).toBe(3);
  });
  it('every example builds a gun whose words are read (no span not understood)', async () => {
    const bad: string[] = [];
    for (const ex of PROMPT_EXAMPLES) {
      const r = await interpret(ex, undefined, {});
      const unknown = (r.readback ?? []).filter((s) => s.status === 'unknown').map((s) => s.text);
      if (unknown.length > 0) bad.push(`${ex}: ${unknown.join(', ')}`);
    }
    expect(bad).toEqual([]);
  }, 60_000);
});
