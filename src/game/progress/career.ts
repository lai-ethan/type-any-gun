// The career: what the save unlocks (profileOf) and what a finished run does to
// the save (applyRun: stats, XP and levels, challenges, tier unlock, locker,
// daily board). The end-of-run screens read applyRun's report.
//
// Pure.

import { BIOMES } from './acts';
import { CHALLENGE_BY_ID, newlyCompleted, type Challenge } from './challenges';
import { BASE_SLOTS, CHIPS, repairLoadout, validateLoadout } from './chips';
import { DAILY_KEEP_DAYS, insertScore, pruneBoards } from './daily';
import { MAX_TIER, maxSelectableTier } from './difficulty';
import { recordGun } from './locker';
import { BASE_OBJECTIVES, type ObjectiveKind } from './objectives';
import type { PerkPool } from './perks';
import type { SaveData } from './save';
import { START_BONUSES } from './starts';
import { addRecord, type RecentRun } from './records';
import { addRun, depthOf, type RunSummary } from './summary';
import { levelFromXp, levelUpReveal, runXp, unlocksBetween, unlocksUpTo, type Feature, type RevealStep, type Unlock, type XpBreakdown } from './xp';

/** Everything the save has opened, in the shapes the other modules take. */
export interface Profile {
  level: number;
  /** XP into the level and what the level needs (0 at max). */
  into: number;
  need: number;
  slots: number;
  chips: Set<string>;
  pools: PerkPool[];
  biomes: Set<string>;
  objectives: ObjectiveKind[];
  startBonuses: Set<string>;
  features: Set<Feature>;
  skins: Set<string>;
  titles: Set<string>;
  /** Highest tier the player may pick. */
  maxTier: number;
  /** Every unlock, for the NEW badges (compare with save.seen). */
  all: Unlock[];
}

export function profileOf(save: SaveData): Profile {
  const lv = levelFromXp(save.xp);
  const all = [...unlocksUpTo(lv.level)];
  for (const id of save.achievements) {
    const u = CHALLENGE_BY_ID.get(id)?.unlock;
    if (u) all.push(u);
  }
  const ids = (k: Unlock['kind']) => all.filter((u) => u.kind === k).map((u) => u.id);
  const objectives = [...BASE_OBJECTIVES, ...(ids('objective') as ObjectiveKind[])];
  return {
    level: lv.level, into: lv.into, need: lv.need,
    slots: BASE_SLOTS + ids('slot').length,
    chips: new Set(ids('chip').filter((id) => CHIPS.some((c) => c.id === id))),
    pools: [...new Set(ids('perkPool') as PerkPool[])],
    biomes: new Set(ids('biome').filter((id) => BIOMES.some((b) => b.id === id))),
    objectives: [...new Set(objectives)],
    startBonuses: new Set(ids('startBonus').filter((id) => START_BONUSES.some((b) => b.id === id))),
    features: new Set(ids('feature') as Feature[]),
    skins: new Set(ids('skin')),
    titles: new Set(ids('title')),
    maxTier: Math.min(MAX_TIER, maxSelectableTier(save.stats.highestTierWon)),
    all,
  };
}

/** The save's loadout made legal for its profile (unknown, locked or over-slot chips dropped; tier and bonus checked). */
export function legalLoadout(save: SaveData): SaveData['loadout'] {
  const p = profileOf(save);
  const canOverclock = p.features.has('overclock') && save.loadout.overclock;
  const chips = repairLoadout(save.loadout.chips, p.chips, p.slots, canOverclock);
  return {
    chips,
    overclock: canOverclock && validateLoadout(chips, p.chips, p.slots, true).overclocked,
    startBonus: save.loadout.startBonus && p.startBonuses.has(save.loadout.startBonus) ? save.loadout.startBonus : null,
    tier: Math.min(save.loadout.tier, p.maxTier),
  };
}

export interface RunReport {
  save: SaveData;
  xp: XpBreakdown;
  /** XP from challenges completed this run. */
  challengeXp: number;
  levelBefore: number;
  levelAfter: number;
  /** Level-ups with what each unlocked (the level-up screen). */
  levelUps: { level: number; unlocks: readonly Unlock[] }[];
  challenges: Challenge[];
  /** A tier newly opened by this win, or null. */
  newTier: number | null;
  /** The gun's locker card set a new best. */
  lockerBest: boolean;
  /** The record line for that best ("GUN BEST · 12400"), shown apart from the unlocks; null when none. */
  record: string | null;
  /** The XP reveal: the run's lines then the challenges', each moving the level bar (levelUpReveal). */
  reveal: RevealStep[];
  /** Rank on the daily board (1-based) or null. */
  dailyRank: number | null;
  /** The records this run beat ("BEST SCORE", "FASTEST WIN", "FIRST SHOTGUN WIN"). */
  beat: string[];
}

export interface FinishedGun { name: string; description: string; family?: string }

/**
 * Applies a finished run to the save. `xpMul` is the run's RunMods.xpMul.
 * Order: stats → challenges (they see the updated stats) → XP (run + challenge
 * rewards) → locker → daily board.
 */
export function applyRun(save: SaveData, run: RunSummary, gun: FinishedGun, xpMul: number): RunReport {
  const before = profileOf(save);
  const stats = addRun(save.stats, run);
  const done = new Set(save.achievements);
  // A run the debug hooks played (killAll and friends) completes no challenge.
  const challenges = run.debug ? [] : newlyCompleted(run, stats, done);
  const challengeXp = challenges.reduce((s, c) => s + c.xp, 0);
  const xp = runXp({
    nodesByAct: run.nodesByAct, elites: run.elites, bosses: run.bossesKilled, objectives: run.objectivesWon,
    kills: run.kills, score: run.score, won: run.won, tier: run.tier, daily: run.daily !== null, xpMul,
  });
  const totalXp = save.xp + xp.total + challengeXp;
  const levelAfter = levelFromXp(totalXp).level;

  const { locker, isNewBest } = run.prompts.length > 0
    ? recordGun(save.locker, {
      name: gun.name, prompts: run.prompts, description: gun.description, score: run.score, depth: depthOf(run),
      won: run.won, runNumber: stats.runs,
    })
    : { locker: save.locker, isNewBest: false };

  let daily = save.daily;
  let dailyRank: number | null = null;
  if (run.daily) {
    const r = insertScore(save.daily[run.daily] ?? [], {
      score: run.score, depth: depthOf(run), fightS: run.fightS, gun: gun.name, order: stats.runs,
    });
    daily = pruneBoards({ ...save.daily, [run.daily]: r.board }, DAILY_KEEP_DAYS, run.daily);
    dailyRank = r.rank;
  }

  const entry: RecentRun = {
    gun: gun.name, family: gun.family ?? 'PISTOL', score: run.score, depth: depthOf(run), won: run.won, fightS: run.fightS, heat: run.tier, daily: run.daily,
  };
  const rec = run.debug ? { records: save.records, beat: [] as string[] } : addRecord(save.records, entry, save.stats);
  const next: SaveData = {
    ...save, xp: totalXp, stats, locker, daily, records: rec.records,
    achievements: [...save.achievements, ...challenges.map((c) => c.id)],
  };
  const after = profileOf(next);
  return {
    save: next, xp, challengeXp, levelBefore: before.level, levelAfter,
    levelUps: unlocksBetween(before.level, levelAfter),
    challenges,
    newTier: after.maxTier > before.maxTier ? after.maxTier : null,
    lockerBest: isNewBest, dailyRank, beat: rec.beat,
    record: isNewBest ? `GUN BEST · ${run.score}` : null,
    reveal: levelUpReveal(save.xp, [
      ...xp.lines,
      ...challenges.map((c) => ({ label: `Challenge: ${c.name}`, xp: c.xp })),
    ]),
  };
}

/** Unlocks not yet marked seen (the hangar's NEW badges). */
export function unseenUnlocks(save: SaveData): Unlock[] {
  const seen = new Set(save.seen);
  return profileOf(save).all.filter((u) => !seen.has(`${u.kind}:${u.id}`));
}

/** Marks unlocks seen. */
export function markSeen(save: SaveData, unlocks: readonly Unlock[]): SaveData {
  const seen = new Set(save.seen);
  for (const u of unlocks) seen.add(`${u.kind}:${u.id}`);
  return { ...save, seen: [...seen] };
}
