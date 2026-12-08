// CARRIER ESCAPED · NO BONUS: the carrier leaves the room when its clock runs out (the judge saw one left flying,
// and the room could not clear round it). Whether it had arrived or was still on its way, it is gone, and only the
// carrier: another hasted elite shooter of the room is never taken for it.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { spawnEnemy, applyAffix } from '../../src/sim/enemies';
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
