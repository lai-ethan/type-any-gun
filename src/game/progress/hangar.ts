// Hangar copy the screens need: why a tab is locked ("Reach level 2 to
// open the Gun locker") and what a difficulty tier means in full (the twist it
// adds, the ones it keeps, what it pays, how it unlocks).
//
// Pure data.

import { MAX_TIER, TIERS, clampTier, tierMods } from './difficulty';
import { MAX_LEVEL, UNLOCK_TRACK, type Feature } from './xp';

/** The hangar's tabs (screens.ts HangarTab restated, so this stays free of DOM code). */
export type HangarTabId = 'loadout' | 'locker' | 'challenges' | 'stats' | 'daily';

/** The feature each gated tab waits on; tabs not listed are always open. */
const TAB_FEATURE: Partial<Record<HangarTabId, Feature>> = { locker: 'locker', challenges: 'challenges', daily: 'daily' };

/** The level a feature unlocks at on the track, or null if it is not on it. */
export function featureLevel(f: Feature): number | null {
  for (let l = 1; l <= MAX_LEVEL; l++) {
    if ((UNLOCK_TRACK[l] ?? []).some((x) => x.kind === 'feature' && x.id === f)) return l;
  }
  return null;
}

/** The feature's label on the track ("Gun locker"). */
function featureLabel(f: Feature): string {
  for (let l = 1; l <= MAX_LEVEL; l++) {
    const x = (UNLOCK_TRACK[l] ?? []).find((q) => q.kind === 'feature' && q.id === f);
    if (x) return x.label;
  }
  return f;
}

/**
 * Why `tab` is locked for a pilot at `level` ("Reach level 2 to open the
 * Gun locker"), or null when it is open. Without `level` it always gives the
 * reason for a gated tab (for a tooltip on a tab already known to be locked).
 */
export function lockReason(tab: HangarTabId, level?: number): string | null {
  const f = TAB_FEATURE[tab];
  if (!f) return null;
  const at = featureLevel(f);
  if (at === null) return null;
  if (level !== undefined && level >= at) return null;
  return `${featureLabel(f).toUpperCase()} · OPENS AT LV ${at} · RUNS EARN XP`;
}

/** The short mark a locked tab wears on itself ("LV 2"), or null when it is open. */
export function lockLabel(tab: HangarTabId, level?: number): string | null {
  const f = TAB_FEATURE[tab];
  const at = f ? featureLevel(f) : null;
  if (at === null || (level !== undefined && level >= at)) return null;
  return `LV ${at}`;
}

export interface TierDetails {
  level: number;
  name: string;
  /** The twist this tier adds. */
  twist: string;
  /** The twists it keeps from the tiers below ("Hardened: Enemies have 10% more hp"), lowest first. */
  keeps: string[];
  /** XP and score multipliers over Standard (1 at tier 0). */
  xpMul: number;
  scoreMul: number;
  /** "+52% XP · +33% score", or 'Base XP and score' at tier 0. */
  payLine: string;
  /** How it unlocks: '' at tier 0, else "Win a run on Pack Tactics (tier 3)". */
  unlock: string;
}

const pct = (m: number): string => `+${Math.round((m - 1) * 100)}%`;

/** Everything the tier picker can say about `tier`. */
export function tierDetails(tier: number): TierDetails {
  const t = TIERS[clampTier(tier)]!;
  const m = tierMods(t.level);
  const xpMul = m.xpMul ?? 1;
  const scoreMul = m.scoreMul ?? 1;
  const below = TIERS[t.level - 1];
  return {
    level: t.level,
    name: t.name,
    twist: t.twist,
    keeps: TIERS.slice(1, t.level).map((x) => `${x.name}: ${x.twist}`),
    xpMul,
    scoreMul,
    payLine: t.level === 0 ? 'Base XP' : `${pct(xpMul)} XP · ${pct(scoreMul)} score`,
    unlock: below ? `Win on ${below.name}` : '',
  };
}

/** tierDetails for every tier, for the picker. */
export const allTierDetails = (): TierDetails[] => Array.from({ length: MAX_TIER + 1 }, (_, i) => tierDetails(i));
