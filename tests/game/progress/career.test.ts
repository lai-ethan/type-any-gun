import { describe, expect, it } from 'vitest';
import { applyRun, legalLoadout, markSeen, profileOf, unseenUnlocks } from '../../../src/game/progress/career';
import { CHALLENGES, CHALLENGE_BY_ID, newlyCompleted } from '../../../src/game/progress/challenges';
import { freshSave, type SaveData } from '../../../src/game/progress/save';
import { addRun, emptyStats, emptySummary, tally, type RunSummary, type TallyEvent } from '../../../src/game/progress/summary';
import { xpForLevel } from '../../../src/game/progress/xp';
import { PERK_BY_ID } from '../../../src/game/progress/perks';
import { CHIP_BY_ID } from '../../../src/game/progress/chips';

const GUN = { name: 'Splitbeam', description: 'a laser that splits' };
const summary = (events: TallyEvent[], seed = 1, tier = 0, daily: string | null = null): RunSummary =>
  events.reduce(tally, emptySummary(seed, tier, daily));
const firstRun = (): RunSummary => summary([
  { t: 'prompt', text: 'laser that splits', act: 1, first: true },
  { t: 'node', act: 1, step: 0, type: 'fight' }, { t: 'nodeDone', act: 1 }, { t: 'roomClear', seconds: 40 },
  ...Array.from({ length: 30 }, (): TallyEvent => ({ t: 'kill', kind: 'chaser' })),
  { t: 'node', act: 1, step: 1, type: 'fight' }, { t: 'nodeDone', act: 1 },
  { t: 'node', act: 1, step: 2, type: 'fight' }, { t: 'nodeDone', act: 1 },
  { t: 'end', won: false, score: 8000, fightS: 200 },
]);
const winRun = (tier: number): RunSummary => summary([
  { t: 'prompt', text: 'boomerang gun', act: 1, first: true },
  ...[1, 2, 3].flatMap((a): TallyEvent[] => [
    ...Array.from({ length: 5 }, (_, s): TallyEvent[] => [{ t: 'node', act: a as 1, step: s, type: 'fight' }, { t: 'nodeDone', act: a as 1 }]).flat(),
    { t: 'bossKill', act: a as 1, emitter: 'thrown', clean: false, pips: 2 },
  ]),
  { t: 'end', won: true, score: 120000, fightS: 1500 },
], 2, tier);

describe('profile', () => {
  it('a fresh save: level 1, two slots, two chips, base pool, base objectives', () => {
    const p = profileOf(freshSave());
    expect(p.level).toBe(1);
    expect(p.slots).toBe(2);
    expect([...p.chips].sort()).toEqual(['spare-cell', 'sprinter']);
    expect(p.pools).toEqual(['base']);
    expect(p.objectives).toEqual(['survive', 'noHit', 'carrier', 'holdPad']);
    expect(p.maxTier).toBe(0);
    expect(p.features.has('daily')).toBe(false);
  });

  it('levels and challenges add their unlocks', () => {
    const s: SaveData = { ...freshSave(), xp: xpForLevel(14), achievements: ['act1'] };
    const p = profileOf(s);
    expect(p.level).toBe(14);
    expect(p.slots).toBe(6);
    expect(p.pools.sort()).toEqual(['arsenal', 'base', 'kinetic', 'salvage']);
    expect(p.chips.has('scholar')).toBe(true);
    expect(p.biomes.has('glasshouse')).toBe(true);
    expect(p.objectives).toEqual(expect.arrayContaining(['headhunter', 'combo']));
    expect(p.features.has('overclock')).toBe(true);
  });

  it('legalLoadout repairs a loadout the profile cannot hold', () => {
    const s: SaveData = { ...freshSave(), loadout: { chips: ['sprinter', 'editor', 'spare-cell'], overclock: true, startBonus: 'rare-find', tier: 5 } };
    expect(legalLoadout(s)).toEqual({ chips: ['sprinter'], overclock: false, startBonus: null, tier: 0 });
  });

  it('NEW badges: everything unseen until marked', () => {
    const s = freshSave();
    const unseen = unseenUnlocks(s);
    expect(unseen.length).toBeGreaterThan(0);
    expect(unseenUnlocks(markSeen(s, unseen))).toEqual([]);
  });
});

describe('applyRun', () => {
  it('a first run: stats, XP, a level-up with its unlocks, a locker card, a challenge', () => {
    const r = applyRun(freshSave(), firstRun(), GUN, 1);
    expect(r.save.stats.runs).toBe(1);
    expect(r.save.stats.kills).toBe(30);
    expect(r.xp.total).toBeGreaterThan(0);
    expect(r.challenges.map((c) => c.id)).toEqual(['first-clear']);
    expect(r.save.xp).toBe(r.xp.total + r.challengeXp);
    expect(r.levelBefore).toBe(1);
    if (r.levelAfter > 1) expect(r.levelUps[0]!.level).toBe(2);
    expect(r.save.locker).toHaveLength(1);
    expect(r.save.locker[0]!.prompts).toEqual(['laser that splits']);
    expect(r.lockerBest).toBe(true);
    expect(r.dailyRank).toBeNull();
    expect(r.newTier).toBeNull();
  });

  it('a challenge pays once', () => {
    const a = applyRun(freshSave(), firstRun(), GUN, 1);
    const b = applyRun(a.save, firstRun(), GUN, 1);
    expect(b.challenges).toEqual([]);
    expect(b.save.achievements.filter((x) => x === 'first-clear')).toHaveLength(1);
    expect(b.save.locker[0]!.runs).toBe(2);
    expect(b.lockerBest).toBe(false);
  });

  it('a win opens the next tier, pays the win challenges, records the tier', () => {
    const r = applyRun(freshSave(), winRun(0), GUN, 1);
    expect(r.newTier).toBe(1);
    expect(r.save.stats.highestTierWon).toBe(0);
    expect(r.challenges.map((c) => c.id)).toEqual(expect.arrayContaining(['act1', 'act2', 'win', 'thrown-boss', 'all-bosses']));
    expect(profileOf(r.save).maxTier).toBe(1);
    const again = applyRun(r.save, winRun(1), GUN, 1);
    expect(again.newTier).toBe(2);
  });

  it('a daily run lands on that day\'s board', () => {
    const s = summary([{ t: 'prompt', text: 'x', act: 1, first: true }, { t: 'end', won: false, score: 500, fightS: 10 }], 1, 0, '2026-12-05');
    const r = applyRun(freshSave(), s, GUN, 1);
    expect(r.dailyRank).toBe(1);
    expect(r.save.daily['2026-12-05']![0]!.score).toBe(500);
    expect(r.challenges.map((c) => c.id)).toContain('daily');
  });
});

describe('challenges', () => {
  it('ids unique; rewards refer to real things; descriptions present', () => {
    expect(CHALLENGES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(CHALLENGES.length);
    for (const c of CHALLENGES) {
      expect(c.xp).toBeGreaterThan(0);
      expect(c.desc.length).toBeGreaterThan(5);
      if (c.unlock?.kind === 'chip') expect(CHIP_BY_ID.has(c.unlock.id)).toBe(true);
    }
  });

  it('nothing completes on an empty run', () => {
    expect(newlyCompleted(emptySummary(1), addRun(emptyStats(), emptySummary(1)), new Set())).toEqual([]);
  });

  it('specific predicates', () => {
    const life = emptyStats();
    const t = (id: string, events: TallyEvent[]) => CHALLENGE_BY_ID.get(id)!.test(summary(events), life);
    const bossAct1: TallyEvent = { t: 'bossKill', act: 1, emitter: 'single', clean: true, pips: 1 };
    expect(t('no-dash-act1', [bossAct1])).toBe(true);
    expect(t('no-dash-act1', [{ t: 'dash', act: 1 }, bossAct1])).toBe(false);
    expect(t('no-dash-act1', [{ t: 'dash', act: 2 }, bossAct1])).toBe(true);
    expect(t('thrown-boss', [bossAct1])).toBe(false);
    expect(t('thrown-boss', [{ ...bossAct1, emitter: 'thrown' }])).toBe(true);
    expect(t('flawless-boss', [bossAct1])).toBe(true);
    expect(t('clutch', [bossAct1])).toBe(true);
    expect(t('frugal', [{ t: 'scrap', delta: -10, held: 0 }, bossAct1])).toBe(false);
    expect(t('one-prompt', [{ t: 'prompt', text: 'a', act: 1, first: true }, { t: 'prompt', text: ' ', act: 1 }, bossAct1])).toBe(true);
    // A plain pick keeps it; a FRAME card (a new frame grafted on) in act I loses it.
    expect(t('one-prompt', [{ t: 'prompt', text: 'a', act: 1, first: true }, { t: 'prompt', text: 'b', act: 1 }, bossAct1])).toBe(true);
    expect(t('one-prompt', [{ t: 'prompt', text: 'a', act: 1, first: true }, { t: 'prompt', text: 'MINIGUN FRAME', act: 1, frame: true }, bossAct1])).toBe(false);
    expect(t('combo-50', [{ t: 'combo', n: 50 }])).toBe(true);
    expect(t('blitz', [{ t: 'roomClear', seconds: 19 }])).toBe(true);
    expect(t('legend', [{ t: 'perk', id: [...PERK_BY_ID.values()].find((p) => p.rarity === 'legendary')!.id }])).toBe(true);
    expect(t('tourist', (['fight', 'elite', 'cache', 'workshop', 'rest', 'challenge'] as const).map((type, step): TallyEvent => ({ t: 'node', act: 1, step, type })))).toBe(true);
    expect(CHALLENGE_BY_ID.get('kills-1000')!.progress!({ ...life, kills: 612 })).toEqual({ now: 612, goal: 1000 });
  });
});

describe('debug-played runs', () => {
  it('complete no challenge (debug killAll must not award Untouchable and friends)', () => {
    const run = { ...emptySummary(1), won: true, kills: 500 } as ReturnType<typeof emptySummary>;
    const plain = applyRun(freshSave(), run, { name: 'g', description: 'd' }, 1);
    const dbg = applyRun(freshSave(), { ...run, debug: true }, { name: 'g', description: 'd' }, 1);
    expect(plain.challenges.length).toBeGreaterThan(0);
    expect(dbg.challenges).toEqual([]);
  });
});
