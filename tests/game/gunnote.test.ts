import { describe, expect, it } from 'vitest';
import { gunNote } from '../../src/game/hudmodel';
import { STARTER } from '../../src/recipe/schema';

describe('the gun card note', () => {
  const charge = { ...STARTER, emitter: { ...STARTER.emitter, kind: 'charge' as const, chargeS: 1 } };
  it('says "no change" when an edit changed nothing', () => {
    expect(gunNote(STARTER, structuredClone(STARTER), true)).toBe('no change');
    expect(gunNote(STARTER, { ...STARTER, emitter: { ...STARTER.emitter, rate: 9 } }, true)).toBe('');
    expect(gunNote(STARTER, structuredClone(STARTER), false)).toBe('');
  });
  it('believes the recipe when it says so itself', () => {
    expect(gunNote(null, { ...STARTER, noChange: true }, true)).toBe('no change');
    expect(gunNote(null, { ...STARTER, changed: false }, true)).toBe('no change');
  });
  it('tells a charge gun to hold and release', () => {
    expect(gunNote(null, charge, false)).toBe('hold to charge · release to fire');
    expect(gunNote(STARTER, charge, true)).toBe('hold to charge · release to fire');
  });
  it('never throws on odd input', () => {
    expect(gunNote(undefined, undefined, true)).toBe('');
    expect(gunNote({}, {}, true)).toBe('no change');
    expect(gunNote(null, { emitter: { kind: 7 } }, false)).toBe('');
  });
});
