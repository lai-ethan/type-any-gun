// The things players asked for most that came out as lumps (judge round 12): each has a hand-made model of its own,
// found by its noun, and a gun that IS one is drawn as it. A made-up word is the default gun, tinted.

import { describe, expect, it } from 'vitest';
import '../../../src/game/render/holdfamilies';
import { objectGunModel } from '../../../src/game/render/gunframes';
import { gunFamily } from '../../../src/game/render/gunfamily';
import { THING_MODELS } from '../../../src/game/render/thingmodels';
import { MAX_PARTS, MODEL_RADIUS, findShotModel, modelExtent } from '../../../src/game/render/shotmodels';
import { gunTheme } from '../../../src/game/render/guntheme';
import { STARTER, type Look } from '../../../src/recipe/schema';

const NEW = ['banjo', 'ukulele', 'violin', 'harpoon', 'dragon', 'shark', 'snake', 'octopus', 'pumpkin', 'umbrella', 'trumpet', 'guitar',
  'giraffe', 'penguin', 'crab', 'cupcake', 'pineapple', 'burger'];
const look = (x: Partial<Look>): Look => ({ ...STARTER.look, name: 'Gun', ...x });

describe('more hand-made things', () => {
  it(`${NEW.length} new models, each small, within its radius, and found by its noun`, () => {
    for (const id of NEW) {
      const m = THING_MODELS[id]!;
      expect(m, id).toBeDefined();
      expect(m.model.parts.length, id).toBeLessThanOrEqual(MAX_PARTS);
      expect(modelExtent(m.model), id).toBeLessThanOrEqual(MODEL_RADIUS + 1e-6);
      expect(findShotModel(id), id).toBe(m.model);
    }
  });

  it('a gun that is a violin, a banjo or a dragon is drawn as that thing', () => {
    for (const noun of ['violin', 'banjo', 'ukulele', 'dragon', 'octopus', 'pumpkin']) {
      expect(objectGunModel(noun), noun).not.toBeNull();
      expect(gunFamily(look({ object: noun }), STARTER.emitter), noun).toBe('objectgun');
    }
  });

  it('a made-up word is the default gun tinted, never an invented blob', () => {
    const t = gunTheme({ ...STARTER, look: look({ name: 'Gun', primary: '#8a3cdd' }), typed: 'xyzzy blorp' });
    expect(t.derived).toBe(true);
    const m = gunTheme({ ...STARTER, look: look({ name: 'Monday Gun' }), typed: 'monday' });
    expect(m.derived).toBe(true);
    // A theme's glyph shots (look only) keep the gun the default one.
    const g = gunTheme({ ...STARTER, guess: '"monday"', projectile: { ...STARTER.projectile, shape: 'glyph', glyph: '📅' }, look: look({ name: 'Monday Gun' }), typed: 'monday' } as Parameters<typeof gunTheme>[0]);
    expect(g.derived).toBe(true);
  });
});
