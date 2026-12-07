// The run and the range read an edit the same way: both hand the interpreter the gun as it was typed (not as a
// room calibrated it), so the same edit on the same gun reads the same in both. Ruling: "make it a X" replaces
// the old THING's rules; a property typed earlier (homing) stays.

import { describe, expect, it } from 'vitest';
import { Run, type Interpreter } from '../../src/game/run';
import { Range } from '../../src/game/range';
import { fakeHud, makeSim } from './fakes';
import { interpret } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

/** An interpreter that records what it was asked to read onto. */
function spy(): { fn: Interpreter; calls: { text: string; previous: Recipe | undefined; read: Recipe }[] } {
  const calls: { text: string; previous: Recipe | undefined; read: Recipe }[] = [];
  const fn: Interpreter = async (text, previous, deps) => {
    const res = await interpret(text, previous, deps);
    calls.push({ text, previous, read: res.recipe });
    return res;
  };
  return { fn, calls };
}

async function inRun(steps: readonly string[]) {
  const s = spy();
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: s.fn });
  await run.start(1, 0);
  for (const [i, t] of steps.entries()) {
    if (i > 0) await run.applyEdit(t);
    else await run.answer(t);
  }
  return { run, calls: s.calls };
}

async function inRange(steps: readonly string[]) {
  const s = spy();
  const r = new Range({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: s.fn });
  for (const t of steps) await r.type(t);
  return { range: r, calls: s.calls };
}

const shape = (r: Recipe) => ({ name: r.look.name, cls: r.cls, frame: r.look.frame, flight: [...r.projectile.flight].sort(),
  thing: r.projectile.thing, object: r.look.object, rules: r.rules.map((x) => `${x.trigger}:${x.effect.kind}`).sort(), emitter: r.emitter,
  damage: r.projectile.damage, speed: r.projectile.speed, colours: [r.look.primary, r.look.secondary] });

// One powerful idea each: the run caps its start gun (startcap.ts), the range does not.
const PAIRS = [
  ['homing revolver', 'make it a sniper'], ['bee shotgun', 'make it a sniper'], ['poison smg', 'make it a shotgun'],
  ['boomerang gun', 'make it a frisbee'], ['explosive pistol', 'add homing'], ['flamethrower', 'make it a shotgun'],
  ['snake gun', 'double the damage'], ['bee revolver', 'make it a snake'], ['rapid fire pistol', 'make it a frisbee'],
  ['minigun', 'fire three at once'], ['sniper rifle', 'add homing'], ['homing bee gun', 'make it a duck'],
] as const;

describe('run and range read an edit the same way', () => {
  it.each(PAIRS)('%s >> %s: both read the edit onto the gun as typed, and read the same gun', async (a, b) => {
    const { calls: runCalls } = await inRun([a, b]);
    const { calls: rangeCalls } = await inRange([a, b]);
    const typed = (await interpret(a, undefined, {})).recipe;
    const runEdit = runCalls.find((c) => c.text === b)!;
    const rangeEdit = rangeCalls.find((c) => c.text === b)!;
    expect(shape(runEdit.previous!)).toEqual(shape(typed));
    expect(shape(rangeEdit.previous!)).toEqual(shape(typed));
    expect(shape(rangeEdit.read)).toEqual(shape(runEdit.read));
  }, 60_000);

  it.each(PAIRS)('%s >> %s: in the range after entering from the run, the edit reads onto the run\'s typed gun', async (a, b) => {
    const { run, calls: runCalls } = await inRun([a, b]);
    const { run: run0 } = await inRun([a]);
    const s = spy();
    const range = new Range({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: s.fn });
    range.enter(run0.state.recipe, run0.state.prompts, run0.typedGun);
    await range.type(b);
    expect(shape(s.calls[0]!.previous!)).toEqual(shape(run0.typedGun));
    expect(shape(s.calls[0]!.read)).toEqual(shape(runCalls.find((c) => c.text === b)!.read));
    expect(shape(run.typedGun)).toEqual(shape(s.calls[0]!.read));
  }, 60_000);

  it('"make it a sniper" on a homing revolver keeps the homing the player typed, in both', async () => {
    const { run } = await inRun(['homing revolver', 'make it a sniper']);
    const { range } = await inRange(['homing revolver', 'make it a sniper']);
    for (const r of [run.state.recipe, range.sim.recipe]) {
      expect(r.cls).toBe('sniper');
      expect(r.projectile.flight).toContain('homing');
    }
  }, 60_000);

  it('undo in the range goes back to the gun as typed before the edit', async () => {
    const s = spy();
    const range = new Range({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: s.fn });
    await range.type('bee revolver');
    await range.type('make it a snake');
    await range.type('undo');
    await range.type('add homing');
    const last = s.calls.at(-1)!;
    expect(last.previous!.projectile.thing).toBe('bee');
    expect(shape(last.previous!)).toEqual(shape((await interpret('bee revolver', undefined, {})).recipe));
  }, 60_000);
});
