import { describe, expect, it } from 'vitest';
import { applyEdit } from '../../src/recipe/edit';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { EFFECT_KINDS, LIMITS, STARTER, normalize, type EffectKind, type Rule } from '../../src/recipe/schema';

const rule = (kind: EffectKind): Rule => ({ trigger: 'onHit', effect: { kind, power: 0.5, radius: 0, durationS: 0, count: 1 }, everyS: 1 });

describe('applyEdit', () => {
  it('adds a rule and keeps the rest', () => {
    const r = applyEdit(STARTER, { addRules: [rule('freeze')] });
    expect(r.rules).toHaveLength(1);
    expect(r.rules[0]!.effect.kind).toBe('freeze');
    expect(r.emitter).toEqual(STARTER.emitter);
    expect(r.projectile).toEqual(STARTER.projectile);
    expect(r.look).toEqual(STARTER.look);
    expect(r.description).toMatch(/freez/i);
  });

  it('past 8 rules keeps the newest', () => {
    const eight = EFFECT_KINDS.slice(0, 8).map(rule);
    const start = normalize({ ...STARTER, rules: eight });
    expect(start.rules).toHaveLength(8);
    const r = applyEdit(start, { addRules: [rule('confetti'), rule('gravityFlip')] });
    expect(r.rules).toHaveLength(LIMITS.maxRules);
    expect(r.rules.map((x) => x.effect.kind)).toEqual([...EFFECT_KINDS.slice(2, 8), 'confetti', 'gravityFlip']);
  });

  it('invalid added rules do not push out valid ones', () => {
    const eight = EFFECT_KINDS.slice(0, 8).map(rule);
    const junk = { trigger: 'onSneeze', effect: { kind: 'explode' }, everyS: 1 } as unknown as Rule;
    const r = applyEdit(normalize({ ...STARTER, rules: eight }), { addRules: [rule('confetti'), junk] });
    expect(r.rules.map((x) => x.effect.kind)).toEqual([...EFFECT_KINDS.slice(1, 8), 'confetti']);
  });

  it('removes rules by index before adding', () => {
    const start = normalize({ ...STARTER, rules: [rule('burn'), rule('freeze'), rule('shock')] });
    const r = applyEdit(start, { removeRuleIndexes: [0, 2, 99], addRules: [rule('heal')] });
    expect(r.rules.map((x) => x.effect.kind)).toEqual(['freeze', 'heal']);
  });

  it('merges partial emitter, projectile and look changes', () => {
    const r = applyEdit(STARTER, {
      emitter: { kind: 'spread', count: 6 },
      projectile: { flight: ['homing'] },
      look: { name: 'Hornet' },
    });
    expect(r.emitter).toEqual({ ...STARTER.emitter, kind: 'spread', count: 6 });
    expect(r.projectile).toEqual({ ...STARTER.projectile, flight: ['homing'] });
    expect(r.look).toEqual({ ...STARTER.look, name: 'Hornet' });
  });

  it('ignores fields set to undefined instead of resetting them', () => {
    const start = normalize({ ...STARTER, emitter: { ...STARTER.emitter, rate: 9 } });
    const r = applyEdit(start, { emitter: { rate: undefined, count: 2 } });
    expect(r.emitter.rate).toBe(9);
    expect(r.emitter.count).toBe(2);
  });

  it('returns a normalized recipe with the description regenerated', () => {
    const r = applyEdit(STARTER, { emitter: { kind: 'charge', rate: 9999, chargeS: 6 } });
    expect(r.emitter.rate).toBe(LIMITS.rate[1]);
    expect(r).toEqual(normalize(r));
    expect(r.description).toBe(describeRecipe(r));
    expect(r.description).toMatch(/Takes 6 s to charge/);
    expect(applyEdit(STARTER, {}).description).toBe(describeRecipe(STARTER));
  });

  it('does not change its inputs', () => {
    const start = normalize({ ...STARTER, rules: [rule('burn')] });
    const before = structuredClone(start);
    const edit = { addRules: [rule('freeze')], removeRuleIndexes: [0], emitter: { count: 3 } };
    const editBefore = structuredClone(edit);
    applyEdit(start, edit);
    expect(start).toEqual(before);
    expect(edit).toEqual(editBefore);
  });
});
