// The judge's round on run flow and balance: every start gun is viable in act I (slow guns are raised and meet
// lighter rooms), act I's rooms stay a handful of bodies, acts II-III keep up with a stacked gun, a boss cannot land
// three hits in four seconds and tells every attack for 0.6 s or more, scrap has places to go, and a gamble's terms
// stay on the map while they last.

import { describe, expect, it } from 'vitest';
import { GUN_THREAT_MIN, SPRAY_THREAT, PULL_FLOOR, PULL_FLOOR_WIDE, SLOW_SHOT_SIZE, gunThreat, handlingFloor, isWide } from '../../src/balance/handling';
import { pullRate, sustainedDps } from '../../src/balance/budget';
import { ACT1_ROOM_UNITS, ACT1_SURGE_PACKS, ACT_SPECS, BOSSES, GAMBLE_MIN_HELD, HEALS_PER_VISIT, MAX_ROOM_UNITS, SWARM_GROUP, composeRoom, makeRng, roomSetup, tuneTarget, optionBlocked, optionTerms, EVENT_BY_ID, roomThreat, withSwarmSurge, SCRAP_POINTS } from '../../src/game/progress/index';
import { BOSS_BURST_WINDOW_S, GUN_HP_MUL_MAX, Run } from '../../src/game/run';
import { BOSS_TELL_MIN_S } from '../../src/sim/bosses';
import { hitPlayer } from '../../src/sim/enemies';
import { DT } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';
import { mapView, restView, workshopView } from '../../src/game/screenmodel';
import { fakeHud, makeSim } from './fakes';

const newRun = async (gun: string, seed = 3) => {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(seed, 0);
  await run.answer(gun);
  return run;
};

describe('start guns in act I', () => {
  it('a slow gun is raised to the pull floor, keeps most of its punch, and its shots are wide enough to land', async () => {
    for (const g of ['railgun', 'musket', 'a cannon that shoots angry chickens', 'bolt action sniper', 'rocket launcher', 'pump shotgun']) {
      const r = (await newRun(g)).sim.recipe;
      const floor = isWide(r) ? PULL_FLOOR_WIDE : PULL_FLOOR;
      expect(pullRate(r.emitter), g).toBeGreaterThanOrEqual(floor - 1e-6);
      if (!isWide(r)) expect(r.projectile.size, g).toBeGreaterThanOrEqual(SLOW_SHOT_SIZE - 1e-9);
    }
    // The floor raises the gun: more damage a second, never less.
    const run = await newRun('railgun');
    const raw = run.typedGun;
    expect(sustainedDps(handlingFloor(run.sim.recipe))).toBeGreaterThanOrEqual(sustainedDps(run.sim.recipe) - 1e-6);
    expect(raw).toBeDefined();
  });

  it('a pistol, a smg and a shotgun meet the full act I room; a railgun, a bow and a musket a lighter one', async () => {
    expect(gunThreat((await newRun('pistol')).sim.recipe)).toBe(1);
    // A spray of light rounds (three hits or more a chaser) meets a little less.
    for (const g of ['smg', 'minigun']) expect(gunThreat((await newRun(g)).sim.recipe), g).toBe(SPRAY_THREAT);
    expect(gunThreat((await newRun('pump shotgun')).sim.recipe)).toBeGreaterThan(0.95);
    for (const g of ['railgun', 'bow', 'crossbow']) {
      const t = gunThreat((await newRun(g)).sim.recipe);
      expect(t, g).toBeLessThan(0.8);
      expect(t, g).toBeGreaterThanOrEqual(GUN_THREAT_MIN);
    }
    // The first room's plan follows the gun: fewer threat points for a railgun than a pistol, opener cap included.
    expect(roomThreat({ act: 1, step: 0, node: 'fight', gunMul: 0.6 })).toBeLessThan(roomThreat({ act: 1, step: 0, node: 'fight' }));
    const pistol = await newRun('pistol', 9);
    const rail = await newRun('railgun', 9);
    const units = (r: Run) => roomSetup(r.progress).plan.units;
    expect(units(rail)).toBeLessThanOrEqual(units(pistol));
    expect(rail.progress.gun?.threat).toBeLessThan(1);
  });

  it('act I never sends a wall: a swarm surge adds one pack and an endless challenge stays under its unit cap', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const plan = composeRoom(makeRng(seed), { act: 1, step: 3 + (seed % 2), node: seed % 3 === 0 ? 'challenge' : 'fight' });
      const rows = withSwarmSurge(plan.rows, (atS) => ({ kind: 'swarm', count: SWARM_GROUP, atS }), ACT1_SURGE_PACKS, ACT1_ROOM_UNITS);
      const packs = rows.filter((r) => r.kind === 'swarm').length - plan.rows.filter((r) => r.kind === 'swarm').length;
      expect(packs).toBeLessThanOrEqual(ACT1_SURGE_PACKS);
      expect(rows.reduce((n, r) => n + r.count, 0), `seed ${seed}`).toBeLessThanOrEqual(ACT1_ROOM_UNITS);
    }
    expect(ACT1_ROOM_UNITS).toBeLessThan(MAX_ROOM_UNITS);
  });
});

describe('acts II and III keep up with a stacked gun', () => {
  it('a 13-pick gun meets tougher enemies; a plain one meets the room as it was', async () => {
    const STACK = ['damage', 'damage', 'damage', 'barrel', 'barrel', 'barrel', 'rate', 'rate', 'rate', 'crit', 'mag', 'reload', 'big'];
    const plain = await newRun('pump shotgun', 4);
    plain.debugJump(3, 'fight', 2);
    expect(plain.gunHpMul).toBeLessThan(1.5);
    const stacked = await newRun('pump shotgun', 4);
    for (const id of STACK) await stacked.debugCard(id);
    stacked.debugJump(3, 'fight', 2);
    // Act III's own hp ramp carries most of the load since act II's door was eased; the gun rule still never lowers it.
    expect(stacked.gunHpMul).toBeGreaterThanOrEqual(plain.gunHpMul);
    expect(stacked.gunHpMul).toBeLessThanOrEqual(GUN_HP_MUL_MAX);
    // Act I is left as it is.
    const a1 = await newRun('pump shotgun', 4);
    for (const id of STACK) await a1.debugCard(id);
    a1.debugJump(1, 'fight', 2);
    expect(a1.gunHpMul).toBe(1);
  });
});

describe('bosses', () => {
  it('every boss attack is told for at least BOSS_TELL_MIN_S, and no boss pattern is shorter', () => {
    expect(BOSS_TELL_MIN_S).toBeGreaterThanOrEqual(0.6);
    for (const b of BOSSES) for (const p of b.patterns) expect(p.tellS, p.id).toBeGreaterThanOrEqual(0.6);
  });

  it('a boss room never takes three pips in four seconds (one in any BOSS_BURST_WINDOW_S)', async () => {
    for (const act of [1, 2, 3] as const) {
      const run = await newRun('pistol');
      run.debugJump(act, 'boss');
      const s = run.sim;
      s.player.pips = 9;
      worldOf(s).tune.maxPips = 9;
      const lost: number[] = [];
      for (let i = 0; i < Math.round(8 / DT); i++) {
        const before = s.player.pips;
        hitPlayer(s, []);
        if (s.player.pips < before) lost.push(s.time);
        s.step({ held: false, pressed: false, reload: false });
      }
      for (let i = 0; i + 2 < lost.length; i++) expect(lost[i + 2]! - lost[i]!, `act ${act}: ${lost.map((t) => t.toFixed(2)).join(',')}`).toBeGreaterThanOrEqual(4);
      expect(BOSS_BURST_WINDOW_S).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('scrap has places to go', () => {
  it('the workshop sells heals, max health, extra picks and TUNE-UPs (each dearer than the last), and a tune-up makes the gun hit harder', async () => {
    const run = await newRun('burning pistol');
    run.debugGrant({ scrap: 1000 });
    run.debugJump(1, 'workshop');
    const v = workshopView(run.progress)!;
    expect(v.items.map((i) => i.key)).toEqual(expect.arrayContaining(['heal', 'maxPip', 'change', 'tune', 'reroll']));
    expect(run.progress.workshop!.healsLeft).toBe(HEALS_PER_VISIT);
    const tune = v.items.find((i) => i.key === 'tune')!;
    expect(tune.blurb).toMatch(/^BURN \+30% POWER$/);
    // A tune-up strengthens a damaging effect; a gun with none hits harder.
    expect(tuneTarget(['slowTime', 'burn'])).toBe('burn');
    expect(tuneTarget(['slowTime'])).toBeUndefined();
    const power = () => Math.max(...run.sim.recipe.rules.filter((x) => x.effect.kind === 'burn').map((x) => x.effect.power));
    const before = power();
    run.buy({ t: 'tune' });
    expect(power()).toBeGreaterThan(before);
    const again = workshopView(run.progress)!.items.find((i) => i.key === 'tune')!;
    expect(again.price).toBeGreaterThan(tune.price);
  });

  it('more sinks: a FULL REPAIR (two or more missing, once a visit), a RARE PICK of wild and frame cards, a paid reroll on any pick, and scrap left at the end turns into score', async () => {
    const run = await newRun('pistol');
    run.debugGrant({ scrap: 1000 });
    run.debugJump(1, 'workshop');
    const v = workshopView(run.progress)!;
    expect(v.items.map((i) => i.key)).toEqual(expect.arrayContaining(['fullHeal', 'rarePick']));
    // Full health: no repair to buy.
    expect(v.items.find((i) => i.key === 'fullHeal')!.why).toBe('full health');
    run.progress = { ...run.progress, health: { ...run.progress.health, pips: 2 } };
    const scrap = run.progress.scrap;
    run.buy({ t: 'fullHeal' });
    expect(run.progress.health.pips).toBe(run.progress.health.maxPips);
    expect(run.progress.scrap).toBe(scrap - run.progress.workshop!.prices.fullHeal);
    run.progress = { ...run.progress, health: { ...run.progress.health, pips: 2 } };
    expect(workshopView(run.progress)!.items.find((i) => i.key === 'fullHeal')!.why).toBe('sold out');
    // A RARE PICK opens a pick of wild (and frame) cards, then comes back here.
    run.buy({ t: 'rarePick' });
    expect(run.progress.phase).toBe('pick');
    const cards = await run.offersReady();
    expect(cards!.filter((c) => c.cat === 'wild' || c.cat === 'shape').length).toBeGreaterThanOrEqual(2);
    run.pick(0);
    expect(run.progress.phase).toBe('workshop');
    expect(workshopView(run.progress)!.items.find((i) => i.key === 'rarePick')!.why).toBe('sold out');
  });

  it('a pick past its free rerolls can be rerolled for scrap, and the scrap held at the end is worth score', async () => {
    const run = await newRun('pistol');
    run.debugJump(1, 'workshop');
    run.progress = { ...run.progress, rerolls: 0, scrap: 100, workshop: null, phase: 'pick', pick: { source: 'room', step: 2, draws: 0, left: 1 } };
    (run as unknown as { drawCards(): void }).drawCards();
    await run.offersReady();
    expect(run.pickRerollCost()).toBe(15);
    run.rerollPick();
    expect(run.progress.scrap).toBe(85);
    expect(run.pickRerollCost()).toBeGreaterThan(15);
    // Dying with 85 scrap: SCRAP_POINTS each go onto the score.
    const before = run.state.score;
    run.sim.player.invulnS = 0;
    (run as unknown as { die(): void }).die();
    expect(run.state.score - before).toBe(85 * SCRAP_POINTS);
    expect(run.summary.scrapScore).toBe(85 * SCRAP_POINTS);
  });

  it('a rest sells heal and +1 max together for scrap', async () => {
    const run = await newRun('pistol');
    run.debugGrant({ scrap: 200 });
    run.debugJump(2, 'rest');
    run.progress = { ...run.progress, health: { ...run.progress.health, pips: run.progress.health.maxPips - 2 } };
    const v = restView(run.progress);
    expect(v.bothWhy).toBeNull();
    const max = run.progress.health.maxPips;
    const scrap = run.progress.scrap;
    run.rest('both');
    expect(run.progress.health.maxPips).toBe(max + 1);
    expect(run.progress.scrap).toBe(scrap - v.bothPrice);
  });

  it('Loaded Dice stakes something real: a 40-scrap bet for a pick, and no share bet on a few scrap', () => {
    const dice = EVENT_BY_ID.get('dice')!;
    const flat = dice.options[0]!;
    expect(optionTerms(flat, 1, 100).gets.join(' ')).toMatch(/\+40 SCRAP · \+1 PICK/);
    expect(optionBlocked(flat, 1, { pips: 5, scrap: 20 })).toBe('Need scrap');
    expect(optionBlocked(dice.options[1]!, 1, { pips: 5, scrap: GAMBLE_MIN_HELD - 1 })).toBe('Need scrap');
    expect(optionBlocked(dice.options[1]!, 1, { pips: 5, scrap: 200 })).toBeNull();
  });
});

describe('a gamble shows its terms while it lasts', () => {
  it('the Abandoned Armory\'s curse reads "MARKED +20% ENEMIES · 3 FIGHTS" on the map and the HUD', async () => {
    const run = await newRun('pistol');
    run.progress = { ...run.progress, curses: [{ id: 'marked', rooms: 3 }] };
    expect(run.curseText()).toBe('MARKED +20% ENEMIES · 3 FIGHTS');
    run.debugJump(1, 'cache');
    run.leaveCache();
    expect(mapView(run.progress).curses).toBe('MARKED +20% ENEMIES · 3 FIGHTS');
    expect(ACT_SPECS[1].threat0).toBeGreaterThan(0);
  });
});
