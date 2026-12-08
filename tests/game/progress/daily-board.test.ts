// The Daily tab's local scoreboard: the player's own daily results for the last
// 30 days, today's attempts ranked, the personal best and yesterday's best as
// targets. No server, no clock: the date comes from the caller.

import { describe, expect, it } from 'vitest';
import { applyRun } from '../../../src/game/progress/career';
import { DAILY_EMPTY, dailyBoard, dailyMetaLine, dayNumber, prevDate, type BoardEntry } from '../../../src/game/progress/daily';
import { freshSave, loadSave, memoryStore, writeSave } from '../../../src/game/progress/save';
import { emptySummary, type RunSummary } from '../../../src/game/progress/summary';

const E = (score: number, over: Partial<BoardEntry> = {}): BoardEntry => ({ score, depth: 23, fightS: 245, gun: 'Hailstorm', order: score, ...over });

describe('daily dates', () => {
  it('prevDate crosses months, years and leap days; dayNumber counts days', () => {
    expect(prevDate('2026-12-06')).toBe('2026-12-05');
    expect(prevDate('2026-03-01')).toBe('2026-02-28');
    expect(prevDate('2028-03-01')).toBe('2028-02-29');
    expect(prevDate('2027-01-01')).toBe('2026-12-31');
    expect(dayNumber('1970-01-01')).toBe(0);
    expect(dayNumber('2026-12-06') - dayNumber('2026-11-06')).toBe(30);
  });
});

describe('daily board', () => {
  it('ranks today\'s attempts and names the time, act and gun of each', () => {
    const v = dailyBoard({ '2026-12-06': [E(900, { gun: 'B' }), E(1500, { depth: 31, fightS: 61 }), E(300, { depth: 12 })] }, '2026-12-06');
    expect(v.today.map((l) => l.score)).toEqual([1500, 900, 300]);
    expect(v.today[0]).toEqual({ rank: 1, score: 1500, time: '1:01', act: 3, depth: 31, gun: 'Hailstorm' });
    expect(v.today[2]!.act).toBe(1);
  });

  it('personal best over the last 30 days and yesterday\'s best are the targets; the next one above today is named', () => {
    const boards = {
      '2026-12-06': [E(800)], '2026-12-05': [E(1200), E(600)], '2026-11-20': [E(3000)], '2026-10-01': [E(9999)],
    };
    const v = dailyBoard(boards, '2026-12-06');
    expect(v.yesterdayBest).toMatchObject({ date: '2026-12-05', score: 1200 });
    expect(v.personalBest).toMatchObject({ date: '2026-11-20', score: 3000 });
    expect(v.daysPlayed).toBe(3);
    expect(v.target).toEqual({ label: 'Yesterday\'s best', score: 1200 });
    const lead = dailyBoard({ ...boards, '2026-12-06': [E(5000)] }, '2026-12-06');
    expect(lead.target).toBeNull();
    expect(lead.personalBest!.date).toBe('2026-12-06');
    const none = dailyBoard({}, '2026-12-06');
    expect(none).toMatchObject({ today: [], personalBest: null, yesterdayBest: null, target: null, daysPlayed: 0 });
  });

  it('reads in terse caps: a first visit says what to do, never "No runs yet" or "0 days"', () => {
    const none = dailyBoard({}, '2026-12-06');
    expect(DAILY_EMPTY).toBe(DAILY_EMPTY.toUpperCase());
    expect(DAILY_EMPTY).not.toMatch(/\d/);
    expect(dailyMetaLine(none)).toBe('');
    const v = dailyBoard({ '2026-12-06': [E(800)], '2026-12-05': [E(1200)] }, '2026-12-06');
    const line = dailyMetaLine(v);
    expect(line).toBe('TO BEAT 1200 · BEST 1200 · YESTERDAY 1200 · 2 DAYS PLAYED');
    expect(line).toBe(line.toUpperCase());
    expect(dailyMetaLine(dailyBoard({ '2026-12-06': [E(800)] }, '2026-12-06'))).toBe('BEST 800 · 1 DAY PLAYED');
  });

  it('finished daily runs land on the board through the career and survive a save round trip; 30 days are kept', () => {
    let save = freshSave();
    const daily = (date: string, score: number): RunSummary => ({
      ...emptySummary(1, 0, date), score, fightS: 100, actReached: 2, stepReached: 1, nodesByAct: [5, 1, 0], prompts: ['a pistol'],
    });
    for (let d = 1; d <= 30; d++) save = applyRun(save, daily(`2026-11-${String(d).padStart(2, '0')}`, d * 10), { name: 'Pistol', description: '' }, 1).save;
    save = applyRun(save, daily('2026-12-06', 100), { name: 'Pistol', description: '' }, 1).save;
    save = applyRun(save, daily('2026-12-06', 700), { name: 'Pistol', description: '' }, 1).save;
    const store = memoryStore();
    writeSave(store, save);
    const back = loadSave(store).data;
    const v = dailyBoard(back.daily, '2026-12-06');
    expect(v.today.map((l) => l.score)).toEqual([700, 100]);
    expect(v.today[0]!.gun).toBe('Pistol');
    expect(Object.keys(back.daily).every((d) => dayNumber('2026-12-06') - dayNumber(d) < 30)).toBe(true);
    expect(back.daily['2026-11-07']).toBeDefined();
    expect(back.daily['2026-11-06']).toBeUndefined();
  });
});
