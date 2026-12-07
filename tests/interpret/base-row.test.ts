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
});
