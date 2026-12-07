import { describe, expect, it } from 'vitest';
import {
  CORRUPT_KEY, MIGRATIONS, SAVE_KEY, SAVE_VERSION, freshSave, loadSave, memoryStore, sanitize, writeSave, type KeyValueStore, type SaveData,
} from '../../../src/game/progress/save';
import { applyRun } from '../../../src/game/progress/career';
import { emptySummary, tally } from '../../../src/game/progress/summary';

const withRaw = (raw: string) => memoryStore({ [SAVE_KEY]: raw });

function played(): SaveData {
  let s = emptySummary(7, 0, '2026-12-05', ['sprinter'], 1);
  s = tally(s, { t: 'prompt', text: 'laser that splits', act: 1, first: true });
  s = tally(s, { t: 'nodeDone', act: 1 });
  s = tally(s, { t: 'kill', kind: 'chaser' });
  s = tally(s, { t: 'end', won: false, score: 4200, fightS: 80 });
  return applyRun({ ...freshSave(), tutorial: ['move', 'typeGun'] }, s, { name: 'Splitbeam', description: 'a laser' }, 1).save;
}

describe('save', () => {
  it('a missing save loads fresh', () => {
    const r = loadSave(memoryStore());
    expect(r.status).toBe('fresh');
    expect(r.data).toEqual(freshSave());
    expect(r.readOnly).toBe(false);
  });

  it('round-trips a played save exactly', () => {
    const data = played();
    const store = memoryStore();
    expect(writeSave(store, data)).toBe(true);
    const r = loadSave(store);
    expect(r.status).toBe('loaded');
    expect(r.repaired).toEqual([]);
    expect(r.data).toEqual(data);
    expect(r.data.locker.length).toBe(1);
    expect(r.data.daily['2026-12-05']!.length).toBe(1);
  });

  it('unparseable text loads fresh and is backed up', () => {
    for (const raw of ['{not json', '', 'null', '42', '"str"', '[1,2]']) {
      const store = withRaw(raw);
      const r = loadSave(store);
      expect(r.status, raw).toBe('corrupt');
      expect(r.data).toEqual(freshSave());
      expect(store.dump()[CORRUPT_KEY]).toBe(raw);
    }
  });

  it('a bad version is corrupt; a missing one migrates from v0', () => {
    expect(loadSave(withRaw(JSON.stringify({ version: 'x', xp: 5 }))).status).toBe('corrupt');
    expect(loadSave(withRaw(JSON.stringify({ version: -1 }))).status).toBe('corrupt');
    expect(loadSave(withRaw(JSON.stringify({ version: 1.5 }))).status).toBe('corrupt');
    const r = loadSave(withRaw(JSON.stringify({ xp: 1234, chips: ['sprinter'], achievements: ['first-clear'] })));
    expect(r.status).toBe('migrated');
    expect(r.data.xp).toBe(1234);
    expect(r.data.loadout.chips).toEqual(['sprinter']);
    expect(r.data.achievements).toEqual(['first-clear']);
    expect(r.data.version).toBe(SAVE_VERSION);
    expect(MIGRATIONS[0]).toBeDefined();
  });

  it('runs migrations in order and treats a gap or a throwing step as corrupt', () => {
    const steps = { 0: (o: Record<string, unknown>) => ({ ...o, version: 1, xp: 10 }), 1: (o: Record<string, unknown>) => ({ ...o, version: 2 }) };
    expect(loadSave(withRaw('{}'), steps).data.xp).toBe(10);
    expect(loadSave(withRaw('{}'), {}).status).toBe('corrupt');
    expect(loadSave(withRaw('{}'), { 0: () => { throw new Error('boom'); } }).status).toBe('corrupt');
  });

  it('a version 1 save (before the records board) migrates with everything kept and an empty board', () => {
    const old = { ...played(), version: 1 } as Record<string, unknown>;
    delete old['records'];
    const r = loadSave(withRaw(JSON.stringify(old)));
    expect(r.status).toBe('migrated');
    expect(r.data.xp).toBe(played().xp);
    expect(r.data.stats).toEqual(played().stats);
    expect(r.data.locker).toEqual(played().locker);
    expect(r.data.records).toEqual({ fastestWinS: null, winsByFamily: {}, recent: [] });
  });

  it('the records board round-trips; a bad entry is dropped', () => {
    const s = { ...played(), records: { fastestWinS: 812, winsByFamily: { SHOTGUN: 2 }, recent: [{ gun: 'Bee Shotgun', family: 'SHOTGUN', score: 9000, depth: 36, won: true, fightS: 812, heat: 1, daily: null }, 'junk'] } };
    const r = loadSave(withRaw(JSON.stringify(s)));
    expect(r.data.records.fastestWinS).toBe(812);
    expect(r.data.records.winsByFamily).toEqual({ SHOTGUN: 2 });
    expect(r.data.records.recent).toHaveLength(1);
    expect(r.data.records.recent[0]!.gun).toBe('Bee Shotgun');
  });

  it('a save from a newer build loads read-only and is never overwritten', () => {
    const raw = JSON.stringify({ ...played(), version: SAVE_VERSION + 1, futureField: { x: 1 } });
    const store = withRaw(raw);
    const r = loadSave(store);
    expect(r.status).toBe('newer');
    expect(r.readOnly).toBe(true);
    expect(r.data.xp).toBeGreaterThan(0);
    expect(writeSave(store, r.data, r.readOnly)).toBe(false);
    expect(store.dump()[SAVE_KEY]).toBe(raw);
  });

  it('bad fields fall back one by one; good fields survive', () => {
    const good = played();
    const raw = JSON.stringify({
      ...good, xp: 'lots', achievements: 'all', tutorial: [1, 'move', null, 'move'],
      loadout: { chips: [3, 'sprinter'], overclock: 'yes', startBonus: 7, tier: 99 },
      stats: { ...good.stats, kills: -5, bestScore: 'x', bossKills: { '1': 2, '9': 4, '2': 'x' } },
      locker: [...good.locker, { key: 'k' }, 'junk'],
      daily: { ...good.daily, 'not-a-date': [], '2026-02-30': [] },
    });
    const r = loadSave(withRaw(raw));
    expect(r.status).toBe('loaded');
    expect(r.repaired).toEqual(expect.arrayContaining(['xp', 'achievements', 'loadout.startBonus']));
    expect(r.data.xp).toBe(0);
    expect(r.data.achievements).toEqual([]);
    expect(r.data.tutorial).toEqual(['move']);
    expect(r.data.loadout).toEqual({ chips: ['sprinter'], overclock: false, startBonus: null, tier: 6 });
    expect(r.data.stats.kills).toBe(0);
    expect(r.data.stats.bestScore).toBe(0);
    expect(r.data.stats.bossKills).toEqual({ '1': 2 });
    expect(r.data.stats.runs).toBe(1);
    expect(r.data.locker).toEqual(good.locker);
    expect(Object.keys(r.data.daily)).toEqual(['2026-12-05']);
  });

  it('non-finite numbers and huge lists are clamped', () => {
    const r = sanitize({ xp: 1e300, seen: Array.from({ length: 5000 }, (_, i) => `u${i}`), stats: { fightS: -1 } });
    expect(r.data.xp).toBe(1e9);
    expect(r.data.seen.length).toBe(500);
    expect(r.data.stats.fightS).toBe(0);
    // JSON cannot carry NaN or Infinity: they arrive as null and fall back.
    expect(loadSave(withRaw('{"version":1,"xp":null}')).data.xp).toBe(0);
  });

  it('a __proto__ key cannot pollute anything', () => {
    const r = loadSave(withRaw('{"version":1,"__proto__":{"polluted":true},"stats":{"__proto__":{"runs":99}}}'));
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(r.data.stats.runs).toBe(0);
  });

  it('never throws when the store does', () => {
    const angry: KeyValueStore = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } };
    expect(loadSave(angry).status).toBe('fresh');
    expect(writeSave(angry, freshSave())).toBe(false);
    const quota: KeyValueStore = { getItem: () => '{bad', setItem: () => { throw new Error('quota'); } };
    expect(loadSave(quota).status).toBe('corrupt');
  });
});
