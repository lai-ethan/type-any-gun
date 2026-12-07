// "<thing> gun" SHOOTS the thing from a gun that only nods to it; "gun shaped like a <thing>" / "<thing>-shaped
// gun" IS the thing and shoots normal shots. The readback says which, tersely.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';

describe('a gun that shoots a thing, and a gun that is one', () => {
  it('"duck cannon" is a cannon firing one duck at a time, and the readback says "DUCK SHOT · STRAIGHT"', async () => {
    const res = await interpret('duck cannon', undefined, {});
    const r = res.recipe;
    expect(r.look.object).toBeUndefined();
    expect(r.projectile.thing).toBe('duck');
    expect(r.emitter.count).toBe(1);
    expect(r.look.frame).toBe('launcher');
    const row = res.readback!.find((x) => x.text === 'duck')!;
    expect(row.became).toBe('DUCK SHOT · STRAIGHT');
    expect(res.readback!.some((x) => /SHAPED/.test(x.became))).toBe(false);
  }, 30_000);

  it('"rubber duck cannon": "rubber duck" is one thing, one row', async () => {
    const res = await interpret('rubber duck cannon', undefined, {});
    expect(res.readback!.map((x) => x.text)).toEqual(['rubber duck', 'cannon']);
    expect(res.readback![0]!.became).toMatch(/^DUCK SHOT · STRAIGHT/);
  }, 30_000);

  it.each([
    ['gun shaped like a duck', 'shaped like a duck', 'Duck-Shaped Gun'],
    ['duck-shaped gun', 'duck-shaped', 'Duck-Shaped Gun'],
    ['a duck shaped shotgun', 'duck shaped', 'Duck-Shaped Shotgun'],
    ['a gun shaped like a rubber duck', 'shaped like a rubber duck', 'Rubber Duck-Shaped Gun'],
  ])('"%s" IS a duck and shoots normal shots; the readback says "DUCK-SHAPED GUN"', async (t, words, name) => {
    const res = await interpret(t, undefined, {});
    const r = res.recipe;
    expect(r.look.object).toBe('duck');
    expect(r.projectile.thing).toBeUndefined();
    expect(r.projectile.glyph).toBe('');
    expect(r.rules).toEqual([]);
    expect(r.look.name).toBe(name);
    expect(res.readback!.find((x) => x.text === words)!.became).toBe('DUCK-SHAPED GUN');
  }, 30_000);

  it('"a shotgun that fires ducks" is a shotgun, not a duck', async () => {
    const res = await interpret('a shotgun that fires ducks', undefined, {});
    expect(res.recipe.look.object).toBeUndefined();
    expect(res.readback!.some((x) => /SHAPED/.test(x.became))).toBe(false);
  }, 30_000);

  it('multi-word things are read as one thing: hair dryer, black hole, water balloon', async () => {
    for (const [t, words] of [['hair dryer gun', 'hair dryer'], ['black hole gun', 'black hole'], ['water balloon launcher', 'water balloon']] as const) {
      const res = await interpret(t, undefined, {});
      const rows = res.readback!.filter((x) => x.status === 'applied');
      expect(rows.map((x) => x.text)).toContain(words);
      expect(rows.some((x) => words.split(' ').includes(x.text))).toBe(false);
    }
  }, 30_000);

  it('a shaped gun keeps the rest of what was typed ("gun shaped like a duck that shoots fire")', async () => {
    const r = (await interpret('gun shaped like a duck that shoots fire', undefined, {})).recipe;
    expect(r.look.object).toBe('duck');
    expect(r.rules.map((x) => x.effect.kind)).toContain('burn');
  }, 30_000);
});
