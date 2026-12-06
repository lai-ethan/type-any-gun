// A gun's companions show up as soon as it is built or changed, not only when the next room starts.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { companionsOf } from '../../src/sim/companions';
import { spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import type { AABB } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-20, 0, -20], max: [20, 8, 20] };
const IDLE = { held: false, pressed: false, reload: false };
const withDrone = () => normalize({ ...STARTER, rules: [{ trigger: 'onRoomStart', effect: { kind: 'summonDrone', power: 0.5, radius: 0, durationS: 20 } }] } as Recipe);

describe('companions appear at once', () => {
  it('a gun built with no enemies in the room yet has its drone on the first step', () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    sim.setRecipe(withDrone());
    sim.step(IDLE);
    expect(companionsOf(sim)).toHaveLength(1);
  });
  it('an edit mid-room that adds a drone brings it at once; the room start does not double it', () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    spawnEnemy(sim, 'chaser', [0, 0, -15], 1);
    for (let i = 0; i < 5; i++) sim.step(IDLE);
    expect(companionsOf(sim)).toHaveLength(0);
    sim.setRecipe(withDrone());
    sim.step(IDLE);
    expect(companionsOf(sim)).toHaveLength(1);
    for (let i = 0; i < 5; i++) sim.step(IDLE);
    expect(companionsOf(sim)).toHaveLength(1);
  });
});
