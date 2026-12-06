import { describe, expect, it } from 'vitest';
import { mapLinks } from '../../src/game/screens';
import type { MapNodeView } from '../../src/game/screenmodel';

const node = (id: string, step: number, state: MapNodeView['state'], next: string[]): MapNodeView =>
  ({ id, step, lane: 0, type: 'fight', label: id, glyph: 'x', blurb: '', state, next, mods: [] });

describe('act map roads', () => {
  it('connects each stop to its next ones, the last step to the boss, and marks the walked and open roads', () => {
    const steps = [
      [node('a', 0, 'done', ['b', 'c'])],
      [node('b', 1, 'choice', ['d']), node('c', 1, 'choice', ['d'])],
      [node('d', 2, 'open', [])],
    ];
    const links = mapLinks({ steps, boss: { name: 'W', title: '', next: false } });
    expect(links).toEqual([
      { from: 'a', to: 'b', kind: 'open' }, { from: 'a', to: 'c', kind: 'open' },
      { from: 'b', to: 'd', kind: 'ahead' }, { from: 'c', to: 'd', kind: 'ahead' },
      { from: 'd', to: 'boss', kind: 'ahead' },
    ]);
  });
  it('roads to or from a closed stop are closed', () => {
    const steps = [[node('a', 0, 'done', ['b', 'c'])], [node('b', 1, 'done', []), node('c', 1, 'closed', [])]];
    const kinds = mapLinks({ steps, boss: { name: 'W', title: '', next: true } }).map((l) => `${l.from}${l.to}:${l.kind}`);
    expect(kinds).toEqual(['ab:walked', 'ac:closed', 'bboss:open', 'cboss:closed']);
  });
});
