// XP pacing against a modelled new player's first runs: level 1→2 used to take
// about four runs (300 XP needed, 40–200 earned). Now a first run that reaches
// the middle of act I gains a level, levels 2–6 come one every one or two runs,
// later levels slow gradually, and everything that is not a cosmetic is on the
// track by level 24.

import { describe, expect, it } from 'vitest';
import { applyRun } from '../../../src/game/progress/career';
import { freshSave } from '../../../src/game/progress/save';
import { emptySummary } from '../../../src/game/progress/summary';
import {
  MAX_LEVEL, UNLOCK_TRACK, levelFromXp, levelUpReveal, nextUnlock, runXp, xpForLevel, xpToNext, type XpInput,
} from '../../../src/game/progress/xp';

const run = (over: Partial<XpInput> = {}): XpInput => ({
  nodesByAct: [0, 0, 0], elites: 0, bosses: [], objectives: 0, kills: 0, score: 0, won: false, tier: 0, daily: false, xpMul: 1, ...over,
});

/** A new player's first ten runs: mid act I, then a little further each time, act II by run 4. */
const FIRST_RUNS: XpInput[] = [
  run({ nodesByAct: [2, 0, 0], kills: 22, score: 2400 }),
  run({ nodesByAct: [3, 0, 0], kills: 35, score: 4200, objectives: 1 }),
  run({ nodesByAct: [4, 0, 0], kills: 45, score: 5500, objectives: 1 }),
  run({ nodesByAct: [5, 0, 0], kills: 60, score: 8000, elites: 1, objectives: 1 }),
  run({ nodesByAct: [5, 1, 0], kills: 85, score: 12000, elites: 1, objectives: 1, bosses: [1] }),
  run({ nodesByAct: [5, 1, 0], kills: 90, score: 13000, elites: 1, objectives: 1, bosses: [1] }),
  run({ nodesByAct: [5, 2, 0], kills: 100, score: 15000, elites: 2, objectives: 1, bosses: [1] }),
  run({ nodesByAct: [5, 2, 0], kills: 110, score: 16000, elites: 2, objectives: 2, bosses: [1] }),
  run({ nodesByAct: [5, 3, 0], kills: 120, score: 18000, elites: 2, objectives: 2, bosses: [1] }),
  run({ nodesByAct: [5, 4, 0], kills: 140, score: 21000, elites: 2, objectives: 2, bosses: [1] }),
];

/** The run (1-based) each level is first reached on, for the runs above. */
function levelRuns(): Map<number, number> {
  const at = new Map<number, number>();
  let xp = 0;
  FIRST_RUNS.forEach((r, i) => {
    xp += runXp(r).total;
    const lv = levelFromXp(xp).level;
    for (let l = 2; l <= lv; l++) if (!at.has(l)) at.set(l, i + 1);
  });
  return at;
}

describe('XP pacing', () => {
  it('a first run that reaches the middle of act I gains a level', () => {
    expect(runXp(FIRST_RUNS[0]!).total).toBeGreaterThanOrEqual(xpToNext(1));
    expect(levelRuns().get(2)).toBe(1);
  });

  it('levels 2–6 come one every one or two runs', () => {
    const at = levelRuns();
    for (let l = 3; l <= 6; l++) {
      expect(at.get(l), `level ${l}`).toBeDefined();
      const gap = at.get(l)! - at.get(l - 1)!;
      expect(gap, `runs from level ${l - 1} to ${l}`).toBeGreaterThanOrEqual(1);
      expect(gap, `runs from level ${l - 1} to ${l}`).toBeLessThanOrEqual(2);
    }
  });

  it('later levels slow gradually: every level costs more, from level 3 on never more than 1.5× the one before', () => {
    for (let l = 2; l < MAX_LEVEL; l++) {
      expect(xpToNext(l)).toBeGreaterThan(xpToNext(l - 1));
      if (l > 3) expect(xpToNext(l) / xpToNext(l - 1)).toBeLessThan(1.5);
    }
    expect(xpToNext(20) / xpToNext(6)).toBeGreaterThan(2.5);
  });

  it('everything but cosmetics and titles is on the track by level 24, reachable in 40–90 act-II/III runs', () => {
    for (const [lv, us] of Object.entries(UNLOCK_TRACK)) {
      for (const u of us) if (u.kind !== 'skin' && u.kind !== 'title') expect(Number(lv), `${u.label}`).toBeLessThanOrEqual(24);
    }
    const typical = runXp(run({ nodesByAct: [5, 5, 2], kills: 260, score: 45000, elites: 4, objectives: 2, bosses: [1, 2] })).total;
    const runs = xpForLevel(24) / typical;
    expect(runs).toBeGreaterThan(40);
    expect(runs).toBeLessThan(90);
  });

  it('nextUnlock names the next level\'s unlock and its level', () => {
    expect(nextUnlock(1)).toEqual({ level: 2, name: UNLOCK_TRACK[2]!.map((u) => u.label).join(', ') });
    expect(nextUnlock(MAX_LEVEL - 1)!.level).toBe(MAX_LEVEL);
    expect(nextUnlock(MAX_LEVEL)).toBeNull();
  });

  it('levelUpReveal walks the bar through each XP line, level by level', () => {
    const before = xpForLevel(2) + 50;
    const lines = [{ label: 'Rooms cleared', xp: 300 }, { label: 'Kills', xp: 400 }];
    const steps = levelUpReveal(before, lines);
    expect(steps).toHaveLength(2);
    expect(steps[0]!.from).toEqual(levelFromXp(before));
    expect(steps[0]!.to).toEqual(levelFromXp(before + 300));
    expect(steps[1]!.from).toEqual(steps[0]!.to);
    expect(steps[1]!.to).toEqual(levelFromXp(before + 700));
    const gained = steps.flatMap((s) => s.levelUps);
    expect(gained).toEqual(Array.from({ length: levelFromXp(before + 700).level - 2 }, (_, i) => i + 3));
  });

  it('the run report carries the reveal (run and challenge lines) and the gun record apart from the unlocks', () => {
    const s = { ...emptySummary(1), nodesByAct: [2, 0, 0] as [number, number, number], kills: 22, score: 2400, prompts: ['a pistol'], actReached: 1 as const, stepReached: 2 };
    const r = applyRun(freshSave(), s, { name: 'Pistol', description: '' }, 1);
    const total = r.reveal.reduce((n, x) => n + x.xp, 0);
    expect(total).toBe(r.xp.total + r.challengeXp);
    expect(r.reveal.at(-1)!.to.level).toBe(r.levelAfter);
    expect(r.levelAfter).toBeGreaterThanOrEqual(2);
    expect(r.record).toMatch(/best/i);
  });
});
