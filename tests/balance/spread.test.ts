// The start guns' power spread (the judge's round: an overloaded bee shotgun untouched in every room, a blade dead
// at act I's boss). A spread's pellets set off at most VOLLEY_AREA_MAX area effects a pull between them (diminishing
// returns on a stack of multiplying blasts), and the classes that clear slowest are lifted after calibration.

import { describe, expect, it } from 'vitest';
import { CLASS_LIFT, MELEE_LIFT, classLift } from '../../src/balance/handling';
import { VOLLEY_AREA_MAX } from '../../src/sim/effects';
import { Sim } from '../../src/sim/sim';
import { spawnEnemy } from '../../src/sim/enemies';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';

const makeRecipe = (): Recipe => normalize(STARTER);

describe('a spread of exploding pellets', () => {
  it(`sets off at most ${VOLLEY_AREA_MAX} blasts a pull, however many pellets land`, () => {
    const gun: Recipe = normalize({
      ...makeRecipe(),
      emitter: { ...makeRecipe().emitter, kind: 'spread', count: 8, spreadDeg: 6, rate: 1, magazine: 6, reloadS: 1 },
      projectile: { ...makeRecipe().projectile, damage: 5, speed: 80, size: 0.1, lifeS: 2 },
      rules: [{ trigger: 'onHit', effect: { kind: 'explode', power: 0.5, radius: 3, durationS: 2, count: 1 }, everyS: 1 }],
    } as Recipe);
    const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
    s.setRecipe(gun);
    s.player.pos = [0, 0, 0];
    s.player.aim = [0, 0, -1];
    // A crowd straight ahead: every pellet lands.
    for (let i = 0; i < 6; i++) spawnEnemy(s, 'chaser', [(i - 2.5) * 0.4, 0, -6], 20);
    for (const t of s.targets) { t.hp = t.maxHp = 1e6; t.status.freeze = 100; }
    let blasts = 0;
    let hits = 0;
    let fired = false;
    for (let i = 0; i < 40; i++) {
      s.player.invulnS = 99;
      const ev = s.step({ held: !fired, pressed: !fired, reload: false });
      fired = true;
      blasts += ev.filter((e) => e.t === 'effect' && e.kind === 'explode').length;
      // A pellet's hit (5, or 10 on a weak point); a blast's are bigger.
      hits += ev.filter((e) => e.t === 'hit' && (e as { damage: number }).damage <= 10).length;
    }
    // More pellets landed than the blasts they were allowed.
    expect(hits).toBeGreaterThan(VOLLEY_AREA_MAX);
    expect(blasts).toBeGreaterThanOrEqual(1);
    expect(blasts).toBeLessThanOrEqual(VOLLEY_AREA_MAX);
  });
});

describe('the class lift', () => {
  const base = (kind: Recipe['emitter']['kind']): Recipe => normalize({ ...makeRecipe(), emitter: { ...makeRecipe().emitter, kind } });
  it('lifts a thrown gun, a stream and a blade (more in acts II and III), never a plain gun', () => {
    const plain = base('single');
    expect(classLift(plain, 2)).toBe(plain);
    const thrown = base('thrown');
    expect(classLift(thrown).projectile.damage).toBeCloseTo(thrown.projectile.damage * CLASS_LIFT.rock!.damage, 6);
    expect(classLift(thrown).projectile.speed).toBeGreaterThan(thrown.projectile.speed);
    const blade = base('melee');
    expect(classLift(blade, 1).projectile.damage).toBeCloseTo(blade.projectile.damage * MELEE_LIFT[1]!, 6);
    expect(classLift(blade, 3).projectile.damage).toBeGreaterThan(classLift(blade, 1).projectile.damage);
  });
});
