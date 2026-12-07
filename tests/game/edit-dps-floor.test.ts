// The owner's ruling: an edit never makes the gun weaker. After any edit the gun as armed has at least the
// sustained damage a second (damage × shots × pulls a second, magazine and reload counted) and the burst
// (its first second from a full magazine) it had before, and every effect it kept at least its power,
// unless the player asked for a trade outright ("less damage", "slower").

import { describe, expect, it } from 'vitest';
import { Run, burstDamage, sustainedDps, TRADE_ASKED } from '../../src/game/run';
import { fakeHud, makeSim } from './fakes';
import type { Recipe } from '../../src/recipe/schema';

async function fresh(gun: string): Promise<Run> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(1, 0);
  await run.answer(gun);
  return run;
}
/** A change read onto the gun through the path PICK A CHANGE cards take (Run.applyEdit). */
async function edit(run: Run, text: string): Promise<Recipe> {
  await run.applyEdit(text);
  return run.sim.recipe;
}
const power = (r: Recipe) => {
  const m = new Map<string, number>();
  for (const x of r.rules) m.set(x.effect.kind, Math.max(m.get(x.effect.kind) ?? 0, x.effect.power));
  return m;
};
/** What is weaker in `after` than in `before`, said: empty when nothing is. */
function weaker(before: Recipe, after: Recipe): string[] {
  const out: string[] = [];
  const tol = 1 - 1e-3;
  if (sustainedDps(after) < sustainedDps(before) * tol) out.push(`dps ${sustainedDps(before).toFixed(1)} → ${sustainedDps(after).toFixed(1)}`);
  if (burstDamage(after) < burstDamage(before) * tol) out.push(`burst ${burstDamage(before).toFixed(1)} → ${burstDamage(after).toFixed(1)}`);
  const pa = power(before);
  for (const [k, v] of power(after)) {
    const w = pa.get(k);
    if (w !== undefined && v < w * tol) out.push(`${k} ${w.toFixed(2)} → ${v.toFixed(2)}`);
  }
  return out;
}

describe('an edit never lowers dps, burst or a kept effect', () => {
  it('burning pistol + "make it fire faster": faster, and no weaker a second, and the burn keeps its strength (judge: 44 → 15, burn 86% → 52%)', async () => {
    const run = await fresh('burning pistol');
    const before = run.sim.recipe;
    const after = await edit(run, 'make it fire faster');
    expect(after.emitter.rate).toBeGreaterThan(before.emitter.rate);
    expect(weaker(before, after)).toEqual([]);
  }, 60_000);

  for (const [gun, e] of [['burning pistol', 'fire faster'], ['burning pistol', 'shoot faster'], ['burning pistol', 'double the fire rate'],
    ['poison smg', 'make it fire faster'], ['explosive shotgun', 'faster'], ['revolver', 'make it a flamethrower'], ['minigun', 'make it a sniper'],
    ['sniper', 'make it a minigun'], ['freezing pistol', 'bigger mag'], ['burning revolver', 'add homing']] as const) {
    it(`${gun} + "${e}"`, async () => {
      const run = await fresh(gun);
      const before = run.sim.recipe;
      expect(weaker(before, await edit(run, e))).toEqual([]);
    }, 60_000);
  }

  it('a trade asked for outright may lower what it names', async () => {
    expect(TRADE_ASKED.test('less damage but faster')).toBe(true);
    expect(TRADE_ASKED.test('make it fire faster')).toBe(false);
    const run = await fresh('sniper');
    const before = run.sim.recipe;
    const after = await edit(run, 'less damage');
    expect(after.projectile.damage).toBeLessThan(before.projectile.damage);
  }, 60_000);
});

const BASES = ['pistol', 'burning pistol', 'revolver', 'smg', 'poison smg', 'shotgun', 'explosive shotgun', 'sniper', 'bolt-action sniper rifle',
  'minigun', 'assault rifle', 'rocket launcher', 'grenade launcher', 'crossbow', 'bow', 'flamethrower', 'laser rifle', 'railgun', 'sword',
  'hammer', 'freezing pistol', 'shock rifle', 'homing missiles', 'bouncing pistol', 'banana', 'a rolling pin', 'a gun that shoots bees',
  'lightning', 'pizza cannon', 'a garden hose', 'spider web shooter', 'tiny black hole gun', 'dragon breath flamethrower', 'glock but gold',
  'heat seeking missiles', 'orbiting knives', 'burst rifle', 'charged plasma cannon', 'akimbo pistols', 'a trumpet that screams'];
const EDITS = ['make it fire faster', 'more damage', 'bigger mag', 'add 2 more barrels', 'shoots 3 at once', 'make it burn', 'add poison',
  'explosive rounds', 'add homing', 'make it bounce', 'make it a shotgun', 'make it a flamethrower', 'make it a sniper', 'make it a banana', 'faster reload'];

describe('sweep: 40 guns × 15 edits, none weaker after', () => {
  for (const gun of BASES) {
    it(gun, async () => {
      const bad: string[] = [];
      for (const e of EDITS) {
        const run = await fresh(gun);
        const before = run.sim.recipe;
        const w = weaker(before, await edit(run, e));
        if (w.length > 0) bad.push(`${e}: ${w.join(', ')}`);
      }
      expect(bad).toEqual([]);
    }, 300_000);
  }
});
