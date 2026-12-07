// The perk draft: a cache, an event or a start bonus shows `choices` perks
// (3 by default) and the player takes one (the workshop's shelf is drawn the same way). Seeded: the same rng and context give the same
// offers. Rules:
// - only eligible perks: pool unlocked, under its stack cap, its requirements
//   met (other perks, the gun's tags, the act), not excluded by an owned perk;
// - no duplicates within one offer;
// - rarity is rolled per slot from RARITY_WEIGHTS (shifted by act and luck),
//   then a perk of that rarity by its weight;
// - pity: after PITY_AFTER drafts in a row with nothing epic or better, the next
//   draft's first slot is epic or better (when one is eligible);
// - a reward with a rarity floor (a cache, an event) sets it for the first slot; when nothing that rare is
//   eligible, the rarest that is;
// - a reroll draws a fresh offer that avoids the current one when it can.
//
// Pure: the rng is injected.

import { gunMatches, type GunTags } from './mods';
import { PERKS, RARITIES, type Perk, type PerkPool, type Rarity } from './perks';
import { pickWeighted, type Rng } from './rng';

/**
 * Base rarity weights (out of 100). Intent: about 1 draft in 3 shows something
 * epic or better by chance alone in act 1; a legendary turns up about once a run.
 */
export const RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 62, rare: 27, epic: 9, legendary: 2 };
/** Added per act after the first: later drafts lean rarer so act 3 builds come together. */
export const ACT_SHIFT: Readonly<Record<Rarity, number>> = { common: -8, rare: 4, epic: 3, legendary: 1 };
/** Each point of rarityLuck multiplies the non-common weights by (1 + this). */
export const LUCK_STEP: Readonly<Record<Rarity, number>> = { common: 0, rare: 0.25, epic: 0.4, legendary: 0.6 };
/** Drafts in a row with nothing epic or better before the next is guaranteed one. */
export const PITY_AFTER = 4;

const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };
export const rarityRank = (r: Rarity): number => RANK[r];

export interface DraftContext {
  /** Perks owned, by id → stacks. */
  owned: Readonly<Record<string, number>>;
  /** Perk pools unlocked (xp.ts). */
  pools: readonly PerkPool[];
  /** Act 1–3. */
  act: number;
  /** The gun in hand; synergy perks need a match. Absent: synergy perks are not offered. */
  gun?: GunTags;
  /** RunMods.rarityLuck. */
  luck?: number;
  /** RunMods.draftChoices (default 3). */
  choices?: number;
  /** Drafts in a row so far with nothing epic or better (RunProgress.pity). */
  pity?: number;
  /** The first slot is at least this rare (Elite: rare, Boss: epic). */
  floor?: Rarity;
  /** Never offer these (the reroll passes the current offer). */
  avoid?: readonly string[];
}

export interface Draft {
  offers: string[];
  /** The pity counter after this draft (store it back on the run). */
  pity: number;
}

/** True when perk `p` may be offered in `ctx` (ignores avoid). */
export function isEligible(p: Perk, ctx: DraftContext): boolean {
  if (!ctx.pools.includes(p.pool)) return false;
  if ((ctx.owned[p.id] ?? 0) >= p.maxStacks) return false;
  if (p.minAct !== undefined && ctx.act < p.minAct) return false;
  if (p.requiresPerk && !p.requiresPerk.some((id) => (ctx.owned[id] ?? 0) > 0)) return false;
  if (p.requiresGun && !(ctx.gun && gunMatches(p.requiresGun, ctx.gun))) return false;
  if (p.excludes && p.excludes.some((id) => (ctx.owned[id] ?? 0) > 0)) return false;
  return true;
}

export function eligiblePerks(ctx: DraftContext): Perk[] {
  return PERKS.filter((p) => isEligible(p, ctx));
}

/** Rarity weights for an act and luck (never negative). */
export function rarityWeights(act: number, luck = 0): Record<Rarity, number> {
  const a = Math.max(0, Math.min(2, Math.trunc(act) - 1));
  const out = {} as Record<Rarity, number>;
  for (const r of RARITIES) out[r] = Math.max(0, (RARITY_WEIGHTS[r] + ACT_SHIFT[r] * a) * (1 + LUCK_STEP[r] * Math.max(0, luck)));
  return out;
}

/** Draws one offer. */
export function draftPerks(rng: Rng, ctx: DraftContext): Draft {
  const choices = Math.max(1, Math.trunc(ctx.choices ?? 3));
  const avoid = new Set(ctx.avoid ?? []);
  let pool = eligiblePerks(ctx).filter((p) => !avoid.has(p.id));
  // Too few left to avoid the old offer entirely: allow it back rather than show less.
  if (pool.length < choices && avoid.size > 0) pool = eligiblePerks(ctx);
  const weights = rarityWeights(ctx.act, ctx.luck ?? 0);
  const pity = Math.max(0, ctx.pity ?? 0);
  const offers: Perk[] = [];
  for (let slot = 0; slot < choices; slot++) {
    const left = pool.filter((p) => !offers.includes(p));
    if (left.length === 0) break;
    let minRank = 0;
    if (slot === 0 && ctx.floor) minRank = RANK[ctx.floor];
    if (slot === 0 && pity >= PITY_AFTER) minRank = Math.max(minRank, RANK.epic);
    // Nothing that rare is left: the rarest that is (never a plain draw instead of a promised floor).
    if (!left.some((p) => RANK[p.rarity] >= minRank)) minRank = Math.max(...left.map((p) => RANK[p.rarity]));
    const present = RARITIES.filter((r) => RANK[r] >= minRank && left.some((p) => p.rarity === r));
    const rarity = pickWeighted(rng, present, (r) => weights[r]) ?? present[0]!;
    const perk = pickWeighted(rng, left.filter((p) => p.rarity === rarity), (p) => p.weight ?? 1)!;
    offers.push(perk);
  }
  const hit = offers.some((p) => RANK[p.rarity] >= RANK.epic);
  return { offers: offers.map((p) => p.id), pity: hit ? 0 : pity + 1 };
}

/** A new offer avoiding the current one (spends a reroll: the caller checks and counts). */
export function rerollDraft(rng: Rng, ctx: DraftContext, current: Draft): Draft {
  return draftPerks(rng, { ...ctx, avoid: [...(ctx.avoid ?? []), ...current.offers] });
}

/**
 * Takes perk `id` from `draft`: the new owned map. Throws when `id` was not
 * offered or is no longer eligible (a stale UI click).
 */
export function takePerk(owned: Readonly<Record<string, number>>, draft: Draft, id: string, ctx: DraftContext): Record<string, number> {
  if (!draft.offers.includes(id)) throw new Error(`perk ${id} was not offered`);
  const p = PERKS.find((x) => x.id === id);
  if (!p || !isEligible(p, { ...ctx, owned })) throw new Error(`perk ${id} cannot be taken now`);
  return { ...owned, [id]: (owned[id] ?? 0) + 1 };
}
