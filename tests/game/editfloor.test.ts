// An edit never makes the gun feel weaker: one added effect keeps at least
// EDIT_DAMAGE_FLOOR of the shot's damage (the shot gets its punch back over
// calibration, the effect keeps its priced power), and the boosts stop at EDIT_BOOST_MAX over a run.

import { describe, expect, it } from 'vitest';
import { EDIT_BOOST_MAX, EDIT_DAMAGE_FLOOR, EDIT_EFFECT_FLOOR, Run, editBoost, pullDamage } from '../../src/game/run';
import { statDiff, tradeLine } from '../../src/balance/ledger';
import { fakeHud, makeSim } from './fakes';
import { normalize, STARTER, type Recipe } from '../../src/recipe/schema';

async function edited(gun: string, edits: string[]): Promise<{ before: Recipe; after: Recipe[] }> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(1, 0);
  await run.answer(gun);
  const before = run.sim.recipe;
  const after: Recipe[] = [];
  for (const e of edits) {
    // As at a room's clear: one change to type.
    (run.state as { phase: string }).phase = 'cleared';
    run.state.changesLeft = 1;
    await run.answer(e);
    after.push(run.sim.recipe);
  }
  return { before, after };
}

describe('an edit never weakens the gun', () => {
  it('pistol + explosive rounds keeps at least 85% of its damage per shot (it was 21.2 → 8.6)', async () => {
    const { before, after } = await edited('pistol', ['explosive rounds']);
    expect(after[0]!.rules.some((r) => r.effect.kind === 'explode')).toBe(true);
    expect(after[0]!.projectile.damage).toBeGreaterThanOrEqual(before.projectile.damage * EDIT_DAMAGE_FLOOR - 1e-6);
  }, 60_000);

  it('smg + poison keeps at least 85% of its damage per shot (it was 8.5 → 3.8)', async () => {
    const { before, after } = await edited('smg', ['poison']);
    expect(after[0]!.rules.some((r) => r.effect.kind === 'poison')).toBe(true);
    expect(after[0]!.projectile.damage).toBeGreaterThanOrEqual(before.projectile.damage * EDIT_DAMAGE_FLOOR - 1e-6);
  }, 60_000);

  it('rocket launcher + add homing: the shot and its blast both keep their strength, and what dropped is said', async () => {
    const { before, after } = await edited('rocket launcher', ['add homing']);
    const a = after[0]!;
    expect(a.projectile.flight).toContain('homing');
    expect(a.projectile.damage).toBeGreaterThanOrEqual(before.projectile.damage * EDIT_DAMAGE_FLOOR - 1e-6);
    const pow = (r: Recipe, k: string) => Math.max(0, ...r.rules.filter((x) => x.effect.kind === k).map((x) => x.effect.power));
    for (const k of new Set(before.rules.map((x) => x.effect.kind))) {
      if (a.rules.some((x) => x.effect.kind === k)) expect(pow(a, k), k).toBeGreaterThanOrEqual(pow(before, k) * EDIT_EFFECT_FLOOR - 1e-6);
    }
    const diff = statDiff(before, a);
    if (diff.some((d) => !d.better && d.to !== 'gone')) expect(tradeLine(diff)).toMatch(/to pay for/);
  }, 60_000);

  it('every stat an edit lowers is named in the pay-for line, also when what it gained is a flight', () => {
    const a = normalize({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind: 'explode', power: 0.7, radius: 3, durationS: 0 } }] } as Recipe);
    const b = normalize({ ...a, emitter: { ...a.emitter, magazine: Math.max(1, a.emitter.magazine - 4) }, projectile: { ...a.projectile, flight: ['homing'], damage: a.projectile.damage * 0.5 }, rules: [{ ...a.rules[0]!, effect: { ...a.rules[0]!.effect, power: 0.3 } }] });
    const line = tradeLine(statDiff(a, b));
    expect(line).toMatch(/damage/);
    expect(line).toMatch(/explode/);
    expect(line).toMatch(/mag/);
    expect(line).toMatch(/to pay for homing/);
  });

  it('several edits stay fair: the shot never ends up past EDIT_BOOST_MAX × the plain gun, nor weaker than half', async () => {
    const { before, after } = await edited('pistol', ['explosive rounds', 'it also burns', 'poison', 'bouncy']);
    expect(after.length).toBe(4);
    for (const a of after) {
      // Tuning (8% an edit) on top of the boosts, and no more.
      expect(a.projectile.damage).toBeLessThanOrEqual(before.projectile.damage * EDIT_BOOST_MAX * 1.4);
      expect(a.projectile.damage).toBeGreaterThanOrEqual(before.projectile.damage * 0.5);
    }
  }, 120_000);

  it('a faster-fire or different-gun edit is the player\'s trade: no boost', () => {
    const a = normalize(STARTER);
    const faster = { ...a, emitter: { ...a.emitter, rate: a.emitter.rate * 2 }, projectile: { ...a.projectile, damage: a.projectile.damage / 2 } };
    expect(editBoost(a, faster)).toBe(1);
    const same = { ...a, projectile: { ...a.projectile, damage: a.projectile.damage * 0.9 } };
    expect(editBoost(a, same)).toBe(1);
    const half = { ...a, projectile: { ...a.projectile, damage: a.projectile.damage * 0.5 } };
    expect(pullDamage(half) * editBoost(a, half)).toBeCloseTo(pullDamage(a) * EDIT_DAMAGE_FLOOR, 6);
  });
});
