// Event nodes: a short scene on the map with a trade to take or leave (a pip
// for a perk, a bet with scrap, a curse for a prize). Which event a node holds
// and how a bet lands come from the run seed, so a seed replays the same
// offers. runstate.ts applies the choice (chooseEvent).
//
// Pure data.

import type { ActNumber } from './acts';
import type { CurseId } from './curses';
import type { Rarity } from './perks';
import { hashSeed, makeRng } from './rng';

/** What an option costs. Scrap amounts are act-1 numbers (× the act's income factor). */
export interface EventCost {
  pips?: number;
  scrap?: number;
  curse?: { id: CurseId; rooms: number };
}

/** What an option gives. */
export interface EventGain {
  /** A perk draft with this rarity floor ('common' = a plain draft). */
  draft?: Rarity;
  scrap?: number;
  heal?: number;
  /** Heal to full. */
  healFull?: boolean;
  maxPip?: number;
  changeTokens?: number;
  rerolls?: number;
  /** Stake this share of the scrap held: win it again with `chance`, else lose it. */
  gamble?: { share: number; chance: number };
}

export interface EventOption { label: string; cost: EventCost; gain: EventGain }

export interface GameEvent {
  id: string;
  title: string;
  text: string;
  /** The last option is always a free way out. */
  options: readonly EventOption[];
}

const LEAVE: EventOption = { label: 'Leave', cost: {}, gain: {} };

export const EVENTS: readonly GameEvent[] = [
  { id: 'medic', title: 'The Back-Room Medic', text: 'Pays in health',
    options: [{ label: '−1 health · rare+ perk', cost: { pips: 1 }, gain: { draft: 'rare' } }, LEAVE] },
  { id: 'dice', title: 'Loaded Dice', text: 'Half your scrap, even odds',
    options: [{ label: 'Bet half your scrap · 50% to double', cost: {}, gain: { gamble: { share: 0.5, chance: 0.5 } } }, LEAVE] },
  { id: 'crate', title: 'The Humming Crate', text: 'Something inside wants out',
    options: [{ label: '+60 scrap · Dull Rounds 3 rooms', cost: { curse: { id: 'dull', rooms: 3 } }, gain: { scrap: 60 } }, LEAVE] },
  { id: 'field-kit', title: 'Field Kit', text: 'Bandages, for scrap',
    options: [{ label: '−35 scrap · +2 health', cost: { scrap: 35 }, gain: { heal: 2 } }, LEAVE] },
  { id: 'rig', title: 'Overclock Rig', text: 'Sturdier body, shakier hands',
    options: [{ label: '+1 max health · Jitters 3 rooms', cost: { curse: { id: 'jitters', rooms: 3 } }, gain: { maxPip: 1 } }, LEAVE] },
  { id: 'broker', title: 'The Word Broker', text: 'Sells gun changes',
    options: [
      { label: '−1 health · +1 change', cost: { pips: 1 }, gain: { changeTokens: 1 } },
      { label: '−50 scrap · +1 change', cost: { scrap: 50 }, gain: { changeTokens: 1 } },
      LEAVE,
    ] },
  { id: 'armory', title: 'Abandoned Armory', text: 'Taking anything will be noticed',
    options: [
      { label: 'Epic+ perk · Marked 3 rooms', cost: { curse: { id: 'marked', rooms: 3 } }, gain: { draft: 'epic' } },
      { label: '+20 scrap', cost: {}, gain: { scrap: 20 } },
      LEAVE,
    ] },
  { id: 'pact', title: 'The Black Pact', text: 'Steep terms',
    options: [{ label: 'Legendary perk · −1 health · Debt Collector 4 rooms', cost: { pips: 1, curse: { id: 'debt', rooms: 4 } }, gain: { draft: 'legendary' } }, LEAVE] },
  { id: 'tinkerer', title: 'Wandering Tinkerer', text: 'Luck or parts',
    options: [
      { label: '+2 rerolls', cost: {}, gain: { rerolls: 2 } },
      { label: '+25 scrap', cost: {}, gain: { scrap: 25 } },
      LEAVE,
    ] },
  { id: 'shrine', title: 'Quiet Shrine', text: 'Something stirs',
    options: [{ label: 'Full health · Restless 2 rooms', cost: { curse: { id: 'restless', rooms: 2 } }, gain: { healFull: true } }, LEAVE] },
  { id: 'scales', title: 'The Iron Scales', text: 'Weighs what you carry',
    options: [
      { label: '−40 scrap · rare+ perk', cost: { scrap: 40 }, gain: { draft: 'rare' } },
      { label: 'Perk · Lead Boots 3 rooms', cost: { curse: { id: 'leaden', rooms: 3 } }, gain: { draft: 'common' } },
      LEAVE,
    ] },
];
export const EVENT_BY_ID: ReadonlyMap<string, GameEvent> = new Map(EVENTS.map((e) => [e.id, e]));

/** The event an Event node at (act, step, lane) holds for a run seed; events already seen this run are skipped while others are left. */
export function rollEvent(seed: number, act: ActNumber, step: number, lane: number, seen: readonly string[] = []): GameEvent {
  const fresh = EVENTS.filter((e) => !seen.includes(e.id));
  const pool = fresh.length > 0 ? fresh : EVENTS;
  return pool[Math.floor(makeRng(hashSeed(seed, 'event', act, step, lane)).next() * pool.length)]!;
}

/** Scrap in an event scaled by the act (the economy's 30% an act). */
export const eventScrap = (n: number, act: ActNumber): number => Math.round(n * (1 + 0.3 * (act - 1)));

/** Why option `o` cannot be taken now, or null. A pip cost may never take the last pip. */
export function optionBlocked(o: EventOption, act: ActNumber, held: { pips: number; scrap: number }): string | null {
  if (o.cost.pips && held.pips <= o.cost.pips) return 'Need health';
  if (o.cost.scrap && held.scrap < eventScrap(o.cost.scrap, act)) return 'Need scrap';
  if (o.gain.gamble && held.scrap < 2) return 'Nothing to bet';
  return null;
}

/** The option's label with the act's scrap numbers ("Pay 46 scrap …" in act II). */
export function optionLabel(o: EventOption, act: ActNumber): string {
  return act === 1 ? o.label : o.label.replace(/(\d+) scrap/g, (_, n: string) => `${eventScrap(Number(n), act)} scrap`);
}
