import { describe as group, expect, it } from 'vitest';
import { budgetForRoom, cost, fitToBudget } from '../../src/balance/budget';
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

/** Eight full-power heals every 0.2 s: only rule power can pay for this. */
const healStorm: Recipe = withRules(Array.from({ length: 8 }, () => rule('onTimer', { kind: 'heal', power: 1 }, 0.2)));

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
  it('STARTER costs between 15 and 40 (about 19.7 by the formula)', () => {
    expect(cost(STARTER)).toBeGreaterThanOrEqual(15);
    expect(cost(STARTER)).toBeLessThanOrEqual(40);
    // 4 × 1 × 12 × (3 / 4.2) × 0.5 × 1.15 × 1
    expect(cost(STARTER)).toBeCloseTo(4 * 12 * (3 / 4.2) * 0.5 * 1.15, 6);
  });

  it('cost rises with rate, damage, each flight and each rule', () => {
    const c = cost(STARTER);
    expect(cost(withEmitter({ rate: 8 }))).toBeGreaterThan(c);
    expect(cost(withProjectile({ damage: 30 }))).toBeGreaterThan(c);
    for (const f of ['homing', 'bouncing', 'orbiting', 'boomerang', 'piercing'] as const) {
      expect(cost(withProjectile({ flight: ['straight', f] }))).toBeGreaterThan(c);
    }
    const one = withRules([rule('onHit', { kind: 'burn' })]);
    const two = withRules([rule('onHit', { kind: 'burn' }), rule('onFire', { kind: 'mark' })]);
    expect(cost(one)).toBeGreaterThan(c);
    expect(cost(two)).toBeGreaterThan(cost(one));
  });

  it('prices lower the cost: charge, small magazine, long reload, self damage', () => {
    const c = cost(STARTER);
    expect(cost(withEmitter({ chargeS: 2 }))).toBeLessThan(c);
    expect(cost(withEmitter({ magazine: 2 }))).toBeLessThan(c);
    expect(cost(withEmitter({ reloadS: 4 }))).toBeLessThan(c);
    expect(cost(withEmitter({ selfDamage: 0.5 }))).toBeLessThan(c);
  });

  it('a rule adds EFFECTS cost × power × freq × effective rate', () => {
    // explode (30) × 1 × onHit (0.8) × rate 4
    expect(cost(withRules([rule('onHit', { kind: 'explode', power: 1 })])) - cost(STARTER)).toBeCloseTo(30 * 0.8 * 4, 6);
    // confetti costs nothing
    expect(cost(withRules([rule('onFire', { kind: 'confetti', power: 1 })]))).toBeCloseTo(cost(STARTER), 9);
  });

  it('onTimer frequency is 1 / everyS', () => {
    const every2 = cost(withRules([rule('onTimer', { kind: 'explode', power: 1 }, 2)])) - cost(STARTER);
    const every10 = cost(withRules([rule('onTimer', { kind: 'explode', power: 1 }, 10)])) - cost(STARTER);
    expect(every2).toBeCloseTo(30 * (1 / 2) * 4, 6);
    expect(every10).toBeCloseTo(30 * (1 / 10) * 4, 6);
  });

  it('selfDamage is a credit of 15 × selfDamage × effective rate', () => {
    expect(cost(STARTER) - cost(withEmitter({ selfDamage: 0.2 }))).toBeCloseTo(15 * 0.2 * 4, 6);
  });

  it('spawn adds its own cost plus half the child cost × count × freq', () => {
    const child = smallShotgun;
    const r = withRules([rule('onHit', { kind: 'spawn', power: 1, count: 3, child })]);
    const expected = cost(STARTER) + 10 * 1 * 0.8 * 4 + 0.5 * cost(child) * 3 * 0.8;
    expect(cost(r)).toBeCloseTo(expected, 6);
    expect(cost(withRules([rule('onHit', { kind: 'spawn', power: 1, count: 6, child })]))).toBeGreaterThan(cost(r));
  });

  it('spawn with no child costs the parent projectile at half size and damage, with no rules', () => {
    const parent = withRules([rule('onHit', { kind: 'spawn', power: 1, count: 2 }), rule('onFire', { kind: 'burn' })]);
    const half = withRules([], withProjectile({ size: STARTER.projectile.size / 2, damage: STARTER.projectile.damage / 2 }));
    const withoutSpawn = withRules([rule('onFire', { kind: 'burn' })]);
    expect(cost(parent)).toBeCloseTo(cost(withoutSpawn) + 10 * 0.8 * 4 + 0.5 * cost(half) * 2 * 0.8, 6);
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
    expect(r.emitter.chargeS + r.emitter.reloadS).toBeGreaterThan(killsEverything.emitter.chargeS + killsEverything.emitter.reloadS);
    // Damage to its floor, then magazine and reload in full, then only as much charge as needed.
    expect(r.projectile.damage).toBeCloseTo(0.4 * killsEverything.projectile.damage, 9);
    expect(r.emitter.magazine).toBe(1);
    expect(r.emitter.reloadS).toBe(8);
    expect(r.emitter.chargeS).toBeGreaterThan(0);
    expect(cost(r)).toBeGreaterThan(0.6 * 100);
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

    const r2 = fitToBudget(withProjectile({ damage: 100 }, withEmitter({ rate: 20, magazine: 200 })), 100);
    expect(r2.projectile.damage).toBeCloseTo(40, 9);
    expect(r2.emitter.magazine).toBeLessThan(200);
  });

  it('applies prices in order: magazine, reload, charge, kick, self damage', () => {
    const r = fitToBudget(withProjectile({ damage: 100 }, withEmitter({ rate: 20, count: 6, magazine: 200, reloadS: 0.2, kick: 0 })), 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(r.emitter.magazine).toBe(1);
    expect(r.emitter.reloadS).toBeGreaterThan(0.2);
    // Reload alone suffices here (about 1.3 s), so later prices are untouched.
    expect(r.emitter.reloadS).toBeLessThan(8);
    expect(cost(r)).toBeCloseTo(100, 6);
    expect(r.emitter.chargeS).toBe(0);
    expect(r.emitter.kick).toBe(0);
    expect(r.emitter.selfDamage).toBe(0);
  });

  it('scales rule power when prices are not enough, never removing a rule', () => {
    const r = fitToBudget(healStorm, 100);
    expect(cost(r)).toBeLessThanOrEqual(100);
    expect(r.emitter).toMatchObject({ magazine: 1, reloadS: 8, chargeS: 6, kick: 1, selfDamage: 2 });
    const powers = r.rules.map((x) => x.effect.power);
    expect(powers.every((p) => p < 1 && p > 0)).toBe(true);
    // One common factor: equal powers stay equal.
    expect(new Set(powers).size).toBe(1);
    expect(r.rules.map((x) => [x.trigger, x.effect.kind])).toEqual(healStorm.rules.map((x) => [x.trigger, x.effect.kind]));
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
    expect(r.description).toContain('6 s charge');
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
