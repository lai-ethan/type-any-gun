import { describe, expect, it } from 'vitest';
import { DUMMY_RESPAWN_S, DUMMY_SPOTS, Range, newGunText, strafeX } from '../../src/game/range';
import { ARENA_BOUNDS, RANGE_DUMMIES, RANGE_LAYOUT } from '../../src/game/rooms';
import { gunDescription, type Interpreter } from '../../src/game/run';
import { budgetForRoom } from '../../src/balance/budget';
import { TUNING_STEP } from '../../src/game/gunbudget';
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
  it('has the range layout and its dummies', () => {
    const { r } = range();
    expect(r.layout).toBe(RANGE_LAYOUT);
    expect(r.sim.targets.filter((t) => t.kind === 'dummy')).toHaveLength(RANGE_DUMMIES.length);
    expect(r.sim.targets.map((t) => t.pos)).toEqual(DUMMY_SPOTS);
  });

  it('is laid out for testing guns at the 60 m scale', () => {
    const start = RANGE_LAYOUT.playerStart;
    const flat = (p: readonly number[]) => Math.hypot(p[0]! - start[0], p[2]! - start[2]);
    const lane = RANGE_DUMMIES.filter((d) => d.label.endsWith(' m')).map((d) => flat(d.pos));
    // Dummies near and far: 5 m to at least 35 m.
    expect(Math.min(...lane)).toBeLessThanOrEqual(5.5);
    expect(Math.max(...lane)).toBeGreaterThanOrEqual(35);
    // A cluster of at least four within 1.5 m of its middle.
    const cluster = RANGE_DUMMIES.filter((d) => d.label === 'cluster');
    expect(cluster.length).toBeGreaterThanOrEqual(4);
    for (const d of cluster) expect(Math.hypot(d.pos[0] - cluster[0]!.pos[0], d.pos[2] - cluster[0]!.pos[2])).toBeLessThanOrEqual(1.5);
    // A wall at least 3 m high and 10 m long to bounce shots off.
    expect(RANGE_LAYOUT.solids.some((b) => b.max[1] >= 3 && Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) >= 10)).toBe(true);
    // Every dummy is inside the arena and clear of every solid.
    for (const d of RANGE_DUMMIES) {
      expect(Math.abs(d.pos[0])).toBeLessThan(ARENA_BOUNDS.max[0] - 1);
      expect(Math.abs(d.pos[2])).toBeLessThan(ARENA_BOUNDS.max[2] - 1);
      for (const b of RANGE_LAYOUT.solids) {
        const inside = d.pos[0] > b.min[0] - 0.6 && d.pos[0] < b.max[0] + 0.6 && d.pos[2] > b.min[2] - 0.6 && d.pos[2] < b.max[2] + 0.6
          && d.pos[1] - 0.6 < b.max[1];
        expect(inside, d.label).toBe(false);
      }
    }
  });

  it('moves the strafing dummy side to side, with a velocity, and never the others', () => {
    const { r } = range();
    const i = RANGE_DUMMIES.findIndex((d) => d.strafe);
    expect(i).toBeGreaterThanOrEqual(0);
    const d = RANGE_DUMMIES[i]!;
    const tg = r.sim.targets[i]!;
    const still = r.sim.targets[0]!;
    const xs: number[] = [];
    for (let k = 0; k < Math.round(d.strafe!.periodS / DT); k++) {
      r.onSimEvents(r.sim.step(IDLE)); r.update();
      xs.push(tg.pos[0]);
      expect(tg.pos[0]).toBeCloseTo(strafeX(d, r.sim.time), 9);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(d.strafe!.amp * 1.8);
    expect(Math.abs(tg.vel[0])).toBeGreaterThan(0);
    expect(still.pos).toEqual(DUMMY_SPOTS[0]);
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
    // Room 1's budget; an edit earns its tuning (gunbudget.ts), a new gun starts without.
    expect(budgets.filter((b) => b === budgetForRoom(1) * (1 + TUNING_STEP)).length).toBeGreaterThan(0);
    expect(budgets.at(-1)).toBe(budgetForRoom(1));
    expect(budgets.every((b) => b === budgetForRoom(1) || b === budgetForRoom(1) * (1 + TUNING_STEP))).toBe(true);
  });

  it('shows prompts still building with an ellipsis, and a blank prompt changes nothing', async () => {
    const { r, hud, interp } = range();
    const p = r.type('heavy');
    expect(hud.lines).toEqual(['“heavy”…']);
    expect(hud.description).toMatch(/^BUILDING /);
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

