// The map cards' faces (risk and key numbers that fit a narrow card), the cache's reveal, and the budget
// panel's per-idea costs.
import { describe, expect, it } from 'vitest';
import { NODE_FACE_CHARS, cacheReveal, countUp, fitLine, mapView, nodeFace } from '../../src/game/screenmodel';
import { challengeBrief } from '../../src/game/screens';
import { budgetPanel } from '../../src/game/hudmodel';
import { arm } from '../../src/game/arm';
import { interpret } from '../../src/interpret/index';
import { nodeRisk, startRun, type ActNumber, type NodeType } from '../../src/game/progress/index';

const TYPES: NodeType[] = ['fight', 'elite', 'challenge', 'cache', 'workshop', 'rest', 'event'];

describe('map card face', () => {
  it('every line fits the narrowest card, for every node type, act and scrap multiplier', () => {
    for (const type of TYPES) {
      for (const act of [1, 2, 3] as ActNumber[]) {
        for (const scrapMul of [0.5, 1, 2.5, 4]) {
          const blurb = nodeRisk({ type, objective: type === 'challenge' ? 'carrier' : undefined }, act, { scrapMul, restHeal: 3 });
          const f = nodeFace(type, 2, blurb, type === 'fight' || type === 'elite' || type === 'challenge' ? 24 : null);
          expect(f.lines.length).toBeGreaterThan(0);
          for (const l of f.lines) expect(l.length).toBeLessThanOrEqual(NODE_FACE_CHARS);
          expect(f.riskText.length).toBeLessThanOrEqual(NODE_FACE_CHARS);
        }
      }
    }
  });
  it('reads its numbers from the risk line: scrap, the perk and the waves', () => {
    const f = nodeFace('elite', 2, 'Elite: mini-boss · a wild change + ~22 scrap', 3);
    expect(f.lines).toEqual(['3 waves', 'wild change', '~22 scrap']);
    expect(f.risk).toBe('high');
    expect(nodeFace('fight', 2, 'Fight: a change + ~14 scrap', 2).lines).toEqual(['2 waves', 'change', '~14 scrap']);
    expect(nodeFace('challenge', 2, 'Challenge: No damage taken · +9 scrap if won', 1).lines).toEqual(['1 wave', '+9 if won']);
    expect(nodeFace('cache', 2, 'Cache: no fight · 30–45 scrap, maybe a perk', null).lines).toEqual(['30–45 scrap', 'maybe perk']);
    expect(nodeFace('rest', 2, 'Rest: no fight · heal 2 health or +1 max health', null).lines[0]).toBe('+2 health');
  });
  it('rates risk: elites high, the first step low, harder modifiers up one, helpful ones down one; no fight is safe', () => {
    const b = 'Fight: a room of enemies · perk + ~14 scrap';
    expect(nodeFace('fight', 0, b, 6).risk).toBe('low');
    expect(nodeFace('fight', 2, b, 9).risk).toBe('med');
    expect(nodeFace('fight', 2, b, 9, ['harder']).risk).toBe('high');
    expect(nodeFace('fight', 2, b, 9, ['easier']).risk).toBe('low');
    expect(nodeFace('fight', 2, b, 9, ['easier', 'mixed']).risk).toBe('med');
    expect(nodeFace('elite', 3, b, 9, ['harder']).risk).toBe('high');
    for (const t of ['cache', 'workshop', 'rest', 'event'] as const) expect(nodeFace(t, 2, '', null).risk).toBe('safe');
  });
  it('fitLine never returns more than its width', () => {
    expect(fitLine('short')).toBe('short');
    expect(fitLine('a much longer line than fits', 8).length).toBeLessThanOrEqual(8);
    expect(fitLine('abcdefghijkl', 8)).toBe('abcdefg…');
    expect(fitLine('a much longer line than fits', 8).endsWith('…')).toBe(true);
  });
  it('the map gives every stop a face, and its fights a foe count', () => {
    for (const seed of [1, 2, 3, 7]) {
      const v = mapView(startRun({ seed }));
      for (const row of v.steps) {
        for (const n of row) {
          expect(n.face).toBeDefined();
          if (n.type === 'fight' || n.type === 'elite' || n.type === 'challenge') expect(n.face!.lines[0]).toMatch(/^\d+ waves?$/);
        }
      }
    }
  });
  it('a challenge card keeps its objective', () => {
    expect(challengeBrief('Challenge: Intercept the carrier · +9 scrap if done')).toBe('Intercept the carrier');
    expect(challengeBrief('Challenge: KILL THE CARRIER · 25 S · +12 scrap if won')).toBe('KILL THE CARRIER · 25 S');
  });
});

describe('cache reveal', () => {
  it('names the perk inside by rarity and says what comes next', () => {
    const r = cacheReveal({ scrap: 37.4, perk: 'rare' });
    expect(r.scrap).toBe(37);
    expect(r.perk?.label).toBe('RARE+ PERK');
    expect(r.button).toMatch(/perk/i);
    expect(r.note).toMatch(/1 of 3/);
    const none = cacheReveal({ scrap: 30, perk: null });
    expect(none.perk).toBeNull();
    expect(none.button).toBe('Map');
  });
  it('counts the scrap up from 0 to all of it, never past it', () => {
    expect(countUp(40, 0)).toBe(0);
    expect(countUp(40, 1)).toBe(40);
    expect(countUp(40, 2)).toBe(40);
    let last = 0;
    for (let t = 0; t <= 1; t += 0.05) { const n = countUp(40, t); expect(n).toBeGreaterThanOrEqual(last); last = n; }
  });
});

describe('budget panel costs per idea', () => {
  it('puts each typed idea\'s cost after its words, the same as its row', async () => {
    const t = 'a shotgun that fires bees';
    const r = await interpret(t, undefined, {});
    const p = budgetPanel(r, t, null, arm(r.recipe))!;
    const priced = p.sentence.filter((s) => s.cost !== undefined);
    expect(priced.length).toBeGreaterThan(0);
    for (const s of priced) {
      const row = p.items.find((it) => it.words.replace(/ \(base\)$/, '').toLowerCase() === s.text.toLowerCase());
      expect(row?.cost).toBe(s.cost);
    }
    // Shares are of the whole budget.
    for (const it of p.items) { expect(it.share).toBeGreaterThanOrEqual(0); expect(it.share).toBeLessThanOrEqual(1); }
    expect(p.items.reduce((a, it) => a + it.share, 0)).toBeLessThanOrEqual(1.0001 + p.items.filter((i) => i.cost.startsWith('−')).length);
  });
});
