// Scrap (the in-run currency), workshop prices and heal rules.
//
// Intent: an average run affords about 2–3 workshop buys per act (tested by a
// simulated run in tests/game/progress/economy.test.ts). Scrap comes mostly
// from clearing rooms (so choosing Elite and Challenge nodes pays), then from
// kills of real threats (swarm pay nothing on their own: no farming), then from
// combos. Income and prices both grow by act, so act 3 buys cost more and pay
// for themselves.
//
// Pips: they still mostly do not come back. A cleared room adds a third of a
// pip (patches); Rest heals 2; an act boss heals 2; a workshop sells pips.
//
// Pure: the rng is injected.

import type { ActNumber } from './acts';
import { draftPerks, type DraftContext } from './draft';
import type { ModNumbers } from './mods';
import type { Rarity } from './perks';
import type { NodeType } from './runmap';
import { intIn, type Rng } from './rng';

// ---------------------------------------------------------------- income

/**
 * Scrap per kill by kind (sim SpawnKind names). Flat 1: act 2–3 rosters are heavier, not more numerous, so
 * kill income stays level and the act factor on clears carries the growth. Swarm and splitlings: 0, so a
 * swarm room is not a farm; the boss pays through its clear.
 */
export const KILL_SCRAP: Readonly<Record<string, number>> = {
  chaser: 1, shooter: 1, shield: 1, swarm: 0, bomber: 1, sniper: 1, splitter: 1, splitling: 0, charger: 1, healer: 1, boss: 0,
};
/** Extra scrap for a ranked kill. */
export const RANK_SCRAP: Readonly<Record<'elite' | 'miniboss', number>> = { elite: 2, miniboss: 6 };
/** Scrap for clearing a node, before the act factor: Elite pays 2.4× a Fight for its risk. */
export const CLEAR_SCRAP: Readonly<Record<'fight' | 'elite' | 'challenge' | 'boss', number>> = { fight: 5, elite: 12, challenge: 6, boss: 16 };
/** Clearing without losing a pip. */
export const CLEAN_SCRAP = 3;
/** Completing a challenge objective. */
export const OBJECTIVE_SCRAP = 12;
/** Scrap when a combo ends: per full 10 kills chained. */
export const COMBO_SCRAP_PER_10 = 3;
/** Income grows 70% an act (kills, combos and clears alike): act 3 rooms pay 2.4×, well ahead of prices. 1.4× (about two buys a visit). */
export const INCOME_PER_ACT = 0.7;
/** Paid instead of a draft when no perk is eligible (everything capped). */
export const EMPTY_DRAFT_SCRAP = 25;

const actIncome = (act: ActNumber) => 1 + INCOME_PER_ACT * (act - 1);
const pay = (x: number, scrapMul: number) => Math.max(0, Math.round(x * scrapMul));

export function killScrap(kind: string, rank: 'elite' | 'miniboss' | undefined, scrapMul = 1, act: ActNumber = 1): number {
  return pay(((KILL_SCRAP[kind] ?? 1) + (rank ? RANK_SCRAP[rank] : 0)) * actIncome(act), scrapMul);
}

export function comboScrap(combo: number, scrapMul = 1, act: ActNumber = 1): number {
  return pay(Math.floor(Math.max(0, combo) / 10) * COMBO_SCRAP_PER_10 * actIncome(act), scrapMul);
}

export function clearScrap(node: 'fight' | 'elite' | 'challenge' | 'boss', act: ActNumber, clean: boolean, scrapMul = 1): number {
  return pay((CLEAR_SCRAP[node] + (clean ? CLEAN_SCRAP : 0)) * actIncome(act), scrapMul);
}

export function objectiveScrap(act: ActNumber, scrapMul = 1): number {
  return pay(OBJECTIVE_SCRAP * actIncome(act), scrapMul);
}

export interface CacheReward { scrap: number; perkFloor: Rarity | null }

/** A Cache: 30–45 scrap × the act factor; 35% of caches also hold a perk draft (rare or better). */
export function cacheReward(rng: Rng, act: ActNumber, scrapMul = 1): CacheReward {
  const scrap = pay(intIn(rng, 30, 45) * actIncome(act), scrapMul);
  return { scrap, perkFloor: rng.next() < 0.35 ? 'rare' : null };
}

// ---------------------------------------------------------------- the workshop

/** Base prices (act 1, no discount). Intent in comments. */
export const BASE_PRICES = {
  /** One pip: cheap enough to be the common buy, dear enough that Rest matters. */
  heal: 40,
  /** +1 max pip (and fill it): once per visit. */
  maxPip: 80,
  /** Reroll the shelf. */
  reroll: 12,
  /** EXTRA PICK: one more PICK A CHANGE, now (the hook, so priced like a good perk). */
  change: 45,
  /** TUNE-UP: the gun's first effect hits TUNE_EFFECT_MUL harder (or its damage TUNE_DAMAGE_MUL with none); dearer each time. */
  tune: 40,
  perk: { common: 40, rare: 60, epic: 90, legendary: 150 } as Readonly<Record<Rarity, number>>,
  /** RARE PICK: an EXTRA PICK of WILD and FRAME cards (the run-changing ones), once a visit. */
  rarePick: 70,
  /** FULL HEAL: back to full health, once a visit, when two or more are missing (dearer than one heal, cheaper than three). */
  fullHeal: 100,
  /** A REROLL on any PICK A CHANGE once its free rerolls are spent (× the act's prices; ×1.5 each time on the same screen). */
  pickReroll: 15,
} as const;
/** Score for each scrap still held when the run ends: hoarding pays a little, spending usually pays more. */
export const SCRAP_POINTS = 20;
/** Prices grow 20% an act (income grows 70%: a later visit affords about two buys). */
export const PRICE_PER_ACT = 0.2;
/** Pips a workshop sells per visit. */
export const HEALS_PER_VISIT = 2;
/** A TUNE-UP: the gun's first effect × this (its power), or its damage × TUNE_DAMAGE_MUL when it has none. */
export const TUNE_EFFECT_MUL = 1.3;
export const TUNE_DAMAGE_MUL = 1.15;
/** Effects a TUNE-UP strengthens, best first: the ones that deal damage (a slow-time or a magnet is left as it is). */
export const TUNE_KINDS: readonly string[] = ['explode', 'burn', 'shock', 'poison', 'zone', 'gasCloud', 'corpseExplode', 'split', 'ricochet', 'summonTurret', 'summonDrone', 'summonPet', 'summonOrbs', 'rampDamage', 'damageBoost', 'mark'];
/** The effect a TUNE-UP strengthens on a gun with `effects` (its tags), or undefined: then the gun's damage. */
export function tuneTarget(effects: readonly string[] | undefined): string | undefined {
  return TUNE_KINDS.find((k) => effects?.includes(k));
}
/** Each TUNE-UP or EXTRA PICK bought at a workshop costs this much more than the one before it there. */
export const REPEAT_PRICE_MUL = 1.3;
/** Perks on the shelf. */
export const SHELF_SIZE = 3;

export interface Prices { heal: number; maxPip: number; reroll: number; change: number; tune: number; fullHeal: number; rarePick: number; perk: Record<Rarity, number> }

export function workshopPrices(act: ActNumber, priceMul = 1): Prices {
  const f = (1 + PRICE_PER_ACT * (act - 1)) * priceMul;
  const p = (x: number) => Math.max(1, Math.round(x * f));
  return {
    heal: p(BASE_PRICES.heal), maxPip: p(BASE_PRICES.maxPip), reroll: p(BASE_PRICES.reroll), change: p(BASE_PRICES.change), tune: p(BASE_PRICES.tune), fullHeal: p(BASE_PRICES.fullHeal), rarePick: p(BASE_PRICES.rarePick),
    perk: { common: p(BASE_PRICES.perk.common), rare: p(BASE_PRICES.perk.rare), epic: p(BASE_PRICES.perk.epic), legendary: p(BASE_PRICES.perk.legendary) },
  };
}

export interface Workshop {
  act: ActNumber;
  prices: Prices;
  /** Perk ids for sale; one bought stays in its place as SOLD (sold), so the keys never move during a visit. */
  shelf: string[];
  /** Perks bought from this shelf. */
  sold?: string[];
  healsLeft: number;
  maxPipLeft: number;
  rerolls: number;
  /** EXTRA PICKs bought here (each draws its own cards). */
  picks?: number;
  /** TUNE-UPs bought here. */
  tunes?: number;
  /** FULL HEALs bought here (one a visit). */
  fullHeals?: number;
  /** RARE PICKs bought here (one a visit). */
  rare?: number;
}

/** A PICK A CHANGE reroll past the free ones, in act `act`, after `paid` paid rerolls on this screen. */
export function pickRerollScrap(act: ActNumber, paid: number, priceMul = 1): number {
  return Math.max(1, Math.round(BASE_PRICES.pickReroll * (1 + PRICE_PER_ACT * (act - 1)) * priceMul * 1.5 ** Math.max(0, paid)));
}
/** The most a FULL HEAL may be bought at one visit. */
export const FULL_HEALS_PER_VISIT = 1;

/** A workshop's stock: the shelf is a draft with +1 luck (shops lean rarer than room drafts). */
export function openWorkshop(rng: Rng, act: ActNumber, draft: DraftContext, priceMul = 1): Workshop {
  const shelf = draftPerks(rng, { ...draft, luck: (draft.luck ?? 0) + 1, choices: SHELF_SIZE, pity: 0 }).offers;
  return { act, prices: workshopPrices(act, priceMul), shelf, healsLeft: HEALS_PER_VISIT, maxPipLeft: 1, rerolls: 0 };
}

export type WorkshopBuy =
  | { t: 'heal' } | { t: 'fullHeal' } | { t: 'rarePick' } | { t: 'maxPip' } | { t: 'change' } | { t: 'tune' } | { t: 'reroll' } | { t: 'perk'; id: string; rarity: Rarity };

/** Price of a buy at this workshop; rerolls get 50% dearer each time. */
export function priceOf(w: Workshop, b: WorkshopBuy): number {
  switch (b.t) {
    case 'heal': return w.prices.heal;
    case 'rarePick': return w.prices.rarePick ?? Math.round(w.prices.change * BASE_PRICES.rarePick / BASE_PRICES.change);
    case 'fullHeal': return w.prices.fullHeal ?? Math.round(w.prices.heal * BASE_PRICES.fullHeal / BASE_PRICES.heal);
    case 'maxPip': return w.prices.maxPip;
    case 'change': return Math.round(w.prices.change * REPEAT_PRICE_MUL ** (w.picks ?? 0));
    case 'tune': return Math.round(w.prices.tune * REPEAT_PRICE_MUL ** (w.tunes ?? 0));
    case 'reroll': return Math.round(w.prices.reroll * 1.5 ** w.rerolls);
    case 'perk': return w.prices.perk[b.rarity];
  }
}

/** Why a buy is not possible right now, or null when it is. */
export function cannotBuy(w: Workshop, b: WorkshopBuy, scrap: number, pips: number, maxPips: number): string | null {
  if (priceOf(w, b) > scrap) return 'not enough scrap';
  if (b.t === 'heal' && w.healsLeft <= 0) return 'sold out';
  if (b.t === 'heal' && pips >= maxPips) return 'full health';
  if (b.t === 'fullHeal' && (w.fullHeals ?? 0) >= FULL_HEALS_PER_VISIT) return 'sold out';
  if (b.t === 'rarePick' && (w.rare ?? 0) >= 1) return 'sold out';
  if (b.t === 'fullHeal' && pips > maxPips - 2) return pips >= maxPips ? 'full health' : 'for 2 or more missing';
  if (b.t === 'maxPip' && w.maxPipLeft <= 0) return 'sold out';
  if (b.t === 'perk' && !w.shelf.includes(b.id)) return 'not on the shelf';
  if (b.t === 'perk' && (w.sold ?? []).includes(b.id)) return 'sold';
  return null;
}

// ---------------------------------------------------------------- health

export interface Health {
  pips: number;
  maxPips: number;
  /** Fractions of a pip banked from room clears (healOnClear); a whole one becomes a pip. */
  patches: number;
}

/**
 * Act I's cleared combat rooms heal to at least this much health (on top of their own +1): the first act's catch-up,
 * so a player still learning to dodge reaches the Warden (acts II and III ask for the dodging).
 */
export const CLEAR_HEAL_FLOOR = 3;

/**
 * After a cleared combat room: add healOnClear patches; whole patches become pips. Nothing banks while full: a clear
 * heals its own +1 and never more (a row of clean rooms does not save up a refill).
 */
export function healAfterClear(h: Health, mods: Pick<ModNumbers, 'healOnClear'>, floor = 0): Health {
  let { pips, patches } = h;
  patches += Math.max(0, mods.healOnClear);
  while (patches >= 1 - 1e-9 && pips < h.maxPips) { pips++; patches -= 1; }
  // A player the room hurt badly leaves it with `floor` at least (one who was barely touched sees no change).
  if (pips > 0) pips = Math.max(pips, Math.min(h.maxPips, floor));
  return { pips, maxPips: h.maxPips, patches: pips >= h.maxPips ? 0 : Math.max(0, Math.min(1 - 1e-9, patches)) };
}

/** After an act boss. */
export function healAfterBoss(h: Health, mods: Pick<ModNumbers, 'healOnBoss'>): Health {
  return { ...h, pips: Math.min(h.maxPips, h.pips + Math.max(0, Math.round(mods.healOnBoss))) };
}

/** A Rest's third choice: heal AND +1 max health for this much scrap (× the act's prices). */
export const REST_BOTH_PRICE = 60;
export const restBothPrice = (act: ActNumber, priceMul = 1): number => Math.max(1, Math.round(REST_BOTH_PRICE * (1 + PRICE_PER_ACT * (act - 1)) * priceMul));

export type RestChoice = 'heal' | 'fortify' | 'both';
/** Hard ceiling on max pips (mods.ts CLAMPS.maxPips). */
export const MAX_PIPS = 9;

/** A Rest: heal restHeal pips, or fortify (+1 max pip, and that pip filled). */
export function rest(h: Health, choice: RestChoice, mods: Pick<ModNumbers, 'restHeal'>): Health {
  if (choice === 'both') return rest(rest(h, 'fortify', mods), 'heal', mods);
  if (choice === 'heal') return { ...h, pips: Math.min(h.maxPips, h.pips + Math.max(0, Math.round(mods.restHeal))) };
  const maxPips = Math.min(MAX_PIPS, h.maxPips + 1);
  return { ...h, maxPips, pips: Math.min(maxPips, h.pips + (maxPips > h.maxPips ? 1 : 0)) };
}

/**
 * Max pips changed (a perk, a chip, overclock): gaining max adds as many pips;
 * losing it clamps (never below 1 pip).
 */
export function setMaxPips(h: Health, maxPips: number): Health {
  const m = Math.max(1, Math.min(MAX_PIPS, Math.round(maxPips)));
  const gain = Math.max(0, m - h.maxPips);
  return { ...h, maxPips: m, pips: Math.max(1, Math.min(m, h.pips + gain)) };
}

/** True for the node types that are rooms with enemies (they pay clearScrap and heal patches). */
export function nodeIsCombat(t: NodeType): t is 'fight' | 'elite' | 'challenge' {
  return t === 'fight' || t === 'elite' || t === 'challenge';
}
