import { describe, expect, it } from 'vitest';
import { BOSS_THEME, boxFaceUV, layoutSeed, roomTheme, seeded, THEMES, wallSpots } from '../../../src/game/render/theme';

describe('roomTheme', () => {
  it('gives the range its own palette and never repeats one in neighbouring rooms', () => {
    expect(roomTheme(0)).toBe(THEMES[0]);
    for (let r = 1; r < 30; r++) {
      expect(roomTheme(r)).not.toBe(THEMES[0]);
      expect(roomTheme(r).name).not.toBe(roomTheme(r + 1).name);
    }
  });

  it('uses the boss palette for boss rooms and survives bad input', () => {
    expect(roomTheme(8, true)).toBe(BOSS_THEME);
    expect(roomTheme(Number.NaN)).toBe(THEMES[0]);
    expect(roomTheme(-3)).toBe(THEMES[0]);
  });
});

describe('seeded', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = seeded(42), b = seeded(42), c = seeded(43);
    const xs = Array.from({ length: 50 }, () => a());
    expect(xs).toEqual(Array.from({ length: 50 }, () => b()));
    expect(xs).not.toEqual(Array.from({ length: 50 }, () => c()));
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
    expect(layoutSeed('pillars', 3)).toBe(layoutSeed('pillars', 3));
    expect(layoutSeed('pillars', 3)).not.toBe(layoutSeed('pillars', 4));
  });
});

describe('boxFaceUV', () => {
  it('maps each face by the two axes across it, in tiles', () => {
    expect(boxFaceUV([1, 0, 0], [5, 2, 4], 2)).toEqual([2, 1]);
    expect(boxFaceUV([0, -1, 0], [5, 2, 4], 2)).toEqual([2.5, 2]);
    expect(boxFaceUV([0, 0, 1], [5, 2, 4], 2)).toEqual([2.5, 1]);
  });
});

describe('wallSpots', () => {
  const small = { min: [-15, 0, -15] as [number, number, number], max: [15, 20, 15] as [number, number, number] };
  const big = { min: [-30, 0, -30] as [number, number, number], max: [30, 20, 30] as [number, number, number] };

  it('follows the bounds it is given and stays inside them', () => {
    const a = wallSpots(small, [], 5, 0.5, 1);
    const b = wallSpots(big, [], 5, 0.5, 1);
    expect(b.length).toBeGreaterThan(a.length);
    for (const [x, z] of b) {
      expect(Math.abs(x)).toBeLessThanOrEqual(29.5);
      expect(Math.abs(z)).toBeLessThanOrEqual(29.5);
    }
  });

  it('skips spots next to solids', () => {
    const wall = { min: [-15, 0, -15] as [number, number, number], max: [15, 3, -13] as [number, number, number] };
    const spots = wallSpots(small, [wall], 5, 0.5, 1);
    expect(spots.some(([, z]) => z < -13)).toBe(false);
  });
});
