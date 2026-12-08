// CARRIER ESCAPED · NO BONUS: the carrier leaves the room when its clock runs out (the judge saw one left flying,
// and the room could not clear round it). Whether it had arrived or was still on its way, it is gone, and only the
// carrier: another hasted elite shooter of the room is never taken for it.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { CARRIER_VS_BLADE_MS, spawnEnemy, applyAffix } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import { STARTER, normalize } from '../../src/recipe/schema';
import { worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

async function carrierRoom(seed: number): Promise<Run> {
  const interp = fakeInterpreter();
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: interp.fn, calibrate: (r) => r });
  await run.start(seed, 0);
  await run.answer('a pistol');
  run.debugJump(2, 'challenge', 2, undefined, [], 'carrier');
  return run;
}
const tick = (run: Run) => { run.onSimEvents(run.sim.step(IDLE)); run.update(); };
const carriers = (run: Run) => run.sim.targets.filter((t) => t.alive && t.carrier);

describe('an escaped carrier leaves the room', () => {
  it('once its clock runs out the carrier is gone, and the room clears when the rest are dead', async () => {
    const run = await carrierRoom(5);
    expect(run.state.objective?.kind).toBe('carrier');
    // The player hides out of reach (the sim never lets the player die here: pips topped up).
    let saw = false;
    for (let i = 0; i < 60 * 60 && run.state.objective?.status === 'active'; i++) {
      run.sim.player.pips = 5;
      tick(run);
      if (carriers(run).length > 0) saw = true;
    }
    expect(saw).toBe(true);
    expect(run.state.objective?.status).toBe('failed');
    expect(carriers(run)).toHaveLength(0);
    expect(worldOf(run.sim).spawns.some((s) => s.carrier)).toBe(false);
    // The rest die: the room clears (nothing fleeing holds it open).
    for (let i = 0; i < 60 * 120 && run.state.phase === 'fighting'; i++) {
      run.sim.player.pips = 5;
      const ev: SimEvent[] = [];
      run.sim.killEnemies(ev);
      run.onSimEvents(ev);
      tick(run);
    }
    expect(run.state.phase).toBe('between');
  });

  it('a carrier still on its way when the clock runs out never arrives', async () => {
    const run = await carrierRoom(6);
    // Run the clock out before the carrier's spawn tell is over.
    tick(run);
    expect(worldOf(run.sim).spawns.some((s) => s.carrier)).toBe(true);
    const o = run.state.objective!;
    run.state.objective = { ...o, elapsedS: o.goal + 1, progress: o.goal };
    for (let i = 0; i < 120; i++) { run.sim.player.pips = 5; tick(run); }
    expect(run.state.objective?.status).toBe('failed');
    expect(carriers(run)).toHaveLength(0);
    expect(worldOf(run.sim).spawns.some((s) => s.carrier)).toBe(false);
  });

  it('another hasted elite shooter in the room is never taken for the carrier', async () => {
    const run = await carrierRoom(7);
    const id = spawnEnemy(run.sim, 'shooter', [5, 0, -5], 1, 'elite');
    applyAffix(run.sim, id, 'hasted');
    for (let i = 0; i < 180; i++) { run.sim.player.pips = 5; tick(run); }
    const other = run.sim.targets.find((t) => t.id === id)!;
    expect(other.carrier).toBeFalsy();
    expect(carriers(run)).toHaveLength(1);
  });
});

describe('a blade can run the carrier down', () => {
  function chase(kind: 'melee' | 'single'): number {
    const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
    s.setRecipe(normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind } }));
    s.player.pos = [0, 0, 0];
    s.player.invulnS = 1e9;
    const id = spawnEnemy(s, 'shooter', [0, 0, -6], 1, 'elite');
    applyAffix(s, id, 'hasted');
    const t = s.targets.find((x) => x.id === id)!;
    t.carrier = true;
    t.status.fear = 1e6;
    for (let i = 0; i < 60; i++) s.step(IDLE);
    const z0 = t.pos[2];
    for (let i = 0; i < 60; i++) s.step(IDLE);
    return Math.abs(t.pos[2] - z0);
  }
  it('it flees a blade no faster than CARRIER_VS_BLADE_MS (the player walks 8.5 m/s), a gun at its full haste', () => {
    expect(chase('melee')).toBeLessThanOrEqual(CARRIER_VS_BLADE_MS + 0.05);
    expect(chase('single')).toBeGreaterThan(CARRIER_VS_BLADE_MS + 0.5);
  });
});
