// Every typed noun gets its own viewmodel: over a 200-noun sample, no two different nouns share
// a view signature (family, payload shape and material, theme colours, signature parts and a
// hash of every part's shape, paint, size, place and turn). The theme is a pure function of the
// recipe, so the same noun always builds the same gun.

import { describe, expect, it } from 'vitest';
import { matchRecipe } from '../../../src/interpret/matcher';
import { gunFamily } from '../../../src/game/render/gunfamily';
import { familyDef, gunLayout } from '../../../src/game/render/gunparts';
import { gunTheme, themeLayout, viewSignature } from '../../../src/game/render/guntheme';
import { NOUNS } from './nouns';
import type { Recipe } from '../../../src/recipe/schema';

function signature(recipe: Recipe, typed: string): string {
  // The game themes from the recipe and what was typed for it (main.showGun: setPlayerTyped).
  const r = { ...recipe, typed };
  const family = gunFamily(r.look, r.emitter, r);
  const theme = gunTheme(r);
  const layout = themeLayout(gunLayout(r.look, r.emitter, r, family), family, familyDef(family).hold.grip, theme);
  return viewSignature(family, theme, layout);
}

describe('viewmodel signatures', () => {
  it('no two of 200 typed nouns share a viewmodel', async () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const noun of NOUNS) {
      const sig = signature(await matchRecipe(noun), noun);
      const other = seen.get(sig);
      if (other !== undefined) clashes.push(`${other} = ${noun}`);
      else seen.set(sig, noun);
    }
    expect(clashes).toEqual([]);
  }, 120_000);

  it('is deterministic from the recipe', async () => {
    for (const noun of ['bees', 'toaster', 'glorbnak', 'pistol']) {
      expect(signature(await matchRecipe(noun), noun)).toBe(signature(await matchRecipe(noun), noun));
    }
  }, 60_000);
});
