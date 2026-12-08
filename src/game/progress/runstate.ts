// The in-run progression state and its transitions: map choice, rooms,
// rewards, drafts, the workshop, rests, caches and act changes. Plain data
// plus pure functions (each returns a new RunProgress), so run.ts can hold one
// and swap it on each call, and tests can play a whole run without a sim.
//
// Every random draw comes from subRng(seed, purpose, act, step, n): a draw in
// one place never shifts another, so a seed replays the same map, rooms and
// offers whatever the player picks.
//
// Flow inside an act:
//   map → (fight | elite | challenge) room → pick (PICK A CHANGE, run.ts and picks.ts) → map
//   map → cache (scrap, maybe a perk draft) → map;  map → workshop (EXTRA PICK opens a pick) → map;  map → rest → map
//   after step 4: boss room → pick → next act's map (or won straight away after act 3's boss)
//
// Pure.

import { ACT_SPECS, STEPS_PER_ACT, actBudget, composeRoom, scalingRoom, type ActNumber, type CombatNode, type RoomPlan } from './acts';
import { draftPerks, rerollDraft, takePerk, type Draft, type DraftContext } from './draft';
import {
  EMPTY_DRAFT_SCRAP, cacheReward, cannotBuy, CLEAR_HEAL_FLOOR, clearScrap, healAfterBoss, healAfterClear, objectiveScrap, openWorkshop, pickRerollScrap as rerollScrap, priceOf, rest, restBothPrice,
  setMaxPips, type Health, type RestChoice, type Workshop, type WorkshopBuy,
} from './economy';
import { foldMods, type GunTags, type RunMods } from './mods';
import type { ObjectiveKind } from './objectives';
import { PERK_BY_ID, type PerkPool, type Rarity } from './perks';
import { subRng } from './rng';
import { choicesAfter, generateActMap, type ActMap, type MapNode } from './runmap';
import { START_BONUS_BY_ID } from './starts';
import { dailySpec } from './daily';
import { CURSES, addCurse, tickCurses, type ActiveCurse } from './curses';
import { EVENT_BY_ID, eventScrap, gambleStake, needsConfirm, optionBlocked, rollEvent, type GameEvent } from './events';

export type ProgressPhase = 'map' | 'room' | 'boss' | 'pick' | 'draft' | 'cache' | 'workshop' | 'rest' | 'event' | 'won' | 'dead';

/** Where an open PICK A CHANGE came from: a cleared room (its kind), or an EXTRA PICK bought at a workshop. */
export type PickSource = 'room' | 'elite' | 'boss' | 'workshop';

/** An open PICK A CHANGE (run.ts draws its cards from the seed, the act, `step`, `source` and `draws`). */
export interface OpenPick {
  source: PickSource;
  /** The map step it belongs to (STEPS_PER_ACT at the boss). */
  step: number;
  /** Offers drawn for it so far (a reroll draws again); also counts the picks taken at this clear. */
  draws: number;
  /** Picks still to take here, this one included. */
  left: number;
  /** Rerolls paid for in scrap on this screen (each dearer: economy.ts pickRerollScrap). */
  paid?: number;
  /** A RARE PICK bought at a workshop: WILD and FRAME cards (picks.ts OfferContext.rare). */
  rare?: boolean;
}

export interface RunProgress {
  seed: number;
  tier: number;
  daily: string | null;
  act: ActNumber;
  map: ActMap;
  /** Node ids chosen this act, in order. */
  path: string[];
  phase: ProgressPhase;
  /** The node being played (null on the map and at the boss). */
  node: MapNode | null;
  chips: string[];
  startBonus: string | null;
  overclocked: boolean;
  /** The daily twist id on a daily run (daily.ts), else null. */
  twist: string | null;
  perks: Record<string, number>;
  /** Chips + perks + tier + bonus (without the gun's synergies: modsForGun adds those). */
  mods: RunMods;
  health: Health;
  scrap: number;
  pity: number;
  /** Free rerolls left (RunMods.draftRerolls at the start; perks add more). */
  rerolls: number;
  /** Extra picks granted (a start bonus, an event), taken at the next clear. */
  extraPicks: number;
  /** TUNE-UPs bought this run (the run makes the gun hit harder for each; run.ts tuneUp). */
  tuneUps?: number;
  /** The open PICK A CHANGE, while phase is 'pick'. */
  pick: OpenPick | null;
  draft: Draft | null;
  /** Draws so far for the current draft (rerolls). */
  draftDraws: number;
  /** Rarity floor of the open draft (Elite rare, Boss epic). */
  draftFloor: Rarity | null;
  workshop: Workshop | null;
  /** Workshops visited (each gets its own stock seed). */
  workshops: number;
  /** Cache result being shown. */
  cache: { scrap: number; perkFloor: Rarity | null } | null;
  gun: GunTags | undefined;
  pools: PerkPool[];
  biomes: string[];
  objectives: ObjectiveKind[];
  /** The open Event node's event id (events.ts), while phase is 'event'. */
  event: string | null;
  /** Events met this run (a run does not meet the same one twice while others are left). */
  eventsSeen: string[];
  /** What the last event choice did ("You won 38 scrap"), for a toast; cleared at the next node. */
  eventResult: string | null;
  /** The open event's option armed by a first press (events.ts needsConfirm: a permanent cost), or null/absent. */
  eventConfirm?: number | null;
  /** Curses on the run (curses.ts): folded into `mods` while they last. */
  curses: ActiveCurse[];
}

export interface RunStart {
  /** Ignored on a daily run: the seed is the date's (daily.ts dailySpec). */
  seed: number;
  tier?: number;
  daily?: string | null;
  chips?: readonly string[];
  overclocked?: boolean;
  startBonus?: string | null;
  /** From career.profileOf. */
  pools?: readonly PerkPool[];
  biomes?: readonly string[];
  objectives?: readonly ObjectiveKind[];
}

function draftCtx(p: RunProgress, floor: Rarity | null = null): DraftContext {
  return {
    owned: p.perks, pools: p.pools, act: p.act, luck: p.mods.rarityLuck, choices: p.mods.draftChoices, pity: p.pity,
    ...(p.gun ? { gun: p.gun } : {}), ...(floor ? { floor } : {}),
  };
}

function mapFor(p: Pick<RunProgress, 'seed' | 'biomes' | 'objectives'>, act: ActNumber): ActMap {
  return generateActMap(p.seed, act, { biomes: new Set(p.biomes), objectives: p.objectives });
}

/** A fresh run on act 1's map (or in a start-bonus draft first). */
export function startRun(s: RunStart): RunProgress {
  const chips = [...(s.chips ?? [])];
  const day = s.daily ? dailySpec(s.daily) : null;
  const twist = day ? day.twist.id : null;
  const seed = day ? day.seed : s.seed;
  const mods = foldMods({ chips, perks: {}, tier: s.tier ?? 0, startBonus: s.startBonus ?? null, overclocked: !!s.overclocked, twist });
  const base = {
    seed, biomes: [...(s.biomes ?? [])], objectives: [...(s.objectives ?? ['survive', 'noHit', 'carrier', 'holdPad'])] as ObjectiveKind[],
  };
  const bonus = s.startBonus ? START_BONUS_BY_ID.get(s.startBonus) : undefined;
  let p: RunProgress = {
    ...base, tier: s.tier ?? 0, daily: s.daily ?? null, act: 1, map: mapFor(base, 1), path: [], phase: 'map', node: null,
    chips, startBonus: s.startBonus ?? null, overclocked: !!s.overclocked, twist, perks: {}, mods,
    health: { pips: mods.maxPips, maxPips: mods.maxPips, patches: 0 }, scrap: Math.round(mods.startScrap), pity: 0,
    rerolls: Math.round(mods.draftRerolls), extraPicks: bonus?.extraPicks ?? 0, pick: null, draft: null, draftDraws: 0, draftFloor: null,
    workshop: null, workshops: 0, cache: null, gun: undefined, pools: [...(s.pools ?? ['base'])],
    event: null, eventsSeen: [], eventResult: null, curses: [],
  };
  if (bonus?.freePerk) p = openDraft(p, bonus.freePerk, 'start');
  return p;
}

/** The gun in hand changed (after every build): synergy perks become draftable. */
export function setGun(p: RunProgress, gun: GunTags): RunProgress {
  return { ...p, gun };
}

/** Nodes the player may pick now; empty when the boss is next (bossNext). */
export function mapChoices(p: RunProgress): MapNode[] {
  return p.phase === 'map' ? choicesAfter(p.map, p.path) : [];
}

/** True when the act's five steps are done and the boss is next. */
export const bossNext = (p: RunProgress): boolean => p.phase === 'map' && p.path.length >= STEPS_PER_ACT;

/** Picks node `id` from the map (throws on an illegal pick). */
export function chooseNode(p: RunProgress, id: string): RunProgress {
  if (p.phase !== 'map') throw new Error(`not on the map (${p.phase})`);
  const node = mapChoices(p).find((n) => n.id === id);
  if (!node) throw new Error(`${id} is not a legal choice`);
  const q: RunProgress = { ...p, path: [...p.path, id], node, eventResult: null };
  switch (node.type) {
    case 'event': {
      const ev = rollEvent(p.seed, p.act, node.step, node.lane, p.eventsSeen);
      return { ...q, phase: 'event', event: ev.id, eventsSeen: [...p.eventsSeen, ev.id] };
    }
    case 'fight': case 'elite': case 'challenge': return { ...q, phase: 'room' };
    case 'rest': return { ...q, phase: 'rest' };
    case 'workshop': {
      const rng = subRng(p.seed, 'workshop', p.act, node.step, p.workshops);
      return { ...q, phase: 'workshop', workshops: p.workshops + 1, workshop: openWorkshop(rng, p.act, draftCtx(p), p.mods.priceMul) };
    }
    case 'cache': {
      const c = cacheReward(subRng(p.seed, 'cache', p.act, node.step), p.act, p.mods.scrapMul);
      return { ...q, phase: 'cache', cache: c, scrap: q.scrap + c.scrap };
    }
  }
}

/** Starts the act's boss fight (after step 4). */
export function enterBoss(p: RunProgress): RunProgress {
  if (!bossNext(p)) throw new Error('the boss is not next');
  return { ...p, phase: 'boss', node: null };
}

/** What run.ts needs to build the room now: spawns, gun budget, the sim's scaling room, the objective. */
export interface RoomSetup {
  plan: RoomPlan;
  /** Power budget for arm(): actBudget × budgetMul. */
  budget: number;
  /** Pass to the sim where it scales enemy hp and fire by room (acts.scalingRoom). */
  scalingRoom: number;
  layout: string | null;
  objective: ObjectiveKind | null;
  boss: string | null;
  node: CombatNode;
}

export function roomSetup(p: RunProgress): RoomSetup {
  const boss = p.phase === 'boss';
  if (!boss && (p.phase !== 'room' || !p.node)) throw new Error(`no room to set up (${p.phase})`);
  const step = boss ? STEPS_PER_ACT : p.node!.step;
  const node: CombatNode = boss ? 'boss' : (p.node!.type as CombatNode);
  const rng = subRng(p.seed, 'room', p.act, step, boss ? 'boss' : p.node!.lane);
  // Act I's rooms are sized for the gun in hand: a slow single-shot gun meets fewer enemies (GunTags.threat).
  const gunThreat = p.act === 1 ? Math.max(0.5, Math.min(1, p.gun?.threat ?? 1)) : 1;
  const plan = composeRoom(rng, {
    act: p.act, step, node, threatMul: p.mods.threatMul, gunMul: gunThreat, eliteChanceAdd: p.mods.eliteChanceAdd, affixChanceAdd: p.mods.affixChanceAdd,
    ...(p.node?.objective ? { objective: p.node.objective } : {}),
  });
  return {
    plan, node, budget: actBudget(p.act, step) * p.mods.budgetMul, scalingRoom: scalingRoom(p.act, step),
    layout: boss ? null : p.node!.layout, objective: p.node?.objective ?? null, boss: boss ? ACT_SPECS[p.act].boss : null,
  };
}

/** Live income (kills, combos, hooks): adds scrap. Negative amounts are ignored (spending goes through buy). */
export function earn(p: RunProgress, scrap: number): RunProgress {
  return { ...p, scrap: p.scrap + Math.max(0, Math.round(scrap)) };
}

/** The sim's pips after a hit or a heal pickup. */
export function setPips(p: RunProgress, pips: number): RunProgress {
  return { ...p, health: { ...p.health, pips: Math.max(0, Math.min(p.health.maxPips, Math.round(pips))) } };
}

export interface ClearResult { clean: boolean; objectiveWon?: boolean }

/** The room (or boss) is cleared: pay out, heal, open a PICK A CHANGE (act III's boss: the run is won). */
export function clearRoom(p: RunProgress, r: ClearResult): RunProgress {
  if (p.phase !== 'room' && p.phase !== 'boss') throw new Error(`no room to clear (${p.phase})`);
  const boss = p.phase === 'boss';
  const node: CombatNode = boss ? 'boss' : (p.node!.type as CombatNode);
  let scrap = p.scrap + clearScrap(node, p.act, r.clean, p.mods.scrapMul);
  if (r.objectiveWon) scrap += objectiveScrap(p.act, p.mods.scrapMul);
  const health = boss ? healAfterBoss(p.health, p.mods) : healAfterClear(p.health, p.mods, p.act === 1 ? CLEAR_HEAL_FLOOR : 0);
  // A combat room done: curses lose a room (the ones that lift stop folding).
  const curses = tickCurses(p.curses);
  const cleared: RunProgress = { ...p, scrap, health, curses };
  const q: RunProgress = p.curses.length === 0 ? cleared : refold(cleared, p.perks);
  if (boss && p.act === 3) return { ...q, phase: 'won', node: null };
  const left = Math.max(1, Math.round(p.mods.picksPerClear)) + p.extraPicks;
  const source: PickSource = boss ? 'boss' : node === 'elite' ? 'elite' : 'room';
  return { ...q, extraPicks: 0, phase: 'pick', pick: { source, step: boss ? STEPS_PER_ACT : p.node!.step, draws: 0, left } };
}

/** Cards a pick shows: 3 (4 with a chip or perk that adds a choice). */
export const pickCards = (p: RunProgress): number => Math.max(3, Math.min(4, Math.round(p.mods.draftChoices)));

/**
 * Rerolls the open pick's cards: a free reroll when one is left, else (at a workshop's EXTRA PICK) for the
 * workshop's reroll price. Throws when it cannot.
 */
export function rerollPick(p: RunProgress): RunProgress {
  if (p.phase !== 'pick' || !p.pick) throw new Error('no pick open');
  const next = { ...p.pick, draws: p.pick.draws + 1 };
  if (p.rerolls > 0) return { ...p, pick: next, rerolls: p.rerolls - 1 };
  const cost = pickRerollPrice(p);
  if (cost === null) throw new Error('no rerolls left');
  if (p.scrap < cost) throw new Error('not enough scrap');
  if (p.pick.source === 'workshop' && p.workshop) return { ...p, pick: next, scrap: p.scrap - cost, workshop: { ...p.workshop, rerolls: p.workshop.rerolls + 1 } };
  return { ...p, pick: { ...next, paid: (p.pick.paid ?? 0) + 1 }, scrap: p.scrap - cost };
}

/**
 * What a reroll of the open pick costs in scrap: 0 with a free reroll, the workshop's price at an EXTRA PICK, else
 * (any other pick) a scrap price that grows on the same screen (economy.ts pickRerollScrap).
 */
export function pickRerollPrice(p: RunProgress): number | null {
  if (p.phase !== 'pick' || !p.pick) return null;
  if (p.rerolls > 0) return 0;
  if (p.pick.source === 'workshop' && p.workshop) return priceOf(p.workshop, { t: 'reroll' });
  return rerollScrap(p.act, p.pick.paid ?? 0, p.mods.priceMul);
}

/** A card was taken (run.ts applied it): the next pick of this clear, or on (the map, the workshop, the next act). */
export function pickTaken(p: RunProgress): RunProgress {
  if (p.phase !== 'pick' || !p.pick) throw new Error('no pick open');
  const k = p.pick;
  if (k.left > 1) return { ...p, pick: { ...k, left: k.left - 1, draws: k.draws + 1, paid: 0 } };
  if (k.source === 'workshop') return { ...p, phase: 'workshop', pick: null };
  return afterDraft({ ...p, pick: null });
}

function openDraft(p: RunProgress, floor: Rarity | null, tag: string): RunProgress {
  const step = p.node?.step ?? STEPS_PER_ACT;
  const d = draftPerks(subRng(p.seed, 'draft', tag, p.act, step, 0), draftCtx(p, floor));
  if (d.offers.length === 0) return afterDraft({ ...p, scrap: p.scrap + EMPTY_DRAFT_SCRAP, draft: null });
  return { ...p, phase: 'draft', draft: d, draftDraws: 1, draftFloor: floor };
}

/** Rerolls the open draft (spends a free reroll; throws when none are left). */
export function rerollOffer(p: RunProgress): RunProgress {
  if (p.phase !== 'draft' || !p.draft) throw new Error('no draft open');
  if (p.rerolls <= 0) throw new Error('no rerolls left');
  const step = p.node?.step ?? STEPS_PER_ACT;
  const d = rerollDraft(subRng(p.seed, 'draft', 'reroll', p.act, step, p.draftDraws), draftCtx(p, p.draftFloor), p.draft);
  // A reroll does not advance pity twice: keep the counter the first draw set.
  return { ...p, draft: { offers: d.offers, pity: p.draft.pity }, draftDraws: p.draftDraws + 1, rerolls: p.rerolls - 1 };
}

/** Folds the mods again after perks changed; max pips follow. */
function refold(p: RunProgress, perks: Record<string, number>): RunProgress {
  const mods = foldMods({
    chips: p.chips, perks, tier: p.tier, startBonus: p.startBonus, overclocked: p.overclocked, twist: p.twist, curses: p.curses.map((c) => c.id),
  });
  const extraRerolls = Math.max(0, Math.round(mods.draftRerolls - p.mods.draftRerolls));
  // Max pips move by what the mods changed: a pip fortified at a Rest or bought at a workshop stays.
  const health = mods.maxPips === p.mods.maxPips ? p.health : setMaxPips(p.health, p.health.maxPips + mods.maxPips - p.mods.maxPips);
  return { ...p, perks, mods, health, rerolls: p.rerolls + extraRerolls };
}

/** Adds one stack of perk `id` outside a draft (window.__tag.debug.grant), up to its max stacks. */
export function grantPerk(p: RunProgress, id: string): RunProgress {
  const perk = PERK_BY_ID.get(id);
  if (!perk) throw new Error(`unknown perk ${id}`);
  const n = Math.min(perk.maxStacks, (p.perks[id] ?? 0) + 1);
  return refold(p, { ...p.perks, [id]: n });
}

/** Takes perk `id` from the open draft. */
export function pickPerk(p: RunProgress, id: string): RunProgress {
  if (p.phase !== 'draft' || !p.draft) throw new Error('no draft open');
  const perks = takePerk(p.perks, p.draft, id, draftCtx(p));
  return afterDraft({ ...refold(p, perks), pity: p.draft.pity, draft: null, draftFloor: null });
}

/** Skips the draft for a little scrap (EMPTY_DRAFT_SCRAP / 2): a player may not want any offer. */
export function skipDraft(p: RunProgress): RunProgress {
  if (p.phase !== 'draft' || !p.draft) throw new Error('no draft open');
  return afterDraft({ ...p, scrap: p.scrap + Math.round(EMPTY_DRAFT_SCRAP / 2), pity: p.draft.pity, draft: null, draftFloor: null });
}

/** Where the run goes after a draft: the next act after a boss (or won after act 3), else the map. */
function afterDraft(p: RunProgress): RunProgress {
  const wasBoss = p.node === null && p.path.length >= STEPS_PER_ACT;
  if (!wasBoss) return { ...p, phase: 'map', node: null, cache: null };
  if (p.act === 3) return { ...p, phase: 'won', node: null };
  const act = (p.act + 1) as ActNumber;
  // Every path meets a workshop: the next act opens at one (its prices), so the scrap a run earned is spent between acts.
  const next: RunProgress = { ...p, act, map: mapFor(p, act), path: [], node: null, cache: null };
  const rng = subRng(p.seed, 'workshop', act, -1, p.workshops);
  return { ...next, phase: 'workshop', workshops: p.workshops + 1, workshop: openWorkshop(rng, act, draftCtx(next), p.mods.priceMul) };
}

/** Leaves a cache: its draft (if it held one) or back to the map. */
export function leaveCache(p: RunProgress): RunProgress {
  if (p.phase !== 'cache' || !p.cache) throw new Error('not at a cache');
  return p.cache.perkFloor ? openDraft({ ...p, cache: null }, p.cache.perkFloor, 'cache') : { ...p, phase: 'map', node: null, cache: null };
}

/** A Rest choice; back to the map. */
export function restAt(p: RunProgress, choice: RestChoice): RunProgress {
  if (p.phase !== 'rest') throw new Error('not at a rest');
  const cost = choice === 'both' ? restBothPrice(p.act, p.mods.priceMul) : 0;
  if (cost > p.scrap) throw new Error('not enough scrap');
  return { ...p, scrap: p.scrap - cost, health: rest(p.health, choice, p.mods), phase: 'map', node: null };
}

/** Buys at the open workshop (throws with the reason when it cannot). */
export function buy(p: RunProgress, b: WorkshopBuy): RunProgress {
  const w = p.workshop;
  if (p.phase !== 'workshop' || !w) throw new Error('not at a workshop');
  const why = cannotBuy(w, b, p.scrap, p.health.pips, p.health.maxPips);
  if (why) throw new Error(why);
  if (b.t === 'perk' && (PERK_BY_ID.get(b.id)?.rarity !== b.rarity)) throw new Error('wrong rarity');
  const cost = priceOf(w, b);
  const q: RunProgress = { ...p, scrap: p.scrap - cost };
  switch (b.t) {
    case 'heal': return { ...q, health: { ...q.health, pips: Math.min(q.health.maxPips, q.health.pips + 1) }, workshop: { ...w, healsLeft: w.healsLeft - 1 } };
    case 'fullHeal': return { ...q, health: { ...q.health, pips: q.health.maxPips }, workshop: { ...w, fullHeals: (w.fullHeals ?? 0) + 1 } };
    case 'maxPip': return { ...q, health: rest(q.health, 'fortify', q.mods), workshop: { ...w, maxPipLeft: w.maxPipLeft - 1 } };
    // EXTRA PICK: a PICK A CHANGE now; back to the workshop after it.
    case 'change': {
      const n = w.picks ?? 0;
      return { ...q, phase: 'pick', workshop: { ...w, picks: n + 1 }, pick: { source: 'workshop', step: p.node?.step ?? 0, draws: 50 * n, left: 1 } };
    }
    // RARE PICK: an EXTRA PICK of wild and frame cards, once a visit.
    case 'rarePick': {
      const n = w.picks ?? 0;
      return { ...q, phase: 'pick', workshop: { ...w, picks: n + 1, rare: (w.rare ?? 0) + 1 }, pick: { source: 'workshop', step: p.node?.step ?? 0, draws: 50 * n + 7, left: 1, rare: true } };
    }
    // TUNE-UP: the run (run.ts tuneUp) makes the gun's first effect (or its damage) hit harder.
    case 'tune': return { ...q, workshop: { ...w, tunes: (w.tunes ?? 0) + 1 }, tuneUps: (q.tuneUps ?? 0) + 1 };
    case 'reroll': {
      const rng = subRng(p.seed, 'workshop-reroll', p.act, p.node?.step ?? 0, w.rerolls);
      const shelf = openWorkshop(rng, p.act, { ...draftCtx(p), avoid: w.shelf }, p.mods.priceMul).shelf;
      return { ...q, workshop: { ...w, shelf, sold: [], rerolls: w.rerolls + 1 } };
    }
    case 'perk': {
      const perks = { ...q.perks, [b.id]: (q.perks[b.id] ?? 0) + 1 };
      return { ...refold(q, perks), workshop: { ...w, sold: [...(w.sold ?? []), b.id] } };
    }
  }
}

export function leaveWorkshop(p: RunProgress): RunProgress {
  if (p.phase !== 'workshop') throw new Error('not at a workshop');
  return { ...p, phase: 'map', node: null, workshop: null };
}


/** The open event (events.ts), or null. */
export function openEvent(p: RunProgress): GameEvent | null {
  return p.phase === 'event' && p.event ? EVENT_BY_ID.get(p.event) ?? null : null;
}

/** Why option `i` of the open event cannot be taken now, or null. */
export function eventBlocked(p: RunProgress, i: number): string | null {
  const ev = openEvent(p);
  const o = ev?.options[i];
  if (!o) return 'No such option';
  return optionBlocked(o, p.act, { pips: p.health.pips, scrap: p.scrap, maxPips: p.health.maxPips });
}

/**
 * Takes option `i` of the open event: pays its cost (pips, scrap, a curse), then its gain
 * (scrap, heal, max pip, an extra pick, rerolls, a bet decided by the seed, or a perk draft).
 * Back to the map, or into the draft. Throws when the option is blocked.
 */
export function chooseEvent(p: RunProgress, i: number): RunProgress {
  const ev = openEvent(p);
  if (!ev) throw new Error('no event open');
  const why = eventBlocked(p, i);
  if (why) throw new Error(why);
  const o = ev.options[i]!;
  // A permanent cost takes two presses of the same option: the first only arms it.
  if (needsConfirm(o) && p.eventConfirm !== i) return { ...p, eventConfirm: i };
  const step = p.node?.step ?? 0;
  const said: string[] = [];
  let health = p.health;
  let scrap = p.scrap;
  let curses = p.curses;
  if (o.cost.pips) { health = { ...health, pips: Math.max(1, health.pips - o.cost.pips) }; said.push(`−${o.cost.pips} health`); }
  if (o.cost.maxPip) { health = setMaxPips(health, health.maxPips - o.cost.maxPip); said.push(`−${o.cost.maxPip} max health`); }
  if (o.cost.scrap) { const c = eventScrap(o.cost.scrap, p.act); scrap -= c; said.push(`−${c} scrap`); }
  if (o.cost.curse) { curses = addCurse(curses, o.cost.curse.id, o.cost.curse.rooms); said.push(`cursed: ${CURSES[o.cost.curse.id].name}`); }
  const g = o.gain;
  if (g.scrap) { const n = Math.round(eventScrap(g.scrap, p.act) * p.mods.scrapMul); scrap += n; said.push(`+${n} scrap`); }
  let wonPicks = 0;
  if (g.gamble) {
    const stake = gambleStake(g.gamble, p.act, scrap);
    const won = subRng(p.seed, 'event-bet', p.act, step).next() < g.gamble.chance;
    scrap += won ? stake : -stake;
    said.push(won ? `won ${stake} scrap` : `lost ${stake} scrap`);
    if (won && g.gamble.win?.extraPicks) { wonPicks = g.gamble.win.extraPicks; said.push(`+${wonPicks} pick`); }
    if (won && g.gamble.win?.maxPip) { for (let k = 0; k < g.gamble.win.maxPip; k++) health = rest(health, 'fortify', p.mods); said.push(`+${g.gamble.win.maxPip} max health`); }
  }
  if (g.heal) { health = { ...health, pips: Math.min(health.maxPips, health.pips + g.heal) }; said.push(`+${g.heal} health`); }
  if (g.healFull) { health = { ...health, pips: health.maxPips }; said.push('healed to full'); }
  if (g.maxPip) { for (let k = 0; k < g.maxPip; k++) health = rest(health, 'fortify', p.mods); said.push(`+${g.maxPip} max health`); }
  if (g.extraPicks) said.push(`+${g.extraPicks} pick`);
  if (g.rerolls) said.push(`+${g.rerolls} rerolls`);
  if (g.draft) said.push(g.draft === 'common' ? 'a perk' : `a ${g.draft}+ perk`);
  const result = i === ev.options.length - 1 && !o.cost.pips && !o.cost.maxPip && !o.cost.scrap && !o.cost.curse && Object.keys(g).length === 0
    ? 'You walk away' : said.join(', ');
  let q: RunProgress = {
    ...p, health, scrap: Math.max(0, scrap), curses, event: null, eventConfirm: null, eventResult: `${ev.title}: ${result}`,
    extraPicks: p.extraPicks + (g.extraPicks ?? 0) + wonPicks, rerolls: p.rerolls + (g.rerolls ?? 0),
  };
  if (curses !== p.curses) q = refold(q, q.perks);
  if (g.draft) return openDraft(q, g.draft === 'common' ? null : g.draft, `event-${ev.id}`);
  return { ...q, phase: 'map', node: null };
}

export function die(p: RunProgress): RunProgress {
  return { ...p, phase: 'dead' };
}
