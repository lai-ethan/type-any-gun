import { describe, expect, it } from 'vitest';
import { BOARD_SIZE, DAILY_TWISTS, compareEntries, dailySeed, dailySpec, insertScore, isDateString, pruneBoards, type BoardEntry } from '../../../src/game/progress/daily';

const E = (score: number, over: Partial<BoardEntry> = {}): BoardEntry => ({ score, depth: 12, fightS: 100, gun: 'g', order: score, ...over });

describe('daily seed', () => {
  it('same date, same seed and twist; different dates differ', () => {
    expect(dailySeed('2026-12-05')).toBe(dailySeed('2026-12-05'));
    expect(dailySpec('2026-12-05')).toEqual(dailySpec('2026-12-05'));
    const seeds = new Set<number>();
    const twists = new Set<string>();
    for (let d = 1; d <= 31; d++) {
      const date = `2026-12-${String(d).padStart(2, '0')}`;
      seeds.add(dailySeed(date));
      twists.add(dailySpec(date).twist.id);
    }
    expect(seeds.size).toBe(31);
    expect(twists.size).toBeGreaterThanOrEqual(Math.min(4, DAILY_TWISTS.length));
  });

  it('validates dates, leap years included', () => {
    expect(isDateString('2028-02-29')).toBe(true);
    expect(isDateString('2026-02-29')).toBe(false);
    expect(isDateString('2000-02-29')).toBe(true);
    expect(isDateString('1900-02-29')).toBe(false);
    expect(isDateString('2026-13-01')).toBe(false);
    expect(isDateString('2026-1-01')).toBe(false);
    expect(() => dailySeed('today')).toThrow();
  });
});

describe('local board', () => {
  it('keeps the top ten by score, depth, speed, then the earlier run', () => {
    let board: BoardEntry[] = [];
    for (let i = 0; i < 15; i++) board = insertScore(board, E(i * 100)).board;
    expect(board.length).toBe(BOARD_SIZE);
    expect(board.map((e) => e.score)).toEqual([1400, 1300, 1200, 1100, 1000, 900, 800, 700, 600, 500]);
    expect(insertScore(board, E(100)).rank).toBeNull();
    expect(insertScore(board, E(1350)).rank).toBe(2);
    const tie = [E(500, { depth: 20, order: 1 }), E(500, { depth: 30, order: 2 }), E(500, { depth: 30, fightS: 50, order: 3 }), E(500, { depth: 30, fightS: 50, order: 0 })];
    expect([...tie].sort(compareEntries).map((e) => e.order)).toEqual([0, 3, 2, 1]);
  });

  it('prunes old dates and junk keys', () => {
    const boards: Record<string, BoardEntry[]> = { junk: [E(1)] };
    for (let d = 1; d <= 30; d++) boards[`2026-11-${String(d).padStart(2, '0')}`] = [E(d)];
    for (let d = 1; d <= 10; d++) boards[`2026-10-${String(d).padStart(2, '0')}`] = [E(d)];
    const p = pruneBoards(boards);
    expect(Object.keys(p).length).toBe(30);
    expect(p['junk']).toBeUndefined();
    expect(p['2026-11-30']).toBeDefined();
    expect(p['2026-11-01']).toBeDefined();
    expect(p['2026-10-10']).toBeUndefined();
    // With today: the last 30 calendar days only.
    const q = pruneBoards(boards, 30, '2026-12-05');
    expect(Object.keys(q).sort()[0]).toBe('2026-11-06');
  });
});
