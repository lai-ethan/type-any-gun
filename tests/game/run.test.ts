// The Run on the progression layer: a room is set up by runstate (roomSetup: the
// node's layout, the plan's wave rows, the gun's budget, the room's scaling and
// objective), cleared into runstate (clearRoom: scrap, healing, PICK A CHANGE), and the
// screens between rooms (pick, map, workshop, rest, cache) go through the Run so
// the sim, the tally and the hooks follow.

import { describe, expect, it } from 'vitest';
import {
  Run, clipPrompts, compactPrompts, gunDescription, promptLines, tuneFor, type Interpreter, type Phase,
} from '../../src/game/run';
import { MIN_SPAWN_DIST, LAYOUTS, entryUnits, layoutNamed, type Layout } from '../../src/game/rooms';
import { ACT_DOOR_FIRE_MUL, ACT_HP_TRIM, EARLY_GAP_S, SPAWN_TELL_S, actHpRamp } from '../../src/game/run';
import { ACT_SPECS, ONBOARD_GUARD_ROOMS, OPENER_FIRE_MUL, STEPS_PER_ACT, bossFor, roomSetup, liveCapAt, roomUnitsAt, liveWeight } from '../../src/game/progress/index';
import { BOUNTY_SCORE, LAST_STAND_S, kindOf, shieldBlocks, spawnEnemy } from '../../src/sim/enemies';
import { buff, buffsOf, perksOf } from '../../src/sim/buffs';
import { companionsOf, summon } from '../../src/sim/companions';
import { worldOf } from '../../src/sim/world';
import { dealDamage } from '../../src/sim/effect-handlers';
import { calibrate } from '../../src/balance/range';
import { TUNING_MAX } from '../../src/game/gunbudget';
import { interpret } from '../../src/interpret/index';
import { STARTER, normalize } from '../../src/recipe/schema';
import { DT, type Sim } from '../../src/sim/sim';
import type { FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim, toNextRoom, type FakeHud, type FakeInterpreter } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const SEED = 3;

interface Rig {
  run: Run; hud: FakeHud; interp: FakeInterpreter; budgets: number[]; asks: string[];
  sims: { layout: Layout; seed: number }[]; phases: Phase[]; rooms: number[];
}

const heals: number[] = [];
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
    on: { onRoom() { rooms.push(run.state.room); }, onClearHeal(n) { heals.push(n); } },
  });
  return { run, hud, interp, budgets, asks, sims, phases: [], rooms };
}

const enemies = (s: Sim): Target[] => s.targets.filter((t) => t.alive && t.kind !== 'dummy');
const ofKind = (s: Sim, kind: string) => enemies(s).filter((t) => kindOf(t) === kind);
/** Steps for a telegraphed spawn to arrive. */
const ARRIVE = Math.ceil(SPAWN_TELL_S / DT) + 2;
// A splitter counts its splitlings, and so does a splitting elite (rooms.ts entryUnits).
const units = (run: Run) => run.roomWaves().reduce((n, e) => n + (e.kind === 'boss' ? 0 : entryUnits(e)), 0);
/** The node's layout as the run loads it. */
const nodeLayout = (run: Run) => layoutNamed(roomSetup(run.progress).layout ?? bossFor(run.progress.act).arena) ?? LAYOUTS[0]!;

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

/** Kills everything as it arrives until the room is cleared (or the run moves on). */
function clearRoom(run: Run): void {
  for (let i = 0; i < 60 * 120 && run.state.phase === 'fighting'; i++) {
    run.sim.player.invulnS = 1e9;
    killAll(run);
    if (run.state.phase !== 'fighting') break;
    tick(run);
  }
  expect(run.state.phase).not.toBe('fighting');
}

/** Takes the first card of each pick and walks the screens to the next room. */
async function next(run: Run): Promise<void> {
  await toNextRoom(run);
}

/** From a fresh start, answers the first gun and clears rooms until combat room `room` is being fought. */
async function reach(r: Rig, room: number): Promise<void> {
  await r.run.start(SEED, 1000);
  await r.run.answer('a pistol');
  while (r.run.state.room < room) {
    clearRoom(r.run);
    await next(r.run);
  }
  expect(r.run.state.phase).toBe('fighting');
}

describe('Run: one room and the screens after it', () => {
  it('typing → building → fighting → PICK A CHANGE → map → next room', async () => {
    const r = rig();
    const { run, hud } = r;
    await run.start(SEED, 1000);
    expect(run.state).toMatchObject({ phase: 'typing', room: 1, act: 1, step: 0, kind: 'fight', prompts: [], kills: 0, seed: SEED, startedAt: 1000 });
    expect(r.asks).toEqual(['TYPE ANY GUN']);
    expect(run.prompt()).toBe('TYPE ANY GUN');
    expect(hud.room).toBe('ACT I · 1/5 · 0 scrap');
    expect(run.layout).toBe(nodeLayout(run));
    expect(run.sim.player.pos).toEqual(run.layout.playerStart);
    // While the first gun builds the player holds the starter.
    expect(run.sim.recipe).toEqual(normalize(STARTER));
    // Act I's first room is plain: its plan's rows, no modifiers.
    const plan = roomSetup(run.progress).plan.rows;

    const building = run.answer('a pistol');
    expect(run.state.phase).toBe('building');
    expect(run.prompt()).toBeNull();
    await building;
    expect(run.state.phase).toBe('fighting');
    expect(run.sim.recipe.look.name).toBe('a pistol');
    expect(run.state.modifiers).toEqual([]);
    expect(run.roomWaves().map((w) => [w.kind, w.count, w.atS])).toEqual(plan.map((w) => [w.kind, w.count, w.atS]));
    expect(hud.enemies).toBe(run.enemiesLeft());

    clearRoom(run);
    expect(run.state.phase).toBe('between');
    expect(run.state.kills).toBeGreaterThan(0);
    expect(run.state.score).toBeGreaterThan(0);
    expect(run.progress.scrap).toBeGreaterThan(0);
    expect(hud.enemies).toBeNull();
    // No typing after the start gun: the clear opens PICK A CHANGE.
    expect(run.prompt()).toBeNull();
    expect(r.asks).toEqual(['TYPE ANY GUN']);
    expect(run.progress.phase).toBe('pick');
    expect(run.screen()).toBe('pick');

    const firstSim = run.sim;
    const cards = await run.offersReady();
    expect(cards).toHaveLength(3);
    expect(new Set(cards!.map((c) => c.cat)).size).toBe(3);
    // Each card says what it does (its stat rows may be none: an effect changes no number).
    for (const c of cards!) expect(c.say.length).toBeGreaterThan(0);
    run.pick(0);
    expect(run.state.phase).toBe('between');
    expect(run.screen()).toBe('map');
    expect(run.sim).toBe(firstSim);
    expect(run.state.prompts).toEqual(['a pistol', cards![0]!.title]);

    await toNextRoom(run, ['fight']);
    expect(run.state).toMatchObject({ phase: 'fighting', room: 2, act: 1, step: 1 });
    expect(run.sim).not.toBe(firstSim);
    expect(run.layout).toBe(nodeLayout(run));
    expect(r.sims.at(-1)!.layout).toBe(run.layout);
    expect(run.sim.cfg.solids).toBe(run.layout.solids);
    expect(run.sim.player.pos).toEqual(run.layout.playerStart);
    expect(run.sim.liveShots).toBe(0);
    expect(hud.room).toBe(`ACT I · 2/5 · ${run.progress.scrap} scrap`);
    expect(hud.banner).toBeNull();
    expect(r.rooms).toEqual([1, 2]);
  });

  it('takes no answer while fighting, building or between rooms', async () => {
    const r = rig();
    const { run } = r;
    await run.start(SEED, 0);
    const p = run.answer('a pistol');
    await expect(run.answer('another')).rejects.toThrow(/building/);
    await p;
    await expect(run.answer('change')).rejects.toThrow(/fighting/);
    clearRoom(run);
    await expect(run.answer('x')).rejects.toThrow(/between/);
    expect(() => run.pickPerk('nope')).toThrow();
  });

  it('a blank first gun builds nothing and asks again', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    await r.run.answer('  ');
    expect(r.run.state.phase).toBe('typing');
    expect(r.interp.calls).toHaveLength(0);
    expect(r.asks).toEqual(['TYPE ANY GUN', 'TYPE ANY GUN']);
  });

  it('a start bonus opens its draft before the first room; the gun is asked for after it', async () => {
    const r = rig();
    await r.run.start(SEED, 0, { startBonus: 'head-start' });
    expect(r.run.progress.phase).toBe('draft');
    expect(r.run.state.phase).toBe('between');
    expect(r.run.screen()).toBe('draft');
    expect(r.asks).toEqual([]);
    r.run.pickPerk(r.run.progress.draft!.offers[0]!);
    await toNextRoom(r.run);
    expect(r.run.state.phase).toBe('typing');
    expect(r.run.state.room).toBe(1);
    expect(r.asks.at(-1)).toBe('TYPE ANY GUN');
  });
});

describe('Run: prompts and building', () => {
  it('the prompts list grows by one per pick and never loses the first prompt; the HUD corner stays one line', async () => {
    const r = rig();
    await reach(r, 1);
    expect(r.run.state.prompts).toEqual(['a pistol']);
    expect(r.hud.lines).toEqual(['“a pistol”']);
    clearRoom(r.run);
    const a = (await r.run.offersReady())![0]!.title;
    await next(r.run);
    expect(r.run.state.prompts).toEqual(['a pistol', a]);
    expect(r.hud.lines).toEqual(['“a pistol” +1 change']);
    clearRoom(r.run);
    const b = (await r.run.offersReady())![0]!.title;
    await next(r.run);
    expect(r.run.state.prompts).toEqual(['a pistol', a, b]);
    expect(r.hud.lines).toEqual(['“a pistol” +2 changes']);
  });

  it('the first prompt makes a new gun; each card is read against the current gun', async () => {
    const r = rig();
    await reach(r, 3);
    expect(r.interp.calls[0]).toEqual({ text: 'a pistol', previous: undefined });
    expect(r.interp.calls.slice(1).every((c) => c.previous !== undefined)).toBe(true);
  });

  it('arms the gun in each room at that room\'s budget (roomSetup), which grows through the act', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    await r.run.answer('a pistol');
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      const b = roomSetup(r.run.progress).budget;
      // At the room's budget × the run's tuning (each change taken grows it a little).
      expect(r.budgets.at(-1)! / b).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(r.budgets.at(-1)! / b).toBeLessThanOrEqual(1 + TUNING_MAX + 1e-9);
      seen.push(b);
      clearRoom(r.run);
      await next(r.run);
    }
    expect(seen[3]!).toBeGreaterThan(seen[0]!);
  });

  it('the rule set is kept through a pick, re-calibrated to the next room', async () => {
    const r = rig({ realInterpret: true, realCalibrate: true });
    await r.run.start(SEED, 0);
    await r.run.answer('pistol that explodes on hit');
    const before = r.run.state.recipe;
    expect(before.rules.length).toBeGreaterThan(0);
    clearRoom(r.run);
    await next(r.run);
    const after = r.run.state.recipe;
    expect(r.run.state.room).toBe(2);
    for (const x of before.rules) expect(after.rules.some((y) => y.trigger === x.trigger && y.effect.kind === x.effect.kind)).toBe(true);
    expect(r.budgets.at(-1)! / roomSetup(r.run.progress).budget).toBeGreaterThanOrEqual(1 - 1e-9);
  }, 30_000);

  it('a clear gives picksPerClear picks plus any extra picks, one screen after another', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.progress = { ...r.run.progress, extraPicks: 1 };
    clearRoom(r.run);
    expect(r.run.progress.pick).toMatchObject({ left: 2 });
    await r.run.offersReady();
    r.run.pick(1);
    expect(r.run.progress.phase).toBe('pick');
    await r.run.offersReady();
    r.run.pick(0);
    expect(r.run.progress.phase).toBe('map');
    expect(r.run.state.prompts).toHaveLength(3);
    expect(r.run.progress.extraPicks).toBe(0);
  });
});

describe('Run: rooms from the progression', () => {
  it('spawns each wave entry at its atS of room time; counts room time from the fight\'s start', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    tick(r.run, 600); // ten seconds walking about with the box closed
    expect(enemies(r.run.sim)).toHaveLength(0);
    await r.run.answer('a pistol');
    expect(r.run.fightClock()).toBe(0);
    r.run.sim.player.invulnS = 1e9;
    const waves = r.run.roomWaves();
    const later = waves.find((w) => w.atS > 2)!;
    expect(later).toBeDefined();
    while (r.run.fightClock() < later.atS - 2 * DT) { tick(r.run); r.run.sim.player.invulnS = 1e9; }
    expect(r.run.waveProgress().due).toBeLessThan(waves.length);
    tick(r.run, 2);
    expect(r.run.waveProgress().due).toBeGreaterThan(new Set(waves.filter((w) => w.atS < later.atS).map((w) => w.atS)).size);
    // Not stepping the sim (text box open, pause) stops room time.
    const at = r.run.fightClock();
    for (let i = 0; i < 100; i++) r.run.update();
    expect(r.run.fightClock()).toBe(at);
  });

  it('spawns enemies at layout spawn points at least 8 m from where the player is', async () => {
    const r = rig();
    await reach(r, 2);
    const run = r.run;
    const spawns = run.layout.spawns;
    const stand: Vec3 = [spawns[0]![0], 0, spawns[0]![2]];
    let fresh: Target[] = [];
    for (let i = 0; i < 60 * 30 && fresh.length === 0; i++) {
      run.sim.player.invulnS = 1e9;
      run.sim.player.pos = [...stand];
      run.onSimEvents(run.sim.step(IDLE));
      run.sim.player.pos = [...stand];
      run.update();
      fresh = enemies(run.sim);
    }
    expect(fresh.length).toBeGreaterThan(0);
    for (const t of fresh) {
      expect(Math.hypot(t.pos[0] - stand[0], t.pos[2] - stand[2])).toBeGreaterThanOrEqual(MIN_SPAWN_DIST - 0.5);
    }
  });

  it('every room stays inside MAX_ROOM_UNITS, and its tune carries the act\'s enemy multipliers', async () => {
    for (const act of [1, 2, 3] as const) {
      const r = rig();
      await reach(r, 1);
      for (const step of [0, 2, 4]) {
        r.run.debugJump(act, 'fight', step, undefined, ['double']);
        expect(r.run.state).toMatchObject({ phase: 'fighting', act, step });
        expect(units(r.run)).toBeLessThanOrEqual(roomUnitsAt(act, step));
        const t = worldOf(r.run.sim).tune;
        expect(t.enemyHpMul).toBeCloseTo(ACT_SPECS[act].enemyHpMul * ACT_HP_TRIM[act]! * actHpRamp(act, step) * r.run.gunHpMul * r.run.mods.enemyHpMul, 9);
        // The run's first room (act I step 0) shoots slower still (acts.ts OPENER_FIRE_MUL).
        // Acts II and III's first room shoots a little slower too (run.ts ACT_DOOR_FIRE_MUL).
        expect(t.enemyFireRateMul).toBeCloseTo(ACT_SPECS[act].enemyFireMul * r.run.mods.enemyFireRateMul * (act === 1 && step === 0 ? OPENER_FIRE_MUL : act > 1 && step === 0 ? ACT_DOOR_FIRE_MUL : 1), 9);
        expect(t.burstPips).toBe(ACT_SPECS[act].burstPips);
        expect(t.summonBudget).toBe(roomUnitsAt(act, step) - units(r.run));
      }
    }
  });

  it('keeps at most the act\'s live cap alive (and arriving) and sends the rest as others die', async () => {
    const r = rig();
    // Seed 24's act III step 5 fight, doubled, sends 44 enemies.
    await r.run.start(24, 0);
    await r.run.answer('a pistol');
    const run = r.run;
    run.debugJump(3, 'fight', 4, undefined, ['double']);
    const due = run.enemiesLeft();
    const cap = liveCapAt(3, 4);
    expect(due).toBeGreaterThan(cap);
    expect(due).toBeLessThanOrEqual(roomUnitsAt(3, 4));
    let most = 0;
    while (run.fightClock() < 40) {
      run.sim.player.invulnS = 1e9;
      tick(run);
      // Every body counts against the cap (a swarm unit and a splitling too).
      most = Math.max(most, enemies(run.sim).reduce((n, t) => n + liveWeight(kindOf(t)), 0));
    }
    expect(most).toBeGreaterThan(cap - 4);
    expect(most).toBeLessThanOrEqual(cap);
    const killsBefore = run.state.kills;
    clearRoom(run);
    expect(run.state.kills - killsBefore).toBeGreaterThanOrEqual(due - most);
  }, 60_000);

  it('rooms bring the next entry early once they are emptied', async () => {
    const r = rig();
    await reach(r, 1);
    const run = r.run;
    tick(run, ARRIVE);
    killAll(run);
    const at = run.sim.time;
    while (worldOf(run.sim).spawns.length === 0 && run.sim.time - at < 10) tick(run);
    expect(run.sim.time - at).toBeLessThanOrEqual(EARLY_GAP_S + 2 * DT);
  });

  it('a challenge room starts its objective (a pad to hold for holdPad); the HUD line names it', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.debugJump(1, 'challenge', 2);
    expect(r.run.state.kind).toBe('challenge');
    expect(r.run.state.objective).not.toBeNull();
    expect(r.run.state.objective!.status).toBe('active');
    expect(r.run.objectiveText()).toBeTruthy();
    if (r.run.state.objective!.kind === 'holdPad') expect(r.run.pad).not.toBeNull();
  });

  it('depth and the HUD label follow progress on screens too: a workshop at step 4, then the map with the boss next', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.debugJump(1, 'workshop', 4);
    expect(r.run.depth()).toEqual({ act: 1, step: 4 });
    expect(r.run.roomLabel()).toMatch(/^ACT I · 5\/5 · /);
    r.run.debugJump(1, 'boss');
    expect(r.run.depth().step).toBe(5);
    expect(r.run.roomLabel()).toMatch(/BOSS/);
  });

  it('a Buffer chip starts each room with a shield charge', async () => {
    const r = rig();
    await r.run.start(SEED, 0, { chips: ['buffer'] });
    await r.run.answer('a pistol');
    expect(buffsOf(r.run.sim).armor).toBe(1);
    clearRoom(r.run);
    await next(r.run);
    expect(buffsOf(r.run.sim).armor).toBe(1);
  });

  it('the boss room after step 5 holds the act\'s boss, labelled BOSS, with its name on the bar', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.debugJump(1, 'boss');
    expect(r.run.state).toMatchObject({ kind: 'boss', step: STEPS_PER_ACT });
    expect(r.hud.room).toMatch(/^ACT I · BOSS/);
    r.run.sim.player.invulnS = 1e9;
    tick(r.run, ARRIVE);
    expect(ofKind(r.run.sim, 'boss')).toHaveLength(1);
    expect(r.run.state.boss).toMatchObject({ phase: 1, name: bossFor(1).name });
  });

  it('clearing act I\'s boss heals 2 pips (capped) and opens act II\'s map after the pick', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.debugJump(1, 'boss');
    r.run.sim.player.pips = 2;
    r.run.progress = { ...r.run.progress, health: { ...r.run.progress.health, pips: 2, patches: 0 } };
    worldOf(r.run.sim).mods.dropChance = 0;
    clearRoom(r.run);
    expect(r.run.sim.player.pips).toBe(4);
    expect(r.run.progress.health.pips).toBe(4);
    await next(r.run);
    expect(r.run.state.act).toBe(2);
    expect(r.run.state.step).toBe(0);
  }, 30_000);

  it('clearing act III\'s boss wins at once: no change to type, no draft, straight to the victory', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.debugJump(3, 'boss');
    const asked = r.asks.length;
    worldOf(r.run.sim).mods.dropChance = 0;
    clearRoom(r.run);
    expect(r.run.state.phase).toBe('won');
    expect(r.run.progress.phase).toBe('won');
    expect(r.run.screen()).toBe('won');
    expect(r.asks.length).toBe(asked);
    expect(r.run.summary.won).toBe(true);
  }, 30_000);
});

describe('Run: pips and death', () => {
  it('pips carry over between rooms; a clear heals a whole pip', async () => {
    const r = rig();
    await reach(r, 1);
    r.run.sim.player.pips = 2;
    worldOf(r.run.sim).mods.dropChance = 0;
    clearRoom(r.run);
    const h = r.run.progress.health;
    expect(r.run.sim.player.pips).toBe(h.pips);
    expect(h.pips).toBe(3);
    expect(h.patches).toBeCloseTo(0, 6);
    // The HUD hears of it (main.ts toasts "+1 HEALTH").
    expect(heals.at(-1)).toBe(1);
    await next(r.run);
    expect(r.run.state.room).toBe(2);
    expect(r.run.sim.player.pips).toBe(3);
  });

  it('the run\'s first rooms never end it: a lethal hit leaves one health (acts.ts ONBOARD_GUARD_ROOMS)', async () => {
    const r = rig();
    await reach(r, ONBOARD_GUARD_ROOMS);
    const ev: SimEvent[] = [];
    r.run.sim.hurtPlayer(99, ev);
    r.run.onSimEvents(ev);
    r.run.update();
    expect(r.run.state.phase).toBe('fighting');
    expect(r.run.sim.player.pips).toBe(1);
    expect(r.run.progress.health.pips).toBe(1);
  });

  it('death at 0 pips sets dead, says where, stops spawning and takes no answer', async () => {
    const r = rig();
    // Past the onboarding rooms (which never end a run).
    await reach(r, ONBOARD_GUARD_ROOMS + 1);
    const ev: SimEvent[] = [];
    r.run.sim.hurtPlayer(99, ev);
    r.run.onSimEvents(ev);
    expect(r.run.state.phase).toBe('dead');
    expect(r.run.progress.phase).toBe('dead');
    expect(r.hud.banner).toMatch(/^DEAD · ACT I · ROOM \d+ · ENTER$/);
    expect(r.run.prompt()).toBeNull();
    const before = enemies(r.run.sim).length + worldOf(r.run.sim).spawns.length;
    for (let i = 0; i < 60 * 12; i++) tick(r.run);
    expect(enemies(r.run.sim).length).toBeLessThanOrEqual(before);
    await expect(r.run.answer('x')).rejects.toThrow(/dead/);
    expect(r.run.summary.won).toBe(false);
  });

  it('tells the listener once when the run dies, with the final state (the death card)', async () => {
    const dead: { phase: string; room: number; prompts: string[] }[] = [];
    const run = new Run({
      hud: fakeHud(), interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (x) => x,
      on: { onDead: (st) => dead.push({ phase: st.phase, room: st.room, prompts: [...st.prompts] }) },
    });
    await run.start(SEED, 0);
    await run.answer('a pistol');
    // Past the onboarding rooms (which never end a run).
    while (run.state.room <= ONBOARD_GUARD_ROOMS) run.debugJump(1, 'fight', 3);
    const ev: SimEvent[] = [];
    run.sim.hurtPlayer(99, ev);
    run.onSimEvents(ev);
    run.update();
    expect(dead).toEqual([{ phase: 'dead', room: ONBOARD_GUARD_ROOMS + 1, prompts: ['a pistol'] }]);
  });

  it('a gun that finishes building after the player died is dropped', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    const p = r.run.answer('late');
    const ev: SimEvent[] = [];
    r.run.sim.player.invulnS = 0;
    r.run.sim.hurtPlayer(99, ev);
    r.run.onSimEvents(ev);
    await p;
    expect(r.run.state.phase).toBe('dead');
    expect(r.run.state.prompts).toEqual([]);
  });

  it('restarting after death resets the run', async () => {
    const r = rig();
    await reach(r, 3);
    const ev: SimEvent[] = [];
    r.run.sim.hurtPlayer(99, ev);
    r.run.onSimEvents(ev);
    expect(r.run.state.phase).toBe('dead');
    await r.run.start(77, 5000);
    expect(r.run.state).toMatchObject({ phase: 'typing', room: 1, act: 1, step: 0, prompts: [], kills: 0, seed: 77, startedAt: 5000 });
    expect(r.run.state.recipe).toEqual(normalize(STARTER));
    expect(r.run.sim.player.pips).toBe(5);
    expect(r.run.progress.scrap).toBe(0);
    expect(r.run.progress.perks).toEqual({});
    expect(enemies(r.run.sim)).toHaveLength(0);
    expect(r.hud).toMatchObject({ room: 'ACT I · 1/5 · 0 scrap', banner: null, lines: [], enemies: null });
    expect(r.asks.at(-1)).toBe('TYPE ANY GUN');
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
    expect(r.hud).toMatchObject({ room: 'ACT I · 1/5 · 0 scrap', lines: ['“a pistol”'], enemies: r.run.enemiesLeft(), banner: null });
    expect(r.hud.description).toBe(gunDescription(r.run.sim.recipe, false));
    expect(r.asks).toHaveLength(asks);
  });

  it('a failed build while inactive asks again only once the run is active', async () => {
    const fail: Interpreter = async () => { throw new Error('no gun'); };
    const r = rig({ interpret: fail });
    await r.run.start(SEED, 0);
    expect(r.asks).toEqual(['TYPE ANY GUN']);
    const p = r.run.answer('a pistol');
    r.run.setActive(false);
    Object.assign(r.hud, RANGE_HUD);
    await expect(p).rejects.toThrow(/no gun/);
    expect(r.run.state.phase).toBe('typing');
    expect(r.asks).toEqual(['TYPE ANY GUN']);
    expect(r.hud).toMatchObject(RANGE_HUD);
    r.run.setActive(true);
    expect(r.asks).toEqual(['TYPE ANY GUN', 'TYPE ANY GUN']);
    expect(r.hud).toMatchObject({ room: 'ACT I · 1/5 · 0 scrap', lines: [], banner: null, enemies: null });
  });

  it('reactivating after a clear asks nothing: the pick is a screen', async () => {
    const r = rig();
    await reach(r, 1);
    clearRoom(r.run);
    const asked = r.asks.length;
    r.run.setActive(false);
    Object.assign(r.hud, RANGE_HUD);
    r.run.setActive(true);
    // Nothing is typed after a clear: the pick is a screen, and nothing is asked.
    expect(r.asks).toHaveLength(asked);
    expect(r.run.screen()).toBe('pick');
  });
});

describe('Run: fight time (the death card)', () => {
  it('counts sim time of fights only, summed over rooms: not typing, building or between rooms', async () => {
    const r = rig();
    await r.run.start(SEED, 0);
    tick(r.run, 600);
    await r.run.answer('a pistol');
    expect(r.run.state.fightS).toBe(0);
    let steps = 0;
    while (r.run.state.phase === 'fighting') {
      r.run.sim.player.invulnS = 1e9;
      killAll(r.run);
      if (r.run.state.phase !== 'fighting') break;
      tick(r.run);
      steps++;
    }
    expect(r.run.state.phase).toBe('between');
    expect(r.run.state.fightS).toBeCloseTo(steps * DT, 6);
    tick(r.run, 300);
    await next(r.run);
    // Through the onboarding rooms (which never end a run): their fights count too.
    const fighting = (run: Run) => run.state.phase === 'fighting';
    while (r.run.state.room <= ONBOARD_GUARD_ROOMS) {
      while (fighting(r.run)) {
        r.run.sim.player.invulnS = 1e9;
        killAll(r.run);
        if (!fighting(r.run)) break;
        tick(r.run);
        steps++;
      }
      tick(r.run, 300);
      await next(r.run);
    }
    r.run.sim.player.invulnS = 0;
    tick(r.run, 60);
    const ev: SimEvent[] = [];
    r.run.sim.player.invulnS = 0;
    r.run.sim.hurtPlayer(99, ev);
    r.run.onSimEvents(ev);
    expect(r.run.state.phase).toBe('dead');
    expect(r.run.state.fightS).toBeCloseTo((steps + 60) * DT, 6);
  });
});

describe('clipPrompts and compactPrompts', () => {
  it('clipPrompts keeps the first line, a "+N more" line and the last four once at least two would be hidden', () => {
    const all = promptLines(['first gun', ...Array.from({ length: 9 }, (_, k) => `change ${k + 1}`)], []);
    expect(clipPrompts(all)).toEqual(['“first gun”', '+5 more', '+ change 6', '+ change 7', '+ change 8', '+ change 9']);
    expect(clipPrompts(all.slice(0, 6))).toEqual(all.slice(0, 6));
    expect(clipPrompts(all.slice(0, 7))).toEqual([all[0], '+2 more', ...all.slice(3, 7)]);
    expect(clipPrompts([])).toEqual([]);
  });

  it('compactPrompts is the first prompt and a change count, plus the change still building', () => {
    expect(compactPrompts([], null)).toEqual([]);
    expect(compactPrompts([], 'a gun')).toEqual(['“a gun”…']);
    expect(compactPrompts(['a gun'], null)).toEqual(['“a gun”']);
    expect(compactPrompts(['a gun', 'x', 'y'], 'z')).toEqual(['“a gun” +2 changes', '+ z…']);
  });
});

describe('the POWER panel says how words were read (it replaced the read notes)', () => {
  it('shows each span and what it became, and is cleared on a new run', async () => {
    const r = rig({ realInterpret: true });
    await r.run.start(SEED, 0);
    await r.run.answer('a frigid zesty pistol');
    const said = r.hud.budget!.sentence.filter((x) => x.status !== null && x.status !== 'filler').map((x) => x.text);
    expect(said).toEqual(expect.arrayContaining(['frigid', 'zesty', 'pistol']));
    expect(r.hud.budgetMode).toBe('fresh');
    await r.run.start(SEED, 0);
    expect(r.hud.budget).toBeNull();
  });
});

describe('Run: what carries from room to room', () => {
  it('sim perks (ramp, banked) carry into the next room; a new run starts fresh', async () => {
    const r = rig();
    await reach(r, 1);
    const perks = perksOf(r.run.sim);
    perks.ramp = 1.3;
    clearRoom(r.run);
    await next(r.run);
    expect(r.run.state.room).toBe(2);
    expect(perksOf(r.run.sim)).toMatchObject({ ramp: 1.3 });
    await r.run.start(SEED + 1, 0);
    await r.run.answer('a pistol');
    expect(perksOf(r.run.sim)).toMatchObject({ ramp: 1 });
  });

  it('timed pickups banked at a clear wait near the start of the next fight, for the player to take', async () => {
    const r = rig();
    await reach(r, 1);
    worldOf(r.run.sim).drops.push({ id: 99, kind: 'overcharge', pos: [5, 0.5, 5], ageS: 0 });
    clearRoom(r.run);
    expect(perksOf(r.run.sim).banked).toContain('overcharge');
    await next(r.run);
    expect(r.run.state.phase).toBe('fighting');
    expect(perksOf(r.run.sim).banked).toEqual([]);
    const start = r.run.sim.player.pos;
    const back = worldOf(r.run.sim).drops.find((d) => d.kind === 'overcharge' && Math.hypot(d.pos[0] - start[0], d.pos[2] - start[2]) < 4);
    expect(back).toBeDefined();
    expect(back!.placed).toBe(true);
  });

  it('companions do not follow the player out of a cleared room', async () => {
    const r = rig();
    await reach(r, 1);
    summon(r.run.sim, 'summonPet', 1, 10, [0, 0, 0], []);
    expect(companionsOf(r.run.sim)).toHaveLength(1);
    clearRoom(r.run);
    expect(companionsOf(r.run.sim)).toHaveLength(0);
  });

  it('the sim\'s tune follows the run\'s mods and max pips (tuneFor)', async () => {
    const r = rig();
    await reach(r, 1);
    const t = worldOf(r.run.sim).tune;
    const want = tuneFor(r.run.mods, r.run.progress.health.maxPips);
    expect(t.damageMul).toBe(want.damageMul);
    expect(t.maxPips).toBe(r.run.progress.health.maxPips);
  });
});

describe('Run: score and scrap from kills', () => {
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

  it('a kill pays scrap into the progression and the run summary', async () => {
    const r = rig();
    await reach(r, 1);
    const id = spawnEnemy(r.run.sim, 'chaser', [0, 0, -10], 1, 'elite');
    const before = r.run.progress.scrap;
    r.run.onSimEvents([{ t: 'kill', target: id, pos: [0, 0, -10] }]);
    expect(r.run.progress.scrap).toBeGreaterThan(before);
    expect(r.run.summary.kills).toBeGreaterThanOrEqual(1);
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

describe('gunDescription (the HUD corner)', () => {
  it('is the name and a terse stat line, never a sentence', async () => {
    const { oneLine, DESCRIPTION_MAX } = await import('../../src/game/run');
    const r = { ...normalize(STARTER), description: 'Fires a heavy slug that explodes on hit. Bounces twice off walls; very slow reload.' };
    r.look = { ...r.look, name: 'boomer' };
    r.rules = [{ trigger: 'onHit', effect: { ...r.rules[0]?.effect, kind: 'explode', count: 1, power: 1, radius: 2, durationS: 0 } as never, everyS: 0 }];
    r.emitter = { ...r.emitter, reloadS: 3 };
    expect(gunDescription(r, false)).toBe('boomer · SINGLE · EXPLODE · RELOAD 3S');
    expect(gunDescription(r, false)).not.toMatch(/[.;]/);
    expect(gunDescription(r, true)).toBe('BUILDING BOOMER…');
    expect(oneLine('x'.repeat(200)).length).toBe(DESCRIPTION_MAX);
  });
});

describe('Run: a boss kill always wins the room', () => {
  it("act III's boss falls with adds alive and the player on 1 pip in lava: Victory, never a death", async () => {
    const r = rig();
    const { run } = r;
    await run.start(SEED, 1000);
    await run.answer('a pistol');
    run.debugJump(3, 'boss');
    for (let i = 0; i < ARRIVE + 5; i++) tick(run);
    expect(run.state.phase).toBe('fighting');
    const sim = run.sim;
    // Adds round the player, the player at 1 pip standing in the moat's lava.
    for (let k = 0; k < 4; k++) spawnEnemy(sim, 'chaser', [-4 + k * 2, 0, -7], 3);
    const lava = worldOf(sim).hazards.find((h) => h.kind === 'lava')!;
    sim.player.pos = [(lava.min[0] + lava.max[0]) / 2, 0, (lava.min[1] + lava.max[1]) / 2];
    sim.player.pips = 1;
    run.onSimEvents([]);
    const boss = sim.targets.find((t) => t.alive && t.kind === 'boss')!;
    expect(boss).toBeTruthy();
    // The boss dies through the sim's damage path (a kill event); the adds are still alive.
    const ev: SimEvent[] = [];
    boss.hp = 1;
    dealDamage(sim, boss, 1e6, ev, true);
    expect(ev.some((e) => e.t === 'kill' && e.target === boss.id)).toBe(true);
    run.onSimEvents(ev);
    for (let i = 0; i < 600 && run.state.phase === 'fighting'; i++) { sim.player.pos = [(lava.min[0] + lava.max[0]) / 2, 0, (lava.min[1] + lava.max[1]) / 2]; tick(run); }
    expect(run.state.phase).toBe('won');
  });
});

describe('Run: a lone shield never stalls a room', () => {
  it(`after ${LAST_STAND_S} s as the last enemy without a kill, shields drop their guard and come faster`, async () => {
    const r = rig();
    await reach(r, 1);
    const { run } = r;
    // Let every wave arrive (killing as they come), then leave one shield elite standing.
    let id = -1;
    for (let i = 0; i < 60 * 120 && run.state.phase === 'fighting'; i++) {
      run.sim.player.invulnS = 1e9;
      const living = run.sim.targets.filter((t) => t.alive && t.kind !== 'dummy').length;
      if (run.enemiesLeft() === living && living > 0) {
        id = spawnEnemy(run.sim, 'shield', [20, 0, -20], 1, 'elite');
        const ev: SimEvent[] = [];
        for (const t of run.sim.targets) if (t.alive && t.id !== id && t.kind !== 'dummy') dealDamage(run.sim, t, 1e6, ev, true);
        run.onSimEvents(ev);
        break;
      }
      tick(run);
    }
    expect(id).toBeGreaterThanOrEqual(0);
    const shield = run.sim.targets.find((t) => t.id === id)!;
    for (let i = 0; i < (LAST_STAND_S - 2) / DT; i++) { run.sim.player.invulnS = 1e9; tick(run); }
    expect(shield.alive).toBe(true);
    expect(shield.ai!.enraged ?? false).toBe(false);
    for (let i = 0; i < 3 / DT; i++) { run.sim.player.invulnS = 1e9; tick(run); }
    expect(shield.ai!.enraged).toBe(true);
  });

  it('shieldBlocks is off for an enraged shield', () => {
    const t = { kind: 'shield', facing: [0, 0, 1], ai: { enraged: true } } as unknown as Target;
    expect(shieldBlocks(t, [0, 0, -10])).toBe(false);
    t.ai!.enraged = false;
    expect(shieldBlocks(t, [0, 0, -10])).toBe(true);
  });
});

describe('Run: the Lamplighter puts the lights out in phase 3', () => {
  it('is lit in phases 1-2 and dark from phase 3', async () => {
    const r = rig();
    const { run } = r;
    await run.start(SEED, 1000);
    await run.answer('a pistol');
    run.debugJump(2, 'boss');
    for (let i = 0; i < ARRIVE + 5; i++) tick(run);
    expect(run.state.phase).toBe('fighting');
    const boss = run.sim.targets.find((t) => t.alive && t.kind === 'boss')!;
    expect(boss).toBeTruthy();
    expect(run.state.boss?.phase).toBe(1);
    expect(run.dark()).toBe(run.state.modifiers.includes('darkness'));
    boss.hp = boss.maxHp * 0.2;
    for (let i = 0; i < 10; i++) tick(run);
    expect(run.state.boss?.phase).toBeGreaterThanOrEqual(3);
    expect(run.dark()).toBe(true);
  });
});
