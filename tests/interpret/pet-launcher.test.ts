// A launcher of a creature fires the creature, "pet" or not; a companion is made only when the player asks for
// one that follows or helps ("that follows me", "with a pet cat", "companion").

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';

const read = async (t: string) => interpret(t, undefined, {});
const summons = (r: Awaited<ReturnType<typeof read>>) => r.recipe.rules.some((x) => /^summon/.test(x.effect.kind)) || r.recipe.look.companion !== undefined;

describe('pet vs launcher', () => {
  it.each(['a pet goldfish launcher', 'pet cat cannon', 'pet dog gun', 'a pet hamster blaster', 'pet frog shooter', 'my pet snake launcher', 'tame chicken cannon'])(
    '%s fires the creature, no pet', async (t) => {
      const r = await read(t);
      expect(summons(r), t).toBe(false);
      expect(r.recipe.projectile.model ?? r.recipe.projectile.glyph, t).toBeTruthy();
      // The pet word is still said: flavour only.
      const pet = r.readback!.find((x) => /\b(?:pet|tame)\b/.test(x.text))!;
      expect(pet.status === 'applied' || /FLAVOUR/.test(pet.became), t).toBe(true);
    });

  it.each(['a pet dog that follows me', 'pistol with a pet cat', 'a pet dog gun that follows me', 'a companion owl', 'a cat that helps me', 'shotgun with a pet wolf'])(
    '%s makes a companion', async (t) => {
      expect(summons(await read(t)), t).toBe(true);
    });
});
