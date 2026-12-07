// The challenge list (achievements): goals to chase across runs, each a
// predicate over one run's summary and the lifetime stats (already including
// that run). Each pays XP once and some unlock a chip, a skin or a title.
// The list is visible from level 1 (hidden ones show as "???" until done) so a
// player always has a named thing to try next run.
//
// Pure data.

import { PERK_BY_ID } from './perks';
import type { LifetimeStats, RunSummary } from './summary';
import type { Unlock } from './xp';

export interface Challenge {
  id: string;
  name: string;
  desc: string;
  /** XP paid once on completion. Intent: 100–200 easy, 250–300 a real feat, 400–500 a long goal. */
  xp: number;
  unlock?: Unlock;
  hidden?: boolean;
  test: (run: RunSummary, life: LifetimeStats) => boolean;
  /** Progress for counters the list shows ("612 / 1000"). */
  progress?: (life: LifetimeStats) => { now: number; goal: number };
}

const NODE_TYPE_COUNT = 6;

export const CHALLENGES: readonly Challenge[] = [
  { id: 'first-clear', name: 'Proof of Concept', desc: 'Clear a room', xp: 50, test: (r) => r.nodesByAct[0] > 0 },
  { id: 'act1', name: 'Out of the Yards', desc: 'Defeat the act I boss', xp: 200,
    unlock: { kind: 'chip', id: 'scholar', label: 'Chip: Scholar' }, test: (r) => r.bossesKilled.includes(1) },
  { id: 'act2', name: 'Lights Out', desc: 'Defeat the act II boss', xp: 300,
    unlock: { kind: 'skin', id: 'gun-ember', label: 'Gun finish: Ember' }, test: (r) => r.bossesKilled.includes(2) },
  { id: 'win', name: 'Heart Stopper', desc: 'Defeat the act III boss', xp: 500,
    unlock: { kind: 'title', id: 'finisher', label: 'Title: Finisher' }, test: (r) => r.won },
  { id: 'no-dash-act1', name: 'Grounded', desc: 'Clear act I without dashing', xp: 250,
    unlock: { kind: 'skin', id: 'arm-stone', label: 'Arm wrap: Stone' }, test: (r) => r.bossesKilled.includes(1) && r.dashesByAct[0] === 0 },
  { id: 'thrown-boss', name: 'Return to Sender', desc: 'Kill a boss with a thrown gun', xp: 300,
    unlock: { kind: 'skin', id: 'gun-boomerang', label: 'Gun finish: Boomerang' }, test: (r) => r.bossKillEmitters.includes('thrown') },
  { id: 'flawless-boss', name: 'Untouchable', desc: 'Kill a boss without losing any health in its room', xp: 300, test: (r) => r.flawlessBosses > 0 },
  { id: 'clutch', name: 'By a Thread', desc: 'Kill a boss with 1 health left', xp: 200, test: (r) => r.bossKillMinPips === 1 },
  { id: 'combo-50', name: 'Chain Gang', desc: 'Reach a 50 kill combo', xp: 200, test: (r) => r.bestCombo >= 50 },
  { id: 'frugal', name: 'Frugal', desc: 'Defeat the act I boss without spending scrap', xp: 200,
    test: (r) => r.bossesKilled.includes(1) && r.scrapSpent === 0 },
  { id: 'hoarder', name: 'Hoarder', desc: 'Hold 300 scrap at once', xp: 150, test: (r) => r.maxScrapHeld >= 300 },
  { id: 'one-prompt', name: 'First Draft', desc: 'Clear act I with no FRAME card', xp: 250,
    unlock: { kind: 'title', id: 'purist', label: 'Title: Purist' }, test: (r) => r.bossesKilled.includes(1) && (r.framesByAct?.[0] ?? 0) === 0 },
  { id: 'wordsmith', name: 'Rewrite', desc: 'Pick 12 changes in one run', xp: 200,
    test: (r) => r.changesByAct[0] + r.changesByAct[1] + r.changesByAct[2] >= 12 },
  { id: 'elite-hunter', name: 'Elite Hunter', desc: 'Kill 10 elites in one run', xp: 200, test: (r) => r.elites >= 10 },
  { id: 'challenger', name: 'Challenger', desc: 'Complete 3 challenge rooms in one run', xp: 200, test: (r) => r.objectivesWon >= 3 },
  { id: 'marksman', name: 'Weak Spots', desc: '40 weak-point kills in one run', xp: 150, test: (r) => r.critKills >= 40 },
  { id: 'blitz', name: 'In and Out', desc: 'Clear a combat room in under 20 s', xp: 150, test: (r) => r.fastestClearS < 20 },
  { id: 'tourist', name: 'Tourist', desc: 'Visit every kind of map node in one run', xp: 150, test: (r) => r.nodeTypes.length >= NODE_TYPE_COUNT },
  { id: 'legend', name: 'Legendary', desc: 'Take a legendary perk', xp: 100,
    test: (r) => Object.keys(r.perks).some((id) => PERK_BY_ID.get(id)?.rarity === 'legendary') },
  { id: 'full-rack', name: 'Full Rack', desc: 'Start a run with 7 or more chip slots filled', xp: 100, test: (r) => r.chipSlotsUsed >= 7 },
  { id: 'daily', name: 'Daily Driver', desc: 'Finish a daily run', xp: 100, test: (r) => r.daily !== null },
  { id: 'kills-1000', name: 'Thousand Cuts', desc: '1000 kills, all runs together', xp: 300,
    test: (_r, l) => l.kills >= 1000, progress: (l) => ({ now: l.kills, goal: 1000 }) },
  { id: 'runs-25', name: 'Regular', desc: 'Play 25 runs', xp: 200, test: (_r, l) => l.runs >= 25, progress: (l) => ({ now: l.runs, goal: 25 }) },
  { id: 'all-bosses', name: 'Full Set', desc: 'Defeat all three bosses (any runs)', xp: 400,
    unlock: { kind: 'skin', id: 'arm-trophy', label: 'Arm wrap: Trophy' },
    test: (_r, l) => ['1', '2', '3'].every((a) => (l.bossKills[a] ?? 0) > 0),
    progress: (l) => ({ now: ['1', '2', '3'].filter((a) => (l.bossKills[a] ?? 0) > 0).length, goal: 3 }) },
  { id: 'tier3', name: 'Pack Leader', desc: 'Win on tier 3 or higher', xp: 500, hidden: true,
    unlock: { kind: 'skin', id: 'gun-alpha', label: 'Gun finish: Alpha' }, test: (r) => r.won && r.tier >= 3 },
  { id: 'tier6', name: 'Glass Ceiling', desc: 'Win on tier 6', xp: 800, hidden: true,
    unlock: { kind: 'title', id: 'glass-pilot', label: 'Title: Glass Pilot' }, test: (r) => r.won && r.tier >= 6 },
];

export const CHALLENGE_BY_ID: ReadonlyMap<string, Challenge> = new Map(CHALLENGES.map((c) => [c.id, c]));

/** Challenges completed by this run that were not done before. */
export function newlyCompleted(run: RunSummary, life: LifetimeStats, done: ReadonlySet<string>): Challenge[] {
  return CHALLENGES.filter((c) => !done.has(c.id) && c.test(run, life));
}
