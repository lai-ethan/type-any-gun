// What a typed change did to the gun, said as a stat sheet: "DAMAGE 12 → 15", "FIRE RATE 4 → 3/s", "+ BURN",
// "− BOUNCE". Read from the guns as equipped before and after (balance/ledger statDiff), never from budget
// points: the player sees stats, not the budget's maths. Pure.

import type { StatLine } from '../balance/ledger';
import { sustainedDps } from '../balance/budget';
import type { Recipe } from '../recipe/schema';

/** One stat line, as statDiff gives it (or a flight lost, from lostFlights). */
export type DiffLine = Pick<StatLine, 'label' | 'from' | 'to' | 'better'>;

/** The most rows a change shows. */
export const CHANGE_ROWS_MAX = 5;

const STAT_NAME: Readonly<Record<string, string>> = {
  dps: 'DAMAGE/S', damage: 'DAMAGE', shots: 'SHOTS', rate: 'FIRE RATE', mag: 'AMMO', reload: 'RELOAD', charge: 'CHARGE', range: 'RANGE', spread: 'SPREAD',
  bouncing: 'BOUNCE', piercing: 'PIERCE', phasing: 'THROUGH WALLS', airdrop: 'FROM SKY', slowTime: 'SLOW TIME', leech: 'LIFESTEAL',
};

/** A stat or effect's display name: "rate" → "FIRE RATE", "slowEnemies" → "SLOW ENEMIES". */
export function statName(label: string): string {
  return STAT_NAME[label] ?? label.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
}

/** Flights the gun had before and lost (statDiff names only the ones gained). */
export function lostFlights(before: Recipe, after: Recipe): DiffLine[] {
  return before.projectile.flight.filter((f) => f !== 'straight' && !after.projectile.flight.includes(f))
    .map((f) => ({ label: f, from: 'had', to: 'gone', better: false }));
}

const numOf = (s: string): number => Number(s.replace(/[^\d.]/g, ''));

/**
 * When the shot's damage went down but the damage a second did not (a faster gun, a flamethrower for a
 * revolver), the per-shot row reads as a nerf: it is folded under a DAMAGE/S row that comes first. Lines as
 * they were otherwise.
 */
export function withDps<T extends DiffLine>(before: Recipe, after: Recipe, lines: readonly T[]): (T | DiffLine)[] {
  const dmg = lines.find((d) => d.label === 'damage');
  if (!dmg || dmg.better) return [...lines];
  const a = sustainedDps(before);
  const b = sustainedDps(after);
  if (!(b >= a * 0.999) || !(a > 0)) return [...lines];
  const n = (x: number) => String(Math.round(x));
  const row: DiffLine = { label: 'dps', from: n(a), to: n(b), better: true };
  return [row, ...lines.filter((d) => d !== dmg)];
}

/** How big a change is, for ordering: the damage a second first, a thing gained or lost next, then the biggest ratio. */
function size(d: DiffLine): number {
  if (d.label === 'dps') return Number.MAX_VALUE;
  if (d.to === 'new' || d.to === 'gone') return Infinity;
  const a = numOf(d.from), b = numOf(d.to);
  if (!(a > 0) || !(b > 0)) return 1e6;
  return Math.abs(Math.log(b / a));
}

/** One row: "DAMAGE 12 → 15", "+ BURN", "− BOUNCE". */
export function changeRow(d: DiffLine): string {
  if (d.to === 'new') return `+ ${statName(d.label)}`;
  if (d.to === 'gone') return `− ${statName(d.label)}`;
  return `${statName(d.label)} ${d.from} → ${d.to}`;
}

/** At most `max` rows, biggest changes first (gains and losses of a thing lead). */
export function changeRows(diff: readonly DiffLine[], max = CHANGE_ROWS_MAX): { text: string; better: boolean }[] {
  return diff.map((d, i) => ({ d, i })).sort((x, y) => size(y.d) - size(x.d) || x.i - y.i).slice(0, max)
    .map(({ d }) => ({ text: changeRow(d), better: d.better }));
}

/**
 * What paid for a change, only when something really was paid and the rows do not already say it:
 * "PAID · DAMAGE 18 → 12" (up to three stats that went down, joined by dots). `shown` are the labels the
 * change rows already list (changeRows). Empty when nothing was paid, or every paid stat is in the rows.
 */
export function payLine(diff: readonly DiffLine[], shown: readonly string[] = []): string {
  const paid = diff.filter((d) => !d.better && d.to !== 'gone' && !shown.includes(d.label));
  if (paid.length === 0) return '';
  return `PAID · ${paid.slice(0, 3).map(changeRow).join(' · ')}`;
}

/** The labels the change rows show for `diff` (changeRows' pick, in its order). */
export function shownLabels(diff: readonly DiffLine[], max = CHANGE_ROWS_MAX): string[] {
  return diff.map((d, i) => ({ d, i })).sort((x, y) => size(y.d) - size(x.d) || x.i - y.i).slice(0, max).map(({ d }) => d.label);
}

/** How much the gun's words can still take before they weaken it: the base gun's share of its power, as a word. */
export type RoomLeft = 'LOTS' | 'SOME' | 'LOW';
export function roomLeft(items: readonly { cost: number; base?: boolean }[]): RoomLeft {
  const pos = items.reduce((a, it) => a + Math.max(0, it.cost), 0);
  if (pos <= 0) return 'LOTS';
  const base = items.filter((it) => it.base).reduce((a, it) => a + Math.max(0, it.cost), 0) / pos;
  return base >= 0.6 ? 'LOTS' : base >= 0.3 ? 'SOME' : 'LOW';
}
