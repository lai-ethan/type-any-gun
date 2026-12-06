import { describe, expect, it } from 'vitest';
import { Run, clipPrompts, gunDescription, promptLines, type Interpreter, type Phase } from '../../src/game/run';
import { LIVE_CAP, MIN_SPAWN_DIST, layoutFor, wavesFor, type Layout } from '../../src/game/rooms';
import { EARLY_GAP_S, SPAWN_TELL_S } from '../../src/game/run';
import { BOUNTY_SCORE, kindOf, spawnEnemy } from '../../src/sim/enemies';
import { buff, perksOf } from '../../src/sim/buffs';
import { companionsOf, summon } from '../../src/sim/companions';
import { worldOf } from '../../src/sim/world';
import { budgetForRoom } from '../../src/balance/budget';
import { calibrate } from '../../src/balance/range';
import { interpret } from '../../src/interpret/index';
import { STARTER, normalize } from '../../src/recipe/schema';
import { DT, type Sim } from '../../src/sim/sim';
import type { FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim, type FakeHud, type FakeInterpreter } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const SEED = 3;

interface Rig {
  run: Run; hud: FakeHud; interp: FakeInterpreter; budgets: number[]; asks: string[];
  sims: { layout: Layout; seed: number }[]; phases: Phase[]; rooms: number[];
}

function rig(opts: { realInterpret?: boolean; realCalibrate?: boolean; interpret?: Interpreter } = {}): Rig {
  const hud = fakeHud();
  const interp = fakeInterpreter();
  const budgets: number[] = [];
  const asks: string[] = [];
  const sims: Rig['sims'] = [];
  const rooms: number[] = [];
  const run = new Run({
    hud,
    interpretDeps: {},
    makeSim(layout, seed) { sims.push({ layout, seed }); return makeSim(layout, seed); },
    interpret: opts.interpret ?? (opts.realInterpret ? interpret : interp.fn),
    calibrate: (r, b) => { budgets.push(b); return opts.realCalibrate ? calibrate(r, b) : r; },
    ask(label) { asks.push(label); },
    on: { onRoom() { rooms.push(run.state.room); } },
  });
  const r: Rig = { run, hud, interp, budgets, asks, sims, phases: [], rooms };
  return r;
}

const enemies = (s: Sim): Target[] => s.targets.filter((t) => t.alive && t.kind !== 'dummy');
const ofKind = (s: Sim, kind: string) => enemies(s).filter((t) => kindOf(t) === kind);
/** Steps for a telegraphed spawn to arrive. */
const ARRIVE = Math.ceil(SPAWN_TELL_S / DT) + 2;
const total = (room: number) => wavesFor(room).reduce((n, e) => n + e.count, 0);

/** One game tick as main.ts runs it: sim step, events to the run, run update. */
function tick(run: Run, n = 1): void {
  for (let i = 0; i < n; i++) {
    run.onSimEvents(run.sim.step(IDLE));
    run.update();
  }
}

/** debug.killAll as main.ts does it. */
function killAll(run: Run): void {
  run.update();
  const ev: SimEvent[] = [];
  run.sim.killEnemies(ev);
  run.onSimEvents(ev);
  run.update();
}

/** Kills everything as it arrives until the room is cleared. */
function clearRoom(run: Run): void {
  for (let i = 0; i < 60 * 40 && run.state.phase === 'fighting'; i++) {
    killAll(run);
    if (run.state.phase !== 'fighting') break;
    tick(run);
  }
  expect(run.state.phase).toBe('cleared');
}

/** From a fresh start, answers the first gun and clears rooms until `room` is being fought. */
async function reach(r: Rig, room: number): Promise<void> {
  await r.run.start(SEED, 1000);
  await r.run.answer('a pistol');
  while (r.run.state.room < room) {
    clearRoom(r.run);
    await r.run.answer(`change ${r.run.state.room}`);
  }
  expect(r.run.state.phase).toBe('fighting');
}

describe('Run: one room', () => {
  it('goes typing → building → fighting → cleared → building → next room fighting', async () => {
    const r = rig();
    const { run, hud } = r;
    await run.start(SEED, 1000);
    expect(run.state).toMatchObject({ phase: 'typing', room: 1, prompts: [], kills: 0, seed: SEED, startedAt: 1000 });
    expect(r.asks).toEqual(['Describe your gun']);
    expect(run.prompt()).toBe('Describe your gun');
    expect(hud.room).toBe('ROOM 1');
    expect(run.layout).toBe(layoutFor(SEED, 1));
    expect(run.sim.player.pos).toEqual(layoutFor(SEED, 1).playerStart);
    // While the first gun builds the player holds the starter.
    expect(run.sim.recipe).toEqual(normalize(STARTER));

    const building = run.answer('a pistol');
    expect(run.state.phase).toBe('building');
    expect(run.prompt()).toBeNull();
    await building;
    expect(run.state.phase).toBe('fighting');
    expect(run.sim.recipe.look.name).toBe('a pistol');
    expect(run.state.recipe.look.name).toBe('a pistol');

    tick(run, 2);
    // Telegraphed first: the warning shows, the chasers arrive SPAWN_TELL_S later.
    expect(ofKind(run.sim, 'chaser')).toHaveLength(0);
    expect(worldOf(run.sim).telegraphs.filter((t) => t.kind === 'spawn')).toHaveLength(4);
    expect(hud.enemies).toBe(total(1));
    tick(run, ARRIVE);
    expect(ofKind(run.sim, 'chaser')).toHaveLength(4);
    clearRoom(run);
    expect(run.state.phase).toBe('cleared');
    expect(run.state.kills).toBe(total(1));
    expect(run.state.score).toBeGreaterThan(0);
    expect(hud.enemies).toBe(0);
    expect(hud.banner).toBe('Room 1 cleared — type one change');
    expect(r.asks.at(-1)).toBe('Room 1 cleared — type one change');
    expect(run.prompt()).toBe('Room 1 cleared — type one change');

    const firstSim = run.sim;
    const change = run.answer('faster');
    expect(run.state.phase).toBe('building');
    expect(run.state.room).toBe(1);
    await change;
    expect(run.state.phase).toBe('fighting');
    expect(run.state.room).toBe(2);
    expect(run.sim).not.toBe(firstSim);
    expect(run.layout).toBe(layoutFor(SEED, 2));
    expect(r.sims.at(-1)!.layout).toBe(layoutFor(SEED, 2));
    expect(run.sim.cfg.solids).toBe(layoutFor(SEED, 2).solids);
    expect(run.sim.player.pos).toEqual(layoutFor(SEED, 2).playerStart);
    expect(run.sim.liveShots).toBe(0);
    expect(run.sim.recipe.look.name).toBe('faster');
    expect(hud.room).toBe('ROOM 2');
    expect(hud.banner).toBeNull();
    expect(r.rooms).toEqual([1, 2]);
  });

  it('does not take an answer while fighting or building', async () => {
    const { run } = rig();
    await run.start(SEED, 0);
    const p = run.answer('a pistol');
    await expect(run.answer('another')).rejects.toThrow(/building/);
    await p;
    await expect(run.answer('change')).rejects.toThrow(/fighting/);
  });

  it('a blank first gun builds nothing and asks again', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    await r.run.answer('  ');
    expect(r.run.state.phase).toBe('typing');
    expect(r.interp.calls).toHaveLength(0);
    expect(r.asks).toEqual(['Describe your gun', 'Describe your gun']);
  });
});

describe('Run: prompts and building', () => {
  it('the prompts list grows by one per change and never loses the first prompt', async () => {
    const r = rig();
    await reach(r, 1);
    expect(r.run.state.prompts).toEqual(['a pistol']);
    expect(r.hud.lines).toEqual(['“a pistol”']);
    clearRoom(r.run);
    const p = r.run.answer('bouncy');
    // Pending while it builds, with an ellipsis.
    expect(r.hud.lines).toEqual(['“a pistol”', '+ bouncy…']);
    expect(r.hud.description).toMatch(/^Building…/);
    await p;
    expect(r.run.state.prompts).toEqual(['a pistol', 'bouncy']);
    expect(r.hud.lines).toEqual(['“a pistol”', '+ bouncy']);
    clearRoom(r.run);
    await r.run.answer('explodes');
    expect(r.run.state.prompts).toEqual(['a pistol', 'bouncy', 'explodes']);
    expect(r.hud.lines).toEqual(['“a pistol”', '+ bouncy', '+ explodes']);
  });

  it('the first prompt makes a new gun, each change is read against the current gun', async () => {
    const r = rig();
    await reach(r, 3);
    expect(r.interp.calls).toEqual([
      { text: 'a pistol', previous: undefined },
      { text: 'change 1', previous: 'a pistol' },
      { text: 'change 2', previous: 'change 1' },
    ]);
  });

  it('calibrates each gun at budgetForRoom of the room it is for', async () => {
    const r = rig();
    await reach(r, 4);
    expect(r.budgets).toEqual([budgetForRoom(1), budgetForRoom(2), budgetForRoom(3), budgetForRoom(4)]);
  });

  it('a blank change keeps the rule set, re-calibrated to the next room', async () => {
    const r = rig({ realInterpret: true, realCalibrate: true });
    await r.run.start(SEED, 0);
    // The first gun comes from the real matcher; give it a rule it must keep.
    await r.run.answer('pistol that explodes on hit');
    const before = r.run.state.recipe;
    expect(before.rules.length).toBeGreaterThan(0);
    clearRoom(r.run);
    await r.run.answer('');
    const after = r.run.state.recipe;
    expect(r.run.state.room).toBe(2);
    expect(after.rules.map((x) => [x.trigger, x.effect.kind])).toEqual(before.rules.map((x) => [x.trigger, x.effect.kind]));
    expect(after.emitter.kind).toBe(before.emitter.kind);
    expect(r.run.state.prompts).toEqual(['pistol that explodes on hit']);
    expect(r.budgets).toEqual([budgetForRoom(1), budgetForRoom(2)]);
  }, 30_000);
});

describe('Run: waves', () => {
  it('spawns each wave entry at its atS of room time, swarm counts as individual robots', async () => {
    const r = rig();
    await reach(r, 3);
    const run = r.run;
    run.sim.player.invulnS = 1e9; // keep the player alive while the clock runs
    expect(run.state.modifiers).toEqual([]); // so the counts below are the table's
    tick(run, ARRIVE);
    // 8 swarm = one group; the shooters wait for 5 s (plus the telegraph).
    expect(ofKind(run.sim, 'swarm')).toHaveLength(8);
    expect(ofKind(run.sim, 'shooter')).toHaveLength(0);
    expect(run.enemiesLeft()).toBe(total(3));
    expect(r.hud.enemies).toBe(total(3));
    expect(wavesFor(3)[1]).toMatchObject({ kind: 'shooter', count: 2, atS: 5 });
    while (run.fightClock() < 5 + SPAWN_TELL_S - 2 * DT) tick(run);
    expect(ofKind(run.sim, 'shooter')).toHaveLength(0);
    tick(run, 4);
    expect(ofKind(run.sim, 'shooter')).toHaveLength(2);
  });

  it('counts room time from the start of the fight, so time spent typing or paused skips nothing', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    tick(r.run, 600); // ten seconds walking about with the box closed
    expect(enemies(r.run.sim)).toHaveLength(0);
    await r.run.answer('a pistol');
    expect(r.run.fightClock()).toBe(0);
    clearRoom(r.run);
    await r.run.answer('x');
    r.run.sim.player.invulnS = 1e9;
    tick(r.run);
    // Not stepping the sim (text box open, pause) stops room time: nothing arrives.
    for (let i = 0; i < 100; i++) r.run.update();
    expect(enemies(r.run.sim)).toHaveLength(0);
    expect(r.run.fightClock()).toBeCloseTo(DT, 9);
  });

  it('spawns enemies at layout spawn points at least 8 m from where the player is', async () => {
    const r = rig();
    await reach(r, 2);
    const run = r.run;
    run.sim.player.invulnS = 1e9;
    const spawns = run.layout.spawns;
    // Stand on a spawn point while the shooters are telegraphed and arrive.
    const stand: Vec3 = [spawns[0]![0], 0, spawns[0]![2]];
    while (run.fightClock() < 5 - 2 * DT) { tick(run); run.sim.player.pos = [...stand]; }
    let fresh: Target[] = [];
    for (let i = 0; i < ARRIVE + 5 && fresh.length === 0; i++) {
      run.onSimEvents(run.sim.step(IDLE));
      run.sim.player.pos = [...stand];
      run.update();
      fresh = ofKind(run.sim, 'shooter');
    }
    expect(fresh).toHaveLength(2);
    for (const t of fresh) {
      expect(Math.hypot(t.pos[0] - stand[0], t.pos[2] - stand[2])).toBeGreaterThanOrEqual(MIN_SPAWN_DIST);
      // At a spawn point (it has moved for one step since).
      expect(spawns.some((p) => Math.hypot(p[0] - t.pos[0], p[2] - t.pos[2]) < 0.2)).toBe(true);
    }
  });

  it('room 8 contains the boss and is labelled BOSS', async () => {
    const r = rig();
    await reach(r, 8);
    expect(r.hud.room).toBe('BOSS');
    tick(r.run, ARRIVE);
    expect(ofKind(r.run.sim, 'boss')).toHaveLength(1);
    expect(r.run.state.boss).toMatchObject({ phase: 1 });
  }, 30_000);

  it('overtime rooms keep escalating', async () => {
    const r = rig();
    await reach(r, 9);
    expect(r.hud.room).toBe('ROOM 9');
    r.run.sim.player.invulnS = 1e9;
    expect(r.run.state.modifiers.length).toBeGreaterThanOrEqual(1);
    tick(r.run, ARRIVE);
    const first = wavesFor(9)[0]!;
    const double = r.run.state.modifiers.includes('double') ? 2 : 1;
    expect(ofKind(r.run.sim, first.kind).length).toBe(Math.min(first.count * double, LIVE_CAP));
    expect(total(9)).toBeGreaterThan(total(5));
    expect(r.budgets.at(-1)).toBe(budgetForRoom(9));
  }, 30_000);
});

describe('Run: live cap', () => {
  it('keeps at most LIVE_CAP enemies alive (and arriving) and sends the rest as others die', async () => {
    expect(LIVE_CAP).toBe(40);
    expect(total(20)).toBeGreaterThan(2 * LIVE_CAP); // why the cap exists
    const r = rig();
    await reach(r, 13);
    const run = r.run;
    const due = run.enemiesLeft();
    expect(due).toBeGreaterThan(LIVE_CAP);
    const killsBefore = run.state.kills;
    run.sim.player.invulnS = 1e9;
    let most = 0;
    while (run.fightClock() < 30) {
      tick(run);
      run.sim.player.invulnS = 1e9;
      most = Math.max(most, enemies(run.sim).length);
    }
    expect(most).toBeGreaterThan(LIVE_CAP - 8);
    expect(most).toBeLessThanOrEqual(LIVE_CAP);
    expect(run.enemiesLeft()).toBe(due);
    clearRoom(run);
    // Splitters add their splitlings on top of the count that was due.
    expect(run.state.kills - killsBefore).toBeGreaterThanOrEqual(due);
  }, 60_000);

  it('rooms bring the next entry early once they are emptied', async () => {
    const r = rig();
    await reach(r, 1);
    const run = r.run;
    tick(run, ARRIVE);
    killAll(run);
    // Chasers were due at 7 s; with the room empty they are telegraphed EARLY_GAP_S later.
    const at = run.sim.time;
    while (worldOf(run.sim).spawns.length === 0 && run.sim.time - at < 10) tick(run);
    expect(run.sim.time - at).toBeLessThanOrEqual(EARLY_GAP_S + 2 * DT);
    expect(run.sim.time).toBeLessThan(5);
  });
});

describe('Run: pips and death', () => {
  it('pips carry over between rooms, not refilled', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.sim.player.pips = 2;
    clearRoom(r.run);
    // A pip dropped in the room is taken at the clear (endFight); nothing else changes them.
    const atClear = r.run.sim.player.pips;
    expect(atClear).toBeLessThan(5);
    await r.run.answer('x');
    expect(r.run.state.room).toBe(2);
    expect(r.run.sim.player.pips).toBe(atClear);
  });

  it('+1 pip after the boss, capped at 5', async () => {
    for (const [before, after] of [[3, 4], [5, 5]] as const) {
      const r = rig();
      await reach(r, 8);
      r.run.sim.player.pips = before;
      // Only the boss's own pip: no drops (an elite's heart would add one by chance).
      worldOf(r.run.sim).mods.dropChance = 0;
      clearRoom(r.run);
      expect(r.run.sim.player.pips).toBe(after);
      await r.run.answer('x');
      expect(r.run.state.room).toBe(9);
      expect(r.run.sim.player.pips).toBe(after);
    }
  }, 60_000);

  it('death at 0 pips sets dead, says so, stops spawning and takes no answer', async () => {
    const r = rig();
    await reach(r, 2);
    tick(r.run, ARRIVE);
    const before = enemies(r.run.sim).length;
    expect(before).toBe(4);
    const ev: SimEvent[] = [];
    r.run.sim.hurtPlayer(5, ev);
    r.run.onSimEvents(ev);
    expect(r.run.state.phase).toBe('dead');
    expect(r.hud.banner).toBe('You died in room 2 · press Enter to type a new gun');
    expect(r.run.prompt()).toBeNull();
    // Even if something kept stepping, nothing more arrives (the shooters were due at 5 s).
    for (let i = 0; i < 60 * 12; i++) tick(r.run);
    expect(ofKind(r.run.sim, 'shooter')).toHaveLength(0);
    expect(r.run.state.phase).toBe('dead');
    await expect(r.run.answer('x')).rejects.toThrow(/dead/);
  });

  it('tells the listener once when the run dies, with the final state (the death card)', async () => {
    const dead: { phase: string; room: number; prompts: string[] }[] = [];
    const hud = fakeHud();
    const run = new Run({
      hud, interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (x) => x,
      on: { onDead: (st) => dead.push({ phase: st.phase, room: st.room, prompts: [...st.prompts] }) },
    });
    await run.start(SEED, 0);
    await run.answer('a pistol');
    const ev: SimEvent[] = [];
    run.sim.hurtPlayer(5, ev);
    run.onSimEvents(ev);
    run.update();
    expect(dead).toEqual([{ phase: 'dead', room: 1, prompts: ['a pistol'] }]);
  });

  it('a gun that finishes building after the player died is dropped', async () => {
    const r = rig();
    await reach(r, 1);
    clearRoom(r.run);
    const p = r.run.answer('late');
    const ev: SimEvent[] = [];
    r.run.sim.hurtPlayer(5, ev);
    r.run.onSimEvents(ev);
    await p;
    expect(r.run.state.phase).toBe('dead');
    expect(r.run.state.room).toBe(1);
    expect(r.run.state.prompts).toEqual(['a pistol']);
  });

  it('restarting after death resets the run', async () => {
    const r = rig();
    await reach(r, 3);
    const ev: SimEvent[] = [];
    r.run.sim.hurtPlayer(5, ev);
    r.run.onSimEvents(ev);
    expect(r.run.state.phase).toBe('dead');
    await r.run.start(77, 5000);
    expect(r.run.state).toMatchObject({ phase: 'typing', room: 1, prompts: [], kills: 0, seed: 77, startedAt: 5000 });
    expect(r.run.state.recipe).toEqual(normalize(STARTER));
    expect(r.run.sim.player.pips).toBe(5);
    expect(r.run.layout).toBe(layoutFor(77, 1));
    expect(enemies(r.run.sim)).toHaveLength(0);
    expect(r.hud).toMatchObject({ room: 'ROOM 1', banner: null, lines: [], enemies: null });
    expect(r.asks.at(-1)).toBe('Describe your gun');
    await r.run.answer('again');
    expect(r.interp.calls.at(-1)).toEqual({ text: 'again', previous: undefined });
  });
});

/** What the range leaves on the HUD while it has it. */
const RANGE_HUD = { room: 'RANGE', lines: ['“range gun”'], description: 'range gun: test', enemies: null, banner: null };

describe('Run: while the range has the HUD (inactive)', () => {
  it('a first gun that finishes building while inactive leaves the HUD alone; reactivating repaints the run', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    const p = r.run.answer('a pistol');
    r.run.setActive(false);
    Object.assign(r.hud, RANGE_HUD);
    await p;
    expect(r.run.state.phase).toBe('fighting');
    expect(r.hud).toMatchObject(RANGE_HUD);
    const asks = r.asks.length;
    r.run.setActive(true);
    expect(r.hud).toMatchObject({ room: 'ROOM 1', lines: ['“a pistol”'], enemies: total(1), banner: null });
    expect(r.hud.description).toBe(gunDescription(r.run.sim.recipe, false));
    expect(r.asks).toHaveLength(asks); // fighting: nothing to ask
  });

  it('a change that finishes while inactive loads the next room without touching the HUD', async () => {
    const r = rig();
    await reach(r, 1);
    clearRoom(r.run);
    const p = r.run.answer('bouncy');
    r.run.setActive(false);
    Object.assign(r.hud, RANGE_HUD);
    await p;
    expect(r.run.state.room).toBe(2);
    expect(r.hud).toMatchObject(RANGE_HUD);
    r.run.setActive(true);
    expect(r.hud).toMatchObject({ room: 'ROOM 2', lines: ['“a pistol”', '+ bouncy'], banner: null, enemies: r.run.enemiesLeft() });
    expect(r.hud.enemies).toBe(wavesFor(2).reduce((n, e) => n + e.count, 0));
  });

  it('a failed build while inactive asks again only once the run is active', async () => {
    const fail: Interpreter = async () => { throw new Error('no gun'); };
    const r = rig({ interpret: fail });
    await r.run.start(SEED, 0);
    expect(r.asks).toEqual(['Describe your gun']);
    const p = r.run.answer('a pistol');
    r.run.setActive(false);
    Object.assign(r.hud, RANGE_HUD);
    await expect(p).rejects.toThrow(/no gun/);
    expect(r.run.state.phase).toBe('typing');
    expect(r.asks).toEqual(['Describe your gun']);
    expect(r.hud).toMatchObject(RANGE_HUD);
    r.run.setActive(true);
    expect(r.asks).toEqual(['Describe your gun', 'Describe your gun']);
    expect(r.hud).toMatchObject({ room: 'ROOM 1', lines: [], banner: null, enemies: null });
  });

  it('reactivating asks the question still owed: the change after a cleared room', async () => {
    const r = rig();
    await reach(r, 1);
    clearRoom(r.run);
    r.run.setActive(false);
    Object.assign(r.hud, RANGE_HUD);
    r.run.setActive(true);
    expect(r.asks.at(-1)).toBe('Room 1 cleared — type one change');
    expect(r.hud.banner).toBe('Room 1 cleared — type one change');
    expect(r.hud.room).toBe('ROOM 1');
  });
});

describe('Run: fight time (the death card)', () => {
  it('counts sim time of fights only, summed over rooms: not typing, building or walking about first', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    tick(r.run, 600); // ten seconds before the first gun is typed
    await r.run.answer('a pistol');
    expect(r.run.state.fightS).toBe(0);
    r.run.sim.player.invulnS = 1e9;
    tick(r.run, 120);
    let steps = 120;
    while (r.run.state.phase === 'fighting') { killAll(r.run); if (r.run.state.phase !== 'fighting') break; tick(r.run); steps++; }
    expect(r.run.state.phase).toBe('cleared');
    // Sim seconds, not the room clock (which jumps ahead when a wave comes early).
    expect(r.run.state.fightS).toBeCloseTo(steps * DT, 6);
    tick(r.run, 300); // walking about in the cleared room
    await r.run.answer('x');
    r.run.sim.player.invulnS = 0;
    tick(r.run, 60);
    const ev: SimEvent[] = [];
    r.run.sim.player.invulnS = 0;
    r.run.sim.hurtPlayer(5, ev);
    r.run.onSimEvents(ev);
    expect(r.run.state.phase).toBe('dead');
    expect(r.run.state.fightS).toBeCloseTo((steps + 60) * DT, 6);
  });
});

describe('clipPrompts (the HUD corner and the death card)', () => {
  it('keeps the first line, a "+N more" line and the last four once at least two would be hidden', () => {
    const all = promptLines(['first gun', ...Array.from({ length: 9 }, (_, k) => `change ${k + 1}`)], []);
    expect(clipPrompts(all)).toEqual(['“first gun”', '+5 more', '+ change 6', '+ change 7', '+ change 8', '+ change 9']);
    expect(clipPrompts(all.slice(0, 6))).toEqual(all.slice(0, 6)); // only one would hide: all show
    expect(clipPrompts(all.slice(0, 7))).toEqual([all[0], '+2 more', ...all.slice(3, 7)]);
    expect(clipPrompts([])).toEqual([]);
  });

  it('caps the run HUD corner, a change still building staying in view', async () => {
    const r = rig();
    await reach(r, 1);
    for (let i = 1; i <= 7; i++) { clearRoom(r.run); await r.run.answer(`change ${i}`); }
    expect(r.hud.lines).toEqual(['“a pistol”', '+3 more', '+ change 4', '+ change 5', '+ change 6', '+ change 7']);
    clearRoom(r.run);
    const p = r.run.answer('late one');
    expect(r.hud.lines.at(-1)).toBe('+ late one…');
    expect(r.hud.lines).toHaveLength(6);
    await p;
  }, 30_000);
});


describe('read notes under the description', () => {
  it('the HUD shows how words outside the lexicon were read, hidden while building and cleared on a new run', async () => {
    const r = rig({ realInterpret: true });
    await r.run.start(SEED, 0);
    await r.run.answer('a frigid zesty pistol');
    expect(r.hud.readNotes).toEqual(expect.arrayContaining(['frigid → ice']));
    expect(r.hud.readNotes.some((n) => n.startsWith('zesty →') && n.endsWith('(guess)'))).toBe(true);
    await r.run.start(SEED, 0);
    expect(r.hud.readNotes).toEqual([]);
  });
});

describe('Run: what carries from room to room', () => {
  it('run-long perks (bonus pips, spare lives, ramp) carry into the next room; a new run starts fresh', async () => {
    const r = rig();
    await reach(r, 1);
    const perks = perksOf(r.run.sim);
    perks.bonusPips = 1; perks.lives = 1; perks.ramp = 1.3;
    clearRoom(r.run);
    await r.run.answer('x');
    expect(r.run.state.room).toBe(2);
    expect(perksOf(r.run.sim)).toMatchObject({ bonusPips: 1, lives: 1, ramp: 1.3 });
    await r.run.start(SEED + 1, 0);
    await r.run.answer('a pistol');
    expect(perksOf(r.run.sim)).toMatchObject({ bonusPips: 0, lives: 0, ramp: 1 });
  });

  it('timed pickups banked at a clear wait near the start of the next fight, for the player to take', async () => {
    const r = rig();
    await reach(r, 1);
    worldOf(r.run.sim).drops.push({ id: 99, kind: 'overcharge', pos: [5, 0.5, 5], ageS: 0 });
    clearRoom(r.run);
    expect(perksOf(r.run.sim).banked).toContain('overcharge');
    await r.run.answer('x');
    expect(r.run.state.phase).toBe('fighting');
    expect(perksOf(r.run.sim).banked).toEqual([]);
    const start = r.run.sim.player.pos;
    const back = worldOf(r.run.sim).drops.find((d) => d.kind === 'overcharge' && Math.hypot(d.pos[0] - start[0], d.pos[2] - start[2]) < 4);
    expect(back).toBeDefined();
    expect(back!.placed).toBe(true);
    expect(r.run.sim.damageBoostS).toBe(0);
  });

  it('every room places 1-3 pickups on its ledges, the same for the same seed', async () => {
    const counts: number[] = [];
    for (const pass of [0, 1]) {
      const r = rig();
      await reach(r, 1);
      for (let room = 1; room <= 4; room++) {
        // Not counting banked pickups put back near the start.
        const st = r.run.layout.playerStart;
        const n = worldOf(r.run.sim).drops.filter((d) => d.placed && Math.hypot(d.pos[0] - st[0], d.pos[2] - st[2]) > 3.5).length;
        if (pass === 0) counts.push(n); else expect(n).toBe(counts[room - 1]);
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(3);
        clearRoom(r.run);
        await r.run.answer('x');
      }
    }
  }, 60_000);

  it('the boss pip is capped at the max pips with bonus pips counted', async () => {
    const r = rig();
    await reach(r, 8);
    perksOf(r.run.sim).bonusPips = 1;
    r.run.sim.player.pips = 5;
    worldOf(r.run.sim).mods.dropChance = 0;
    clearRoom(r.run);
    expect(r.run.sim.player.pips).toBe(6);
  }, 60_000);

  it('companions do not follow the player out of a cleared room', async () => {
    const r = rig();
    await reach(r, 1);
    summon(r.run.sim, 'summonPet', 1, 10, [0, 0, 0], []);
    expect(companionsOf(r.run.sim)).toHaveLength(1);
    clearRoom(r.run);
    expect(companionsOf(r.run.sim)).toHaveLength(0);
  });
});

describe('Run: score from the gun', () => {
  async function killScore(scoreBuff: boolean): Promise<number> {
    const r = rig();
    await reach(r, 1);
    if (scoreBuff) buff(r.run.sim, 'score', 10, 1);
    const id = spawnEnemy(r.run.sim, 'chaser', [0, 0, -10], 1);
    const before = r.run.state.score;
    r.run.onSimEvents([{ t: 'kill', target: id, pos: [0, 0, -10] }]);
    return r.run.state.score - before;
  }

  it('kills score double while a score boost runs', async () => {
    const plain = await killScore(false);
    expect(plain).toBeGreaterThan(0);
    expect(await killScore(true)).toBe(plain * 2);
  });

  it('a bounty pays its own points, not a pickup\'s', async () => {
    const r = rig();
    await reach(r, 1);
    const before = r.run.state.score;
    worldOf(r.run.sim).feed.push({ t: 'pickup', pos: [0, 0, 0], kind: 'bounty', value: BOUNTY_SCORE });
    r.run.update();
    expect(r.run.state.score - before).toBe(BOUNTY_SCORE);
  });
});
