// The daily run: one seed per calendar date (the caller passes the date
// string, so this never reads a clock), a fixed tier-1 twist set, a daily
// "headline" twist, and a local top-10 board per date.
//
// Pure.

import { hashSeed, makeRng } from './rng';
import type { ModDelta } from './mods';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date in YYYY-MM-DD form. */
export function isDateString(d: string): boolean {
  const m = DATE_RE.exec(d);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const da = Number(m[3]);
  if (mo < 1 || mo > 12 || da < 1) return false;
  const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]!;
  return da <= days;
}

/** The day's seed. Throws on a malformed date (the caller formats it from its clock). */
export function dailySeed(date: string): number {
  if (!isDateString(date)) throw new Error(`not a date: ${date}`);
  return hashSeed('daily', date);
}

/** Headline twists for dailies: one per day, on top of the normal run. Keep them fun, not punishing. */
export const DAILY_TWISTS: readonly { id: string; name: string; blurb: string; mods: ModDelta }[] = [
  { id: 'rich', name: 'Payday', blurb: 'Scrap +50%, prices +25%', mods: { scrapMul: 1.5, priceMul: 1.25 } },
  { id: 'glass', name: 'Glass Cannon', blurb: '+30% all gun stats, −2 max health', mods: { budgetMul: 1.3, maxPips: -2 } },
  { id: 'fast', name: 'Overclocked', blurb: 'You and enemies move 15% faster', mods: { speedMul: 1.15, enemySpeedMul: 1.15 } },
  { id: 'chooser', name: 'Spoiled for Choice', blurb: 'Picks show 4 cards; no rest heals', mods: { draftChoices: 1, restHeal: -2 } },
  { id: 'elites', name: 'Elite Day', blurb: 'More elites, +50% scrap', mods: { eliteChanceAdd: 0.15, scrapMul: 1.5 } },
  { id: 'wordy', name: 'Wordy', blurb: '2 picks after every fight', mods: { picksPerClear: 1 } },
];

/** The daily gun: everyone plays the same typed gun that day (the map seed is the date's too). */
export const DAILY_GUNS: readonly string[] = [
  'shotgun that fires bees', 'bouncing freezing minigun', 'rubber duck cannon', 'crossbow that explodes', 'homing poison pistol',
  'sniper rifle that pierces', 'flamethrower that slows', 'boomerang that burns', 'revolver with ricochet', 'laser beam that shocks',
  'grenade launcher full of glue', 'nail gun that splits', 'pistol that fires cats', 'mortar that rains fire', 'double barrel shotgun that freezes',
  'smg with lifesteal', 'bow with homing arrows', 'railgun that pulls enemies', 'slingshot that fires frogs', 'hand cannon that knocks back',
  'minigun that fires teacups', 'chain lightning wand', 'harpoon gun that drags enemies', 'acid sprayer', 'banana launcher that bounces',
  'katana that throws blades', 'cannon that shoots chickens', 'musket that marks enemies', 'bubble gun that slows', 'trumpet that blasts sound waves',
];

export interface DailySpec { date: string; seed: number; twist: (typeof DAILY_TWISTS)[number]; gun: string }

export function dailySpec(date: string): DailySpec {
  const seed = dailySeed(date);
  const rng = makeRng(seed ^ 0x9e3779b9);
  const twist = DAILY_TWISTS[Math.floor(rng.next() * DAILY_TWISTS.length)]!;
  const gun = DAILY_GUNS[Math.floor(makeRng(seed ^ 0x51ed270b).next() * DAILY_GUNS.length)]!;
  return { date, seed, twist, gun };
}

// ---------------------------------------------------------------- the local board

export interface BoardEntry {
  score: number;
  /** Depth as act × 10 + step (summary.depthOf). */
  depth: number;
  /** Fight seconds (ties go to the faster run). */
  fightS: number;
  /** The gun's name or first prompt, for the board line. */
  gun: string;
  /** Run counter at insert (summary runs): earlier wins remaining ties. */
  order: number;
}

export const BOARD_SIZE = 10;

/** Board order: score, then depth, then the faster run, then the earlier one. */
export function compareEntries(a: BoardEntry, b: BoardEntry): number {
  return b.score - a.score || b.depth - a.depth || a.fightS - b.fightS || a.order - b.order;
}

/** The board with `e` inserted, sorted and cut to BOARD_SIZE; rank is 1-based, or null when it did not make it. */
export function insertScore(board: readonly BoardEntry[], e: BoardEntry): { board: BoardEntry[]; rank: number | null } {
  const next = [...board, e].sort(compareEntries).slice(0, BOARD_SIZE);
  const i = next.indexOf(e);
  return { board: next, rank: i < 0 ? null : i + 1 };
}

/** Days of daily results the save keeps. */
export const DAILY_KEEP_DAYS = 30;

/**
 * Keep only the most recent `keep` dates (string order is date order for YYYY-MM-DD); with
 * `today`, also drop dates more than `keep` days before it (and any after it).
 */
export function pruneBoards(boards: Readonly<Record<string, BoardEntry[]>>, keep = DAILY_KEEP_DAYS, today?: string): Record<string, BoardEntry[]> {
  const now = today && isDateString(today) ? dayNumber(today) : null;
  const dates = Object.keys(boards).filter(isDateString)
    .filter((d) => now === null || (dayNumber(d) <= now && now - dayNumber(d) < keep)).sort().slice(-keep);
  const out: Record<string, BoardEntry[]> = {};
  for (const d of dates) out[d] = [...boards[d]!];
  return out;
}

/** Days since 1970-01-01 for a YYYY-MM-DD date (proleptic Gregorian; no clock involved). */
export function dayNumber(date: string): number {
  const [y0, m, d] = date.split('-').map(Number) as [number, number, number];
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The date before `date` (YYYY-MM-DD). */
export function prevDate(date: string): string {
  if (!isDateString(date)) throw new Error(`not a date: ${date}`);
  let [y, m, d] = date.split('-').map(Number) as [number, number, number];
  d--;
  if (d < 1) {
    m--;
    if (m < 1) { m = 12; y--; }
    d = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** One line of the Daily tab's board. */
export interface DailyLine {
  rank: number; score: number;
  /** "4:05" of fighting. */
  time: string;
  /** Act reached (1–3) and the depth (act × 10 + step, summary.depthOf). */
  act: number; depth: number;
  gun: string;
}
export interface DailyBest extends DailyLine { date: string }

/** The Daily tab's data: today's attempts ranked, the personal best of the kept days, and yesterday's best as targets. */
export interface DailyBoardView {
  date: string;
  today: DailyLine[];
  /** Best result over the kept days (today included), or null. */
  personalBest: DailyBest | null;
  /** Yesterday's best, or null. */
  yesterdayBest: DailyBest | null;
  /** Days with a result in the kept window. */
  daysPlayed: number;
  /** The next score to beat today: yesterday's best or the personal best above today's best, or null when today leads both. */
  target: { label: string; score: number } | null;
}

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const line = (e: BoardEntry, rank: number): DailyLine => ({
  rank, score: e.score, time: clock(e.fightS), act: Math.max(1, Math.floor(e.depth / 10)), depth: e.depth, gun: e.gun,
});

export function dailyBoard(boards: Readonly<Record<string, BoardEntry[]>>, today: string): DailyBoardView {
  const kept = pruneBoards(boards, DAILY_KEEP_DAYS, today);
  const todays = [...(kept[today] ?? [])].sort(compareEntries);
  const bestOf = (date: string): DailyBest | null => {
    const e = [...(kept[date] ?? [])].sort(compareEntries)[0];
    return e ? { ...line(e, 1), date } : null;
  };
  let personalBest: DailyBest | null = null;
  for (const d of Object.keys(kept)) {
    const b = bestOf(d);
    if (b && (!personalBest || b.score > personalBest.score)) personalBest = b;
  }
  const yesterdayBest = bestOf(prevDate(today));
  const mine = todays[0]?.score ?? 0;
  const targets = [
    ...(yesterdayBest ? [{ label: 'Yesterday\'s best', score: yesterdayBest.score }] : []),
    ...(personalBest && personalBest.date !== today ? [{ label: 'Personal best', score: personalBest.score }] : []),
  ].filter((t) => t.score > mine).sort((a, b) => a.score - b.score);
  return {
    date: today, today: todays.map((e, i) => line(e, i + 1)), personalBest, yesterdayBest,
    daysPlayed: Object.values(kept).filter((l) => l.length > 0).length, target: targets[0] ?? null,
  };
}

/** The Daily tab's empty line: today has no run yet (terse caps, no counts of nothing). */
export const DAILY_EMPTY = 'NO RUN TODAY · PLAY DAILY';

/**
 * The Daily tab's footer, terse caps: the score to beat, the best and yesterday's, and the days played (only once
 * there is one: never "0 DAYS"). Empty when there is nothing to say (a first visit says DAILY_EMPTY above it).
 */
export function dailyMetaLine(v: DailyBoardView): string {
  const meta: string[] = [];
  if (v.target) meta.push(`TO BEAT ${v.target.score}`);
  if (v.personalBest) meta.push(`BEST ${v.personalBest.score}`);
  if (v.yesterdayBest) meta.push(`YESTERDAY ${v.yesterdayBest.score}`);
  if (v.daysPlayed > 0) meta.push(`${v.daysPlayed} DAY${v.daysPlayed === 1 ? '' : 'S'} PLAYED`);
  return meta.join(' · ');
}
