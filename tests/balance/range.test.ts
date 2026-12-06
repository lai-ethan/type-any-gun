import { describe, expect, it } from 'vitest';
import { budgetForRoom, fitToBudget } from '../../src/balance/budget';
import { CHARGE_KEEP_S, DUMMIES, MAX_MEASURES, RANGE_S, calibrate, measure, rangeTargetDps, targetDps } from '../../src/balance/range';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { CHARGE_DAMAGE_MAX, CHARGE_MIN_S, LIMITS, STARTER, normalize, type Effect, type Recipe, type Rule } from '../../src/recipe/schema';

const withEmitter = (e: Partial<Recipe['emitter']>, r: Recipe = STARTER): Recipe => ({ ...r, emitter: { ...r.emitter, ...e } });
const withProjectile = (p: Partial<Recipe['projectile']>, r: Recipe = STARTER): Recipe =>
  ({ ...r, projectile: { ...r.projectile, ...p } });
const rule = (trigger: Rule['trigger'], effect: Partial<Effect> & { kind: Effect['kind'] }, everyS = 1): Rule =>
  ({ trigger, effect: { power: 0.5, radius: 3, durationS: 2, count: 1, ...effect }, everyS });
const withRules = (rules: Rule[], r: Recipe = STARTER): Recipe => ({ ...r, rules });

/** "Kills everything instantly": every number at its most dangerous (as in budget.test.ts). */
const killsEverything: Recipe = {
  ...STARTER,
  emitter: { kind: 'spread', rate: 20, count: 24, spreadDeg: 30, magazine: 200, reloadS: 0.2, chargeS: 0, kick: 0, selfDamage: 0 },
  projectile: { ...STARTER.projectile, damage: 100, size: 2, flight: ['homing', 'piercing'] },
  rules: [
    rule('onHit', { kind: 'explode', power: 1, radius: 12 }),
    rule('onFire', { kind: 'slowTime', power: 1 }),
    rule('onHit', { kind: 'shock', power: 1 }),
  ],
  look: { ...STARTER.look, name: 'Kills Everything' },
  description: 'Kills everything instantly.',
};

/** Split ×5 on hit and spawn ×12 on bounce, bouncing, nested to the depth limit (as in caps.test.ts). */
function runaway(depth = 1): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, kind: 'spread', count: 6, spreadDeg: 40, rate: 20, magazine: 200, reloadS: 0.2 },
    projectile: { ...STARTER.projectile, speed: 30, lifeS: 4, flight: ['bouncing'] },
    rules: [
      rule('onHit', { kind: 'split', power: 1, count: 5 }),
      rule('onBounce', { kind: 'spawn', power: 1, count: 12, child: depth < LIMITS.maxDepth ? runaway(depth + 1) : undefined }),
    ],
  });
}

/** Pure utility: no damage, four full-power heals every 0.2 s and a pull on hit. */
const utility: Recipe = withRules(
  [...Array.from({ length: 4 }, () => rule('onTimer', { kind: 'heal', power: 1 }, 0.2)), rule('onHit', { kind: 'pull', power: 1 })],
  withProjectile({ damage: 0 }),
);

const within = (x: number, target: number, frac: number) => {
  expect(x).toBeGreaterThanOrEqual(target * (1 - frac));
  expect(x).toBeLessThanOrEqual(target * (1 + frac));
};

/**
 * Fastest of up to 10 wall-clock runs, stopping at the first under `limit` ms: the
 * limit is per call, but other test files running in parallel can stall any one run.
 */
function bestMs(f: () => void, limit: number): number {
  let best = Infinity;
  for (let i = 0; i < 10 && best >= limit; i++) {
    const t0 = performance.now();
    f();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

describe('measure', () => {
  it('measure is deterministic for a seed', () => {
    const spread = withEmitter({ kind: 'spread', count: 8, spreadDeg: 25 });
    const { ms: _a, ...a } = measure(spread, 7);
    const { ms: _b, ...b } = measure(spread, 7);
    expect(a).toEqual(b);
    const { ms: _c, ...c } = measure(spread, 8);
    expect(c.dps).not.toBe(a.dps); // the seed really drives the spread
  });

  it('STARTER measures a dps within 30% of rate × damage × duty', () => {
    const duty = (12 / 4) / (12 / 4 + 1.2);
    const m = measure(STARTER);
    within(m.dps, 4 * 12 * duty, 0.3);
    expect(m.coverage).toBe(1); // the bot sweeps the ring
    expect(m.selfPips).toBe(0);
    expect(m.maxLive).toBeGreaterThan(0);
    expect(m.ms).toBeGreaterThanOrEqual(0);
  });

  it('reads no clock of its own: ms is 0 unless the caller passes one', () => {
    expect(measure(STARTER).ms).toBe(0);
    let t = 100;
    expect(measure(STARTER, undefined, () => (t += 5)).ms).toBe(5);
  });

  it('has 12 dummies 6-14 m away and runs 10 simulated seconds', () => {
    expect(DUMMIES).toHaveLength(12);
    for (const d of DUMMIES) {
      const r = Math.hypot(d[0], d[2]);
      expect(r).toBeGreaterThanOrEqual(6 - 1e-9);
      expect(r).toBeLessThanOrEqual(14 + 1e-9);
    }
    expect(RANGE_S).toBe(10);
  });

  it('counts burn and zone ticks, which emit no hit events', () => {
    const burnOnly = withRules([rule('onHit', { kind: 'burn', power: 1 })], withProjectile({ damage: 0 }));
    expect(measure(burnOnly).dps).toBeGreaterThan(0);
    const zoneOnly = withRules([rule('onHit', { kind: 'zone', power: 1, radius: 2, durationS: 3 })], withProjectile({ damage: 0 }));
    expect(measure(zoneOnly).dps).toBeGreaterThan(0);
  });

  it('dummies never die, so a huge gun keeps dealing damage all 10 s', () => {
    const big = withProjectile({ damage: 100 });
    const m = measure(big);
    within(m.dps, 4 * 100 * (3 / 4.2), 0.3);
  });

  it('fires charge guns by releasing when charged', () => {
    const charged = withEmitter({ kind: 'charge', chargeS: 1, rate: 4 });
    // One shot per (1/rate + chargeS) at most: 1.25 s, 12 damage, about 8 shots in 10 s.
    const m = measure(charged);
    expect(m.dps).toBeGreaterThan(0.5 * 12 / 1.25);
    expect(m.dps).toBeLessThanOrEqual(12 / 1.25 + 1e-9);
  });

  it('hits lobbed shots by aiming above the dummy', () => {
    const lob = withEmitter({ kind: 'thrown' }, withProjectile({ speed: 22, gravity: 1, lifeS: 3 }));
    expect(measure(lob).dps).toBeGreaterThan(0.5 * 4 * 12 * (3 / 4.2));
  });

  it('a slow gun covers only as many dummies as it has shots', () => {
    const slow = withEmitter({ rate: 0.4, magazine: 200 });
    expect(measure(slow).coverage).toBeLessThan(1);
    expect(measure(slow).coverage).toBeGreaterThan(0);
  });

  it('counts self damage in pips and the peak of live shots', () => {
    const hurt = withEmitter({ selfDamage: 0.5, rate: 2, magazine: 200 });
    expect(measure(hurt).selfPips).toBeGreaterThanOrEqual(5); // about 20 pulls × 0.5
    const many = withEmitter({ kind: 'spread', count: 24, spreadDeg: 60, rate: 20, magazine: 200 }, withProjectile({ speed: 2, lifeS: 10 }));
    expect(measure(many).maxLive).toBe(LIMITS.maxLive);
  });
});

describe('calibrate', () => {
  it('measured dps is proportional to damage and damaging power (what lets calibrate skip re-firing)', () => {
    const child = withRules([rule('onHit', { kind: 'burn', power: 0.4 })], withProjectile({ damage: 6 }, withEmitter({ kind: 'spread', count: 3, spreadDeg: 20 })));
    const gun = withRules([
      rule('onHit', { kind: 'explode', power: 0.6, radius: 4 }), rule('onHit', { kind: 'zone', power: 0.5, durationS: 2 }),
      rule('onHit', { kind: 'shock', power: 1 }), rule('onHit', { kind: 'mark', power: 0.5 }), rule('onHit', { kind: 'spawn', count: 2, child }),
    ], withProjectile({ damage: 20 }));
    const half = (r: Recipe): Recipe => ({
      ...r,
      projectile: { ...r.projectile, damage: r.projectile.damage / 2 },
      rules: r.rules.map((x) => ({ ...x, effect: { ...x.effect,
        power: ['explode', 'burn', 'zone'].includes(x.effect.kind) ? x.effect.power / 2 : x.effect.power,
        ...(x.effect.child ? { child: half(x.effect.child) } : {}) } })),
    });
    const full = measure(gun).dps;
    expect(full).toBeGreaterThan(0);
    expect(measure(half(gun)).dps / full).toBeCloseTo(0.5, 7);
  });

  it('targetDps is budget × 0.7', () => {
    expect(targetDps(100)).toBeCloseTo(70, 12);
    expect(targetDps(budgetForRoom(8))).toBeCloseTo(192.5, 12);
  });

  it('a charged cannon buys its dps with a heavier shot first, and pays its charge back last', () => {
    // What the matcher makes of "kills everything instantly": 100 damage, 3 s charge.
    const cannon = withProjectile({ damage: 100 }, withEmitter({ kind: 'charge', chargeS: 3 }));
    expect(measure(fitToBudget(cannon, 100)).dps).toBeLessThan(0.75 * targetDps(100));
    const room1 = calibrate(cannon, budgetForRoom(1));
    within(measure(room1).dps, targetDps(budgetForRoom(1)), 0.25);
    expect(room1.emitter.kind).toBe('charge');
    // Past 100 (a charge shot may hit up to CHARGE_DAMAGE_MAX, 225: no 230-300 one-shots, C12), then a little of the 3 s wind-up back.
    expect(room1.projectile.damage).toBeGreaterThan(100);
    expect(room1.projectile.damage).toBeLessThanOrEqual(CHARGE_DAMAGE_MAX);
    expect(CHARGE_DAMAGE_MAX).toBeLessThan(230);
    expect(room1.emitter.chargeS).toBeGreaterThan(2.5);
    expect(room1.emitter.chargeS).toBeLessThanOrEqual(3);
    // Room 8 asks far more: the most damage, the other prices, then a shorter charge, never under CHARGE_KEEP_S.
    const room8 = calibrate(cannon, budgetForRoom(8));
    expect(room8.projectile.damage).toBe(CHARGE_DAMAGE_MAX);
    expect(room8.emitter.reloadS).toBe(LIMITS.reloadS[0]);
    expect(room8.emitter.chargeS).toBeLessThan(room1.emitter.chargeS);
    expect(room8.emitter.chargeS).toBeGreaterThanOrEqual(CHARGE_KEEP_S);
    within(measure(room8).dps, targetDps(budgetForRoom(8)), 0.25);
  });

  it('never pays a charge back below the gun\'s own charge or CHARGE_KEEP_S (0.8 s), whichever is shorter', () => {
    expect(CHARGE_KEEP_S).toBe(0.8);
    const needle = withProjectile({ damage: 100 }, withEmitter({ kind: 'charge', chargeS: 0.7, rate: 0.5, magazine: 1, reloadS: 4 }));
    const r = calibrate(needle, budgetForRoom(8));
    expect(r.emitter.chargeS).toBe(0.7);
    const crawl = withProjectile({ damage: 100 }, withEmitter({ kind: 'charge', chargeS: 6, rate: 0.2, magazine: 1, reloadS: 8 }));
    expect(calibrate(crawl, budgetForRoom(30)).emitter.chargeS).toBeGreaterThanOrEqual(CHARGE_KEEP_S);
  });

  it('aims at the dps a gun shows on the range: desperation and wall phasing are paid for, not free', () => {
    // The range is fired at full health with no walls, where neither does anything.
    expect(rangeTargetDps(STARTER, 100)).toBeCloseTo(targetDps(100), 12);
    const desperate = withEmitter({ desperation: 1 });
    expect(rangeTargetDps(desperate, 100)).toBeCloseTo(targetDps(100) / 1.3 ** 2, 9);
    const phasing = withProjectile({ flight: ['phasing'] });
    expect(rangeTargetDps(phasing, 100)).toBeCloseTo(targetDps(100) / 1.1, 9);
    for (const g of [desperate, phasing]) {
      const r = calibrate(g, 175);
      within(measure(r).dps, rangeTargetDps(g, 175), 0.25);
      expect(measure(r).dps).toBeLessThan(measure(calibrate(STARTER, 175)).dps);
    }
  });

  it('a capped gun with no charge pays back reload, then magazine, within LIMITS', () => {
    const slow = withProjectile({ damage: 100 }, withEmitter({ rate: 0.5, magazine: 1, reloadS: 6 }));
    const r = calibrate(slow, budgetForRoom(8));
    expect(r.emitter.reloadS).toBeLessThan(6);
    expect(r.emitter.reloadS).toBeGreaterThanOrEqual(LIMITS.reloadS[0]);
    expect(r.emitter.magazine).toBeGreaterThanOrEqual(1);
    expect(r.emitter.magazine).toBeLessThanOrEqual(LIMITS.magazine[1]);
    expect(r.emitter.rate).toBeLessThanOrEqual(3 * 0.5); // rate is bought last, at most ×3
    expect(measure(r).dps).toBeGreaterThan(measure(fitToBudget(slow, budgetForRoom(8))).dps);
  });

  it('a capped gun with every price paid buys rate, at most ×3, until within ±25%', () => {
    // A heavy flintlock at room 8: 100 damage at 0.8 shots/s is about 80 dps against a 192.5 target.
    const flintlock = withProjectile({ damage: 100 }, withEmitter({ rate: 0.8, magazine: 1, reloadS: 3 }));
    const r = calibrate(flintlock, budgetForRoom(8));
    within(measure(r).dps, targetDps(budgetForRoom(8)), 0.25);
    expect(r.projectile.damage).toBe(100);
    // Rate only after reload and magazine are fully paid back.
    expect(r.emitter.reloadS).toBe(LIMITS.reloadS[0]);
    expect(r.emitter.magazine).toBe(LIMITS.magazine[1]);
    expect(r.emitter.rate).toBeGreaterThan(0.8);
    expect(r.emitter.rate).toBeLessThanOrEqual(3 * 0.8);
    // A charge cannon: damage up to CHARGE_DAMAGE_MAX, then reload, magazine and rate, the charge last.
    const cannon = withProjectile({ damage: 100 }, withEmitter({ kind: 'charge', chargeS: 3, rate: 0.7, magazine: 1, reloadS: 3 }));
    const c = calibrate(cannon, budgetForRoom(8));
    within(measure(c).dps, targetDps(budgetForRoom(8)), 0.25);
    expect(c.emitter.kind).toBe('charge');
    expect(c.projectile.damage).toBe(CHARGE_DAMAGE_MAX);
    expect(c.emitter.chargeS).toBeGreaterThanOrEqual(CHARGE_KEEP_S);
    expect(CHARGE_KEEP_S).toBeGreaterThan(CHARGE_MIN_S);
    expect(c.emitter.rate).toBeLessThanOrEqual(3 * 0.7);
  });

  it('never raises rate past ×3 of the recipe or past LIMITS, even when that leaves the gun under target', () => {
    const crawl = withProjectile({ damage: 100 }, withEmitter({ rate: 0.2, magazine: 1, reloadS: 8 }));
    const r = calibrate(crawl, budgetForRoom(8));
    expect(r.emitter.rate).toBeGreaterThan(0.2);
    expect(r.emitter.rate).toBeLessThanOrEqual(3 * 0.2 + 1e-9);
    expect(measure(r).dps).toBeLessThan(0.75 * targetDps(budgetForRoom(8)));
    const fast = withProjectile({ damage: 100 }, withEmitter({ rate: 12, magazine: 1, reloadS: 8 }));
    expect(calibrate(fast, budgetForRoom(30)).emitter.rate).toBeLessThanOrEqual(LIMITS.rate[1]);
    // An overpowered gun's rate is only ever lowered (fitToBudget's second lever), never raised.
    expect(calibrate(killsEverything, 100).emitter.rate).toBeLessThan(killsEverything.emitter.rate);
  });

  it('returns the measured candidate closest to target, never a later round that came out worse', () => {
    // "wider chaotic harpoon gun": a wide 3-shot charge spread. Paying its charge and
    // magazine back moves when the bot fires, and it then hits nothing at all.
    const harpoon: Recipe = {
      ...STARTER,
      emitter: { kind: 'charge', rate: 1, count: 3, spreadDeg: 30, magazine: 1, reloadS: 1, chargeS: 0.5, kick: 0.3, selfDamage: 0 },
      projectile: { ...STARTER.projectile, shape: 'shard', speed: 50, size: 0.15, gravity: 0.2, lifeS: 2, damage: 25, flight: ['straight'] },
      rules: [
        rule('onHit', { kind: 'pull', power: 0.6, radius: 2 }),
        rule('onHit', { kind: 'ricochet', power: 0.5 }),
        rule('onHit', { kind: 'split', power: 0.5, count: 2 }),
      ],
    };
    const target = targetDps(100);
    const fitted = measure(fitToBudget(harpoon, 100)).dps;
    expect(fitted).toBeGreaterThan(0);
    const calibrated = measure(calibrate(harpoon, 100)).dps;
    expect(Math.abs(calibrated - target)).toBeLessThanOrEqual(Math.abs(fitted - target));
  });

  it('runs the range at most 3 times (the clock it is given is read twice per run)', () => {
    let reads = 0;
    const clock = (): number => reads++;
    const guns: Recipe[] = [killsEverything, runaway(), utility, STARTER,
      withProjectile({ damage: 100 }, withEmitter({ rate: 0.8, magazine: 1, reloadS: 3 })),
      withProjectile({ damage: 100 }, withEmitter({ kind: 'charge', chargeS: 3 }))];
    for (const g of guns) {
      for (const budget of [100, 275]) {
        reads = 0;
        calibrate(g, budget, clock);
        expect(reads / 2).toBeGreaterThanOrEqual(1);
        expect(reads / 2).toBeLessThanOrEqual(MAX_MEASURES);
        expect(MAX_MEASURES).toBe(3);
      }
    }
  });

  it('calibrate brings an overpowered and an underpowered gun within ±25% of target', () => {
    const budget = budgetForRoom(1);
    // Overpowered: fitting alone leaves it far above target.
    expect(measure(fitToBudget(killsEverything, budget)).dps).toBeGreaterThan(1.25 * targetDps(budget));
    // It homes: the range sees half its hits (range.HOMING_SEEN), so it aims at its own target.
    within(measure(calibrate(killsEverything, budget)).dps, rangeTargetDps(killsEverything, budget), 0.25);
    // Underpowered: a slow charged gun with expensive utility; fitting alone leaves it far below.
    const weak = withRules([rule('onFire', { kind: 'shield', power: 1 }), rule('onFire', { kind: 'heal', power: 1 })],
      withEmitter({ kind: 'charge', chargeS: 1.5, rate: 1 }));
    expect(measure(fitToBudget(weak, budget)).dps).toBeLessThan(0.75 * targetDps(budget));
    within(measure(calibrate(weak, budget)).dps, targetDps(budget), 0.25);
    // And at a later room's budget.
    within(measure(calibrate(STARTER, budgetForRoom(5))).dps, targetDps(budgetForRoom(5)), 0.25);
  });

  it('keeps every rule and kind, and returns a normalized recipe with a fresh description', () => {
    const r = calibrate(killsEverything, 100);
    expect(r.rules.map((x) => [x.trigger, x.effect.kind])).toEqual(killsEverything.rules.map((x) => [x.trigger, x.effect.kind]));
    expect(r.emitter.kind).toBe('spread');
    expect(normalize(r)).toEqual({ ...r, description: normalize(r).description });
    expect(r.description).toBe(describeRecipe(r));
  });

  it('is deterministic and does not mutate its input', () => {
    const before = structuredClone(killsEverything);
    expect(calibrate(killsEverything, 100)).toEqual(calibrate(killsEverything, 100));
    expect(killsEverything).toEqual(before);
  });

  it('calibrate finishes under 150 ms for the runaway recipe', () => {
    const r = runaway();
    calibrate(r, 100); // warm up the JIT
    expect(bestMs(() => calibrate(r, 100), 150)).toBeLessThan(150); // about 70 ms on an idle machine
    expect(bestMs(() => calibrate(killsEverything, 275), 150)).toBeLessThan(150);
    expect(bestMs(() => calibrate(r, 275), 150)).toBeLessThan(150);
  });

  it('a no-damage utility gun ends with dps > 0', () => {
    const r = calibrate(utility, 100);
    expect(r.projectile.damage).toBeGreaterThanOrEqual(8);
    expect(measure(r).dps).toBeGreaterThan(0);
    expect(r.rules).toHaveLength(utility.rules.length);
  });
});
