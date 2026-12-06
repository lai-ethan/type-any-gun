import { describe, expect, it } from 'vitest';
import { BOSS_THEME, THEMES, contrastRatio, enemyOutline } from '../../../src/game/render/theme';

describe('enemy outline against every room', () => {
  it('stands out at least 3:1 against the floor, fog and horizon of every theme', () => {
    for (const t of [...THEMES, BOSS_THEME]) {
      const o = enemyOutline(t);
      for (const bg of [t.floor, t.fog, t.skyHorizon]) {
        expect(contrastRatio(o, bg), t.name).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('contrast ratio is symmetric, 1 for equal colours, 21 for black on white', () => {
    expect(contrastRatio(0x123456, 0x123456)).toBeCloseTo(1);
    expect(contrastRatio(0, 0xffffff)).toBeCloseTo(21);
    expect(contrastRatio(0xff0000, 0x00ff00)).toBeCloseTo(contrastRatio(0x00ff00, 0xff0000));
  });
});
