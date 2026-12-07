// The perk screen's YOUR GUN box leads with what the change did (the change rows), then the word rows; the HUD's
// own panel keeps its order. The panel's title says what its bar measures ("UPGRADE ROOM · LOW").

import { describe, expect, it } from 'vitest';

interface Node { className: string; textContent: string; children: Node[]; style: Record<string, string>; title: string;
  append(...n: Node[]): void; appendChild(n: Node): Node }
function node(tag: string): Node {
  const n: Node = { className: '', textContent: '', children: [], style: {}, title: '',
    append: (...c: Node[]) => { n.children.push(...c); }, appendChild: (c: Node) => { n.children.push(c); return c; } };
  void tag;
  return n;
}
(globalThis as { document?: unknown }).document ??= { createElement: node, createTextNode: (t: string) => ({ ...node('#text'), textContent: t }) };

const PANEL = {
  room: 'LOW' as const, segments: [], sentence: [], unknown: [], later: [], notes: [], tuning: 0, total: 100, spent: 100,
  items: [{ words: 'pistol (base)', cost: '+60', share: 0.6, kind: 'damage' as const, became: 'BASE GUN', base: true, said: 'BASE' }],
  diff: [{ label: 'damage', from: '12', to: '15', better: true }], trade: '',
};

describe('the YOUR GUN box', () => {
  it('the perk screen shows the change rows right under the title, before the word rows', async () => {
    const { budgetNodes } = await import('../../src/game/hud');
    const classes = (ns: Node[]) => ns.map((n) => n.className);
    const draft = classes(budgetNodes(PANEL as never, 4, true) as unknown as Node[]);
    expect(draft.indexOf('hud-budget-diff')).toBe(1);
    expect(draft.indexOf('hud-budget-diff')).toBeLessThan(draft.indexOf('hud-budget-items'));
    const hud = classes(budgetNodes(PANEL as never, 4) as unknown as Node[]);
    expect(hud.indexOf('hud-budget-diff')).toBeGreaterThan(hud.indexOf('hud-budget-items'));
  });

  it('the title and its word read "UPGRADE ROOM · LOW"', async () => {
    const { budgetNodes } = await import('../../src/game/hud');
    const head = (budgetNodes(PANEL as never) as unknown as Node[])[0]!;
    expect(head.children.slice(0, 2).map((c) => c.textContent).join(' ')).toBe('UPGRADE ROOM · LOW');
  });
});
