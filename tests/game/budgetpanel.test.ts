// The gun card's budget panel model (hudmodel.budgetPanel) and the example prompt chips.
import { describe, expect, it } from 'vitest';
import { arm } from '../../src/game/arm';
import { CALLOUT_HOLD_S, PROMPT_EXAMPLES, RING_MAX_PX, budgetPanel, terseResult, calloutAction, calloutPriority, coneRadiusPx, pickExamples, type ShownCallout } from '../../src/game/hudmodel';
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
    // The trade line only says what was paid that the rows do not already show ("PAID · RANGE 40 → 30").
    expect(p.trade === '' || /^PAID · /.test(p.trade)).toBe(true);
    expect(p.trade).not.toMatch(/\bfree \d|\+\d+ bonus| FOR /);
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

describe('round-3 feel: one callout at a time, by priority, no repeats', () => {
  it('a repeated callout bumps a count instead of replaying ("LAVA!" ×4)', () => {
    let cur: ShownCallout | null = null;
    for (let i = 0; i < 4; i++) {
      const a = calloutAction(cur, 'LAVA!', 1, i * 0.2);
      cur = a.show;
    }
    expect(cur!.text).toBe('LAVA! ×4');
  });
  it('a boss banner holds; combo callouts under it are dropped, a higher one replaces it', () => {
    const boss = calloutAction(null, 'BOSS DEFEATED', calloutPriority('BOSS DEFEATED', 3), 0).show!;
    expect(calloutAction(boss, 'x3 COMBO', calloutPriority('x3 COMBO', 2), 0.5).show).toBe(boss);
    expect(calloutAction(boss, 'x3 COMBO', calloutPriority('x3 COMBO', 2), 0.5).replay).toBe(false);
    const late = calloutAction(boss, 'x3 COMBO', calloutPriority('x3 COMBO', 2), CALLOUT_HOLD_S + 1);
    expect(late.show!.text).toBe('x3 COMBO');
    expect(calloutPriority('PHASE 2', 1)).toBeGreaterThan(calloutPriority('DOUBLE KILL', 3));
    expect(calloutPriority('BOSS DEFEATED', 1)).toBeGreaterThan(calloutPriority('PHASE 2', 1));
  });
  it('the spread ring never draws wider than RING_MAX_PX', () => {
    expect(coneRadiusPx(25, 70, 900, 60)).toBe(RING_MAX_PX);
    expect(coneRadiusPx(2, 70, 900)).toBeLessThan(RING_MAX_PX);
    expect(RING_MAX_PX * 2).toBeLessThanOrEqual(90);
  });
});

describe('the boss goes by the run\'s boss name', () => {
  it('kill feed and phase toast use it', async () => {
    const { killLine, toastFor } = await import('../../src/game/hudmodel');
    expect(killLine('boss', undefined, 'The Lamplighter').text).toBe('LAMPLIGHTER');
    expect(killLine('boss').text).toBe('WARDEN');
    expect(toastFor({ t: 'phase', value: 2 } as never, 'The Foundry Mind')!.text).toBe('FOUNDRY MIND · PHASE 2');
  });
});

describe('budget panel rows say what the words became, tersely', () => {
  it('one to three caps words from the row\'s readback', () => {
    expect(terseResult('CAT SHOT · LANDS · CHASES · MARK')).toBe('CAT SHOT');
    expect(terseResult('BASE GUN · SHOTGUN')).toBe('SHOTGUN');
    expect(terseResult('HOMING')).toBe('HOMING');
    expect(terseResult('RELOAD 1.2 S → 0.75 S')).toBe('RELOAD 0.75 S');
    expect(terseResult('DUCK-SHAPED GUN (guess)')).toBe('DUCK-SHAPED GUN');
  });

  it('every row of a typed gun has one, and none is a sentence', async () => {
    const t = 'homing duck cannon';
    const r = await interpret(t, undefined, {});
    const p = budgetPanel(r, t, null, arm(r.recipe))!;
    for (const it of p.items) {
      expect(it.said.split(' ').length).toBeLessThanOrEqual(3);
      expect(it.said).toBe(it.said.toUpperCase());
      expect(it.said).not.toMatch(/[.;]/);
    }
    expect(p.items.map((x) => x.said)).toEqual(expect.arrayContaining(['HOMING']));
  });
});

describe('a change at a stat limit', () => {
  it('never says CAPPED: a clipped ask says MAX, one that moved nothing says what it gave or that it is at its limit', async () => {
    for (const [g, edit] of [['minigun', 'fires 100 times a second'], ['pistol', 'more damage'], ['smg', 'magazine of 900'], ['bolt action sniper', 'fire rate 40']] as const) {
      const base = await interpret(g, undefined, {});
      const armed = arm(base.recipe);
      const e = await interpret(edit, base.recipe, {});
      const p = budgetPanel(e, edit, armed, arm(e.recipe));
      if (!p) continue;
      expect(JSON.stringify(p), `${g} + ${edit}`).not.toMatch(/CAPPED|NO CHANGE AS FITTED/);
    }
  });
});
