// Owner ruling: a creature shot chases only when it lands and stays in the world; a shot shaped like the animal
// that is gone once it hits or falls flies straight, unless homing / chasing / seeking words were typed.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { creatureFlight, creatureSaid, landsAndStays, shotCreature } from '../../src/interpret/creatures';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';

const read = async (t: string, prev?: Recipe) => interpret(t, prev, {});
const rowOf = (res: Awaited<ReturnType<typeof read>>, w: string) => res.readback!.find((x) => x.text.toLowerCase().includes(w))!;

describe('creature shots: lands and chases, or flies straight', () => {
  it.each(['cat launcher', 'chicken gun', 'gun that shoots cats like bullets', 'cat gun', 'dog launcher', 'shoots birds', 'throws a cat'])(
    '%s: the shot is gone once it lands, so it flies straight and the readback says so', async (t) => {
      const res = await read(t);
      expect(res.recipe.projectile.flight).not.toContain('homing');
      expect(landsAndStays(res.recipe)).toBe(false);
      const w = t.match(/cat|chicken|dog|bird/)![0];
      expect(rowOf(res, w).became).toMatch(new RegExp(`^${w.toUpperCase()}S? SHOT · STRAIGHT`));
    }, 30_000);

  it.each(['homing cat bullets', 'launches cats that chase enemies', 'chicken gun with seeking shots'])('%s: homing was typed, so it homes', async (t) => {
    const res = await read(t);
    expect(res.recipe.projectile.flight).toContain('homing');
  }, 30_000);

  it('a creature shot that leaves a critter where it lands chases (lands and chases), homing kept', () => {
    const base = normalize(STARTER);
    const r = normalize({ ...base, projectile: { ...base.projectile, thing: 'cat', flight: ['homing'] },
      rules: [{ trigger: 'onExpire', effect: { kind: 'critter', power: 0.5, radius: 1, durationS: 4, count: 1 }, everyS: 0 }] });
    expect(shotCreature(r)).toBe('cat');
    expect(creatureFlight('cat launcher', undefined, r).projectile.flight).toContain('homing');
    expect(creatureSaid(r)!.said).toBe('LANDS · CHASES');
  });

  it('an edit to a gun that already homed keeps its homing', async () => {
    const homing = (await read('homing pistol')).recipe;
    const res = await read('make it shoot cats', homing);
    expect(res.recipe.projectile.flight).toContain('homing');
  }, 30_000);

  it('a thing that is not a creature is left alone', () => {
    const base = normalize(STARTER);
    const r = normalize({ ...base, projectile: { ...base.projectile, thing: 'rocket', flight: ['homing'] } });
    expect(shotCreature(r)).toBeUndefined();
    expect(creatureFlight('rocket gun', undefined, r)).toBe(r);
  });
});
