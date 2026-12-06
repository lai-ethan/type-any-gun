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

const LEAVE: EventOption = { label: 'Walk away', cost: {}, gain: {} };

export const EVENTS: readonly GameEvent[] = [
  { id: 'medic', title: 'The Back-Room Medic', text: 'A medic with steady hands and no questions. Her prices are in blood.',
    options: [{ label: 'Give 1 health for a rare-or-better perk', cost: { pips: 1 }, gain: { draft: 'rare' } }, LEAVE] },
  { id: 'dice', title: 'Loaded Dice', text: 'Two scavengers roll bones on an upturned crate. "Half your scrap. Even odds."',
    options: [{ label: 'Bet half your scrap (even odds to double it)', cost: {}, gain: { gamble: { share: 0.5, chance: 0.5 } } }, LEAVE] },
  { id: 'crate', title: 'The Humming Crate', text: 'A sealed crate, warm to the touch. Whatever is inside wants out.',
    options: [{ label: 'Pry it open: 60 scrap, but Dull Rounds for 3 rooms', cost: { curse: { id: 'dull', rooms: 3 } }, gain: { scrap: 60 } }, LEAVE] },
  { id: 'field-kit', title: 'Field Kit', text: 'A dented locker of field dressings, chained shut. The chain takes scrap.',
    options: [{ label: 'Pay 35 scrap: heal 2 health', cost: { scrap: 35 }, gain: { heal: 2 } }, LEAVE] },
  { id: 'rig', title: 'Overclock Rig', text: 'A harness that hums against your ribs. It makes you sturdier and your hands shakier.',
    options: [{ label: '+1 max health, but Jitters for 3 rooms', cost: { curse: { id: 'jitters', rooms: 3 } }, gain: { maxPip: 1 } }, LEAVE] },
  { id: 'broker', title: 'The Word Broker', text: '"Words are cheap," says the broker. "Mine are not."',
    options: [
      { label: 'Give 1 health for an extra gun change', cost: { pips: 1 }, gain: { changeTokens: 1 } },
      { label: 'Pay 50 scrap for an extra gun change', cost: { scrap: 50 }, gain: { changeTokens: 1 } },
      LEAVE,
    ] },
  { id: 'armory', title: 'Abandoned Armory', text: 'Racks of strange parts behind a door marked with a red sigil. Taking them will be noticed.',
    options: [
      { label: 'Take an epic+ perk, but Marked for 3 rooms', cost: { curse: { id: 'marked', rooms: 3 } }, gain: { draft: 'epic' } },
      { label: 'Strip the racks: 20 scrap', cost: {}, gain: { scrap: 20 } },
      LEAVE,
    ] },
  { id: 'pact', title: 'The Black Pact', text: 'A contract written in a hand you almost recognise. The terms are steep.',
    options: [{ label: 'A legendary perk, for 1 health and Debt Collector for 4 rooms', cost: { pips: 1, curse: { id: 'debt', rooms: 4 } }, gain: { draft: 'legendary' } }, LEAVE] },
  { id: 'tinkerer', title: 'Wandering Tinkerer', text: 'A tinkerer offers to tune your luck, or just to pay you for spare parts.',
    options: [
      { label: 'Two free draft rerolls', cost: {}, gain: { rerolls: 2 } },
      { label: 'Sell spare parts: 25 scrap', cost: {}, gain: { scrap: 25 } },
      LEAVE,
    ] },
  { id: 'shrine', title: 'Quiet Shrine', text: 'Warm light and the hush of old machines. Something stirs as you kneel.',
    options: [{ label: 'Mend to full, but Restless for 2 rooms', cost: { curse: { id: 'restless', rooms: 2 } }, gain: { healFull: true } }, LEAVE] },
  { id: 'scales', title: 'The Iron Scales', text: 'A scale that weighs what you carry against what you could become.',
    options: [
      { label: 'Trade 40 scrap for a rare+ perk', cost: { scrap: 40 }, gain: { draft: 'rare' } },
      { label: 'A perk for Lead Boots for 3 rooms', cost: { curse: { id: 'leaden', rooms: 3 } }, gain: { draft: 'common' } },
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
  if (o.cost.pips && held.pips <= o.cost.pips) return 'Not enough health';
  if (o.cost.scrap && held.scrap < eventScrap(o.cost.scrap, act)) return 'Not enough scrap';
  if (o.gain.gamble && held.scrap < 2) return 'Nothing to bet';
  return null;
}

/** The option's label with the act's scrap numbers ("Pay 46 scrap …" in act II). */
export function optionLabel(o: EventOption, act: ActNumber): string {
  return act === 1 ? o.label : o.label.replace(/(\d+) scrap/g, (_, n: string) => `${eventScrap(Number(n), act)} scrap`);
}
