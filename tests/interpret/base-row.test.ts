// The base row names what the gun is ("lightning gun (base)"), never "base gun", and says "(base)" once.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';

describe('the base row', () => {
  it.each(['lightning', 'tiny black hole gun', 'tornado in a bottle', 'an angry thundercloud', 'vibes of a sad rainy monday', 'a garden hose'])(
    '%s: the base row names the gun', async (t) => {
      const r = await interpret(t, undefined, {});
      const base = r.budget!.items.find((x) => x.base)!;
      expect(base.words, t).not.toBe('base gun');
      expect(base.words, t).not.toMatch(/\(base\)/);
    });

  it.each([['glock but gold', 'Gold Pistol'], ['uzi', 'SMG'], ['ak47', 'Assault Rifle'], ['colt revolver', 'Revolver']])(
    'a maker name is fine to type, the gun is named generically: %s', async (t, name) => {
      const r = await interpret(t, undefined, {});
      expect(r.recipe.look.name).toBe(name);
    });
  it.each(['mp5', 'barrett', 'deagle', 'a beretta'])('%s: no maker name in the built name', async (t) => {
    const r = await interpret(t, undefined, {});
    expect(r.recipe.look.name).not.toMatch(/mp5|barrett|deagle|beretta/i);
  });
});
