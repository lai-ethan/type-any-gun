// Owner ruling: a creature shot chases only if it lands and stays in the room. Words that let creatures loose
// ("releases cats", "cats that run around", "drops chickens that attack", "summon a dog", "spawns spiders") make
// one that lands and stays, and the readback says "LANDS · CHASES"; a plain "cat launcher" flies straight.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { landsAndStays, shotCreature } from '../../src/interpret/creatures';

describe('creatures let loose land and chase', () => {
  it.each([
    ['releases cats', 'cat'], ['cats that run around', 'cat'], ['drops chickens that attack', 'chicken'],
    ['summon a dog', 'dog'], ['spawns spiders', 'spider'],
  ])('%s: the %s stays in the room and chases', async (t, c) => {
    const res = await interpret(t, undefined, {});
    expect(shotCreature(res.recipe)).toBe(c);
    expect(landsAndStays(res.recipe)).toBe(true);
    expect(res.readback!.some((x) => /LANDS · CHASES/.test(x.became))).toBe(true);
    // The words that let it loose are not read as other things ("run" is no speed boost, "around" no split).
    expect(res.recipe.rules.map((x) => x.effect.kind)).not.toEqual(expect.arrayContaining(['speedBoost']));
    expect(res.recipe.rules.map((x) => x.effect.kind)).not.toContain('split');
  }, 30_000);

  it.each(['cat launcher', 'chicken gun', 'spider gun'])('%s flies straight: it does not land and stay', async (t) => {
    const res = await interpret(t, undefined, {});
    expect(landsAndStays(res.recipe)).toBe(false);
    expect(res.recipe.projectile.flight).toEqual(['straight']);
    expect(res.readback!.some((x) => /SHOT · STRAIGHT/.test(x.became))).toBe(true);
  }, 30_000);

  it('"enemies drop hearts" is a pickup, not a creature let loose', async () => {
    const r = (await interpret('enemies drop hearts', undefined, {})).recipe;
    expect(r.rules.map((x) => `${x.trigger}:${x.effect.kind}`)).toEqual(['onKill:dropPickup']);
  }, 30_000);
});
