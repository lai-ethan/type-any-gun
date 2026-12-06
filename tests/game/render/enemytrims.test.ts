import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AFFIX_IDS } from '../../../src/game/progress/acts';
import { AFFIX_COLORS, GOLD_MAT, TRIM_RANKS, animateTrims, dressTrims } from '../../../src/game/render/enemytrims';
import { ENEMY_STATS, HEAD_ZONES } from '../../../src/sim/enemies';

const KINDS = (Object.keys(ENEMY_STATS) as (keyof typeof ENEMY_STATS)[]).filter((k) => k !== 'boss');

function dress(kind: keyof typeof ENEMY_STATS, rank?: 'elite' | 'miniboss', affix?: (typeof AFFIX_IDS)[number]) {
  const root = new THREE.Group();
  const P = new THREE.Group();
  root.add(P);
  const hz = HEAD_ZONES[kind as keyof typeof HEAD_ZONES];
  const head = new THREE.Group();
  head.position.set(0, hz.up, hz.fwd);
  P.add(head);
  const R = ENEMY_STATS[kind].radius;
  const tr = dressTrims(P, root, head, R, Math.max(R, hz.up + hz.r), rank, affix);
  let gold = 0;
  root.traverse((o) => { if ((o as THREE.Mesh).material === GOLD_MAT) gold++; });
  return { tr, gold, root };
}

describe('rank trims', () => {
  it('cover every enemy kind', () => {
    expect(KINDS.length).toBeGreaterThanOrEqual(10);
  });

  for (const kind of KINDS) {
    it(`${kind}: nothing plain, a gold crest as elite, a crown and floor ring as mini-boss`, () => {
      const plain = dress(kind);
      expect(plain.gold).toBe(0);
      expect(plain.tr.aura).toBeNull();
      const elite = dress(kind, 'elite');
      expect(elite.gold).toBeGreaterThanOrEqual(5);
      expect(elite.tr.aura).toBeNull();
      const mini = dress(kind, 'miniboss');
      expect(mini.gold).toBeGreaterThan(elite.gold);
      expect(mini.tr.aura).not.toBeNull();
      expect(mini.tr.aura!.parent).toBe(mini.root);
    });
  }

  it('dresses every rank the game has', () => {
    expect(TRIM_RANKS).toEqual(['elite', 'miniboss']);
  });
});

describe('affix markers', () => {
  it('every affix has its own colour and marker', () => {
    const colours = new Set<number>();
    for (const a of AFFIX_IDS) {
      expect(AFFIX_COLORS[a]).toBeTypeOf('number');
      colours.add(AFFIX_COLORS[a]);
      const { tr } = dress('chaser', 'elite', a);
      expect(tr.icon, a).not.toBeNull();
      expect(tr.icon!.children.length).toBeGreaterThan(0);
    }
    expect(colours.size).toBe(AFFIX_IDS.length);
  });

  it('animates without allocating children, keeps the floor ring on the floor, shows the ward bubble only when warded', () => {
    const { tr, root } = dress('shield', 'miniboss', 'volatile');
    let n = 0;
    root.traverse(() => n++);
    animateTrims(tr, 1.3, 0.2, 0.4, false, -1.1);
    expect(tr.bubble.visible).toBe(false);
    expect(tr.aura!.position.y).toBeCloseTo(-1.05, 5);
    animateTrims(tr, 1.4, 0.2, 0.1, true, -1.1);
    expect(tr.bubble.visible).toBe(true);
    let m = 0;
    root.traverse(() => m++);
    expect(m).toBe(n);
  });
});
