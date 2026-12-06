// The visible power budget: where a gun's power went, word by word, and what an edit traded.
//
//   priceItems   turns each typed span's marginal cost (cost of the gun with it − cost without it,
//                both before fitting) into a line item of a fixed budget: the fit scales the whole gun
//                to the budget, so every costly word takes its slice and leaves the base gun (the weapon
//                noun's damage) the rest; a drawback's negative marginal refunds budget to it.
//   statDiff     the before → after numbers an edit changed (damage, rate, magazine, reload, charge,
//                and any effect's power), with which way each moved.
// Pure and deterministic: no DOM, no clock.

import { EFFECTS } from '../recipe/parts';
import { SUMMON_KINDS, normalize, type EffectKind, type Recipe } from '../recipe/schema';
import { signedCost } from './budget';

/**
 * What a flight is worth to the player, per shot. cost() prices a flight by what the test range measures of
 * it afterwards (homing is cheap there: calibration sees its extra hits and takes them back in damage); the
 * ledger shows the player what they asked for, so a homing shot is an extra, not a discount.
 */
export const FLIGHT_VALUE: Readonly<Record<string, number>> = {
  homing: 1.4, bouncing: 1.1, orbiting: 1.1, boomerang: 1.15, piercing: 1.25, sticky: 1.05, phasing: 1.1, accelerating: 1.05, airdrop: 1, sliding: 1.15,
};

/**
 * What a companion summoned at the start of each room is worth to the player, per point of its effect cost
 * × power. cost() prices a room-start rule by how often it fires (almost never); the companion fights the
 * whole room, so the ledger shows it as the real share of the gun it is.
 */
export const COMPANION_VALUE = 0.6;

/** The ledger's price of a gun: cost() as if its shots flew straight, times what its flights are worth, plus its companions. */
export function ledgerCost(r: Recipe): number {
  const n = normalize(r);
  let pets = 0;
  for (const x of n.rules) if (x.trigger === 'onRoomStart' && SUMMON_KINDS.includes(x.effect.kind)) pets += (EFFECTS[x.effect.kind]?.cost ?? 0) * x.effect.power * COMPANION_VALUE;
  const flights = n.projectile.flight.filter((f) => f !== 'straight');
  if (flights.length === 0) return signedCost(n) + pets;
  const straight = signedCost({ ...n, projectile: { ...n.projectile, flight: ['straight'] } });
  let v = 1;
  for (const f of new Set(flights)) v *= FLIGHT_VALUE[f] ?? 1;
  return (straight >= 0 ? straight * v : straight) + pets;
}
const cost = ledgerCost;

/** How a line item is drawn: damage, handling (rate, magazine, reload, range), effects, utility, drawbacks. */
export type BudgetKind = 'damage' | 'handling' | 'effect' | 'utility' | 'drawback' | 'look';

export interface BudgetItem {
  /** The player's own words ("big magazine"), or the base gun's ("pistol"). */
  words: string;
  /** What they became ("magazine 12 → 24", "homing shots", "the base gun's damage"). */
  became: string;
  /** Budget points, signed: a drawback refunds (negative). Integers; the items sum to `spent`. */
  cost: number;
  /** |cost| / total (0-1). */
  share: number;
  kind: BudgetKind;
  /** The base gun: what the budget left after every other item (its damage pays for them). */
  base?: boolean;
  /** The reader guessed at these words (readback 'guess'): `became` is its guess. */
  guess?: boolean;
}

export interface Budget {
  total: number;
  /** Sum of the items' costs: never above total. */
  spent: number;
  items: BudgetItem[];
}

/** The default budget of a gun (room 1, budget.budgetForRoom). Display points: a gun is 100. */
export const BUDGET_TOTAL = 100;
/** The base gun always keeps at least this share of a gun's power: words cannot price it to nothing. */
export const BASE_MIN_SHARE = 0.15;

/** A typed span, its reading with and without it, as readback measured them. */
export interface PricedSpan { words: string; became: string; full: Recipe; without: Recipe }

const PLAY = (r: Recipe) => JSON.stringify([r.emitter, r.projectile, r.rules]);

/** What a span changed, for its colour: damage, handling, effects, utility; look-only words are free. */
export function kindOf(without: Recipe, full: Recipe): BudgetKind {
  if (PLAY(without) === PLAY(full)) return 'look';
  const kinds = (r: Recipe) => new Map(r.rules.map((x) => [x.effect.kind, x.effect.power] as const));
  const a = kinds(without);
  const b = kinds(full);
  const added: EffectKind[] = [...b.keys()].filter((k) => !a.has(k) || a.get(k) !== b.get(k));
  if (added.length > 0) return added.every((k) => EFFECTS[k]?.utility) ? 'utility' : 'effect';
  const fa = new Set(without.projectile.flight);
  if (full.projectile.flight.some((f) => !fa.has(f))) return 'effect';
  const e0 = without.emitter;
  const e1 = full.emitter;
  if ((e0.aimAssist ?? 0) !== (e1.aimAssist ?? 0) || (e0.zoom ?? 1) !== (e1.zoom ?? 1) || (e0.critBonus ?? 0) !== (e1.critBonus ?? 0)
    || (e0.hands ?? 1) !== (e1.hands ?? 1) || (e0.rear ?? 0) !== (e1.rear ?? 0) || (e0.lunge ?? 0) !== (e1.lunge ?? 0)) return 'utility';
  const p0 = without.projectile;
  const p1 = full.projectile;
  if (p0.damage !== p1.damage || p0.size !== p1.size || e0.count !== e1.count || e0.kind !== e1.kind) return 'damage';
  return 'handling';
}

/** What the rules `full` has and `without` does not (by trigger and effect) cost on `full`. */
function addedRulesCost(without: Recipe, full: Recipe): number {
  const had = new Set(without.rules.map((x) => `${x.trigger}:${x.effect.kind}`));
  const kept = full.rules.filter((x) => had.has(`${x.trigger}:${x.effect.kind}`));
  if (kept.length === full.rules.length) return 0;
  return Math.max(0, cost(full) - cost({ ...full, rules: kept }));
}

/** Integers that sum to `sum`, each near its share of `xs` (largest remainder). */
function roundTo(xs: number[], sum: number): number[] {
  const floors = xs.map((x) => Math.floor(x));
  let left = sum - floors.reduce((a, b) => a + b, 0);
  const order = xs.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const out = [...floors];
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k]![1]]! += 1;
  for (let k = order.length - 1; left < 0 && k >= 0; k--, left++) out[order[k]![1]]! -= 1;
  return out;
}

/**
 * The budget of a gun read from `spans` (each typed span, priced by cost(full) − cost(without)) on
 * `base` words (the weapon noun, or the gun so far in an edit). The gun is fitted to `total`, so the
 * items are its marginals scaled by total / cost(full gun): more costly words make each slice, and
 * the base gun's, smaller; a drawback's refund goes to the base gun. The base item takes what is left
 * (never under BASE_MIN_SHARE of the positive items' sum). spent == total unless nothing costs anything.
 */
export function priceItems(gun: Recipe, base: { words: string; became: string }, spans: readonly PricedSpan[], total = BUDGET_TOTAL): Budget {
  const G = Math.max(0, cost(normalize(gun)));
  const raw = spans.map((s) => {
    const kind = kindOf(normalize(s.without), normalize(s.full));
    let m = kind === 'look' ? 0 : cost(normalize(s.full)) - cost(normalize(s.without));
    // A word that adds an effect is never a refund (a guessed word read without it can turn into a dearer guess),
    // and costs at least what its new rules cost on the gun: a companion that replaces the base gun's
    // damage ("a pet dog") is still what the power went to.
    if (kind === 'effect' || kind === 'utility') m = Math.max(m, 0, addedRulesCost(normalize(s.without), normalize(s.full)));
    return { s, kind: m < -1e-6 ? 'drawback' as const : kind, m: Math.abs(m) < 1e-6 ? 0 : m };
  });
  let pos = raw.filter((x) => x.m > 0).reduce((a, x) => a + x.m, 0);
  const refund = -raw.filter((x) => x.m < 0).reduce((a, x) => a + x.m, 0);
  // The base gun's own price: what the gun costs with every refund given back and every costly word taken off.
  let baseRaw = Math.max(0, G + refund - pos);
  // It keeps at least BASE_MIN_SHARE of what is paid for: overlapping words are scaled down together.
  let scale = 1;
  if (pos > 0 && baseRaw < (BASE_MIN_SHARE / (1 - BASE_MIN_SHARE)) * pos) {
    const want = Math.max(baseRaw, (G + refund) * BASE_MIN_SHARE);
    scale = Math.max(0, (G + refund - want) / pos);
    if (G + refund <= 0) { scale = (1 - BASE_MIN_SHARE); }
    pos *= scale;
    baseRaw = Math.max(want, (BASE_MIN_SHARE / (1 - BASE_MIN_SHARE)) * pos);
  }
  const P = baseRaw + pos;
  const k = P > 0 ? total / P : 0;
  // Positive slices share the whole budget; each refund is paid back into the base gun's slice.
  const vals = raw.map((x) => (x.m > 0 ? x.m * scale : x.m) * k);
  const baseVal = P > 0 ? total - vals.reduce((a, b) => a + b, 0) : total;
  const ints = roundTo([baseVal, ...vals], total);
  const items: BudgetItem[] = [{ words: base.words, became: base.became, cost: ints[0]!, share: 0, kind: 'damage', base: true }];
  raw.forEach((x, i) => items.push({ words: x.s.words, became: x.s.became, cost: ints[i + 1]!, share: 0, kind: x.kind }));
  const spent = items.reduce((a, it) => a + it.cost, 0);
  for (const it of items) it.share = Math.min(1, Math.abs(it.cost) / total);
  return { total, spent: Math.min(total, spent), items };
}

/**
 * The budget of a gun after an edit: `edit` prices the change against "your gun before this change" (its base
 * item); that slice is handed back to the rows of `prev` (the gun before, as it was priced), scaled to fit, so
 * every costly word the player has typed keeps its own row ("shotgun (base)", "huge", "infinite ammo", then the
 * edit's own words). Rows with the same words are summed. Without `prev` the edit's budget is returned as it is.
 */
export function composeBudget(prevIn: Budget | null | undefined, edit: Budget, replaced: readonly string[] = []): Budget {
  const baseAt = edit.items.findIndex((it) => it.base);
  const prev = prevIn ? withoutReplaced(prevIn, replaced) : prevIn;
  if (!prev || prev.items.length === 0 || baseAt < 0) return edit;
  const slice = edit.items[baseAt]!.cost;
  const pTotal = prev.items.reduce((a, it) => a + it.cost, 0);
  const ints = pTotal !== 0 ? roundTo(prev.items.map((it) => (it.cost * slice) / pTotal), slice) : prev.items.map(() => 0);
  const rows: BudgetItem[] = prev.items.map((it, i) => ({ ...it, cost: ints[i]! }));
  if (pTotal === 0 && rows.length > 0) rows[0]!.cost = slice;
  for (const it of edit.items) {
    if (it.base) continue;
    const same = rows.find((r) => !r.base && r.words.toLowerCase() === it.words.toLowerCase());
    if (same) { same.cost += it.cost; same.became = it.became; } else rows.push({ ...it });
  }
  const total = edit.total;
  for (const it of rows) it.share = Math.min(1, Math.abs(it.cost) / total);
  return { total, spent: Math.min(total, rows.reduce((a, it) => a + it.cost, 0)), items: rows };
}

/** A word's stem for matching an idea to the words that bought it ("bees" ~ "bee", "explosions" ~ "explosive"). */
const stem = (w: string): string => w.toLowerCase().replace(/[^a-z]/g, '').replace(/ing$/, '').replace(/s$/, '').slice(0, 4);

/** The row's words name one of `ideas` (what an edit replaced: "revolver", "bees", "homing"). */
export function rowNames(words: string, ideas: readonly string[]): boolean {
  const ws = words.split(/[\s-]+/).map(stem).filter((w) => w.length >= 3);
  return ideas.some((idea) => idea.split(/[\s-]+/).map(stem).filter((w) => w.length >= 3).some((x) => ws.includes(x)));
}

/**
 * `b` without the rows of ideas an edit replaced (interpret()'s `replaced`): their cost is not shown as a
 * stale row; composeBudget hands it to the rows that are left. A base row that went is
 * renamed "the gun before"; when every row went the edit's own base row stands for the gun before.
 */
export function withoutReplaced(b: Budget, replaced: readonly string[]): Budget {
  if (replaced.length === 0) return b;
  const items = b.items.filter((it) => !rowNames(it.words, replaced));
  if (items.length === b.items.length) return b;
  // The base gun went ("make it a crossbow" on a revolver): what the rest of the gun before kept is its
  // plain base, not the old weapon's name.
  const oldBase = b.items.find((it) => it.base);
  if (items.length > 0 && oldBase && !items.some((it) => it.base)) {
    items.unshift({ ...oldBase, words: 'the gun before', became: 'what your gun kept from before this change' });
  }
  return { total: b.total, spent: Math.min(b.total, items.reduce((a, it) => a + it.cost, 0)), items };
}

/** The budget at another total (a later act's bigger budget): every item scaled, still summing to it. */
export function rescale(b: Budget, total: number): Budget {
  if (b.total <= 0 || total === b.total) return b;
  const ints = roundTo(b.items.map((it) => (it.cost * total) / b.total), Math.round((b.spent * total) / b.total));
  const items = b.items.map((it, i) => ({ ...it, cost: ints[i]!, share: Math.min(1, Math.abs(ints[i]!) / total) }));
  return { total, spent: Math.min(total, items.reduce((a, it) => a + it.cost, 0)), items };
}

// ---------------------------------------------------------------- before → after

export interface StatLine {
  label: string; from: string; to: string;
  /** Which way the number moved. */
  dir: 'up' | 'down';
  /** The move makes the gun stronger (more damage, faster reload): ▲ green; else ▼. */
  better: boolean;
}

const num = (x: number): string => (Math.abs(x) >= 10 ? x.toFixed(0) : Math.abs(x - Math.round(x)) < 0.05 ? x.toFixed(0) : x.toFixed(1));
const near = (a: number, b: number, rel = 0.03): boolean => Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-9) + 1e-9;

/**
 * The numbers an edit changed, before → after: damage (per shot, with the pellet count), fire rate,
 * magazine, reload, charge, range, and the power of every effect both guns have; effects gained or lost.
 * Moves under 3% are left out.
 */
export function statDiff(beforeIn: Recipe, afterIn: Recipe): StatLine[] {
  const a = normalize(beforeIn);
  const b = normalize(afterIn);
  const out: StatLine[] = [];
  const add = (label: string, x: number, y: number, higherIsBetter: boolean, unit = ''): void => {
    if (near(x, y)) return;
    if (num(x) === num(y)) return;
    out.push({ label, from: `${num(x)}${unit}`, to: `${num(y)}${unit}`, dir: y > x ? 'up' : 'down', better: (y > x) === higherIsBetter });
  };
  add('damage', a.projectile.damage, b.projectile.damage, true);
  if (a.emitter.count !== b.emitter.count) add('shots', a.emitter.count, b.emitter.count, true);
  add('rate', a.emitter.rate, b.emitter.rate, true, '/s');
  if (a.emitter.kind !== 'melee' && b.emitter.kind !== 'melee') {
    add('mag', a.emitter.magazine, b.emitter.magazine, true);
    add('reload', a.emitter.reloadS, b.emitter.reloadS, false, 's');
  }
  if (a.emitter.kind === 'charge' || b.emitter.kind === 'charge') add('charge', a.emitter.kind === 'charge' ? a.emitter.chargeS : 0, b.emitter.kind === 'charge' ? b.emitter.chargeS : 0, false, 's');
  add('range', a.projectile.speed * a.projectile.lifeS, b.projectile.speed * b.projectile.lifeS, true, 'm');
  add('spread', a.emitter.spreadDeg, b.emitter.spreadDeg, false, '°');
  const power = (r: Recipe) => {
    const m = new Map<EffectKind, number>();
    for (const x of r.rules) m.set(x.effect.kind, Math.max(m.get(x.effect.kind) ?? 0, x.effect.power));
    return m;
  };
  const pa = power(a);
  const pb = power(b);
  for (const [k, v] of pb) {
    if (pa.has(k)) add(k, pa.get(k)! * 100, v * 100, true, '%');
    else out.push({ label: k, from: '—', to: 'new', dir: 'up', better: true });
  }
  for (const k of pa.keys()) if (!pb.has(k)) out.push({ label: k, from: 'had', to: 'gone', dir: 'down', better: false });
  // A flight gained ("homing") is something the edit bought, so a stat it lowered gets its pay-for line.
  for (const f of b.projectile.flight) if (f !== 'straight' && !a.projectile.flight.includes(f)) out.push({ label: f, from: '—', to: 'new', dir: 'up', better: true });
  return out;
}

/** The most lowered stats a pay-for line names (each one an edit lowered is named, up to this). */
export const TRADE_MAX = 4;

/**
 * The line that says what paid for an edit: every stat that went down ("damage 18 → 12, explode 70% → 40%
 * to pay for homing"). No stat drops silently: with nothing named as gained it pays for "the change".
 * Empty only when nothing went down.
 */
export function tradeLine(diff: readonly StatLine[]): string {
  const paid = diff.filter((d) => !d.better && d.to !== 'gone');
  if (paid.length === 0) return '';
  const got = diff.filter((d) => d.better);
  const what = got.length > 0 ? got.map((d) => d.label).slice(0, 2).join(' + ') : 'the change';
  return `${paid.slice(0, TRADE_MAX).map((d) => `${d.label} ${d.from} → ${d.to}`).join(', ')} to pay for ${what}`;
}
