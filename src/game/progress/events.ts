// Event nodes: a short scene on the map with a trade to take or leave (a pip
// for a perk, a bet with scrap, a curse for a prize). Which event a node holds
// and how a bet lands come from the run seed, so a seed replays the same
// offers. runstate.ts applies the choice (chooseEvent).
//
// Pure data.

import type { ActNumber } from './acts';
import { CURSES, type CurseId } from './curses';
import type { Rarity } from './perks';
import { hashSeed, makeRng } from './rng';

/** What an option costs. Scrap amounts are act-1 numbers (× the act's income factor). */
export interface EventCost {
  pips?: number;
  /** Max health taken for the rest of the run (said "−1 MAX HEALTH · FOREVER"). */
  maxPip?: number;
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
  extraPicks?: number;
  rerolls?: number;
  /**
   * A bet: stake `flat` scrap (× the act's income) or else this share of the scrap held; with `chance` win it again
   * (and `win`'s prize), else lose it. A share bet needs GAMBLE_MIN_HELD scrap held: a few scrap is no stake.
   */
  gamble?: { share: number; chance: number; flat?: number; win?: { extraPicks?: number; maxPip?: number } };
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
  { id: 'dice', title: 'Loaded Dice', text: 'Real stakes, even odds',
    options: [
      { label: 'Bet 40 scrap · 50%: +1 pick and +40', cost: {}, gain: { gamble: { share: 0, chance: 0.5, flat: 40, win: { extraPicks: 1 } } } },
      { label: 'Bet half your scrap · 50% to double', cost: {}, gain: { gamble: { share: 0.5, chance: 0.5 } } },
      LEAVE,
    ] },
  { id: 'crate', title: 'The Humming Crate', text: 'Something inside wants out',
    options: [{ label: '+60 scrap · Dull Rounds 3 rooms', cost: { curse: { id: 'dull', rooms: 3 } }, gain: { scrap: 60 } }, LEAVE] },
  { id: 'field-kit', title: 'Field Kit', text: 'Bandages, for scrap',
    options: [{ label: '−35 scrap · +2 health', cost: { scrap: 35 }, gain: { heal: 2 } }, LEAVE] },
  { id: 'rig', title: 'Overclock Rig', text: 'Sturdier body, shakier hands',
    options: [{ label: '+1 max health · Jitters 3 rooms', cost: { curse: { id: 'jitters', rooms: 3 } }, gain: { maxPip: 1 } }, LEAVE] },
  { id: 'broker', title: 'The Word Broker', text: 'Sells extra picks',
    options: [
      { label: '−1 health · +1 pick', cost: { pips: 1 }, gain: { extraPicks: 1 } },
      { label: '−50 scrap · +1 pick', cost: { scrap: 50 }, gain: { extraPicks: 1 } },
      LEAVE,
    ] },
  { id: 'armory', title: 'Abandoned Armory', text: 'Taking anything will be noticed',
    options: [
      { label: 'Epic+ perk · Marked 3 rooms', cost: { curse: { id: 'marked', rooms: 3 } }, gain: { draft: 'epic' } },
      { label: '+20 scrap', cost: {}, gain: { scrap: 20 } },
      LEAVE,
    ] },
  { id: 'pact', title: 'The Black Pact', text: 'Steep terms',
    options: [{ label: 'Legendary perk · −1 max health forever', cost: { maxPip: 1 }, gain: { draft: 'legendary' } }, LEAVE] },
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

/** A bet of a share of the scrap held needs this much held (act-scaled): ±5 scrap is no stake. */
export const GAMBLE_MIN_HELD = 40;

/** The scrap a bet stakes now. */
export function gambleStake(g: NonNullable<EventGain['gamble']>, act: ActNumber, scrapHeld: number): number {
  return g.flat ? eventScrap(g.flat, act) : Math.floor(scrapHeld * g.share);
}

/** Why option `o` cannot be taken now, or null. A pip cost may never take the last pip. */
export function optionBlocked(o: EventOption, act: ActNumber, held: { pips: number; scrap: number; maxPips?: number }): string | null {
  if (o.cost.pips && held.pips <= o.cost.pips) return 'Need health';
  if (o.cost.maxPip && (held.maxPips ?? Infinity) <= o.cost.maxPip + 1) return 'Need max health';
  if (o.cost.scrap && held.scrap < eventScrap(o.cost.scrap, act)) return 'Need scrap';
  const g = o.gain.gamble;
  if (g && (g.flat ? held.scrap < gambleStake(g, act, held.scrap) : held.scrap < eventScrap(GAMBLE_MIN_HELD, act))) return 'Need scrap';
  return null;
}

/**
 * An option with a cost that lasts the run (max health) is never taken by accident: the first press arms it, a second
 * press of the same option takes it (runstate.ts chooseEvent, RunProgress.eventConfirm).
 */
export const needsConfirm = (o: EventOption): boolean => (o.cost.maxPip ?? 0) > 0;
/** What an armed option's button says first. */
export const CONFIRM_SAY = 'PRESS AGAIN TO CONFIRM';

/** The option's label with the act's scrap numbers ("Pay 46 scrap …" in act II). */
export function optionLabel(o: EventOption, act: ActNumber): string {
  return act === 1 ? o.label : o.label.replace(/(\d+) scrap/g, (_, n: string) => `${eventScrap(Number(n), act)} scrap`);
}

/** What taking an option gives and what it takes, in terse caps (the event screen's two lines). */
export interface OptionTerms { gets: string[]; costs: string[] }

const DRAFT_SAY: Record<Rarity, string> = { common: 'A PERK', rare: 'RARE+ PERK', epic: 'EPIC+ PERK', legendary: 'LEGENDARY PERK' };

/**
 * Option `o`'s trade spelled out from its data (never its label): every gain, every cost, a curse by its
 * name, what it does and for how many fights. A bet names its stake from `scrapHeld`. Leaving gets nothing.
 */
export function optionTerms(o: EventOption, act: ActNumber, scrapHeld = 0): OptionTerms {
  const g = o.gain, c = o.cost;
  const gets: string[] = [], costs: string[] = [];
  if (g.gamble) {
    const stake = gambleStake(g.gamble, act, scrapHeld);
    const pct = Math.round(g.gamble.chance * 100);
    const prize = [g.gamble.win?.extraPicks ? `+${g.gamble.win.extraPicks} PICK` : '', g.gamble.win?.maxPip ? `+${g.gamble.win.maxPip} MAX HEALTH` : ''].filter(Boolean);
    gets.push(`${pct}%: +${stake} SCRAP${prize.map((x) => ` · ${x}`).join('')}`);
    costs.push(`${100 - pct}%: −${stake} SCRAP`);
  }
  if (g.draft) gets.push(DRAFT_SAY[g.draft]);
  if (g.scrap) gets.push(`+${eventScrap(g.scrap, act)} SCRAP`);
  if (g.heal) gets.push(`+${g.heal} HEALTH`);
  if (g.healFull) gets.push('FULL HEALTH');
  if (g.maxPip) gets.push(`+${g.maxPip} MAX HEALTH`);
  if (g.extraPicks) gets.push(`+${g.extraPicks} PICK${g.extraPicks === 1 ? '' : 'S'}`);
  if (g.rerolls) gets.push(`+${g.rerolls} REROLL${g.rerolls === 1 ? '' : 'S'}`);
  if (c.pips) costs.push(`−${c.pips} HEALTH`);
  if (c.maxPip) costs.push(`−${c.maxPip} MAX HEALTH · FOREVER`);
  if (c.scrap) costs.push(`−${eventScrap(c.scrap, act)} SCRAP`);
  if (c.curse) {
    const k = CURSES[c.curse.id];
    costs.push(`${k.name.toUpperCase()}: ${k.blurb} · ${c.curse.rooms} FIGHT${c.curse.rooms === 1 ? '' : 'S'}`);
  }
  return { gets, costs };
}
