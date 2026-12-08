import { describe as group, expect, it } from 'vitest';
import {
  CARD_H, CARD_MAX_PROMPTS, CARD_PANEL_H, CARD_PANEL_TOP, CARD_W, cardLines, cardParts, formatScore, formatTime, layoutCard, scoreLine,
  type CardBox, type Measure,
} from '../../src/game/card';
import { emptyScoreParts, type RunState } from '../../src/game/run';
import { statLine } from '../../src/recipe/statline';
import { STARTER, normalize } from '../../src/recipe/schema';

function state(over: Partial<RunState> = {}): RunState {
  const recipe = normalize({ ...STARTER, look: { ...STARTER.look, name: 'Shotgun of Shotguns' } });
  return { phase: 'dead', room: 5, act: 2, step: 2, kind: 'fight', objective: null, prompts: ['shotgun that fires smaller shotguns', 'it also bounces', 'bigger bullets'], recipe, kills: 42, startedAt: 1_000, fightS: 187, seed: 3,
    score: 0, scoreParts: emptyScoreParts(), combo: 0, comboS: 0, bestCombo: 0, modifiers: [], boss: null, ...over };
}

group('cardLines', () => {
  it('has the gun name, every prompt in order, the description, the room, kills and m:ss of fight time', () => {
    const s = state();
    const lines = cardLines(s);
    expect(lines[0]).toBe('Shotgun of Shotguns');
    const i = lines.indexOf('“shotgun that fires smaller shotguns”');
    expect(i).toBeGreaterThan(0);
    expect(lines.slice(i, i + 3)).toEqual(['“shotgun that fires smaller shotguns”', '+ it also bounces', '+ bigger bullets']);
    expect(lines).toContain(statLine(s.recipe, 110));
    const stats = lines.find((l) => l.includes('ACT II · ROOM 3'));
    expect(stats).toBeDefined();
    expect(stats).toContain('42 KILLS');
    expect(stats).toContain('3:07');
    // Fight time only: the wall-clock start of the run plays no part.
    expect(cardLines(state({ startedAt: 0, fightS: 59.9 })).find((l) => l.includes('ACT II'))).toContain('0:59');
  });

  it('cuts long prompt lists to the first and the last four, with a "+N more" line', () => {
    const prompts = ['first gun', ...Array.from({ length: 9 }, (_, k) => `change ${k + 1}`)];
    const lines = cardLines(state({ prompts }));
    const i = lines.indexOf('“first gun”');
    expect(lines.slice(i, i + 6)).toEqual(['“first gun”', '+5 more', '+ change 6', '+ change 7', '+ change 8', '+ change 9']);
    expect(lines.some((l) => l === '+ change 5')).toBe(false);
    // At the limit nothing is cut.
    const five = prompts.slice(0, CARD_MAX_PROMPTS);
    const all = cardLines(state({ prompts: five }));
    expect(all.filter((l) => l.startsWith('+')).length).toBe(CARD_MAX_PROMPTS - 1);
    expect(all.some((l) => l.endsWith('more'))).toBe(false);
    // One over the limit: a "+1 more" line would hide only one, so all six show.
    const six = cardLines(state({ prompts: prompts.slice(0, CARD_MAX_PROMPTS + 1) }));
    expect(six.filter((l) => l.startsWith('+ ')).length).toBe(CARD_MAX_PROMPTS);
    expect(six.some((l) => l.endsWith('more'))).toBe(false);
    const seven = cardLines(state({ prompts: prompts.slice(0, CARD_MAX_PROMPTS + 2) }));
    expect(seven).toContain('+2 more');
  });

  it('says where the run ended (the boss, a victory), 1 kill in the singular, and a run with no prompt yet', () => {
    expect(cardLines(state({ act: 1, step: 5, kind: 'boss', kills: 1 })).find((l) => l.includes('ACT I '))).toMatch(/ACT I · BOSS.*1 KILL\b/);
    expect(cardLines(state({ phase: 'won', act: 3, step: 5 })).some((l) => l.startsWith('VICTORY'))).toBe(true);
    const lines = cardLines(state({ prompts: [], act: 1, step: 0, kills: 0 }));
    expect(lines[0]).toBe('Shotgun of Shotguns');
    expect(lines.find((l) => l.includes('ACT I · ROOM 1'))).toContain('0 KILLS');
  });

  it('shows the score and the best combo under the stats', () => {
    const lines = cardLines(state({ score: 123456, bestCombo: 9 }));
    const i = lines.findIndex((l) => l.includes('ACT II · ROOM 3'));
    expect(lines[i + 1]).toBe('SCORE 123,456 · COMBO ×9');
    // No chain yet: only the score.
    expect(cardLines(state({ score: 900, bestCombo: 1 }))).toContain('SCORE 900');
    expect(formatScore(0)).toBe('0');
    expect(formatScore(1000)).toBe('1,000');
    expect(formatScore(-5)).toBe('0');
    expect(scoreLine(42, 0)).toBe('SCORE 42');
    const boxes = layoutCard(cardParts(state({ score: 9_999_999, bestCombo: 21 })), mono);
    const score = boxes.find((b) => b.role === 'score')!;
    const stats = boxes.find((b) => b.role === 'stats')!;
    expect(score.text).toBe('SCORE 9,999,999 · COMBO ×21');
    expect(score.top).toBeGreaterThanOrEqual(stats.top + stats.lineH);
    checkLayout(boxes);
  });

  it('formats time as m:ss, never negative', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(59_999)).toBe('0:59');
    expect(formatTime(60_000)).toBe('1:00');
    expect(formatTime(3_725_000)).toBe('62:05');
    expect(formatTime(-5)).toBe('0:00');
  });
});

/** A monospace stand-in for canvas measureText: 0.6 em a character (bold a little wider). */
const mono: Measure = (t, px, bold) => Array.from(t).length * px * (bold ? 0.62 : 0.6);

function checkLayout(boxes: CardBox[]): void {
  const text = boxes.filter((b) => b.role !== 'stats' && b.role !== 'score' && b.role !== 'footer');
  // The stats and score lines sit inside the panel.
  for (const b of boxes.filter((x) => x.role === 'stats' || x.role === 'score')) {
    expect(b.top, b.text).toBeGreaterThanOrEqual(CARD_PANEL_TOP);
    expect(b.top + b.lineH, b.text).toBeLessThanOrEqual(CARD_PANEL_TOP + CARD_PANEL_H);
  }
  for (const b of boxes) {
    expect(b.top, b.text).toBeGreaterThanOrEqual(0);
    expect(b.top + b.lineH, b.text).toBeLessThanOrEqual(CARD_H);
    expect(b.x + mono(b.text, b.size, b.bold), b.text).toBeLessThanOrEqual(CARD_W - 40);
  }
  // Text above the panel ends before it, and no two lines overlap.
  for (const b of text) expect(b.top + b.lineH, b.text).toBeLessThanOrEqual(CARD_PANEL_TOP);
  const sorted = [...boxes].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.top).toBeGreaterThanOrEqual(sorted[i - 1]!.top + sorted[i - 1]!.lineH - 1e-9);
}

group('layoutCard', () => {
  it('worst case (40-character name, 300-character prompts, cut list, long description) stays clear of the panel', () => {
    const long = (w: string) => Array.from({ length: 60 }, () => w).join(' ').slice(0, 300);
    const prompts = [long('first'), ...Array.from({ length: 9 }, (_, k) => long(`change${k}`))];
    const recipe = normalize({ ...STARTER, look: { ...STARTER.look, name: 'W'.repeat(18) + ' ' + 'W'.repeat(21) } });
    const p = cardParts(state({ prompts, recipe, room: 88, kills: 99999, fightS: 9_999 }));
    const boxes = layoutCard({ ...p, description: long('describe').slice(0, 140) }, mono);
    checkLayout(boxes);
    expect(boxes.filter((b) => b.role === 'change')).toHaveLength(8); // four changes, two lines each
    expect(boxes.some((b) => b.role === 'more')).toBe(true);
  });

  it('a long gun name shrinks onto one line, then two, before it is ever cut', () => {
    const name = 'A Shotgun That Fires Smaller Shotguns';
    const p = cardParts(state({ recipe: normalize({ ...STARTER, look: { ...STARTER.look, name } }) }));
    const names = layoutCard(p, mono).filter((b) => b.role === 'name');
    expect(names.map((b) => b.text).join(' ')).toBe(name);
    expect(names[0]!.size).toBeLessThan(64);
    // A name too wide for one line at the smallest one-line size goes to two lines, whole.
    const wide = 'WWWWWWWWWWWWWWWWWWWW WWWWWWWWWWWWWWWWWWW';
    const two = layoutCard(cardParts(state({ recipe: normalize({ ...STARTER, look: { ...STARTER.look, name: wide } }) })), mono).filter((b) => b.role === 'name');
    expect(two).toHaveLength(2);
    expect(two.map((b) => b.text).join(' ')).toBe(wide);
  });

  it('typical prompts are shown whole: a change wraps to a second line rather than being cut', () => {
    const change = 'it also bounces off walls and splits into three smaller freezing bullets when it hits anything at all';
    const p = cardParts(state({ prompts: ['freezing bouncy minigun', change] }));
    const boxes = layoutCard(p, mono);
    checkLayout(boxes);
    const lines = boxes.filter((b) => b.role === 'change');
    expect(lines).toHaveLength(2);
    expect(lines.map((b) => b.text).join(' ')).toBe(`+ ${change}`);
    expect(boxes.some((b) => b.text.includes('…'))).toBe(false);
    expect(boxes.find((b) => b.role === 'first')!.size).toBe(30); // nothing shrinks when it fits
  });
});

group('the card shows the gun, not just its name (round-3)', () => {
  it('gunFacts gives damage, fire rate, magazine and reload', async () => {
    const { gunFacts } = await import('../../src/game/card');
    const f = gunFacts(STARTER);
    expect(f[0]).toMatch(/DAMAGE/);
    expect(f[1]).toMatch(/SHOTS\/S/);
    expect(f.join(' ')).toMatch(/AMMO .* RELOAD/);
  });
});
