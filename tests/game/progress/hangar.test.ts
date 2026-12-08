// Hangar copy: locked tabs say which level opens them; the tier picker can say
// everything about a tier; the challenge reward and debug objective are exposed.

import { describe, expect, it } from 'vitest';
import { MAX_TIER, TIERS } from '../../../src/game/progress/difficulty';
import { objectiveScrap } from '../../../src/game/progress/economy';
import { allTierDetails, featureLevel, lockLabel, lockReason, tierDetails } from '../../../src/game/progress/hangar';
import { Run, debugObjective } from '../../../src/game/run';
import { fakeHud, fakeInterpreter, makeSim } from '../fakes';

describe('lockReason', () => {
  it('names the level and the feature for each gated tab', () => {
    expect(featureLevel('locker')).toBe(2);
    expect(featureLevel('daily')).toBe(5);
    expect(lockReason('locker', 1)).toBe('GUN LOCKER · OPENS AT LV 2 · RUNS EARN XP');
    expect(lockReason('daily', 4)).toBe('DAILY RUN · OPENS AT LV 5 · RUNS EARN XP');
    expect(lockReason('daily')).toMatch(/LV 5/);
    // The tab itself wears the level it opens at.
    expect(lockLabel('locker', 1)).toBe('LV 2');
    expect(lockLabel('locker', 2)).toBeNull();
    expect(lockLabel('stats', 1)).toBeNull();
  });
  it('is null for open tabs and for tabs that are never gated', () => {
    expect(lockReason('locker', 2)).toBeNull();
    expect(lockReason('daily', 30)).toBeNull();
    expect(lockReason('loadout', 1)).toBeNull();
    expect(lockReason('stats')).toBeNull();
    expect(lockReason('challenges', 1)).toBeNull();
  });
});

describe('tierDetails', () => {
  it('tier 0 is the base game', () => {
    const d = tierDetails(0);
    expect(d).toMatchObject({ level: 0, name: 'Standard', keeps: [], xpMul: 1, scoreMul: 1, payLine: 'Base XP', unlock: '' });
  });
  it('each tier keeps the twists below it, pays more, and says how it unlocks', () => {
    const all = allTierDetails();
    expect(all).toHaveLength(MAX_TIER + 1);
    for (let i = 1; i <= MAX_TIER; i++) {
      const d = all[i]!;
      expect(d.twist).toBe(TIERS[i]!.twist);
      expect(d.keeps).toHaveLength(i - 1);
      expect(d.xpMul).toBeGreaterThan(all[i - 1]!.xpMul);
      expect(d.scoreMul).toBeGreaterThan(all[i - 1]!.scoreMul);
      expect(d.payLine).toMatch(/^\+\d+% XP · \+\d+% score$/);
      expect(d.unlock).toBe(`Win on ${TIERS[i - 1]!.name}`);
    }
    expect(tierDetails(3).keeps[0]).toBe(`${TIERS[1]!.name}: ${TIERS[1]!.twist}`);
    expect(tierDetails(99).level).toBe(MAX_TIER);
  });
});

describe('challenge rooms', () => {
  it('debugObjective picks from the given kinds by seed and place, deterministically', () => {
    const kinds = ['survive', 'noHit', 'holdPad', 'combo'] as const;
    const seen = new Set<string>();
    for (let seed = 0; seed < 64; seed++) {
      const k = debugObjective(seed, 1, 2, kinds);
      expect(kinds).toContain(k);
      expect(debugObjective(seed, 1, 2, kinds)).toBe(k);
      seen.add(k);
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(debugObjective(7, 2, 3, [])).toBe('survive');
  });

  it('a debug challenge room has an objective and exposes its reward for the win line', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (r) => r });
    await run.start(11, 0);
    await run.answer('a pistol');
    expect(run.objectiveReward()).toBeNull();
    run.debugJump(1, 'challenge');
    expect(run.state.objective).not.toBeNull();
    expect(run.objectiveReward()).toBe(objectiveScrap(1, run.progress.mods.scrapMul));
    run.debugJump(2, 'fight');
    expect(run.objectiveReward()).toBeNull();
  });
});
