// Run variety: arena modifiers on normal rooms, mutators on Elite mini-bosses,
// Event nodes with trades, and curses that last a few rooms. All of it comes
// from the run seed.

import { describe, expect, it } from 'vitest';
import { ACTS, MUTATORS, composeRoom } from '../../../src/game/progress/acts';
import {
  ARENA_MODIFIERS, ARENA_MODIFIER_IDS, ARENA_TUNE, ELITE_LIGHT_ACTS, MODIFIER_CHANCE, isHeavy, lavaTideWidth, rollArenaModifiers, withSwarmSurge,
} from '../../../src/game/progress/arena';
import { CURSES, CURSE_IDS, addCurse, curseLine, tickCurses } from '../../../src/game/progress/curses';
import { CONFIRM_SAY, EVENTS, needsConfirm, optionBlocked, rollEvent } from '../../../src/game/progress/events';
import { eventView } from '../../../src/game/eventview';
import { foldMods } from '../../../src/game/progress/mods';
import { makeRng } from '../../../src/game/progress/rng';
import { generateActMap } from '../../../src/game/progress/runmap';
import {
  chooseEvent, chooseNode, clearRoom, eventBlocked, openEvent, pickPerk, startRun, type RunProgress,
} from '../../../src/game/progress/runstate';
import { LIVE_CAP, MAX_ROOM_UNITS, unitsPerWave } from '../../../src/game/progress/acts';
import { MODIFIERS, MODIFIER_INFO, actModifiers, layoutNamed } from '../../../src/game/rooms';
import { Run, extraBarrels, lavaStrips } from '../../../src/game/run';
import { SHIELD_BACK_S, applyAffix, kindOf, spawnEnemy } from '../../../src/sim/enemies';
import { DT } from '../../../src/sim/sim';
import { worldOf } from '../../../src/sim/world';
import type { SimEvent } from '../../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim } from '../fakes';

const IDLE = { held: false, pressed: false, reload: false };

async function freshRun(seed = 11): Promise<Run> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (r) => r });
  await run.start(seed, 0);
  await run.answer('a pistol');
  return run;
}
function tick(run: Run, n: number): void {
  for (let i = 0; i < n; i++) { run.onSimEvents(run.sim.step(IDLE)); run.update(); }
}
const enemies = (run: Run) => run.sim.targets.filter((t) => t.alive && t.kind !== 'dummy');

describe('arena modifiers', () => {
  it('ten or more, none of them low gravity or movement; the HUD table names each', () => {
    expect(ARENA_MODIFIER_IDS.length).toBeGreaterThanOrEqual(10);
    expect(MODIFIERS as readonly string[]).not.toContain('lowGravity');
    for (const id of ARENA_MODIFIER_IDS) {
      expect(MODIFIER_INFO[id].label).toBe(ARENA_MODIFIERS[id].label);
      expect(ARENA_MODIFIERS[id].blurb).not.toMatch(/gravity|jump|dash|glide/i);
    }
  });

  it('rolls per room from act I\'s third step on, never in a boss room, deterministically; every modifier turns up', () => {
    const seen = new Set<string>();
    const rolled = { 1: 0, 2: 0, 3: 0 } as Record<1 | 2 | 3, number>;
    let rooms = 0;
    for (let seed = 0; seed < 500; seed++) {
      expect(rollArenaModifiers(seed, 1, 0, 0, false)).toEqual([]);
      expect(rollArenaModifiers(seed, 1, 1, 1, false)).toEqual([]);
      for (const act of ACTS) {
        expect(rollArenaModifiers(seed, act, 5, 0, true)).toEqual([]);
        const m = rollArenaModifiers(seed, act, 3, seed % 3, false);
        expect(rollArenaModifiers(seed, act, 3, seed % 3, false)).toEqual(m);
        expect(actModifiers(seed, act, 3, seed % 3, false)).toEqual(m);
        if (m.length) rolled[act]++;
        for (const x of m) { seen.add(x); expect(ARENA_MODIFIERS[x].minAct).toBeLessThanOrEqual(act); }
      }
      rooms++;
      for (const x of rollArenaModifiers(seed, 3, 4, 2, false)) seen.add(x);
      for (const x of rollArenaModifiers(seed, 1, 2, 0, false)) seen.add(x);
    }
    expect(seen.size).toBe(ARENA_MODIFIER_IDS.length);
    for (const act of ACTS) expect(rolled[act] / rooms).toBeCloseTo(MODIFIER_CHANCE[act], 1);
  });

  it('the run applies the rolled modifiers to its rooms (state.modifiers)', async () => {
    const run = await freshRun(21);
    run.debugJump(2, 'fight', 3);
    const p = run.progress;
    expect(run.state.modifiers).toEqual(actModifiers(p.seed, 2, 3, p.node!.lane, false, undefined));
  });

  it('PLATED: enemies have 30% more hp', async () => {
    const a = await freshRun(); a.debugJump(1, 'fight', 2, undefined, []); tick(a, 120);
    const b = await freshRun(); b.debugJump(1, 'fight', 2, undefined, ['plated']); tick(b, 120);
    // A kind both rooms have up (act I's first wave is small: not always a chaser).
    const kind = enemies(a).map(kindOf).find((k) => enemies(b).some((t) => kindOf(t) === k));
    expect(kind).toBeDefined();
    const hp = (r: Run) => enemies(r).find((t) => kindOf(t) === kind)?.maxHp;
    expect(hp(b)! / hp(a)!).toBeCloseTo(ARENA_TUNE.platedHpMul, 5);
  });

  it('SALVAGE RUSH: kills and the clear pay double', async () => {
    const pay = async (mods: string[]) => {
      const r = await freshRun(); r.debugJump(1, 'fight', 2, undefined, mods as never); tick(r, 60);
      r.sim.player.invulnS = 1e9;
      const before = r.progress.scrap;
      for (let i = 0; i < 400 && r.state.phase === 'fighting'; i++) { const ev: SimEvent[] = []; r.sim.killEnemies(ev); r.onSimEvents(ev); tick(r, 3); }
      return r.progress.scrap - before;
    };
    const plain = await pay([]);
    const rush = await pay(['salvage']);
    expect(plain).toBeGreaterThan(0);
    expect(rush).toBeGreaterThanOrEqual(plain * 2 - 2);
  });

  it('MENDING SPRING: standing in it mends a pip every few seconds', async () => {
    const r = await freshRun(); r.debugJump(1, 'fight', 2, undefined, ['spring']);
    expect(r.spring).not.toBeNull();
    r.sim.player.pips = 2;
    r.progress = { ...r.progress, health: { ...r.progress.health, pips: 2 } };
    r.sim.player.invulnS = 1e9;
    for (let i = 0; i < Math.ceil((ARENA_TUNE.springEveryS + 0.5) / DT); i++) {
      r.sim.player.pos = [r.spring![0], 0, r.spring![2]];
      tick(r, 1);
    }
    expect(r.sim.player.pips).toBe(3);
  });

  it('LAVA TIDE: lava strips grow in from the walls', async () => {
    expect(lavaTideWidth(0)).toBe(0);
    expect(lavaTideWidth(ARENA_TUNE.lavaFullS * 2)).toBe(ARENA_TUNE.lavaMaxM);
    expect(lavaStrips(0)).toEqual([]);
    const r = await freshRun(); r.debugJump(2, 'fight', 2, undefined, ['lavaTide']);
    r.sim.player.invulnS = 1e9;
    const base = worldOf(r.sim).hazards.length;
    tick(r, Math.ceil(20 / DT));
    // Four burning strips (the step still glowing inert beside them, when there is one, is not counted).
    expect(worldOf(r.sim).hazards.filter((h) => !h.inert).length).toBe(base + 4);
  });

  it('WARDED: every enemy arrives with a one-hit ward', async () => {
    const r = await freshRun(); r.debugJump(2, 'fight', 2, undefined, ['warded']);
    r.sim.player.invulnS = 1e9;
    tick(r, 120);
    expect(enemies(r).length).toBeGreaterThan(0);
    for (const t of enemies(r)) expect(t.ward).toBe(true);
  });

  it('POWDER KEG adds barrels; OVERCHARGED doubles drops and stocks every ledge; SWARM SURGE adds packs within the caps', async () => {
    const plain = await freshRun(); plain.debugJump(1, 'fight', 2, undefined, []);
    const keg = await freshRun(); keg.debugJump(1, 'fight', 2, undefined, ['barrels']);
    const barrels = (r: Run) => r.sim.targets.filter((t) => t.variant === 'barrel').length;
    expect(barrels(keg)).toBeGreaterThan(barrels(plain));
    expect(extraBarrels(keg.layout, 3).length).toBeGreaterThan(0);
    const oc = await freshRun(); oc.debugJump(1, 'fight', 2, undefined, ['overcharged']);
    expect(worldOf(oc.sim).tune.dropChanceMul).toBeCloseTo(worldOf(plain.sim).tune.dropChanceMul * ARENA_TUNE.overchargedDropMul, 5);
    // Room 2 (step 1) has room under its unit cap for a pack (act I's later rooms fill theirs).
    const plain1 = await freshRun(); plain1.debugJump(1, 'fight', 1, undefined, []);
    const sw = await freshRun(); sw.debugJump(1, 'fight', 1, undefined, ['swarm']);
    const swarm = (r: Run) => r.roomWaves().filter((w) => w.kind === 'swarm').reduce((n, w) => n + w.count, 0);
    expect(swarm(sw)).toBeGreaterThan(swarm(plain1));
    for (let seed = 0; seed < 300; seed++) {
      for (const act of ACTS) {
        const plan = composeRoom(makeRng(seed), { act, step: 4, node: 'fight' });
        const rows = withSwarmSurge(plan.rows, (atS) => ({ kind: 'swarm' as const, count: 8, atS }));
        const units = rows.reduce((n, r) => n + r.count * (r.kind === 'splitter' ? 3 : 1), 0);
        expect(units).toBeLessThanOrEqual(MAX_ROOM_UNITS + 2);
        for (const w of unitsPerWave({ ...plan, rows })) expect(w).toBeLessThanOrEqual(LIVE_CAP);
      }
    }
  });

  it('a debug room can still force any modifier list, and the HUD field lists them', async () => {
    const r = await freshRun(); r.debugJump(1, 'fight', 2, layoutNamed('plaza') ?? undefined, ['darkness', 'swift']);
    expect(r.state.modifiers).toEqual(['darkness', 'swift']);
  });
});

describe('elite mutators', () => {
  it('every Elite node\'s mini-boss carries a mutator, from act I on; all five turn up', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 400; seed++) {
      for (const act of ACTS) {
        const plan = composeRoom(makeRng(seed), { act, step: 2, node: 'elite' });
        const mini = plan.rows.find((r) => r.rank === 'miniboss')!;
        expect(MUTATORS).toContain(mini.affix);
        seen.add(mini.affix!);
        expect(plan.units).toBeLessThanOrEqual(MAX_ROOM_UNITS);
      }
    }
    expect(MUTATORS.length).toBeGreaterThanOrEqual(3);
    expect(MUTATORS.length).toBeLessThanOrEqual(5);
    expect(seen.size).toBe(MUTATORS.length);
  });

  it('the run names the room\'s mutators for the HUD', async () => {
    const r = await freshRun(); r.debugJump(1, 'elite', 2);
    expect(r.mutators().length).toBeGreaterThan(0);
    expect(r.mutators()[0]).toMatch(/mini-boss/);
  });

  it('shielded: a ward that comes back after it breaks; splitting: two splitlings on death', () => {
    const lay = layoutNamed('plaza')!;
    const sim = makeSim(lay, 1);
    const id = spawnEnemy(sim, 'chaser', [10, 0, 10], 1, 'miniboss');
    applyAffix(sim, id, 'shielded');
    const t = sim.targets.find((x) => x.id === id)!;
    expect(t.ward).toBe(true);
    t.ward = false;
    for (let i = 0; i < Math.ceil((SHIELD_BACK_S + 0.2) / DT); i++) sim.step(IDLE);
    expect(t.ward).toBe(true);
    const id2 = spawnEnemy(sim, 'chaser', [-10, 0, -10], 1, 'miniboss');
    applyAffix(sim, id2, 'splitting');
    const before = sim.targets.filter((x) => x.alive && kindOf(x) === 'splitling').length;
    const t2 = sim.targets.find((x) => x.id === id2)!;
    t2.hp = 0; t2.alive = false;
    sim.step(IDLE); sim.step(IDLE);
    const after = sim.targets.filter((x) => x.alive && kindOf(x) === 'splitling').length;
    expect(after - before).toBe(2);
  });
});

describe('events and curses', () => {
  it('eight or more events, each with a free way out, and six or more curses', () => {
    expect(EVENTS.length).toBeGreaterThanOrEqual(8);
    for (const e of EVENTS) {
      const last = e.options.at(-1)!;
      expect(last.cost).toEqual({});
      expect(last.gain).toEqual({});
      expect(e.options.length).toBeGreaterThanOrEqual(2);
    }
    expect(CURSE_IDS.length).toBeGreaterThanOrEqual(6);
    for (const id of CURSE_IDS) expect(CURSES[id].mods).not.toHaveProperty('maxPips');
  });

  it('Event nodes appear on the maps (not on step 0), and the event they hold comes from the seed', () => {
    let n = 0;
    for (let seed = 0; seed < 300; seed++) {
      for (const act of ACTS) {
        const m = generateActMap(seed, act);
        expect(m.steps[0]!.some((x) => x.type === 'event')).toBe(false);
        n += m.steps.flat().filter((x) => x.type === 'event').length;
      }
    }
    expect(n).toBeGreaterThan(300);
    expect(rollEvent(5, 2, 3, 1)).toBe(rollEvent(5, 2, 3, 1));
    const ids = new Set(Array.from({ length: 200 }, (_, i) => rollEvent(i, 1, 2, 0).id));
    expect(ids.size).toBe(EVENTS.length);
    // A run does not meet the same event twice while others are left.
    expect(rollEvent(5, 2, 3, 1, [rollEvent(5, 2, 3, 1).id]).id).not.toBe(rollEvent(5, 2, 3, 1).id);
  });

  /** A run standing on an Event node holding `id`. */
  function atEvent(id: string, over: Partial<RunProgress> = {}): RunProgress {
    let p = startRun({ seed: 9 });
    const map = generateActMap(9, 1);
    const node = { ...map.steps[0]![0]!, type: 'event' as const };
    p = { ...p, map: { ...map, steps: map.steps.map((r, i) => (i === 0 ? [node, ...r.slice(1)] : r)) }, ...over };
    p = chooseNode(p, node.id);
    expect(p.phase).toBe('event');
    return { ...p, event: id };
  }

  it('walking away changes nothing but the phase', () => {
    for (const e of EVENTS) {
      const p = atEvent(e.id);
      expect(openEvent(p)!.id).toBe(e.id);
      const q = chooseEvent(p, e.options.length - 1);
      expect(q.phase).toBe('map');
      expect(q.scrap).toBe(p.scrap);
      expect(q.health).toEqual(p.health);
      expect(q.curses).toEqual([]);
    }
  });

  it('a pip for a perk: costs a pip, opens a rare+ draft; blocked at one pip', () => {
    const p = atEvent('medic');
    const q = chooseEvent(p, 0);
    expect(q.health.pips).toBe(p.health.pips - 1);
    expect(q.phase).toBe('draft');
    expect(q.draftFloor).toBe('rare');
    expect(pickPerk(q, q.draft!.offers[0]!).phase).toBe('map');
    const low = { ...p, health: { ...p.health, pips: 1 } };
    expect(eventBlocked(low, 0)).toMatch(/health/);
    expect(() => chooseEvent(low, 0)).toThrow();
  });

  it('a permanent cost is never taken by accident: The Black Pact arms on the first press and takes on a second', () => {
    const p = atEvent('pact');
    const pact = EVENTS.find((e) => e.id === 'pact')!;
    expect(needsConfirm(pact.options[0]!)).toBe(true);
    // Only max health lasts the run: no other event option asks twice.
    for (const e of EVENTS) for (const o of e.options) expect(needsConfirm(o), `${e.id} ${o.label}`).toBe((o.cost.maxPip ?? 0) > 0);
    const armed = chooseEvent(p, 0);
    expect(armed.phase).toBe('event');
    expect(armed.eventConfirm).toBe(0);
    expect(armed.health).toEqual(p.health);
    expect(armed.eventResult).toBeNull();
    const v = eventView(armed)!;
    expect(v.options[0]!.confirm).toBe(true);
    expect(v.options[0]!.gets[0]).toBe(CONFIRM_SAY);
    expect(v.options[0]!.costs.join(' ')).toMatch(/MAX HEALTH · FOREVER/);
    // Walking away instead takes nothing.
    const left = chooseEvent(armed, pact.options.length - 1);
    expect(left.phase).toBe('map');
    expect(left.health.maxPips).toBe(p.health.maxPips);
    // A second press of the same option takes it.
    const took = chooseEvent(armed, 0);
    expect(took.health.maxPips).toBe(p.health.maxPips - 1);
    expect(took.phase).toBe('draft');
    expect(took.eventConfirm).toBeNull();
  });

  it('a bet is settled by the seed: the same run always wins or always loses it', () => {
    const p = atEvent('dice', { scrap: 100 });
    const a = chooseEvent(p, 0);
    const b = chooseEvent(p, 0);
    expect(a.scrap).toBe(b.scrap);
    // A 40-scrap stake: won back with a pick, or lost.
    expect([60, 140]).toContain(a.scrap);
    expect(a.extraPicks - p.extraPicks).toBe(a.scrap > 100 ? 1 : 0);
    const half = chooseEvent(p, 1);
    expect([50, 150]).toContain(half.scrap);
    expect(a.eventResult).toMatch(/won|lost/);
    expect(optionBlocked(EVENTS.find((e) => e.id === 'dice')!.options[0]!, 1, { pips: 3, scrap: 0 })).not.toBeNull();
  });

  it('a curse folds into the mods, lasts its rooms, then lifts', () => {
    const p = atEvent('crate');
    const q = chooseEvent(p, 0);
    expect(q.scrap).toBe(p.scrap + 60);
    expect(q.curses).toEqual([{ id: 'dull', rooms: 3 }]);
    expect(q.mods.damageMul).toBeCloseTo(p.mods.damageMul * 0.85, 5);
    // Three combat rooms later it is gone.
    let r: RunProgress = q;
    for (let i = 0; i < 3; i++) {
      r = { ...r, phase: 'room', node: r.map.steps[1]![0]! };
      r = clearRoom(r, { clean: true });
      if (r.phase === 'draft') r = pickPerk(r, r.draft!.offers[0]!);
      expect(r.curses.length).toBe(i < 2 ? 1 : 0);
    }
    expect(r.mods.damageMul).toBeCloseTo(foldMods({ perks: r.perks }).damageMul, 5);
    expect(curseLine([{ id: 'dull', rooms: 2 }])).toBe('DULL ROUNDS −15% DAMAGE · 2 FIGHTS');
    expect(curseLine([{ id: 'marked', rooms: 1 }])).toBe('MARKED +20% ENEMIES · 1 FIGHT');
    expect(tickCurses(addCurse([], 'debt', 1))).toEqual([]);
  });

  it('every option of every event can be taken from a healthy, funded run', () => {
    for (const e of EVENTS) {
      e.options.forEach((_, i) => {
        const p = atEvent(e.id, { scrap: 200 });
        expect(eventBlocked(p, i), `${e.id} #${i}`).toBeNull();
        // A permanent cost (needsConfirm) takes a second press of the same option.
        const first = chooseEvent(p, i);
        const q = needsConfirm(e.options[i]!) ? chooseEvent(first, i) : first;
        expect(['map', 'draft']).toContain(q.phase);
        expect(q.health.pips).toBeGreaterThanOrEqual(1);
        expect(q.scrap).toBeGreaterThanOrEqual(0);
      });
    }
  });
});

describe('elite rooms are risky but fair (the judge\'s round: act II elites with BLACKOUT, DOUBLE TROUBLE or PLATED ended decent runs)', () => {
  it('an act I or II elite never rolls a heavy twist; no room stacks two heavy twists; every twist says how to play it', () => {
    expect(ELITE_LIGHT_ACTS).toEqual([1, 2]);
    for (let seed = 1; seed <= 400; seed++) for (const act of [1, 2, 3] as const) for (const step of [3, 4]) {
      const elite = rollArenaModifiers(seed, act, step, seed % 3, false, undefined, true);
      if (act < 3) expect(elite.filter(isHeavy), `seed ${seed} act ${act}`).toEqual([]);
      expect(elite.filter(isHeavy).length, `seed ${seed} act ${act} elite`).toBeLessThanOrEqual(1);
      expect(rollArenaModifiers(seed, act, step, seed % 3, false).filter(isHeavy).length).toBeLessThanOrEqual(1);
    }
    // Each twist's line names it and what to do about it ("· KEEP MOVING", "· HIT WEAK POINTS").
    for (const id of ARENA_MODIFIER_IDS) expect(ARENA_MODIFIERS[id].blurb, id).toMatch(/^[^a-z]+ · [^a-z]+$/);
  });
});

describe('lava tide: telegraphed, with a grace period', async () => {
  const { lavaTideState, LAVA_GRACE_S, LAVA_WARN_S } = await import('../../../src/game/progress/arena');
  it('the lava that burns is the width of LAVA_GRACE_S ago; what is shown is now; the warning line is LAVA_WARN_S ahead', () => {
    for (let s = 0; s <= 60; s += 0.5) {
      const st = lavaTideState(s);
      expect(st.armed).toBe(lavaTideWidth(s - LAVA_GRACE_S));
      expect(st.shown).toBe(lavaTideWidth(s));
      expect(st.warn).toBe(lavaTideWidth(s + LAVA_WARN_S));
      expect(st.armed).toBeLessThanOrEqual(st.shown);
      expect(st.shown).toBeLessThanOrEqual(st.warn);
    }
    expect(LAVA_GRACE_S).toBeGreaterThanOrEqual(1.5);
    expect(LAVA_WARN_S).toBeGreaterThanOrEqual(2);
  });
});
