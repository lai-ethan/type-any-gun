import { describe, expect, it } from 'vitest';
import { matchDetailed, type MatchDetail } from '../../src/interpret/matcher';
import { COLOR_NAMES, TAG_SCHEMA, mergeTags, parseTags, type TagRead } from '../../src/interpret/tags';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { EFFECT_KINDS, EMITTER_KINDS, FLIGHT_KINDS, LIMITS, STARTER, TRIGGER_KINDS, normalize, type Recipe } from '../../src/recipe/schema';

/** Neutral tags: change nothing but what a test sets. */
const NEUTRAL: TagRead = {
  emitter: 'none', flights: [], rules: [], child: 'none',
  power: 3, rate: 3, size: 3, speed: 3, name: '', emoji: '', color: '',
};
const tags = (t: Partial<TagRead>): TagRead => ({ ...NEUTRAL, ...t });
const has = (r: Recipe, trigger: string, kind: string) => r.rules.some((x) => x.trigger === trigger && x.effect.kind === kind);

/** A recipe that is normalized and has every description written. */
function isFinished(r: Recipe): void {
  expect(normalize(r)).toEqual(r);
  expect(r.description).toBe(describeRecipe(r));
  for (const rule of r.rules) if (rule.effect.child) isFinished(rule.effect.child);
}

describe('parseTags', () => {
  const valid = {
    emitter: 'spread', flights: ['bouncing'], rules: [{ when: 'onHit', do: 'freeze' }], child: 'smaller',
    power: 4, rate: 2, size: 3, speed: 5, name: 'Frost Fan', emoji: '❄️', color: 'blue',
  };

  it('reads a valid object', () => {
    expect(parseTags(valid)).toEqual(valid);
  });

  it('reads a JSON string', () => {
    expect(parseTags(JSON.stringify(valid))).toEqual(valid);
  });

  it('drops unknown enum values and repairs bad fields', () => {
    const t = parseTags({
      emitter: 'flamethrower', flights: ['homing', 'zigzag', 'straight', 'homing'], rules: [{ when: 'onHit', do: 'melt' }, { when: 'sometimes', do: 'burn' }, { when: 'onKill', do: 'heal' }],
      child: 'bees', power: 9, rate: '2', size: 0, speed: 2.5, name: 42, emoji: 'not an emoji', color: 'chartreuse',
    })!;
    expect(t).toEqual({
      emitter: 'none', flights: ['homing'], rules: [{ when: 'onKill', do: 'heal' }], child: 'none',
      power: 3, rate: 2, size: 3, speed: 3, name: '', emoji: '', color: '',
    });
  });

  it('cuts more than 4 rules and more than 3 flights; cuts the name to 40 characters', () => {
    const t = parseTags({
      ...valid,
      flights: ['homing', 'bouncing', 'orbiting', 'boomerang', 'piercing'],
      rules: ['freeze', 'burn', 'shock', 'push', 'pull', 'mark'].map((k) => ({ when: 'onHit', do: k })),
      name: 'x'.repeat(60),
    })!;
    expect(t.rules).toHaveLength(4);
    expect(t.rules.map((r) => r.do)).toEqual(['freeze', 'burn', 'shock', 'push']);
    expect(t.flights).toEqual(['homing', 'bouncing', 'orbiting']);
    expect(t.name).toHaveLength(40);
  });

  it('keeps only the first emoji', () => {
    expect(parseTags({ ...valid, emoji: '🐟🐟 fish' })!.emoji).toBe('🐟');
  });

  it('junk is null', () => {
    for (const junk of [null, undefined, 42, true, [], 'not json', '{"emitter":"spr', '[1,2]', {}, { hello: 'world' }]) {
      expect(parseTags(junk)).toBeNull();
    }
  });
});

describe('TAG_SCHEMA', () => {
  type Node = { properties?: Record<string, Node>; required?: string[]; items?: Node; enum?: unknown[] };
  const s = TAG_SCHEMA as Node;

  it('lists the TagRead keys in order, all required, with no $ref', () => {
    const keys = ['emitter', 'flights', 'rules', 'child', 'power', 'rate', 'size', 'speed', 'name', 'emoji', 'color'];
    expect(Object.keys(s.properties!)).toEqual(keys);
    expect(s.required).toEqual(keys);
    expect(JSON.stringify(TAG_SCHEMA)).not.toContain('$ref');
    expect(JSON.parse(JSON.stringify(TAG_SCHEMA))).toEqual(TAG_SCHEMA);
  });

  it('enums cover the parts lists', () => {
    expect(s.properties!.emitter!.enum).toEqual([...EMITTER_KINDS, 'none']);
    expect(s.properties!.flights!.items!.enum).toEqual(FLIGHT_KINDS.filter((f) => f !== 'straight'));
    expect(Object.keys(s.properties!.rules!.items!.properties!)).toEqual(['when', 'do']);
    expect(s.properties!.rules!.items!.properties!.when!.enum).toEqual([...TRIGGER_KINDS]);
    expect(s.properties!.rules!.items!.properties!.do!.enum).toEqual([...EFFECT_KINDS]);
    expect(s.properties!.child!.enum).toEqual(['none', 'smaller', ...EFFECT_KINDS]);
    for (const k of ['power', 'rate', 'size', 'speed']) expect(s.properties![k]!.enum).toEqual([1, 2, 3, 4, 5]);
    expect(s.properties!.color!.enum).toEqual([...COLOR_NAMES]);
  });
});

describe('mergeTags', () => {
  it('uses the tags emitter only when the matcher found no weapon noun', async () => {
    const odd = await matchDetailed('fires a bubble');
    expect(odd.archetypeFound).toBe(false);
    const r = mergeTags(odd, tags({ emitter: 'spread' }));
    expect(r.emitter.kind).toBe('spread');
    expect(r.emitter.count).toBeGreaterThan(1);
    expect(r.look.body).toBe('wide');

    const none = mergeTags(odd, tags({ emitter: 'none' }));
    expect(none.emitter.kind).toBe(odd.recipe.emitter.kind);
  });

  it('a "shotgun" keeps its spread even if the tags say single', async () => {
    const base = await matchDetailed('shotgun');
    const r = mergeTags(base, tags({ emitter: 'single' }));
    expect(r.emitter).toEqual(base.recipe.emitter);
  });

  it('the matcher\'s numbers win over the tags emitter\'s archetype', async () => {
    const base = await matchDetailed('rapid fire bubbles');
    const r = mergeTags(base, tags({ emitter: 'spread' }));
    expect(r.emitter.kind).toBe('spread');
    expect(r.emitter.rate).toBe(base.recipe.emitter.rate);
  });

  it('does not duplicate a rule already there; adds new ones with catalogue defaults, base rules first', async () => {
    const base = await matchDetailed('shotgun that freezes');
    const r = mergeTags(base, tags({ rules: [{ when: 'onHit', do: 'freeze' }, { when: 'onHit', do: 'pull' }] }));
    expect(r.rules.filter((x) => x.trigger === 'onHit' && x.effect.kind === 'freeze')).toHaveLength(1);
    expect(r.rules[0]).toEqual(base.recipe.rules[0]);
    const pull = r.rules.find((x) => x.effect.kind === 'pull')!;
    expect(pull.trigger).toBe('onHit');
    expect(pull.effect.radius).toBe(4);
  });

  it('stops at the rule cap', async () => {
    const base = await matchDetailed('shotgun');
    const many = tags({ rules: ['freeze', 'burn', 'shock', 'push'].map((k) => ({ when: 'onHit' as const, do: k as 'burn' })) });
    let r = base.recipe;
    for (const when of ['onHit', 'onKill', 'onFire'] as const) {
      r = mergeTags({ ...base, recipe: r }, { ...many, rules: many.rules.map((x) => ({ ...x, when })) });
    }
    expect(r.rules).toHaveLength(LIMITS.maxRules);
  });

  it('adds at most one flight from the tags when coverage is at least 0.5', async () => {
    const base = await matchDetailed('shotgun');
    expect(base.coverage).toBeGreaterThanOrEqual(0.5);
    const r = mergeTags(base, tags({ flights: ['homing', 'bouncing', 'piercing'] }));
    expect(r.projectile.flight).toEqual(['homing']);
    const low = mergeTags({ ...base, coverage: 0.2 }, tags({ flights: ['homing', 'bouncing', 'piercing'] }));
    expect(low.projectile.flight).toEqual(['homing', 'bouncing', 'piercing']);
  });

  it('child smaller adds an onHit spawn of the gun itself at half size and damage', async () => {
    const base = await matchDetailed('shotgun');
    const r = mergeTags(base, tags({ child: 'smaller' }));
    const spawn = r.rules.find((x) => x.effect.kind === 'spawn')!;
    expect(spawn.trigger).toBe('onHit');
    const child = spawn.effect.child!;
    expect(child.emitter).toEqual(r.emitter);
    expect(child.projectile.size).toBeCloseTo(r.projectile.size * 0.5);
    expect(child.projectile.damage).toBeCloseTo(r.projectile.damage * 0.5);
    expect(child.rules).toEqual([]);
    isFinished(r);
  });

  it('child smaller is skipped when the gun already spawns', async () => {
    const base = await matchDetailed('a shotgun that fires tiny shotguns');
    const r = mergeTags(base, tags({ child: 'smaller' }));
    expect(r.rules.filter((x) => x.effect.kind === 'spawn')).toHaveLength(1);
  });

  it('a child effect kind adds an onHit spawn of 3 small shots that carry that effect', async () => {
    const base = await matchDetailed('fires a bubble');
    const r = mergeTags(base, tags({ child: 'leech' }));
    const spawn = r.rules.find((x) => x.effect.kind === 'spawn')!;
    expect(spawn.trigger).toBe('onHit');
    expect(spawn.effect.count).toBe(3);
    expect(spawn.effect.child!.emitter.count).toBe(1);
    expect(spawn.effect.child!.projectile.size).toBeLessThan(r.projectile.size);
    expect(has(spawn.effect.child!, 'onHit', 'leech')).toBe(true);
  });

  it('knob 5 multiplies damage by 2.2 only when the matcher left damage alone', async () => {
    const plain = await matchDetailed('shotgun');
    expect(mergeTags(plain, tags({ power: 5 })).projectile.damage).toBeCloseTo(8 * 2.2);
    expect(mergeTags(plain, tags({ power: 1 })).projectile.damage).toBeCloseTo(4);
    expect(mergeTags(plain, tags({ power: 3 })).projectile.damage).toBe(8);
    const strong = await matchDetailed('powerful shotgun');
    expect(strong.recipe.projectile.damage).not.toBe(8);
    expect(mergeTags(strong, tags({ power: 5 })).projectile.damage).toBe(strong.recipe.projectile.damage);
  });

  it('rate, size and speed knobs scale their numbers', async () => {
    const plain = await matchDetailed('shotgun');
    const r = mergeTags(plain, tags({ rate: 4, size: 2, speed: 1 }));
    expect(r.emitter.rate).toBeCloseTo(1.2 * 1.5);
    expect(r.projectile.size).toBeCloseTo(0.1 * 0.75);
    expect(r.projectile.speed).toBeCloseTo(50 * 0.5);
  });

  it('look: name, emoji glyph (replacing the matcher\'s letter glyph) and colour', async () => {
    const base = await matchDetailed('fires a zorp');
    expect(base.recipe.projectile.glyph).toBe('Z');
    const r = mergeTags(base, tags({ name: 'Bubble Trouble', emoji: '🫧', color: 'blue' }));
    expect(r.look.name).toBe('Bubble Trouble');
    expect(r.projectile.shape).toBe('glyph');
    expect(r.projectile.glyph).toBe('🫧');
    expect(r.look.primary).not.toBe(base.recipe.look.primary);
    expect(mergeTags(base, tags({ color: 'red' })).look.primary).not.toBe(r.look.primary);
    // Empty tags leave the matcher's look alone.
    expect(mergeTags(base, NEUTRAL).look).toEqual(base.recipe.look);
  });

  it('a colour word in the text wins over the tags colour; a glyph from the text wins over the emoji', async () => {
    const red = await matchDetailed('red shotgun');
    expect(mergeTags(red, tags({ color: 'blue' })).look.primary).toBe(red.recipe.look.primary);
    const fish = await matchDetailed('shoots fish');
    expect(mergeTags(fish, tags({ emoji: '🫧' })).projectile.glyph).toBe(fish.recipe.projectile.glyph);
  });

  it('with previous: emitter, knobs and look stay; rules, one flight and child are added', async () => {
    const previous = (await matchDetailed('shotgun')).recipe;
    const base = await matchDetailed('make it weird', { previous });
    const r = mergeTags(base, tags({
      emitter: 'beam', power: 5, rate: 1, name: 'New Name', emoji: '🐟', color: 'pink',
      rules: [{ when: 'onKill', do: 'heal' }], flights: ['homing', 'bouncing'], child: 'smaller',
    }), previous);
    expect(r.emitter).toEqual(base.recipe.emitter);
    expect(r.projectile.damage).toBe(base.recipe.projectile.damage);
    expect(r.look).toEqual(base.recipe.look);
    expect(r.projectile.shape).toBe(base.recipe.projectile.shape);
    expect(has(r, 'onKill', 'heal')).toBe(true);
    expect(r.projectile.flight).toEqual(['homing']);
    expect(r.rules.some((x) => x.effect.kind === 'spawn')).toBe(true);
  });

  it('output is normalized with its description regenerated, inputs untouched', async () => {
    const base = await matchDetailed('fires a bubble');
    const before = JSON.stringify(base);
    const r = mergeTags(base, tags({
      emitter: 'thrown', flights: ['bouncing'], rules: [{ when: 'onExpire', do: 'explode' }], child: 'freeze',
      power: 5, rate: 1, size: 5, speed: 2, name: 'Bubbler', emoji: '🫧', color: 'teal',
    }));
    isFinished(r);
    expect(JSON.stringify(base)).toBe(before);
  });

  it('works on a hand-built detail without the optional fields', () => {
    const detail: MatchDetail = { recipe: normalize(STARTER), archetypeFound: false, coverage: 0 };
    const r = mergeTags(detail, tags({ emitter: 'beam', power: 5, color: 'gold' }));
    expect(r.emitter.kind).toBe('beam');
    isFinished(r);
  });
});
