import { describe, expect, it } from 'vitest';
import {
  MAX_LEVEL, UNLOCK_TRACK, levelFromXp, nextUnlockOf, runXp, unlocksBetween, unlocksUpTo, xpForLevel, xpToNext, type XpInput,
} from '../../../src/game/progress/xp';
import { BASE_SLOTS, CHIPS, MAX_SLOTS } from '../../../src/game/progress/chips';
import { CHALLENGES } from '../../../src/game/progress/challenges';
import { PERKS } from '../../../src/game/progress/perks';
import { BIOMES } from '../../../src/game/progress/acts';
import { UNLOCKABLE_OBJECTIVES } from '../../../src/game/progress/objectives';
import { START_BONUSES } from '../../../src/game/progress/starts';

const run = (over: Partial<XpInput> = {}): XpInput => ({
  nodesByAct: [0, 0, 0], elites: 0, bosses: [], objectives: 0, kills: 0, score: 0, won: false, tier: 0, daily: false, xpMul: 1, ...over,
});

describe('level curve', () => {
  it('grows every level and inverts cleanly', () => {
    for (let l = 2; l < MAX_LEVEL; l++) expect(xpToNext(l)).toBeGreaterThan(xpToNext(l - 1));
    for (let l = 1; l <= MAX_LEVEL; l++) {
      expect(levelFromXp(xpForLevel(l)).level).toBe(l);
      if (l > 1) expect(levelFromXp(xpForLevel(l) - 1).level).toBe(l - 1);
    }
    expect(levelFromXp(1e12)).toEqual({ level: MAX_LEVEL, into: 0, need: 0 });
    expect(levelFromXp(-5).level).toBe(1);
    expect(levelFromXp(NaN).level).toBe(1);
    expect(levelFromXp(60)).toEqual({ level: 1, into: 60, need: 100 });
  });

  it('pacing: level 2 after a typical first run, level 30 is a long goal', () => {
    const firstRun = runXp(run({ nodesByAct: [3, 0, 0], kills: 60, score: 9000 })).total;
    // One level from a decent first run (to act I step 4), not two.
    expect(firstRun).toBeGreaterThanOrEqual(xpToNext(1));
    expect(firstRun).toBeLessThan(xpToNext(1) + xpToNext(2));
    const win = runXp(run({ nodesByAct: [5, 5, 5], elites: 4, bosses: [1, 2, 3], objectives: 3, kills: 500, score: 90000, won: true })).total;
    expect(win).toBeGreaterThan(2000);
    // ~100 runs at an even mix of results reach 30.
    expect(xpForLevel(MAX_LEVEL) / ((firstRun + win) / 2)).toBeGreaterThan(50);
    expect(xpForLevel(MAX_LEVEL) / ((firstRun + win) / 2)).toBeLessThan(200);
  });

  it('XP breakdown adds up; multipliers and caps apply', () => {
    const b = runXp(run({ nodesByAct: [5, 2, 0], kills: 9999, score: 1e7, xpMul: 1.5, daily: true }));
    const kills = b.lines.find((l) => l.label === 'Kills')!.xp;
    const score = b.lines.find((l) => l.label === 'Score')!.xp;
    expect(kills).toBe(300);
    expect(score).toBe(200);
    expect(b.lines.reduce((s, l) => s + l.xp, 0)).toBe(b.total);
    expect(b.total).toBe(Math.round((5 * 30 + 2 * 60 + 300 + 200) * 1.5 * 1.2));
    expect(runXp(run()).total).toBe(0);
  });
});

describe('unlock track', () => {
  it('every level from 1 to 30 unlocks something', () => {
    for (let l = 1; l <= MAX_LEVEL; l++) expect((UNLOCK_TRACK[l] ?? []).length, `level ${l}`).toBeGreaterThan(0);
    expect(Object.keys(UNLOCK_TRACK).map(Number).every((l) => l >= 1 && l <= MAX_LEVEL)).toBe(true);
  });

  it('unlock ids are unique per kind', () => {
    const all = unlocksUpTo(MAX_LEVEL);
    expect(new Set(all.map((u) => `${u.kind}:${u.id}`)).size).toBe(all.length);
  });

  it('every chip, perk pool, unlockable biome, objective and start bonus can be earned', () => {
    const track = unlocksUpTo(MAX_LEVEL);
    const fromChallenges = CHALLENGES.flatMap((c) => (c.unlock ? [c.unlock] : []));
    const has = (kind: string, id: string) => [...track, ...fromChallenges].some((u) => u.kind === kind && u.id === id);
    for (const c of CHIPS) expect(has('chip', c.id), c.id).toBe(true);
    for (const pool of new Set(PERKS.map((p) => p.pool))) expect(has('perkPool', pool), pool).toBe(true);
    for (const b of BIOMES.filter((x) => x.unlock)) expect(has('biome', b.id), b.id).toBe(true);
    for (const o of UNLOCKABLE_OBJECTIVES) expect(has('objective', o), o).toBe(true);
    for (const s of START_BONUSES) expect(has('startBonus', s.id), s.id).toBe(true);
    // ...and everything on the track exists.
    for (const u of track) {
      if (u.kind === 'chip') expect(CHIPS.some((c) => c.id === u.id), u.id).toBe(true);
      if (u.kind === 'startBonus') expect(START_BONUSES.some((c) => c.id === u.id), u.id).toBe(true);
      if (u.kind === 'biome') expect(BIOMES.some((c) => c.id === u.id), u.id).toBe(true);
    }
  });

  it('slots grow from BASE_SLOTS to MAX_SLOTS; the first level has two chips to equip', () => {
    expect(BASE_SLOTS + unlocksUpTo(MAX_LEVEL).filter((u) => u.kind === 'slot').length).toBe(MAX_SLOTS);
    expect(unlocksUpTo(1).filter((u) => u.kind === 'chip').length).toBe(2);
  });

  it('unlocksBetween and nextUnlockOf', () => {
    expect(unlocksBetween(1, 3).map((x) => x.level)).toEqual([2, 3]);
    expect(unlocksBetween(5, 5)).toEqual([]);
    expect(nextUnlockOf(1, 'slot')!.level).toBe(3);
    expect(nextUnlockOf(28, 'slot')).toBeNull();
  });
});
