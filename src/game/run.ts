// The run: three acts, each a branching map of five steps and a boss (the
// progression layer, src/game/progress). Type a gun once (capped: startcap.ts), clear a
// room, PICK A CHANGE (one of three cards, picks.ts), pick the next node on the map. Pure game logic: no
// three.js, no DOM, no clock. The caller (main.ts) steps `run.sim`, hands each
// step's events to `onSimEvents`, calls `update` after every step, draws
// whatever `sim` and `layout` are now, and shows the screen for `progress.phase`
// while the run is between rooms.
//
// Phases: typing (asking for the first gun) → building → fighting → between (pick, map,
// workshop, rest, cache, event, a perk draft: `progress.phase` says which) → fighting in the
// next combat room … → dead, or won after act III's boss.
// `progress` (RunProgress) is replaced by the return value of every progression
// call; `summary` (RunSummary) is tallied as things happen, for the career.
//
// A combat room is built from roomSetup(progress): its layout (the node's, or the
// boss's arena), its spawn rows (composeRoom: at most MAX_ROOM_UNITS in the room
// and LIVE_CAP a wave), the gun's power budget (arm), the enemy scaling room, an
// objective and the boss. Room time runs from the start of the fight in sim
// seconds, so time spent typing, building or on a screen never skips a wave. Each
// wave entry arrives at its atS (or early, EARLY_GAP_S after the room is emptied),
// telegraphed for SPAWN_TELL_S at spawn points MIN_SPAWN_DIST to SPAWN_NEAR_M from the
// player (the opening wave in front of them). At most LIVE_CAP enemies are alive at once.
//
// RunMods (progress.mods, with the gun's synergies) reach the sim as its RunTune
// (fire-time gun numbers, enemy numbers, max pips) and the player as `bodyMods`.

import { interpret as interpretText, type InterpretDeps, type InterpretResult } from '../interpret/index';
import { CHARGE_MIN_S, LIMITS, STARTER, damageLimits, normalize, type EffectKind, type Recipe } from '../recipe/schema';
import { statLine } from '../recipe/statline';
import { ENEMY_STATS, HP_PER_ROOM, deathsPending, endFight, kindOf, LAST_STAND_S, pendingUnits, SPLIT_COUNT, queueSpawn, setupRoom, type SpawnKind } from '../sim/enemies';
import { buffsOf, perksOf, power } from '../sim/buffs';
import { clearCompanions } from '../sim/companions';
import { DT, type Sim } from '../sim/sim';
import type { EnemyRank, SimEvent, Target, Vec3 } from '../sim/types';
import { bossBrain } from '../sim/bosses';
import { BOSS_MIN_FIGHT_S } from '../sim/effect-handlers';
import { classLift, gunThreat, handlingFloor } from '../balance/handling';
import { NEUTRAL_TUNE, PICKUP_KINDS, addDrop, worldOf, type DropKind, type RunTune } from '../sim/world';
import { armFor, type Calibrator } from './arm';
import { BUDGET_TOTAL, type Budget } from '../balance/ledger';
import { BURST_S, burstDamage, sustainedDps } from '../balance/budget';
import { applyPins, ledgerAt, nextLedger, pinsAfter, tuningMul, typedChargeS, type Pins } from './gunbudget';
import { capStartGun, type HeldIdea } from '../interpret/startcap';
import type { ReadSpan } from '../interpret/readback';
import { MAX_CHARS, MAX_WORDS } from '../interpret/name';
import './render/gunframes';
import { sigKeys, sigTag, type SigKeys } from './signature';
import { PICK_BY_ID, SHAPE_ROWS_MIN, buildsGun, suitsGun, carryTyped, familyOf, grantsBudget, heldId, offerPlan, shapeLoses, shapeRows, tagsOf, type PickCandidate, type PickCategory, type PickOption, type PickScreen } from './picks';
import { heldSay, ownRows, sayOf } from './picksay';
import { changeRows, lostFlights, withDps } from './gundiff';
import { statDiff } from '../balance/ledger';
import { budgetPanel } from './hudmodel';
import type { Hud } from './hud';
import type { BodyMods } from './player';
export type { BodyMods } from './player';
import {
  ACT_SPECS, BIOME_BY_ID, MAX_ROOM_UNITS, OBJECTIVES, STEPS_PER_ACT, bossFor, chooseNode as chooseNodeP, clearRoom, comboScrap,
  die as dieP, earn, emptySummary, endsRoomOnWin, enterBoss as enterBossP, killScrap, leaveCache as leaveCacheP, leaveWorkshop as leaveWorkshopP,
  mapChoices, modsForGun, objectiveLine, pickPerk as pickPerkP, rerollOffer, restAt, roomSetup, setGun, setPips, skipDraft, startObjective,
  pickCards, pickRerollPrice, pickTaken, rerollPick as rerollPickP, PERK_BY_ID,
  startRun, stepObjective, tally, buy as buyP, bossNext, composeRoom, subRng, generateActMap, nodeById, applyDelta, clampMods, grantPerk,
  type ActNumber, type GunTags, type ObjectiveEvent, type ObjectiveKind, type ObjectiveState, type RestChoice, type RoomSetup, type RunMods, type RunProgress,
  type RunStart, type RunSummary, type TallyEvent, type WorkshopBuy, type NodeType, type ModDelta,
  ARENA_TUNE, AFFIXES, CURSES, OPENER_FIRE_MUL, OPENER_ORB_SPEED_MUL, OPENER_HP_MUL, SECOND_ROOM_HP_MUL, ONBOARD_GUARD_ROOMS, CHARGE_DRAW_MUL, ACT1_LOW_HEALTH_PIP_BOOST, EASE_BURST_S, EASE_ORB_SPEED_MUL, isOpener, isEased, waveGroups, EASE_SPEED_MUL, EASE_APPROACH_S, objectiveScrap, chooseEvent as chooseEventP, curseLine, hashSeed, lavaTideState, LAVA_WARN_S, withSwarmSurge, ACT1_SURGE_PACKS, TUNE_EFFECT_MUL, TUNE_DAMAGE_MUL, tuneTarget,
  liveCapAt, roomUnitsAt, liveWeight, ENDLESS_LOOPS, WAVE_GAP_S, SCRAP_POINTS,
} from './progress/index';
import {
  ARENA_BOUNDS, actModifiers, doubled, entryUnits, hash01, layoutNamed, pickSpawn, spawnCalls, unitsPerSpawn, LAYOUTS,
  type Layout, type RoomModifier, type WaveEntry,
} from './rooms';
import type { Hazard, Telegraph } from '../sim/world';
import { HookRunner } from './hooks';

export type Phase = 'typing' | 'building' | 'fighting' | 'between' | 'dead' | 'won';
/** What kind of room the run is in (or was last in). */
export type RoomKind = 'fight' | 'elite' | 'challenge' | 'boss';

/**
 * `room`: combat rooms entered this run (1 = the first). `act` and `step` place it on the
 * map (step 5 = the boss). `fightS`: sim seconds spent fighting, summed over the run's rooms.
 * For the HUD: `score`; `combo` kills chained and `comboS` seconds left to extend it;
 * `bestCombo`; `modifiers` of the current room (MODIFIER_INFO in rooms.ts names them); `boss`
 * while a boss is alive; `objective` in a challenge room.
 */
export interface RunState {
  phase: Phase; room: number; act: ActNumber; step: number; kind: RoomKind;
  prompts: string[]; recipe: Recipe; kills: number; startedAt: number; fightS: number; seed: number;
  score: number; combo: number; comboS: number; bestCombo: number;
  /** Where `score` came from (they sum to it): what the run's end card breaks down (ScoreParts). */
  scoreParts: ScoreParts;
  modifiers: RoomModifier[];
  boss: { hp: number; maxHp: number; phase: number; name: string; title: string } | null;
  objective: ObjectiveState | null;
}

/**
 * The score by source, summing to RunState.score. The skill parts are what a daily's TO BEAT is chased with: SPEED (a
 * room cleared under its par), HEALTH (health held at each clear), NO HIT (a room cleared without losing health), ELITES
 * (an Elite room cleared) and BOSSES; the rest is kills (with combos and ranks), room clears, pickups, bonuses (perks)
 * and the scrap held at the end.
 */
export interface ScoreParts {
  kills: number; clears: number; noHit: number; speed: number; health: number; elites: number; bosses: number;
  pickups: number; bonus: number; scrap: number;
}
export type ScorePart = keyof ScoreParts;
export const emptyScoreParts = (): ScoreParts => ({ kills: 0, clears: 0, noHit: 0, speed: 0, health: 0, elites: 0, bosses: 0, pickups: 0, bonus: 0, scrap: 0 });

/** A PICK A CHANGE card as the screen shows it: a caps title, what it does in play, before → after rows. */
export interface PickCard {
  id: string;
  cat: PickCategory;
  title: string;
  /** One caps line: what happens in play, with the built gun's numbers (picksay.ts). */
  say: string;
  /** A trade's cost, on its own line in the cost colour ("−1 MAX HEALTH"). */
  cost?: string;
  /** The stats it changes, before → after. */
  rows: { text: string; better: boolean }[];
  /** The card states a trade (it may lower what it names). */
  trade: boolean;
  /** The card's own small tag in place of its category's (a signature card names the gun: "YOUR FRIDGE"). */
  tag?: string;
}

/** A card with the change it makes, worked out on a copy of the gun (taking it commits exactly this). */
interface PlannedCard extends PickCard {
  /** The typed gun after it, its readback, and the gun armed at this room's budget. */
  result: InterpretResult; typed: Recipe; armed: Recipe; before: Recipe;
  pins: Pins; boost: EditBoost; edits: number;
  perk?: string;
  /** The held-back idea it takes (its index in heldBack). */
  held?: number;
}

/** An edit keeps at least this share of the gun's damage per trigger pull (same emitter, no faster fire asked). */
export const EDIT_DAMAGE_FLOOR = 0.85;
/**
 * The most a run's edits may lift the shot's damage over what calibration gives it (all told): the
 * added effect keeps the power calibration priced it at, and the shot keeps its punch on top.
 */
export const EDIT_BOOST_MAX = 2.5;

/** Damage per trigger pull: a shot's damage × the shots it fires. */
export function pullDamage(r: Recipe): number {
  return r.projectile.damage * Math.max(1, r.emitter.count);
}

/**
 * The damage multiplier (≥ 1, at most EDIT_BOOST_MAX) an edit's calibrated gun `after` needs to keep
 * EDIT_DAMAGE_FLOOR of `before`'s damage per pull. 1 when it already does, or when the edit changed
 * what a pull is (another emitter, another shot count, faster fire): those trades are the player's.
 */
export function editBoost(before: Recipe, after: Recipe): number {
  const want = pullDamage(before) * EDIT_DAMAGE_FLOOR;
  const got = pullDamage(after);
  if (got >= want - 1e-9 || got <= 0) return 1;
  if (after.emitter.kind !== before.emitter.kind || after.emitter.count !== before.emitter.count || after.emitter.rate > before.emitter.rate * 1.05) return 1;
  return Math.min(EDIT_BOOST_MAX, want / got);
}

/**
 * An effect the gun already had keeps at least this share of its power through an edit (the judge saw a blast
 * drop 70% → 13% when "add homing" was paid for out of it).
 */
export const EDIT_EFFECT_FLOOR = 0.6;

/** Per effect kind: the power multiplier (≥ 1) the edit's gun `after` needs to keep EDIT_EFFECT_FLOOR of `before`'s. */
export function effectBoost(before: Recipe, after: Recipe): Partial<Record<EffectKind, number>> {
  const out: Partial<Record<EffectKind, number>> = {};
  const best = (r: Recipe, k: EffectKind) => r.rules.reduce((m, x) => (x.effect.kind === k ? Math.max(m, x.effect.power) : m), 0);
  for (const x of after.rules) {
    const k = x.effect.kind;
    if (out[k] !== undefined) continue;
    const was = best(before, k);
    const now = best(after, k);
    if (was <= 0 || now <= 0 || now >= was * EDIT_EFFECT_FLOOR - 1e-9) continue;
    out[k] = Math.min(EDIT_BOOST_MAX, (was * EDIT_EFFECT_FLOOR) / now);
  }
  return out;
}

/**
 * What a run's edits have handed back: the shot's damage multiplier, each effect's power multiplier, and (only
 * when damage is at its limit and still short of the floor) a fire-rate multiplier.
 */
export interface EditBoost { damage: number; effects: Partial<Record<EffectKind, number>>; rate?: number }
export const NO_BOOST: EditBoost = { damage: 1, effects: {} };

/** `r` with its shot's damage × the boost (within LIMITS.damage, never below what it was), its effects' power and its rate. */
export function boosted(r: Recipe, boost: number | EditBoost): Recipe {
  const b = typeof boost === 'number' ? { damage: boost, effects: {} } : boost;
  const anyEffect = Object.keys(b.effects).length > 0;
  const rate = b.rate ?? 1;
  if (b.damage <= 1 && !anyEffect && rate <= 1) return r;
  const d = r.projectile.damage;
  const projectile = b.damage > 1 ? { ...r.projectile, damage: Math.max(d, Math.min(d * b.damage, Math.max(d, damageLimits(r.emitter.kind, r.cls)[1]))) } : r.projectile;
  const rules = anyEffect ? r.rules.map((x) => {
    const m = b.effects[x.effect.kind];
    return m && m > 1 ? { ...x, effect: { ...x.effect, power: Math.max(x.effect.power, Math.min(LIMITS.power[1], x.effect.power * m)) } } : x;
  }) : r.rules;
  const e = r.emitter;
  // A quicker gun all round: faster fire, a quicker reload and a shorter wind-up (never under CHARGE_MIN_S).
  const emitter = rate > 1 ? { ...e, rate: Math.max(e.rate, Math.min(LIMITS.rate[1], e.rate * rate)), reloadS: e.reloadS / rate,
    ...(e.kind === 'charge' ? { chargeS: Math.min(e.chargeS, Math.max(CHARGE_MIN_S, e.chargeS / rate)) } : {}) } : e;
  return { ...r, emitter, projectile, rules };
}

export { BURST_S, burstDamage, sustainedDps };
/** Words that ask for a trade outright ("less damage", "slower", "weaker"): then the edit may lower what they name. */
export const TRADE_ASKED = /\b(?:less|lower\w*|weak\w*|slow\w*|reduc\w*|decreas\w*|nerf\w*|fewer|trade\w*|sacrific\w*|tone\s+(?:it\s+)?down|worse)\b/i;

/** Each effect's best power in `r`, by kind. */
function bestPower(r: Recipe): Map<EffectKind, number> {
  const m = new Map<EffectKind, number>();
  for (const x of r.rules) m.set(x.effect.kind, Math.max(m.get(x.effect.kind) ?? 0, x.effect.power));
  return m;
}

/**
 * The hard floor at the end of an edit: `boost` raised so `after` (armed with it by `armWith`) has at least
 * `before`'s sustained dps and burst, and every effect both have at least its power before. Damage first; what
 * damage cannot reach under its limit comes from the fire rate. `boost` itself when nothing was short.
 */
export function floorBoost(before: Recipe, boost: EditBoost, armWith: (b: EditBoost) => Recipe, growth = 1): { boost: EditBoost; recipe: Recipe } {
  let b = boost;
  let r = armWith(b);
  for (let i = 0; i < 6; i++) {
    const effects = { ...b.effects };
    let changed = false;
    const was = bestPower(before);
    for (const [k, now] of bestPower(r)) {
      const w = was.get(k);
      if (w === undefined || now <= 0 || now >= w - 1e-9) continue;
      effects[k] = (effects[k] ?? 1) * (w / now) * 1.0001;
      changed = true;
    }
    const need = Math.max((sustainedDps(before) * growth) / Math.max(1e-9, sustainedDps(r)), burstDamage(before) / Math.max(1e-9, burstDamage(r)));
    let damage = b.damage;
    let rate = b.rate ?? 1;
    if (need > 1 + 1e-9 && r.projectile.damage > 0) {
      const room = damageLimits(r.emitter.kind, r.cls)[1] / r.projectile.damage;
      if (room >= need * 1.0001) damage *= need * 1.0001;
      else { damage *= Math.max(1, room); rate *= (need / Math.max(1, room)) * 1.001; }
      changed = true;
    }
    if (!changed) break;
    b = { damage, effects, ...(rate > 1 ? { rate } : {}) };
    r = armWith(b);
  }
  return { boost: b, recipe: r };
}

/**
 * Enemy hp × this per act, on top of the act's own: enemies that commit, arrive close and wind up
 * readable attacks are killed faster than ones that kited at range, so acts II and III take it back.
 */
export const ACT_HP_TRIM: Record<number, number> = { 1: 1, 2: 1.15, 3: 1.15 };
/**
 * The rank and file's hp by map step on top of ACT_HP_TRIM (acts II and III): an act's first rooms are a step up
 * from the act before, and the act grows to its full hp by its fourth room (a boss keeps its own hp).
 */
export const ACT_HP_RAMP: Readonly<Record<number, readonly number[]>> = { 1: [OPENER_HP_MUL, SECOND_ROOM_HP_MUL, 1, 1, 1, 1], 2: [0.85, 0.9, 0.95, 1, 1.05, 1], 3: [1.05, 1.1, 1.15, 1.2, 1.25, 1] };
/** The rank and file's hp ramp at (act, step): 1 where there is none. */
export const actHpRamp = (act: number, step: number): number => ACT_HP_RAMP[act]?.[Math.max(0, Math.min(5, Math.trunc(step)))] ?? 1;
/** Swarm packs a SWARM SURGE adds by act (each within the room's caps). */
export const SURGE_PACKS: Readonly<Record<number, number>> = { 1: ACT1_SURGE_PACKS, 2: 1, 3: 2 };

/**
 * What a clear's heal says, the same on the toast and the pick screen: what it mended ("+1 HEALTH", "+3 HEALTH"
 * after a boss), HEALTH FULL only when health is full, else where health is ("HEALTH 3/5").
 */
export function clearHealWord(healed: number, pips: number, max: number): string {
  return healed > 0 ? `+${healed} HEALTH` : pips >= max ? 'HEALTH FULL' : `HEALTH ${pips}/${max}`;
}

/** The banner a kind's first arrival in a run shows: how to beat it, terse. */
export const LESSONS: Readonly<Partial<Record<string, { label: string; blurb: string }>>> = {
  shield: { label: 'SHIELD', blurb: 'HIT IT FROM BEHIND OR BREAK IT' },
};
const LESSON_KINDS = Object.keys(LESSONS);

/** Kills within this many seconds of the last chain the combo. */
export const COMBO_WINDOW_S = 3;
/** Score multiplier for a combo of `n` kills: +10% a kill after the first, at most ×3. */
export const comboMultiplier = (n: number) => 1 + 0.1 * Math.min(20, Math.max(0, n - 1));
/** Points per kill by kind, before rank and combo. */
export const KILL_POINTS: Record<SpawnKind, number> = {
  chaser: 100, shooter: 120, shield: 150, swarm: 25, boss: 5000, bomber: 150, sniper: 175, splitter: 120, splitling: 20, charger: 200, healer: 200,
};
export const RANK_POINTS: Record<EnemyRank, number> = { elite: 3, miniboss: 10 };
/** Points per room cleared × the room, and the same again for clearing it without losing a pip. */
export const CLEAR_POINTS = 250;
/** Seconds of par for a room by act (SPEED): an ordinary room cleared faster earns SPEED_POINTS × act a second under it. */
export const ROOM_PAR_S: Readonly<Record<number, number>> = { 1: 30, 2: 35, 3: 40 };
/** A boss's par, s. */
export const BOSS_PAR_S: Readonly<Record<number, number>> = { 1: 60, 2: 60, 3: 90 };
export const SPEED_POINTS = 100;
/** HEALTH: each health held at a clear is worth this × the act. */
export const HEALTH_POINTS = 150;
/** ELITES: an Elite room cleared is worth this × the act; BOSSES: a boss felled, this × the act. */
export const ELITE_ROOM_POINTS = 1500;
export const BOSS_ROOM_POINTS = 3000;
export const PICKUP_POINTS = 50;
/** Pickups a room places on its ledges: 1 to this many, hashed from the seed and room. */
export const PLACED_PICKUPS_MAX = 3;
/** An endless room's repeats are this light in act I (× its threat; 0.6 from act II): a first act's challenge never piles up. */
/**
 * Acts II and III's bosses hold out longer against a stacked gun (× BOSS_MIN_FIGHT_S): they must demand more of a run.
 * Act II's was 1.2 and act III's 2: the bosses' shells and sniper escorts now wait their turn (sim/enemies.ts BOSS_*)
 * and the Foundry Mind's rest is back to 2 s, so a stacked gun meets more of the bosses' own told attacks instead (a
 * plain gun, under the cap, fights them as long as before).
 */
export const BOSS_FIGHT_MUL: Readonly<Record<number, number>> = { 1: 1, 2: 1.35, 3: 2.6 };
export const ACT1_LOOP_THREAT = 0.3;
/** An endless room's repeats by act, × its threat (act I's is ACT1_LOOP_THREAT). */
export const LOOP_THREAT: Readonly<Record<number, number>> = { 1: ACT1_LOOP_THREAT, 2: 0.4, 3: 0.5 };
/** Acts II and III: a chaser takes at least this long to kill with the gun's sustained fire (Run.scaleToGun); 0 = off. */
export const GUN_TTK_S: Readonly<Record<number, number>> = { 1: 0, 2: 0.25, 3: 0.3 };
/** Act III: a chaser takes more than one of the gun's shots (its hp at least this × one shot's damage; Run.scaleToGun). */
export const GUN_HITS: Readonly<Record<number, number>> = { 3: 1.2 };
/** The most scaleToGun multiplies enemy hp by. */
export const GUN_HP_MUL_MAX = 2;
/**
 * In a boss room at most one pip goes in any this many seconds (the burst grace): three hits take 4.2 s or more. It was
 * 2.8, then 2.5: a boss is the skill check that ends a good player's run (its shells and snipers now wait their turn,
 * sim/enemies.ts BOSS_*), while a struggling player keeps PITY_BURST_S there.
 */
export const BOSS_BURST_WINDOW_S = 2.1;
/** A LAVA TIDE room's enemies fire this much as often as the act's (the act's later pressure is for open floors). */
export const LAVA_FIRE_MUL = 0.85;
/** Act III's boss room: one pip in any this many seconds (was 2.5: its snipers now take turns, so the Mind's own attacks are the check). */
export const CORE_BURST_WINDOW_S = 2.1;
/**
 * An ordinary room that has taken this much health (the judge's round: four lost in one act III room) bites slower from
 * then on: at most one health in any MERCY_WINDOW_S seconds.
 */
export const MERCY_AFTER = 3;
/** Acts II and III's first room: enemies fire this much as often as the act's. */
export const ACT_DOOR_FIRE_MUL = 0.8;
/**
 * A struggling player's lifeline (the judge's round: a first-time player wins one run in twenty): once a room (once a
 * phase of a boss), when a hit leaves them at one health, a health pickup drops at their feet, and their rooms take one
 * health at a time (PITY_BURST_S), if they lost PITY_LOST or more health over the PITY_ROOMS rooms before this one. A
 * player who dodges well (about a health a room) rarely qualifies.
 */
/** Act III's challenge rooms commit at most this many rushers at once. */
export const ACT3_CHALLENGE_TOKENS = 3;
export const PITY_ROOMS = 2;
export const PITY_LOST = 3;
/** A struggling player's room takes at most one health in any this many seconds (never two in one burst). */
export const PITY_BURST_S = 3.5;
/** How far from the player the lifeline drops, m (within reach: it is theirs at once). */
export const PITY_DROP_M = 0.8;
export const MERCY_WINDOW_S = 4;
/** The Warden (act I's boss, a first-time player's first) is gentler still: one pip in any 2.5 s. */
export const WARDEN_BURST_WINDOW_S = 2.5;
/** An act I challenge drops one health pickup by the player when its clock is half run. */
export const ACT1_CHALLENGE_HEAL_AT = 0.5;
/**
 * A boss's new phase drops one health pickup beside the player. In acts II and III only for a player at or under
 * BOSS_PHASE_PIP_SHARE of their health (a lifeline for the hurt, not a top-up: a player who dodges the boss's told
 * attacks does not need it, one who does not meets the check).
 */
export const BOSS_PHASE_PIP = true;
export const BOSS_PHASE_PIP_SHARE = 0.5;
/** A boss arena's free health pickup lies this far from the player's start. */
export const BOSS_PIP_M = 5;
/** Banked pickups come back this far from the player's start. */
export const BANKED_RING_M = 3;
/** When the room is empty, the next wave entry comes this long after (if it was due later). */
export const EARLY_GAP_S = 1.5;
/** A room past STALL_FROM_S with no kill for STALL_RUSH_S: its snipers, bombers and healers close in. */
export const STALL_RUSH_S = 25;
export const STALL_FROM_S = 60;
/**
 * When this few are left alive (nothing else queued or arriving), the next wave entry comes
 * EARLY_FEW_S after (if it was due later). With nothing left to come, the last RUSH_LEFT rush
 * (EnemyAI.rush). Neither in boss rooms (the boss is one enemy, its escorts keep their times).
 */
export const FEW_LEFT = 1;
export const EARLY_FEW_S = 3;
export const RUSH_LEFT = 2;
/**
 * Acts II and III have no dead air (the judge's round: their rooms were 40-60 s of waiting on waves): the next wave
 * comes LATE_EARLY_FEW_S after the room is down to LATE_FEW_LEFT, the last LATE_RUSH_LEFT rush, and a room with no
 * kill for LATE_STALL_RUSH_S (past LATE_STALL_FROM_S) brings its snipers, bombers and healers in.
 */
export const LATE_FEW_LEFT = 3;
export const LATE_EARLY_FEW_S = 1;
export const LATE_RUSH_LEFT = 3;
export const LATE_STALL_FROM_S = 15;
export const LATE_STALL_RUSH_S = 6;
/** Seconds a spawn is telegraphed before it arrives. */
export const SPAWN_TELL_S = 1;
/** A holdPad room keeps at most this share of the act's live cap alive at once. */
export const PAD_LIVE_SHARE = 0.7;
/**
 * Act III's challenge rooms keep at most this many alive at once (the act's fights 12-14): the goal is the room's
 * pressure, so the crowd is not (the judge lost three health in 18 s to 29 of them).
 */
export const ACT3_CHALLENGE_LIVE = 9;
/** Act III's challenge rooms take one health in any this many seconds at most (its fights: 1.8 s). */
export const ACT3_CHALLENGE_BURST_S = 2.5;
/** Act III's challenge rooms send at most this many all told (splitlings counted). */
export const ACT3_CHALLENGE_UNITS = 36;
/** A LAVA TIDE room keeps this many fewer alive at once (the floor shrinks; the crowd shrinks with it). */
export const LAVA_LIVE_LESS = 3;
/** A LAVA TIDE room's ranged fire comes this many times further apart (eyes go to the floor as well). */
export const LAVA_VOLLEY_MUL = 1.6;
/** Act III's challenge rooms space their ranged fire this many times further apart. */
export const ACT3_CHALLENGE_VOLLEY_MUL = 1.5;
/** A holdPad objective's pad: radius in metres. */
export const PAD_RADIUS = 3;
/** Chance a plain spawn is made elite in an ELITE SQUAD room (the act's own elites come from the plan). */
export const ELITE_SQUAD_CHANCE = 0.25;

export type Interpreter = (text: string, previous: Recipe | undefined, deps: InterpretDeps) => Promise<InterpretResult>;
export type { Calibrator } from './arm';

/** What the presentation hears about the gun: a build started (the gun comes apart), a gun is in hand. */
export interface GunListener {
  onBuild?(text: string): void;
  /** The gun now held (also after a failed build, to put it back together). */
  onGun?(recipe: Recipe): void;
}
export interface RunListener extends GunListener {
  /** A room's sim was made (run start, next room): rebuild the arena, move the camera to the start. */
  onRoom?(sim: Sim, layout: Layout): void;
  /** The player's last pip went: the run is over (state.phase is 'dead'). */
  onDead?(state: RunState): void;
  /** Act III's boss fell and its draft is done: the run is won (state.phase is 'won'). */
  onWon?(state: RunState): void;
  /** A cleared room gave back `pips` health (the clear heal); `text` says it (clearHealWord). */
  onClearHeal?(pips: number, text: string): void;
  /** The open pick's cards are drawn (Run.offers). */
  onOffers?(): void;
}

export interface RunDeps {
  hud: Hud;
  /** Passed to every interpret call; the caller may set `model` on it once loaded. */
  interpretDeps: InterpretDeps;
  makeSim(layout: Layout, seed: number): Sim;
  /** Defaults to interpret(). */
  interpret?: Interpreter;
  /** What arm() calibrates with; defaults to calibrate() from balance/range. */
  calibrate?: Calibrator;
  /** The run wants an answer to `label` (first gun or change): open the text box. */
  ask?(label: string): void;
  on?: RunListener;
}

/** How a run starts: the career's loadout (RunStart without the seed) and the slots it uses. */
export type RunOptions = Omit<RunStart, 'seed'> & { chipSlotsUsed?: number };

export const FIRST_GUN_LABEL = 'TYPE ANY GUN';
const ROMAN = ['', 'I', 'II', 'III'] as const;
export const actName = (act: number) => `Act ${ROMAN[act] ?? act}`;
/** "Act II · room 3" (rooms counted from 1; the boss is "boss"). */
export const depthLabel = (act: number, step: number) => (step >= STEPS_PER_ACT ? `${actName(act)} · boss` : `${actName(act)} · room ${step + 1}`);
export const deathNotice = (act: number, step: number) => `DEAD · ${depthLabel(act, step).toUpperCase()} · ENTER`;

/** The corner lines: the original prompt in quotes, then each change; prompts still building end in an ellipsis. */
export function promptLines(prompts: readonly string[], pending: readonly string[]): string[] {
  const line = (p: string, i: number) => (i === 0 ? `“${p}”` : `+ ${p}`);
  const n = prompts.length;
  return [...prompts.map(line), ...pending.map((p, i) => `${line(p, n + i)}…`)];
}

/** Corner lines past this many changes are cut (the range corner and the death card). */
export const KEEP_LAST_PROMPTS = 4;

/**
 * A long prompt list cut to the first line, a "+N more" line and the last `keep`.
 * Cut only when at least two would be hidden: a "+1 more" line would take the room of
 * the one it hides.
 */
export function clipPrompts(lines: readonly string[], keep: number = KEEP_LAST_PROMPTS): string[] {
  const hidden = lines.length - 1 - keep;
  return hidden >= 2 ? [lines[0]!, `+${hidden} more`, ...lines.slice(-keep)] : [...lines];
}

/**
 * The run's HUD corner, kept to one line however many changes were typed: the first prompt
 * in quotes and a change count, then the change still building (if any). The whole list is
 * on the pause screen and the death card.
 */
export function compactPrompts(prompts: readonly string[], pending: string | null): string[] {
  if (prompts.length === 0) return pending === null ? [] : [`“${pending}”…`];
  const n = prompts.length - 1;
  const first = `“${prompts[0]}”${n > 0 ? ` +${n} change${n === 1 ? '' : 's'}` : ''}`;
  return pending === null ? [first] : [first, `+ ${pending}…`];
}

/** The description's first sentence, cut to DESCRIPTION_MAX characters. */
export const DESCRIPTION_MAX = 64;
export function oneLine(text: string, max = DESCRIPTION_MAX): string {
  const first = text.split(/(?<=[.;!?])\s/)[0]!.replace(/[.;]$/, '').trim();
  return first.length <= max ? first : `${first.slice(0, max - 1).trimEnd()}…`;
}

/** The line under the prompts: the gun's name and its stat line ("Bee Gun · SPREAD ×6 · HOMING · POISON"). */
export function gunDescription(r: Recipe, building: boolean): string {
  return building ? `BUILDING ${r.look.name.toUpperCase()}…` : `${r.look.name} · ${statLine(r)}`;
}

/** The tags of a typed gun the synergy perks read (progress/mods.ts GunTags; picks.ts tagsOf). */
export const gunTags = (r: Recipe): GunTags => tagsOf(r);

/** The sim's RunTune for these mods (the gun's synergies already applied) and the room's boss hp factor. */
export function tuneFor(m: RunMods, maxPips: number, bossHpMul = 1): RunTune {
  return {
    ...NEUTRAL_TUNE, maxPips, damageMul: m.damageMul, fireRateMul: m.fireRateMul, reloadSpeedMul: m.reloadSpeedMul, magazineMul: m.magazineMul,
    critMul: m.critMul, spreadMul: m.spreadMul, shotSpeedMul: m.shotSpeedMul, effectPowerMul: m.effectPowerMul, effectRadiusMul: m.effectRadiusMul,
    enemyHpMul: m.enemyHpMul, bossHpMul: m.bossHpMul * bossHpMul, enemySpeedMul: m.enemySpeedMul, enemyFireRateMul: m.enemyFireRateMul,
    orbSpeedMul: m.orbSpeedMul, telegraphMul: m.telegraphMul, dropChanceMul: m.dropChanceMul,
  };
}

/** The body's share of RunMods, for player.ts setBody (main.ts and the bot apply Run.body when it changes). */
export const bodyOf = (m: RunMods): BodyMods => ({
  speedMul: m.speedMul, jumpMul: m.jumpMul, airJumps: m.airJumps, dashCharges: m.dashCharges, dashCooldownMul: m.dashCooldownMul, dashGraceMul: m.dashGraceMul,
});

const EPS = 1e-9;

/** The objective debug.node('challenge') uses when none is passed: one of `kinds`, picked by the run seed and place. */
export function debugObjective(seed: number, act: number, step: number, kinds: readonly ObjectiveKind[]): ObjectiveKind {
  const list = kinds.length > 0 ? kinds : (['survive'] as const);
  return list[hashSeed(seed, 'debug-objective', act, step) % list.length]!;
}

/** POWDER KEG: barrels between the player's start and the spawn points (55% of the way), clear of solids. */
export function extraBarrels(layout: Layout, seed: number): Vec3[] {
  const st = layout.playerStart;
  const inside = (x: number, z: number) => layout.solids.some((b) => x > b.min[0] - 0.8 && x < b.max[0] + 0.8 && z > b.min[2] - 0.8 && z < b.max[2] + 0.8);
  const out: Vec3[] = [];
  const n = layout.spawns.length;
  const first = n > 0 ? Math.floor(hash01(seed, 31) * n) : 0;
  for (let i = 0; i < n && out.length < ARENA_TUNE.barrels; i++) {
    const sp = layout.spawns[(first + i) % n]!;
    const x = st[0] + (sp[0] - st[0]) * 0.55;
    const z = st[2] + (sp[2] - st[2]) * 0.55;
    if (inside(x, z) || Math.hypot(x - st[0], z - st[2]) < 5) continue;
    if (out.some((b) => Math.hypot(b[0] - x, b[2] - z) < 3)) continue;
    out.push([x, 0, z]);
  }
  return out;
}

/** LAVA TIDE: four strips `w` metres wide along the arena's walls (none at 0). */
export function lavaStrips(w: number): Hazard[] {
  if (w <= 0) return [];
  const lo = ARENA_BOUNDS.min, hi = ARENA_BOUNDS.max;
  return [
    { kind: 'lava', min: [lo[0], lo[2]], max: [lo[0] + w, hi[2]] },
    { kind: 'lava', min: [hi[0] - w, lo[2]], max: [hi[0], hi[2]] },
    { kind: 'lava', min: [lo[0] + w, lo[2]], max: [hi[0] - w, lo[2] + w] },
    { kind: 'lava', min: [lo[0] + w, hi[2] - w], max: [hi[0] - w, hi[2]] },
  ];
}

/** LAVA TIDE: the inert band between widths `a` and `b` (drawn as lava, harmless until armed). */
export function lavaBand(a: number, b: number): Hazard[] {
  if (b <= a) return [];
  const lo = ARENA_BOUNDS.min, hi = ARENA_BOUNDS.max;
  return [
    { kind: 'lava', min: [lo[0] + a, lo[2] + a], max: [lo[0] + b, hi[2] - a], inert: true },
    { kind: 'lava', min: [hi[0] - b, lo[2] + a], max: [hi[0] - a, hi[2] - a], inert: true },
    { kind: 'lava', min: [lo[0] + b, lo[2] + a], max: [hi[0] - b, lo[2] + b], inert: true },
    { kind: 'lava', min: [lo[0] + b, hi[2] - b], max: [hi[0] - b, hi[2] - a], inert: true },
  ];
}

/** LAVA TIDE: floor lines ('aim' telegraphs) along the edge the tide will reach, `w` in from each wall. */
export function lavaEdge(w: number): Telegraph[] {
  const lo = ARENA_BOUNDS.min, hi = ARENA_BOUNDS.max;
  const x0 = lo[0] + w, x1 = hi[0] - w, z0 = lo[2] + w, z1 = hi[2] - w, y = 0.02;
  const line = (a: Vec3, b: Vec3): Telegraph => ({ kind: 'aim', pos: a, to: b, radius: 0.25, leftS: LAVA_WARN_S });
  return [line([x0, y, z0], [x0, y, z1]), line([x1, y, z0], [x1, y, z1]), line([x0, y, z0], [x1, y, z0]), line([x0, y, z1], [x1, y, z1])];
}

/** A pick's category as the card's small tag ("YOU TYPED" for an idea typed at the start). */
export const PICK_TAG: Readonly<Record<PickCategory, string>> = { held: 'YOU TYPED', sig: 'YOURS', effect: 'EFFECT', flight: 'FLIGHT', more: 'MORE', shape: 'SHAPE', wild: 'WILD' };

/** The most candidates of one category tried before the next category is asked. */
const TRIES_PER_CATEGORY = 6;

const plainResult = (recipe: Recipe, readback?: ReadSpan[]): InterpretResult =>
  ({ recipe, via: 'matcher', ms: 0, coverage: 1, modelMs: null, unreadWords: [], readNotes: [], ...(readback ? { readback } : {}) });

const sameGun = (a: Recipe, b: Recipe) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

/** What a planned card adds, as idea keys: its new effects and flights, its held idea's units, its own id. */
function cardIdeas(c: PlannedCard): string[] {
  const out = new Set<string>([`id:${c.id.replace(/^held:/, '')}`, `title:${c.title.replace(/ FRAME$/, '')}`]);
  const had = new Set(c.before.rules.map((r) => r.effect.kind));
  for (const r of c.armed.rules) if (!had.has(r.effect.kind)) out.add(`fx:${IDEA_OF[r.effect.kind] ?? r.effect.kind}`);
  const flew = new Set(c.before.projectile.flight);
  for (const f of c.armed.projectile.flight) if (f !== 'straight' && !flew.has(f)) out.add(`flight:${f}`);
  return [...out];
}
/** Same firing (kind and class): the gun's numbers carry over. */
const sameFrame = (a: Recipe, b: Recipe) => a.emitter.kind === b.emitter.kind && (a.cls ?? '') === (b.cls ?? '');
/** HARDER HITS: the shot's damage × this on top of the card's budget (at the same fire rate). */
export const HARDER_HITS_MUL = 1.3;
/** The stat rows (gundiff labels) a stat card is about. */
const CARD_ABOUT: Readonly<Record<string, readonly string[]>> = {
  barrel: ['shots', 'spread'], mag: ['mag'], rate: ['rate'], reload: ['reload'], range: ['range'], big: ['size'], spread: ['spread'],
  crit: ['crit'], scope: ['zoom'], damage: [],
};
const ASKED_LABEL: Partial<Record<string, string>> = { rate: 'rate', magazine: 'mag', reload: 'reload', count: 'shots', spread: 'spread', range: 'range', size: 'size' };
/** What a card is about: its own stats, and the stats its words asked for. */
function aboutOf(o: PickOption, asked: readonly { stat: string }[]): Set<string> {
  const out = new Set<string>(CARD_ABOUT[o.id] ?? o.about ?? []);
  for (const a of asked) { const l = ASKED_LABEL[a.stat]; if (l) out.add(l); }
  return out;
}

/** First words of two-word weapon nouns ("Grenade Launcher"): part of the noun a shape card replaces. */
const NOUN_HEAD = new Set(['grenade', 'rocket', 'assault', 'sniper', 'nail', 'water', 'laser', 'bolt', 'pump', 'double', 'harpoon', 'flare', 'machine', 'hand', 'heavy']);
/**
 * The gun's name after a card: the card's own words in front, and the words the gun had kept (a pick never
 * renames away what was picked before). A shape card replaces the noun. Within the name's cap (MAX_WORDS,
 * MAX_CHARS), the oldest kept words go first; the card's own words and the noun stay.
 */
export function keptName(before: string, after: string, shape: boolean): string {
  const low = (w: string) => w.toLowerCase();
  const aw = after.split(/\s+/).filter(Boolean);
  // A barrel word replaces the one before it ("Twin Pistol" + a barrel is "Triple Pistol", not "Triple Twin Pistol").
  const newBarrel = aw.some((w) => BARREL_WORDS.test(w)) && !before.split(/\s+/).some((w) => aw.map(low).includes(low(w)) && BARREL_WORDS.test(w));
  const bw = before.split(/\s+/).filter((w) => w && !(newBarrel && BARREL_WORDS.test(w)));
  const inB = new Set(bw.map(low)), inA = new Set(aw.map(low));
  const added = aw.filter((w) => !inB.has(low(w)));
  if (added.length === 0 && bw.every((w) => inA.has(low(w)))) return capName(aw, nounLen(aw), []);
  let ws: string[];
  let noun: number;
  if (shape) {
    const cut = bw.length >= 2 && NOUN_HEAD.has(low(bw[bw.length - 2]!)) ? 2 : 1;
    const adj = bw.slice(0, -cut).filter((w) => !inA.has(low(w)));
    ws = [...adj, ...aw];
    noun = Math.min(aw.length, 2);
    if (aw.length >= 2 && !NOUN_HEAD.has(low(aw[aw.length - 2]!))) noun = 1;
    // The card's own words are its noun (and any word it read in front).
    for (const w of aw) if (!added.includes(w)) added.push(w);
  } else {
    ws = [...added, ...bw];
    noun = bw.length >= 2 && NOUN_HEAD.has(low(bw[bw.length - 2]!)) ? 2 : 1;
  }
  return capName(ws, noun, added);
}

const BARREL_WORDS = /^(?:twin|triple|quad|double)$/i;

/**
 * A frame card's name: the gun's typed name with the frame's noun after it ("Rubber Duck" + minigun = "Rubber Duck
 * Minigun", "Pistol" + crossbow = "Pistol Crossbow"); an earlier graft's noun (`graft`) is replaced, not stacked.
 * Within MAX_WORDS and MAX_CHARS the words furthest from the noun go first.
 */
export function graftName(name: string, frame: string, graft: string | null = null): string {
  let base = name.trim();
  if (graft) {
    const re = new RegExp(`\\s*\\b${graft.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    base = base.replace(re, '').trim();
  }
  const noun = frame.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  if (new RegExp(`\\b${frame}$`, 'i').test(base)) return base;
  const ws = base.split(/\s+/).filter(Boolean);
  const nn = noun.split(' ').length;
  while (ws.length > 0 && (ws.length + nn > MAX_WORDS || `${ws.join(' ')} ${noun}`.length > MAX_CHARS)) ws.shift();
  return ws.length > 0 ? `${ws.join(' ')} ${noun}` : noun;
}
/** A name's noun length: two words for "Grenade Launcher", else one. */
const nounLen = (ws: readonly string[]) => (ws.length >= 2 && NOUN_HEAD.has(ws[ws.length - 2]!.toLowerCase()) ? 2 : 1);
/** At most this many words in front of the gun's noun ("Shocking Magnetic Gun"): the readback keeps the full list. */
export const NAME_MODIFIERS = 2;
/**
 * `ws` cut to the noun and NAME_MODIFIERS words in front (and MAX_WORDS, MAX_CHARS): the oldest kept word (the one
 * nearest the noun that is not `fresh`) goes first, then the oldest of the rest; the noun stays.
 */
function capName(words: readonly string[], noun: number, fresh: readonly string[]): string {
  const ws = [...words];
  const fits = (x: string[]) => x.length <= Math.min(MAX_WORDS, noun + NAME_MODIFIERS) && x.join(' ').length <= MAX_CHARS;
  while (!fits(ws) && ws.length > noun) {
    let k = -1;
    for (let i = ws.length - noun - 1; i >= 0; i--) if (!fresh.includes(ws[i]!)) { k = i; break; }
    ws.splice(k < 0 ? ws.length - noun - 1 : k, 1);
  }
  return ws.join(' ');
}

/** Effects that read as one idea on a card ("FREEZE" brings freeze and a slow). */
const IDEA_OF: Partial<Record<EffectKind, string>> = { freezeTime: 'freeze', slowEnemies: 'freeze', glue: 'freeze', corpseExplode: 'explode', gasCloud: 'poison', zone: 'burn' };

/** A perk card's rows: what the perk changes on this gun, else the card's own numbers. */
function perkCardRows(o: PickOption, rows: { text: string; better: boolean }[], gun: Recipe): { text: string; better: boolean }[] {
  if (rows.length > 0 || !o.numbers) return rows;
  const g = normalize(gun);
  return o.numbers({ before: g, after: g }).slice(0, 3).map((text) => ({ text, better: true }));
}

/** A card perk's rows: what its numbers do to the gun and the body ("HEALTH 5 → 4"), else its blurb's fragments. */
function perkRows(id: string, armed: Recipe, maxPips: number, mods: RunMods): { text: string; better: boolean }[] {
  const perk = PERK_BY_ID.get(id);
  if (!perk) return [];
  const m = perk.mods;
  const rows: { text: string; better: boolean }[] = [];
  const n = (x: number) => String(Math.round(x));
  if (m.damageMul !== undefined && m.damageMul !== 1) {
    const d = armed.projectile.damage * mods.damageMul;
    rows.push({ text: `DAMAGE ${n(d)} → ${n(d * m.damageMul)}`, better: m.damageMul > 1 });
  }
  if (m.fireRateMul !== undefined && m.fireRateMul !== 1) rows.push({ text: `FIRE RATE ${armed.emitter.rate.toFixed(1)} → ${(armed.emitter.rate * m.fireRateMul).toFixed(1)}/s`, better: m.fireRateMul > 1 });
  if (m.maxPips) rows.push({ text: `HEALTH ${maxPips} → ${maxPips + m.maxPips}`, better: m.maxPips > 0 });
  if (m.dashCharges) rows.push({ text: `DASHES ${mods.dashCharges} → ${mods.dashCharges + m.dashCharges}`, better: true });
  if (m.airJumps) rows.push({ text: `AIR JUMPS ${mods.airJumps} → ${mods.airJumps + m.airJumps}`, better: true });
  return rows;
}

export class Run {
  state: RunState;
  sim!: Sim;
  layout!: Layout;
  /** The run's progression (acts, map, perks, scrap, health); replaced by every progression call. */
  progress!: RunProgress;
  /** What the run did, for the career (applyRun) once it ends. */
  summary!: RunSummary;
  /** progress.mods with the gun in hand's synergies (what the sim and the body honour). */
  mods!: RunMods;
  /** bodyOf(mods): a new object whenever the mods are refreshed (main.ts and the bot pass it to setBody). */
  body!: BodyMods;
  /** The perks' and chips' event hooks, on the sim's rng. */
  readonly hooks = new HookRunner();
  private readonly deps: RunDeps;
  /** The prompt being built, if any. */
  private pending: string | null = null;
  /** The gun's POWER ledger (gunbudget.ts nextLedger), at BUDGET_TOTAL × tuning; null before a gun is typed. */
  private ledger: Budget | null = null;
  /** The last panel's words, readback and before → after, so a new room's budget redraws it. */
  private shown: { result: InterpretResult; text: string; before: Recipe | null; after: Recipe; tuning: number } | null = null;
  /** Edits typed this run (each grants TUNING_STEP of budget, gunbudget.ts tuningMul). */
  private edits = 0;
  /** Asked numbers kept through calibration (gunbudget.ts pins). */
  private pins: Pins = {};
  /** The shot's damage × this over calibration, so an edit never makes the gun weaker (EDIT_DAMAGE_FLOOR); 1 until one needed it. */
  private boost: EditBoost = NO_BOOST;
  /** Ideas typed at the start that the start cap held back (startcap.ts), in typed order: offered as picks later. */
  heldBack: HeldIdea[] = [];
  /** The run's PICK A CHANGE screens so far (cards shown, the one taken): a passed-over card rests, a stat card stacks a few times. */
  pickHistory: PickScreen[] = [];
  /** What the run's start gun is (signature.ts): its class, its intrinsic effect and its noun, for the signature cards. */
  private sig: SigKeys | null = null;
  /** The start gun's signature keys (worked out from the gun in hand when the run did not record them). */
  sigKeys(): SigKeys {
    if (!this.sig) this.sig = sigKeys(this.typed);
    return this.sig;
  }
  /** The frame noun the last frame card grafted on ("minigun"), replaced by the next one; null with none. */
  graft: string | null = null;
  /** The open pick's cards (null while they are drawn, or with no pick open), and what they were drawn for. */
  private cards: PlannedCard[] | null = null;
  private cardsKey = '';
  private cardsJob: Promise<void> = Promise.resolve();
  /** The typed gun as interpreted, before calibration: each room arms it at its own budget. */
  private typed: Recipe = normalize(STARTER);

  /** The gun as typed (interpreted, before calibration): what an edit is read onto, here and in the range. */
  get typedGun(): Recipe {
    return this.typed;
  }
  /** A gun has been typed this run (the starter is held until then). */
  private gunTyped = false;
  private setup: RoomSetup | null = null;
  /** progress.mods.budgetMul when `setup` was made (a workshop chip bought since moves the budget). */
  private setupMul = 1;
  private waves: WaveEntry[] = [];
  /** Wave entries due so far (spawned, or queued behind the cap). */
  private nextWave = 0;
  /** Spawn calls that are due but held back by LIVE_CAP, oldest first. */
  private queued: { kind: SpawnKind; rank?: EnemyRank; affix?: WaveEntry['affix']; opening?: boolean }[] = [];
  /** Enemies this room has sent or queued (the MAX_ROOM_UNITS cap for endless objectives). */
  private roomUnits = 0;
  /** Endless objectives: plans appended so far. */
  private loops = 0;
  /** Seconds the room clock was moved forward (waves brought early when the room was emptied). */
  private skipS = 0;
  /** Sim time of the last kill (combo), and pips when the fight started (clear bonus). */
  private lastKillAt = -Infinity;
  private pipsAtFight = 0;
  /** Sim time the fight started. */
  private fightStartS = 0;
  /** Spawn picks so far this room (pickSpawn cycles through the far spawns). */
  private spawnCount = 0;
  /** Bumped by start(): a build begun in an earlier run is dropped. */
  private generation = 0;
  /** What the enemies counter shows; undefined forces the next update. */
  private shownEnemies: number | null | undefined = undefined;
  /** The objective's pad (holdPad) and carrier target id (carrier). */
  pad: Vec3 | null = null;
  carrier = -1;
  /**
   * False while the range has the HUD (main.ts switches it): the run then writes nothing
   * to the HUD and asks nothing; setActive(true) repaints and asks what is owed.
   */
  private active = true;

  constructor(deps: RunDeps) {
    this.deps = deps;
    this.hooks.sink = {
      scrap: (n) => this.earnScrap(n),
      score: (n) => { this.addScore('bonus', Math.round(n * this.mods.scoreMul)); },
    };
    this.state = this.fresh(0, 0);
    this.begin(0, {});
    this.enterCombat(false);
  }

  /** A fresh run on act I's map with the starter gun, asking for the first gun in the first room. */
  start(seed: number, startedAt: number, opts: RunOptions = {}): Promise<void> {
    this.generation++;
    this.pending = null;
    this.state = this.fresh(seed, startedAt);
    this.ledger = null;
    this.shown = null;
    this.edits = 0;
    this.pins = {};
    this.boost = NO_BOOST;
    this.tunes = 0;
    this.heldBack = [];
    this.pickHistory = [];
    this.sig = null;
    this.graft = null;
    this.taught = new Set();
    this.lessons = [];
    this.lastClear = null;
    this.cards = null;
    this.cardsKey = '';
    if (this.active) this.deps.hud.setBudget(null);
    this.begin(seed, opts);
    if (this.progress.phase === 'room') this.enterCombat(true);
    else {
      // A start bonus's draft comes first: the first room loads (harmless) behind it.
      this.loadFirstLayout();
      this.setPhase('between');
      this.showHud();
    }
    return Promise.resolve();
  }

  private begin(seed: number, opts: RunOptions): void {
    this.progress = startRun({ ...opts, seed });
    this.state.seed = this.progress.seed;
    this.summary = emptySummary(this.progress.seed, this.progress.tier, this.progress.daily, this.progress.chips, opts.chipSlotsUsed ?? this.progress.chips.length);
    this.typed = normalize(STARTER);
    this.gunTyped = false;
    this.lostByRoom = [];
    this.hooks.reset(this.progress.mods.hooks);
    this.refreshMods();
    // Act I step 0 is always a Fight (runmap guarantees it): the run picks the first one.
    if (this.progress.phase === 'map') this.progress = this.pickFirst(this.progress);
  }

  private pickFirst(p: RunProgress): RunProgress {
    const first = mapChoices(p)[0]!;
    this.tally({ t: 'node', act: p.act, step: first.step, type: first.type });
    return chooseNodeP(p, first.id);
  }

  /**
   * The run gets (true) or gives up (false) the HUD and the text box. Becoming active
   * repaints the whole HUD and asks the question still owed, if any.
   */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (!on) return;
    this.showHud();
    const label = this.prompt();
    if (label) this.ask(label);
  }

  /** The question the run is waiting on (the text box label), or null when it is not asking. */
  prompt(): string | null {
    const { phase } = this.state;
    return phase === 'typing' ? FIRST_GUN_LABEL : null;
  }

  /** The screen the run is showing between rooms (progress.phase), or null in a room. */
  screen(): RunProgress['phase'] | null {
    const ph = this.state.phase;
    if (ph === 'between') {
      const p = this.progress.phase;
      return p === 'room' || p === 'boss' ? null : p;
    }
    return ph === 'won' ? 'won' : null;
  }

  /**
   * The player's answer to the current question: the first gun of the run (the only typing in a run; changes
   * come from PICK A CHANGE cards). Rejects when the run is not asking. A blank first gun builds nothing and
   * asks again. The gun is capped (startcap.ts): one powerful idea; the rest are said "LATER" and kept in
   * heldBack for the picks.
   */
  async answer(text: string): Promise<InterpretResult> {
    const from = this.state.phase;
    if (from !== 'typing') throw new Error(`the run is not asking for a gun (phase ${from})`);
    const t = text.trim();
    if (t === '') {
      this.ask(FIRST_GUN_LABEL);
      return plainResult(this.state.recipe);
    }
    const gen = this.generation;
    this.setPhase('building');
    this.pending = t;
    this.showPrompts();
    this.showBanner();
    this.deps.on?.onBuild?.(t);

    let result: InterpretResult;
    let recipe: Recipe;
    let pins: Pins;
    let held: HeldIdea[];
    try {
      const read = (x: string) => (this.deps.interpret ?? interpretText)(x, undefined, this.deps.interpretDeps);
      ({ result, held } = await capStartGun(t, await read(t), read));
      const first = this.armAt(result.recipe, 0, {}, NO_BOOST);
      const charge = typedChargeS(t);
      const asked = [...(result.asked ?? []), ...(charge !== undefined ? [{ stat: 'charge' as const, factor: 1, set: charge }] : [])];
      pins = pinsAfter({}, null, first, asked);
      recipe = this.armAt(result.recipe, 0, pins, NO_BOOST);
    } catch (err) {
      if (gen === this.generation && this.state.phase === 'building') {
        this.pending = null;
        this.setPhase(from);
        this.showPrompts();
        this.deps.on?.onGun?.(this.sim.recipe);
        this.ask(this.prompt()!);
      }
      throw err;
    }
    // Died, or a new run started, while it built: the gun is never held.
    if (gen !== this.generation || this.state.phase !== 'building') return { ...result, recipe };

    this.pending = null;
    this.edits = 0;
    this.pins = pins;
    this.boost = NO_BOOST;
    this.heldBack = held;
    this.ledger = nextLedger(null, result.budget, false, BUDGET_TOTAL * tuningMul(0), result.replaced ?? []);
    this.shown = { result, text: t, before: null, after: recipe, tuning: 0 };
    this.state.prompts.push(t);
    this.typed = result.recipe;
    this.sig = sigKeys(result.recipe);
    this.tally({ t: 'prompt', text: t, act: this.progress.act, first: true });
    this.gunTyped = true;
    this.sim.setRecipe(recipe);
    this.state.recipe = this.sim.recipe;
    this.progress = setGun(this.progress, { ...gunTags(this.typed), threat: gunThreat(this.sim.recipe) });
    // The first room's plan was drawn before the gun: it is drawn again for the gun's tempo.
    if (this.setup && (this.progress.phase === 'room' || this.progress.phase === 'boss')) this.setup = { ...this.setup, plan: roomSetup(this.progress).plan };
    this.refreshMods();
    this.deps.on?.onGun?.(this.sim.recipe);
    this.startFight();
    this.showHud();
    this.showBudget('fresh');
    return { ...result, recipe: this.sim.recipe };
  }

  // ------------------------------------------------------------ PICK A CHANGE

  /** The last clear's health: what it mended and where health is now ("+1 HEALTH · 4/5"). */
  lastClear: { healed: number; pips: number; max: number } | null = null;
  /** The last clear's health line, as the pick screen says it ("+1 HEALTH · 4/5"; HEALTH FULL only when it is). */
  clearHealthLine(): string | null {
    const c = this.lastClear;
    if (!c) return null;
    return `${clearHealWord(c.healed, c.pips, c.max)} · ${c.pips}/${c.max}`;
  }

  /** The open pick's cards; null while they are being drawn or when no pick is open. */
  offers(): PickCard[] | null {
    if (this.progress.phase !== 'pick' || !this.cards) return null;
    return this.cards.map(({ id, cat, title, say, cost, rows, trade, tag }) => ({ id, cat, title, say, ...(cost ? { cost } : {}), rows, trade, ...(tag ? { tag } : {}) }));
  }

  /** Resolves once the open pick's cards are drawn (at once when they are, or no pick is open). */
  async offersReady(): Promise<PickCard[] | null> {
    for (let i = 0; i < 4 && this.progress.phase === 'pick' && !this.cards; i++) await this.cardsJob;
    return this.offers();
  }

  /** What a reroll of the open pick costs (0 free, scrap at a workshop's EXTRA PICK), or null when it cannot. */
  pickRerollCost(): number | null {
    return pickRerollPrice(this.progress);
  }

  /** Takes card `i` of the open pick: the gun changes exactly as the card said (or the perk is granted). */
  pick(i: number): void {
    if (this.state.phase !== 'between' || this.progress.phase !== 'pick') throw new Error('no pick open');
    const card = this.cards?.[i];
    if (!card) throw new Error(this.cards ? `no card ${i}` : 'the cards are still being drawn');
    this.pickHistory.push({ offered: this.cards!.map((c) => c.id), taken: card.id });
    this.cards = null;
    this.commitCard(card);
    this.progressStep(() => pickTaken(this.progress));
  }

  /**
   * For checks (tests, the bot harness): reads `text` as a change onto the gun through exactly the path a card
   * takes (the floor holds unless the words ask for a trade, TRADE_ASKED) and holds the result. Returns the
   * reading; a change that changes nothing (`noChange`) leaves the gun as it is.
   */
  async applyEdit(text: string): Promise<InterpretResult> {
    const card = await this.planChange({ id: 'typed', title: text, rule: text, say: text, cat: 'more', edit: text }, TRADE_ASKED.test(text));
    if (!card) {
      const res = await (this.deps.interpret ?? interpretText)(text, this.typed, this.deps.interpretDeps);
      return { ...res, recipe: this.sim.recipe, noChange: res.noChange || 'no change' };
    }
    this.commitCard(card);
    this.showHud();
    return { ...card.result, recipe: this.sim.recipe };
  }

  /**
   * For checks: option `o` worked out on a copy of the gun in hand exactly as a card would be (nothing is
   * changed): its rows and the guns before and after, or null when it would change nothing.
   */
  async tryOption(o: PickOption): Promise<{ title: string; say: string; rows: PickCard['rows']; before: Recipe; after: Recipe; perk?: string } | null> {
    const c = await this.planChange(o, o.trade === true);
    return c ? { title: c.title, say: c.say, rows: c.rows, before: c.before, after: c.armed, ...(c.perk ? { perk: c.perk } : {}) } : null;
  }

  /** For checks (the page's debug hooks): takes pool card `id` as a pick would; false when it changes nothing. */
  async debugCard(id: string): Promise<boolean> {
    const o = PICK_BY_ID.get(id);
    if (!o) throw new Error(`no card ${id}`);
    const card = await this.planChange(o, o.trade === true);
    if (!card) return false;
    this.commitCard(card);
    this.showHud();
    return true;
  }

  /** A planned card made real: the gun (or the perk), the ledger, the panel, the prompts. */
  private commitCard(card: PlannedCard): void {
    if (card.perk) {
      this.progress = grantPerk(this.progress, card.perk);
      this.hooks.reset(this.progress.mods.hooks, true);
      this.syncHealth();
      this.tally({ t: 'perk', id: card.perk });
    } else {
      const granted = card.edits > this.edits;
      this.edits = card.edits;
      this.pins = card.pins;
      this.boost = card.boost;
      this.ledger = nextLedger(this.ledger, card.result.budget, this.ledger !== null, BUDGET_TOTAL * tuningMul(card.edits), card.result.replaced ?? []);
      this.shown = { result: card.result, text: card.title, before: card.before, after: card.armed, tuning: granted ? tuningMul(card.edits) - tuningMul(card.edits - 1) : 0 };
      this.typed = card.typed;
      this.sim.setRecipe(card.armed);
      this.state.recipe = this.sim.recipe;
      this.progress = setGun(this.progress, { ...gunTags(this.typed), threat: gunThreat(this.sim.recipe) });
    }
    if (card.held !== undefined) this.heldBack = this.heldBack.filter((_, k) => k !== card.held);
    const frame = PICK_BY_ID.get(card.id)?.frame;
    if (frame && !card.perk) this.graft = frame;
    this.state.prompts.push(card.title);
    this.tally({ t: 'prompt', text: card.title, act: this.progress.act, first: false, ...(frame && !card.perk ? { frame: true } : {}) });
    this.refreshMods();
    if (!card.perk) {
      this.deps.on?.onGun?.(this.sim.recipe);
      this.showBudget('fresh');
    }
  }

  /** Rerolls the open pick's cards (a free reroll, or scrap at a workshop's EXTRA PICK). */
  rerollPick(): void {
    const before = this.progress.scrap;
    const shown = this.cards?.map((c) => c.id) ?? [];
    this.progressStep(() => rerollPickP(this.progress));
    if (shown.length > 0) this.pickHistory.push({ offered: shown, taken: null });
    if (this.progress.scrap < before) this.tally({ t: 'scrap', delta: this.progress.scrap - before, held: this.progress.scrap });
  }

  /** Draws the open pick's cards (async: each is worked out on a copy of the gun) unless they are drawn already. */
  private drawCards(): void {
    const p = this.progress;
    const k = p.pick;
    if (p.phase !== 'pick' || !k) return;
    const key = `${this.generation}:${p.act}:${k.step}:${k.source}:${k.draws}:${this.state.room}:${this.state.prompts.length}`;
    if (key === this.cardsKey) return;
    this.cardsKey = key;
    this.cards = null;
    const job = this.planCards().then((cards) => {
      if (this.cardsKey === key) { this.cards = cards; this.deps.on?.onOffers?.(); }
    });
    this.cardsJob = job.catch(() => { if (this.cardsKey === key) this.cards = []; });
  }

  /** The cards for the open pick: per category in offerPlan's order, the first candidate that changes this gun. */
  private async planCards(): Promise<PlannedCard[]> {
    const p = this.progress;
    const k = p.pick!;
    const plan = offerPlan({
      seed: p.seed, act: p.act, step: k.step, source: k.source, draws: k.draws, gun: this.typed, armed: this.sim.recipe, perks: p.perks, held: this.heldBack,
      history: this.pickHistory, ...(k.rare ? { rare: true } : {}), sig: this.sigKeys(),
    });
    const want = pickCards(p);
    const out: PlannedCard[] = [];
    // What each card on the screen adds (its effects, flights, idea): two cards for one idea never share a screen.
    const ideas = new Set<string>();
    const order = [...plan.order];
    let oddDone = !plan.oddOne;
    // A signature card is the gun's own: never worn out by being shown (it rests SIG_DECLINE_SCREENS when passed over).
    const worn = (c: PickCandidate) => c.cat !== 'held' && c.cat !== 'sig' && plan.worn.has(familyOf(c.option));
    for (let i = 0; i < order.length; i++) {
      const cat = order[i]!;
      if (out.length >= want) break;
      // A RARE PICK fills the screen with wild cards where it can.
      const n = cat === 'held' ? plan.heldCards : k.rare && cat === 'wild' ? want : 1;
      let got = 0;
      let tries = 0;
      for (const c of plan.candidates[cat]) {
        if (got >= n || out.length >= want) break;
        if (worn(c)) break;
        if (tries++ >= TRIES_PER_CATEGORY) break;
        const card = await this.planCard(c);
        if (!card) continue;
        const its = cardIdeas(card);
        if (its.some((x) => ideas.has(x))) continue;
        for (const x of its) ideas.add(x);
        out.push(card);
        got++;
      }
      if (cat === 'shape' || cat === 'wild') {
        if (got > 0) oddDone = true;
        else if (!oddDone) {
          // The screen's shape-or-wild card: the other kind comes next.
          const other = cat === 'shape' ? 'wild' : 'shape';
          const at = order.indexOf(other, i + 1);
          if (at > i + 1) { order.splice(at, 1); order.splice(i + 1, 0, other); }
        }
      }
    }
    // The pool is worn thin for this gun: a family shown twice already may fill what is left.
    for (const cat of order) {
      if (out.length >= want) break;
      if (out.some((c) => c.cat === cat)) continue;
      let tries = 0;
      for (const c of plan.candidates[cat]) {
        if (!worn(c)) continue;
        if (tries++ >= TRIES_PER_CATEGORY) break;
        const card = await this.planCard(c);
        if (!card) continue;
        const its = cardIdeas(card);
        if (its.some((x) => ideas.has(x))) continue;
        for (const x of its) ideas.add(x);
        out.push(card);
        break;
      }
    }
    // The screen's rules (the judge's round: runs felt decided by card luck): at least one build-defining card (a new
    // effect, flight or frame: BUILD_CATS) and at least one that suits the gun as built (suitsGun). A RARE PICK is its
    // own kind of screen (wild cards and frames) and keeps them.
    if (!k.rare) {
      await this.fixScreen(out, plan, order, (c) => buildsGun(c.cat), (c) => buildsGun(c.cat));
      await this.fixScreen(out, plan, order, (c) => suitsGun(c.id, this.sim.recipe), (c) => suitsGun(c.option.id, this.sim.recipe));
    }
    return out;
  }

  /**
   * When no card on the screen has `has`, the last card that can go (not a held idea; not the screen's only
   * build-defining card) is swapped for the first candidate, in the plan's order, that has it (`cand`) and keeps the
   * screen's categories apart and its ideas unshared.
   */
  private async fixScreen(out: PlannedCard[], plan: ReturnType<typeof offerPlan>, order: readonly PickCategory[],
    has: (c: PlannedCard) => boolean, cand: (c: { cat: PickCategory; option: PickOption }) => boolean): Promise<void> {
    if (out.length === 0 || out.some(has)) return;
    const builds = out.filter((c) => buildsGun(c.cat)).length;
    for (let i = out.length - 1; i >= 0; i--) {
      const gone = out[i]!;
      if (gone.cat === 'held' || gone.cat === 'sig') continue;
      const keepBuild = buildsGun(gone.cat) && builds <= 1;
      const others = out.filter((_, j) => j !== i);
      const ideas = new Set(others.flatMap(cardIdeas));
      for (const cat of order) {
        if (cat === 'held' || (keepBuild && !buildsGun(cat)) || others.some((c) => c.cat === cat)) continue;
        let tries = 0;
        for (const c of plan.candidates[cat]) {
          if (c.cat === 'held' || !cand(c) || plan.worn.has(familyOf(c.option)) || out.some((x) => x.id === c.option.id)) continue;
          if (tries++ >= TRIES_PER_CATEGORY) break;
          const card = await this.planCard(c);
          if (!card || !has(card)) continue;
          if (cardIdeas(card).some((x) => ideas.has(x))) continue;
          out[i] = card;
          return;
        }
      }
    }
  }

  /** One candidate worked out on a copy of the gun, or null when it would change nothing. */
  private async planCard(c: PickCandidate): Promise<PlannedCard | null> {
    if (c.cat === 'held') {
      const h = c.held;
      const tries: { edit?: string; gun?: (r: Recipe) => Recipe }[] = [];
      if (h.count !== undefined) tries.push({ gun: (r) => ({ ...r, emitter: { ...r.emitter, count: Math.max(r.emitter.count, h.count!) } }) });
      else if (h.extra !== undefined) tries.push({ gun: (r) => ({ ...r, emitter: { ...r.emitter, [h.extra!]: h.extra === 'hands' ? 2 : 1 } }) });
      else tries.push({ edit: h.text }, { edit: `it also ${h.text}` });
      for (const t of tries) {
        const card = await this.planChange({ id: heldId(h), title: h.say, rule: h.text, say: (x) => heldSay(h, x), cat: 'held', ...t }, false);
        if (card) return { ...card, held: c.index };
      }
      return null;
    }
    return this.planChange(c.option, c.option.trade === true);
  }

  /** The gun after option `o` (read as an edit, or changed directly), armed through the edit path; null for no change. */
  private async planChange(o: PickOption, trade: boolean): Promise<PlannedCard | null> {
    const before = this.sim.recipe;
    const base = { id: o.id, cat: o.cat, title: o.title, trade, ...(o.cost ? { cost: o.cost } : {}), ...(o.cat === 'sig' ? { tag: sigTag(this.sigKeys()) } : {}) };
    // A trade's cost has its own line: its rows keep the stats it raises.
    const kept = (rows: PickCard['rows']) => (o.cost || trade ? rows.filter((r) => r.better) : rows);
    if (o.perk) {
      return { ...base, say: sayOf(o.say, { before, after: before }), rows: perkCardRows(o, kept(perkRows(o.perk, before, this.progress.health.maxPips, this.mods)), before), result: plainResult(this.typed), typed: this.typed, armed: before, before,
        pins: this.pins, boost: this.boost, edits: this.edits, perk: o.perk };
    }
    let result: InterpretResult;
    if (o.edit !== undefined) {
      result = await (this.deps.interpret ?? interpretText)(o.edit, this.typed, this.deps.interpretDeps);
      if (typeof result.noChange === 'string' && result.noChange !== '') return null;
    } else if (o.gun) {
      const typed = normalize(o.gun(this.typed));
      result = plainResult(typed, [{ text: o.title, start: 0, end: o.title.length, status: 'applied', became: o.title }]);
    } else return null;
    // A shape card changes the frame and keeps what was typed and picked (or is not offered).
    if (o.cat === 'shape' && o.edit !== undefined) {
      const carried = carryTyped(this.typed, result.recipe);
      if (!carried) return null;
      result = { ...result, recipe: normalize(carried) };
    }
    if (sameGun(result.recipe, this.typed)) return null;
    // A card's name keeps what was picked before (keptName); a typed edit (applyEdit) reads as the range reads it.
    if (o.cat === 'shape' && o.frame) {
      // A frame is a graft: the typed name stays in front of the new noun ("Rubber Duck Minigun"), and the gun keeps
      // its typed colours on the new frame.
      const t = this.typed.look;
      const look = { ...result.recipe.look, name: graftName(t.name, o.frame, this.graft), primary: t.primary, secondary: t.secondary, ...(t.paint ? { paint: t.paint } : {}), ...(t.glow ? { glow: t.glow } : {}) };
      result = { ...result, recipe: normalize({ ...result.recipe, look }) };
    } else {
      const named = o.id === 'typed' ? result.recipe.look.name : o.id === 'shape-creature' ? capName(result.recipe.look.name.split(' '), 1, []) : keptName(this.typed.look.name, result.recipe.look.name, false);
      if (named !== result.recipe.look.name) result = { ...result, recipe: normalize({ ...result.recipe, look: { ...result.recipe.look, name: named } }) };
    }
    // Only a card about the gun's numbers (MORE, a held idea, a shape) grants the budget step (tuningMul): an effect,
    // flight or wild card adds what it says and nothing else (a blink never brings a damage bump with it).
    const edits = this.edits + (grantsBudget(o) ? 1 : 0);
    const first = this.armAt(result.recipe, edits, this.pins);
    let pins = pinsAfter(this.pins, before, first, result.asked ?? []);
    // A new frame starts its damage and rate hand-backs afresh (the floor below gives back what it needs): a fire-rate
    // hand-back earned by a capped sniper round would make a rocket launcher fire ten times a second.
    let boost: EditBoost = o.cat === 'shape' ? { damage: 1, effects: this.boost.effects } : this.boost;
    // A card is about what it names: the gun's other numbers (fire rate, magazine, reload) stay where they were and
    // its share of the new budget goes to damage. HARDER HITS hits harder at the same fire rate.
    if (!trade && o.cat !== 'shape' && sameFrame(before, first)) {
      const about = aboutOf(o, result.asked ?? []);
      const b = normalize(before).emitter;
      const keep: Pins = { ...pins };
      if (!about.has('rate') && (keep.rate === undefined || o.id === 'damage')) keep.rate = b.rate;
      if (!about.has('mag') && keep.magazine === undefined) keep.magazine = b.magazine;
      if (!about.has('reload') && keep.reloadS === undefined) keep.reloadS = b.reloadS;
      pins = keep;
      if (o.id === 'damage') boost = { ...boost, damage: Math.min(EDIT_BOOST_MAX, boost.damage * HARDER_HITS_MUL) };
    }
    let armed = this.armAt(result.recipe, edits, pins, boost);
    // A change never makes the gun feel weaker: what it added is not paid for out of the shot's punch or the
    // effects it had (editBoost, effectBoost), and the hard floor keeps dps, burst and every kept effect.
    const more = editBoost(before, armed);
    const eff = effectBoost(before, armed);
    if (more > 1 || Object.keys(eff).length > 0) {
      const effects = { ...boost.effects };
      for (const k of Object.keys(eff) as EffectKind[]) effects[k] = Math.min(EDIT_BOOST_MAX, (effects[k] ?? 1) * eff[k]!);
      boost = { ...boost, damage: Math.min(EDIT_BOOST_MAX, boost.damage * more), effects };
      armed = this.armAt(result.recipe, edits, pins, boost);
    }
    if (!trade) {
      const typedNow = result.recipe;
      // The card's budget is felt: dps grows with it even when the shot's damage is at its limit (then the rate gives).
      const growth = (o.cat === 'more' || o.cat === 'held' || (o.cat === 'sig' && o.budget === true)) && edits > this.edits ? 1 + (tuningMul(edits) / tuningMul(edits - 1) - 1) * 0.8 : 1;
      ({ boost, recipe: armed } = floorBoost(before, boost, (b) => this.armAt(typedNow, edits, pins, b), growth));
    }
    // A shape that would keep everything but still hit softer (the floor at its cap) is not offered.
    if (o.cat === 'shape' && o.edit !== undefined && (shapeLoses(this.typed, armed) !== '' || shapeLoses(normalize(before), normalize(armed)) !== ''
      || (!trade && sustainedDps(armed) < sustainedDps(before) * 0.999))) return null;
    let diff = withDps(normalize(before), normalize(armed), [...statDiff(before, armed), ...lostFlights(normalize(before), normalize(armed))]);
    // The rows say what the card is about (and the damage it gained), never a stat that only moved with the budget.
    if (!trade && o.cat !== 'shape' && o.cat !== 'held') {
      const about = aboutOf(o, result.asked ?? []);
      diff = diff.filter((d) => d.label === 'damage' || d.label === 'dps' || about.has(d.label) || d.to === 'new' || d.to === 'gone');
      // A damage row that barely moved ("DAMAGE 97 → 100") reads as a weak card: a behaviour card says its own
      // numbers in its line instead.
      if (o.cat !== 'more') diff = diff.filter((d) => !((d.label === 'damage' || d.label === 'dps') && d.better && Number(d.to.replace(/[^\d.]/g, '')) < 1.12 * Number(d.from.replace(/[^\d.]/g, ''))));
    }
    // "+ BURN" rows say again what the card's line says: the card keeps the numbers that moved.
    const all = changeRows(diff, 5).filter((r) => !/^\+ /.test(r.text));
    const ctx = { before: normalize(before), after: normalize(armed) };
    let rows = kept(all).slice(0, 4);
    if (o.cat === 'shape' && o.edit !== undefined) {
      // A shape says how the new frame plays differently (rate, damage a shot, magazine, spread, blast), or is not offered.
      rows = shapeRows(ctx.before, ctx.after);
      if (rows.length < SHAPE_ROWS_MIN) return null;
    } else if (o.cat === 'more' && o.numbers) {
      rows = [...o.numbers(ctx).map((text) => ({ text, better: true })), ...rows].slice(0, 3);
    } else if (o.cat === 'more' && rows.length === 0) {
      // A MORE card whose stat is at its limit gave its budget elsewhere (the fire rate): it says the damage a second.
      const a = sustainedDps(ctx.before), b = sustainedDps(ctx.after);
      if (b > a * 1.01) rows = [{ text: `DAMAGE/S ${Math.round(a)} → ${Math.round(b)}`, better: true }];
    } else if (o.cat === 'sig') {
      // A signature card says its own numbers (the effect it adds or deepens, the stat it pushes), then the damage
      // it gained when it is about the gun's numbers.
      const own = (o.numbers ? o.numbers(ctx) : ownRows(ctx)).map((text) => ({ text, better: true }));
      const dmg = o.budget ? kept(all).filter((r) => r.better && !own.some((x) => x.text === r.text)) : [];
      rows = [...own, ...dmg].slice(0, 3);
    } else if (o.cat === 'effect' || o.cat === 'flight' || o.cat === 'wild') {
      // A behaviour card's rows are its own numbers (radius, damage, duration...), never a stat the budget moved.
      const own = o.numbers ? o.numbers(ctx) : ownRows(ctx);
      rows = own.map((text) => ({ text, better: true })).slice(0, 3);
    } else if (o.cat === 'held') {
      // A typed idea says its own numbers, then at most the damage it gained with the pick: never a stat that only
      // moved with the budget (a reload, another effect's burn). With no numbers of its own it says what it is about.
      const own = ownRows(ctx).map((text) => ({ text, better: true }));
      const about = aboutOf(o, result.asked ?? []);
      const pool = own.length > 0 ? diff.filter((d) => d.label === 'damage' || d.label === 'dps')
        : diff.filter((d) => d.label === 'damage' || d.label === 'dps' || about.has(d.label) || d.to === 'new');
      const rest = kept(changeRows(pool, 5).filter((r) => !/^\+ /.test(r.text))).filter((r) => r.better && !own.some((x) => x.text === r.text));
      rows = [...own, ...rest.slice(0, own.length > 0 ? 1 : 3)].slice(0, 3);
    }
    // A trade with no fixed cost says what it lowered on this gun (nothing lowered: no cost line).
    const lowered = all.filter((r) => !r.better).map((r) => r.text).join(' · ');
    const cost = o.cost ?? (trade && lowered ? lowered : undefined);
    let say = sayOf(o.say, { before: normalize(before), after: normalize(armed) });
    // A frame's line never says the opposite of its rows: SLOW reads FASTER when this gun ends up firing faster, FAST reads HEAVIER when slower.
    if (o.cat === 'shape') {
      const ra = normalize(before).emitter.rate, rb = normalize(armed).emitter.rate;
      if (rb > ra * 1.15) say = say.replace(/^SLOW · /, 'FASTER · ');
      if (rb < ra / 1.15) say = say.replace(/^FAST · /, 'HEAVIER · ');
    }
    return { ...base, ...(cost ? { cost } : {}), say, rows, result, typed: result.recipe, armed, before, pins, boost, edits };
  }

  // ------------------------------------------------------------ between rooms (the screens call these)

  /** Takes perk `id` from the open draft (a cache's, an event's or a start bonus's). */
  pickPerk(id: string): void { this.progressStep(() => pickPerkP(this.progress, id), { t: 'perk', id }); }
  /** Rerolls the open draft (a free reroll). */
  reroll(): void { this.progressStep(() => rerollOffer(this.progress)); }
  /** Skips the draft for a little scrap. */
  skipPerk(): void { this.progressStep(() => skipDraft(this.progress)); }
  /** Picks map node `id` (fight, elite, challenge, cache, workshop, rest). */
  chooseNode(id: string): void {
    if (this.state.phase === 'building') throw new Error('the gun is still building');
    const node = mapChoices(this.progress).find((n) => n.id === id);
    this.progressStep(() => chooseNodeP(this.progress, id), node ? { t: 'node', act: this.progress.act, step: node.step, type: node.type } : undefined);
  }
  /** Starts the act's boss (after the fifth step). */
  enterBoss(): void {
    if (this.state.phase === 'building') throw new Error('the gun is still building');
    this.progressStep(() => enterBossP(this.progress), { t: 'node', act: this.progress.act, step: STEPS_PER_ACT, type: 'fight' });
  }
  /** Buys at the open workshop (throws with the reason when it cannot). */
  buy(b: WorkshopBuy): void {
    const before = this.progress.scrap;
    this.progressStep(() => buyP(this.progress, b));
    if (b.t === 'tune') this.tuneUp();
    this.tally({ t: 'scrap', delta: this.progress.scrap - before, held: this.progress.scrap });
  }

  /**
   * A TUNE-UP bought: the gun's best damaging effect (tuneTarget) hits TUNE_EFFECT_MUL harder (its power, through the run's edit boost),
   * or with no effect its damage TUNE_DAMAGE_MUL. The gun in hand is armed again at once.
   */
  private tuneUp(): void {
    this.tunes++;
    const kind = tuneTarget(this.progress.gun?.effects) as EffectKind | undefined;
    this.boost = kind
      ? { ...this.boost, effects: { ...this.boost.effects, [kind]: (this.boost.effects[kind] ?? 1) * TUNE_EFFECT_MUL } }
      : { ...this.boost, damage: this.boost.damage * TUNE_DAMAGE_MUL };
    this.sim.setRecipe(this.arm(this.typed));
    this.state.recipe = this.sim.recipe;
    this.deps.on?.onGun?.(this.sim.recipe);
  }
  leaveWorkshop(): void { this.progressStep(() => leaveWorkshopP(this.progress)); }
  rest(choice: RestChoice): void { this.progressStep(() => restAt(this.progress, choice)); }
  leaveCache(): void { this.progressStep(() => leaveCacheP(this.progress)); }
  /** Takes option `i` of the open event (throws with the reason when it is blocked). */
  chooseEvent(i: number): void { this.progressStep(() => chooseEventP(this.progress, i)); }

  private progressStep(f: () => RunProgress, ev?: TallyEvent): void {
    if (this.state.phase !== 'between') {
      throw new Error(`not between rooms (phase ${this.state.phase})`);
    }
    const before = this.progress;
    this.progress = f();
    if (ev) this.tally(ev);
    if (this.progress.scrap > before.scrap) this.tally({ t: 'scrap', delta: this.progress.scrap - before.scrap, held: this.progress.scrap });
    // Health changed on a screen (a rest, a repair, a max pip): the sim follows.
    this.syncHealth();
    if (this.progress.perks !== before.perks) {
      this.hooks.reset(this.progress.mods.hooks, true);
      this.refreshMods();
    }
    if (this.state.phase === 'between') this.afterProgress();
    this.showHud();
  }

  /** Where the run goes now that progress moved: a combat room, the win, or the next screen. */
  private afterProgress(): void {
    const ph = this.progress.phase;
    if (ph === 'room' || ph === 'boss') { this.enterCombat(true); return; }
    if (ph === 'won') { this.win(); return; }
    this.setPhase('between');
    if (ph === 'pick') this.drawCards();
  }

  // ------------------------------------------------------------ in a room

  /** Events of one sim step: kills are counted, scored and paid; a hurt breaks the combo; the player's last pip ends the run. */
  onSimEvents(events: SimEvent[]): void {
    this.onSimEventsInner(events);
    // A fallen boss's adds die after it: their kills are counted, never re-entered mid-loop.
    const fell = this.bossFalling;
    if (fell) { this.bossFalling = null; if (fell.length > 0) this.onSimEventsInner(fell); }
  }

  private onSimEventsInner(events: SimEvent[]): void {
    if (this.state.phase === 'dead' || this.state.phase === 'won') return;
    const fighting = this.state.phase === 'fighting';
    for (const e of events) {
      if (e.t === 'kill') this.onKill(e.target, e.crit === true);
      else if (e.t === 'playerHurt' && !e.absorbed) {
        this.breakCombo();
        if (fighting) {
          const lost = Math.max(0, this.progress.health.pips - e.pips);
          this.roomLost += lost;
          if (this.roomLost >= MERCY_AFTER && !this.setup?.boss) {
            const t = worldOf(this.sim).tune;
            t.burstPips = 1; t.burstWindowS = Math.max(t.burstWindowS, MERCY_WINDOW_S);
            // The grace this hit started was the room's own: from here the next health is MERCY_WINDOW_S away.
            if (lost > 0) this.sim.player.invulnS = Math.max(this.sim.player.invulnS, MERCY_WINDOW_S);
          }
          this.tally({ t: 'hurt', act: this.progress.act, pips: lost });
          if (e.pips === 1 && !this.pityUsed && this.struggling()) {
            this.pityUsed = true;
            const p = this.sim.player.pos;
            addDrop(worldOf(this.sim), 'pip', [p[0] + PITY_DROP_M, 0.5, p[2]]);
          }
          this.objective({ t: 'hurt' });
          this.hooks.fire('hurt', this.sim, events);
          if (e.pips === 1) this.hooks.fire('lowHealth', this.sim, events);
        }
        this.progress = setPips(this.progress, e.pips);
        // A spare life (a perk's revive) brings the player back in the same step: not a death.
        if (e.pips <= 0 && !events.some((x) => x.t === 'revive')) {
          // The boss fell earlier in this step: the room is already won (bossFell), so the hit is forgiven.
          // Act I's first rooms are where a new player learns: they never end the run (ONBOARD_GUARD_ROOMS).
          const onboarding = fighting && !this.setup?.boss && this.progress.act === 1 && this.state.room <= ONBOARD_GUARD_ROOMS;
          if (onboarding || this.bossFalling || (this.setup?.boss && !this.sim.targets.some((t) => t.alive && t.kind === 'boss') && worldOf(this.sim).mods.harmless)) {
            this.sim.player.pips = 1;
            this.progress = setPips(this.progress, 1);
            continue;
          }
          this.die();
          return;
        }
      } else if (e.t === 'playerHurt' && e.absorbed) {
        this.hooks.fire('shieldBreak', this.sim, events);
      } else if (e.t === 'revive' || e.t === 'pickup') {
        if (e.t === 'revive') this.hooks.onRevive(this.sim);
        this.progress = setPips(this.progress, this.sim.player.pips);
        if (e.t === 'pickup') this.hooks.fire('pickup', this.sim, events);
      } else if (fighting && (e.t === 'reload' || e.t === 'fire')) {
        this.hooks.fire(e.t, this.sim, events);
      } else if (e.t === 'bossPhase') {
        this.hooks.fire('bossPhase', this.sim, events);
      }
    }
  }

  /** Movement moments from the player (main.ts and the bot call it): dash, slide, jump, land. */
  onMove(kind: 'dash' | 'slide' | 'jump' | 'land'): void {
    if (this.state.phase !== 'fighting') return;
    if (kind === 'dash') this.tally({ t: 'dash', act: this.progress.act });
    const events: SimEvent[] = [];
    this.hooks.fire(kind, this.sim, events);
  }

  private breakCombo(): void {
    const n = this.state.combo;
    if (n >= 2) {
      this.tally({ t: 'combo', n });
      this.earnScrap(comboScrap(n, this.roomScrapMul(), this.progress.act));
    }
    this.state.combo = 0;
  }

  private earnScrap(n: number): void {
    if (n <= 0) return;
    const before = this.progress.scrap;
    this.progress = earn(this.progress, n);
    if (this.progress.scrap > before) this.tally({ t: 'scrap', delta: this.progress.scrap - before, held: this.progress.scrap });
    this.showLabel();
  }

  /** The room label (act, step, scrap) when it changed. */
  private showLabel(): void {
    if (!this.active) return;
    const l = this.roomLabel();
    if (l === this.shownLabel) return;
    this.shownLabel = l;
    this.deps.hud.setRoom(l);
  }
  private shownLabel = '';

  private onKill(id: number, crit: boolean): void {
    const t = this.sim.targets.find((x) => x.id === id);
    if (t && t.kind === 'dummy') return; // barrels and range dummies are not kills
    const st = this.state;
    st.kills++;
    const now = this.sim.time;
    st.combo = now - this.lastKillAt <= COMBO_WINDOW_S && st.combo > 0 ? st.combo + 1 : 1;
    this.lastKillAt = now;
    st.bestCombo = Math.max(st.bestCombo, st.combo);
    const kind = t ? kindOf(t) : 'chaser';
    const base = t ? KILL_POINTS[kind] * (t.rank ? RANK_POINTS[t.rank] : 1) : 100;
    // A score boost (the score pickup, a scoreMult effect) multiplies kills by 1 + its strength.
    this.addScore('kills', Math.round(base * comboMultiplier(st.combo) * (1 + power(this.sim, 'score')) * this.mods.scoreMul));
    if (this.state.phase !== 'fighting') return;
    this.earnScrap(killScrap(kind, t?.rank, this.roomScrapMul(), this.progress.act));
    this.tally(t?.rank ? { t: 'kill', kind, rank: t.rank, crit } : { t: 'kill', kind, crit });
    if (t && t.kind === 'boss') {
      this.tally({ t: 'bossKill', act: this.progress.act, emitter: this.sim.recipe.emitter.kind, clean: this.sim.player.pips >= this.pipsAtFight, pips: this.sim.player.pips });
      this.bossFell();
    }
    const events: SimEvent[] = [];
    this.hooks.fire('kill', this.sim, events, t?.pos);
    if (t?.rank) this.hooks.fire('eliteKill', this.sim, events, t.pos);
    if (crit) this.hooks.fire('headshotKill', this.sim, events, t?.pos);
    if (this.sim.player.airborne) this.hooks.fire('airKill', this.sim, events, t?.pos);
    if (st.combo > 0 && st.combo % 10 === 0) this.hooks.fire('comboTier', this.sim, events);
    this.objective({ t: 'kill', carrier: id === this.carrier, headshot: crit });
    this.objective({ t: 'combo', n: st.combo });
  }

  private objective(e: ObjectiveEvent): void {
    const o = this.state.objective;
    if (!o || o.status !== 'active') return;
    this.state.objective = stepObjective(o, e);
    if (this.state.objective.status === 'won') this.hooks.fire('objectiveComplete', this.sim, []);
  }

  /** After each sim step: waves that are due arrive, the objective runs, the counter updates, the room clears. */
  update(): void {
    if (this.state.phase === 'dead' || this.state.phase === 'won') return;
    if (this.sim.player.pips <= 0) { this.die(); return; }
    if (this.state.phase !== 'fighting') return;
    const st = this.state;
    const w = worldOf(this.sim);
    // The run's first of a kind that needs a trick says it once, in a banner (LESSONS).
    if (this.taught.size < LESSON_KINDS.length) {
      for (const t of this.sim.targets) {
        const k = t.alive ? (t.variant ?? t.kind) : '';
        if (LESSONS[k] && !this.taught.has(k)) { this.taught.add(k); this.lessons.push(LESSONS[k]!); }
      }
    }
    // A hook may have healed: the progression follows the sim's pips.
    if (this.sim.player.pips !== this.progress.health.pips) this.progress = setPips(this.progress, this.sim.player.pips);
    // A bounty pays its own points (the feed item's value); other pickups PICKUP_POINTS.
    for (const f of w.feed) if (f.t === 'pickup') this.addScore('pickups', f.kind === 'bounty' ? f.value ?? 0 : PICKUP_POINTS);
    this.lastStand();
    st.comboS = st.combo > 0 ? Math.max(0, COMBO_WINDOW_S - (this.sim.time - this.lastKillAt)) : 0;
    if (st.comboS <= 0 && st.combo > 0) this.breakCombo();
    let boss: RunState['boss'] = null;
    for (const t of this.sim.targets) {
      if (t.alive && t.kind === 'boss') {
        const spec = bossFor(this.progress.act);
        if (t.capFightS === undefined) t.capFightS = BOSS_MIN_FIGHT_S * (BOSS_FIGHT_MUL[this.progress.act] ?? 1);
        boss = { hp: t.hp, maxHp: t.maxHp, phase: (bossBrain(this.sim, t.id)?.phase ?? (t.ai?.phase ?? 1) - 1) + 1, name: spec.name, title: spec.title };
        // Each new phase drops one health by the player (BOSS_PHASE_PIP): a long fight with a plain gun can be won by dodging.
        if (boss.phase > this.bossPhaseSeen) {
          const hurt = this.progress.act === 1 || this.sim.player.pips <= this.progress.health.maxPips * BOSS_PHASE_PIP_SHARE;
          if (this.bossPhaseSeen > 0 && BOSS_PHASE_PIP && hurt) {
            const p = this.sim.player.pos;
            addDrop(worldOf(this.sim), 'pip', [p[0] + 1.5, 0.5, p[2]]);
          }
          this.bossPhaseSeen = boss.phase;
          // A boss's new phase is a new chance at the lifeline (PITY_*): a long fight is several rooms' worth of hits.
          this.pityUsed = false;
        }
        break;
      }
    }
    st.boss = boss;
    this.stepArena();
    this.stepObjective();
    if (this.state.phase !== 'fighting') return;

    // The room is empty, or nearly: the next entry comes soon instead of at its time.
    const alive = this.living();
    const settled = this.queued.length === 0 && pendingUnits(this.sim) === 0;
    // Acts II-III's quick pacing is for fights and elites: a challenge's goal (a clock, a pad, a carrier) sets its own.
    const late = this.progress.act > 1 && (this.state.kind === 'fight' || this.state.kind === 'elite');
    const few = settled && alive <= (late ? LATE_FEW_LEFT : FEW_LEFT) && this.state.kind !== 'boss';
    const last = settled && alive <= (late ? LATE_RUSH_LEFT : RUSH_LEFT) && this.state.kind !== 'boss';
    if (settled && (alive === 0 || few) && this.nextWave < this.waves.length) {
      const due = this.waves[this.nextWave]!.atS - (alive === 0 ? EARLY_GAP_S : late ? LATE_EARLY_FEW_S : EARLY_FEW_S);
      const clock = this.fightClock();
      if (due > clock) this.skipS += due - clock;
    }
    // The room's last one or two commit: they close in and finish the fight (enemies.ts RUSH_*).
    if (last && this.nextWave >= this.waves.length) {
      for (const t of this.sim.targets) if (t.alive && t.ai && t.kind !== 'dummy' && !t.carrier) t.ai.rush = true;
    }
    // A long room where nothing has died for STALL_RUSH_S: the ones that keep their distance (snipers, bombers, healers)
    // come closer, so healers mending snipers out of reach never hold a room for minutes.
    if (this.state.kind !== 'boss' && this.fightSeconds() > (late ? LATE_STALL_FROM_S : STALL_FROM_S)
      && this.sim.time - Math.max(this.lastKillAt, this.fightStartS) > (late ? LATE_STALL_RUSH_S : STALL_RUSH_S)) {
      for (const t of this.sim.targets) {
        if (!t.alive || !t.ai || t.carrier) continue;
        const k = kindOf(t);
        if (k === 'sniper' || k === 'bomber' || k === 'healer') t.ai.rush = true;
      }
    }
    // A fight paces itself (ActSpec.waveHold): while more than the hold are alive or arriving, the room's clock waits.
    const hold = ACT_SPECS[this.progress.act].waveHold;
    if (hold !== undefined && (this.state.kind === 'fight' || this.state.kind === 'elite') && !this.state.objective && this.nextWave < this.waves.length
      && this.waves[this.nextWave]!.atS <= this.fightClock() + EPS && alive + this.queued.length + pendingUnits(this.sim) > hold) this.skipS -= DT;
    const clock = this.fightClock();
    while (this.nextWave < this.waves.length && this.waves[this.nextWave]!.atS <= clock + EPS) {
      const e = this.waves[this.nextWave]!;
      // The room's opening wave arrives where the player is looking (rooms.ts pickSpawn facing).
      const opening = e.atS <= this.waves[0]!.atS + EPS;
      for (let i = spawnCalls(e); i > 0; i--) this.queued.push({ kind: e.kind, ...(e.rank ? { rank: e.rank } : {}), ...(e.affix ? { affix: e.affix } : {}), ...(opening ? { opening } : {}) });
      this.nextWave++;
    }
    this.spawnQueued();
    this.showEnemies();
    // Cleared once nothing is left to come and the last kill has been dealt with (its drops,
    // splits and blast come on the step after it dies).
    if (this.nextWave >= this.waves.length && this.queued.length === 0 && this.living() === 0 && pendingUnits(this.sim) === 0
      && !deathsPending(this.sim)) this.clear();
  }

  /** The objective's clock, pad, carrier and endless waves; a won room-ending objective ends the room. */
  private stepObjective(): void {
    const o = this.state.objective;
    if (!o) return;
    if (o.status === 'active') {
      if (this.pad) {
        const p = this.sim.player.pos;
        const on = Math.hypot(p[0] - this.pad[0], p[2] - this.pad[2]) <= PAD_RADIUS && p[1] < this.pad[1] + 2;
        if (on !== o.onPad) this.objective({ t: 'pad', on });
      }
      const before = this.state.objective!;
      this.objective({ t: 'time', dt: this.sim.time - (this.lastObjectiveAt ?? this.sim.time) });
      this.lastObjectiveAt = this.sim.time;
      const after = this.state.objective!;
      // Act I: half way through a timed challenge, one health drops beside the player.
      if (this.progress.act === 1 && !this.midHeal && after.status === 'active' && (o.kind === 'survive' || o.kind === 'holdPad' || o.kind === 'carrier')
        && after.elapsedS >= after.goal * ACT1_CHALLENGE_HEAL_AT) {
        this.midHeal = true;
        const p = this.sim.player.pos;
        addDrop(worldOf(this.sim), 'pip', [p[0] + 1.5, 0.5, p[2]]);
      }
      if (o.kind === 'carrier' && before.status === 'active' && after.status === 'failed') this.escapeCarrier();
      // Endless rooms: once the plan is spent, another one (re-rolled) follows, within the unit cap.
      if (after.status === 'active' && OBJECTIVES[o.kind].spawnMode === 'endless' && this.nextWave >= this.waves.length) this.appendLoop();
    }
    if (endsRoomOnWin(this.state.objective!)) this.endRoomNow();
  }
  private lastObjectiveAt: number | null = null;
  /** This room's act I mid-challenge health has dropped. */
  private midHeal = false;
  /** The boss phase this room has seen (0 before its boss shows). */
  private bossPhaseSeen = 0;

  private appendLoop(): void {
    const cap = this.roomUnitCap();
    const left = cap - this.roomUnits;
    // At most ENDLESS_LOOPS repeats: then the room sends nothing more (a pad not held by the time they are dead is lost).
    if (left <= 0 || !this.setup || this.loops >= (ENDLESS_LOOPS[this.progress.act] ?? 1)) return;
    this.loops++;
    const rng = subRng(this.progress.seed, 'endless', this.progress.act, this.state.step, this.loops);
    const plan = composeRoom(rng, { act: this.progress.act, step: this.state.step, node: 'challenge', threatMul: this.mods.threatMul * (LOOP_THREAT[this.progress.act] ?? 0.5) });
    const at = this.fightClock() + 2;
    // A repeat comes as two waves (its first half now, the rest a wave gap later), not the act's four or five.
    const firstAt = Math.min(...plan.rows.map((r) => r.atS));
    let budget = left;
    for (const r of plan.rows) {
      const per = entryUnits({ kind: r.kind as SpawnKind, count: 1 }) * (r.kind === 'swarm' ? 8 : 1);
      const calls = r.kind === 'swarm' ? r.count / 8 : r.count;
      const n = Math.min(calls, Math.floor(budget / per));
      if (n <= 0) continue;
      budget -= n * per;
      const count = r.kind === 'swarm' ? n * 8 : n;
      this.waves.push({ kind: r.kind as SpawnKind, count, atS: at + (r.atS > firstAt + 2 * WAVE_GAP_S - 0.01 ? WAVE_GAP_S : 0), ...(r.rank ? { rank: r.rank } : {}), ...(r.affix ? { affix: r.affix } : {}) });
    }
    this.waves.sort((a, b) => a.atS - b.atS);
    this.roomUnits = cap - budget;
  }

  /** A room-ending objective was won: what is left leaves the room (no score), then it clears. */
  private endRoomNow(): void {
    worldOf(this.sim).spawns.length = 0;
    for (const t of this.sim.targets) if (t.alive && t.kind !== 'dummy') { t.alive = false; t.hp = 0; }
    this.queued = [];
    this.nextWave = this.waves.length;
  }

  /** The carrier got away: it leaves the room (whether it had arrived yet or not), so the room can clear without it. */
  private escapeCarrier(): void {
    for (const t of this.sim.targets) if (t.carrier && t.alive) { t.alive = false; t.hp = 0; }
    const w = worldOf(this.sim);
    for (let i = w.spawns.length - 1; i >= 0; i--) if (w.spawns[i]!.carrier) w.spawns.splice(i, 1);
    this.carrierPending = false;
    this.carrier = -1;
  }

  /** Seconds of room time since the fight in this room started (0 before it has); jumps ahead when a wave is brought early. */
  fightClock(): number {
    return this.state.phase === 'fighting' ? this.sim.time - this.fightStartS + this.skipS : 0;
  }

  /** Sim seconds since the fight in this room started (0 before it has): the room clock without the skips. */
  private fightSeconds(): number {
    return this.state.phase === 'fighting' ? this.sim.time - this.fightStartS : 0;
  }

  /** Enemies alive plus those still to arrive this room. */
  enemiesLeft(): number {
    let n = this.living() + pendingUnits(this.sim);
    for (const q of this.queued) n += unitsPerSpawn(q.kind);
    for (let i = this.nextWave; i < this.waves.length; i++) n += this.waves[i]!.count;
    return n;
  }

  /** Waves (entries arriving together) due so far and in all (the HUD's wave counter; the map card counts the same). */
  waveProgress(): { due: number; of: number } {
    return { due: waveGroups(this.waves.slice(0, this.nextWave)), of: waveGroups(this.waves) };
  }

  /** The current room's waves (a copy), for checks. */
  roomWaves(): WaveEntry[] {
    return this.waves.map((w) => ({ ...w }));
  }

  /** Puts the run's room, enemies, banner and prompts on the HUD (only while active). */
  showHud(): void {
    if (!this.active) return;
    const { hud } = this.deps;
    this.shownLabel = this.roomLabel();
    hud.setRoom(this.shownLabel);
    hud.setBanner(this.banner());
    this.shownEnemies = undefined;
    this.showEnemies();
    this.showPrompts();
    this.showBudget('quiet');
  }

  /** The HUD's room label: "ACT I · 2/5 · 37 scrap", or the boss. */
  roomLabel(): string {
    const { act, step } = this.depth();
    const where = step >= STEPS_PER_ACT ? `${actName(act).toUpperCase()} · BOSS` : `${actName(act).toUpperCase()} · ${Math.min(STEPS_PER_ACT, step + 1)}/${STEPS_PER_ACT}`;
    return `${where} · ${this.progress.scrap} scrap`;
  }

  /** Where the run is: the act, and the step being played (or next up, on the map); STEPS_PER_ACT is the boss. */
  depth(): { act: ActNumber; step: number } {
    const p = this.progress;
    const step = p.phase === 'boss' ? STEPS_PER_ACT : p.node ? p.node.step : Math.min(STEPS_PER_ACT, p.path.length);
    return { act: p.act, step };
  }

  // ---------------------------------------------------------------- inside

  private fresh(seed: number, startedAt: number): RunState {
    return {
      phase: 'typing', room: 0, act: 1, step: 0, kind: 'fight', prompts: [], recipe: normalize(STARTER), kills: 0, startedAt, fightS: 0, seed,
      score: 0, scoreParts: emptyScoreParts(), combo: 0, comboS: 0, bestCombo: 0, modifiers: [], boss: null, objective: null,
    };
  }

  private tally(e: TallyEvent): void {
    this.summary = tally(this.summary, e);
  }

  /** progress.mods with the gun's synergies; the sim's tune follows. */
  private refreshMods(): void {
    this.mods = modsForGun(this.progress.mods, gunTags(this.typed));
    this.body = bodyOf(this.mods);
    if (this.sim) this.applyTune();
  }

  private applyTune(): void {
    const w = worldOf(this.sim);
    const boss = this.setup?.boss ? bossFor(this.progress.act).hpMul : 1;
    const budget = w.tune.summonBudget;
    w.tune = tuneFor(this.mods, this.progress.health.maxPips, boss);
    const act = ACT_SPECS[this.progress.act];
    const trim = (ACT_HP_TRIM[this.progress.act] ?? 1) * this.hpRamp();
    w.tune.enemyHpMul *= act.enemyHpMul * trim * (this.state.modifiers.includes('plated') ? ARENA_TUNE.platedHpMul : 1);
    // The trim is for the rank and file: a boss keeps the hp its act gives it (and so it does the gun's, scaleToGun).
    w.tune.bossHpMul /= trim;
    w.tune.enemyHpMul *= this.gunHpMul;
    w.tune.bossHpMul /= this.gunHpMul;
    w.tune.enemyFireRateMul *= act.enemyFireMul;
    const opener = !!this.setup && isOpener({ act: this.progress.act, step: this.state.step, node: this.setup.node });
    if (opener) { w.tune.enemyFireRateMul *= OPENER_FIRE_MUL; w.tune.orbSpeedMul *= OPENER_ORB_SPEED_MUL; }
    w.tune.burstPips = act.burstPips;
    w.tune.burstWindowS = act.burstWindowS;
    // A boss never lands hits in a quick run: one pip in any BOSS_BURST_WINDOW_S (three hits take 4 s or more).
    if (this.setup?.boss) { w.tune.burstPips = 1; w.tune.burstWindowS = this.progress.act === 1 ? WARDEN_BURST_WINDOW_S : this.progress.act === 3 ? CORE_BURST_WINDOW_S : BOSS_BURST_WINDOW_S; }
    // A room that has already taken MERCY_AFTER health slows its bite: one health in any MERCY_WINDOW_S from then on.
    else if (this.roomLost >= MERCY_AFTER) { w.tune.burstPips = 1; w.tune.burstWindowS = Math.max(w.tune.burstWindowS, MERCY_WINDOW_S); }
    // A struggling player (PITY_*) loses one health at a time: one in any PITY_BURST_S at least, boss rooms included.
    if (this.struggling()) { w.tune.burstPips = 1; w.tune.burstWindowS = Math.max(w.tune.burstWindowS, PITY_BURST_S); }
    // Act III's challenges: one health in any ACT3_CHALLENGE_BURST_S at most (the act's fights 1.8 s).
    if (this.progress.act === 3 && this.setup?.objective && !this.setup.boss) { w.tune.burstPips = 1; w.tune.burstWindowS = Math.max(w.tune.burstWindowS, ACT3_CHALLENGE_BURST_S); }
    w.tune.attackTokens = act.attackTokens;
    // Act III's challenges keep three rushers at once (the act's fights commit four): the goal is their pressure.
    if (this.progress.act === 3 && this.setup?.objective && !this.setup.boss) w.tune.attackTokens = Math.min(w.tune.attackTokens, ACT3_CHALLENGE_TOKENS);
    w.tune.approachS = act.approachS;
    w.tune.approachMul = act.approachMul;
    w.tune.volleyGapS = act.volleyGapS;
    if (this.state.modifiers.includes('lavaTide')) w.tune.volleyGapS *= LAVA_VOLLEY_MUL;
    if (this.progress.act === 3 && this.setup?.objective) w.tune.volleyGapS *= ACT3_CHALLENGE_VOLLEY_MUL;
    w.tune.enemySpeedMul *= act.enemySpeedMul;
    // The act's orb speed is its rank and file's (a boss's attacks keep the speeds its patterns were drawn for).
    // A lava room's floor is its pressure: its orbs keep their own speed and its shooters fire LAVA_FIRE_MUL as often.
    const lava = this.state.modifiers.includes('lavaTide');
    if (!this.setup?.boss && !lava) w.tune.orbSpeedMul *= act.orbSpeedMul;
    if (lava) w.tune.enemyFireRateMul *= LAVA_FIRE_MUL;
    w.tune.bossRestS = act.bossRestS;
    w.tune.bossCalmS = act.bossCalmS;
    w.tune.chargeDrawMul = CHARGE_DRAW_MUL[this.progress.act];
    w.tune.lowHealthPipBoost = this.progress.act === 1 ? ACT1_LOW_HEALTH_PIP_BOOST : 0;
    // An act's first two rooms commit one rusher fewer at a time (act II's door is a step, not a wall).
    if (this.setup && this.setup.node !== 'boss' && this.progress.act > 1 && this.state.step < 2) w.tune.attackTokens = Math.max(1, w.tune.attackTokens - 1);
    // An act's first room fires ACT_DOOR_FIRE_MUL as often (its waves are denser now; the act's pressure grows from there).
    if (this.setup && this.setup.node !== 'boss' && this.progress.act > 1 && this.state.step < 1) w.tune.enemyFireRateMul *= ACT_DOOR_FIRE_MUL;
    if (this.setup && this.setup.node !== 'boss' && isEased(this.progress.act, this.state.step)) {
      w.tune.attackTokens = 1;
      w.tune.enemySpeedMul *= EASE_SPEED_MUL;
      w.tune.approachS = Math.max(w.tune.approachS, EASE_APPROACH_S);
      // The onboarding rooms bite slowly: one health in any EASE_BURST_S (the mercy rule may lengthen it further).
      w.tune.burstWindowS = Math.max(w.tune.burstWindowS, EASE_BURST_S[Math.trunc(this.state.step)] ?? 0);
      if (!opener) w.tune.orbSpeedMul *= EASE_ORB_SPEED_MUL;
    }
    if (this.state.modifiers.includes('overcharged')) w.tune.dropChanceMul *= ARENA_TUNE.overchargedDropMul;
    w.tune.summonBudget = budget;
    // The room's live cap holds in the sim too: splits and boss calls wait for room (every body counts).
    w.tune.liveCap = this.liveCap();
    // The act's boss runs from its spec (sim/bosses.ts): every attack telegraphed.
    w.bossProgram = this.setup?.boss ? bossFor(this.progress.act) : null;
  }

  /** This room's rank and file hp × (gunHpMul, 1 when the gun is on the curve), for the HUD and checks. */
  gunHpMul = 1;
  /** TUNE-UPs bought this run (the gun wears a ring for each). */
  tunes = 0;

  /** The act's hp ramp for this room (ACT_HP_RAMP; 1 in a boss room, whose boss and escorts keep the act's hp). */
  private hpRamp(): number {
    return this.setup && this.setup.node !== 'boss' ? actHpRamp(this.progress.act, this.state.step) : 1;
  }

  /**
   * Acts II and III keep up with a stacked gun: when the gun in hand would kill a chaser here in under
   * GUN_TTK_S[act] seconds of its sustained fire (or, in act III, with one shot: GUN_HITS), the room's enemies (not its boss) get hp until it does not,
   * at most GUN_HP_MUL_MAX times. A gun on the run's curve meets the room as it was; a 13-pick gun meets enemies that
   * take two to five hits, not one.
   */
  private scaleToGun(): void {
    const ttk = GUN_TTK_S[this.progress.act] ?? 0;
    this.gunHpMul = 1;
    if (!(ttk > 0) || !this.setup || this.setup.node === 'boss') return;
    this.applyTune();
    // Measured against the act's full hp (before its ramp): an act's first rooms stay a step down for a strong gun too.
    const chaser = ENEMY_STATS.chaser.hp * (1 + HP_PER_ROOM * (this.setup.scalingRoom - 1)) * worldOf(this.sim).tune.enemyHpMul / this.hpRamp();
    // And late, a chaser outlasts one shot: hp at least GUN_HITS[act] × what one shot (two pellets at most) lands.
    const g = this.sim.recipe;
    const shot = g.projectile.damage * Math.max(1, Math.min(2, g.emitter.count));
    const want = Math.max(sustainedDps(g) * ttk, shot * (GUN_HITS[this.progress.act] ?? 0));
    this.gunHpMul = Math.max(1, Math.min(GUN_HP_MUL_MAX, want / Math.max(1e-6, chaser)));
    this.applyTune();
  }

  /** The sim's pips follow the progression's health (a rest, a repair, a heal at a clear). */
  private syncHealth(): void {
    if (!this.sim) return;
    worldOf(this.sim).tune.maxPips = this.progress.health.maxPips;
    this.sim.player.pips = this.progress.health.pips;
  }

  /** The typed gun calibrated for the current room's budget, with the run's tuning and pins. */
  private arm(r: Recipe): Recipe {
    return this.armAt(r, this.edits, this.pins);
  }

  private armAt(r: Recipe, edits: number, pins: Pins, boost: EditBoost = this.boost): Recipe {
    // The handling floor (balance/handling.ts): a slow gun pulls often enough for a room of one-hit enemies.
    // The class lift (balance/handling.ts classLift): the classes that clear slowest are raised after calibration.
    return normalize(classLift(handlingFloor(boosted(applyPins(armFor(r, this.roomBudget() * tuningMul(edits), this.deps.calibrate), pins), boost)), this.progress.act));
  }

  /** The current room's power budget (act × step × budgetMul), before tuning. */
  private roomBudget(): number {
    const mul = this.progress?.mods.budgetMul ?? 1;
    return this.setup ? (this.setup.budget / (this.setupMul || 1)) * mul : 100 * mul;
  }

  /** The POWER panel's total: the room's budget × the run's tuning, in display points. */
  budgetTotal(): number {
    return Math.round(this.roomBudget() * tuningMul(this.edits));
  }

  /**
   * Puts the gun's POWER panel on the HUD at this room's budget: `mode` 'fresh' opens it for a while (a new
   * gun or change), 'hold' keeps it open (the workshop), 'quiet' redraws it as it is (a new room's budget).
   */
  showBudget(mode: 'fresh' | 'hold' | 'quiet' = 'quiet'): void {
    if (!this.active || !this.shown) return;
    const s = this.shown;
    const total = this.budgetTotal();
    this.deps.hud.setBudget(budgetPanel({ readback: s.result.readback, budget: ledgerAt(this.ledger, total) ?? undefined }, s.text, s.before, s.after,
      { tuning: s.tuning > 0 ? Math.round(s.tuning * this.roomBudget()) : 0 }), mode);
  }

  /**
   * For automated checks (window.__tag.debug.room): drops whatever is building and starts
   * a fight now: `room` 1–18 is act ⌈room/6⌉, step (room − 1) mod 6 (6 = the boss), as a
   * plain Fight on `layout` (default the node's) with `mods` (default none), keeping the gun and pips.
   */
  debugRoom(room: number, layout?: Layout, mods?: RoomModifier[]): void {
    if (this.state.phase === 'dead' || this.state.phase === 'won') return;
    const r = Math.max(1, Math.min(18, Math.trunc(room)));
    const act = Math.ceil(r / 6) as ActNumber;
    const step = (r - 1) % 6;
    this.debugJump(act, step >= STEPS_PER_ACT ? 'boss' : 'fight', step, layout, mods);
  }

  /**
   * Jumps to act `act` and the given node type (a fight-like room starts at once; a cache,
   * workshop or rest opens its screen; 'boss' starts the act's boss). For window.__tag.debug.
   */
  debugJump(act: ActNumber, type: RoomKind | 'cache' | 'workshop' | 'rest' | 'event', step = 2, layout?: Layout, mods?: RoomModifier[], objective?: ObjectiveKind): void {
    if (this.state.phase === 'dead' || this.state.phase === 'won') return;
    this.generation++;
    this.pending = null;
    const base = this.progress;
    let map = act === base.act ? base.map : generateActMap(base.seed, act, { biomes: new Set(base.biomes), objectives: base.objectives });
    const s = type === 'boss' ? STEPS_PER_ACT : Math.max(0, Math.min(STEPS_PER_ACT - 1, Math.trunc(step)));
    // A path through the map's left edges up to step s.
    const path: string[] = [];
    let node = map.steps[0]![0]!;
    for (let i = 0; i < s; i++) {
      path.push(node.id);
      if (i < STEPS_PER_ACT - 1) node = nodeById(map, node.next[0]!)!;
    }
    let p: RunProgress = { ...base, act, map, path, phase: 'map', node: null, draft: null, pick: null, workshop: null, cache: null };
    if (type === 'boss') {
      p = enterBossP(p);
    } else {
      const forced = { ...node, type: type as NodeType };
      if (type === 'challenge') forced.objective = objective ?? debugObjective(base.seed, act, s, node.objective ? [node.objective] : base.objectives);
      map = { ...map, steps: map.steps.map((row) => row.map((n) => (n.id === forced.id ? forced : n))) };
      p = chooseNodeP({ ...p, map }, forced.id);
    }
    this.progress = p;
    const at = this.depth();
    this.tally({ t: 'node', act: at.act, step: at.step, type: type === 'boss' ? 'fight' : (type as NodeType) });
    if (p.phase === 'room' || p.phase === 'boss') {
      if (this.state.phase === 'building') this.setPhase(this.gunTyped ? 'between' : 'typing');
      this.enterCombat(true, layout, mods);
    } else {
      this.setPhase('between');
    }
    this.showHud();
  }

  /** The first node's layout, loaded harmless (a start bonus's draft shows over it). */
  private loadFirstLayout(): void {
    const first = this.progress.map.steps[0]![0]!;
    this.setup = null;
    this.loadRoom(layoutNamed(first.layout) ?? LAYOUTS[0]!, [], true);
  }

  /** Enters the combat room progress is in: its layout, sim, tune, gun and waves; the fight starts (or the first gun is asked for). */
  private enterCombat(notify: boolean, forceLayout?: Layout, forceMods?: RoomModifier[]): void {
    const setup = roomSetup(this.progress);
    this.setup = setup;
    this.setupMul = this.progress.mods.budgetMul;
    const p = this.progress;
    const boss = setup.node === 'boss';
    const node = p.node;
    this.state.act = p.act;
    this.state.step = boss ? STEPS_PER_ACT : node!.step;
    this.state.kind = setup.node;
    this.state.room++;
    const layout = forceLayout ?? layoutNamed(setup.layout ?? bossFor(p.act).arena) ?? LAYOUTS[0]!;
    const bias = BIOME_BY_ID.get(p.map.biome)?.modifierBias;
    const mods = forceMods ?? actModifiers(p.seed, p.act, this.state.step, node?.lane ?? 0, boss, bias, setup.node === 'elite');
    this.loadRoom(layout, mods, notify);
    // The gun for this room's budget (the typed gun; the starter until one is typed).
    const recipe = this.arm(this.typed);
    this.sim.setRecipe(this.gunTyped ? recipe : normalize(STARTER));
    this.state.recipe = this.sim.recipe;
    if (this.gunTyped) {
      this.scaleToGun();
      this.deps.on?.onGun?.(this.sim.recipe);
      this.startFight();
    } else {
      this.setPhase('typing');
      this.showHud();
      // The constructor's harmless first room asks nothing: start() does.
      if (notify) this.ask(FIRST_GUN_LABEL);
    }
  }

  /** A new sim on `layout`: the player at the start, pips, perks and tune carried over. */
  private loadRoom(layout: Layout, mods: RoomModifier[], notify: boolean): void {
    this.gunHpMul = 1;
    const perks = this.sim && this.state.room > 1 ? perksOf(this.sim) : undefined;
    this.layout = layout;
    this.sim = this.deps.makeSim(this.layout, this.state.seed + this.state.room + 100 * this.progress.act);
    this.sim.setRecipe(this.state.recipe);
    const pl = this.sim.player;
    pl.pos = [...this.layout.playerStart];
    pl.vel = [0, 0, 0];
    if (perks) pl.perks = { ...perks, banked: [...perks.banked] };
    this.state.modifiers = mods;
    this.state.boss = null;
    this.state.combo = 0;
    this.state.comboS = 0;
    this.state.objective = null;
    this.pad = null;
    this.carrier = -1;
    this.applyTune();
    worldOf(this.sim).tune.summonBudget = Infinity;
    this.syncHealth();
    setupRoom(this.sim, {
      hazards: this.layout.hazards,
      barrels: mods.includes('barrels') ? [...(this.layout.barrels ?? []), ...extraBarrels(this.layout, this.state.seed + this.state.room)] : this.layout.barrels,
      mods: {
        enemySpeed: mods.includes('swift') ? 1.25 : 1,
        explosive: mods.includes('explosive'),
        lift: 0,
        harmless: this.state.phase !== 'fighting',
      },
      pickups: mods.includes('overcharged') ? ARENA_TUNE.overchargedPickups : 1 + Math.floor(hash01(this.state.seed, this.state.room, 0, 11) * PLACED_PICKUPS_MAX),
    });
    this.spring = mods.includes('spring') ? this.openSpot(1) : null;
    this.springS = 0;
    this.lavaW = 0;
    this.baseHazards = worldOf(this.sim).hazards.map((h) => ({ ...h, min: [h.min[0], h.min[1]], max: [h.max[0], h.max[1]] }));
    this.warded.clear();
    this.waves = [];
    this.nextWave = 0;
    this.queued = [];
    this.spawnCount = 0;
    this.fightStartS = 0;
    this.skipS = 0;
    this.lastKillAt = -Infinity;
    this.roomUnits = 0;
    this.loops = 0;
    this.lastObjectiveAt = null;
    this.midHeal = false;
    this.bossPhaseSeen = 0;
    this.lastArenaAt = null;
    if (notify) this.deps.on?.onRoom?.(this.sim, this.layout);
  }

  /** Where a boss arena's free health waits: a clear spot about BOSS_PIP_M to the side of the player's start. */
  private bossPipSpot(): Vec3 {
    const st = this.layout.playerStart;
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI, 0, Math.PI / 4, -Math.PI / 4]) {
      const x = st[0] + Math.cos(a) * BOSS_PIP_M, z = st[2] + Math.sin(a) * BOSS_PIP_M;
      const blocked = this.layout.solids.some((b) => x > b.min[0] - 0.8 && x < b.max[0] + 0.8 && z > b.min[2] - 0.8 && z < b.max[2] + 0.8);
      if (!blocked && x > ARENA_BOUNDS.min[0] + 2 && x < ARENA_BOUNDS.max[0] - 2 && z > ARENA_BOUNDS.min[2] + 2 && z < ARENA_BOUNDS.max[2] - 2) return [x, 0.5, z];
    }
    return [st[0], 0.5, st[2]];
  }

  /** Health lost in this room's fight so far (MERCY_AFTER). */
  private roomLost = 0;
  /** Health lost in each of the run's earlier rooms, newest last (PITY_ROOMS). */
  private lostByRoom: number[] = [];
  /** This room's lifeline has dropped (PITY_*). */
  private pityUsed = false;
  /** True when the PITY_ROOMS rooms before this one cost PITY_LOST health or more. */
  private struggling(): boolean {
    return this.lostByRoom.slice(-PITY_ROOMS).reduce((a, b) => a + b, 0) >= PITY_LOST;
  }

  private startFight(): void {
    this.roomLost = 0;
    this.pityUsed = false;
    const setup = this.setup;
    // A LAVA TIDE room sends chasers for its bombers: a shell's ring pushing the player toward the lava is two floors
    // to read at once (the judge lost five health in 49 s in one).
    const lava = this.state.modifiers.includes('lavaTide');
    const rows: WaveEntry[] = (setup?.plan.rows ?? []).map((r) => ({
      kind: (lava && r.kind === 'bomber' ? 'chaser' : r.kind) as SpawnKind, count: r.count, atS: r.atS, ...(r.rank ? { rank: r.rank } : {}), ...(r.affix ? { affix: r.affix } : {}),
    }));
    if (setup?.boss) rows.unshift({ kind: 'boss', count: 1, atS: 0 });
    // A twist adds bodies only within the room's own caps (act II's first rooms stay small).
    const act = this.progress.act;
    const maxUnits = this.roomUnitCap();
    const surged = this.state.modifiers.includes('swarm') ? withSwarmSurge(rows, (atS) => ({ kind: 'swarm' as SpawnKind, count: 8, atS }), SURGE_PACKS[act] ?? 1, maxUnits) : rows;
    this.waves = this.state.modifiers.includes('double') ? doubled(surged, maxUnits, Math.max(this.liveCap(), maxUnits / 2)) : surged;
    this.roomUnits = this.waves.reduce((n, e) => n + (e.kind === 'boss' ? 0 : entryUnits(e)), 0);
    // A boss's summons share the room's unit cap.
    worldOf(this.sim).tune.summonBudget = Math.max(0, maxUnits - this.roomUnits);
    this.nextWave = 0;
    this.queued = [];
    this.skipS = 0;
    this.fightStartS = this.sim.time;
    this.pipsAtFight = this.sim.player.pips;
    // Timed pickups banked at the last clear wait on the floor in a ring a few metres from the start.
    const perks = perksOf(this.sim);
    const kinds = perks.banked.filter((k): k is DropKind => (PICKUP_KINDS as readonly string[]).includes(k));
    const at = this.layout.playerStart;
    kinds.forEach((k, i) => {
      const a = (i / kinds.length) * Math.PI * 2;
      addDrop(worldOf(this.sim), k, [at[0] + Math.cos(a) * BANKED_RING_M, 0.5, at[2] + Math.sin(a) * BANKED_RING_M], true);
    });
    perks.banked = [];
    // A boss arena holds one free health pickup, to the side of the start.
    if (setup?.boss) addDrop(worldOf(this.sim), 'pip', this.bossPipSpot(), true);
    // Start shield charges (RunMods.startShield): each absorbs one hit.
    buffsOf(this.sim).armor += Math.max(0, Math.round(this.mods.startShield));
    if (setup?.objective) {
      this.state.objective = startObjective(setup.objective, this.progress.act);
      this.tally({ t: 'objective', won: false });
      if (setup.objective === 'holdPad') this.pad = this.padSpot();
    }
    this.setPhase('fighting');
    if (setup?.objective === 'carrier') this.spawnCarrier();
    this.hooks.roomStart();
    this.hooks.armLethal(this.sim);
    this.hooks.fire('roomStart', this.sim, []);
  }

  /** The holdPad pad: the layout's spawn point nearest the middle at least 8 m from the start. */
  private padSpot(): Vec3 {
    return this.openSpot(0);
  }

  /** The `rank`-th (0 = nearest) of the layout's spawn points to the middle, at least 8 m from the start (pad 0, spring 1). */
  private openSpot(rank: number): Vec3 {
    const st = this.layout.playerStart;
    const spots = this.layout.spawns.filter((s) => Math.hypot(s[0] - st[0], s[2] - st[2]) >= 8)
      .sort((a, b) => Math.hypot(a[0], a[2]) - Math.hypot(b[0], b[2]));
    const s = spots[Math.min(rank, spots.length - 1)];
    return s ? [s[0], 0, s[2]] : [0, 0, 0];
  }

  // ------------------------------------------------------------ arena modifiers

  /** MENDING SPRING: where it is (null in other rooms). The renderer marks it with a beacon. */
  spring: Vec3 | null = null;
  /** Seconds stood in the spring toward the next pip. */
  springS = 0;
  private lavaW = 0;
  private baseHazards: Hazard[] = [];
  private readonly warded = new Set<number>();

  /** Scrap multiplier in this room: SALVAGE RUSH doubles it. */
  private roomScrapMul(): number {
    return this.mods.scrapMul * (this.state.modifiers.includes('salvage') ? ARENA_TUNE.salvageScrapMul : 1);
  }

  /** Each fighting step: the spring mends, the lava creeps, new enemies get their wards. */
  private stepArena(): void {
    const mods = this.state.modifiers;
    if (mods.length === 0) return;
    if (this.spring) {
      const p = this.sim.player.pos;
      const on = Math.hypot(p[0] - this.spring[0], p[2] - this.spring[2]) <= ARENA_TUNE.springRadiusM && p[1] < this.spring[1] + 2;
      if (on && this.sim.player.pips < this.progress.health.maxPips) {
        this.springS += this.sim.time - (this.lastArenaAt ?? this.sim.time);
        if (this.springS >= ARENA_TUNE.springEveryS) {
          this.springS = 0;
          this.sim.player.pips = Math.min(this.progress.health.maxPips, this.sim.player.pips + 1);
          this.progress = setPips(this.progress, this.sim.player.pips);
          worldOf(this.sim).feed.push({ t: 'heal', pos: [this.spring[0], 1, this.spring[2]], kind: 'pip' });
        }
      } else if (!on) this.springS = Math.max(0, this.springS - (this.sim.time - (this.lastArenaAt ?? this.sim.time)));
    }
    this.lastArenaAt = this.sim.time;
    if (mods.includes('lavaTide')) {
      // The tide is telegraphed: the coming edge is marked LAVA_WARN_S ahead, a new step glows
      // (inert) for LAVA_GRACE_S, then burns.
      const st = lavaTideState(this.fightSeconds());
      const key = st.armed * 1000 + st.shown;
      if (key !== this.lavaW) {
        this.lavaW = key;
        worldOf(this.sim).hazards = [...this.baseHazards, ...lavaStrips(st.armed), ...lavaBand(st.armed, st.shown)];
      }
      if (st.warn > st.shown) worldOf(this.sim).telegraphs.push(...lavaEdge(st.warn));
    }
    if (mods.includes('warded')) {
      for (const t of this.sim.targets) {
        if (!t.alive || t.kind === 'dummy' || t.kind === 'boss' || this.warded.has(t.id)) continue;
        this.warded.add(t.id);
        t.ward = true;
      }
    }
  }
  private lastArenaAt: number | null = null;

  /** The scrap the room's challenge pays when won (what clearRoom adds), for the HUD's objective and win lines; null with no challenge. */
  objectiveReward(): number | null {
    return this.state.objective ? objectiveScrap(this.progress.act, this.progress.mods.scrapMul) : null;
  }

  /** The room's elite mutators by name ("Splitting charger"), for the HUD; empty when none. */
  mutators(): string[] {
    // Only the Elite room being fought has them: never a stale list on the next node (a boss, a fight).
    if (this.setup?.node !== 'elite' || this.state.kind !== 'elite') return [];
    return (this.setup?.plan.rows ?? []).filter((r) => r.affix).map((r) => `${AFFIXES[r.affix!].name} ${r.rank === 'miniboss' ? 'mini-boss' : r.kind}`);
  }

  /** The curses on the run for the HUD ("Dull Rounds (2 rooms)"), or ''. */
  curseText(): string {
    return curseLine(this.progress.curses);
  }

  /** The curses on the run with what each does, for a tooltip or the pause panel. */
  curseList(): { name: string; blurb: string; rooms: number }[] {
    return this.progress.curses.map((c) => ({ name: CURSES[c.id].name, blurb: CURSES[c.id].blurb, rooms: c.rooms }));
  }

  /** The carrier: a hasted elite that runs from the player and never fires, far from the start. */
  private spawnCarrier(): void {
    const at = pickSpawn(this.layout, this.sim.player.pos, 3);
    const before = this.sim.targets.length;
    queueSpawn(this.sim, 'shooter', [at[0], 0, at[2]], this.setup?.scalingRoom ?? 1, SPAWN_TELL_S, 'elite', 'hasted');
    const w = worldOf(this.sim);
    w.spawns[w.spawns.length - 1]!.carrier = true;
    void before;
    this.carrierPending = true;
  }
  private carrierPending = false;

  /** The carrier arrived: mark it (it flees for the whole room). */
  private markCarrier(): void {
    if (!this.carrierPending) return;
    for (const t of this.sim.targets) {
      // The one spawned as the carrier (never another hasted elite shooter of the room's).
      if (t.alive && t.carrier) {
        if (this.state.objective?.kind === 'carrier' && this.state.objective.status !== 'active') { t.alive = false; t.hp = 0; this.carrierPending = false; return; }
        t.status.fear = 1e6;
        this.carrier = t.id;
        this.carrierPending = false;
        return;
      }
    }
  }

  /**
   * Telegraphs what is due, oldest first, each at the next far spawn point (swarm in groups);
   * it arrives SPAWN_TELL_S later. A spawn waits while it would take the living (and arriving)
   * count over LIVE_CAP (a swarm group always fits an empty room). In an ELITE SQUAD room an
   * unranked spawn may be made elite.
   */
  private spawnQueued(): void {
    this.markCarrier();
    let alive = this.liveLoad();
    const cap = this.liveCap();
    const { seed, room, modifiers } = this.state;
    const chance = modifiers.includes('elites') ? ELITE_SQUAD_CHANCE : 0;
    const scaling = this.setup?.scalingRoom ?? 1;
    while (this.queued.length > 0) {
      const q = this.queued[0]!;
      const units = unitsPerSpawn(q.kind) * liveWeight(q.kind);
      if (alive > 0 && alive + units > cap + 1e-9) break;
      this.queued.shift();
      const k = this.spawnCount++;
      // A boss arena says where its boss arrives (rooms.ts BOSS_ARENAS).
      // Every wave comes from the near band (in the fight within a couple of seconds, never 50 m off);
      // the opening wave in front of the player, later ones from any side, to flank.
      const aim = this.sim.player.aim;
      const at = q.kind === 'boss' && this.layout.bossSpawn ? this.layout.bossSpawn
        : pickSpawn(this.layout, this.sim.player.pos, k, q.opening ? { near: true, facing: [aim[0], 0, aim[2]] } : { near: true });
      const elite = !q.rank && q.kind !== 'swarm' && q.kind !== 'boss' && hash01(seed, room, k, 7) < chance;
      queueSpawn(this.sim, q.kind, [at[0], 0, at[2]], scaling, SPAWN_TELL_S, q.rank ?? (elite ? 'elite' : undefined), q.affix);
      alive += units;
    }
  }

  private clear(): void {
    // Leftover orbs and shells go, drops still on the floor are taken (the next room is a new sim).
    this.addScore('pickups', PICKUP_POINTS * endFight(this.sim));
    clearCompanions(this.sim);
    const clean = this.sim.player.pips >= this.pipsAtFight;
    this.scoreClear(clean);
    this.lostByRoom.push(this.roomLost);
    this.breakCombo();
    this.state.comboS = 0;
    this.state.boss = null;
    this.state.fightS += this.fightSeconds();
    let objectiveWon: boolean | undefined;
    if (this.state.objective) {
      this.objective({ t: 'clear' });
      objectiveWon = this.state.objective.status === 'won';
      if (objectiveWon) this.summary = { ...this.summary, objectivesWon: this.summary.objectivesWon + 1 };
    }
    this.progress = setPips(this.progress, this.sim.player.pips);
    const scrapBefore = this.progress.scrap;
    const pipsBefore = this.progress.health.pips;
    this.progress = clearRoom(this.progress, objectiveWon === undefined ? { clean } : { clean, objectiveWon });
    // One rule, said every clear: +1 health a room (more after a boss), or that health is full.
    const healed = this.progress.health.pips - pipsBefore;
    this.lastClear = { healed, pips: this.progress.health.pips, max: this.progress.health.maxPips };
    if (this.active) this.deps.on?.onClearHeal?.(healed, clearHealWord(healed, this.lastClear.pips, this.lastClear.max));
    // SALVAGE RUSH pays the clear again.
    if (this.state.modifiers.includes('salvage') && this.progress.scrap > scrapBefore) {
      this.progress = earn(this.progress, (this.progress.scrap - scrapBefore) * (ARENA_TUNE.salvageScrapMul - 1));
    }
    if (this.progress.scrap > scrapBefore) this.tally({ t: 'scrap', delta: this.progress.scrap - scrapBefore, held: this.progress.scrap });
    this.syncHealth();
    this.tally({ t: 'nodeDone', act: this.state.act });
    this.tally({ t: 'roomClear', seconds: this.fightSeconds() || this.state.fightS });
    this.hooks.fire('roomClear', this.sim, []);
    // A PICK A CHANGE opens (act III's boss: the run is won, clearRoom says so).
    this.showLabel();
    this.afterProgress();
    this.showHud();
  }

  /**
   * The boss is down: the room is won. Nothing more arrives, its adds fall with it, and
   * nothing in the room (lava, shells, blasts, contact) can hurt the player any more, so
   * a boss kill always leads to its draft or the Victory screen, never to a death.
   */
  private bossFell(): void {
    this.queued = [];
    this.nextWave = this.waves.length;
    const w = worldOf(this.sim);
    w.spawns.length = 0;
    w.mods.harmless = true;
    this.sim.orbs.length = 0;
    const ev: SimEvent[] = [];
    this.sim.killEnemies(ev);
    this.bossFalling = ev;
  }
  /** Kill events of the boss's adds, handled after the boss's own kill (no reentry). */
  private bossFalling: SimEvent[] | null = null;

  /**
   * A room held by shields alone (nothing left to arrive) for LAST_STAND_S without a kill:
   * they drop their guard and charge, so a lone shield elite never stalls a room.
   */
  private lastStand(): void {
    const t = this.sim.time;
    const shieldsOnly = this.queued.length === 0 && this.nextWave >= this.waves.length && pendingUnits(this.sim) === 0 && (() => {
      let n = 0;
      for (const e of this.sim.targets) {
        if (!e.alive || e.kind === 'dummy') continue;
        if (e.kind !== 'shield') return false;
        n++;
      }
      return n > 0;
    })();
    if (!shieldsOnly) { this.shieldSince = -1; return; }
    if (this.shieldSince < 0) this.shieldSince = t;
    if (t - Math.max(this.shieldSince, this.lastKillAt) < LAST_STAND_S) return;
    for (const e of this.sim.targets) if (e.alive && e.kind === 'shield' && e.ai) e.ai.enraged = true;
  }
  private shieldSince = -1;

  private die(): void {
    this.pending = null;
    this.state.fightS += this.fightSeconds();
    this.breakCombo();
    this.progress = dieP(setPips(this.progress, 0));
    const scrapScore = this.cashScrap();
    this.tally({ t: 'end', won: false, score: this.state.score, fightS: this.state.fightS, scrapScore });
    this.setPhase('dead');
    this.showBanner();
    this.showPrompts();
    this.deps.on?.onDead?.(this.state);
  }

  /** The run is over: scrap still held turns into score (SCRAP_POINTS each); returns the points. */
  private cashScrap(): number {
    const pts = Math.round(Math.max(0, this.progress.scrap) * SCRAP_POINTS * this.mods.scoreMul);
    this.addScore('scrap', pts);
    return pts;
  }

  /** Adds `n` points to the score and to its part. */
  private addScore(part: ScorePart, n: number): void {
    if (!n) return;
    this.state.score += n;
    this.state.scoreParts[part] += n;
  }

  /**
   * A cleared room's points: the clear (CLEAR_POINTS × the room, again with no health lost: NO HIT), SPEED under the
   * room's par, HEALTH held, and an Elite room's or a boss's own points. Skill pays, not time spent in the room.
   */
  private scoreClear(clean: boolean): void {
    const mul = this.mods.scoreMul;
    const act = this.progress.act;
    const kind = this.state.kind;
    this.addScore('clears', Math.round(CLEAR_POINTS * this.state.room * mul));
    if (clean) this.addScore('noHit', Math.round(CLEAR_POINTS * this.state.room * mul));
    const par = kind === 'boss' ? BOSS_PAR_S[act] ?? 60 : ROOM_PAR_S[act] ?? 35;
    if (kind !== 'challenge') this.addScore('speed', Math.round(SPEED_POINTS * act * Math.max(0, par - this.fightSeconds()) * mul));
    this.addScore('health', Math.round(HEALTH_POINTS * act * Math.max(0, this.sim.player.pips) * mul));
    if (kind === 'elite') this.addScore('elites', Math.round(ELITE_ROOM_POINTS * act * mul));
    if (kind === 'boss') this.addScore('bosses', Math.round(BOSS_ROOM_POINTS * act * mul));
  }

  private win(): void {
    const scrapScore = this.cashScrap();
    this.tally({ t: 'end', won: true, score: this.state.score, fightS: this.state.fightS, scrapScore });
    this.setPhase('won');
    this.showBanner();
    this.deps.on?.onWon?.(this.state);
  }

  private banner(): string | null {
    const { phase, act, step } = this.state;
    if (phase === 'dead') return deathNotice(act, step);
    if (phase === 'won') return 'VICTORY';
    return null;
  }

  /** Also makes the room harmless (SimMods.harmless) whenever the run is not fighting: the sim steps on while a gun builds. */
  private setPhase(p: Phase): void {
    this.state.phase = p;
    worldOf(this.sim).mods.harmless = p !== 'fighting';
  }

  private living(): number {
    let n = 0;
    for (const t of this.sim.targets) if (t.alive && t.kind !== 'dummy') n++;
    return n;
  }

  /** The room's load against liveCap: the living and the arriving, a swarm unit or splitling counting half. */
  private liveLoad(): number {
    let n = 0;
    for (const t of this.sim.targets) if (t.alive && t.kind !== 'dummy') n += liveWeight(kindOf(t));
    for (const sp of worldOf(this.sim).spawns) n += sp.units * liveWeight(sp.kind);
    for (const t of this.sim.targets) if (!t.alive && t.variant === 'splitter') n += SPLIT_COUNT * liveWeight('splitling');
    return n;
  }

  /** Most enemies alive at once in this room (progress/acts.ts liveCapAt; every body counts). */
  liveCap(): number {
    let cap = liveCapAt(this.progress.act, this.state.step);
    if (this.progress.act === 3 && this.setup?.objective) cap = Math.min(cap, ACT3_CHALLENGE_LIVE);
    if (this.state.modifiers.includes('lavaTide')) cap = Math.max(4, cap - LAVA_LIVE_LESS);
    // Holding a pad: the room never crowds it past PAD_LIVE_SHARE of the act's cap (standing on it is the room's pressure).
    return this.state.objective?.kind === 'holdPad' ? Math.max(4, Math.floor(cap * PAD_LIVE_SHARE)) : cap;
  }

  /** Most enemies this room sends all told (progress/acts.ts roomUnitsAt). */
  roomUnitCap(): number {
    const cap = Math.min(MAX_ROOM_UNITS, roomUnitsAt(this.progress.act, this.state.step));
    return this.progress.act === 3 && this.setup?.objective ? Math.min(cap, ACT3_CHALLENGE_UNITS) : cap;
  }

  /** Opens the text box, unless the range has it (setActive asks again later). */
  private ask(label: string): void {
    if (this.active) this.deps.ask?.(label);
  }

  private showBanner(): void {
    if (this.active) this.deps.hud.setBanner(this.banner());
  }

  private showEnemies(): void {
    if (!this.active) return;
    const phase = this.state.phase;
    const n = phase === 'fighting' ? this.enemiesLeft() : null;
    if (n === this.shownEnemies) return;
    this.shownEnemies = n;
    this.deps.hud.setEnemies(n);
  }

  private showPrompts(): void {
    if (!this.active) return;
    const { hud } = this.deps;
    hud.setPrompts(compactPrompts(this.state.prompts, this.pending));
    hud.setDescription(gunDescription(this.sim.recipe, this.state.phase === 'building'));
    this.shownLabel = this.roomLabel();
    hud.setRoom(this.shownLabel);
  }

  /** Kinds whose first arrival this run has shown its banner (LESSONS). */
  private taught = new Set<string>();
  private lessons: { label: string; blurb: string }[] = [];
  /** The banners due for kinds met for the first time this run (each once), emptied as read. */
  takeLessons(): { label: string; blurb: string }[] {
    const out = this.lessons;
    this.lessons = [];
    return out;
  }

  /** A challenge room's opening banner: CHALLENGE and its goal in caps ("STAND ON THE PAD 18 S"); null in other rooms. */
  challengeBanner(): { label: string; blurb: string } | null {
    const o = this.state.objective;
    return o ? { label: 'CHALLENGE', blurb: OBJECTIVES[o.kind].brief(o.goal) } : null;
  }

  /** The objective's HUD line, or null. */
  objectiveText(): string | null {
    return this.state.objective ? objectiveLine(this.state.objective, this.objectiveReward()) : null;
  }

  /** The carrier target, if it is alive (the renderer marks it). */
  carrierTarget(): Target | null {
    return this.sim.targets.find((t) => t.id === this.carrier && t.alive) ?? null;
  }

  /**
   * Adds `delta` to the run's mods as if a perk gave it (clamped like any fold), for
   * window.__tag.debug and checks. A later perk pick refolds from the perks and drops it.
   */
  debugMods(delta: ModDelta): void {
    const mods = { ...this.progress.mods, hooks: [...this.progress.mods.hooks], synergies: [...this.progress.mods.synergies] };
    applyDelta(mods, delta);
    this.progress = { ...this.progress, mods: clampMods(mods) };
    this.refreshMods();
  }

  /** debug.grant's run part: scrap and one stack of a perk. */
  debugGrant(g: { scrap?: number; perk?: string }): void {
    if (g.scrap) this.progress = earn(this.progress, g.scrap);
    if (g.perk) {
      this.progress = grantPerk(this.progress, g.perk);
      this.hooks.reset(this.progress.mods.hooks, true);
      this.refreshMods();
      this.syncHealth();
    }
    this.showHud();
  }

  /** The act's spec (name) for the screens. */
  actSpec() { return ACT_SPECS[this.progress.act]; }
  bossNext(): boolean { return bossNext(this.progress); }

  /** Whether the room is dark: the darkness modifier, or the Lamplighter's phase 3 (it blows out the braziers). */
  dark(): boolean {
    if (this.state.modifiers.includes('darkness')) return true;
    return !!this.setup?.boss && bossFor(this.progress.act).id === 'lamplighter' && (this.state.boss?.phase ?? 0) >= 3;
  }
}
