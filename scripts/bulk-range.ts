// Bulk test range: how well does cost() predict what a gun really does?
//
//   npx tsx scripts/bulk-range.ts [count=2000] [seed=1] [budget=100] [--json=path] [--calibrate]
//
// Builds `count` guns by sampling LEXICON phrase combinations (with an
// archetype most of the time, and sometimes a "that shoots smaller X" clause)
// through matchRecipe, fits each to the budget with fitToBudget alone, fires it
// on the test range and prints the distribution of measure().dps / targetDps,
// then the 20 worst outliers with their rules. Sampling uses the sim's seeded
// RNG, so a run is repeatable. Used to tune EFFECTS[*].cost, TRIGGERS[*].freq
// and the cost formula: the goal is 90% of guns within ±40% before calibration.
// --calibrate also runs calibrate() on every gun and prints how many end within ±25%
// of rangeTargetDps, and the magazine, reload and charge distributions of the result.

import { cost, fitToBudget } from '../src/balance/budget';
import { calibrate, measure, rangeTargetDps, targetDps } from '../src/balance/range';
import { ARCHETYPES, LEXICON, type LexiconEntry } from '../src/interpret/lexicon';
import { matchRecipe } from '../src/interpret/matcher';
import type { Recipe } from '../src/recipe/schema';
import { makeRng, type Rng } from '../src/sim/rng';

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const positional = args.filter((a) => !a.startsWith('--'));
const COUNT = Number(positional[0] ?? 2000);
const SEED = Number(positional[1] ?? 1);
const BUDGET = Number(positional[2] ?? 100);
const JSON_OUT = flag('json');
const CALIBRATE = args.includes('--calibrate');

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng.next() * xs.length)]!;
const phrase = (rng: Rng, e: LexiconEntry): string => pick(rng, e.phrases);

/** One prompt: [archetype] + 1-3 lexicon phrases, sometimes a nesting clause. */
function samplePrompt(rng: Rng): string {
  const words: string[] = [];
  const parts = 1 + Math.floor(rng.next() * 3);
  for (let i = 0; i < parts; i++) words.push(phrase(rng, pick(rng, LEXICON)));
  words.push(rng.next() < 0.75 ? phrase(rng, pick(rng, ARCHETYPES)) : 'gun');
  if (rng.next() < 0.12) words.push('that shoots smaller', phrase(rng, pick(rng, ARCHETYPES)));
  return words.join(' ');
}

function rulesOf(r: Recipe, depth = 0): string {
  return r.rules.map((x) => {
    const e = x.effect;
    const child = e.child ? ` {${e.child.emitter.kind}×${e.child.emitter.count} dmg ${e.child.projectile.damage.toFixed(1)}${e.child.rules.length ? ` ${rulesOf(e.child, depth + 1)}` : ''}}` : '';
    return `${x.trigger}:${e.kind}${e.kind === 'spawn' || e.kind === 'split' ? `×${e.count}` : ''} p${e.power.toFixed(2)}${child}`;
  }).join(', ');
}

interface Row { text: string; ratio: number; coverage: number; costRaw: number; perPoint: number; recipe: Recipe; calibrated?: number; armed?: Recipe }

const quantile = (xs: number[], q: number): number => xs[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

/** The script's own clock for Measure.ms (the balance code has none). */
const clock = (): number => performance.now();

async function main(): Promise<void> {
  const rng = makeRng(SEED);
  const target = targetDps(BUDGET);
  const rows: Row[] = [];
  const t0 = performance.now();
  for (let i = 0; i < COUNT; i++) {
    const text = samplePrompt(rng);
    const raw = await matchRecipe(text);
    const fitted = fitToBudget(raw, BUDGET);
    const m = measure(fitted, undefined, clock);
    const row: Row = { text, ratio: m.dps / target, coverage: m.coverage, costRaw: cost(raw), perPoint: m.dps / Math.max(1e-9, cost(fitted)), recipe: fitted };
    if (CALIBRATE) {
      row.armed = calibrate(raw, BUDGET);
      // Against the dps calibrate aims at: desperation and phasing do nothing on the range.
      row.calibrated = measure(row.armed, undefined, clock).dps / rangeTargetDps(raw, BUDGET);
    }
    rows.push(row);
  }
  const secs = (performance.now() - t0) / 1000;

  const ratios = rows.map((r) => r.ratio).sort((a, b) => a - b);
  const within = (lo: number, hi: number) => rows.filter((r) => r.ratio >= lo && r.ratio <= hi).length / rows.length;
  const median = quantile(ratios, 0.5);
  console.log(`${COUNT} guns, budget ${BUDGET}, target ${target} dps, seed ${SEED}, ${secs.toFixed(1)} s`);
  console.log(`within ±40%: ${(100 * within(0.6, 1.4)).toFixed(1)}%   within ±25%: ${(100 * within(0.75, 1.25)).toFixed(1)}%   zero dps: ${(100 * within(0, 0)).toFixed(1)}%`);
  console.log(`quantiles  p5 ${quantile(ratios, 0.05).toFixed(2)}  p10 ${quantile(ratios, 0.1).toFixed(2)}  p25 ${quantile(ratios, 0.25).toFixed(2)}  median ${median.toFixed(2)}  p75 ${quantile(ratios, 0.75).toFixed(2)}  p90 ${quantile(ratios, 0.9).toFixed(2)}  p95 ${quantile(ratios, 0.95).toFixed(2)}`);
  const shape = rows.filter((r) => median > 0 && r.ratio >= 0.6 * median && r.ratio <= 1.4 * median).length / rows.length;
  console.log(`within ±40% of the median (spread only, ignoring a common offset): ${(100 * shape).toFixed(1)}%`);

  if (CALIBRATE) {
    const cal = rows.map((r) => r.calibrated!).sort((a, b) => a - b);
    const calWithin = (lo: number, hi: number) => cal.filter((x) => x >= lo && x <= hi).length / cal.length;
    console.log(`after calibrate: within ±25%: ${(100 * calWithin(0.75, 1.25)).toFixed(1)}%   within ±40%: ${(100 * calWithin(0.6, 1.4)).toFixed(1)}%   `
      + `zero dps: ${(100 * calWithin(0, 0)).toFixed(1)}%   p5 ${quantile(cal, 0.05).toFixed(2)}  median ${quantile(cal, 0.5).toFixed(2)}  p95 ${quantile(cal, 0.95).toFixed(2)}`);
    // How the calibrated guns pay: magazines and reloads of guns that fire from a magazine
    // (not charge, not thrown), and the charge time charge guns keep.
    const armed = rows.map((r) => r.armed!);
    const fed = armed.filter((x) => x.emitter.kind !== 'charge' && x.emitter.kind !== 'thrown');
    const share = (xs: Recipe[], ok: (x: Recipe) => boolean) => `${(100 * xs.filter(ok).length / Math.max(1, xs.length)).toFixed(1)}%`;
    const q = (xs: number[], at: number) => quantile([...xs].sort((a, b) => a - b), at);
    const reloads = fed.map((x) => x.emitter.reloadS);
    console.log(`magazine-fed guns (${fed.length}): magazine 1 ${share(fed, (x) => x.emitter.magazine === 1)}   ≤ 2 ${share(fed, (x) => x.emitter.magazine <= 2)}   `
      + `≤ 5 ${share(fed, (x) => x.emitter.magazine <= 5)}   magazine p10 ${q(fed.map((x) => x.emitter.magazine), 0.1)} median ${q(fed.map((x) => x.emitter.magazine), 0.5)}   `
      + `reload median ${q(reloads, 0.5).toFixed(2)} s p90 ${q(reloads, 0.9).toFixed(2)} s   ≥ 2 s ${share(fed, (x) => x.emitter.reloadS >= 2)}`);
    const charged = armed.filter((x) => x.emitter.kind === 'charge');
    const charges = charged.map((x) => x.emitter.chargeS);
    if (charged.length > 0) {
      console.log(`charge guns (${charged.length}): charge min ${q(charges, 0).toFixed(2)} s  p10 ${q(charges, 0.1).toFixed(2)}  median ${q(charges, 0.5).toFixed(2)}  `
        + `p90 ${q(charges, 0.9).toFixed(2)}   below 0.6 s ${share(charged, (x) => x.emitter.chargeS < 0.6)}   `
        + `within ±25% ${(100 * rows.filter((r) => r.armed!.emitter.kind === 'charge' && r.calibrated! >= 0.75 && r.calibrated! <= 1.25).length / charged.length).toFixed(1)}%`);
    }
  }

  const edges = [0, 0.25, 0.4, 0.6, 0.75, 1, 1.25, 1.4, 2, 3, 5, Infinity];
  console.log('\nratio histogram');
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i]!;
    const hi = edges[i + 1]!;
    const n = rows.filter((r) => (i === 0 ? r.ratio >= lo : r.ratio > lo) && r.ratio <= hi).length;
    const label = `${lo.toFixed(2)}-${hi === Infinity ? '  inf' : hi.toFixed(2)}`;
    console.log(`  ${label.padEnd(11)} ${String(n).padStart(5)}  ${'#'.repeat(Math.round((60 * n) / rows.length))}`);
  }

  // Which parts are mispriced: median ratio and median measured dps per cost point, per part.
  const groups = new Map<string, Row[]>();
  const add = (k: string, r: Row) => { const g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); };
  for (const r of rows) {
    const e = r.recipe.emitter;
    add(`emitter ${e.kind}`, r);
    for (const f of r.recipe.projectile.flight) add(`flight ${f}`, r);
    if (r.recipe.rules.length === 0) add('no rules', r);
    for (const k of new Set(r.recipe.rules.map((x) => x.effect.kind))) add(`effect ${k}`, r);
    for (const k of new Set(r.recipe.rules.map((x) => x.trigger))) add(`trigger ${k}`, r);
  }
  const med = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);
  const allPerPoint = med(rows.map((r) => r.perPoint));
  console.log(`\nby part (dps per cost point: all guns ${allPerPoint.toFixed(2)})`);
  const table = [...groups.entries()].map(([k, g]) => ({ k, n: g.length, ratio: med(g.map((r) => r.ratio)), pp: med(g.map((r) => r.perPoint)),
    ok: g.filter((r) => r.ratio >= 0.6 && r.ratio <= 1.4).length / g.length }));
  table.sort((a, b) => a.pp - b.pp);
  for (const t of table) {
    console.log(`  ${t.k.padEnd(24)} ${String(t.n).padStart(5)}  ratio ${t.ratio.toFixed(2)}  dps/pt ${t.pp.toFixed(2)}  ok ${(100 * t.ok).toFixed(0)}%`);
  }

  const worst = [...rows].sort((a, b) => Math.abs(Math.log(b.ratio + 1e-3)) - Math.abs(Math.log(a.ratio + 1e-3))).slice(0, 20);
  console.log('\n20 worst outliers');
  for (const r of worst) {
    const e = r.recipe.emitter;
    const p = r.recipe.projectile;
    console.log(`  ${r.ratio.toFixed(2).padStart(6)}  cov ${r.coverage.toFixed(2)}  "${r.text}"`);
    console.log(`          ${e.kind}×${e.count} rate ${e.rate.toFixed(2)} charge ${e.chargeS.toFixed(2)} mag ${e.magazine} dmg ${p.damage.toFixed(1)} `
      + `[${p.flight.join(',')}] raw cost ${r.costRaw.toFixed(0)} | ${rulesOf(r.recipe) || 'no rules'}`);
  }

  if (JSON_OUT) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(JSON_OUT, JSON.stringify(rows.map((r) => ({ text: r.text, ratio: r.ratio, coverage: r.coverage, costRaw: r.costRaw, recipe: r.recipe }))));
    console.log(`\nrows written to ${JSON_OUT}`);
  }
}

void main();
