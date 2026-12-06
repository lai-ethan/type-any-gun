// Gunshots are heard: a shot alerts enemies that cannot see the player within SHOT_ALERT_M; a
// silenced gun (look.silent) only within SILENT_ALERT_M.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { SHOT_ALERT_M, SILENT_ALERT_M, spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import type { AABB } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-30, 0, -30], max: [30, 8, 30] };
// A tall wall between the player (at the origin) and the enemies north of it: nothing sees the player.
const WALL: AABB = { min: [-20, 0, -4], max: [20, 6, -3] };

function alertsAfterShot(recipe: Recipe, dist: number, fire: boolean): number {
  const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [WALL] });
  sim.setRecipe(recipe);
  sim.player.pips = 99;
  sim.player.pos[0] = 0; sim.player.pos[1] = 0; sim.player.pos[2] = 0;
  spawnEnemy(sim, 'chaser', [0, 0, -dist], 1);
  let n = 0;
  for (let i = 0; i < 3; i++) for (const e of sim.step({ held: fire, pressed: fire && i === 0, reload: false })) if (e.t === 'alert') n++;
  return n;
}

describe('shot noise', () => {
  const loud = normalize(STARTER);
  const quiet = normalize({ ...STARTER, look: { ...STARTER.look, silent: 1 } });
  it('the radii: a silenced shot carries a fraction of a normal one', () => {
    expect(SILENT_ALERT_M).toBeLessThan(SHOT_ALERT_M / 2);
  });
  it('an unseen enemy hears a normal shot, not a silenced one, at mid range', () => {
    const d = (SILENT_ALERT_M + SHOT_ALERT_M) / 2;
    expect(alertsAfterShot(loud, d, false)).toBe(0);
    expect(alertsAfterShot(loud, d, true)).toBe(1);
    expect(alertsAfterShot(quiet, d, true)).toBe(0);
  });
  it('a silenced shot is still heard close by', () => {
    expect(alertsAfterShot(quiet, SILENT_ALERT_M - 0.5, true)).toBe(1);
  });
});
