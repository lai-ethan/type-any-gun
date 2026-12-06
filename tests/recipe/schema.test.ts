import { describe, expect, it } from 'vitest';
import { CHARGE_DAMAGE_MAX, CHARGE_MIN_S, LIMITS, STARTER, damageLimits, normalize, type Recipe } from '../../src/recipe/schema';

/** Nesting depth of a recipe: 1 for a recipe with no spawn children. */
function depth(r: Recipe): number {
  let deepest = 0;
  for (const rule of r.rules) {
    if (rule.effect.child) deepest = Math.max(deepest, depth(rule.effect.child));
  }
  return 1 + deepest;
}

/** A chain of `levels` recipes, each spawning the next on hit. */
function spawnChain(levels: number): unknown {
  let node: unknown = { ...STARTER, rules: [] };
  for (let i = 1; i < levels; i++) {
    node = {
      ...STARTER,
      rules: [{ trigger: 'onHit', effect: { kind: 'spawn', power: 0.5, radius: 0, durationS: 0, count: 3, child: node }, everyS: 1 }],
    };
  }
  return node;
}

const weird: unknown = {
  v: 7,
  emitter: { kind: 'laser', rate: -3, count: 2.6, spreadDeg: Infinity, magazine: '30', reloadS: 100, kick: NaN },
  projectile: { shape: 'banana', glyph: '🔫🔫🔫', speed: 1e9, size: 0, flight: ['homing', 'nope', 'homing', 'piercing'] },
  rules: [
    { trigger: 'onHit', effect: { kind: 'spawn', count: 99.7, child: spawnChain(5) } },
    { trigger: 'onKill', effect: { kind: 'explode', power: 5, child: STARTER } },
    { trigger: 'onSneeze', effect: { kind: 'explode' } },
    { trigger: 'onTimer', effect: { kind: 'zap' }, everyS: 0 },
    'not a rule',
    ...Array.from({ length: 10 }, () => ({ trigger: 'onFire', effect: { kind: 'confetti' }, everyS: 0.01 })),
  ],
  look: { name: '   ' + 'Gun'.repeat(13) + ' and more words', primary: 'red', secondary: '#00ff00', sound: 'moo', recoil: 'heavy', body: 'orb' },
  description: 42,
};

describe('normalize', () => {
  it('returns STARTER for junk', () => {
    for (const j of [null, undefined, 42, 'x', [], {}, true]) expect(normalize(j)).toEqual(STARTER);
  });

  it('returns a fresh copy, not STARTER itself', () => {
    const r = normalize({});
    expect(r).not.toBe(STARTER);
    expect(r.emitter).not.toBe(STARTER.emitter);
    expect(r.projectile.flight).not.toBe(STARTER.projectile.flight);
  });

  it('leaves a valid recipe unchanged', () => {
    expect(normalize(STARTER)).toEqual(STARTER);
  });

  it('clamps numbers and replaces NaN', () => {
    const r = normalize({ ...STARTER, emitter: { ...STARTER.emitter, rate: 9999, count: NaN } });
    expect(r.emitter.rate).toBe(20);
    expect(r.emitter.count).toBe(STARTER.emitter.count);
  });

  it('clamps low values, replaces non-numbers and Infinity, and rounds integer fields', () => {
    const r = normalize({
      emitter: { rate: 0, count: 7.6, magazine: '30', spreadDeg: Infinity, reloadS: -1 },
      projectile: { speed: 1000, size: 0, damage: -5 },
    });
    expect(r.emitter.rate).toBe(LIMITS.rate[0]);
    expect(r.emitter.count).toBe(8);
    expect(r.emitter.magazine).toBe(STARTER.emitter.magazine);
    expect(r.emitter.spreadDeg).toBe(STARTER.emitter.spreadDeg);
    expect(r.emitter.reloadS).toBe(LIMITS.reloadS[0]);
    expect(r.projectile.speed).toBe(LIMITS.speed[1]);
    expect(r.projectile.size).toBe(LIMITS.size[0]);
    expect(r.projectile.damage).toBe(0);
  });

  it('fills missing fields from STARTER and replaces unknown enum values', () => {
    const r = normalize({ emitter: { kind: 'laser', rate: 10 }, projectile: { shape: 'banana' }, look: { sound: 'moo' } });
    expect(r.v).toBe(1);
    expect(r.emitter).toEqual({ ...STARTER.emitter, rate: 10 });
    expect(r.projectile).toEqual(STARTER.projectile);
    expect(r.look).toEqual(STARTER.look);
    expect(r.description).toBe(STARTER.description);
  });

  it('keeps known flights, drops unknown and duplicate ones, and falls back when none remain', () => {
    expect(normalize({ projectile: { flight: ['homing', 'nope', 'homing', 'bouncing'] } }).projectile.flight).toEqual(['homing', 'bouncing']);
    expect(normalize({ projectile: { flight: ['nope'] } }).projectile.flight).toEqual(['straight']);
    expect(normalize({ projectile: { flight: 'homing' } }).projectile.flight).toEqual(['straight']);
  });

  it('drops rules with unknown trigger or effect kind', () => {
    const r = normalize({
      ...STARTER,
      rules: [{ trigger: 'onSneeze', effect: { kind: 'explode' } }, { trigger: 'onHit', effect: { kind: 'explode' } }],
    });
    expect(r.rules).toHaveLength(1);
    expect(r.rules[0]!.effect.power).toBeGreaterThan(0);
  });

  it('fills effect and rule defaults within limits and clamps effect numbers', () => {
    const r = normalize({
      rules: [
        { trigger: 'onHit', effect: { kind: 'explode' } },
        { trigger: 'onTimer', effect: { kind: 'burn', power: 5, radius: -1, durationS: 99, count: 30.2 }, everyS: 0 },
      ],
    });
    const [a, b] = r.rules;
    for (const [key, range] of [['power', LIMITS.power], ['radius', LIMITS.radius], ['durationS', LIMITS.durationS], ['count', LIMITS.effectCount]] as const) {
      expect(a!.effect[key]).toBeGreaterThanOrEqual(range[0]);
      expect(a!.effect[key]).toBeLessThanOrEqual(range[1]);
    }
    expect(a!.everyS).toBeGreaterThanOrEqual(LIMITS.everyS[0]);
    expect(b!.effect).toEqual({ kind: 'burn', power: 1, radius: 0, durationS: 10, count: 12 });
    expect(b!.everyS).toBe(LIMITS.everyS[0]);
  });

  it('keeps child only on spawn effects', () => {
    const r = normalize({
      rules: [
        { trigger: 'onHit', effect: { kind: 'explode', child: STARTER } },
        { trigger: 'onHit', effect: { kind: 'spawn', child: STARTER } },
      ],
    });
    expect('child' in r.rules[0]!.effect).toBe(false);
    expect(r.rules[1]!.effect.child).toEqual(STARTER);
  });

  it('cuts nesting at depth 3 and rules at 8', () => {
    const chain = normalize(spawnChain(5));
    expect(depth(chain)).toBe(3);
    // The depth-3 recipe keeps its spawn rule, but with no child.
    const level3 = chain.rules[0]!.effect.child!.rules[0]!.effect.child!;
    expect(level3.rules).toHaveLength(1);
    expect(level3.rules[0]!.effect.kind).toBe('spawn');
    expect(level3.rules[0]!.effect.child).toBeUndefined();

    const shallow = normalize(spawnChain(2));
    expect(depth(shallow)).toBe(2);

    const many = normalize({ rules: Array.from({ length: 12 }, (_, i) => ({ trigger: 'onHit', effect: { kind: 'push', power: (i + 1) / 12 } })) });
    expect(many.rules).toHaveLength(LIMITS.maxRules);
    expect(many.rules[7]!.effect.power).toBeCloseTo(8 / 12);
  });

  it('is idempotent', () => {
    expect(normalize(normalize(weird))).toEqual(normalize(weird));
  });

  it('never throws on hostile input', () => {
    const cyclic: Record<string, unknown> = { ...STARTER };
    cyclic.rules = [{ trigger: 'onHit', effect: { kind: 'spawn', child: cyclic } }];
    const getterBomb = Object.defineProperty({}, 'emitter', { get() { throw new Error('boom'); }, enumerable: true });
    expect(() => normalize(cyclic)).not.toThrow();
    expect(depth(normalize(cyclic))).toBe(LIMITS.maxDepth);
    expect(normalize(getterBomb)).toEqual(STARTER);
  });

  it('sanitises look: bad hex → default colour, name trimmed to 40 chars, glyph to 2 chars', () => {
    const r = normalize({
      projectile: { shape: 'glyph', glyph: 'abc' },
      look: { name: '   ' + 'x'.repeat(60) + '  ', primary: 'red', secondary: '#12345', sound: 'boom', recoil: 'heavy', body: 'orb' },
    });
    expect(r.look.primary).toBe(STARTER.look.primary);
    expect(r.look.secondary).toBe(STARTER.look.secondary);
    expect(r.look.name).toBe('x'.repeat(40));
    expect(r.projectile.glyph).toBe('ab');
    expect(r.look.sound).toBe('boom');
    expect(r.look.recoil).toBe('heavy');
    expect(r.look.body).toBe('orb');

    const ok = normalize({ look: { name: '  Frost Bow  ', primary: '#A1b2C3', secondary: '#0f0' } });
    expect(ok.look.name).toBe('Frost Bow');
    expect(ok.look.primary).toBe('#A1b2C3');
    expect(ok.look.secondary).toBe('#0f0');

    // Glyphs are cut by character, so an emoji is never split in half.
    expect(normalize({ projectile: { glyph: '🔫🔫🔫' } }).projectile.glyph).toBe('🔫🔫');
    expect(normalize({ look: { name: '   ' } }).look.name).toBe(STARTER.look.name);
  });
});

describe('STARTER', () => {
  it('is the plain pistol', () => {
    expect(STARTER).toEqual({
      v: 1,
      emitter: { kind: 'single', rate: 4, count: 1, spreadDeg: 0, magazine: 12, reloadS: 1.2, chargeS: 0, kick: 0.3, selfDamage: 0, desperation: 0 },
      projectile: { shape: 'sphere', glyph: '', speed: 60, size: 0.15, gravity: 0, lifeS: 2, damage: 12, flight: ['straight'] },
      rules: [],
      look: { name: 'Starter Pistol', primary: '#e8e8e8', secondary: '#ff5a36', sound: 'pew', recoil: 'snap', body: 'pistol' },
      description: 'A plain pistol.',
    });
  });
});

describe('charge time and desperation', () => {
  const emitter = (e: Record<string, unknown>) => normalize({ ...STARTER, emitter: { ...STARTER.emitter, ...e } }).emitter;

  it('a charge emitter charges for at least CHARGE_MIN_S, whatever it asks for', () => {
    expect(LIMITS.chargeS[0]).toBe(CHARGE_MIN_S);
    for (const chargeS of [0, -3, 0.1, Number.NaN, undefined]) expect(emitter({ kind: 'charge', chargeS }).chargeS).toBe(CHARGE_MIN_S);
    expect(emitter({ kind: 'charge', chargeS: 2 }).chargeS).toBe(2);
    expect(emitter({ kind: 'charge', chargeS: 99 }).chargeS).toBe(LIMITS.chargeS[1]);
  });

  it('a charge is a real wind-up: at least 0.6 s', () => {
    expect(CHARGE_MIN_S).toBeGreaterThanOrEqual(0.6);
    for (const chargeS of [0.2, 0.5]) expect(emitter({ kind: 'charge', chargeS }).chargeS).toBe(CHARGE_MIN_S);
  });

  it('a charge emitter\'s shot may hit up to CHARGE_DAMAGE_MAX; every other emitter\'s up to LIMITS.damage', () => {
    const shot = (kind: string, damage: number) => normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind }, projectile: { ...STARTER.projectile, damage } }).projectile.damage;
    expect(CHARGE_DAMAGE_MAX).toBeGreaterThan(LIMITS.damage[1]);
    expect(shot('charge', 190)).toBe(190);
    expect(shot('charge', 250)).toBe(CHARGE_DAMAGE_MAX);
    expect(shot('charge', 9999)).toBe(CHARGE_DAMAGE_MAX);
    for (const kind of ['single', 'burst', 'spread', 'beam', 'thrown']) expect(shot(kind, 250)).toBe(LIMITS.damage[1]);
    expect(damageLimits('charge')[1]).toBe(CHARGE_DAMAGE_MAX);
    expect(damageLimits('single')).toEqual(LIMITS.damage);
    // A child keeps its own kind's limit.
    const child = normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'charge' }, rules: [{ trigger: 'onHit', everyS: 1,
      effect: { kind: 'spawn', power: 1, radius: 1, durationS: 1, count: 1, child: { ...STARTER, projectile: { ...STARTER.projectile, damage: 250 } } } }] });
    expect(child.rules[0]!.effect.child!.projectile.damage).toBe(LIMITS.damage[1]);
  });

  it('other emitters keep a charge time of 0 (the sim ignores it)', () => {
    expect(emitter({ kind: 'single', chargeS: 0 }).chargeS).toBe(0);
    expect(emitter({ kind: 'burst', chargeS: 0.2 }).chargeS).toBe(0.2);
  });

  it('desperation is 0 to 1, 0 when missing', () => {
    expect(emitter({}).desperation).toBe(0);
    expect(emitter({ desperation: 0.6 }).desperation).toBe(0.6);
    expect(emitter({ desperation: 5 }).desperation).toBe(1);
    expect(emitter({ desperation: -1 }).desperation).toBe(0);
  });
});
