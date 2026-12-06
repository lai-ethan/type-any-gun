// An edit that replaces ideas drops their ledger rows; "undo" restores the exact armed gun and ledger.

import { describe, expect, it } from 'vitest';
import { Range } from '../../src/game/range';
import { Run } from '../../src/game/run';
import { calibrate } from '../../src/balance/range';
import { composeBudget, rowNames, withoutReplaced, type Budget } from '../../src/balance/ledger';
import { GunHistory, nextLedger, wasUndo } from '../../src/game/gunbudget';
import { interpret } from '../../src/interpret/index';
import { UNDO_DEPTH } from '../../src/recipe/schema';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { fakeHud, makeSim } from './fakes';

const row = (words: string, cost: number, base = false) => ({ words, became: words, cost, share: 0, kind: 'effect' as const, ...(base ? { base: true } : {}) });

describe('ledger: replaced rows', () => {
  it('matches a row to a replaced idea by stem', () => {
    expect(rowNames('bee revolver', ['bees'])).toBe(true);
    expect(rowNames('explosive rounds', ['explosions'])).toBe(true);
    expect(rowNames('homing', ['homing'])).toBe(true);
    expect(rowNames('big magazine', ['bees', 'homing'])).toBe(false);
  });

  it('withoutReplaced drops the rows; a dropped base row becomes "the gun before"', () => {
    const b: Budget = { total: 100, spent: 100, items: [row('revolver', 40, true), row('homing', 30), row('big magazine', 30)] };
    const out = withoutReplaced(b, ['revolver', 'homing']);
    expect(out.items.map((x) => x.words)).toEqual(['the gun before', 'big magazine']);
    expect(out.items[0]!.base).toBe(true);
    expect(withoutReplaced(b, [])).toBe(b);
  });

  it('composeBudget hands a replaced row\'s share to what is left, never shows it', () => {
    const prev: Budget = { total: 100, spent: 100, items: [row('pistol', 50, true), row('poison', 50)] };
    const edit: Budget = { total: 108, spent: 108, items: [row('Poison Pistol', 60, true), row('make it fire', 48)] };
    const c = composeBudget(prev, edit, ['poison']);
    expect(c.items.map((x) => x.words)).toEqual(['pistol', 'make it fire']);
    expect(c.items.reduce((a, x) => a + x.cost, 0)).toBe(108);
    expect(nextLedger(prev, edit, true, 108, ['poison'])!.items.some((x) => x.words === 'poison')).toBe(false);
  });

  it('GunHistory keeps UNDO_DEPTH states, newest last', () => {
    const h = new GunHistory<number>();
    for (let i = 0; i < UNDO_DEPTH + 3; i++) h.push(i);
    expect(h.size).toBe(UNDO_DEPTH);
    expect(h.peek()).toBe(UNDO_DEPTH + 2);
    expect(h.pop()).toBe(UNDO_DEPTH + 2);
    expect(h.size).toBe(UNDO_DEPTH - 1);
  });

  it('wasUndo reads interpret()\'s undo', async () => {
    const a = await interpret('poison pistol', undefined, {});
    const b = await interpret('make it a sniper', a.recipe, {});
    const u = await interpret('undo', b.recipe, {});
    expect(wasUndo(u)).toBe(true);
    expect(wasUndo(b)).toBe(false);
  }, 30_000);
});

function realRange() {
  const hud = fakeHud();
  const r = new Range({ hud, interpretDeps: {}, makeSim, interpret, calibrate });
  return { r, hud };
}

describe('Range: replace then undo', () => {
  it('a replacing edit drops the old rows; undo puts back the exact armed gun and panel', async () => {
    const { r, hud } = realRange();
    await r.type('homing bee revolver');
    await r.type('big magazine');
    const armed = r.sim.recipe;
    const panel = hud.budget!;
    expect(panel.items.some((x) => /homing/.test(x.words))).toBe(true);
    const res = await r.type('make it a sniper');
    expect(res.replaced ?? []).toEqual(expect.arrayContaining(['revolver', 'homing']));
    const words = hud.budget!.items.map((x) => x.words.toLowerCase());
    expect(words.some((w) => /homing/.test(w))).toBe(false);
    expect(words.some((w) => /revolver/.test(w))).toBe(false);
    expect(words.some((w) => /big magazine/.test(w))).toBe(true);
    await r.type('undo');
    expect(r.sim.recipe).toEqual(armed);
    expect(hud.budget!.items).toEqual(panel.items);
    expect(hud.budget!.total).toBe(panel.total);
  }, 60_000);
});

describe('Run: undo', () => {
  it('restores the exact armed gun, its ledger and tuning', async () => {
    const hud = fakeHud();
    const run = new Run({ hud, interpretDeps: {}, makeSim, interpret, calibrate, ask() {} });
    await run.start(3, 0);
    await run.answer('homing revolver');
    // Clear the room so changes are asked for.
    const IDLE: FireInput = { held: false, pressed: false, reload: false };
    for (let i = 0; i < 60 * 120 && run.state.phase === 'fighting'; i++) {
      run.sim.player.invulnS = 1e9;
      run.update();
      const ev: SimEvent[] = [];
      run.sim.killEnemies(ev);
      run.onSimEvents(ev);
      run.update();
      if (run.state.phase !== 'fighting') break;
      run.onSimEvents(run.sim.step(IDLE));
      run.update();
    }
    expect(run.state.phase).toBe('cleared');
    run.state.changesLeft = 3;
    const armed = run.sim.recipe;
    const total = run.budgetTotal();
    const panel = hud.budget!;
    const res = await run.answer('make it a sniper');
    expect(run.budgetTotal()).toBeGreaterThan(total);
    expect(res.replaced ?? []).toContain('revolver');
    expect(hud.budget!.items.some((x) => /revolver/i.test(x.words))).toBe(false);
    await run.answer('undo');
    expect(run.sim.recipe).toEqual(armed);
    expect(run.budgetTotal()).toBe(total);
    expect(hud.budget!.items).toEqual(panel.items);
  }, 90_000);
});
