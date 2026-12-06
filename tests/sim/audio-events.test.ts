// Sim events the audio engine reads: a bounce carries its count, an enemy's first notice of the
// player is one 'alert', and a pickup names its kind.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize } from '../../src/recipe/schema';
import { spawnEnemy } from '../../src/sim/enemies';
import { DT, Sim } from '../../src/sim/sim';
import type { AABB, SimEvent } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-12, 0, -12], max: [12, 8, 12] };
const IDLE = { held: false, pressed: false, reload: false };

describe('audio-facing sim events', () => {
  it('bounce events count up per shot', () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    sim.setRecipe(normalize({ ...STARTER, rules: [], projectile: { ...STARTER.projectile, speed: 40, lifeS: 3, flight: ['bouncing'] } }));
    const ns: number[] = [];
    for (let i = 0; i < 120; i++) {
      for (const e of sim.step({ held: i === 0, pressed: i === 0, reload: false })) if (e.t === 'bounce') ns.push(e.n ?? -1);
    }
    expect(ns.length).toBeGreaterThanOrEqual(2);
    expect(ns.slice(0, 2)).toEqual([1, 2]);
  });

  it('an enemy alerts once when it first notices the player', () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    sim.setRecipe(normalize(STARTER));
    sim.player.pips = 99;
    const id = spawnEnemy(sim, 'chaser', [0, 0, -10], 1);
    const alerts: SimEvent[] = [];
    for (let i = 0; i < 3 / DT; i++) for (const e of sim.step(IDLE)) if (e.t === 'alert') alerts.push(e);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ t: 'alert', target: id });
  });
});
