import { describe, expect, it } from 'vitest';
import { DUMMY_RESPAWN_S, DUMMY_SPOTS, Range, newGunText } from '../../src/game/range';
import { RANGE_LAYOUT } from '../../src/game/rooms';
import { gunDescription, type Interpreter } from '../../src/game/run';
import { budgetForRoom } from '../../src/balance/budget';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { DT } from '../../src/sim/sim';
import type { FireInput } from '../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

function range(interpret?: Interpreter) {
  const hud = fakeHud();
  const interp = fakeInterpreter();
  const budgets: number[] = [];
  const r = new Range({
    hud, interpretDeps: {}, makeSim, interpret: interpret ?? interp.fn,
    calibrate: (x, b) => { budgets.push(b); return x; },
  });
  return { r, hud, interp, budgets };
}

describe('newGunText', () => {
  it('reads "new " and "new:" as a fresh gun, anything else as a change', () => {
    expect(newGunText('new laser')).toBe('laser');
    expect(newGunText('New: laser rifle')).toBe('laser rifle');
    expect(newGunText('new:laser')).toBe('laser');
    expect(newGunText('newt cannon')).toBeNull();
    expect(newGunText('make it new')).toBeNull();
    // Nothing after it: an empty fresh gun.
    expect(newGunText('new:')).toBe('');
    expect(newGunText('new ')).toBe('');
    expect(newGunText('new')).toBe('');
  });
});

describe('Range', () => {
  it('has the range layout and six dummies', () => {
    const { r } = range();
    expect(r.layout).toBe(RANGE_LAYOUT);
    expect(r.sim.targets.filter((t) => t.kind === 'dummy')).toHaveLength(6);
    expect(r.sim.targets.map((t) => t.pos)).toEqual(DUMMY_SPOTS);
  });

  it('takes the run gun on enter; plain prompts change it, "new …" starts a fresh gun', async () => {
    const { r, hud, interp, budgets } = range();
    const gun = normalize({ ...STARTER, look: { ...STARTER.look, name: 'run gun' } });
    r.enter(gun, ['a pistol', 'faster']);
    expect(r.sim.recipe.look.name).toBe('run gun');
    expect(hud.lines).toEqual(['“a pistol”', '+ faster']);
    expect(hud.room).toBe('RANGE');
    expect(hud.enemies).toBeNull();

    await r.type('bouncy');
    expect(interp.calls.at(-1)).toEqual({ text: 'bouncy', previous: 'run gun' });
    expect(r.prompts).toEqual(['a pistol', 'faster', 'bouncy']);

    await r.type('new: laser');
    expect(interp.calls.at(-1)).toEqual({ text: 'laser', previous: undefined });
    expect(r.prompts).toEqual(['laser']);
    expect(hud.lines).toEqual(['“laser”']);
    expect(budgets.every((b) => b === budgetForRoom(1))).toBe(true);
  });

  it('shows prompts still building with an ellipsis, and a blank prompt changes nothing', async () => {
    const { r, hud, interp } = range();
    const p = r.type('heavy');
    expect(hud.lines).toEqual(['“heavy”…']);
    expect(hud.description).toMatch(/^Building…/);
    await p;
    expect(hud.lines).toEqual(['“heavy”']);
    const n = interp.calls.length;
    const res = await r.type('   ');
    expect(interp.calls).toHaveLength(n);
    expect(res.recipe).toBe(r.sim.recipe);
  });

  it('brings a dead dummy back after 3 s at its spot, and refills pips at 0', () => {
    const { r } = range();
    const tg = r.sim.targets[2]!;
    const events = [] as import('../../src/sim/types').SimEvent[];
    r.sim.killEnemies(events); // dummies are not enemies
    expect(tg.alive).toBe(true);
    tg.hp = 0; tg.alive = false; tg.pos = [9, 9, 9];
    const steps = Math.round(DUMMY_RESPAWN_S / DT);
    for (let i = 0; i < steps - 5; i++) { r.onSimEvents(r.sim.step(IDLE)); r.update(); }
    expect(tg.alive).toBe(false);
    for (let i = 0; i < 10; i++) { r.onSimEvents(r.sim.step(IDLE)); r.update(); }
    expect(tg.alive).toBe(true);
    expect(tg.pos).toEqual(DUMMY_SPOTS[2]);

    r.sim.player.pips = 1;
    const hurt = [] as import('../../src/sim/types').SimEvent[];
    r.sim.hurtPlayer(1, hurt);
    r.onSimEvents(hurt);
    expect(r.sim.player.pips).toBe(5);
  });

  it('a gun typed in the range never changes the run gun it was given', async () => {
    const { r } = range();
    const gun: Recipe = normalize({ ...STARTER, look: { ...STARTER.look, name: 'run gun' } });
    r.enter(gun, ['x']);
    await r.type('new rocket');
    expect(gun.look.name).toBe('run gun');
  });

  it('"new:" or "new" with nothing after it is blank: nothing builds, no empty prompt line', async () => {
    const { r, hud, interp } = range();
    const gun = normalize({ ...STARTER, look: { ...STARTER.look, name: 'run gun' } });
    r.enter(gun, ['a pistol']);
    for (const t of ['new:', 'new ', ' NEW : ', 'new']) {
      const res = await r.type(t);
      expect(res.recipe).toBe(r.sim.recipe);
    }
    expect(interp.calls).toHaveLength(0);
    expect(r.prompts).toEqual(['a pistol']);
    expect(hud.lines).toEqual(['“a pistol”']);
    expect(r.building).toBe(false);
  });

  it('caps the corner: the first prompt, "+N more" and the last four', () => {
    const { r, hud } = range();
    r.enter(normalize(STARTER), ['first gun', ...Array.from({ length: 9 }, (_, k) => `change ${k + 1}`)]);
    expect(hud.lines).toEqual(['“first gun”', '+5 more', '+ change 6', '+ change 7', '+ change 8', '+ change 9']);
  });
});

/** What the run leaves on the HUD while it has it. */
const RUN_HUD = { room: 'ROOM 3', lines: ['“run gun”', '+ faster'], description: 'run gun: test', enemies: 7, banner: 'Room 3 cleared — type one change' };

describe('Range: while the run has the HUD (inactive)', () => {
  it('a build that finishes while inactive leaves the HUD alone; reactivating repaints the range', async () => {
    const { r, hud } = range();
    const p = r.type('heavy');
    r.setActive(false);
    Object.assign(hud, RUN_HUD);
    await p;
    expect(r.prompts).toEqual(['heavy']);
    expect(hud).toMatchObject(RUN_HUD);
    r.setActive(true);
    expect(hud).toMatchObject({ room: 'RANGE', lines: ['“heavy”'], enemies: null, banner: null });
    expect(hud.description).toBe(gunDescription(r.sim.recipe, false));
  });

  it('a failed build while inactive leaves the HUD alone too', async () => {
    const { r, hud } = range(async () => { throw new Error('no gun'); });
    const p = r.type('heavy');
    r.setActive(false);
    Object.assign(hud, RUN_HUD);
    await expect(p).rejects.toThrow(/no gun/);
    expect(r.building).toBe(false);
    expect(hud).toMatchObject(RUN_HUD);
    r.setActive(true);
    expect(hud).toMatchObject({ room: 'RANGE', lines: [], enemies: null, banner: null });
  });

  it('entering while inactive paints nothing until it is made active', () => {
    const { r, hud } = range();
    r.setActive(false);
    Object.assign(hud, RUN_HUD);
    r.enter(normalize(STARTER), ['a pistol']);
    expect(hud).toMatchObject(RUN_HUD);
    r.setActive(true);
    expect(hud).toMatchObject({ room: 'RANGE', lines: ['“a pistol”'], enemies: null, banner: null });
  });
});

