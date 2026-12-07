// Tables of how an imperfect player (bot.ts DECENT_SKILL) fares with plain starting guns:
// the first three rooms of act I, each act's rooms, and the bosses. Shared by the fairness
// test and by anyone who wants the full table (FAIRNESS_REPORT=1 prints it).

import { DECENT_SKILL, NOVICE_SKILL, playRun, type BotResult, type RoomLog, type Skill } from './bot';

/** Plain guns a new player types first: each must be able to get through act I's opening rooms. */
export const PLAIN_GUNS: readonly string[] = ['pistol', 'pump shotgun', 'bolt action sniper', 'katana', 'pistol with a shield'];

export interface Row {
  gun: string;
  runs: number;
  /** Runs that got through act I's first three map steps (rooms 1-3) alive. */
  firstThree: number;
  /** Mean health lost per room in act I's first three rooms (rooms fought). */
  lostFirstThree: number;
  /** Seconds to clear, mean over act I's first three rooms cleared. */
  secsFirstThree: number;
  /** Per act (1..3): runs that cleared the act (its boss), rooms fought, mean health lost a room, mean seconds a cleared room. */
  acts: { cleared: number; reached: number; rooms: number; lost: number; secs: number }[];
  /** Bosses fought / killed, mean health lost a boss fight. */
  bossFought: number; bossKilled: number; bossLost: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function tabulate(gun: string, rs: readonly BotResult[]): Row {
  const firstThreeOf = (r: BotResult): RoomLog[] => r.rooms.filter((l) => l.act === 1 && l.step <= 2);
  const f3 = rs.map(firstThreeOf);
  const acts = [1, 2, 3].map((a) => {
    const ls = rs.flatMap((r) => r.rooms.filter((l) => l.act === a && l.kind !== 'boss'));
    return {
      cleared: rs.filter((r) => r.bosses.includes(a)).length,
      reached: rs.filter((r) => r.rooms.some((l) => l.act === a)).length,
      rooms: ls.length,
      lost: mean(ls.map((l) => l.pipsLost)),
      secs: mean(ls.filter((l) => l.cleared).map((l) => l.seconds)),
    };
  });
  const bosses = rs.flatMap((r) => r.rooms.filter((l) => l.kind === 'boss'));
  return {
    gun, runs: rs.length,
    // Act I's map steps 0-2 survived: the run went on to a later step (or act), whatever nodes it took on the way.
    firstThree: rs.filter((r) => r.won || r.rooms.some((l) => l.act > 1 || l.step >= 3)).length,
    lostFirstThree: mean(f3.flat().map((l) => l.pipsLost)),
    secsFirstThree: mean(f3.flat().filter((l) => l.cleared).map((l) => l.seconds)),
    acts,
    bossFought: bosses.length, bossKilled: bosses.filter((l) => l.cleared).length, bossLost: mean(bosses.map((l) => l.pipsLost)),
  };
}

/** The 14 start guns the balance tables are measured over. */
export const TABLE_GUNS: readonly string[] = ['pistol', 'revolver', 'smg', 'assault rifle', 'pump shotgun', 'bolt action sniper', 'rocket launcher',
  'minigun', 'bow', 'crossbow', 'laser beam', 'katana', 'shotgun that fires bees', 'pistol with a shield'];

async function runsWith(skill: Skill, gun: string, seeds: readonly number[], stopAfterRooms?: number): Promise<BotResult[]> {
  const out: BotResult[] = [];
  for (const seed of seeds) out.push(await playRun(gun, seed, { maxSimS: 40 * 60, skill, ...(stopAfterRooms ? { stopAfterRooms } : {}) }));
  return out;
}

/** Runs by the decent-but-imperfect bot (DECENT_SKILL). */
export function imperfectRuns(gun: string, seeds: readonly number[], stopAfterRooms?: number): Promise<BotResult[]> {
  return runsWith(DECENT_SKILL, gun, seeds, stopAfterRooms);
}

/** Runs by the first-time player (NOVICE_SKILL: slow hands, strafes only, rarely dashes). */
export function noviceRuns(gun: string, seeds: readonly number[], stopAfterRooms?: number): Promise<BotResult[]> {
  return runsWith(NOVICE_SKILL, gun, seeds, stopAfterRooms);
}

/** A novice's act I milestones over runs: rooms 1-2 survived, act I boss reached, act I boss beaten, whole runs won. */
export function noviceMilestones(rs: readonly BotResult[]): { firstTwo: number; bossReached: number; bossBeaten: number; won: number; runs: number } {
  return {
    runs: rs.length,
    firstTwo: rs.filter((r) => r.won || r.rooms.some((l) => l.act > 1 || l.step >= 2)).length,
    bossReached: rs.filter((r) => r.rooms.some((l) => l.act > 1 || (l.act === 1 && l.kind === 'boss'))).length,
    bossBeaten: rs.filter((r) => r.bosses.includes(1)).length,
    won: rs.filter((r) => r.won).length,
  };
}

export function formatRows(rows: readonly Row[]): string {
  const f = (x: number, d = 1) => x.toFixed(d);
  const lines = ['gun | I r1-3 clear | lost/room r1-3 | s/room r1-3 | act I: reached cleared lost/room s/room | act II | act III | bosses killed/fought lost/fight'];
  for (const r of rows) {
    const a = r.acts.map((x) => `${x.reached}/${x.cleared} ${f(x.lost, 2)} ${f(x.secs, 0)}s`).join(' | ');
    lines.push(`${r.gun} | ${r.firstThree}/${r.runs} | ${f(r.lostFirstThree, 2)} | ${f(r.secsFirstThree, 0)} | ${a} | ${r.bossKilled}/${r.bossFought} ${f(r.bossLost, 2)}`);
  }
  return lines.join('\n');
}
