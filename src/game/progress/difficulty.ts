// Difficulty tiers. Tier 0 is the game as designed; each higher tier keeps
// every twist below it and adds one named twist. Tier n+1 unlocks by winning a
// run (beating the act 3 boss) on tier n. Higher tiers pay more XP and score.
// Twists push on mixes, timing and economy, never on head count (rooms stay
// under the unit caps) and never on what the player may type.
//
// Pure data.

import type { ModDelta } from './mods';

export interface Tier {
  level: number;
  name: string;
  /** The twist this tier adds, for the tier picker. */
  twist: string;
  /** This tier's own delta (tierMods folds every tier up to the chosen one). */
  mods: ModDelta;
}

export const TIERS: readonly Tier[] = [
  { level: 0, name: 'Standard', twist: 'The run as designed', mods: {} },
  // Each tier's +15% XP and +10% score is the carrot that makes climbing worth it.
  { level: 1, name: 'Hardened', twist: 'Enemies have 10% more hp', mods: { enemyHpMul: 1.1, xpMul: 1.15, scoreMul: 1.1 } },
  { level: 2, name: 'Lean Times', twist: 'Room clears heal half as much; workshop prices +15%',
    mods: { healOnClear: -1 / 6, priceMul: 1.15, xpMul: 1.15, scoreMul: 1.1 } },
  { level: 3, name: 'Pack Tactics', twist: 'More elites, and more of them carry affixes',
    mods: { eliteChanceAdd: 0.08, affixChanceAdd: 0.15, xpMul: 1.15, scoreMul: 1.1 } },
  // 0.85 × 1.0 s boss tells = 0.85 s: still readable; TELL_MIN_S floors every tell.
  { level: 4, name: 'Short Fuse', twist: 'Tells are 15% shorter; enemies fire 10% faster',
    mods: { telegraphMul: 0.85, enemyFireRateMul: 1.1, xpMul: 1.15, scoreMul: 1.1 } },
  { level: 5, name: 'Quickened', twist: 'Enemies and their shots move 10% faster',
    mods: { enemySpeedMul: 1.1, orbSpeedMul: 1.1, xpMul: 1.15, scoreMul: 1.1 } },
  { level: 6, name: 'Glass Pilot', twist: '−1 max health; bosses have 15% more hp',
    mods: { maxPips: -1, bossHpMul: 1.15, xpMul: 1.15, scoreMul: 1.1 } },
];

export const MAX_TIER = TIERS.length - 1;

const pctUp = (m: number): string => `${m >= 1 ? '+' : '−'}${Math.round(Math.abs(m - 1) * 100)}%`;
const pctAdd = (a: number): string => `${a >= 0 ? '+' : '−'}${Math.round(Math.abs(a) * 100)}%`;

/**
 * Exactly what a delta changes, terse caps fragments in a fixed order ("ENEMIES +10% HEALTH", "SHOP +15%"); score last,
 * XP left out (the pay line says it). Every field a tier uses is said: a tier never changes what its line does not name.
 */
export function heatChanges(m: ModDelta): string[] {
  const out: string[] = [];
  const both = m.enemySpeedMul !== undefined && m.orbSpeedMul !== undefined && m.enemySpeedMul === m.orbSpeedMul;
  if (m.maxPips !== undefined) out.push(`${m.maxPips > 0 ? '+' : '−'}${Math.abs(m.maxPips)} MAX HEALTH`);
  if (m.enemyHpMul !== undefined) out.push(`ENEMIES ${pctUp(m.enemyHpMul)} HEALTH`);
  if (m.bossHpMul !== undefined) out.push(`BOSSES ${pctUp(m.bossHpMul)} HEALTH`);
  if (m.healOnClear !== undefined) out.push(m.healOnClear < 0 ? `1 CLEAR IN ${Math.round(-1 / m.healOnClear)} HEALS NOTHING` : 'CLEARS HEAL MORE');
  if (m.priceMul !== undefined) out.push(`SHOP ${pctUp(m.priceMul)}`);
  if (m.eliteChanceAdd !== undefined) out.push(`ELITES ${pctAdd(m.eliteChanceAdd)}`);
  if (m.affixChanceAdd !== undefined) out.push(`AFFIXES ${pctAdd(m.affixChanceAdd)}`);
  if (m.telegraphMul !== undefined) out.push(`TELLS ${pctUp(m.telegraphMul)}`);
  if (m.enemyFireRateMul !== undefined) out.push(`ENEMY FIRE ${pctUp(m.enemyFireRateMul)}`);
  if (both) out.push(`ENEMIES AND SHOTS ${pctUp(m.enemySpeedMul!)} SPEED`);
  else {
    if (m.enemySpeedMul !== undefined) out.push(`ENEMIES ${pctUp(m.enemySpeedMul)} SPEED`);
    if (m.orbSpeedMul !== undefined) out.push(`SHOTS ${pctUp(m.orbSpeedMul)} SPEED`);
  }
  if (m.scoreMul !== undefined) out.push(`${pctUp(m.scoreMul)} SCORE`);
  return out;
}

/** Each tier's own line, terse caps: exactly what it adds ("ENEMIES +10% HEALTH · +10% SCORE"). HEAT n opens by winning on HEAT n − 1. */
export const HEAT_SAY: readonly string[] = TIERS.map((t) => (t.level === 0 ? 'AS DESIGNED' : heatChanges(t.mods).join(' · ')));
/** "HEAT 1 · ENEMIES +10% HEALTH · +10% SCORE": the tier's own twist. */
export const heatLine = (tier: number): string => `HEAT ${clampTier(tier)} · ${HEAT_SAY[clampTier(tier)] ?? ''}`;
/** Everything a run on `tier` changes, every tier below folded in ("HEAT 2 · ENEMIES +10% HEALTH · … · +21% SCORE"): the map header. */
export const heatRunLine = (tier: number): string => (clampTier(tier) === 0 ? 'HEAT 0 · AS DESIGNED' : `HEAT ${clampTier(tier)} · ${heatChanges(tierMods(tier)).join(' · ')}`);

/** A tier number clamped to [0, MAX_TIER]. */
export function clampTier(t: number): number {
  return Number.isFinite(t) ? Math.min(MAX_TIER, Math.max(0, Math.trunc(t))) : 0;
}

/** Every twist up to and including `tier`, as one delta (multiplicative fields multiplied, others added). */
export function tierMods(tier: number): ModDelta {
  const out: Record<string, number> = {};
  for (let i = 1; i <= clampTier(tier); i++) {
    for (const [k, v] of Object.entries(TIERS[i]!.mods)) {
      if (v === undefined) continue;
      out[k] = k.endsWith('Mul') ? (out[k] ?? 1) * v : (out[k] ?? 0) + v;
    }
  }
  return out as ModDelta;
}

/** The highest tier the player may pick: one above the highest won (−1 = none won yet). */
export function maxSelectableTier(highestWon: number): number {
  return clampTier(highestWon + 1);
}

/** The twists of every tier up to `tier`, for the run's intro card. */
export function twistsUpTo(tier: number): string[] {
  return TIERS.slice(1, clampTier(tier) + 1).map((t) => `${t.name}: ${t.twist}`);
}
