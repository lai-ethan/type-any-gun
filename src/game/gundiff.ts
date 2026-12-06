// What a typed change did to the gun, said as a stat sheet: "DAMAGE 12 → 15", "FIRE RATE 4 → 3/s", "+ BURN",
// "− BOUNCE". Read from the guns as equipped before and after (balance/ledger statDiff), never from budget
// points: the player sees stats, not the budget's maths. Pure.

import type { StatLine } from '../balance/ledger';
import type { Recipe } from '../recipe/schema';

/** One stat line, as statDiff gives it (or a flight lost, from lostFlights). */
export type DiffLine = Pick<StatLine, 'label' | 'from' | 'to' | 'better'>;

/** The most rows a change shows. */
export const CHANGE_ROWS_MAX = 5;

const STAT_NAME: Readonly<Record<string, string>> = {
  damage: 'DAMAGE', shots: 'SHOTS', rate: 'FIRE RATE', mag: 'AMMO', reload: 'RELOAD', charge: 'CHARGE', range: 'RANGE', spread: 'SPREAD',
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

/** How big a change is, for ordering: a thing gained or lost first, then the biggest ratio. */
function size(d: DiffLine): number {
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

/** What paid for a change: "DAMAGE 18 → 12 FOR HOMING" (every stat that went down, up to three, joined by dots). Empty when nothing did. */
export function payLine(diff: readonly DiffLine[]): string {
  const paid = diff.filter((d) => !d.better && d.to !== 'gone');
  if (paid.length === 0) return '';
  const got = diff.filter((d) => d.better).map((d) => statName(d.label)).slice(0, 2);
  return `${paid.slice(0, 3).map(changeRow).join(' · ')}${got.length ? ` FOR ${got.join(' + ')}` : ''}`;
}

/** How much the gun's words can still take before they weaken it: the base gun's share of its power, as a word. */
export type RoomLeft = 'LOTS' | 'SOME' | 'LOW';
export function roomLeft(items: readonly { cost: number; base?: boolean }[]): RoomLeft {
  const pos = items.reduce((a, it) => a + Math.max(0, it.cost), 0);
  if (pos <= 0) return 'LOTS';
  const base = items.filter((it) => it.base).reduce((a, it) => a + Math.max(0, it.cost), 0) / pos;
  return base >= 0.6 ? 'LOTS' : base >= 0.3 ? 'SOME' : 'LOW';
}
