// A change slot is spent only by a change: "undo" gives back the change it undoes, and an edit that changes
// nothing ("NO CHANGE · ALREADY HOMING") costs nothing.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { fakeHud, makeSim } from './fakes';

async function cleared(gun: string, slots: number): Promise<Run> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(1, 0);
  await run.answer(gun);
  (run.state as { phase: string }).phase = 'cleared';
  run.state.changesLeft = slots;
  return run;
}

describe('change slots', () => {
  it('a change spends one; undo gives it back', async () => {
    const run = await cleared('pistol', 3);
    await run.answer('make it burn');
    expect(run.state.changesLeft).toBe(2);
    await run.answer('undo');
    expect(run.state.changesLeft).toBe(3);
    expect(run.state.phase).toBe('cleared');
  }, 60_000);

  it('an edit that changes nothing spends nothing (homing on a homing gun, "already" anything)', async () => {
    for (const [gun, edit] of [['homing pistol', 'make it homing'], ['red shotgun', 'make it red'], ['burning pistol', 'add burn']] as const) {
      const run = await cleared(gun, 2);
      const res = await run.answer(edit);
      expect(res.noChange, `${gun} + ${edit}`).toMatch(/^no change/);
      expect(run.state.changesLeft, `${gun} + ${edit}`).toBe(2);
      expect(run.state.phase).toBe('cleared');
    }
  }, 60_000);

  it('undo with nothing to undo spends nothing', async () => {
    const run = await cleared('pistol', 2);
    await run.answer('undo');
    expect(run.state.changesLeft).toBe(2);
  }, 60_000);

  it('a real change is never called no change ("3 barrels" after a bigger mag)', async () => {
    const run = await cleared('pistol', 4);
    await run.answer('poison');
    await run.answer('bigger mag');
    const before = run.sim.recipe;
    const res = await run.answer('3 barrels');
    if (JSON.stringify(run.sim.recipe) !== JSON.stringify(before)) expect(res.noChange).toBeUndefined();
    else expect(res.noChange).toMatch(/^no change/);
  }, 60_000);
});
