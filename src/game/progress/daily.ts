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
  { id: 'glass', name: 'Glass Cannon', blurb: 'Gun budget +30%, −2 max pips', mods: { budgetMul: 1.3, maxPips: -2 } },
  { id: 'fast', name: 'Overclocked', blurb: 'You and enemies move 15% faster', mods: { speedMul: 1.15, enemySpeedMul: 1.15 } },
  { id: 'chooser', name: 'Spoiled for Choice', blurb: 'Drafts show 4 perks; no rest heals', mods: { draftChoices: 1, restHeal: -2 } },
  { id: 'elites', name: 'Elite Day', blurb: 'More elites; each pays more (+50% scrap)', mods: { eliteChanceAdd: 0.15, scrapMul: 1.5 } },
  { id: 'wordy', name: 'Wordy', blurb: 'Two gun changes after every room', mods: { extraChanges: 1 } },
];

export interface DailySpec { date: string; seed: number; twist: (typeof DAILY_TWISTS)[number] }

export function dailySpec(date: string): DailySpec {
  const seed = dailySeed(date);
  const twist = DAILY_TWISTS[Math.floor(makeRng(seed ^ 0x9e3779b9).next() * DAILY_TWISTS.length)]!;
  return { date, seed, twist };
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

/** Keep only the most recent `keep` dates (string order is date order for YYYY-MM-DD). */
export function pruneBoards(boards: Readonly<Record<string, BoardEntry[]>>, keep = 14): Record<string, BoardEntry[]> {
  const dates = Object.keys(boards).filter(isDateString).sort().slice(-keep);
  const out: Record<string, BoardEntry[]> = {};
  for (const d of dates) out[d] = [...boards[d]!];
  return out;
}
