// The run-end "Unlocked" box fits however much a run opened: a few lines, a few chips, the rest counted.

import { describe, expect, it } from 'vitest';
import { NEWS_LINES, NEWS_UNLOCKS, runNews } from '../../src/game/screenmodel';

describe('runNews', () => {
  it('a big first run: levels crossed in one line, unlocks as chips, the rest counted', () => {
    const v = {
      levelUps: [2, 3, 4, 5, 6].map((level) => ({ level, unlocks: [`Thing ${level}a`, `Thing ${level}b`] })),
      challenges: ['First Blood', 'Sharpshooter', 'Untouched', 'Speed Demon'].map((name, i) => ({ name, xp: 50, reward: i === 0 ? 'Gold skin' : null })),
      newTier: 'TIER 2 · HARD', dailyRank: null,
    };
    const n = runNews(v);
    expect(n.lines[0]).toBe('LEVEL 2 → 6');
    expect(n.lines.length).toBeLessThanOrEqual(NEWS_LINES);
    expect(n.unlocks.length).toBeLessThanOrEqual(NEWS_UNLOCKS);
    // Everything is either shown or counted.
    expect(n.lines.length + n.unlocks.length + n.more).toBe(1 + 1 + 4 + 11);
  });

  it('a small run shows all of it', () => {
    const n = runNews({ levelUps: [{ level: 2, unlocks: ['Chip slot'] }], challenges: [], newTier: null, dailyRank: null });
    expect(n).toEqual({ lines: ['LEVEL 2'], unlocks: ['Chip slot'], more: 0 });
  });
});
