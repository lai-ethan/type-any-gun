import { describe, expect, it } from 'vitest';
import { matchDetailed, type MatchDetail } from '../../src/interpret/matcher';
import { COLOR_NAMES, TAG_EFFECTS, TAG_SCHEMA, TAG_TRIGGERS, mergeTags, parseTags, type TagRead } from '../../src/interpret/tags';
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
    // stream is a concept-built emitter (squirters, hoses), not one the model picks; the prompt stays short.
    expect(s.properties!.emitter!.enum).toEqual([...EMITTER_KINDS.filter((k) => k !== 'stream'), 'none']);
    // airdrop is for strikes the matcher builds and sliding for concept-built shells, not flights the model picks.
    expect(s.properties!.flights!.items!.enum).toEqual(FLIGHT_KINDS.filter((f) => f !== 'straight' && f !== 'airdrop' && f !== 'sliding'));
    expect(Object.keys(s.properties!.rules!.items!.properties!)).toEqual(['when', 'do']);
    // The model picks from fixed subsets (the prompt stays short); the matcher reads every kind.
    expect(s.properties!.rules!.items!.properties!.when!.enum).toEqual([...TAG_TRIGGERS]);
    expect(s.properties!.rules!.items!.properties!.do!.enum).toEqual([...TAG_EFFECTS]);
    expect(s.properties!.child!.enum).toEqual(['none', 'smaller', ...TAG_EFFECTS]);
    for (const t of TAG_TRIGGERS) expect(TRIGGER_KINDS).toContain(t);
    for (const e of TAG_EFFECTS) expect(EFFECT_KINDS).toContain(e);
    for (const k of ['power', 'rate', 'size', 'speed']) expect(s.properties![k]!.enum).toEqual([1, 2, 3, 4, 5]);
    expect(s.properties!.color!.enum).toEqual([...COLOR_NAMES]);
  });
});

describe('mergeTags', () => {
  /** The matcher's reading of `text` with its coverage set to `coverage`. */
  const at = async (text: string, coverage: number): Promise<MatchDetail> => ({ ...(await matchDetailed(text)), coverage });
  const added = (r: Recipe, base: MatchDetail) => r.rules.length - base.recipe.rules.length;
  const THREE_RULES = tags({ rules: [{ when: 'onHit', do: 'pull' }, { when: 'onKill', do: 'heal' }, { when: 'onFire', do: 'mark' }] });

  it('rule budget: 0 rules at coverage 0.8, 1 at 0.5, 2 at 0.2', async () => {
    for (const [coverage, budget] of [[0.8, 0], [0.67, 0], [0.5, 1], [0.34, 1], [0.2, 2], [0, 2]] as const) {
      const base = await at('shotgun', coverage);
      expect(added(mergeTags(base, THREE_RULES), base), `coverage ${coverage}`).toBe(budget);
    }
    const base = await at('shotgun', 0.5);
    expect(has(mergeTags(base, THREE_RULES), 'onHit', 'pull')).toBe(true);
  });

  it('the budget counts only new rules: one already present is skipped and the next one used', async () => {
    const base = await at('shotgun that freezes', 0.5);
    const r = mergeTags(base, tags({ rules: [{ when: 'onHit', do: 'freeze' }, { when: 'onHit', do: 'pull' }, { when: 'onKill', do: 'heal' }] }));
    expect(r.rules.filter((x) => x.effect.kind === 'freeze')).toHaveLength(1);
    expect(r.rules[0]).toEqual(base.recipe.rules[0]);
    const pull = r.rules.find((x) => x.effect.kind === 'pull')!;
    expect(pull.trigger).toBe('onHit');
    expect(pull.effect.radius).toBe(4);
    expect(has(r, 'onKill', 'heal')).toBe(false);
  });

  it('the same budget applies with previous', async () => {
    const previous = (await matchDetailed('shotgun')).recipe;
    for (const [coverage, budget] of [[0.8, 0], [0.5, 1], [0.2, 2]] as const) {
      const base = { ...(await matchDetailed('make it weird', { previous })), coverage };
      expect(added(mergeTags(base, THREE_RULES, previous), base), `coverage ${coverage}`).toBe(budget);
    }
  });

  it('stops at the rule cap', async () => {
    const seven = normalize({ ...STARTER, rules: ['freeze', 'burn', 'shock', 'push', 'pull', 'mark', 'charm'].map((k) => ({ trigger: 'onHit', effect: { kind: k } })) });
    const base: MatchDetail = { recipe: seven, archetypeFound: true, coverage: 0.2, unreadWords: [], readNotes: [] };
    expect(mergeTags(base, THREE_RULES).rules).toHaveLength(LIMITS.maxRules);
  });

  it('the tags emitter is used only with no weapon noun and coverage under 0.5', async () => {
    const low = await at('fires a zorp', 0.2);
    expect(low.archetypeFound).toBe(false);
    const r = mergeTags(low, tags({ emitter: 'spread' }));
    expect(r.emitter.kind).toBe('spread');
    expect(r.emitter.count).toBeGreaterThan(1);
    expect(r.look.body).toBe('wide');
    expect(mergeTags(low, tags({ emitter: 'none' })).emitter.kind).toBe(low.recipe.emitter.kind);
    for (const coverage of [0.5, 0.6]) {
      const mid = await at('fires a zorp', coverage);
      expect(mergeTags(mid, tags({ emitter: 'beam' })).emitter).toEqual(mid.recipe.emitter);
    }
  });

  it('a "shotgun" keeps its spread even if the tags say single', async () => {
    const base = await at('shotgun', 0);
    expect(mergeTags(base, tags({ emitter: 'single' })).emitter).toEqual(base.recipe.emitter);
  });

  it('the matcher\'s numbers win over the tags emitter\'s archetype', async () => {
    const base = await at('rapid fire bubbles', 0.2);
    const r = mergeTags(base, tags({ emitter: 'spread' }));
    expect(r.emitter.kind).toBe('spread');
    expect(r.emitter.rate).toBe(base.recipe.emitter.rate);
  });

  it('flights: none at coverage 0.67 or more, otherwise at most one', async () => {
    const many = tags({ flights: ['homing', 'bouncing', 'piercing'] });
    expect(mergeTags(await at('shotgun', 0.8), many).projectile.flight).toEqual(['straight']);
    expect(mergeTags(await at('shotgun', 0.67), many).projectile.flight).toEqual(['straight']);
    expect(mergeTags(await at('shotgun', 0.5), many).projectile.flight).toEqual(['homing']);
    expect(mergeTags(await at('shotgun', 0.1), many).projectile.flight).toEqual(['homing']);
  });

  it('records a nesting cue in the text', async () => {
    expect((await matchDetailed('shotgun that shoots blorps')).nestingCue).toBe(true);
    expect((await matchDetailed('a bomb that turns into bees')).nestingCue).toBe(true);
    expect((await matchDetailed('a box full of snakes')).nestingCue).toBe(true);
    expect((await matchDetailed('crossbow with poision bolts')).nestingCue).toBe(false);
    expect((await matchDetailed('freezes everything around me when i get hurt')).nestingCue).toBe(false);
  });

  it('child is ignored without a nesting cue and honoured with one', async () => {
    const without = await at('crossbow with poision bolts', 0.2);
    expect(mergeTags(without, tags({ child: 'smaller' })).rules.some((x) => x.effect.kind === 'spawn')).toBe(false);
    expect(mergeTags(without, tags({ child: 'leech' })).rules).toEqual(without.recipe.rules);
    const cued = await matchDetailed('shotgun that shoots blorps');
    expect(cued.coverage).toBeLessThan(0.67);
    expect(mergeTags(cued, tags({ child: 'smaller' })).rules.some((x) => x.effect.kind === 'spawn')).toBe(true);
  });

  it('child is ignored at coverage 0.67 or more, and when the gun already spawns or splits', async () => {
    const high = await at('shotgun that shoots blorps', 0.7);
    expect(mergeTags(high, tags({ child: 'smaller' })).rules).toEqual(high.recipe.rules);
    const spawns = await at('a shotgun that fires tiny shotguns', 0.2);
    expect(mergeTags(spawns, tags({ child: 'smaller' })).rules.filter((x) => x.effect.kind === 'spawn')).toHaveLength(1);
    const splits = await at('bullets that split and shoot blorps', 0.2);
    expect(splits.recipe.rules.some((x) => x.effect.kind === 'split')).toBe(true);
    expect(mergeTags(splits, tags({ child: 'burn' })).rules).toEqual(splits.recipe.rules);
  });

  it('a child is still allowed when the rules used the budget; a tag spawn rule stands in for it', async () => {
    const base = await matchDetailed('shotgun that shoots blorps');
    const r = mergeTags(base, tags({ rules: [{ when: 'onKill', do: 'heal' }], child: 'smaller' }));
    expect(has(r, 'onKill', 'heal')).toBe(true);
    expect(r.rules.some((x) => x.effect.kind === 'spawn')).toBe(true);
    const bounce = mergeTags(base, tags({ rules: [{ when: 'onBounce', do: 'spawn' }], child: 'smaller' }));
    expect(bounce.rules.filter((x) => x.effect.kind === 'spawn')).toEqual([expect.objectContaining({ trigger: 'onBounce' })]);
  });

  it('child smaller adds an onHit spawn of the gun itself at half size and damage', async () => {
    const base = await matchDetailed('shotgun that shoots blorps');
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

  it('a smaller child inherits the tags glyph and colour', async () => {
    // No weapon noun, so the tags name the gun too (a weapon noun keeps the matcher's name).
    const base = await matchDetailed('gun that shoots blorps');
    const r = mergeTags(base, tags({ child: 'smaller', emoji: '🫧', color: 'teal', name: 'Bubble Gun' }));
    const child = r.rules.find((x) => x.effect.kind === 'spawn')!.effect.child!;
    expect(child.projectile.shape).toBe('glyph');
    expect(child.projectile.glyph).toBe('🫧');
    expect(child.look.primary).toBe(r.look.primary);
    expect(child.look.name).toBe('Bubble Gun');
  });

  it('a child effect kind adds an onHit spawn of 3 small shots that carry that effect', async () => {
    const base = await at('fires a zorp', 0.2);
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
    // Never a letter glyph (B7): the made-up word has a seeded model.
    expect(base.recipe.projectile.glyph).not.toMatch(/^\p{Lu}$/u);
    const r = mergeTags(base, tags({ name: 'Bubble Trouble', emoji: '🫧', color: 'blue' }));
    expect(r.look.name).toBe('Bubble Trouble');
    expect(r.projectile.shape).toBe('glyph');
    expect(r.projectile.glyph).toBe('🫧');
    expect(r.look.primary).not.toBe(base.recipe.look.primary);
    expect(mergeTags(base, tags({ color: 'red' })).look.primary).not.toBe(r.look.primary);
    // Empty tags leave the matcher's look alone.
    expect(mergeTags(base, NEUTRAL).look).toEqual(base.recipe.look);
  });

  it('the tags name is used only when the gun still has the matcher\'s default name', async () => {
    const base = await matchDetailed('fires a zorp');
    expect(base.defaultName).toBe('Zorp Blaster');
    const renamed = { ...base, recipe: normalize({ ...base.recipe, look: { ...base.recipe.look, name: 'My Gun' } }) };
    expect(mergeTags(renamed, tags({ name: 'Bubble Trouble' })).look.name).toBe('My Gun');
    const unknown: MatchDetail = { recipe: base.recipe, archetypeFound: false, coverage: 0, unreadWords: [], readNotes: [] };
    expect(mergeTags(unknown, tags({ name: 'Bubble Trouble' })).look.name).toBe(base.recipe.look.name);
  });

  it('a colour word in the text wins over the tags colour; a glyph from the text wins over the emoji', async () => {
    const red = await matchDetailed('red shotgun');
    expect(mergeTags(red, tags({ color: 'blue' })).look.primary).toBe(red.recipe.look.primary);
    const fish = await matchDetailed('shoots fish');
    expect(mergeTags(fish, tags({ emoji: '🫧' })).projectile.glyph).toBe(fish.recipe.projectile.glyph);
  });

  it('with previous: emitter, knobs and look stay; rules, one flight and child are added', async () => {
    const previous = (await matchDetailed('shotgun')).recipe;
    // Tags merge onto the matcher's reading without its guesses (interpret asks for that when the model answers).
    const base = { ...(await matchDetailed('make it weird', { previous, guess: false })), coverage: 0.2 };
    expect(base.nestingCue).toBe(true);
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
    const base = await at('fires a zorp', 0.2);
    const before = JSON.stringify(base);
    const r = mergeTags(base, tags({
      emitter: 'thrown', flights: ['bouncing'], rules: [{ when: 'onExpire', do: 'explode' }], child: 'freeze',
      power: 5, rate: 1, size: 5, speed: 2, name: 'Bubbler', emoji: '🫧', color: 'teal',
    }));
    isFinished(r);
    expect(JSON.stringify(base)).toBe(before);
  });

  it('works on a hand-built detail without the optional fields', () => {
    const detail: MatchDetail = { recipe: normalize(STARTER), archetypeFound: false, coverage: 0, unreadWords: [], readNotes: [] };
    const r = mergeTags(detail, tags({ emitter: 'beam', power: 5, color: 'gold', child: 'smaller' }));
    expect(r.emitter.kind).toBe('beam');
    expect(r.rules).toEqual([]); // no nesting cue known
    isFinished(r);
  });
});
