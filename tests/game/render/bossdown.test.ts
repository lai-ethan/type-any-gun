import { describe, expect, it } from 'vitest';
import { BOSS_SLOW_S, BOSS_SLOW_SCALE, bossSlowScale } from '../../../src/game/render/feel';
import { bossStateLine } from '../../../src/game/hud';

describe('boss presentation', () => {
  it('the boss death slows the effects, holds, then eases back to full speed', () => {
    expect(bossSlowScale(0)).toBe(1);
    expect(bossSlowScale(BOSS_SLOW_S)).toBeCloseTo(BOSS_SLOW_SCALE);
    expect(bossSlowScale(BOSS_SLOW_S * 0.6)).toBeCloseTo(BOSS_SLOW_SCALE);
    const a = bossSlowScale(BOSS_SLOW_S * 0.3), b = bossSlowScale(BOSS_SLOW_S * 0.1);
    expect(a).toBeGreaterThan(BOSS_SLOW_SCALE);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(1);
  });
  it('the top-left line shows the boss state, never adds still to come', () => {
    expect(bossStateLine(2, 0.634)).toBe('BOSS · PHASE 2/3 · 64%');
    expect(bossStateLine(1, 1)).toBe('BOSS · PHASE 1/3 · 100%');
    expect(bossStateLine(3, 0)).toBe('BOSS DOWN');
    expect(bossStateLine(0, 0.5)).toContain('PHASE 1/3');
  });
});
