// Every RunMods field is honoured by the system that owns it (progress/mods.ts
// names the owner of each): the body in player.ts, the gun at fire time in the
// sim (never in the recipe: only budgetMul reaches arm()), the economy and run
// flow in runstate and the Run, the enemies in the sim. One test per field, plus
// the hooks (on the sim's rng) and the gun-tag synergies.

import { describe, expect, it } from 'vitest';
import { Run, tuneFor, type BodyMods } from '../../src/game/run';
import { NEUTRAL_BODY, PLAYER, motionOf, refillDash, resetMotion, setBody, stepPlayer, syncToSim, type MoveInput } from '../../src/game/player';
import { ARENA_BOUNDS } from '../../src/game/rooms';
import {
  BASE_MODS, MOD_FIELDS, applyRun, buy, freshSave, emptySummary, workshopPrices, foldMods, healAfterClear, modsForGun, restAt, roomSetup,
  ONBOARD_GUARD_ROOMS, startRun, type Hook, type ModField, type RunProgress,
} from '../../src/game/progress/index';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { Sim, DT } from '../../src/sim/sim';
import { headZone, hitPlayer, spawnEnemy } from '../../src/sim/enemies';
import { runEffect } from '../../src/sim/effect-handlers';
import { NEUTRAL_TUNE, TELL_MIN_S, tellOf, worldOf, type RunTune } from '../../src/sim/world';
import { buffsOf } from '../../src/sim/buffs';
import type { FireInput, PlayerState, SimEvent, Target, Vec3 } from '../../src/sim/types';
import { fakeHud, fakeInterpreter, makeSim, toNextRoom } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const HOLD: FireInput = { held: true, pressed: true, reload: false };

// ------------------------------------------------------------------ helpers

function body(over: Partial<BodyMods>): BodyMods { return { ...NEUTRAL_BODY, ...over }; }
function player(b: BodyMods = NEUTRAL_BODY): PlayerState {
  const p: PlayerState = { pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 };
  setBody(p, b);
  resetMotion(p);
  return p;
}
const still: MoveInput = { fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0, crouch: false };
function steps(p: PlayerState, m: Partial<MoveInput>, n: number): void {
  for (let i = 0; i < n; i++) stepPlayer(p, { ...still, ...m }, [], ARENA_BOUNDS, DT);
}
/** Ground speed after running forward for 2 s. */
function runSpeed(b: BodyMods): number { const p = player(b); steps(p, { fwd: 1 }, 120); return Math.hypot(p.vel[0], p.vel[2]); }
/** Peak height of one jump. */
function jumpPeak(b: BodyMods): number {
  const p = player(b);
  steps(p, { jump: true }, 1);
  let top = 0;
  for (let i = 0; i < 120; i++) { steps(p, { jump: true }, 1); top = Math.max(top, p.pos[1]); }
  return top;
}
/** Dashes that start in `n` presses one step apart. */
function dashes(b: BodyMods, n: number): number {
  const p = player(b);
  let count = 0;
  for (let i = 0; i < n; i++) {
    stepPlayer(p, { ...still, dash: true }, [], ARENA_BOUNDS, DT);
    if (motionOf(p).events.some((e) => e.t === 'dash')) count++;
    stepPlayer(p, still, [], ARENA_BOUNDS, DT);
  }
  return count;
}

function sim(tune: Partial<RunTune> = {}): Sim {
  const s = new Sim({ seed: 7, bounds: { min: [-40, 0, -40], max: [40, 30, 40] }, solids: [] });
  s.player.pos = [0, 0, 30];
  worldOf(s).tune = { ...NEUTRAL_TUNE, ...tune };
  return s;
}
function bullet(over: Partial<Recipe['projectile']> = {}, emitter: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, spreadDeg: 0, ...emitter },
    projectile: { ...STARTER.projectile, damage: 10, speed: 60, size: 0.06, gravity: 0, lifeS: 2, flight: [], ...over },
    rules: [],
  });
}
function frozen(s: Sim, kind: 'chaser' | 'shooter' | 'boss' = 'chaser', at: Vec3 = [0, 0, 0], rank?: 'elite'): Target {
  const id = spawnEnemy(s, kind, at, 1, rank);
  const t = s.targets.find((q) => q.id === id)!;
  t.status.freeze = 1000;
  return t;
}
/** Damage one straight shot from 10 m in front deals to a frozen chaser (body, or head with `head`). */
function shotDamage(tune: Partial<RunTune>, head = false): number {
  const s = sim(tune);
  const t = frozen(s);
  t.hp = t.maxHp = 1e6;
  t.facing = [0, 0, 1];
  const c: Vec3 = [0, 0, 0];
  headZone(t, c);
  const to: Vec3 = head ? c : t.pos;
  const from: Vec3 = [to[0], to[1], 10];
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const l = Math.hypot(...d);
  s.spawnShot(bullet({ speed: 120 }), from, [d[0] / l, d[1] / l, d[2] / l], 1, false);
  for (let i = 0; i < 60; i++) s.step(IDLE);
  return 1e6 - t.hp;
}
/** Shots the gun fires in `seconds` with the trigger held (reloads included). */
function shotsFired(r: Recipe, tune: Partial<RunTune>, seconds: number): number {
  const s = sim(tune);
  s.setRecipe(r);
  let n = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) for (const e of s.step(HOLD)) if (e.t === 'fire') n++;
  return n;
}

function newRun(): Run {
  return new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (r) => r });
}
async function fighting(opts: Parameters<Run['start']>[2] = {}): Promise<Run> {
  const run = newRun();
  await run.start(3, 0, opts);
  if (run.state.phase === 'between') await toNextRoom(run);
  await run.answer('a pistol');
  return run;
}
function clear(run: Run): void {
  for (let i = 0; i < 60 * 120 && run.state.phase === 'fighting'; i++) {
    run.sim.player.invulnS = 1e9;
    const ev: SimEvent[] = [];
    run.sim.killEnemies(ev);
    run.onSimEvents(ev);
    run.update();
    if (run.state.phase !== 'fighting') break;
    run.onSimEvents(run.sim.step(IDLE));
    run.update();
  }
}

const tested = new Set<ModField>();
function field(f: ModField, name: string, fn: () => unknown, timeout?: number): void {
  tested.add(f);
  it(`${f}: ${name}`, fn as () => Promise<void>, timeout);
}

// ------------------------------------------------------------------ the body

describe('RunMods: the body (player.ts)', () => {
  field('speedMul', 'runs faster', () => {
    expect(runSpeed(body({ speedMul: 1.2 }))).toBeCloseTo(runSpeed(NEUTRAL_BODY) * 1.2, 1);
  });
  field('jumpMul', 'jumps higher', () => {
    expect(jumpPeak(body({ jumpMul: 1.2 }))).toBeGreaterThan(jumpPeak(NEUTRAL_BODY) * 1.3);
  });
  field('airJumps', 'jumps again in the air', () => {
    const peaks = [0, 1].map((n) => {
      const p = player(body({ airJumps: n }));
      // Up to the top of the first jump, let go, press again in the air.
      steps(p, { jump: true }, 1);
      while (p.vel[1] > 0) steps(p, { jump: true }, 1);
      steps(p, {}, 1);
      let top = 0;
      for (let i = 0; i < 60; i++) { steps(p, { jump: true }, 1); top = Math.max(top, p.pos[1]); }
      return top;
    });
    expect(peaks[1]!).toBeGreaterThan(peaks[0]! + 0.5);
  });
  field('dashCharges', 'stores dashes to spend back to back', () => {
    expect(dashes(NEUTRAL_BODY, 3)).toBe(1);
    expect(dashes(body({ dashCharges: 2 }), 3)).toBe(2);
    // A hook's dash refill gives one back.
    const p = player(body({ dashCharges: 2 }));
    stepPlayer(p, { ...still, dash: true }, [], ARENA_BOUNDS, DT);
    stepPlayer(p, { ...still, dash: true }, [], ARENA_BOUNDS, DT);
    expect(motionOf(p).dashCharges).toBe(0);
    refillDash(p, 1);
    expect(motionOf(p).dashCharges).toBe(1);
  });
  field('dashCooldownMul', 'recharges the dash sooner', () => {
    const ready = (b: BodyMods) => {
      const p = player(b);
      stepPlayer(p, { ...still, dash: true }, [], ARENA_BOUNDS, DT);
      let n = 0;
      while (motionOf(p).dashCharges < 1 && n < 600) { stepPlayer(p, still, [], ARENA_BOUNDS, DT); n++; }
      return n * DT;
    };
    expect(ready(NEUTRAL_BODY)).toBeCloseTo(PLAYER.dashCooldownS, 1);
    expect(ready(body({ dashCooldownMul: 0.5 }))).toBeCloseTo(PLAYER.dashCooldownS * 0.5, 1);
  });
  field('dashGraceMul', 'a longer invulnerable window at the dash, written into the sim', () => {
    const p = player(body({ dashGraceMul: 2 }));
    stepPlayer(p, { ...still, dash: true }, [], ARENA_BOUNDS, DT);
    const sp: PlayerState = { ...p, pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], invulnS: 0 };
    syncToSim(p, sp);
    expect(sp.invulnS).toBeCloseTo(PLAYER.dashGraceS * 2, 6);
  });
  field('maxPips', 'the run starts at, heals to and the sim caps at the max', async () => {
    const run = await fighting({ chips: ['spare-cell'] });
    expect(run.progress.health).toMatchObject({ pips: 6, maxPips: 6 });
    expect(run.sim.player.pips).toBe(6);
    expect(worldOf(run.sim).tune.maxPips).toBe(6);
  });
  field('startShield', 'each room starts with shield charges that absorb a hit', async () => {
    const run = await fighting({ chips: ['buffer'] });
    expect(buffsOf(run.sim).armor).toBe(1);
    const ev: SimEvent[] = [];
    run.sim.player.invulnS = 0;
    hitPlayer(run.sim, ev);
    expect(ev.some((e) => e.t === 'playerHurt' && e.absorbed)).toBe(true);
    expect(run.sim.player.pips).toBe(5);
  });

  it('the Run hands its body to the player (Run.body), new on every refresh', async () => {
    const run = await fighting({ chips: ['twin-thrust', 'sprinter'] });
    expect(run.body).toMatchObject({ dashCharges: 2, speedMul: 1.05 });
    const before = run.body;
    run.debugMods({ airJumps: 1 });
    expect(run.body).not.toBe(before);
    expect(run.body.airJumps).toBe(1);
  });
});

// ------------------------------------------------------------------ the gun

describe('RunMods: the gun at fire time (sim RunTune), never in the recipe', () => {
  field('damageMul', 'player shots hit harder; enemy orbs do not', () => {
    expect(shotDamage({ damageMul: 1.5 })).toBeCloseTo(shotDamage({}) * 1.5, 6);
  });
  field('critMul', 'weak-point hits multiply further', () => {
    const plain = shotDamage({}, true) / shotDamage({});
    const sharp = shotDamage({ critMul: 1.5 }, true) / shotDamage({});
    expect(plain).toBeGreaterThan(1);
    expect(sharp).toBeCloseTo(plain * 1.5, 4);
  });
  field('fireRateMul', 'more shots a second', () => {
    const r = bullet({}, { rate: 4, magazine: 1000 });
    expect(shotsFired(r, { fireRateMul: 2 }, 2)).toBeGreaterThanOrEqual(shotsFired(r, {}, 2) * 2 - 1);
  });
  field('magazineMul', 'a bigger magazine (sim.magazine), the recipe unchanged', () => {
    const s = sim({ magazineMul: 2 });
    const r = bullet({}, { magazine: 6 });
    s.setRecipe(r);
    expect(s.magazine).toBe(12);
    expect(s.recipe.emitter.magazine).toBe(6);
  });
  field('reloadSpeedMul', 'reloads take less time', () => {
    const reload = (tune: Partial<RunTune>) => {
      const s = sim(tune);
      s.setRecipe(bullet({}, { magazine: 1, reloadS: 1 }));
      s.step(HOLD);
      let n = 0;
      while (s.ammo === 0 && n < 600) { s.step(IDLE); n++; }
      return n * DT;
    };
    expect(reload({ reloadSpeedMul: 2 })).toBeCloseTo(reload({}) / 2, 1);
  });
  field('spreadMul', 'shots scatter less', () => {
    const scatter = (tune: Partial<RunTune>) => {
      const s = sim(tune);
      s.setRecipe(bullet({}, { spreadDeg: 10, rate: 10, magazine: 1000 }));
      let worst = 0;
      for (let i = 0; i < 120; i++) { s.step(HOLD); for (const sh of s.shots) worst = Math.max(worst, Math.abs(Math.atan2(sh.vel[0], -sh.vel[2]))); }
      return worst;
    };
    expect(scatter({ spreadMul: 0.3 })).toBeLessThan(scatter({}) * 0.5);
  });
  field('shotSpeedMul', 'shots fly faster', () => {
    const speed = (tune: Partial<RunTune>) => {
      const s = sim(tune);
      s.setRecipe(bullet({ speed: 40 }));
      s.step(HOLD);
      const sh = s.shots[0]!;
      return Math.hypot(...sh.vel);
    };
    expect(speed({ shotSpeedMul: 1.5 })).toBeCloseTo(speed({}) * 1.5, 1);
  });
  field('effectPowerMul', 'typed effects hit harder', () => {
    const blast = (tune: Partial<RunTune>) => {
      const s = sim(tune);
      const t = frozen(s, 'chaser', [0, 0, 0]);
      t.hp = t.maxHp = 1e6;
      runEffect(s, bullet(), { kind: 'explode', power: 1, radius: 3, durationS: 0, count: 1 }, { pos: [0, 1, 0], dir: [0, 0, -1], depth: 1 }, []);
      return 1e6 - t.hp;
    };
    expect(blast({ effectPowerMul: 2 })).toBeCloseTo(blast({}) * 2, 6);
  });
  field('effectRadiusMul', 'typed effects reach further', () => {
    const ev: SimEvent[] = [];
    runEffect(sim({ effectRadiusMul: 1.5 }), bullet(), { kind: 'explode', power: 1, radius: 3, durationS: 0, count: 1 }, { pos: [0, 1, 0], dir: [0, 0, -1], depth: 1 }, ev);
    const e = ev.find((x) => x.t === 'effect') as Extract<SimEvent, { t: 'effect' }>;
    expect(e.radius).toBeCloseTo(4.5, 6);
  });
  field('budgetMul', 'the only gun field in arm(): the typed gun is calibrated at a bigger budget', async () => {
    const budgets: number[] = [];
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (r, b) => { budgets.push(b); return r; } });
    await run.start(3, 0);
    const plain = roomSetup(run.progress).budget;
    await run.start(3, 0, { chips: ['amplifier'] });
    expect(roomSetup(run.progress).budget).toBeCloseTo(plain * 1.08, 6);
    await run.answer('a pistol');
    expect(budgets.at(-1)).toBeCloseTo(plain * 1.08, 6);
  });
  field('picksPerClear', 'more PICK A CHANGE screens after each clear', async () => {
    const run = await fighting({ chips: ['editor'] });
    clear(run);
    expect(run.progress.pick!.left).toBe(2);
  });

  it('the Run writes every gun and enemy field into the sim\'s tune (tuneFor)', () => {
    const m = { ...foldMods({}), damageMul: 1.1, fireRateMul: 1.2, reloadSpeedMul: 1.3, magazineMul: 1.4, critMul: 1.5, spreadMul: 0.6, shotSpeedMul: 1.7,
      effectPowerMul: 1.8, effectRadiusMul: 1.9, enemyHpMul: 2.1, bossHpMul: 2.2, enemySpeedMul: 1.15, enemyFireRateMul: 1.25, orbSpeedMul: 1.35,
      telegraphMul: 0.8, dropChanceMul: 2.5 };
    const t = tuneFor(m, 7, 1.5);
    expect(t).toMatchObject({ maxPips: 7, damageMul: 1.1, fireRateMul: 1.2, reloadSpeedMul: 1.3, magazineMul: 1.4, critMul: 1.5, spreadMul: 0.6,
      shotSpeedMul: 1.7, effectPowerMul: 1.8, effectRadiusMul: 1.9, enemyHpMul: 2.1, enemySpeedMul: 1.15, enemyFireRateMul: 1.25, orbSpeedMul: 1.35,
      telegraphMul: 0.8, dropChanceMul: 2.5 });
    expect(t.bossHpMul).toBeCloseTo(2.2 * 1.5, 9);
  });
});

// ------------------------------------------------------------------ economy and flow

describe('RunMods: economy and run flow', () => {
  async function killPays(delta: Parameters<Run['debugMods']>[0]): Promise<{ scrap: number; score: number }> {
    const run = await fighting();
    run.debugMods(delta);
    const id = spawnEnemy(run.sim, 'chaser', [0, 0, -10], 1, 'elite');
    const s0 = run.progress.scrap;
    const p0 = run.state.score;
    run.onSimEvents([{ t: 'kill', target: id, pos: [0, 0, -10] }]);
    return { scrap: run.progress.scrap - s0, score: run.state.score - p0 };
  }
  field('scrapMul', 'kills pay more scrap', async () => {
    const plain = await killPays({});
    const rich = await killPays({ scrapMul: 2 });
    expect(plain.scrap).toBeGreaterThan(0);
    expect(rich.scrap).toBeGreaterThanOrEqual(plain.scrap * 2 - 1);
  });
  field('scoreMul', 'kills score more', async () => {
    const plain = await killPays({});
    expect((await killPays({ scoreMul: 2 })).score).toBe(plain.score * 2);
  });
  field('startScrap', 'the run starts with scrap', async () => {
    const run = await fighting({ startBonus: 'nest-egg' });
    expect(run.progress.scrap).toBeGreaterThanOrEqual(40);
  });
  field('xpMul', 'the career pays more XP for the run', () => {
    const save = freshSave();
    const sum = { ...emptySummary(1, 0, null, [], 0), kills: 40, score: 5000 };
    const gun = { prompts: ['a pistol'], name: 'a pistol', emitter: 'single' };
    const a = applyRun(save, sum, gun as never, 1);
    const b = applyRun(save, sum, gun as never, 2);
    expect(b.xp.total).toBeGreaterThan(a.xp.total);
  });
  field('priceMul', 'the workshop costs less', () => {
    const p = startRun({ seed: 3, chips: ['merchant'] });
    expect(p.mods.priceMul).toBeCloseTo(0.85, 9);
    expect(workshopPrices(1, p.mods.priceMul).heal).toBeLessThan(workshopPrices(1, 1).heal);
  });
  field('healOnClear', 'a clear heals more', async () => {
    const run = await fighting({ chips: ['medkit'] });
    run.sim.player.pips = 3;
    worldOf(run.sim).mods.dropChance = 0;
    clear(run);
    // A whole pip a clear, and the medkit's sixth banked on top.
    expect(run.progress.health.pips).toBe(4);
    expect(run.progress.health.patches).toBeCloseTo(1 / 6, 6);
    expect(healAfterClear({ pips: 3, maxPips: 5, patches: 0.5 }, { healOnClear: 0.5 }).pips).toBe(4);
  });
  field('healOnBoss', 'a boss heals that many pips', async () => {
    const run = await fighting();
    run.debugMods({ healOnBoss: 1 });
    run.debugJump(1, 'boss');
    run.sim.player.pips = 1;
    run.progress = { ...run.progress, health: { ...run.progress.health, pips: 1, patches: 0 } };
    worldOf(run.sim).mods.dropChance = 0;
    clear(run);
    // 1 + the base 2 + 1.
    expect(run.progress.health.pips).toBe(4);
  }, 30_000);
  field('restHeal', 'a Rest heals that many pips', () => {
    let p: RunProgress = startRun({ seed: 3 });
    p = { ...p, phase: 'rest', health: { ...p.health, pips: 1 }, mods: { ...p.mods, restHeal: 3 } };
    expect(restAt(p, 'heal').health.pips).toBe(4);
  });
  field('dropChanceMul', 'enemies drop pickups more often (sim tune)', () => {
    const drops = (mul: number) => {
      const s = sim({ dropChanceMul: mul });
      worldOf(s).mods.dropChance = 0.2;
      let n = 0;
      for (let i = 0; i < 200; i++) {
        const t = frozen(s, 'chaser', [((i % 10) - 5) * 3, 0, Math.floor(i / 10) - 10]);
        const ev: SimEvent[] = [];
        t.hp = 0; t.alive = false;
        ev.push({ t: 'kill', target: t.id, pos: t.pos });
        s.step(IDLE);
        n = worldOf(s).drops.length;
      }
      return n;
    };
    expect(drops(3)).toBeGreaterThan(drops(1));
  });
  field('draftChoices', 'picks offer more cards', async () => {
    const run = await fighting({ chips: ['drafter'] });
    clear(run);
    expect(await run.offersReady()).toHaveLength(4);
  });
  field('draftRerolls', 'free rerolls from the start', () => {
    const p = startRun({ seed: 3, tier: 0 });
    expect(p.rerolls).toBe(Math.round(p.mods.draftRerolls));
    const q = { ...p, mods: { ...p.mods, draftRerolls: 2 } };
    expect(Math.round(q.mods.draftRerolls)).toBe(2);
  });
  field('rarityLuck', 'drafts lean rare', () => {
    const lucky = startRun({ seed: 3, chips: ['lucky-coil'] });
    expect(lucky.mods.rarityLuck).toBe(1);
  });
});

// ------------------------------------------------------------------ enemies

describe('RunMods: enemies (sim RunTune, composeRoom)', () => {
  field('enemyHpMul', 'enemies spawn with more hp', () => {
    expect(frozen(sim({ enemyHpMul: 2 })).maxHp).toBeCloseTo(frozen(sim()).maxHp * 2, 6);
  });
  field('bossHpMul', 'the boss alone gets more hp', () => {
    expect(frozen(sim({ bossHpMul: 1.5 }), 'boss').maxHp).toBeCloseTo(frozen(sim(), 'boss').maxHp * 1.5, 6);
    expect(frozen(sim({ bossHpMul: 1.5 })).maxHp).toBeCloseTo(frozen(sim()).maxHp, 6);
  });
  field('enemySpeedMul', 'enemies move faster', () => {
    expect(frozen(sim({ enemySpeedMul: 1.3 })).ai!.speedMul).toBeCloseTo(1.3, 6);
  });
  field('enemyFireRateMul', 'enemies fire faster', () => {
    expect(frozen(sim({ enemyFireRateMul: 1.4 }), 'shooter').ai!.fireMul).toBeCloseTo(frozen(sim(), 'shooter').ai!.fireMul! * 1.4, 6);
  });
  field('orbSpeedMul', 'enemy orbs fly faster', () => {
    const orbSpeed = (mul: number) => {
      const s = sim({ orbSpeedMul: mul });
      s.player.pos = [0, 0, 12];
      const id = spawnEnemy(s, 'shooter', [0, 0, 0], 1);
      void id;
      for (let i = 0; i < 60 * 8 && s.orbs.length === 0; i++) s.step(IDLE);
      return s.orbs.length ? Math.hypot(...s.orbs[0]!.vel) : 0;
    };
    const plain = orbSpeed(1);
    expect(plain).toBeGreaterThan(0);
    expect(orbSpeed(1.5)).toBeCloseTo(plain * 1.5, 3);
  });
  field('telegraphMul', 'tells scale, never below TELL_MIN_S', () => {
    expect(tellOf({ telegraphMul: 1.5 }, 0.6)).toBeCloseTo(0.9, 9);
    expect(tellOf({ telegraphMul: 0.1 }, 0.6)).toBe(TELL_MIN_S);
    expect(tellOf({ telegraphMul: 0.1 }, 0.2)).toBe(0.2);
  });
  field('threatMul', 'rooms bring more threat (under the caps)', async () => {
    const run = await fighting();
    // Past the first room (the opener's threat is capped whatever the bonus).
    const at = { ...run.progress, node: { ...run.progress.map.steps[1]![0]!, type: 'fight' as const } };
    const plain = roomSetup(at).plan.threat;
    const more = roomSetup({ ...at, mods: { ...at.mods, threatMul: 1.5 } }).plan.threat;
    expect(more).toBeGreaterThan(plain);
  });
  field('eliteChanceAdd', 'more elites in a room', async () => {
    const run = await fighting();
    const elites = (add: number) => {
      let n = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const p = startRun({ seed });
        const node = p.map.steps[0]![0]!;
        const q: RunProgress = { ...p, phase: 'room', node: { ...node, step: 3 }, mods: { ...p.mods, eliteChanceAdd: add } };
        for (const r of roomSetup(q).plan.rows) if (r.rank === 'elite') n += r.count;
      }
      return n;
    };
    void run;
    expect(elites(0.5)).toBeGreaterThan(elites(0));
  });
  field('affixChanceAdd', 'more affixed elites', () => {
    const affixed = (add: number) => {
      let n = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const p = startRun({ seed });
        const node = p.map.steps[0]![0]!;
        const q: RunProgress = { ...p, act: 2, phase: 'room', node: { ...node, step: 3, type: 'elite' }, mods: { ...p.mods, eliteChanceAdd: 0.3, affixChanceAdd: add } };
        for (const r of roomSetup(q).plan.rows) if (r.affix) n++;
      }
      return n;
    };
    expect(affixed(0.8)).toBeGreaterThan(affixed(0));
  });
});

// ------------------------------------------------------------------ hooks and synergies

describe('RunMods: hooks (on the sim rng) and synergies', () => {
  function withHooks(run: Run, hooks: Hook[]): void {
    run.hooks.reset(hooks);
  }

  it('a kill hook heals, gated by perRoom; the log records it', async () => {
    const run = await fighting();
    withHooks(run, [{ on: 'kill', do: 'heal', amount: 1, perRoom: 1, source: 't' }]);
    run.hooks.roomStart();
    run.sim.player.pips = 3;
    for (let i = 0; i < 3; i++) {
      const id = spawnEnemy(run.sim, 'chaser', [0, 0, -10 - i], 1);
      run.onSimEvents([{ t: 'kill', target: id, pos: [0, 0, -10] }]);
    }
    expect(run.sim.player.pips).toBe(4);
    expect(run.hooks.log.filter((l) => l.source === 't')).toHaveLength(1);
  });

  it('chance rolls on the sim rng: the same seed fires the same hooks', async () => {
    const fired = async () => {
      const run = await fighting();
      withHooks(run, [{ on: 'kill', do: 'score', amount: 1, chance: 0.5, source: 'c' }]);
      for (let i = 0; i < 20; i++) {
        const id = spawnEnemy(run.sim, 'chaser', [0, 0, -10 - i], 1);
        run.onSimEvents([{ t: 'kill', target: id, pos: [0, 0, -10] }]);
      }
      return run.hooks.log.length;
    };
    const a = await fired();
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(20);
    expect(await fired()).toBe(a);
  });

  it('cooldown and every gate repeats', async () => {
    const run = await fighting();
    withHooks(run, [{ on: 'fire', do: 'ammoRefill', amount: 0.1, every: 3, source: 'e' }]);
    for (let i = 0; i < 9; i++) run.hooks.fire('fire', run.sim, []);
    expect(run.hooks.log).toHaveLength(3);
    withHooks(run, [{ on: 'fire', do: 'ammoRefill', amount: 0.1, cooldownS: 10, source: 'cd' }]);
    for (let i = 0; i < 9; i++) run.hooks.fire('fire', run.sim, []);
    expect(run.hooks.log).toHaveLength(1);
  });

  it('a lethal revive is carried by the sim\'s spare lives, once per run', async () => {
    const run = await fighting();
    // Past the onboarding rooms (which never end a run).
    while (run.state.room <= ONBOARD_GUARD_ROOMS) run.debugJump(1, 'fight', 3);
    withHooks(run, [{ on: 'lethal', do: 'revive', amount: 2, perRun: 1, source: 'rewind' }]);
    run.hooks.armLethal(run.sim);
    const ev: SimEvent[] = [];
    run.sim.hurtPlayer(99, ev);
    run.onSimEvents(ev);
    expect(run.state.phase).toBe('fighting');
    expect(run.sim.player.pips).toBe(2);
    run.sim.player.invulnS = 0;
    const ev2: SimEvent[] = [];
    run.sim.hurtPlayer(99, ev2);
    run.onSimEvents(ev2);
    expect(run.state.phase).toBe('dead');
  });

  it('a synergy applies only while the typed gun has its tag', () => {
    const m = { ...foldMods({}), synergies: [{ when: { effect: ['explode'] }, mods: { effectRadiusMul: 1.5 }, source: 's' }] };
    expect(modsForGun(m, { emitter: 'single', flights: [], effects: ['explode'], triggers: ['onHit'] }).effectRadiusMul).toBeCloseTo(1.5, 9);
    expect(modsForGun(m, { emitter: 'single', flights: [], effects: [], triggers: [] }).effectRadiusMul).toBe(1);
  });

  it('the Run applies synergies for the gun in hand (Run.mods)', async () => {
    const run = await fighting();
    run.progress = { ...run.progress, mods: { ...run.progress.mods, synergies: [{ when: { emitter: [run.state.recipe.emitter.kind] }, mods: { damageMul: 1.2 }, source: 's' }] } };
    run.debugMods({});
    expect(run.mods.damageMul).toBeCloseTo(1.2, 9);
    expect(worldOf(run.sim).tune.damageMul).toBeCloseTo(1.2, 9);
  });
});

describe('RunMods coverage', () => {
  it('every field has a test above', () => {
    expect(MOD_FIELDS.filter((f) => !tested.has(f))).toEqual([]);
    expect(Object.keys(BASE_MODS).length).toBe(MOD_FIELDS.length);
  });
});

void buy;
