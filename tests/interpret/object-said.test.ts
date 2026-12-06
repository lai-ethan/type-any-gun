// A gun that IS a thing says so on the readback, matching what it fires and what is drawn in hand.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';

describe('a gun that is a thing', () => {
  it('"duck cannon" is a duck-shaped cannon firing one duck at a time, and the readback says both', async () => {
    const res = await interpret('duck cannon', undefined, {});
    const r = res.recipe;
    expect(r.look.object).toBe('duck');
    expect(r.projectile.thing).toBe('duck');
    expect(r.emitter.count).toBe(1);
    expect(r.look.frame).toBe('launcher');
    const row = res.readback!.find((x) => x.text === 'duck')!;
    expect(row.became).toMatch(/shoots a duck/);
    expect(row.became).toMatch(/the gun itself is shaped like a duck/);
  }, 30_000);

  it('"a shotgun that fires ducks" is a shotgun, not a duck', async () => {
    const res = await interpret('a shotgun that fires ducks', undefined, {});
    expect(res.recipe.look.object).toBeUndefined();
    expect(res.readback!.some((x) => /shaped like/.test(x.became))).toBe(false);
  }, 30_000);
});
