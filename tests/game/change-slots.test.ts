// A change that changes nothing ("NO CHANGE · ALREADY HOMING") leaves the gun as it is (so it is never offered
// as a PICK A CHANGE card), and a real change is never called no change.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { fakeHud, makeSim } from './fakes';

async function held(gun: string): Promise<Run> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(1, 0);
  await run.answer(gun);
  return run;
}

describe('no-change edits', () => {
  it('an edit that changes nothing leaves the gun and the prompts alone (homing on a homing gun, "already" anything)', async () => {
    for (const [gun, edit] of [['homing pistol', 'make it homing'], ['red shotgun', 'make it red'], ['burning pistol', 'add burn']] as const) {
      const run = await held(gun);
      const before = run.sim.recipe;
      const res = await run.applyEdit(edit);
      expect(res.noChange, `${gun} + ${edit}`).toMatch(/^no change/);
      expect(run.sim.recipe).toEqual(before);
      expect(run.state.prompts).toEqual([gun]);
    }
  }, 60_000);

  it('a real change is never called no change ("3 barrels" after a bigger mag)', async () => {
    const run = await held('pistol');
    await run.applyEdit('poison');
    await run.applyEdit('bigger mag');
    const before = run.sim.recipe;
    const res = await run.applyEdit('3 barrels');
    if (JSON.stringify(run.sim.recipe) !== JSON.stringify(before)) expect(res.noChange).toBeUndefined();
    else expect(res.noChange).toMatch(/^no change/);
  }, 60_000);
});
