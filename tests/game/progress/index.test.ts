import { describe, expect, it } from 'vitest';
import * as P from '../../../src/game/progress/index';

describe('progress barrel and summary', () => {
  it('re-exports every module\'s entry points', () => {
    for (const name of ['foldMods', 'modsForGun', 'startRun', 'roomSetup', 'clearRoom', 'pickPerk', 'buy', 'generateActMap', 'composeRoom',
      'draftPerks', 'loadSave', 'writeSave', 'applyRun', 'profileOf', 'dailySpec', 'insertScore', 'currentPrompt', 'startObjective',
      'stepObjective', 'validateLoadout', 'levelFromXp', 'tally', 'recordGun', 'tierMods', 'bossFor'] as const) {
      expect(typeof (P as Record<string, unknown>)[name], name).toBe('function');
    }
    expect(P.PERKS.length).toBeGreaterThan(0);
    expect(P.BOSSES.length).toBe(3);
  });

  it('addRun sums a run into lifetime stats', () => {
    let s = P.emptySummary(1, 2);
    s = P.tally(s, { t: 'node', act: 2, step: 3, type: 'fight' });
    s = P.tally(s, { t: 'node', act: 1, step: 4, type: 'rest' });
    s = P.tally(s, { t: 'kill', kind: 'chaser', rank: 'elite' });
    s = P.tally(s, { t: 'bossKill', act: 1, emitter: 'single', clean: false, pips: 3 });
    s = P.tally(s, { t: 'prompt', text: 'gun', act: 1, first: true });
    s = P.tally(s, { t: 'prompt', text: 'faster', act: 2 });
    s = P.tally(s, { t: 'scrap', delta: 30, held: 30 });
    s = P.tally(s, { t: 'scrap', delta: -10, held: 20 });
    s = P.tally(s, { t: 'end', won: true, score: 999, fightS: 60 });
    expect(s.actReached).toBe(2);
    expect(s.stepReached).toBe(3);
    expect(s.nodeTypes).toEqual(['fight', 'rest']);
    expect(s.changesByAct).toEqual([0, 1, 0]);
    expect([s.scrapEarned, s.scrapSpent, s.maxScrapHeld]).toEqual([30, 10, 30]);
    const l = P.addRun(P.addRun(P.emptyStats(), s), s);
    expect(l).toMatchObject({ runs: 2, wins: 2, kills: 2, elites: 2, bestScore: 999, totalScore: 1998, bestDepth: 23, gunsTyped: 2,
      changesTyped: 2, highestTierWon: 2, bossKills: { '1': 2 } });
  });
});
