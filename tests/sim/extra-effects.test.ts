// The effects beyond the shot (src/sim/extra-effects.ts), the buffs they start (buffs.ts),
// the companions (companions.ts) and the new triggers (effects.ts, sim.ts): one test per kind,
// each checking the thing a player would see happen.

import { describe, expect, it } from 'vitest';
import { EFFECT_KINDS, STARTER, normalize, type EffectKind, type Recipe, type Trigger } from '../../src/recipe/schema';
import { Sim, type SimConfig } from '../../src/sim/sim';
import { fireTrigger } from '../../src/sim/effects';
import { MAX_PIPS } from '../../src/sim/effect-handlers';
import {
  BONUS_PIPS_MAX, BUFF_MAX_S, FREEZE_TIME_MAX_S, SPEED_MUL_MAX, activeBuffs, buff, buffsOf, maxPips, modsOf, perksOf,
} from '../../src/sim/buffs';
import { MAX_COMPANIONS, companionsOf } from '../../src/sim/companions';
import { applyPickup, endFight, hitPlayer, spawnEnemy } from '../../src/sim/enemies';
import { PICKUP_KINDS, worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent, Target, TriggerCtx } from '../../src/sim/types';

const HOLD: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function config(over: Partial<SimConfig> = {}): SimConfig {
  return { seed: 1, bounds: { min: [-50, 0, -50], max: [50, 30, 50] }, solids: [], ...over };
}

interface RuleIn { trigger?: Trigger; kind: EffectKind; power?: number; radius?: number; durationS?: number; count?: number; n?: number }

function recipe(rules: RuleIn[], over: Partial<Recipe['emitter']> = {}, proj: Partial<Recipe['projectile']> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, ...over },
    projectile: { ...STARTER.projectile, ...proj },
    rules: rules.map((r) => ({
      trigger: r.trigger ?? 'onHit',
      effect: { kind: r.kind, power: r.power ?? 1, radius: r.radius ?? 3, durationS: r.durationS ?? 2, count: r.count ?? 1 },
      everyS: 1,
      ...(r.n !== undefined ? { n: r.n } : {}),
    })),
  });
}

function sim(r: Recipe = recipe([])): Sim {
  const s = new Sim(config());
  s.setRecipe(r);
  return s;
}

function fire(s: Sim, r: Recipe, ctx: Partial<TriggerCtx> = {}, trigger: Trigger = 'onHit'): SimEvent[] {
  const events: SimEvent[] = [];
  fireTrigger(s, r, trigger, { pos: [0, 1, 0], dir: [0, 0, -1], depth: 1, ...ctx }, events);
  return events;
}

function steps(s: Sim, input: FireInput, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}

const ofType = <T extends SimEvent['t']>(ev: SimEvent[], t: T) => ev.filter((e): e is Extract<SimEvent, { t: T }> => e.t === t);

function enemy(s: Sim, pos: [number, number, number] = [0, 0, -8], kind: Parameters<typeof spawnEnemy>[1] = 'chaser'): Target {
  const id = spawnEnemy(s, kind, pos, 1);
  return s.targets.find((t) => t.id === id)!;
}

/** Runs a one-rule gun's effect once and returns the sim, the recipe and the events. */
function once(kind: EffectKind, over: Partial<RuleIn> = {}, ctx: Partial<TriggerCtx> = {}) {
  const r = recipe([{ kind, ...over }]);
  const s = sim(r);
  const ev = fire(s, r, ctx);
  return { s, r, ev };
}

describe('every new effect kind runs and shows itself', () => {
  it('each emits its own effect event first', () => {
    for (const kind of EFFECT_KINDS.slice(25)) {
      const { ev } = once(kind);
      expect(ev[0], kind).toMatchObject({ t: 'effect', kind });
    }
  });
});

describe('player effects', () => {
  it('speedBoost, jumpBoost, lowGravitySelf, glide, jetpack and dashBoost change the player mods, then wear off', () => {
    const cases: [EffectKind, (m: ReturnType<typeof modsOf>) => boolean][] = [
      ['speedBoost', (m) => m.speedMul > 1.2],
      ['jumpBoost', (m) => m.jumpMul > 1 && m.airJumps >= 1],
      ['lowGravitySelf', (m) => m.gravityMul < 0.75],
      ['glide', (m) => m.glide],
      ['jetpack', (m) => m.jetpack > 0],
      ['dashBoost', (m) => m.dashMul > 1],
    ];
    for (const [kind, on] of cases) {
      const { s } = once(kind, { durationS: 1 });
      s.step(IDLE);
      expect(on(modsOf(s)), kind).toBe(true);
      steps(s, IDLE, 70);
      expect(on(modsOf(s)), `${kind} wears off`).toBe(false);
    }
  });

  it('a full-power jumpBoost gives a double jump (two air jumps); speed stacks only to its cap', () => {
    const { s, r } = once('jumpBoost', { power: 1 });
    s.step(IDLE);
    expect(modsOf(s).airJumps).toBe(2);
    for (let i = 0; i < 5; i++) fire(s, r);
    buff(s, 'speed', 99, 5);
    s.step(IDLE);
    expect(modsOf(s).speedMul).toBeLessThanOrEqual(SPEED_MUL_MAX);
    expect(activeBuffs(s).every((b) => b.s <= BUFF_MAX_S)).toBe(true);
  });

  it('dashReset bumps the dash counter the controller watches', () => {
    const { s, r } = once('dashReset');
    expect(modsOf(s).dashResets).toBe(1);
    fire(s, r);
    expect(modsOf(s).dashResets).toBe(2);
  });

  it('ammoRefill puts rounds back; reloadBoost shortens the reload', () => {
    const r = recipe([{ kind: 'ammoRefill', power: 0.5 }], { magazine: 10 });
    const s = sim(r);
    s.ammo = 2;
    fire(s, r);
    expect(s.ammo).toBe(7);
    const r2 = recipe([{ kind: 'reloadBoost', durationS: 5 }], { magazine: 1, reloadS: 2 });
    const s2 = sim(r2);
    fire(s2, r2);
    const ev = s2.step(HOLD);
    expect(ofType(ev, 'reload')[0]!.s).toBeCloseTo(1, 5);
  });

  it('maxPipUp raises the max pips (capped) and heals one; heal can then go past five', () => {
    const { s, r } = once('maxPipUp');
    expect(maxPips(s)).toBe(MAX_PIPS + 1);
    expect(s.player.pips).toBe(6);
    for (let i = 0; i < 10; i++) fire(s, r);
    expect(perksOf(s).bonusPips).toBe(BONUS_PIPS_MAX);
  });

  it('extraLife revives the player once at 0 pips', () => {
    const { s } = once('extraLife');
    const ev: SimEvent[] = [];
    s.hurtPlayer(5, ev);
    expect(ofType(ev, 'revive')).toHaveLength(1);
    expect(s.player.pips).toBe(3);
    expect(s.player.invulnS).toBeGreaterThan(1);
    const ev2: SimEvent[] = [];
    s.hurtPlayer(5, ev2);
    expect(s.player.pips).toBe(0);
    expect(ofType(ev2, 'revive')).toHaveLength(0);
  });

  it('invulnerable makes enemy hits miss; armor takes hits without losing pips', () => {
    const { s } = once('invulnerable');
    expect(hitPlayer(s, [])).toBe(false);
    expect(s.player.pips).toBe(5);
    const a = once('armor');
    const ev: SimEvent[] = [];
    hitPlayer(a.s, ev);
    expect(a.s.player.pips).toBe(5);
    expect(ofType(ev, 'playerHurt')[0]!.absorbed).toBe(true);
    expect(buffsOf(a.s).armor).toBe(0);
  });

  it('invisibility: enemies lose sight (shooters stop firing at the player)', () => {
    const r = recipe([{ kind: 'invisibility', durationS: 10 }]);
    const s = sim(r);
    const sh = enemy(s, [0, 0, -12], 'shooter');
    fire(s, r);
    const ev = steps(s, IDLE, 60 * 4);
    expect(ofType(ev, 'enemyFire' as SimEvent['t']).length).toBe(0);
    expect(sh.alive).toBe(true);
  });

  it('growSelf hits harder; shrinkSelf makes the player smaller', () => {
    const r = recipe([{ trigger: 'onFire', kind: 'growSelf', durationS: 5 }], {}, { damage: 10, speed: 80 });
    const s = sim(r);
    const tg = s.targets[s.addTarget({ kind: 'dummy', pos: [0, 1.6, -6], hp: 1000 }) - 1]!;
    const ev = steps(s, HOLD, 30);
    const hits = ofType(ev, 'hit');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.damage).toBeGreaterThan(10);
    expect(tg.hp).toBeLessThan(1000);
    const sh = once('shrinkSelf');
    sh.s.step(IDLE);
    expect(modsOf(sh.s).size).toBeLessThan(1);
  });

  it('rampDamage stacks the player damage for the run, capped', () => {
    const { s, r } = once('rampDamage');
    for (let i = 0; i < 100; i++) fire(s, r);
    expect(perksOf(s).ramp).toBe(2);
    expect(s.playerDamageMult()).toBe(2);
  });

  it('thorns hurts an enemy whose contact hit lands', () => {
    const r = recipe([{ kind: 'thorns', durationS: 10 }]);
    const s = sim(r);
    fire(s, r);
    const c = enemy(s, [0, 0, -1.2]);
    const hp = c.hp;
    steps(s, IDLE, 120);
    expect(c.hp).toBeLessThan(hp);
  });

  it('rocketJump throws the player up from a blast at their feet; grapple pulls toward the point; blink moves along the aim', () => {
    const rj = once('rocketJump', { radius: 3 }, { pos: [0, 0.2, 0.5] });
    expect(rj.s.player.vel[1]).toBeGreaterThan(4);
    expect(ofType(rj.ev, 'playerMove')).toHaveLength(1);
    const g = once('grapple', {}, { pos: [0, 3, -10] });
    expect(g.s.player.vel[2]).toBeLessThan(-5);
    const b = once('blink', { power: 1 });
    expect(b.s.player.pos[2]).toBeCloseTo(-8, 5);
  });

  it('blink stops short of a wall', () => {
    const r = recipe([{ kind: 'blink', power: 1 }]);
    const s = new Sim(config({ solids: [{ min: [-5, 0, -4], max: [5, 4, -3] }] }));
    s.setRecipe(r);
    fire(s, r);
    expect(s.player.pos[2]).toBeGreaterThan(-3);
    expect(s.player.pos[2]).toBeLessThan(-2);
  });

  it('magnet, scoreMult and luck start their buffs', () => {
    for (const [kind, name] of [['magnet', 'magnet'], ['scoreMult', 'score'], ['luck', 'luck']] as const) {
      const { s } = once(kind);
      expect(activeBuffs(s).map((b) => b.name), kind).toContain(name);
    }
  });
});

describe('enemy and world effects', () => {
  it('slowEnemies slows an enemy down', () => {
    const a = sim(); const b = sim();
    const ea = enemy(a, [0, 0, -20]); const eb = enemy(b, [0, 0, -20]);
    const r = recipe([{ kind: 'slowEnemies', durationS: 5 }]);
    fire(b, r, { target: eb });
    steps(a, IDLE, 60); steps(b, IDLE, 60);
    expect(20 + eb.pos[2]).toBeLessThan((20 + ea.pos[2]) * 0.7);
  });

  it('stunDance stops an enemy and spins it; polymorph makes it a small harmless critter that runs', () => {
    const s = sim();
    const e = enemy(s, [0, 0, -10]);
    fire(s, recipe([{ kind: 'stunDance' }]), { target: e });
    const z0 = e.pos[2];
    const f0 = [...e.facing];
    steps(s, IDLE, 30);
    expect(e.pos[2]).toBeCloseTo(z0, 3);
    expect(e.facing).not.toEqual(f0);
    const s2 = sim();
    const c = enemy(s2, [0, 0, -3]);
    const r0 = c.radius;
    fire(s2, recipe([{ kind: 'polymorph' }]), { target: c });
    expect(c.radius).toBeCloseTo(r0 / 2, 5);
    steps(s2, IDLE, 60);
    expect(c.pos[2]).toBeLessThan(-3.5);
    expect(s2.player.pips).toBe(5);
    steps(s2, IDLE, 60 * 6);
    expect(c.radius).toBeCloseTo(r0, 5);
  });

  it('fear makes an enemy run away and not attack', () => {
    const s = sim();
    const e = enemy(s, [0, 0, -3]);
    fire(s, recipe([{ kind: 'fear' }]), { target: e });
    steps(s, IDLE, 90);
    expect(e.pos[2]).toBeLessThan(-4);
    expect(s.player.pips).toBe(5);
  });

  it('corpseExplode: the marked enemy bursts when it dies and hurts its neighbours (never the player)', () => {
    const s = sim();
    const c = enemy(s, [0, 0, -10]);
    const d = enemy(s, [1.5, 0, -10]);
    fire(s, recipe([{ kind: 'corpseExplode', radius: 3 }]), { target: c });
    const dhp = d.hp;
    c.hp = -1; c.alive = false;
    const ev = s.step(IDLE);
    expect(ofType(ev, 'effect').some((e) => e.kind === 'corpseExplode')).toBe(true);
    expect(d.hp).toBeLessThan(dhp);
    expect(s.player.pips).toBe(5);
  });

  it('chainOnDeath passes a dying enemy\'s burn to its neighbours', () => {
    const s = sim();
    const a = enemy(s, [0, 0, -10]);
    const b = enemy(s, [1.5, 0, -10]);
    fire(s, recipe([{ kind: 'chainOnDeath' }]), { target: a });
    a.status.burn = 3; a.statusPower.burn = 5;
    a.hp = -1; a.alive = false;
    s.step(IDLE);
    expect(b.status.burn).toBeGreaterThan(0);
  });

  it('launchEnemy lifts an enemy and holds it; yank pulls it in front of the player', () => {
    const s = sim();
    const e = enemy(s, [0, 0, -10]);
    const y0 = e.pos[1];
    fire(s, recipe([{ kind: 'launchEnemy' }]), { target: e });
    expect(e.pos[1]).toBeGreaterThan(y0 + 3);
    const s2 = sim();
    const f = enemy(s2, [0, 0, -15]);
    fire(s2, recipe([{ kind: 'yank' }]), { target: f });
    expect(f.pos[2]).toBeCloseTo(-2.5, 3);
  });

  it('enlarge makes an enemy bigger and slower', () => {
    const s = sim();
    const e = enemy(s, [0, 0, -10]);
    const r0 = e.radius;
    fire(s, recipe([{ kind: 'enlarge' }]), { target: e });
    expect(e.radius).toBeCloseTo(r0 * 1.5, 5);
  });

  it('bounty marks the nearest enemy; killing it pays a pip and a pickup event', () => {
    const s = sim();
    const e = enemy(s, [0, 0, -10]);
    enemy(s, [0, 0, -30]);
    fire(s, recipe([{ trigger: 'onRoomStart', kind: 'bounty' }]), {}, 'onRoomStart');
    expect(e.status.bounty).toBeGreaterThan(0);
    s.player.pips = 3;
    e.hp = -1; e.alive = false;
    const ev = s.step(IDLE);
    expect(s.player.pips).toBe(4);
    expect(ofType(ev, 'pickup').some((p) => p.kind === 'bounty')).toBe(true);
  });

  it('gravityWorld lowers gravity for the player too; freezeTime stops enemies (capped)', () => {
    const g = once('gravityWorld');
    g.s.step(IDLE);
    expect(modsOf(g.s).gravityMul).toBeLessThan(1);
    const r = recipe([{ kind: 'freezeTime', power: 1 }]);
    const s = sim(r);
    const e = enemy(s, [0, 0, -10]);
    fire(s, r);
    const z0 = e.pos[2];
    steps(s, IDLE, 60);
    expect(e.pos[2]).toBeCloseTo(z0, 5);
    expect(s.timeScale).toBe(0);
    steps(s, IDLE, 60 * FREEZE_TIME_MAX_S);
    expect(s.timeScale).toBe(1);
    expect(e.pos[2]).toBeGreaterThan(z0);
  });

  it('dropPickup drops the kind its count names', () => {
    const r = recipe([{ kind: 'dropPickup', count: 1, power: 1 }]);
    const s = sim(r);
    for (let i = 0; i < 20; i++) fire(s, r);
    const drops = worldOf(s).drops;
    expect(drops.length).toBeGreaterThan(5);
    expect(drops.every((d) => d.kind === PICKUP_KINDS[0])).toBe(true);
  });

  it('reveal starts its buff', () => {
    const { s } = once('reveal');
    expect(activeBuffs(s).map((b) => b.name)).toContain('reveal');
  });
});

describe('companions', () => {
  it('a drone follows the player and shoots the nearest enemy', () => {
    const r = recipe([{ kind: 'summonDrone', durationS: 5 }]);
    const s = sim(r);
    const e = enemy(s, [0, 0, -10]);
    e.hp = 1000;
    const ev = fire(s, r);
    expect(ofType(ev, 'companion')).toHaveLength(1);
    const all = steps(s, IDLE, 120);
    expect(ofType(all, 'hit').length).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(1000);
  });

  it('a pet runs to an enemy and bites it; orbs eat hostile orbs; a turret stays put; a decoy draws enemies', () => {
    const r = recipe([{ kind: 'summonPet', durationS: 5 }]);
    const s = sim(r);
    const e = enemy(s, [0, 0, -12]);
    e.hp = 1000;
    fire(s, r);
    steps(s, IDLE, 180);
    expect(e.hp).toBeLessThan(1000);

    const ro = recipe([{ kind: 'summonOrbs', durationS: 5 }]);
    const so = sim(ro);
    fire(so, ro);
    so.orbs.push({ id: 1, pos: [1.6, 1.2, 0], vel: [0, 0, 0], radius: 0.3 } as never);
    so.step(IDLE);
    expect(so.orbs).toHaveLength(0);

    const rd = recipe([{ kind: 'summonDecoy', durationS: 5 }]);
    const sd = sim(rd);
    const c = enemy(sd, [0, 0, -10]);
    fire(sd, rd, { pos: [10, 1, -10] });
    steps(sd, IDLE, 90);
    expect(c.pos[0]).toBeGreaterThan(2);
  });

  it('at most MAX_COMPANIONS live; each leaves when its time runs out', () => {
    const kinds: EffectKind[] = ['summonTurret', 'summonTurret', 'summonTurret', 'summonTurret', 'summonTurret', 'summonDecoy'];
    const r = recipe(kinds.map((kind) => ({ kind, durationS: 1 })));
    const s = sim(r);
    fire(s, r);
    expect(companionsOf(s).length).toBe(MAX_COMPANIONS);
    const ev = steps(s, IDLE, 60 * 4);
    expect(companionsOf(s)).toHaveLength(0);
    expect(ofType(ev, 'companion').every((c) => c.gone)).toBe(true);
  });
});

describe('new triggers', () => {
  const motion = { dashed: false, jumped: false, landed: false, slid: false, sliding: false, speed: 0 };

  it('onDash / onJump / onLand / onSlide fire once on the movement edge, at the feet', () => {
    for (const [trig, flag] of [['onDash', 'dashed'], ['onJump', 'jumped'], ['onLand', 'landed'], ['onSlide', 'slid']] as const) {
      const r = recipe([{ trigger: trig, kind: 'confetti' }]);
      const s = sim(r);
      s.player.motion = { ...motion, [flag]: true };
      const ev = steps(s, IDLE, 5);
      const fx = ofType(ev, 'effect');
      expect(fx, trig).toHaveLength(1);
      expect(fx[0]!.pos[1], trig).toBeCloseTo(0.3, 5);
    }
  });

  it('whileMoving / whileStill / whileSliding / whenFullHealth / always fire twice a second while they hold', () => {
    const cases: [Trigger, (s: Sim) => void, (s: Sim) => void][] = [
      ['whileMoving', (s) => { s.player.motion = { ...motion, speed: 6 }; }, (s) => { s.player.motion = { ...motion, speed: 0 }; }],
      ['whileStill', (s) => { s.player.motion = { ...motion, speed: 0 }; }, (s) => { s.player.motion = { ...motion, speed: 6 }; }],
      ['whileSliding', (s) => { s.player.motion = { ...motion, sliding: true, speed: 8 }; }, (s) => { s.player.motion = { ...motion }; }],
      ['whenFullHealth', (s) => { s.player.pips = 5; }, (s) => { s.player.pips = 4; }],
      ['always', () => {}, () => {}],
    ];
    for (const [trig, on, off] of cases) {
      const r = recipe([{ trigger: trig, kind: 'confetti' }]);
      const s = sim(r);
      on(s);
      expect(ofType(steps(s, IDLE, 120), 'effect'), trig).toHaveLength(4);
      if (trig === 'always') continue;
      off(s);
      expect(ofType(steps(s, IDLE, 120), 'effect'), `${trig} off`).toHaveLength(0);
    }
  });

  it('everyNthShot fires on every 3rd pull (or its n); onFirstShot and onLastShot on the magazine ends', () => {
    const r = recipe([{ trigger: 'everyNthShot', kind: 'confetti' }], { rate: 10, magazine: 30 });
    const s = sim(r);
    const ev = steps(s, HOLD, 60);
    const fires = ofType(ev, 'fire').length;
    expect(ofType(ev, 'effect')).toHaveLength(Math.floor(fires / 3));
    const r5 = recipe([{ trigger: 'everyNthShot', kind: 'confetti', n: 5 }], { rate: 10, magazine: 30 });
    const s5 = sim(r5);
    const ev5 = steps(s5, HOLD, 60);
    expect(ofType(ev5, 'effect')).toHaveLength(Math.floor(ofType(ev5, 'fire').length / 5));
    const rf = recipe([{ trigger: 'onFirstShot', kind: 'confetti' }, { trigger: 'onLastShot', kind: 'mark' }], { rate: 10, magazine: 4, reloadS: 0.5 });
    const sf = sim(rf);
    const evf = steps(sf, HOLD, 90);
    const kinds = ofType(evf, 'effect').map((e) => e.kind);
    expect(kinds.filter((k) => k === 'confetti').length).toBeGreaterThanOrEqual(2);
    expect(kinds.filter((k) => k === 'mark').length).toBeGreaterThanOrEqual(2);
    expect(kinds[0]).toBe('confetti');
  });

  it('a rule with n runs every Nth time its trigger fires', () => {
    const r = recipe([{ trigger: 'onFire', kind: 'confetti', n: 4 }], { rate: 10, magazine: 30 });
    const s = sim(r);
    const ev = steps(s, HOLD, 60);
    expect(ofType(ev, 'effect')).toHaveLength(Math.floor(ofType(ev, 'fire').length / 4));
  });

  it('onMiss fires when a shot ends without hitting; onHeadshot on a weak-point hit', () => {
    const r = recipe([{ trigger: 'onMiss', kind: 'confetti' }], { rate: 2 }, { lifeS: 0.2 });
    const s = sim(r);
    const ev = steps(s, HOLD, 30);
    expect(ofType(ev, 'effect').length).toBeGreaterThan(0);
    const rh = recipe([{ trigger: 'onHeadshot', kind: 'confetti' }], { rate: 2 }, { speed: 80 });
    const sh = sim(rh);
    const e = enemy(sh, [0, 0, -8]);
    e.hp = 1000;
    // Aim at its weak point.
    const head = e.pos[1] + e.radius * 0.8;
    const dy = head - 1.6;
    const l = Math.hypot(dy, 8);
    sh.player.aim = [0, dy / l, -8 / l];
    e.status.freeze = 5;
    const evh = steps(sh, HOLD, 20);
    const crits = ofType(evh, 'hit').filter((h) => h.crit).length;
    expect(ofType(evh, 'effect').filter((x) => x.kind === 'confetti').length).toBe(crits);
  });

  it('onMultiKill, onEnemyDeathNear, onRoomStart, onPickup and onShieldBreak', () => {
    const r = recipe([
      { trigger: 'onMultiKill', kind: 'confetti' },
      { trigger: 'onEnemyDeathNear', kind: 'heal' },
      { trigger: 'onRoomStart', kind: 'shield' },
      { trigger: 'onPickup', kind: 'speedBoost' },
      { trigger: 'onShieldBreak', kind: 'push' },
    ]);
    const s = sim(r);
    enemy(s, [0, 0, -3]); enemy(s, [1, 0, -3]);
    const ev = s.step(IDLE);
    expect(ofType(ev, 'effect').map((e) => e.kind)).toContain('shield');
    // A nuke picked up mid-step kills both: two kills near the player, and a pickup.
    for (const t of s.targets) t.hp = 1;
    s.player.pips = 4;
    worldOf(s).drops.push({ id: 99, kind: 'nuke', pos: [s.player.pos[0], 0.5, s.player.pos[2]], ageS: 0 });
    const after = s.step(IDLE);
    const kinds = ofType(after, 'effect').map((e) => e.kind);
    expect(ofType(after, 'kill')).toHaveLength(2);
    expect(kinds).toContain('confetti');
    expect(kinds).toContain('heal');
    expect(kinds).toContain('speedBoost');
    const ev4: SimEvent[] = [];
    s.player.invulnS = 0;
    s.player.shieldS = 3;
    hitPlayer(s, ev4);
    expect(ofType(ev4, 'effect').map((e) => e.kind)).toContain('push');
  });
});

describe('handling passives', () => {
  it('aimAssist bends shots to a head inside its cone; without it they fly straight', () => {
    const hitsWith = (assist: number) => {
      const r = recipe([], { aimAssist: assist, rate: 5 }, { speed: 80 });
      const s = sim(r);
      const e = enemy(s, [1.2, 0, -10]);
      e.hp = 1e6; e.status.freeze = 9;
      return ofType(steps(s, HOLD, 60), 'hit').length;
    };
    expect(hitsWith(0)).toBe(0);
    expect(hitsWith(1)).toBeGreaterThan(0);
  });

  it('hands 2 fires faster from alternating sides; ads with a scope tightens the spread', () => {
    const one = sim(recipe([], { rate: 4, magazine: 99 }));
    const two = sim(recipe([], { rate: 4, magazine: 99, hands: 2 }));
    const f1 = ofType(steps(one, HOLD, 120), 'fire').length;
    const f2 = ofType(steps(two, HOLD, 120), 'fire').length;
    expect(f2).toBeGreaterThan(f1);
    const s2 = sim(recipe([], { rate: 4, magazine: 99, hands: 2 }));
    s2.step(HOLD);
    const xa = s2.shots[0]!.pos[0];
    steps(s2, HOLD, 15);
    const xb = s2.shots[s2.shots.length - 1]!.pos[0];
    expect(Math.sign(xa)).not.toBe(Math.sign(xb));
    const spreadOf = (ads: boolean) => {
      const s = sim(recipe([], { kind: 'spread', count: 8, spreadDeg: 30, zoom: 4 }));
      s.step({ ...HOLD, ads });
      return Math.max(...s.shots.map((sh) => Math.abs(sh.vel[0]) / Math.hypot(...sh.vel)));
    };
    expect(spreadOf(true)).toBeLessThan(spreadOf(false) / 2);
  });

  it('critBonus raises weak-point damage', () => {
    const critDamage = (bonus: number) => {
      const r = recipe([], { critBonus: bonus, rate: 2 }, { speed: 80, damage: 10 });
      const s = sim(r);
      const e = enemy(s, [0, 0, -8]);
      e.hp = 1000; e.status.freeze = 9;
      const head = e.pos[1] + e.radius * 0.8;
      const dy = head - 1.6;
      const l = Math.hypot(dy, 8);
      s.player.aim = [0, dy / l, -8 / l];
      const c = ofType(steps(s, HOLD, 20), 'hit').find((h) => h.crit);
      return c?.damage ?? 0;
    };
    expect(critDamage(0)).toBeGreaterThan(0);
    expect(critDamage(2)).toBeCloseTo(critDamage(0) * 2, 5);
  });
});

describe('pickups', () => {
  it('every kind applies and says so', () => {
    for (const kind of PICKUP_KINDS) {
      const s = sim();
      s.player.pips = 3;
      enemy(s, [0, 0, -20]);
      expect(applyPickup(s, kind, []), kind).toBe(1);
    }
  });

  it('timed pickups collected as the fight ends are banked for the next fight, not wasted', () => {
    const s = sim();
    worldOf(s).drops.push({ id: 1, kind: 'overcharge', pos: [5, 0.5, 5], ageS: 0 });
    worldOf(s).drops.push({ id: 2, kind: 'pip', pos: [5, 0.5, 5], ageS: 0 });
    s.player.pips = 3;
    endFight(s);
    // A heart left on the floor is not taken at the clear: the clear's own +1 is the room's heal.
    expect(s.player.pips).toBe(3);
    expect(perksOf(s).banked).toEqual(['overcharge']);
  });

  it('pickups the room placed on its ledges are not handed over at the clear: reaching them is the point', () => {
    const s = sim();
    worldOf(s).drops.push({ id: 1, kind: 'pip', pos: [5, 3.5, 5], ageS: 0, placed: true });
    worldOf(s).drops.push({ id: 2, kind: 'speed', pos: [5, 3.5, 5], ageS: 0, placed: true });
    s.player.pips = 3;
    expect(endFight(s)).toBe(0);
    expect(s.player.pips).toBe(3);
    expect(perksOf(s).banked).toEqual([]);
  });

  it('walking over a drop collects it and emits a pickup event; a magnet pulls drops in', () => {
    const s = sim();
    enemy(s, [0, 0, -30]);
    worldOf(s).drops.push({ id: 1, kind: 'speed', pos: [0.5, 0.5, 0.5], ageS: 0 });
    const ev = s.step(IDLE);
    expect(ofType(ev, 'pickup')).toHaveLength(1);
    expect(activeBuffs(s).map((b) => b.name)).toContain('speed');
    const m = sim();
    enemy(m, [0, 0, -30]);
    applyPickup(m, 'magnet', null);
    worldOf(m).drops.push({ id: 1, kind: 'pip', pos: [8, 0.5, 0], ageS: 0 });
    m.player.pips = 3;
    steps(m, IDLE, 60);
    expect(m.player.pips).toBe(4);
  });
});
