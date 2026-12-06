import { describe as group, expect, it } from 'vitest';
import {
  DESPERATION_SHARE, SHOT_POINTS, SPAWN_SHARE, SPREAD_REF_DEG, areaFactor, budgetForRoom, cost, fitToBudget, pullRate, spreadHits,
} from '../../src/balance/budget';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../../src/recipe/parts';
import { describe } from '../../src/recipe/describe';
import { EFFECT_KINDS, LIMITS, STARTER, TRIGGER_KINDS, normalize, type Effect, type Recipe, type Rule } from '../../src/recipe/schema';

const withEmitter = (e: Partial<Recipe['emitter']>, r: Recipe = STARTER): Recipe => ({ ...r, emitter: { ...r.emitter, ...e } });
const withProjectile = (p: Partial<Recipe['projectile']>, r: Recipe = STARTER): Recipe =>
  ({ ...r, projectile: { ...r.projectile, ...p } });
const rule = (trigger: Rule['trigger'], effect: Partial<Effect> & { kind: Effect['kind'] }, everyS = 1): Rule =>
  ({ trigger, effect: { power: 0.5, radius: 3, durationS: 2, count: 1, ...effect }, everyS });
const withRules = (rules: Rule[], r: Recipe = STARTER): Recipe => ({ ...r, rules });

/** "Kills everything instantly": every number at its most dangerous. */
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

const smallShotgun: Recipe = withProjectile({ size: 0.08 }, withEmitter({ kind: 'spread', count: 5, spreadDeg: 30 }));
const shotgunOfShotguns: Recipe = withRules(
  [rule('onHit', { kind: 'spawn', count: 3, child: smallShotgun })],
  withEmitter({ kind: 'spread', count: 8, spreadDeg: 25 }),
);
/** Three levels: the gun spawns guns that spawn guns. */
const nested: Recipe = withRules(
  [rule('onHit', { kind: 'spawn', count: 4, power: 1, child: withRules([rule('onHit', { kind: 'spawn', count: 4, power: 1, child: withRules(
    [rule('onHit', { kind: 'explode', power: 1 })],
    withProjectile({ damage: 60 }, withEmitter({ count: 6 })),
  ) })], withProjectile({ damage: 80 }, withEmitter({ count: 6 }))) })],
  withProjectile({ damage: 100, flight: ['homing'] }, withEmitter({ rate: 20, count: 12, magazine: 200, reloadS: 0.2 })),
);

/** Eight full-power heals every 0.2 s on a charge gun: only rule power can pay for this. */
const healStorm: Recipe = withRules(Array.from({ length: 8 }, () => rule('onTimer', { kind: 'heal', power: 1 }, 0.2)),
  withEmitter({ kind: 'charge' }));

/** Every rule, recursively, as [kind, trigger] pairs. */
function shape(r: Recipe): unknown {
  return r.rules.map((x) => [x.trigger, x.effect.kind, x.effect.child ? shape(x.effect.child) : null]);
}
const substance = (r: Recipe) => ({ emitter: r.emitter, projectile: r.projectile, rules: r.rules, look: r.look });

group('budgetForRoom', () => {
  it('budgetForRoom(1) = 100, (8) = 275', () => {
    expect(budgetForRoom(1)).toBe(100);
    expect(budgetForRoom(8)).toBe(275);
    expect(budgetForRoom(2)).toBe(125);
  });
});

group('cost', () => {
  const pulls = 12 / (11 * 0.25 + 1.2); // STARTER: (magazine − 1) gaps, then the reload
  const starterShot = 12 * SHOT_POINTS * 1.15; // damage × SHOT_POINTS × (1 + size)
  const extra = (r: Recipe) => cost(r) - cost(STARTER);

  it('STARTER costs between 15 and 40 (pulls × damage × SHOT_POINTS × (1 + size))', () => {
    expect(cost(STARTER)).toBeGreaterThanOrEqual(15);
    expect(cost(STARTER)).toBeLessThanOrEqual(40);
    expect(pullRate(STARTER.emitter)).toBeCloseTo(pulls, 12);
    expect(cost(STARTER)).toBeCloseTo(pulls * starterShot, 9);
  });

  it('pullRate follows the sim: charge only on the charge emitter, a burst blocks the next pull', () => {
    // 3 rounds, 0.5 s apart plus a 1 s charge each, then a 2 s reload: 2 × 1.5 + 1 + 2 = 6 s per 3 pulls.
    expect(pullRate({ ...STARTER.emitter, kind: 'charge', rate: 2, magazine: 3, chargeS: 1, reloadS: 2 })).toBeCloseTo(0.5, 12);
    expect(pullRate({ ...STARTER.emitter, chargeS: 3 })).toBeCloseTo(pulls, 12);
    // A reload shorter than the cooldown waits for the cooldown.
    expect(pullRate({ ...STARTER.emitter, rate: 0.5, magazine: 1, reloadS: 0.2 })).toBeCloseTo(0.5, 12);
    // 5-shot burst: 4 × 0.05 s outlasts the 0.1 s cooldown.
    expect(pullRate({ ...STARTER.emitter, kind: 'burst', count: 5, rate: 10, magazine: 200, reloadS: 0.2 }))
      .toBeCloseTo(200 / (199 * 0.2 + 0.2), 12);
  });

  it('cost rises with rate, damage, each rule and the flights the range rewards', () => {
    const c = cost(STARTER);
    expect(cost(withEmitter({ rate: 8 }))).toBeGreaterThan(c);
    expect(cost(withProjectile({ damage: 30 }))).toBeGreaterThan(c);
    for (const f of ['orbiting', 'boomerang', 'piercing'] as const) {
      expect(cost(withProjectile({ flight: ['straight', f] }))).toBeCloseTo(c * FLIGHTS[f].mult, 9);
      expect(cost(withProjectile({ flight: ['straight', f] }))).toBeGreaterThan(c);
    }
    // The test range found homing and bouncing shots land less often than straight ones.
    for (const f of ['homing', 'bouncing'] as const) expect(cost(withProjectile({ flight: [f] }))).toBeLessThan(c);
    const one = withRules([rule('onHit', { kind: 'burn' })]);
    const two = withRules([rule('onHit', { kind: 'burn' }), rule('onFire', { kind: 'mark' })]);
    expect(cost(one)).toBeGreaterThan(c);
    expect(cost(two)).toBeGreaterThan(cost(one));
  });

  it('prices lower the cost: charge, small magazine, long reload, self damage', () => {
    const c = cost(STARTER);
    expect(cost(withEmitter({ kind: 'charge', chargeS: 2 }))).toBeLessThan(cost(withEmitter({ kind: 'charge' })));
    expect(cost(withEmitter({ magazine: 2 }))).toBeLessThan(c);
    expect(cost(withEmitter({ reloadS: 4 }))).toBeLessThan(c);
    expect(cost(withEmitter({ selfDamage: 0.5 }))).toBeLessThan(c);
    // The sim ignores chargeS on other emitters, so it is no price there.
    expect(cost(withEmitter({ chargeS: 2 }))).toBe(c);
  });

  it('a per-shot rule adds EFFECTS cost × power × freq × shots per second', () => {
    expect(extra(withRules([rule('onHit', { kind: 'explode', power: 1 })]))).toBeCloseTo(EFFECTS.explode.cost * 0.8 * pulls, 9);
    expect(extra(withRules([rule('onFire', { kind: 'mark', power: 0.5 })]))).toBeCloseTo(EFFECTS.mark.cost * 0.5 * Math.min(pulls, 0.6), 9);
    expect(cost(withRules([rule('onFire', { kind: 'confetti', power: 1 })]))).toBeCloseTo(cost(STARTER), 9);
  });

  it('per-shot rules count every shot of a spread, and onHit / onKill only the shots that land', () => {
    const spread = withEmitter({ kind: 'spread', count: 8, spreadDeg: 25 });
    const hits = (SPREAD_REF_DEG / 12.5) ** 2;
    expect(spreadHits(25)).toBeCloseTo(hits, 12);
    expect(spreadHits(6)).toBe(1);
    expect(cost(spread)).toBeCloseTo(pulls * 8 * starterShot * hits, 9);
    const onHit = withRules([rule('onHit', { kind: 'explode', power: 1 })], spread);
    expect(cost(onHit) - cost(spread)).toBeCloseTo(EFFECTS.explode.cost * 0.8 * pulls * 8 * hits, 9);
    const onFire = withRules([rule('onFire', { kind: 'explode', power: 1 })], spread);
    expect(cost(onFire) - cost(spread)).toBeCloseTo(EFFECTS.explode.cost * pulls * 8, 9);
  });

  it('caps firings at maxPerS: a heal on every shot costs no more than one every 10 s', () => {
    expect(EFFECTS.heal.maxPerS).toBe(0.1);
    const fast = withRules([rule('onFire', { kind: 'heal', power: 1 })], withEmitter({ rate: 20, magazine: 200 }));
    expect(cost(fast) - cost(withEmitter({ rate: 20, magazine: 200 }))).toBeCloseTo(EFFECTS.heal.cost * 0.1, 9);
  });

  it('shotShare effects scale with the damage of the shot that sets them off', () => {
    const share = EFFECTS.shock.shotShare!;
    expect(share).toBeGreaterThan(0);
    expect(extra(withRules([rule('onHit', { kind: 'shock', power: 1 })])))
      .toBeCloseTo((EFFECTS.shock.cost + share * starterShot) * 0.8 * pulls, 9);
    const big = withProjectile({ damage: 48 });
    const bigShock = withRules([rule('onHit', { kind: 'shock', power: 1 })], big);
    expect(cost(bigShock) - cost(big)).toBeGreaterThan(extra(withRules([rule('onHit', { kind: 'shock', power: 1 })])));
  });

  it('area effects scale with the area reached, zones with their duration', () => {
    expect(areaFactor(3)).toBeCloseTo(1, 12);
    const r3 = extra(withRules([rule('onHit', { kind: 'explode', power: 1, radius: 3 })]));
    const r10 = extra(withRules([rule('onHit', { kind: 'explode', power: 1, radius: 10 })]));
    expect(r10 / r3).toBeCloseTo(areaFactor(10), 9);
    expect(areaFactor(10)).toBeGreaterThan(3.5);
    const z2 = extra(withRules([rule('onHit', { kind: 'zone', power: 1, durationS: 2 })]));
    const z6 = extra(withRules([rule('onHit', { kind: 'zone', power: 1, durationS: 6 })]));
    expect(z6 / z2).toBeCloseTo(3, 9);
  });

  it('time-based triggers fire per second, whatever the fire rate', () => {
    const every2 = extra(withRules([rule('onTimer', { kind: 'explode', power: 1 }, 2)]));
    const every10 = extra(withRules([rule('onTimer', { kind: 'explode', power: 1 }, 10)]));
    expect(every2).toBeCloseTo(EFFECTS.explode.cost / 2, 9);
    expect(every10).toBeCloseTo(EFFECTS.explode.cost / 10, 9);
    const fast = withEmitter({ rate: 16 });
    expect(cost(withRules([rule('onTimer', { kind: 'explode', power: 1 }, 2)], fast)) - cost(fast)).toBeCloseTo(every2, 9);
    expect(extra(withRules([rule('whileHeld', { kind: 'explode', power: 1 })]))).toBeCloseTo(EFFECTS.explode.cost * TRIGGERS.whileHeld.freq, 9);
    // Once per magazine.
    expect(extra(withRules([rule('onReload', { kind: 'explode', power: 1 })]))).toBeCloseTo(EFFECTS.explode.cost * pulls / 12, 9);
  });

  it('selfDamage is a credit of 15 × pips lost per second, at most one pip a second', () => {
    expect(cost(STARTER) - cost(withEmitter({ selfDamage: 0.2 }))).toBeCloseTo(15 * 0.2 * pulls, 9);
    expect(cost(STARTER) - cost(withEmitter({ selfDamage: 2 }))).toBeCloseTo(15, 9);
  });

  it('spawn adds a small flat cost plus its child shots, at the parent\'s firing rate', () => {
    const child = smallShotgun;
    const childShot = 12 * SHOT_POINTS * 1.08 * spreadHits(30);
    const r = withRules([rule('onHit', { kind: 'spawn', power: 1, count: 3, child })]);
    const firings = 0.8 * pulls;
    expect(extra(r)).toBeCloseTo(firings * (EFFECTS.spawn.cost + SPAWN_SHARE * 3 * 5 * childShot), 9);
    expect(cost(withRules([rule('onHit', { kind: 'spawn', power: 1, count: 6, child })]))).toBeGreaterThan(cost(r));
    // A slow charged spawner pays less for its children than a fast one.
    const slow = withEmitter({ kind: 'charge', chargeS: 2 });
    const slowSpawn = cost(withRules(r.rules, slow)) - cost(slow);
    expect(slowSpawn).toBeCloseTo(extra(r) * (pullRate(slow.emitter) / pulls), 9);
    expect(slowSpawn).toBeLessThan(extra(r) / 4);
  });

  it('spawn with no child costs the parent projectile at half size and damage, with no rules', () => {
    const parent = withRules([rule('onHit', { kind: 'spawn', power: 1, count: 2 }), rule('onFire', { kind: 'burn' })]);
    const withoutSpawn = withRules([rule('onFire', { kind: 'burn' })]);
    const halfShot = 6 * SHOT_POINTS * (1 + 0.075);
    expect(cost(parent) - cost(withoutSpawn)).toBeCloseTo(0.8 * pulls * (EFFECTS.spawn.cost + SPAWN_SHARE * 2 * 1 * halfShot), 9);
  });

  it('nested spawn costs more with each level and stays finite', () => {
    const level3 = cost(nested);
    expect(Number.isFinite(level3)).toBe(true);
    const level2 = cost(withRules([rule('onHit', { kind: 'spawn', count: 4, power: 1,
      child: withRules([], nested.rules[0]!.effect.child!) })], nested));
    expect(level3).toBeGreaterThan(level2);
  });

  it('spawn and split at depth 3 cost nothing, as the sim ignores them there', () => {
    const deep = (kind: 'spawn' | 'split'): Recipe => withRules([rule('onHit', { kind: 'spawn', count: 1, power: 0,
      child: withRules([rule('onHit', { kind: 'spawn', count: 1, power: 0,
        child: withRules([rule('onHit', { kind, power: 1, count: 3 })]) })]) })]);
    const empty = withRules([rule('onHit', { kind: 'spawn', count: 1, power: 0,
      child: withRules([rule('onHit', { kind: 'spawn', count: 1, power: 0, child: STARTER })]) })]);
    expect(cost(deep('spawn'))).toBeCloseTo(cost(empty), 9);
    expect(cost(deep('split'))).toBeCloseTo(cost(empty), 9);
  });

  it('is finite and non-negative for degenerate recipes', () => {
    const cases: Recipe[] = [
      withEmitter({ rate: LIMITS.rate[0], magazine: 1, reloadS: 8, chargeS: 0 }),
      withEmitter({ rate: LIMITS.rate[1], magazine: 1, reloadS: LIMITS.reloadS[0], chargeS: 0 }),
      withEmitter({ chargeS: 6, selfDamage: 2 }),
      withProjectile({ damage: 0 }, withEmitter({ selfDamage: 2 })),
      withProjectile({ flight: [] }),
      withRules([rule('onTimer', { kind: 'explode', power: 1 }, LIMITS.everyS[0])]),
      normalize({}),
      normalize({ emitter: { rate: 0, magazine: 0, reloadS: 0, chargeS: -1 }, projectile: { flight: [] } }),
    ];
    for (const r of cases) {
      const c = cost(r);
      expect(Number.isFinite(c)).toBe(true);
      expect(c).toBeGreaterThanOrEqual(0);
    }
    // Raw, un-normalized zeros must not produce NaN or Infinity either.
    const raw = withEmitter({ rate: 0, magazine: 0, reloadS: 0 }, withRules([rule('onTimer', { kind: 'burn' }, 0)]));
    expect(Number.isFinite(cost(raw))).toBe(true);
  });

  it('is deterministic', () => {
    expect(cost(nested)).toBe(cost(nested));
    expect(cost(killsEverything)).toBe(cost(structuredClone(killsEverything)));
  });
});

group('fitToBudget', () => {
  it('an overpowered recipe fits the budget and keeps its rules', () => {
    const r = fitToBudget(killsEverything, 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(r.rules.map((x) => x.effect.kind)).toEqual(killsEverything.rules.map((x) => x.effect.kind));
    // Damage and rate to their floors, then every price in full; a spread gun has no charge to
    // pay (the sim only charges the charge emitter), so kick and then self damage pay the rest:
    // one heavy volley every 8 s. The magazine's last step (2 to 1) overshoots, so damage is
    // raised a little back toward the floor of the budget.
    expect(r.projectile.damage).toBeGreaterThanOrEqual(0.4 * killsEverything.projectile.damage);
    expect(r.projectile.damage).toBeLessThan(0.5 * killsEverything.projectile.damage);
    expect(r.emitter.rate).toBeCloseTo(0.4 * killsEverything.emitter.rate, 9);
    expect(r.emitter.magazine).toBe(1);
    expect(r.emitter.reloadS).toBe(8);
    expect(r.emitter.chargeS).toBe(0);
    expect(r.rules.map((x) => x.effect.power)).toEqual([0.5, 0.5, 0.5]);
    expect(cost(r)).toBeGreaterThanOrEqual(0.6 * 100);
  });

  it('does not mutate its input', () => {
    const before = structuredClone(killsEverything);
    fitToBudget(killsEverything, 100);
    expect(killsEverything).toEqual(before);
  });

  it('lowers damage first, no lower than 40%', () => {
    // A strong plain gun that damage alone can fit.
    const strong = withProjectile({ damage: 60 });
    expect(cost(strong)).toBeGreaterThan(80);
    const r = fitToBudget(strong, 80);
    expect(cost(r)).toBeLessThanOrEqual(80);
    expect(r.projectile.damage).toBeLessThan(60);
    expect(r.projectile.damage).toBeGreaterThanOrEqual(24);
    expect(r.emitter).toEqual(strong.emitter);

    // Then rate, no lower than 40%, before any price.
    const fast = withProjectile({ damage: 100 }, withEmitter({ rate: 20, magazine: 30, reloadS: 0.5 }));
    const budget = cost(withProjectile({ damage: 40 }, withEmitter({ rate: 12 }, fast)));
    const r2 = fitToBudget(fast, budget);
    expect(r2.projectile.damage).toBeCloseTo(40, 9);
    expect(r2.emitter.rate).toBeLessThan(20);
    expect(r2.emitter.rate).toBeGreaterThanOrEqual(12 - 1e-6);
    expect(r2.emitter).toMatchObject({ magazine: 30, reloadS: 0.5 });
  });

  it('applies prices in order: soft magazine, reload and charge, then hard reload, charge, magazine, kick, self damage', () => {
    // Soft prices alone fit: a quarter of the magazine (at least 4), reload up to 3 s.
    const mid = withProjectile({ damage: 100 }, withEmitter({ rate: 10, magazine: 40, reloadS: 0.2, kick: 0 }));
    const soft = withProjectile({ damage: 40 }, withEmitter({ rate: 4, magazine: 10, reloadS: 3 }, mid));
    const s = fitToBudget(mid, cost(soft) * 1.001);
    expect(s.emitter.rate).toBeCloseTo(4, 9);
    expect(s.emitter.magazine).toBe(10);
    expect(s.emitter.reloadS).toBeGreaterThan(0.2);
    expect(s.emitter.reloadS).toBeLessThanOrEqual(3);
    expect(s.emitter.kick).toBe(0);
    // Far over: the hard prices, reload to 8 before the magazine, which goes only as low as it must.
    const r = fitToBudget(withProjectile({ damage: 100 }, withEmitter({ rate: 20, count: 6, magazine: 200, reloadS: 0.2, kick: 0 })), 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(cost(r)).toBeGreaterThan(90); // the magazine is an integer: within one round of the budget
    expect(r.emitter.rate).toBeCloseTo(8, 9);
    expect(r.emitter.reloadS).toBe(8);
    expect(r.emitter.magazine).toBeGreaterThan(1);
    expect(r.emitter.magazine).toBeLessThan(50);
    expect(r.emitter.chargeS).toBe(0);
    expect(r.emitter.kick).toBe(0);
    expect(r.emitter.selfDamage).toBe(0);
    // A charge gun pays a soft charge (to 2.5 s) before the hard prices.
    const charged = withProjectile({ damage: 100 }, withEmitter({ kind: 'charge', chargeS: 0.8, rate: 2, magazine: 8, reloadS: 0.5, kick: 0 }));
    const c = fitToBudget(charged, cost(withEmitter({ chargeS: 2.4, magazine: 4, reloadS: 3, rate: 0.8 }, withProjectile({ damage: 40 }, charged))));
    expect(c.emitter.chargeS).toBeGreaterThan(0.8);
    expect(c.emitter.chargeS).toBeLessThanOrEqual(2.5);
    expect(c.emitter.magazine).toBe(4);
    expect(c.emitter.reloadS).toBe(3);
  });

  it('scales rule power when soft prices are not enough, before any hard price, never removing a rule', () => {
    const r = fitToBudget(healStorm, 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(r.emitter).toMatchObject({ magazine: 4, reloadS: 3, chargeS: 2.5, kick: 0.3, selfDamage: 0 });
    const powers = r.rules.map((x) => x.effect.power);
    // Up to half the power goes before the hard prices.
    expect(powers.every((p) => p < 1 && p >= 0.5)).toBe(true);
    // One common factor: equal powers stay equal.
    expect(new Set(powers).size).toBe(1);
    expect(r.rules.map((x) => [x.trigger, x.effect.kind])).toEqual(healStorm.rules.map((x) => [x.trigger, x.effect.kind]));
  });

  it('pays the hard prices once rule power is down to half, then the rest of rule power', () => {
    // The same storm on a third of the budget.
    const r = fitToBudget(healStorm, 35);
    expect(cost(r)).toBeLessThanOrEqual(35);
    expect(r.emitter).toMatchObject({ magazine: 1, reloadS: 8, chargeS: 6, kick: 1, selfDamage: 2 });
    const powers = r.rules.map((x) => x.effect.power);
    expect(powers.every((p) => p < 0.5 && p > 0)).toBe(true);
    expect(new Set(powers).size).toBe(1);
  });

  it('fits nested spawn recipes, keeping every rule and kind at every level', () => {
    expect(cost(nested)).toBeGreaterThan(100);
    const r = fitToBudget(nested, 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(shape(r)).toEqual(shape(nested));
    const child = r.rules[0]!.effect.child!;
    expect(child.emitter.kind).toBe(nested.rules[0]!.effect.child!.emitter.kind);
    expect(child.rules[0]!.effect.child).toBeDefined();
  });

  it('scales child damage when rule power is not enough', () => {
    // A big child fired on every shot: the child's base damage is what costs.
    const bigChild = withProjectile({ damage: 100 }, withEmitter({ rate: 20, count: 24, magazine: 200, reloadS: 0.2 }));
    const r0 = withRules([rule('onFire', { kind: 'spawn', count: 12, power: 0, child: bigChild })]);
    expect(cost(r0)).toBeGreaterThan(1000);
    const r = fitToBudget(r0, 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(r.rules[0]!.effect.child!.projectile.damage).toBeLessThan(100);
    expect(r.rules[0]!.effect.count).toBe(12);
    expect(r.rules[0]!.effect.child!.emitter.count).toBe(24);
  });

  it('a weak recipe is raised to at least 60% of budget', () => {
    const weak = withProjectile({ damage: 2 });
    expect(cost(weak)).toBeLessThan(60);
    const r = fitToBudget(weak, 100);
    expect(cost(r)).toBeGreaterThanOrEqual(60);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(r.projectile.damage).toBeGreaterThan(2);
    expect(r.emitter).toEqual(weak.emitter);
  });

  it('raises a zero-damage gun too, and caps damage at 100', () => {
    const zero = fitToBudget(withProjectile({ damage: 0 }), 100);
    expect(cost(zero)).toBeGreaterThanOrEqual(60);
    // A slow charged gun cannot reach 60% of a big budget: damage stops at 100.
    const slow = fitToBudget(withEmitter({ rate: 0.2, chargeS: 6, magazine: 1, reloadS: 8 }), 275);
    expect(slow.projectile.damage).toBe(100);
    expect(cost(slow)).toBeLessThan(0.6 * 275);
  });

  it('an already-within-budget recipe is returned unchanged in substance', () => {
    const fine = withRules([rule('onHit', { kind: 'burn', power: 1 })], withProjectile({ damage: 12 }));
    const c = cost(fine);
    expect(c).toBeGreaterThanOrEqual(60);
    expect(c).toBeLessThanOrEqual(100);
    const r = fitToBudget(fine, 100);
    expect(substance(r)).toEqual(substance(fine));
    expect(cost(r)).toBe(c);
  });

  it('fitToBudget is idempotent and output is normalized', () => {
    const recipes = [STARTER, killsEverything, shotgunOfShotguns, nested, withProjectile({ damage: 2 }),
      withRules([rule('onTimer', { kind: 'heal', power: 1 }, 0.2), rule('whileHeld', { kind: 'zone', power: 1 })]),
      withEmitter({ selfDamage: 2, chargeS: 6, magazine: 1 })];
    for (const budget of [100, 175, 275]) {
      for (const r0 of recipes) {
        const once = fitToBudget(r0, budget);
        expect(normalize(once)).toEqual(once);
        expect(fitToBudget(once, budget)).toEqual(once);
        expect(cost(once)).toBeLessThanOrEqual(budget);
      }
    }
  });

  it('refreshes the description', () => {
    const r = fitToBudget(healStorm, 100);
    expect(r.description).toBe(describe(r));
    expect(r.description).toContain('Takes 2.5 s to charge');
  });

  it('every effect kind on every trigger fits room 1', () => {
    for (let i = 0; i < EFFECT_KINDS.length; i++) {
      const trigger = TRIGGER_KINDS[i % TRIGGER_KINDS.length]!;
      const r0 = withRules(Array.from({ length: 8 }, (_, j) => rule(TRIGGER_KINDS[(i + j) % TRIGGER_KINDS.length]!,
        { kind: EFFECT_KINDS[(i + j) % EFFECT_KINDS.length]!, power: 1, count: 12 }, 0.2)), withEmitter({ rate: 20, count: 24 }));
      const r = fitToBudget(r0, budgetForRoom(1));
      expect(cost(r), `${trigger} #${i}`).toBeLessThanOrEqual(100);
      expect(r.rules.map((x) => x.effect.kind)).toEqual(r0.rules.map((x) => x.effect.kind));
    }
  });
});

group('explosive pairs (onHit + onExpire of the same effect)', () => {
  const boomPair = (p = 0.6, radius = 4): Rule[] => [rule('onHit', { kind: 'explode', power: p, radius }), rule('onExpire', { kind: 'explode', power: p, radius })];
  const onHitOnly = (p = 0.6, radius = 4): Rule[] => [rule('onHit', { kind: 'explode', power: p, radius })];
  const onExpireOnly = (p = 0.6, radius = 4): Rule[] => [rule('onExpire', { kind: 'explode', power: p, radius })];

  it('a non-piercing shot either hits or expires: the pair is priced once, at the larger of the two', () => {
    const pair = cost(withRules(boomPair()));
    expect(pair).toBeCloseTo(Math.max(cost(withRules(onHitOnly())), cost(withRules(onExpireOnly()))), 9);
  });

  it('the larger weight wins: a wide spread that mostly misses prices the pair at onExpire', () => {
    const wide = withEmitter({ kind: 'spread', count: 6, spreadDeg: 60 });
    const pair = cost(withRules(boomPair(), wide));
    expect(pair).toBeCloseTo(Math.max(cost(withRules(onHitOnly(), wide)), cost(withRules(onExpireOnly(), wide))), 9);
    expect(pair).toBeCloseTo(cost(withRules(onExpireOnly(), wide)), 9);
  });

  it('two genuinely different rules are priced as before (summed)', () => {
    const base = cost(STARTER);
    const a = [rule('onHit', { kind: 'explode', power: 0.6, radius: 4 })];
    const b = [rule('onExpire', { kind: 'explode', power: 0.6, radius: 2 })];
    const c = [rule('onExpire', { kind: 'zone', power: 0.6, radius: 4 })];
    expect(cost(withRules([...a, ...b])) - base).toBeCloseTo((cost(withRules(a)) - base) + (cost(withRules(b)) - base), 9);
    expect(cost(withRules([...a, ...c])) - base).toBeCloseTo((cost(withRules(a)) - base) + (cost(withRules(c)) - base), 9);
  });

  it('a piercing shot can hit and then expire: its pair is still summed', () => {
    const pierce = withProjectile({ flight: ['piercing'] });
    const base = cost(pierce);
    const pair = cost(withRules(boomPair(), pierce)) - base;
    expect(pair).toBeCloseTo((cost(withRules(onHitOnly(), pierce)) - base) + (cost(withRules(onExpireOnly(), pierce)) - base), 9);
  });
});

group('desperation', () => {
  it(`costs (1 + ${DESPERATION_SHARE} × desperation)² of the gun before the self-damage credit`, () => {
    const gun = withProjectile({ damage: 30 }, withEmitter({ rate: 3 }));
    const base = cost(gun);
    expect(base).toBeGreaterThan(0);
    expect(cost(withEmitter({ desperation: 0 }, gun))).toBeCloseTo(base, 9);
    expect(cost(withEmitter({ desperation: 1 }, gun))).toBeCloseTo(base * (1 + DESPERATION_SHARE) ** 2, 9);
    expect(cost(withEmitter({ desperation: 0.5 }, gun))).toBeCloseTo(base * (1 + 0.5 * DESPERATION_SHARE) ** 2, 9);
  });

  it('fitToBudget pays for it: without its desperation, a fitted desperate gun is cheaper than the calm one', () => {
    const gun = withProjectile({ damage: 100 }, withEmitter({ rate: 6 }));
    const calm = fitToBudget(gun, 100);
    const desperate = fitToBudget(withEmitter({ desperation: 1 }, gun), 100);
    expect(cost(desperate)).toBeLessThanOrEqual(100 + 1e-6);
    expect(cost(withEmitter({ desperation: 0 }, desperate))).toBeLessThan(cost(calm) * 0.9);
  });
});
