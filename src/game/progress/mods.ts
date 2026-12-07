// RunMods: everything the progression layer changes about a run, folded into
// one plain object. Chips (equipped before the run), perks (drafted during it),
// the difficulty tier and the start bonus all speak the same language: a
// ModDelta (numbers), plus hooks (an action on a named event) and synergies (a
// delta that applies only while the typed gun has a tag). foldMods() turns the
// lot into a RunMods; modsForGun() applies the synergies for the gun in hand.
//
// Field convention: a field whose name ends in `Mul` is multiplicative
// (neutral 1, deltas multiply); every other field is additive (deltas add).
// After folding, each field is clamped to CLAMPS so no stack of perks can break
// the game (a 0 dash cooldown, 20 pips, a free workshop).
//
// Pure: no DOM, no clock, no randomness.

import { CURSES, type CurseId } from './curses';
import { CHIP_BY_ID } from './chips';
import { DAILY_TWISTS } from './daily';
import { tierMods } from './difficulty';
import { PERK_BY_ID } from './perks';
import { START_BONUS_BY_ID } from './starts';

/**
 * Every number a system must honour. The owner (who reads it) is named first.
 * "pip" is one of the player's health pips (PLAYER.pips = 5 today).
 */
export interface ModNumbers {
  // ---- player body (game/player.ts, sim player) ----
  /** player/run: max health pips. Base 5. The run starts at this many. */
  maxPips: number;
  /** sim: shield charges at the start of every room; each absorbs one hit (playerHurt absorbed). Base 0. */
  startShield: number;
  /** player.ts: multiplies PLAYER.speed and PLAYER.maxSpeed. */
  speedMul: number;
  /** player.ts: multiplies PLAYER.jumpSpeed. */
  jumpMul: number;
  /** player.ts: extra jumps in the air (PlayerMods.airJumps adds this). Base 0. */
  airJumps: number;
  /** player.ts: dashes that can be stored; each recharges on dashCooldownS. Base 1. */
  dashCharges: number;
  /** player.ts: multiplies PLAYER.dashCooldownS. */
  dashCooldownMul: number;
  /** main.ts → sim: multiplies PLAYER.dashGraceS (invulnerable time at a dash's start). */
  dashGraceMul: number;

  // ---- the gun (run.ts arm(), sim) ----
  /** run.ts: multiplies the act/node power budget passed to arm() (the typed gun gets stronger). */
  budgetMul: number;
  /** sim: multiplies every player shot's damage after calibration (perks the budget must not undo). */
  damageMul: number;
  /** sim: multiplies emitter rate (shots per second). */
  fireRateMul: number;
  /** sim: reload SPEED (reloadS is divided by it). */
  reloadSpeedMul: number;
  /** sim: multiplies magazine size (rounded, at least 1). */
  magazineMul: number;
  /** sim: multiplies the weak-point multiplier (CRIT_MULT / BOSS_CRIT_MULT). */
  critMul: number;
  /** sim: multiplies the emitter's spreadDeg. */
  spreadMul: number;
  /** sim: multiplies projectile speed. */
  shotSpeedMul: number;
  /** sim effects: multiplies every typed effect's `power` (burn dps, freeze strength, shock damage …). */
  effectPowerMul: number;
  /** sim effects: multiplies every typed effect's `radius`. */
  effectRadiusMul: number;
  /** run.ts: PICK A CHANGE screens after each cleared combat room. Base 1. */
  picksPerClear: number;

  // ---- economy and run flow (economy.ts, draft.ts, run.ts) ----
  /** economy: multiplies every scrap income. */
  scrapMul: number;
  /** economy: scrap at the start of the run. Base 0. */
  startScrap: number;
  /** career: multiplies XP earned by the run. */
  xpMul: number;
  /** run.ts: multiplies score. */
  scoreMul: number;
  /** economy: multiplies every workshop price (rounded). */
  priceMul: number;
  /** economy: pips healed per cleared combat room, as a fraction (patches add up to whole pips). Base 1/3. */
  healOnClear: number;
  /** economy: pips healed after an act boss. Base 2. */
  healOnBoss: number;
  /** economy: pips a Rest's "heal" option restores. Base 2. */
  restHeal: number;
  /** sim: multiplies the chance enemies drop pip and overcharge pickups. */
  dropChanceMul: number;
  /** draft: perks offered per draft. Base 3. */
  draftChoices: number;
  /** draft: free rerolls for the whole run. Base 0. */
  draftRerolls: number;
  /** draft: shifts rarity weights toward the rare end (each point ≈ +25% rare, +40% epic, +60% legendary). Base 0. */
  rarityLuck: number;

  // ---- enemies and difficulty (acts.ts composeRoom, sim enemies) ----
  /** sim: multiplies enemy hp (on top of the act's own scaling). */
  enemyHpMul: number;
  /** sim: multiplies enemy move speed. */
  enemySpeedMul: number;
  /** sim: multiplies enemy fire rate (shot timers divide by it). */
  enemyFireRateMul: number;
  /** sim: multiplies enemy orb speed. */
  orbSpeedMul: number;
  /** acts.composeRoom: added to the act's elite share of spawns. Base 0. */
  eliteChanceAdd: number;
  /** acts.composeRoom: added to the chance an elite carries an affix. Base 0. */
  affixChanceAdd: number;
  /** acts.composeRoom: multiplies a room's threat points (still under the unit caps). */
  threatMul: number;
  /** sim bosses: multiplies boss hp. */
  bossHpMul: number;
  /** sim: multiplies every enemy and boss tell duration; never below TELL_MIN_S (accessibility floor). */
  telegraphMul: number;
}

export type ModField = keyof ModNumbers;
/** A change to some fields: `…Mul` fields multiply, others add. */
export type ModDelta = Partial<ModNumbers>;

/** What a system raises for hooks to listen to (the integration maps sim events onto these). */
export type HookEvent =
  | 'kill' | 'eliteKill' | 'headshotKill' | 'airKill' | 'headshot'
  | 'dash' | 'slide' | 'jump' | 'land'
  | 'hurt' | 'lowHealth' | 'lethal' | 'shieldBreak'
  | 'roomStart' | 'roomClear' | 'reload' | 'fire'
  | 'comboTier' | 'pickup' | 'bossPhase' | 'objectiveComplete';

/** What a hook does; amounts are in the action's unit (see HOOK_ACTIONS). */
export type HookAction =
  | 'heal' | 'shield' | 'scrap' | 'score'
  | 'damageBuff' | 'fireRateBuff' | 'speedBuff'
  | 'blast' | 'dashRefill' | 'ammoRefill' | 'reloadInstant'
  | 'slowTime' | 'invuln' | 'revive' | 'echoShot' | 'dropPip';

/** The unit of `amount` for each action (documentation and HUD text). */
export const HOOK_ACTIONS: Record<HookAction, string> = {
  heal: 'pips healed',
  shield: 'shield charges gained',
  scrap: 'scrap gained',
  score: 'points gained',
  damageBuff: 'fraction added to damage for durationS (0.25 = +25%)',
  fireRateBuff: 'fraction added to fire rate for durationS',
  speedBuff: 'fraction added to move speed for durationS',
  blast: 'damage of a blast of `radius` metres at the event position (the kill, or the player)',
  dashRefill: 'dash charges refilled',
  ammoRefill: 'fraction of the magazine refilled (1 = full)',
  reloadInstant: 'reloads finished at once (amount ignored)',
  slowTime: 'time scale for durationS (0.5 = half speed)',
  invuln: 'seconds of invulnerability',
  revive: 'pips the player is revived at (lethal only: the killing hit is cancelled)',
  echoShot: 'extra copies of the shot fired',
  dropPip: 'pip pickups dropped at the event position',
};

/**
 * One reaction to an event. `chance` (default 1) is rolled with the sim's rng;
 * `every` fires on every Nth event only; `cooldownS` blocks it after firing;
 * `perRoom` / `perRun` cap how often it may fire. Hooks from stacked perks are
 * listed once per stack (each rolls on its own) unless `stackAmount` is set, in
 * which case one hook carries amount × stacks.
 */
export interface Hook {
  on: HookEvent;
  do: HookAction;
  amount: number;
  chance?: number;
  every?: number;
  cooldownS?: number;
  durationS?: number;
  radius?: number;
  perRoom?: number;
  perRun?: number;
  stackAmount?: boolean;
  /** The perk or chip it came from (filled by foldMods). */
  source?: string;
}

/**
 * Tags of the typed gun (the integration reads them off the Recipe: emitter.kind,
 * flight list, every rule's effect kind and trigger). Strings, so this folder
 * does not import recipe/schema.ts; tests check them against its allow-lists.
 */
export interface GunTags {
  emitter: string;
  flights: readonly string[];
  effects: readonly string[];
  triggers: readonly string[];
  /** Act I's rooms send this share of their threat for the gun's tempo (balance/handling.ts gunThreat; 1 when absent). */
  threat?: number;
}

/** Matches a gun when ANY listed tag is present. */
export interface GunQuery {
  emitter?: readonly string[];
  flight?: readonly string[];
  effect?: readonly string[];
  trigger?: readonly string[];
}

/** A delta that applies only while the gun in hand matches `when`. */
export interface Synergy { when: GunQuery; mods: ModDelta; source?: string }

export interface RunMods extends ModNumbers {
  hooks: Hook[];
  synergies: Synergy[];
  /** Over the slot limit (chips.ts overclock): its penalty is already in the numbers. */
  overclocked: boolean;
}

/** The neutral values: what the game does today, so an empty fold changes nothing. */
export const BASE_MODS: Readonly<ModNumbers> = Object.freeze({
  maxPips: 5, startShield: 0, speedMul: 1, jumpMul: 1, airJumps: 0, dashCharges: 1, dashCooldownMul: 1, dashGraceMul: 1,
  budgetMul: 1, damageMul: 1, fireRateMul: 1, reloadSpeedMul: 1, magazineMul: 1, critMul: 1, spreadMul: 1, shotSpeedMul: 1,
  effectPowerMul: 1, effectRadiusMul: 1, picksPerClear: 1,
  scrapMul: 1, startScrap: 0, xpMul: 1, scoreMul: 1, priceMul: 1,
  // A pip back per cleared combat room: a room's damage is forgiven by the next clear, so health measures the room, not the run.
  healOnClear: 1,
  // An act boss is a milestone: three pips back, not a full refill (pips are the run's tension).
  healOnBoss: 3,
  restHeal: 2,
  dropChanceMul: 1, draftChoices: 3, draftRerolls: 0, rarityLuck: 0,
  enemyHpMul: 1, enemySpeedMul: 1, enemyFireRateMul: 1, orbSpeedMul: 1, eliteChanceAdd: 0, affixChanceAdd: 0,
  threatMul: 1, bossHpMul: 1, telegraphMul: 1,
});

export const MOD_FIELDS = Object.keys(BASE_MODS) as ModField[];

/** True for multiplicative fields. */
export const isMulField = (f: ModField): boolean => f.endsWith('Mul');

/**
 * [min, max] after folding. Intent: generous enough that a build feels
 * different, tight enough that no stack trivialises the run or a system.
 */
export const CLAMPS: Record<ModField, readonly [number, number]> = {
  maxPips: [1, 9],          // at least one pip; 9 still fits the HUD row
  startShield: [0, 3],
  speedMul: [0.7, 1.5],     // 8.5 m/s × 1.5 ≈ 12.8: fast but enemies can still catch a mistake
  jumpMul: [0.8, 1.35],     // 1.35² ≈ 1.8 × the height: tops of crates, not over the walls
  airJumps: [0, 2],
  dashCharges: [1, 3],
  dashCooldownMul: [0.4, 2],
  dashGraceMul: [0.5, 3],   // 0.12 s × 3 = 0.36 s at most: a skill window, not a god mode
  budgetMul: [0.6, 2],      // the typed gun can double, never more: arm()'s calibration stays meaningful
  damageMul: [0.5, 2.5],
  fireRateMul: [0.5, 2.5],
  reloadSpeedMul: [0.5, 3],
  magazineMul: [0.5, 3],
  critMul: [0.5, 2.5],
  spreadMul: [0.3, 2],
  shotSpeedMul: [0.5, 2],
  effectPowerMul: [0.5, 3],
  effectRadiusMul: [0.5, 2],
  picksPerClear: [1, 3],     // one pick a room is the loop; three is already a lot
  scrapMul: [0, 3],
  startScrap: [0, 300],
  xpMul: [0.5, 3],
  scoreMul: [0.5, 5],
  priceMul: [0.5, 2],
  healOnClear: [0, 2],
  healOnBoss: [0, 9],
  restHeal: [0, 9],
  dropChanceMul: [0, 3],
  draftChoices: [2, 5],
  draftRerolls: [0, 9],
  rarityLuck: [0, 4],
  enemyHpMul: [0.5, 3],
  enemySpeedMul: [0.7, 1.5],
  enemyFireRateMul: [0.5, 2],
  orbSpeedMul: [0.6, 1.6],
  eliteChanceAdd: [0, 0.5],
  affixChanceAdd: [0, 1],
  threatMul: [0.6, 1.5],
  bossHpMul: [0.5, 3],
  telegraphMul: [0.6, 2],   // tiers shorten tells, never below 60% (and TELL_MIN_S in seconds)
};

/** No tell (enemy wind-up, boss pattern) is ever shorter than this, whatever the mods. */
export const TELL_MIN_S = 0.35;

/** A neutral RunMods (no chips, perks or tier). */
export function neutralMods(): RunMods {
  return { ...BASE_MODS, hooks: [], synergies: [], overclocked: false };
}

/** Applies `delta` `times` times to `into` (no clamping). */
export function applyDelta(into: ModNumbers, delta: ModDelta, times = 1): void {
  for (const f of Object.keys(delta) as ModField[]) {
    const v = delta[f];
    if (v === undefined || !Number.isFinite(v)) continue;
    if (isMulField(f)) into[f] *= v ** times;
    else into[f] += v * times;
  }
}

/** Clamps every field to CLAMPS (in place) and returns it. */
export function clampMods<T extends ModNumbers>(m: T): T {
  for (const f of MOD_FIELDS) {
    const [lo, hi] = CLAMPS[f];
    m[f] = Math.min(hi, Math.max(lo, m[f]));
  }
  return m;
}

/** A source of mods: what foldMods reads from a chip, a perk stack, a tier or a bonus. */
export interface ModSource { id: string; mods: ModDelta; hooks?: readonly Hook[]; synergies?: readonly Synergy[]; times?: number }

/** Folds sources over BASE_MODS, then clamps. Hooks repeat per stack unless stackAmount. */
export function foldSources(sources: readonly ModSource[]): RunMods {
  const out = neutralMods();
  for (const s of sources) {
    const t = s.times ?? 1;
    const n = Number.isFinite(t) ? Math.max(0, Math.trunc(t)) : 0;
    if (n === 0) continue;
    applyDelta(out, s.mods, n);
    for (const h of s.hooks ?? []) {
      if (h.stackAmount) out.hooks.push({ ...h, amount: h.amount * n, source: s.id });
      else for (let i = 0; i < n; i++) out.hooks.push({ ...h, source: s.id });
    }
    for (const y of s.synergies ?? []) for (let i = 0; i < n; i++) out.synergies.push({ ...y, source: s.id });
  }
  return clampMods(out);
}

/** What the run brings: equipped chips, owned perks with stacks, the tier, the start bonus. */
export interface ModInputs {
  chips?: readonly string[];
  perks?: Readonly<Record<string, number>>;
  tier?: number;
  startBonus?: string | null;
  overclocked?: boolean;
  /** The daily run's headline twist id (daily.ts DAILY_TWISTS). */
  twist?: string | null;
  /** Curses on the run (curses.ts), each folded once while it lasts. */
  curses?: readonly string[];
}

/** The pip cost of running over the slot limit (chips.ts OVERCLOCK). */
export const OVERCLOCK_PENALTY: ModDelta = { maxPips: -1, healOnClear: -1 / 6 };

/**
 * The one function: chips + perks + difficulty + start bonus (+ the daily twist) → RunMods. Unknown
 * ids are ignored (an old save may name a chip that was removed). Call again
 * whenever a perk is taken; then modsForGun() for the gun in hand.
 */
export function foldMods(input: ModInputs): RunMods {
  const sources: ModSource[] = [];
  for (const id of input.chips ?? []) {
    const c = CHIP_BY_ID.get(id);
    if (c) sources.push({ id: c.id, mods: c.mods, hooks: c.hooks, synergies: c.synergies });
  }
  for (const [id, n] of Object.entries(input.perks ?? {})) {
    const p = PERK_BY_ID.get(id);
    if (p) sources.push({ id: p.id, mods: p.mods, hooks: p.hooks, synergies: p.synergies, times: Math.min(n, p.maxStacks) });
  }
  if (input.startBonus) {
    const b = START_BONUS_BY_ID.get(input.startBonus);
    if (b) sources.push({ id: b.id, mods: b.mods });
  }
  if (input.twist) {
    const t = DAILY_TWISTS.find((d) => d.id === input.twist);
    if (t) sources.push({ id: `daily:${t.id}`, mods: t.mods });
  }
  for (const id of input.curses ?? []) {
    const c = CURSES[id as CurseId];
    if (c) sources.push({ id: `curse:${c.id}`, mods: c.mods });
  }
  sources.push({ id: `tier${input.tier ?? 0}`, mods: tierMods(input.tier ?? 0) });
  if (input.overclocked) sources.push({ id: 'overclock', mods: OVERCLOCK_PENALTY });
  const out = foldSources(sources);
  out.overclocked = !!input.overclocked;
  return out;
}

/** True when the gun has any tag the query lists. An empty query matches nothing. */
export function gunMatches(q: GunQuery, g: GunTags): boolean {
  if (q.emitter?.includes(g.emitter)) return true;
  if (q.flight?.some((f) => g.flights.includes(f))) return true;
  if (q.effect?.some((e) => g.effects.includes(e))) return true;
  if (q.trigger?.some((t) => g.triggers.includes(t))) return true;
  return false;
}

/** `mods` with the synergies that match the gun applied (then clamped). Call after every gun build. */
export function modsForGun(mods: RunMods, gun: GunTags): RunMods {
  const out: RunMods = { ...mods, hooks: [...mods.hooks], synergies: [...mods.synergies] };
  for (const y of mods.synergies) if (gunMatches(y.when, gun)) applyDelta(out, y.mods);
  return clampMods(out);
}

/** A tell duration under the mods, floored at TELL_MIN_S. */
export function tellSeconds(baseS: number, mods: Pick<ModNumbers, 'telegraphMul'>): number {
  return Math.max(TELL_MIN_S, baseS * mods.telegraphMul);
}
