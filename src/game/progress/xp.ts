// XP and the pilot level: the visible unlock track. Every level gives
// something (a chip, a slot, a perk pool, a biome, an objective type, a start
// bonus, a feature, a skin or a title) so there is always a next thing to
// chase. Nothing here ever limits what the player may type.
//
// Curve intent: a first run that reaches the middle of act I gains a level;
// levels 2–6 come one every one or two runs; then each level costs a little
// more, so level 10 is around run 15 and everything but cosmetics is on the
// track by level 24 (~50–70 runs); level 30 is a long-term goal (~100 runs,
// faster with wins, tiers and challenges).
//
// Pure.

import type { ActNumber } from './acts';

export const MAX_LEVEL = 30;

/** XP from level L to L+1: 100 + 140(L−1) + 10(L−1)². L1→2 = 100, L2→3 = 250, L5→6 = 820, L10→11 = 2170, L29→30 = 9180. */
export function xpToNext(level: number): number {
  const k = Math.max(0, Math.trunc(level) - 1);
  return 100 + 140 * k + 10 * k * k;
}

/** Total XP needed to reach `level` from level 1. */
export function xpForLevel(level: number): number {
  let total = 0;
  for (let l = 1; l < Math.min(MAX_LEVEL, Math.trunc(level)); l++) total += xpToNext(l);
  return total;
}

export interface LevelInfo {
  level: number;
  /** XP into the current level. */
  into: number;
  /** XP the current level needs (0 at MAX_LEVEL). */
  need: number;
}

export function levelFromXp(xp: number): LevelInfo {
  let left = Math.max(0, Number.isFinite(xp) ? Math.floor(xp) : 0);
  let level = 1;
  while (level < MAX_LEVEL && left >= xpToNext(level)) { left -= xpToNext(level); level++; }
  return { level, into: level === MAX_LEVEL ? 0 : left, need: level === MAX_LEVEL ? 0 : xpToNext(level) };
}

// ---------------------------------------------------------------- run XP

/** What XP is computed from (career.ts fills it from the run summary). */
export interface XpInput {
  /** Combat and non-combat nodes cleared, by act. */
  nodesByAct: readonly number[];
  elites: number;
  /** Act bosses killed, by act number. */
  bosses: readonly ActNumber[];
  objectives: number;
  kills: number;
  score: number;
  won: boolean;
  tier: number;
  daily: boolean;
  /** RunMods.xpMul (chips, tier). */
  xpMul: number;
}

/**
 * XP table. Intent: depth matters most (a node in act 3 is worth 3 in act 1),
 * kills and score add a little so a good run feels rewarded, a win is a big
 * spike. Typical: death at act 1 step 2 ≈ 110 XP (a level, the first time);
 * death at act 1 step 4 ≈ 300–350; reaching act 2 ≈ 700; a win ≈ 3000 before
 * multipliers.
 */
export const XP_TABLE = {
  /** Per node cleared, × the act. */
  node: 30,
  elite: 30,
  /** Per boss, × its act. */
  boss: 150,
  objective: 40,
  /** Per kill, capped at killCap. */
  kill: 1,
  killCap: 300,
  /** Per 100 points of score, capped at scoreCap. */
  per100Score: 1,
  scoreCap: 200,
  win: 500,
  /** Daily runs earn 20% more. */
  dailyMul: 1.2,
} as const;

export interface XpBreakdown { lines: { label: string; xp: number }[]; total: number }

export function runXp(i: XpInput): XpBreakdown {
  const lines: { label: string; xp: number }[] = [];
  const nodes = i.nodesByAct.reduce((s, n, a) => s + n * XP_TABLE.node * (a + 1), 0);
  if (nodes) lines.push({ label: 'Rooms cleared', xp: nodes });
  if (i.elites) lines.push({ label: 'Elites', xp: i.elites * XP_TABLE.elite });
  const bosses = i.bosses.reduce((s, a) => s + XP_TABLE.boss * a, 0);
  if (bosses) lines.push({ label: 'Bosses', xp: bosses });
  if (i.objectives) lines.push({ label: 'Challenges', xp: i.objectives * XP_TABLE.objective });
  const kills = Math.min(XP_TABLE.killCap, i.kills * XP_TABLE.kill);
  if (kills) lines.push({ label: 'Kills', xp: kills });
  const score = Math.min(XP_TABLE.scoreCap, Math.floor(i.score / 100) * XP_TABLE.per100Score);
  if (score) lines.push({ label: 'Score', xp: score });
  if (i.won) lines.push({ label: 'Victory', xp: XP_TABLE.win });
  const base = lines.reduce((s, l) => s + l.xp, 0);
  const mul = Math.max(0, i.xpMul) * (i.daily ? XP_TABLE.dailyMul : 1);
  const total = Math.round(base * mul);
  if (total !== base) lines.push({ label: `Bonus ×${mul.toFixed(2)}`, xp: total - base });
  return { lines, total };
}

// ---------------------------------------------------------------- the unlock track

export type UnlockKind = 'chip' | 'slot' | 'perkPool' | 'biome' | 'objective' | 'startBonus' | 'feature' | 'skin' | 'title';
export interface Unlock { kind: UnlockKind; id: string; label: string }

/** Features gated on the track (the hangar shows them greyed with their level). */
export type Feature = 'hangar' | 'locker' | 'daily' | 'overclock' | 'challenges';

const u = (kind: UnlockKind, id: string, label: string): Unlock => ({ kind, id, label });

/**
 * Level → what it unlocks. Level 1 is the starting kit. Slots come every 2–5
 * levels (2 base + 7 = 9 at level 24) so chip choices stay tight for a while;
 * past 24 the track is cosmetics and titles.
 */
export const UNLOCK_TRACK: Readonly<Record<number, readonly Unlock[]>> = {
  1: [u('feature', 'hangar', 'Hangar'), u('feature', 'challenges', 'Achievements'), u('chip', 'sprinter', 'Chip: Sprinter'),
    u('chip', 'spare-cell', 'Chip: Spare Cell'), u('perkPool', 'base', 'Base perks')],
  2: [u('feature', 'locker', 'Gun locker'), u('chip', 'scrapper', 'Chip: Scrapper'), u('skin', 'arm-tape', 'Arm wrap: Grip Tape')],
  3: [u('slot', 'slot-3', '3rd chip slot'), u('chip', 'feather', 'Chip: Feather'), u('startBonus', 'nest-egg', 'Start bonus: Nest Egg')],
  4: [u('objective', 'headhunter', 'Challenge rooms: Headhunter'), u('chip', 'buffer', 'Chip: Buffer')],
  5: [u('feature', 'daily', 'Daily run'), u('chip', 'steady-hands', 'Chip: Steady Hands'), u('skin', 'gun-brass', 'Gun finish: Brass')],
  6: [u('slot', 'slot-4', '4th chip slot'), u('perkPool', 'kinetic', 'Perk pool: Kinetic')],
  7: [u('biome', 'glasshouse', 'Act I biome: Glasshouse'), u('chip', 'amplifier', 'Chip: Amplifier')],
  8: [u('feature', 'overclock', 'Overclock (one slot over, −1 health)'), u('startBonus', 'thick-hide', 'Start bonus: Thick Hide')],
  9: [u('slot', 'slot-5', '5th chip slot'), u('chip', 'marksman', 'Chip: Marksman')],
  10: [u('perkPool', 'arsenal', 'Perk pool: Arsenal'), u('skin', 'arm-carbon', 'Arm wrap: Carbon')],
  11: [u('chip', 'medkit', 'Chip: Medkit'), u('objective', 'combo', 'Challenge rooms: Chain')],
  12: [u('startBonus', 'head-start', 'Start bonus: Head Start'), u('chip', 'kinetic-loader', 'Chip: Kinetic Loader')],
  13: [u('slot', 'slot-6', '6th chip slot'), u('biome', 'undercroft', 'Act II biome: Undercroft')],
  14: [u('perkPool', 'salvage', 'Perk pool: Salvage'), u('chip', 'merchant', 'Chip: Merchant')],
  15: [u('chip', 'twin-thrust', 'Chip: Twin Thrust'), u('skin', 'gun-neon', 'Gun finish: Neon')],
  16: [u('startBonus', 'spare-words', 'Start bonus: Spare Words'), u('objective', 'speedrun', 'Challenge rooms: Blitz')],
  17: [u('slot', 'slot-7', '7th chip slot'), u('chip', 'lucky-coil', 'Chip: Lucky Coil')],
  18: [u('chip', 'glass-lens', 'Chip: Glass Lens'), u('skin', 'arm-chrome', 'Arm wrap: Chrome')],
  19: [u('biome', 'skyworks', 'Act III biome: Skyworks'), u('chip', 'drafter', 'Chip: Drafter')],
  20: [u('chip', 'rewind', 'Chip: Rewind'), u('skin', 'gun-obsidian', 'Gun finish: Obsidian')],
  21: [u('skin', 'gun-camo', 'Gun finish: Camo')],
  22: [u('slot', 'slot-8', '8th chip slot'), u('chip', 'editor', 'Chip: Editor')],
  23: [u('chip', 'overclock-core', 'Chip: Overclock Core'), u('title', 'veteran', 'Title: Veteran')],
  24: [u('slot', 'slot-9', '9th chip slot'), u('startBonus', 'rare-find', 'Start bonus: Rare Find')],
  25: [u('skin', 'arm-frost', 'Arm wrap: Frost')],
  26: [u('skin', 'arm-ember', 'Arm wrap: Ember')],
  27: [u('title', 'ace', 'Title: Ace')],
  28: [u('skin', 'gun-prism', 'Gun finish: Prism')],
  29: [u('skin', 'gun-aurora', 'Gun finish: Aurora')],
  30: [u('title', 'wordsmith', 'Title: Wordsmith'), u('skin', 'pilot-crown', 'Visor: Crown')],
};

/** Every unlock up to and including `level`. */
export function unlocksUpTo(level: number): Unlock[] {
  const out: Unlock[] = [];
  for (let l = 1; l <= Math.min(MAX_LEVEL, level); l++) out.push(...(UNLOCK_TRACK[l] ?? []));
  return out;
}

/** What reaching levels (from, to] unlocks: the level-up screen. */
export function unlocksBetween(fromLevel: number, toLevel: number): { level: number; unlocks: readonly Unlock[] }[] {
  const out: { level: number; unlocks: readonly Unlock[] }[] = [];
  for (let l = fromLevel + 1; l <= Math.min(MAX_LEVEL, toLevel); l++) out.push({ level: l, unlocks: UNLOCK_TRACK[l] ?? [] });
  return out;
}

/** The next level that unlocks something of `kind` (for "next chip slot at level 9"), or null. */
export function nextUnlockOf(level: number, kind: UnlockKind): { level: number; unlock: Unlock } | null {
  for (let l = level + 1; l <= MAX_LEVEL; l++) {
    const x = (UNLOCK_TRACK[l] ?? []).find((q) => q.kind === kind);
    if (x) return { level: l, unlock: x };
  }
  return null;
}

/** The next level that unlocks anything, and what (labels joined), for "next: Gun locker at level 2"; null at the top. */
export function nextUnlock(level: number): { level: number; name: string } | null {
  for (let l = Math.max(1, Math.trunc(level)) + 1; l <= MAX_LEVEL; l++) {
    const us = UNLOCK_TRACK[l] ?? [];
    if (us.length) return { level: l, name: us.map((x) => x.label).join(', ') };
  }
  return null;
}

/** One line of the end-of-run XP reveal: the bar before and after it, and the levels it crossed. */
export interface RevealStep { label: string; xp: number; from: LevelInfo; to: LevelInfo; levelUps: number[] }

/**
 * The level-up reveal: starting at `xpBefore`, each XP line in turn moves the bar (from → to)
 * and names the levels it crossed, so the screen can fill the bar line by line and stop on
 * each new level.
 */
export function levelUpReveal(xpBefore: number, lines: readonly { label: string; xp: number }[]): RevealStep[] {
  let xp = Math.max(0, xpBefore);
  return lines.map((l) => {
    const from = levelFromXp(xp);
    xp += l.xp;
    const to = levelFromXp(xp);
    const levelUps: number[] = [];
    for (let lv = from.level + 1; lv <= to.level; lv++) levelUps.push(lv);
    return { label: l.label, xp: l.xp, from, to, levelUps };
  });
}
