// "N barrel X": the readback says "N BARRELS", the held gun shows N bores, and the gun fires at least N shots a pull.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../../src/interpret/index';
import { gunFamily } from '../../../src/game/render/gunfamily';
import { gunLayout } from '../../../src/game/render/gunparts';

const glowRings = (l: { parts: { shape: string; paint: string }[] }) => l.parts.filter((p) => p.shape === 'ring' && p.paint === 'glow').length;

describe('typed barrels', () => {
  it.each([['4 barrel purple shotgun', 4], ['3 barrel pistol', 3], ['double barrel revolver', 2], ['a 5 barreled sniper', 5], ['two barrel smg', 2]] as const)(
    '%s', async (t, n) => {
      const res = await interpret(t, undefined, {});
      const r = res.recipe;
      expect(r.look.barrels, t).toBe(n);
      expect((res.readback ?? []).some((x) => x.became.includes(`${n} BARRELS`)), t).toBe(true);
      const l = gunLayout(r.look, r.emitter, undefined, gunFamily(r.look, r.emitter));
      expect(glowRings(l), t).toBeGreaterThanOrEqual(n);
      expect(r.emitter.count, t).toBeGreaterThanOrEqual(n);
    });
});
