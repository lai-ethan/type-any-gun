// "explode" is one explosion a shot: a gun with a blast on hit and a blast at the end of its flight sets off
// the end blast only when the shot hit nothing (the judge saw two blasts from one frozen bolt).

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { Sim, oneBlast } from '../../src/sim/sim';
import type { FireInput, SimEvent } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const HOLD: FireInput = { held: true, pressed: false, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

const blast = (trigger: 'onHit' | 'onExpire') => ({ trigger, effect: { kind: 'explode', power: 0.5, radius: 2, durationS: 1, count: 1 }, everyS: 1 });

function both(flight: string[] = ['straight']): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, count: 1, spreadDeg: 0 }, projectile: { ...STARTER.projectile, flight, rangeM: 30 }, rules: [blast('onHit'), blast('onExpire')] });
}

function blasts(r: Recipe, target: boolean, holdSteps = 0): number {
  const s = new Sim({ seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [] });
  s.setRecipe(r);
  if (target) s.addTarget({ kind: 'dummy', pos: [0, 1.6, -8], radius: 0.6, hp: 100000 });
  const ev: SimEvent[] = [...s.step(PRESS)];
  for (let i = 0; i < holdSteps; i++) ev.push(...s.step(HOLD));
  for (let i = 0; i < 240; i++) ev.push(...s.step(IDLE));
  return ev.filter((e) => e.t === 'effect' && (e as { kind: string }).kind === 'explode').length;
}

describe('one explode is one explosion a shot', () => {
  it('oneBlast drops the end-of-flight blast only when there is a blast on hit', () => {
    expect(oneBlast(both()).rules.map((x) => x.trigger)).toEqual(['onHit']);
    const endOnly = normalize({ ...STARTER, rules: [blast('onExpire')] });
    expect(oneBlast(endOnly)).toBe(endOnly);
  });
  it('a shot that hits blasts once; one that hits nothing blasts once at the end', () => {
    expect(blasts(both(), true)).toBe(1);
    expect(blasts(both(), false)).toBe(1);
    expect(blasts(both(['piercing']), true)).toBe(1);
  });
  it('"a crossbow that fires three frozen bolts that explode": one blast a bolt that hits', async () => {
    const r = (await interpret('a crossbow that fires three frozen bolts that explode', undefined, {})).recipe;
    const one = normalize({ ...r, emitter: { ...r.emitter, count: 1, spreadDeg: 0 } });
    // A bow draws while held: one full draw, then let go.
    expect(blasts(one, true, Math.ceil((one.emitter.chargeS ?? 0) * 60) + 2)).toBe(1);
  });
});
