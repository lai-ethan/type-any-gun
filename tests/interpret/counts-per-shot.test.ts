// Counts said per pull, per second and of magazines (numbers.ts, stats.ts, startcap.ts), generated:
//   "<n> <ammo> per shot / at once / each pull / at a time" is that many a pull (×3 now, the rest LATER), said
//   "<N> PER SHOT", the gun named for its weapon, never for the ammo or the count;
//   "<n> per second / a second", "fire rate of <n>", "<n> rpm" is the fire rate;
//   "<n> magazines / mags / clips" is more magazine, never a magazine fired;
//   "12-barrel chaingun" is one row "12 BARRELS · ×3 NOW · ×8 MAX LATER" and its LATER card is held.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';

const read = (t: string) => interpret(t, undefined, {});
const start = async (t: string) => capStartGun(t, await read(t), read);

const COUNTS: [string, number][] = [['5', 5], ['five', 5], ['a dozen', 12], ['twelve', 12], ['6', 6], ['seven', 7], ['twenty', 20], ['4', 4]];
const AMMO = ['bullets', 'rounds', 'shots', 'pellets', ''];
const PULL = ['per shot', 'at once', 'each pull', 'at a time', 'per pull', 'every shot'];
const GUNS: [string, RegExp][] = [['pistol', /Pistol/], ['revolver', /Revolver/], ['gun', /^Gun$/], ['smg', /SMG/]];

describe('<n> <ammo> per pull: that many a pull, said plainly', () => {
  const cases: [string, number, RegExp][] = [];
  let k = 0;
  for (const [c, n] of COUNTS) for (const ammo of AMMO) {
    const pull = PULL[k % PULL.length]!;
    const [gun, name] = GUNS[k % GUNS.length]!;
    k++;
    // "6 shot revolver" is a revolver's cylinder (stats.ts): a count before "revolver" is said after it here.
    cases.push([k % 2 || gun === 'revolver' ? `${gun} that fires ${c} ${ammo} ${pull}`.replace(/\s+/g, ' ') : `${c} ${ammo} ${pull} ${gun}`.replace(/\s+/g, ' '), n, name]);
  }
  it.each(cases)('%s', async (t, n, name) => {
    const { result, held } = await start(t);
    const r = result.recipe;
    expect(r.emitter.count, t).toBe(Math.min(3, n));
    expect(r.look.name, t).toMatch(name);
    expect(r.look.name, t).not.toMatch(/\b(?:Bullets?|Rounds?|Shots?|Per|Pellets?|Dozen|Twelve|Twenty|Five|Seven|\d+)\b/);
    expect(r.rules.map((x) => x.effect.kind), t).not.toContain('spawn');
    const row = (result.readback ?? []).find((x) => /PER SHOT/.test(x.became));
    expect(row?.became, t).toBe(`${n} PER SHOT · ×3 NOW · ×${n} LATER`);
    expect(held.some((h) => h.count === n), t).toBe(true);
  }, 30_000);
});

describe('<n> per second: the fire rate', () => {
  it.each([
    ['pistol that shoots 10 per second', 10], ['smg with 8 shots a second', 8], ['rifle fire rate of 6', 6], ['600 rpm smg', 10], ['pistol 3 bullets per second', 3],
  ] as const)('%s', async (t, rate) => {
    const r = (await read(t)).recipe;
    const plain = (await read(t.split(' ').find((w) => /^(?:pistol|smg|rifle)$/.test(w))!)).recipe;
    expect(r.emitter.rate, t).toBeCloseTo(rate);
    expect(r.emitter.count, t).toBe(plain.emitter.count);
  }, 30_000);
});

describe('magazines are never ammo', () => {
  it.each(['3 magazines minigun', 'pistol with 2 extra mags', 'rifle with 4 clips'])('%s', async (t) => {
    const plain = (await read(t.replace(/(?:with\s+)?\d+\s+(?:extra\s+)?(?:magazines|mags|clips)\s*/, '').trim())).recipe;
    const r = (await read(t)).recipe;
    expect(r.projectile.thing ?? '', t).not.toMatch(/magazine|clip|mag/);
    expect(r.emitter.magazine, t).toBeGreaterThan(plain.emitter.magazine - 1);
    expect(r.look.name, t).not.toMatch(/Magazine|Clip|Mag/);
  }, 30_000);
});

describe('more barrels than the gun can fire: one row, held LATER', () => {
  it('12-barrel chaingun: 12 BARRELS · ×3 NOW · ×8 MAX LATER, one panel row, a ×8 card held', async () => {
    const t = '12-barrel chaingun';
    const { result, held } = await start(t);
    expect(result.recipe.emitter.count).toBe(3);
    expect(result.recipe.look.barrels).toBe(8);
    const rows = (result.readback ?? []).filter((x) => /BARREL/.test(x.became));
    expect(rows.map((x) => x.became)).toEqual(['12 BARRELS · ×3 NOW · ×8 MAX LATER']);
    expect(held.some((h) => h.count === 8)).toBe(true);
    const panel = budgetPanel({ readback: result.readback, budget: result.budget }, t, null, result.recipe)!;
    expect(panel.items.filter((i) => /BARREL|LATER/.test(i.said)).map((i) => i.said)).toEqual(['12 BARRELS · ×3 NOW · ×8 MAX LATER']);
  }, 30_000);
});
