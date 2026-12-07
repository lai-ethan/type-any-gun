// Negation scope (negation.ts), generated: every negator × weapon nouns and × effect words. A negated noun is never
// the base; a negated effect is never built (not even as the weapon's own); each says so on a row of its own.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import { readNegations } from '../../src/interpret/negation';

const read = (t: string) => interpret(t, undefined, {});

const NOUN_NEGATORS = ['not a', 'no', 'never a', 'without a', 'instead of a', 'rather than a', 'but not a', "isn't a", 'is not a'];
const NOUNS: [string, string][] = [['pistol', 'pistol'], ['shotgun', 'pump'], ['rifle', 'rifle'], ['revolver', 'revolver'], ['minigun', 'minigun'], ['sniper', 'sniper']];
const KEPT: [string, string][] = [['bazooka', 'launcher'], ['crossbow', 'crossbow'], ['smg', 'smg']];

const EFFECT_NEGATORS = ["doesn't", 'does not', 'never', 'cannot', "won't", 'not'];
const EFFECTS: [string, string][] = [['explode', 'explode'], ['burn', 'burn'], ['freeze', 'freeze'], ['poison', 'poison'], ['bounce', 'flight:bouncing'], ['home in', 'flight:homing'], ['shock', 'shock']];

describe('a negated weapon noun is never the base', () => {
  const cases: [string, string, string][] = [];
  for (const neg of NOUN_NEGATORS) for (const [noun, frame] of NOUNS) for (const [kept, keptFrame] of KEPT) {
    cases.push([/^(?:but|instead|rather)/.test(neg) ? `a ${kept} ${neg} ${noun}` : `${neg} ${noun}, a ${kept}`, frame, keptFrame]);
  }
  it.each(cases.filter((_, i) => i % 3 === 0))('%s', async (t, frame, keptFrame) => {
    const r = await read(t);
    expect(r.recipe.look.frame ?? '').not.toBe(frame);
    expect(r.recipe.look.frame).toBe(keptFrame);
    expect(r.recipe.look.name.toLowerCase()).not.toMatch(/\bnot\b|\bno\b|\bwithout\b|\binstead\b|\brather\b/);
    expect((r.readback ?? []).some((x) => /^NOT .+ · NOT BUILT$/.test(x.became))).toBe(true);
  }, 30_000);
});

describe('a negated effect is never built, said NO … · NOT BUILT', () => {
  const cases: [string, string][] = [];
  for (const neg of EFFECT_NEGATORS) for (const [w, unit] of EFFECTS) cases.push([`a pistol that ${neg} ${w}`, unit]);
  for (const [w, unit] of EFFECTS) cases.push([`rifle without ${w === 'home in' ? 'homing' : w}`, unit]);
  it.each(cases)('%s', async (t, unit) => {
    const r = await read(t);
    const units = [...toName(r.recipe), ...r.recipe.projectile.flight.map((f) => `flight:${f}`)];
    expect(units).not.toContain(unit);
    expect((r.readback ?? []).some((x) => /^NO .+ · NOT BUILT$/.test(x.became))).toBe(true);
    expect(r.recipe.look.name.toLowerCase()).not.toMatch(/\bnot\b|\bdoes\b|\bnever\b|\bwithout\b/);
  }, 30_000);

  it("a weapon's own effect negated goes too: a bazooka that doesn't explode, a non explosive grenade", async () => {
    for (const t of ["bazooka that doesn't explode", 'non explosive grenade']) {
      expect((await read(t)).recipe.rules.map((x) => x.effect.kind), t).not.toContain('explode');
    }
  }, 30_000);

  it('a negation with a real opposite is left to the reader: no recoil, no reload, no spread, never misses', () => {
    for (const t of ['shotgun with no recoil', 'pistol with no reload', 'rifle with no spread', 'sniper with no bullet drop', 'never misses']) {
      expect(readNegations(t).negs, t).toEqual([]);
    }
  });

  it('the rest of the prompt still builds: homing but not explosive homes, and does not explode', async () => {
    const r = (await read('homing but not explosive')).recipe;
    expect(r.projectile.flight).toContain('homing');
    expect(r.rules.map((x) => x.effect.kind)).not.toContain('explode');
  }, 30_000);
});
