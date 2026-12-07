// A misspelt word builds exactly what its right spelling builds (the judge's "shotgnu that firs beez" built a
// burning, venomous shotgun of three pellets; "shotgun that fires bees" is a bee shotgun): the gun, its shots,
// its effects and the start cap's held ideas are the same, and each misspelt word's row is its typed word.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { normalize, type Recipe } from '../../src/recipe/schema';

const PAIRS: readonly (readonly [string, string])[] = [
  ['shotgnu that firs beez', 'shotgun that fires bees'],
  ['pitsol', 'pistol'],
  ['revlover', 'revolver'],
  ['sniper rilfe', 'sniper rifle'],
  ['a rocekt launcher', 'a rocket launcher'],
  ['freezign minigun', 'freezing minigun'],
  ['explosve shotgun', 'explosive shotgun'],
  ['homign missiles', 'homing missiles'],
  ['a pistl that shoots cats', 'a pistol that shoots cats'],
  ['flamethrowr', 'flamethrower'],
  ['a crosbow', 'a crossbow'],
  ['poisen darts', 'poison darts'],
  ['a shotgun taht fires bees', 'a shotgun that fires bees'],
  ['lightnign rifle', 'lightning rifle'],
  ['bouncy grenade lanucher', 'bouncy grenade launcher'],
  ['a minigun that shoost tacos', 'a minigun that shoots tacos'],
  ['teh railgun', 'the railgun'],
  ['a revolvr with high damage', 'a revolver with high damage'],
  ['snipre that pierces', 'sniper that pierces'],
  ['a shotgn wiht bees', 'a shotgun with bees'],
  ['vampire shotgnu', 'vampire shotgun'],
];

const read = (t: string) => interpret(t, undefined, {});
const play = (r: Recipe) => {
  const n = normalize(r);
  return { name: n.look.name, emitter: n.emitter, projectile: n.projectile, rules: n.rules, frame: n.look.frame, object: n.look.object };
};

describe('a misspelt prompt builds what its right spelling builds', () => {
  for (const [typo, right] of PAIRS) {
    it(`"${typo}" = "${right}"`, async () => {
      const a = await capStartGun(typo, await read(typo), read);
      const b = await capStartGun(right, await read(right), read);
      expect(play(a.result.recipe)).toEqual(play(b.result.recipe));
      expect(a.held.map((h) => h.say)).toEqual(b.held.map((h) => h.say));
      // The rows say the same, each on the words as typed.
      expect(a.result.readback?.map((x) => x.became)).toEqual(b.result.readback?.map((x) => x.became));
      for (const x of a.result.readback ?? []) expect(typo.slice(x.start, x.end)).toBe(x.text);
    });
  }

  it('the judge\'s "shotgnu that firs beez": a bee shotgun of all its pellets, no burn', async () => {
    const { result, held } = await capStartGun('shotgnu that firs beez', await read('shotgnu that firs beez'), read);
    expect(result.recipe.emitter.count).toBe(8);
    expect(result.recipe.projectile.thing).toBe('bee');
    expect(result.recipe.rules.map((r) => r.effect.kind)).not.toContain('burn');
    expect(result.recipe.look.name).not.toMatch(/burning/i);
    expect(held).toEqual([]);
  });
});
