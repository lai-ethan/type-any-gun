// Arena modifiers: a twist on a combat room, rolled per room from act I's
// third step on, so two runs through the same map do not play alike. Each is a
// change to the room or its enemies, never to how the player moves (no low
// gravity, no new movement). The run (run.ts) applies them; the HUD names them
// from ARENA_MODIFIERS (rooms.ts MODIFIER_INFO is built from this table).
//
// Pure.

import { LIVE_CAP, MAX_ROOM_UNITS, SWARM_GROUP, affixUnits, unitsOf, type ActNumber, type Affix, type RosterKind } from './acts';
import { hashSeed, makeRng, pickWeighted } from './rng';

export type ArenaModifier =
  | 'darkness' | 'double' | 'explosive' | 'swift' | 'elites'
  | 'barrels' | 'overcharged' | 'salvage' | 'plated' | 'swarm' | 'spring' | 'lavaTide' | 'warded';

export interface ArenaModifierSpec {
  id: ArenaModifier;
  /** HUD name and one line of what it does (and how to deal with it), both upper case. */
  label: string;
  blurb: string;
  /** The first act it rolls in. */
  minAct: ActNumber;
  /** Relative roll weight. */
  weight: number;
  /** Which way it pushes: a room may help as well as hurt. */
  leans: 'harder' | 'easier' | 'mixed';
}

const m = (id: ArenaModifier, label: string, blurb: string, minAct: ActNumber, weight: number, leans: ArenaModifierSpec['leans']): ArenaModifierSpec =>
  ({ id, label, blurb, minAct, weight, leans });

export const ARENA_MODIFIERS: Readonly<Record<ArenaModifier, ArenaModifierSpec>> = {
  darkness: m('darkness', 'BLACKOUT', 'LIGHTS LOW · WATCH THE GLOWING EYES', 1, 8, 'harder'),
  double: m('double', 'DOUBLE TROUBLE', '2× ENEMIES · KEEP MOVING', 2, 6, 'harder'),
  explosive: m('explosive', 'VOLATILE', 'ENEMIES BLOW UP · KILL THEM AT RANGE', 2, 8, 'mixed'),
  swift: m('swift', 'OVERCLOCKED', 'ENEMIES 25% FASTER · BACK UP', 2, 8, 'harder'),
  elites: m('elites', 'ELITE SQUAD', 'MORE ELITES · KILL THEM FIRST', 2, 6, 'harder'),
  barrels: m('barrels', 'POWDER KEG', 'BARRELS EXPLODE · SHOOT THEM NEAR ENEMIES', 1, 9, 'mixed'),
  overcharged: m('overcharged', 'OVERCHARGED', '2× PICKUPS · GRAB THEM', 1, 8, 'easier'),
  salvage: m('salvage', 'SALVAGE RUSH', '2× SCRAP · SPEND IT', 1, 8, 'easier'),
  plated: m('plated', 'PLATED', 'ENEMIES +30% HEALTH · HIT WEAK POINTS', 1, 7, 'harder'),
  swarm: m('swarm', 'SWARM SURGE', '+1 SWARM EACH WAVE · KEEP YOUR BACK CLEAR', 1, 7, 'harder'),
  spring: m('spring', 'MENDING SPRING', 'A SPRING HEALS · STAND IN IT', 1, 7, 'easier'),
  lavaTide: m('lavaTide', 'LAVA TIDE', 'LAVA CREEPS IN FROM THE WALLS · STAY CENTRE', 2, 6, 'harder'),
  warded: m('warded', 'WARDED', 'ENEMIES BLOCK 1 HIT · TAP, THEN KILL', 2, 6, 'harder'),
};
export const ARENA_MODIFIER_IDS = Object.keys(ARENA_MODIFIERS) as ArenaModifier[];

/** The numbers the run applies. */
export const ARENA_TUNE = {
  /** plated: enemy hp ×. */
  platedHpMul: 1.3,
  /** salvage: scrap × in the room. */
  salvageScrapMul: 2,
  /** overcharged: enemy drop chance ×, and the room places this many pickups (the sim's most). */
  overchargedDropMul: 2,
  overchargedPickups: 3,
  /** barrels: extra barrels. */
  barrels: 5,
  /** spring: mends a pip after this many seconds stood within springRadiusM. */
  springEveryS: 5,
  springRadiusM: 2.5,
  /** lavaTide: strips along every wall grow to lavaMaxM wide over lavaFullS seconds, in lavaStepM steps. */
  // 4 m: every arena's start stays a metre clear of it at its widest (tests/game/lava-challenge-fair.test.ts).
  lavaMaxM: 4,
  lavaFullS: 50,
  lavaStepM: 0.5,
} as const;

/** The act-I steps with no modifier: modifiers roll from act I step 3 (the first three steps teach the game). */
export const QUIET_STEPS_ACT1 = 3;
/** Chance a combat room rolls a modifier, by act. */
export const MODIFIER_CHANCE: Readonly<Record<ActNumber, number>> = { 1: 0.65, 2: 0.85, 3: 0.95 };
/** Chance of a second modifier in act III's last two steps. */
export const SECOND_MODIFIER_CHANCE = 0.4;

/** A twist that makes the room harder (ArenaModifierSpec.leans 'harder'). */
export const isHeavy = (id: ArenaModifier): boolean => ARENA_MODIFIERS[id].leans === 'harder';
/** Acts where an Elite room rolls no heavy twist: its mini-boss and mutator are the room's danger (the judge's round). */
export const ELITE_LIGHT_ACTS: readonly ActNumber[] = [1, 2];

/**
 * The modifiers of a combat room on the act map: none in a boss room or act I's first three
 * steps; else one with MODIFIER_CHANCE[act] (two, sometimes, late in act III). The biome's
 * `bias` modifier is twice as likely. Deterministic in (seed, act, step, lane).
 * An `elite` room never stacks two heavy things (the judge's round: three act II elites with BLACKOUT, DOUBLE TROUBLE
 * or PLATED ended decent runs): in acts I and II its twist is never a heavy one, and no room's second twist (act III)
 * is heavy beside a heavy first, or in an elite room.
 */
export function rollArenaModifiers(seed: number, act: ActNumber, step: number, lane: number, boss: boolean, bias?: string, elite = false): ArenaModifier[] {
  if (boss || (act === 1 && step < QUIET_STEPS_ACT1)) return [];
  const rng = makeRng(hashSeed(seed, 'arena', act, step, lane));
  if (rng.next() >= MODIFIER_CHANCE[act]) return [];
  const pool = ARENA_MODIFIER_IDS.filter((id) => ARENA_MODIFIERS[id].minAct <= act && !(elite && ELITE_LIGHT_ACTS.includes(act) && isHeavy(id)));
  const weight = (id: ArenaModifier) => ARENA_MODIFIERS[id].weight * (id === bias ? 2 : 1);
  const first = pickWeighted(rng, pool, weight)!;
  const out: ArenaModifier[] = [first];
  if (act === 3 && step >= 3 && rng.next() < SECOND_MODIFIER_CHANCE) {
    const second = pickWeighted(rng, pool.filter((id) => id !== first && !clashes(first, id) && !((elite || isHeavy(first)) && isHeavy(id))), weight);
    if (second) out.push(second);
  }
  return out;
}

/** Pairs that make no sense together (both more bodies; both pickup economy). */
function clashes(a: ArenaModifier, b: ArenaModifier): boolean {
  const pair = (x: ArenaModifier, y: ArenaModifier) => (a === x && b === y) || (a === y && b === x);
  return pair('double', 'swarm') || pair('salvage', 'overcharged') || pair('spring', 'lavaTide');
}

/** A wave entry as the run holds it (rooms.ts WaveEntry's shape). */
export interface SurgeRow { kind: string; count: number; atS: number; affix?: string }

/**
 * SWARM SURGE: one swarm pack joins each wave (by arrival time), at most `maxPacks`, while the room stays within
 * `maxUnits` (MAX_ROOM_UNITS) and the wave within LIVE_CAP.
 */
export function withSwarmSurge<T extends SurgeRow>(rows: readonly T[], make: (atS: number) => T, maxPacks = Infinity, maxUnits = MAX_ROOM_UNITS): T[] {
  // A splitter counts its splitlings, and so does a splitting elite (acts.ts affixUnits).
  const units = (r: SurgeRow) => r.count * ((r.kind === 'splitter' ? unitsOf('splitter' as RosterKind) : 1) + affixUnits(r.affix as Affix | undefined));
  let total = rows.reduce((n, r) => n + (r.kind === 'boss' ? 0 : units(r)), 0);
  const out = [...rows];
  const times = [...new Set(rows.filter((r) => r.kind !== 'boss').map((r) => r.atS))].sort((a, b) => a - b);
  let packs = 0;
  for (const t of times) {
    if (packs >= maxPacks) break;
    const wave = out.filter((r) => r.atS === t && r.kind !== 'boss').reduce((n, r) => n + units(r), 0);
    if (total + SWARM_GROUP > maxUnits || wave + SWARM_GROUP > LIVE_CAP) continue;
    out.push(make(t));
    packs++;
    total += SWARM_GROUP;
  }
  return out.sort((a, b) => a.atS - b.atS);
}

/** SWARM SURGE in act I: one pack joins the room (the first act's rooms stay a handful of bodies). */
export const ACT1_SURGE_PACKS = 1;
/**
 * Act I rooms (endless challenges included) send at most this many enemies all told (acts.ts ACT_ROOM_UNITS[1] at
 * most: rooms come in more waves now, never more alive at once).
 */
export const ACT1_ROOM_UNITS = 38;

/** LAVA TIDE: a step of new lava glows (inert) this long before it burns, s. */
export const LAVA_GRACE_S = 2;
/** LAVA TIDE: the line the next step will reach is marked on the floor this long ahead, s. */
export const LAVA_WARN_S = 3;

/** LAVA TIDE after `s` s: the width that burns (armed), the width drawn (shown) and the coming edge (warn). */
export function lavaTideState(s: number): { armed: number; shown: number; warn: number } {
  return { armed: lavaTideWidth(s - LAVA_GRACE_S), shown: lavaTideWidth(s), warn: lavaTideWidth(s + LAVA_WARN_S) };
}

/** LAVA TIDE: the strip width after `s` seconds of fighting (0 → lavaMaxM, in lavaStepM steps). */
export function lavaTideWidth(s: number): number {
  const t = ARENA_TUNE;
  const w = Math.min(t.lavaMaxM, (t.lavaMaxM * Math.max(0, s)) / t.lavaFullS);
  return Math.floor(w / t.lavaStepM) * t.lavaStepM;
}
