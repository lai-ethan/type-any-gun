// Core chips: passive modules equipped between runs in the hangar. The player
// has a limited number of slots (slotsForLevel grows them on the unlock track)
// and every chip costs 1–4 slots, so a loadout is a set of trade-offs: strong
// chips cost more slots, and a few are deliberate risks (Glass Lens). Chips
// never touch what the player may TYPE; they widen budget, body, economy and
// options.
//
// Overclock (unlocked at level 8): one slot over the limit is allowed at a
// price (mods.ts OVERCLOCK_PENALTY: −1 max pip, a slower patch heal).
//
// Pure data and validation.

import type { Hook, ModDelta, Synergy } from './mods';

export interface Chip {
  id: string;
  name: string;
  blurb: string;
  /** Slots it takes. Intent: 1 = a nudge, 2 = a solid pick, 3 = shapes a run, 4 = the centre of a build. */
  cost: number;
  mods: ModDelta;
  hooks?: Hook[];
  synergies?: Synergy[];
}

const C = (c: Chip): Chip => c;

export const CHIPS: readonly Chip[] = [
  C({ id: 'sprinter', name: 'Sprinter', blurb: '+5% move speed', cost: 1, mods: { speedMul: 1.05 } }),
  C({ id: 'feather', name: 'Feather', blurb: '+6% jump height', cost: 1, mods: { jumpMul: 1.06 } }),
  C({ id: 'scrapper', name: 'Scrapper', blurb: '+15% scrap', cost: 1, mods: { scrapMul: 1.15 } }),
  C({ id: 'scholar', name: 'Scholar', blurb: '+10% XP', cost: 1, mods: { xpMul: 1.1 } }),
  C({ id: 'steady-hands', name: 'Steady Hands', blurb: '10% tighter spread, 5% faster reload', cost: 1, mods: { spreadMul: 0.9, reloadSpeedMul: 1.05 } }),
  C({ id: 'spare-cell', name: 'Spare Cell', blurb: '+1 max health', cost: 2, mods: { maxPips: 1 } }),
  C({ id: 'buffer', name: 'Buffer', blurb: 'Start each room with a shield charge', cost: 2, mods: { startShield: 1 } }),
  C({ id: 'amplifier', name: 'Amplifier', blurb: '+8% gun power budget', cost: 2, mods: { budgetMul: 1.08 } }),
  C({ id: 'marksman', name: 'Marksman', blurb: 'Weak-point hits deal 25% more', cost: 2, mods: { critMul: 1.25 } }),
  C({ id: 'medkit', name: 'Medkit', blurb: 'Clearing a room heals 1/6 health more', cost: 2, mods: { healOnClear: 1 / 6 } }),
  C({ id: 'merchant', name: 'Merchant', blurb: 'Workshop prices −15%', cost: 2, mods: { priceMul: 0.85 } }),
  C({ id: 'lucky-coil', name: 'Lucky Coil', blurb: 'Rarer perks show up in drafts', cost: 2, mods: { rarityLuck: 1 } }),
  C({ id: 'kinetic-loader', name: 'Kinetic Loader', blurb: 'Dashing refills half your magazine (every 4 s)', cost: 2, mods: {},
    hooks: [{ on: 'dash', do: 'ammoRefill', amount: 0.5, cooldownS: 4 }] }),
  C({ id: 'twin-thrust', name: 'Twin Thrust', blurb: 'Store one more dash', cost: 3, mods: { dashCharges: 1 } }),
  C({ id: 'glass-lens', name: 'Glass Lens', blurb: '+30% damage, −2 max health', cost: 3, mods: { damageMul: 1.3, maxPips: -2 } }),
  C({ id: 'drafter', name: 'Drafter', blurb: 'Drafts show 4 perks', cost: 3, mods: { draftChoices: 1 } }),
  C({ id: 'rewind', name: 'Rewind', blurb: 'Once per run, a killing hit leaves you at 1 health', cost: 3, mods: {},
    hooks: [{ on: 'lethal', do: 'revive', amount: 1, perRun: 1 }] }),
  C({ id: 'editor', name: 'Editor', blurb: 'Type two gun changes after every room', cost: 4, mods: { extraChanges: 1 } }),
  C({ id: 'overclock-core', name: 'Overclock Core', blurb: '+20% gun power budget, +5% fire rate', cost: 4, mods: { budgetMul: 1.2, fireRateMul: 1.05 } }),
];

export const CHIP_BY_ID: ReadonlyMap<string, Chip> = new Map(CHIPS.map((c) => [c.id, c]));

/** Slots before any slot unlock (the rest come from the unlock track, xp.ts). */
export const BASE_SLOTS = 2;
/** The most slots the track ever gives. */
export const MAX_SLOTS = 9;
/** Slots an overclocked loadout may run over by. */
export const OVERCLOCK_SLOTS = 1;

export interface LoadoutCheck {
  ok: boolean;
  /** Slots the chips take. */
  used: number;
  /** Slots available (not counting overclock). */
  slots: number;
  /** Over the limit by OVERCLOCK_SLOTS or less, with overclock allowed. */
  overclocked: boolean;
  errors: string[];
}

/**
 * Checks a loadout: every chip known, unlocked, at most once, and the total
 * cost within `slots` (or within slots + OVERCLOCK_SLOTS when `canOverclock`).
 */
export function validateLoadout(
  equipped: readonly string[], unlocked: ReadonlySet<string>, slots: number, canOverclock = false,
): LoadoutCheck {
  const errors: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const id of equipped) {
    const c = CHIP_BY_ID.get(id);
    if (!c) { errors.push(`unknown chip ${id}`); continue; }
    if (seen.has(id)) { errors.push(`${c.name} is equipped twice`); continue; }
    seen.add(id);
    if (!unlocked.has(id)) errors.push(`${c.name} is locked`);
    used += c.cost;
  }
  const limit = slots + (canOverclock ? OVERCLOCK_SLOTS : 0);
  if (used > limit) errors.push(`needs ${used} slots, ${slots} available${canOverclock ? ` (+${OVERCLOCK_SLOTS} overclocked)` : ''}`);
  return { ok: errors.length === 0, used, slots, overclocked: errors.length === 0 && used > slots, errors };
}

/**
 * Toggles chip `id` in a loadout: removes it if equipped; adds it if it fits,
 * otherwise returns the loadout unchanged with the reason. For the hangar UI.
 */
export function toggleChip(
  equipped: readonly string[], id: string, unlocked: ReadonlySet<string>, slots: number, canOverclock = false,
): { equipped: string[]; error: string | null } {
  if (equipped.includes(id)) return { equipped: equipped.filter((x) => x !== id), error: null };
  const next = [...equipped, id];
  const check = validateLoadout(next, unlocked, slots, canOverclock);
  return check.ok ? { equipped: next, error: null } : { equipped: [...equipped], error: check.errors[0] ?? 'does not fit' };
}

/** Drops unknown or locked chips and trims from the end until the loadout fits (save repair). */
export function repairLoadout(equipped: readonly string[], unlocked: ReadonlySet<string>, slots: number, canOverclock = false): string[] {
  const out: string[] = [];
  for (const id of equipped) if (CHIP_BY_ID.has(id) && unlocked.has(id) && !out.includes(id)) out.push(id);
  while (out.length > 0 && !validateLoadout(out, unlocked, slots, canOverclock).ok) out.pop();
  return out;
}
