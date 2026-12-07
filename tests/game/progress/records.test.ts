// The records board (records.ts), the daily gun, HEAT and the end screen's build recap.
import { describe, expect, it } from 'vitest';
import {
  DAILY_GUNS, RECENT_MAX, addRecord, applyRun, dailySpec, emptyRecords, emptySummary, freshSave, gunFamilyWord, heatLine, heatChanges, heatRunLine, TIERS, tally, type RecentRun,
} from '../../../src/game/progress/index';
import { mapView, recapOf, recentLines, recordsLine, runEndView, statsLines } from '../../../src/game/screenmodel';
import { startRun } from '../../../src/game/progress/runstate';

const run = (o: Partial<RecentRun> = {}): RecentRun => ({ gun: 'Bee Shotgun', family: 'SHOTGUN', score: 5000, depth: 23, won: false, fightS: 600, heat: 0, daily: null, ...o });

describe('records', () => {
  it('keeps the last ten runs newest first, the fastest win and wins per gun family', () => {
    let r = emptyRecords();
    for (let i = 0; i < 14; i++) r = addRecord(r, run({ score: i }), { bestScore: 0, bestDepth: 0, runs: i }).records;
    expect(r.recent).toHaveLength(RECENT_MAX);
    expect(r.recent[0]!.score).toBe(13);
    const a = addRecord(r, run({ won: true, fightS: 900 }), { bestScore: 13, bestDepth: 23, runs: 14 });
    expect(a.records.fastestWinS).toBe(900);
    expect(a.beat).toContain('FIRST SHOTGUN WIN');
    const b = addRecord(a.records, run({ won: true, fightS: 700, score: 99999, depth: 36 }), { bestScore: 5000, bestDepth: 23, runs: 15 });
    expect(b.records.fastestWinS).toBe(700);
    expect(b.records.winsByFamily).toEqual({ SHOTGUN: 2 });
    expect(b.beat).toEqual(expect.arrayContaining(['BEST SCORE', 'FURTHEST', 'FASTEST WIN']));
  });

  it('a gun family is its named frame, else what it does', () => {
    expect(gunFamilyWord({ frame: 'pump', kind: 'spread', count: 6, rate: 1 })).toBe('SHOTGUN');
    expect(gunFamilyWord({ object: 'rubber duck', kind: 'single', count: 1, rate: 2 })).toBe('THING');
    expect(gunFamilyWord({ kind: 'melee', count: 1, rate: 2 })).toBe('MELEE');
  });

  it('a finished run lands on the board, the stats tab and the end screen recap', () => {
    let s = emptySummary(7, 2, null, [], 0);
    s = tally(s, { t: 'prompt', text: 'shotgun that fires bees', act: 1, first: true });
    s = tally(s, { t: 'prompt', text: 'BURN', act: 1, first: false });
    s = tally(s, { t: 'prompt', text: 'MINIGUN FRAME', act: 2, first: false });
    s = tally(s, { t: 'kill', kind: 'chaser' });
    s = tally(s, { t: 'end', won: true, score: 12400, fightS: 842 });
    const report = applyRun(freshSave(), s, { name: 'Bee Minigun', description: '', family: 'SHOTGUN' }, 1);
    expect(report.save.records.recent[0]).toMatchObject({ gun: 'Bee Minigun', won: true, heat: 2 });
    expect(recentLines(report.save)[0]).toMatch(/^WON · Bee Minigun · 12400 · HEAT 2 · 14:02$/);
    expect(statsLines(report.save).find(([k]) => k === 'Fastest win')![1]).toBe('14:02');
    const v = runEndView(report, s, 'Bee Minigun');
    expect(v.recap).toEqual({ gun: 'BEE MINIGUN', typed: '“shotgun that fires bees”', picks: ['BURN', 'MINIGUN FRAME'], line: '1 KILLS · 14:02 · 12400 PTS · HEAT 2' });
    expect(recapOf('x', s).picks).toHaveLength(2);
    // The hangar's front shows the board in one line, no tab and no key needed.
    expect(recordsLine(freshSave())).toBeNull();
    expect(recordsLine(report.save)).toBe('RECORDS · BEST 12400 · FASTEST WIN 14:02 · 1 WIN IN 1 RUN · LAST WON · BEE MINIGUN');
  });
});

describe('the daily gun', () => {
  it('the date picks the gun and the map seed, the same offline every time, and days differ', () => {
    const a = dailySpec('2026-12-07');
    expect(dailySpec('2026-12-07')).toEqual(a);
    expect(DAILY_GUNS).toContain(a.gun);
    const guns = new Set(Array.from({ length: 20 }, (_, i) => dailySpec(`2026-11-${String(i + 1).padStart(2, '0')}`).gun));
    expect(guns.size).toBeGreaterThan(5);
  });
});

describe('heat', () => {
  it('reads terse: HEAT n and what it adds', () => {
    expect(heatLine(1)).toBe('HEAT 1 · ENEMIES +10% HEALTH · +10% SCORE');
    expect(heatLine(2)).toBe('HEAT 2 · 1 CLEAR IN 6 HEALS NOTHING · SHOP +15% · +10% SCORE');
    expect(heatLine(5)).toBe('HEAT 5 · ENEMIES AND SHOTS +10% SPEED · +10% SCORE');
    expect(heatLine(6)).toBe('HEAT 6 · −1 MAX HEALTH · BOSSES +15% HEALTH · +10% SCORE');
  });
  it('names every field a tier changes (nothing hidden), and the run line folds the tiers below in', () => {
    for (const t of TIERS) {
      const said = heatChanges(t.mods).length;
      const fields = Object.keys(t.mods).filter((k) => k !== 'xpMul' && k !== 'orbSpeedMul');
      expect(said).toBe(fields.length);
    }
    expect(heatRunLine(0)).toBe('HEAT 0 · AS DESIGNED');
    // The map header says the run's HEAT in full; HEAT 0 says nothing.
    expect(mapView(startRun({ seed: 2, tier: 2 })).heat).toBe(heatRunLine(2));
    expect(mapView(startRun({ seed: 2, tier: 0 })).heat).toBeNull();
    expect(heatRunLine(2)).toBe('HEAT 2 · ENEMIES +10% HEALTH · 1 CLEAR IN 6 HEALS NOTHING · SHOP +15% · +21% SCORE');
  });
});
