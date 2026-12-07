// The run summary (what one run did, for XP, challenges, the locker and the
// death card) and lifetime stats (every run added up). The run feeds plain
// TallyEvents as things happen; tally() is a pure reducer over them.
//
// Pure.

import type { ActNumber } from './acts';
import type { NodeType } from './runmap';

export interface RunSummary {
  seed: number;
  /** debug hooks (killAll, die, jumps, grants) shaped this run: it earns no challenges. */
  debug?: boolean;
  tier: number;
  /** The daily's date (YYYY-MM-DD) for a daily run, else null. */
  daily: string | null;
  won: boolean;
  /** Furthest act entered, and the step in it (5 = at the boss). */
  actReached: ActNumber;
  stepReached: number;
  /** Nodes completed, per act (index 0 = act 1). */
  nodesByAct: [number, number, number];
  /** Node types entered at least once. */
  nodeTypes: NodeType[];
  bossesKilled: ActNumber[];
  /** The typed gun's emitter kind at each boss kill (e.g. 'thrown'). */
  bossKillEmitters: string[];
  /** Bosses killed without losing a pip in their room. */
  flawlessBosses: number;
  /** Lowest pips held at the moment a boss died (Infinity when none died). */
  bossKillMinPips: number;
  kills: number;
  killsByKind: Record<string, number>;
  elites: number;
  minibosses: number;
  /** Weak-point kills. */
  critKills: number;
  dashesByAct: [number, number, number];
  pipsLostByAct: [number, number, number];
  bestCombo: number;
  score: number;
  scrapEarned: number;
  scrapSpent: number;
  maxScrapHeld: number;
  /** Perks taken (id → stacks). */
  perks: Record<string, number>;
  chips: string[];
  chipSlotsUsed: number;
  /** The first gun prompt, then every non-blank change. */
  prompts: string[];
  /** Changes picked (PICK A CHANGE cards taken), per act. */
  changesByAct: [number, number, number];
  /** FRAME cards (a new frame grafted on) taken, per act. */
  framesByAct: [number, number, number];
  objectivesWon: number;
  objectivesTried: number;
  /** Fastest combat room clear, seconds (Infinity when none). */
  fastestClearS: number;
  fightS: number;
  /** Score the scrap still held at the end turned into (economy.ts SCRAP_POINTS each). */
  scrapScore?: number;
}

export type TallyEvent =
  | { t: 'node'; act: ActNumber; step: number; type: NodeType }
  | { t: 'nodeDone'; act: ActNumber }
  | { t: 'roomClear'; seconds: number }
  | { t: 'kill'; kind: string; rank?: 'elite' | 'miniboss'; crit?: boolean }
  | { t: 'bossKill'; act: ActNumber; emitter: string; clean: boolean; pips: number }
  | { t: 'dash'; act: ActNumber }
  | { t: 'hurt'; act: ActNumber; pips: number }
  | { t: 'combo'; n: number }
  | { t: 'scrap'; delta: number; held: number }
  | { t: 'perk'; id: string }
  | { t: 'prompt'; text: string; act: ActNumber; first?: boolean; frame?: boolean }
  | { t: 'objective'; won: boolean }
  | { t: 'end'; won: boolean; score: number; fightS: number; scrapScore?: number };

export function emptySummary(seed: number, tier = 0, daily: string | null = null, chips: readonly string[] = [], chipSlotsUsed = 0): RunSummary {
  return {
    seed, tier, daily, won: false, actReached: 1, stepReached: 0, nodesByAct: [0, 0, 0], nodeTypes: [],
    bossesKilled: [], bossKillEmitters: [], flawlessBosses: 0, bossKillMinPips: Infinity,
    kills: 0, killsByKind: {}, elites: 0, minibosses: 0, critKills: 0,
    dashesByAct: [0, 0, 0], pipsLostByAct: [0, 0, 0], bestCombo: 0, score: 0,
    scrapEarned: 0, scrapSpent: 0, maxScrapHeld: 0, perks: {}, chips: [...chips], chipSlotsUsed,
    prompts: [], changesByAct: [0, 0, 0], framesByAct: [0, 0, 0], objectivesWon: 0, objectivesTried: 0, fastestClearS: Infinity, fightS: 0,
  };
}

const bump = (a: [number, number, number], act: ActNumber, by = 1): [number, number, number] => {
  const c: [number, number, number] = [a[0], a[1], a[2]];
  c[act - 1] = c[act - 1]! + by;
  return c;
};

/** The summary after event `e` (the input is not changed). */
export function tally(s: RunSummary, e: TallyEvent): RunSummary {
  switch (e.t) {
    case 'node': {
      const further = e.act > s.actReached || (e.act === s.actReached && e.step > s.stepReached);
      return {
        ...s,
        actReached: further ? e.act : s.actReached,
        stepReached: further ? e.step : s.stepReached,
        nodeTypes: s.nodeTypes.includes(e.type) ? s.nodeTypes : [...s.nodeTypes, e.type],
      };
    }
    case 'nodeDone': return { ...s, nodesByAct: bump(s.nodesByAct, e.act) };
    case 'roomClear': return { ...s, fastestClearS: Math.min(s.fastestClearS, Math.max(0, e.seconds)) };
    case 'kill': return {
      ...s, kills: s.kills + 1, killsByKind: { ...s.killsByKind, [e.kind]: (s.killsByKind[e.kind] ?? 0) + 1 },
      elites: s.elites + (e.rank === 'elite' ? 1 : 0), minibosses: s.minibosses + (e.rank === 'miniboss' ? 1 : 0),
      critKills: s.critKills + (e.crit ? 1 : 0),
    };
    case 'bossKill': return {
      ...s, bossesKilled: [...s.bossesKilled, e.act], bossKillEmitters: [...s.bossKillEmitters, e.emitter],
      flawlessBosses: s.flawlessBosses + (e.clean ? 1 : 0), bossKillMinPips: Math.min(s.bossKillMinPips, e.pips),
    };
    case 'dash': return { ...s, dashesByAct: bump(s.dashesByAct, e.act) };
    case 'hurt': return { ...s, pipsLostByAct: bump(s.pipsLostByAct, e.act, Math.max(0, e.pips)) };
    case 'combo': return { ...s, bestCombo: Math.max(s.bestCombo, e.n) };
    case 'scrap': return {
      ...s, scrapEarned: s.scrapEarned + Math.max(0, e.delta), scrapSpent: s.scrapSpent + Math.max(0, -e.delta),
      maxScrapHeld: Math.max(s.maxScrapHeld, e.held),
    };
    case 'perk': return { ...s, perks: { ...s.perks, [e.id]: (s.perks[e.id] ?? 0) + 1 } };
    case 'prompt': {
      const text = e.text.trim();
      if (!text) return s;
      return { ...s, prompts: [...s.prompts, text], changesByAct: e.first ? s.changesByAct : bump(s.changesByAct, e.act),
        framesByAct: e.frame && !e.first ? bump(s.framesByAct ?? [0, 0, 0], e.act) : s.framesByAct ?? [0, 0, 0] };
    }
    case 'objective': return { ...s, objectivesTried: s.objectivesTried + 1, objectivesWon: s.objectivesWon + (e.won ? 1 : 0) };
    case 'end': return { ...s, won: e.won, score: Math.max(0, e.score), fightS: Math.max(0, e.fightS), scrapScore: Math.max(0, e.scrapScore ?? 0) };
  }
}

/** Every run added up (the stats screen). */
export interface LifetimeStats {
  runs: number;
  wins: number;
  kills: number;
  elites: number;
  /** Boss kills by act number ('1', '2', '3'). */
  bossKills: Record<string, number>;
  bestScore: number;
  bestCombo: number;
  /** Furthest act and step ever reached, as act × 10 + step (25 = act 2 step 5). */
  bestDepth: number;
  totalScore: number;
  fightS: number;
  gunsTyped: number;
  changesTyped: number;
  scrapEarned: number;
  objectivesWon: number;
  dailyRuns: number;
  highestTierWon: number;
}

export function emptyStats(): LifetimeStats {
  return {
    runs: 0, wins: 0, kills: 0, elites: 0, bossKills: {}, bestScore: 0, bestCombo: 0, bestDepth: 0, totalScore: 0, fightS: 0,
    gunsTyped: 0, changesTyped: 0, scrapEarned: 0, objectivesWon: 0, dailyRuns: 0, highestTierWon: -1,
  };
}

/** Depth as one comparable number. */
export const depthOf = (s: Pick<RunSummary, 'actReached' | 'stepReached'>): number => s.actReached * 10 + s.stepReached;

export function addRun(l: LifetimeStats, s: RunSummary): LifetimeStats {
  const bossKills = { ...l.bossKills };
  for (const a of s.bossesKilled) bossKills[a] = (bossKills[a] ?? 0) + 1;
  const changes = s.changesByAct[0] + s.changesByAct[1] + s.changesByAct[2];
  return {
    runs: l.runs + 1, wins: l.wins + (s.won ? 1 : 0), kills: l.kills + s.kills, elites: l.elites + s.elites, bossKills,
    bestScore: Math.max(l.bestScore, s.score), bestCombo: Math.max(l.bestCombo, s.bestCombo), bestDepth: Math.max(l.bestDepth, depthOf(s)),
    totalScore: l.totalScore + s.score, fightS: l.fightS + s.fightS,
    gunsTyped: l.gunsTyped + (s.prompts.length > 0 ? 1 : 0), changesTyped: l.changesTyped + changes,
    scrapEarned: l.scrapEarned + s.scrapEarned, objectivesWon: l.objectivesWon + s.objectivesWon,
    dailyRuns: l.dailyRuns + (s.daily ? 1 : 0), highestTierWon: s.won ? Math.max(l.highestTierWon, s.tier) : l.highestTierWon,
  };
}
