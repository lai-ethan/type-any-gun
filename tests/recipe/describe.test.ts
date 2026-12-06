import { describe as group, expect, it } from 'vitest';
import { describe } from '../../src/recipe/describe';
import { EFFECT_KINDS, STARTER, TRIGGER_KINDS, type Recipe, type Rule } from '../../src/recipe/schema';

const smallShotgun: Recipe = {
  ...STARTER,
  emitter: { ...STARTER.emitter, kind: 'spread', count: 5, spreadDeg: 30 },
  projectile: { ...STARTER.projectile, size: 0.08 },
};
const shotgunOfShotguns: Recipe = {
  ...STARTER,
  emitter: { ...STARTER.emitter, kind: 'spread', count: 8, spreadDeg: 25 },
  rules: [{ trigger: 'onHit', effect: { kind: 'spawn', power: 0.5, radius: 0, durationS: 0, count: 3, child: smallShotgun }, everyS: 1 }],
};
const withEmitter = (e: Partial<Recipe['emitter']>): Recipe => ({ ...STARTER, emitter: { ...STARTER.emitter, ...e } });

/** Eight rules with every effect kind cycled through, plus every price. */
function worstCase(offset: number): Recipe {
  const rules: Rule[] = Array.from({ length: 8 }, (_, i) => ({
    trigger: TRIGGER_KINDS[(i + offset) % TRIGGER_KINDS.length]!,
    effect: { kind: EFFECT_KINDS[(i * 3 + offset) % EFFECT_KINDS.length]!, power: 1, radius: 5, durationS: 5, count: 12 },
    everyS: 2.5,
  }));
  return {
    ...STARTER,
    emitter: { ...STARTER.emitter, kind: 'charge', count: 24, chargeS: 5.5, magazine: 2, reloadS: 3, selfDamage: 2 },
    projectile: { ...STARTER.projectile, flight: ['homing', 'bouncing', 'orbiting', 'boomerang', 'piercing'] },
    rules,
  };
}

group('describe: spawn children said plainly', () => {
  const spawnOf = (child: Recipe, count = 1): Recipe => ({
    ...STARTER, rules: [{ trigger: 'onEmpty', effect: { kind: 'spawn', power: 0.5, radius: 0, durationS: 0, count, child }, everyS: 1 }],
  });
  const shot = (p: Partial<Recipe['projectile']>): Recipe => ({ ...STARTER, projectile: { ...STARTER.projectile, ...p } });

  it('a child that is one shot bigger than the parent\'s is a big shot', () => {
    expect(describe(spawnOf(shot({ size: 0.6 })))).toBe('Fires single shots; when empty, fires one big shot.');
    expect(describe(spawnOf(shot({ size: 0.6 }), 2))).toBe('Fires single shots; when empty, fires 2 big shots.');
  });

  it('an orbiting child circles you', () => {
    expect(describe(spawnOf(shot({ size: 0.07, flight: ['orbiting'] })))).toBe('Fires single shots; when empty, adds a shot that circles you.');
    expect(describe(spawnOf(shot({ size: 0.07, flight: ['orbiting'] }), 3))).toBe('Fires single shots; when empty, adds 3 shots that circle you.');
  });

  it('a single emoji child is named by its emoji', () => {
    expect(describe(spawnOf(shot({ size: 0.07, shape: 'glyph', glyph: '🐟' })))).toBe('Fires single shots; when empty, releases a 🐟.');
    expect(describe(spawnOf(shot({ size: 0.07, shape: 'glyph', glyph: '🐟' }), 3))).toBe('Fires single shots; when empty, releases 3 🐟.');
  });

  it('any other child is still a mini gun', () => {
    expect(describe(spawnOf(shot({ size: 0.07 })))).toBe('Fires single shots; when empty, spawns a mini pistol.');
  });
});

group('describe', () => {
  it('names the shape of fire and the main effect', () => {
    const d = describe(shotgunOfShotguns);
    expect(d).toMatch(/spread/i);
    expect(d).toMatch(/fires|spawns/i);
    expect(d).toMatch(/spawns 3/);
    expect(d.length).toBeLessThanOrEqual(140);
  });

  it('describes the starter plainly', () => {
    expect(describe(STARTER)).toBe('Fires single shots.');
  });

  it('states prices as plain consequences', () => {
    const charge = (chargeS: number): Recipe => withEmitter({ kind: 'charge', chargeS });
    expect(describe(charge(6))).toBe('Fires single shots. Takes 6 s to charge.');
    // Up to CHARGE_AUTO_S the gun fires by itself once full: the player only holds.
    expect(describe(charge(1.1))).toMatch(/Hold 1\.1 s to charge/);
    expect(describe(charge(0.5))).toMatch(/Hold 0\.5 s to charge/);
    // Only the charge emitter charges; the sim ignores chargeS on the others.
    expect(describe(withEmitter({ chargeS: 6 }))).not.toMatch(/charge/);
    expect(describe(withEmitter({ magazine: 3 }))).toBe('Fires single shots. Only 3 shots before reloading.');
    expect(describe(withEmitter({ magazine: 3, reloadS: 2.5 }))).toBe('Fires single shots. Only 3 shots, then a slow 2.5 s reload.');
    expect(describe(withEmitter({ magazine: 1 }))).toBe('Fires single shots. Reloads after every shot.');
    expect(describe(withEmitter({ magazine: 1, reloadS: 3 }))).toBe('Fires single shots. Reloads after every shot (3 s).');
    expect(describe(withEmitter({ reloadS: 2.1 }))).toBe('Fires single shots. Reloads slowly (2.1 s).');
    expect(describe(withEmitter({ magazine: 4 }))).not.toMatch(/reload/i);
    expect(describe(withEmitter({ reloadS: 1.9 }))).not.toMatch(/reload/i);
    expect(describe(withEmitter({ selfDamage: 0.5 }))).toBe('Fires single shots. Hurts you to fire.');
    expect(describe(STARTER)).not.toMatch(/hurts you/i);
    expect(describe(withEmitter({ kind: 'charge', chargeS: 1.1, magazine: 3, selfDamage: 0.5 })))
      .toBe('Fires single shots. Hold 1.1 s to charge, only 3 shots before reloading, hurts you to fire.');
    expect(describe(charge(1.2))).toMatch(/Hold 1\.2 s to charge/);
    expect(describe(charge(3))).toMatch(/Takes 3 s to charge/);
  });

  it('uses the singular for a count of 1 and names split pieces', () => {
    expect(describe(withEmitter({ kind: 'spread', count: 1 }))).toBe('Fires a spread of 1 shot.');
    expect(describe(withEmitter({ kind: 'burst', count: 1 }))).toBe('Fires bursts of 1 shot.');
    expect(describe(withEmitter({ kind: 'burst', count: 3 }))).toBe('Fires bursts of 3 shots.');
    const split = (count: number): Recipe => ({ ...STARTER, rules: [
      { trigger: 'onHit', effect: { kind: 'split', power: 1, radius: 0, durationS: 0, count }, everyS: 1 },
    ] });
    expect(describe(split(3))).toBe('Fires single shots; on hit, splits into 3 shots.');
    expect(describe(split(1))).toBe('Fires single shots; on hit, splits into 1 shot.');
    for (let count = 1; count <= 24; count++) {
      for (const kind of ['single', 'burst', 'spread', 'charge', 'thrown'] as const) {
        expect(describe(withEmitter({ kind, count }))).not.toMatch(/\b1 (\w+ )*shots/);
      }
    }
  });

  it('names flight behaviours other than straight', () => {
    const d = describe({ ...STARTER, projectile: { ...STARTER.projectile, flight: ['straight', 'homing', 'piercing'] } });
    expect(d).toMatch(/homing/);
    expect(d).toMatch(/piercing/);
    expect(d).not.toMatch(/straight/);
  });

  it('says what each rule does and when', () => {
    const r: Recipe = { ...STARTER, rules: [
      { trigger: 'onKill', effect: { kind: 'explode', power: 1, radius: 3, durationS: 0, count: 1 }, everyS: 1 },
      { trigger: 'onTimer', effect: { kind: 'heal', power: 1, radius: 0, durationS: 0, count: 1 }, everyS: 4 },
    ] };
    const d = describe(r);
    expect(d).toMatch(/on kill, explodes/);
    expect(d).toMatch(/every 4 s, heals you/);
  });

  it('stays within 140 characters and keeps the prices when crowded', () => {
    for (let offset = 0; offset < 25; offset++) {
      const d = describe(worstCase(offset));
      expect(d.length).toBeLessThanOrEqual(140);
      expect(d).toMatch(/Takes 5\.5 s to charge, only 2 shots, then a slow 3 s reload, hurts you to fire\.$/);
      expect(d).toMatch(/…/);
    }
  });

  it('is deterministic', () => {
    const r = worstCase(3);
    expect(describe(r)).toBe(describe(structuredClone(r)));
    expect(describe(shotgunOfShotguns)).toBe(describe(structuredClone(shotgunOfShotguns)));
  });

  it('does not repeat identical clauses', () => {
    const rule: Rule = { trigger: 'onFire', effect: { kind: 'confetti', power: 0, radius: 0, durationS: 0, count: 1 }, everyS: 1 };
    const d = describe({ ...STARTER, rules: [rule, rule, rule] });
    expect(d.match(/confetti/g)).toHaveLength(1);
  });

  it('describes every effect kind', () => {
    for (const kind of EFFECT_KINDS) {
      const d = describe({ ...STARTER, rules: [{ trigger: 'onHit', effect: { kind, power: 1, radius: 3, durationS: 2, count: 2 }, everyS: 1 }] });
      expect(d).toMatch(/^Fires single shots; on hit, \S/);
    }
  });

  it('an effect on both hit and expiry reads as one clause on any impact (a bomb)', () => {
    const boom = (trigger: Rule['trigger']): Rule => ({ trigger, effect: { kind: 'explode', power: 0.6, radius: 4, durationS: 2, count: 1 }, everyS: 1 });
    const bomb: Recipe = { ...withEmitter({ kind: 'thrown' }), rules: [boom('onHit'), boom('onExpire')] };
    expect(describe(bomb)).toBe('Throws shots; on any impact, explodes.');
    expect(describe({ ...bomb, rules: [boom('onExpire')] })).toBe('Throws shots; where it lands, explodes.');
  });
});
