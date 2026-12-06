// When a room counts as cleared, and what the room may still do to the player
// outside a fight: the last kill's death is dealt with first (drops, splits,
// blasts), drops left on the floor are taken, and nothing hurts while the run is
// not fighting (the sim keeps stepping while a gun builds).

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { ORB_RADIUS, spawnEnemy } from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { Phase } from '../../src/game/run';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim, toNextRoom } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

function newRun(): Run {
  const interp = fakeInterpreter();
  return new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: interp.fn, calibrate: (r) => r });
}
function tick(run: Run): void {
  run.onSimEvents(run.sim.step(IDLE));
  run.update();
}
const living = (run: Run) => run.sim.targets.filter((t) => t.alive && t.kind !== 'dummy').length;

/**
 * Kills everything as it arrives. Before the last batch dies, `last` runs (it may add
 * to the room). Returns whether the run cleared in the very update that saw the last kill.
 */
function clearRoom(run: Run, last: (run: Run) => void): { clearedOnKill: boolean } {
  let lastDone = false;
  for (let i = 0; i < 60 * 60 && run.state.phase === 'fighting'; i++) {
    run.update();
    if (!lastDone && living(run) > 0 && run.enemiesLeft() === living(run)) { last(run); lastDone = true; }
    const ev: SimEvent[] = [];
    run.sim.killEnemies(ev);
    run.onSimEvents(ev);
    run.update();
    if (run.state.phase !== 'fighting') return { clearedOnKill: true };
    tick(run);
  }
  expect(run.state.phase).toBe('cleared');
  return { clearedOnKill: false };
}

describe('clearing a room', () => {
  it('waits for the last kill\'s death to be dealt with: a mini-boss\'s pip is taken, leftover orbs go', async () => {
    const run = newRun();
    await run.start(3, 0);
    await run.answer('a pistol');
    const { clearedOnKill } = clearRoom(run, (r) => {
      spawnEnemy(r.sim, 'chaser', [10, 0, -10], 1, 'miniboss');
      r.sim.player.pips = 2;
      r.sim.orbs.push({ id: r.sim.nextOrbId++, pos: [0, 10, -25], vel: [0, 0, 0.1], radius: ORB_RADIUS, age: 0 });
    });
    expect(clearedOnKill).toBe(false);
    expect(run.state.phase).toBe('cleared');
    // The mini-boss always drops a pip (others may have too).
    expect(run.sim.player.pips).toBeGreaterThanOrEqual(3);
    expect(worldOf(run.sim).drops).toHaveLength(0);
    expect(run.sim.orbs).toHaveLength(0);
    expect(worldOf(run.sim).blasts).toHaveLength(0);
  });

  it('waits for a VOLATILE blast to go off before the room clears', async () => {
    let blastPhase: Phase | null = null;
    const run2 = newRun();
    await run2.start(3, 0);
    await run2.answer('a pistol');
    const w = worldOf(run2.sim);
    let armed = false;
    for (let i = 0; i < 60 * 60 && run2.state.phase === 'fighting'; i++) {
      run2.update();
      if (!armed && living(run2) > 0 && run2.enemiesLeft() === living(run2)) { w.mods.explosive = true; armed = true; }
      const ev: SimEvent[] = [];
      run2.sim.killEnemies(ev);
      run2.onSimEvents(ev);
      run2.update();
      if (run2.state.phase !== 'fighting') break;
      run2.onSimEvents(run2.sim.step(IDLE));
      if (w.feed.some((f) => f.t === 'blast') && blastPhase === null) blastPhase = run2.state.phase;
      run2.update();
    }
    expect(armed).toBe(true);
    expect(blastPhase).toBe('fighting');
    expect(run2.state.phase).toBe('cleared');
  });
});

describe('no harm outside a fight', () => {
  it('the room is harmless while typing, building and cleared, and not while fighting', async () => {
    const run = newRun();
    await run.start(3, 0);
    expect(run.state.phase).toBe('typing');
    expect(worldOf(run.sim).mods.harmless).toBe(true);
    const building = run.answer('a pistol');
    expect(run.state.phase).toBe('building');
    expect(worldOf(run.sim).mods.harmless).toBe(true);
    await building;
    expect(run.state.phase).toBe('fighting');
    expect(worldOf(run.sim).mods.harmless).toBe(false);
    clearRoom(run, () => {});
    expect(worldOf(run.sim).mods.harmless).toBe(true);
    const next = run.answer('');
    expect(worldOf(run.sim).mods.harmless).toBe(true);
    await next;
    // The perk draft and the map between rooms: still harmless.
    expect(run.state.phase).toBe('between');
    expect(worldOf(run.sim).mods.harmless).toBe(true);
    toNextRoom(run);
    expect(run.state.room).toBe(2);
    expect(run.state.phase).toBe('fighting');
    expect(worldOf(run.sim).mods.harmless).toBe(false);
  });

  it('a lava tile under the player in a cleared room takes no pip', async () => {
    const run = newRun();
    await run.start(3, 0);
    await run.answer('a pistol');
    clearRoom(run, () => {});
    const p = run.sim.player.pos;
    worldOf(run.sim).hazards = [{ kind: 'lava', min: [p[0] - 2, p[2] - 2], max: [p[0] + 2, p[2] + 2] }];
    const pips = run.sim.player.pips;
    for (let i = 0; i < 120; i++) tick(run);
    expect(run.sim.player.pips).toBe(pips);
  });
});
