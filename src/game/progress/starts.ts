// Start bonuses: one may be picked before a run (hangar), once unlocked on the
// track. Each is a small head start, never a gate on typing. Some grant items
// rather than numbers (a perk, a change token); runstate.ts applies those.
//
// Pure data.

import type { ModDelta } from './mods';
import type { Rarity } from './perks';

export interface StartBonus {
  id: string;
  name: string;
  blurb: string;
  mods: ModDelta;
  /** Draft one perk at least this rare before room 1 (runstate.startRun opens the draft). */
  freePerk?: Rarity;
  /** Extra gun-change tokens to spend at any clear. */
  changeTokens?: number;
}

export const START_BONUSES: readonly StartBonus[] = [
  // Two workshop buys' worth is too much; 40 is a heal or a reroll and a half: a nudge.
  { id: 'nest-egg', name: 'Nest Egg', blurb: 'Start with 40 scrap', mods: { startScrap: 40 } },
  { id: 'thick-hide', name: 'Thick Hide', blurb: '+1 max health this run', mods: { maxPips: 1 } },
  { id: 'head-start', name: 'Head Start', blurb: 'Draft a perk before room 1', mods: {}, freePerk: 'common' },
  { id: 'spare-words', name: 'Spare Words', blurb: 'One extra gun change to spend whenever you like', mods: {}, changeTokens: 1 },
  { id: 'rare-find', name: 'Rare Find', blurb: 'Draft a rare-or-better perk before room 1', mods: {}, freePerk: 'rare' },
];

export const START_BONUS_BY_ID: ReadonlyMap<string, StartBonus> = new Map(START_BONUSES.map((b) => [b.id, b]));
