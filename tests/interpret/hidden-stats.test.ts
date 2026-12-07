// No hidden stat change (round 12): a thing fired straight plays exactly like the plain gun; its weight and shape are
// its look, never a damage or rate trade nobody typed.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';

describe('no hidden stat change from a thing fired straight', () => {
  it.each(['violin', 'wooden spoon', 'pineapple', 'teapot', 'sock', 'bang', 'a violin that shoots bees'])('%s plays like the plain gun', async (t) => {
    const r = (await interpret(t, undefined, {})).recipe;
    expect(r.emitter.kind).toBe('single');
    expect([r.projectile.damage, r.emitter.rate, r.emitter.spreadDeg, r.projectile.speed]).toEqual([12, 4, 0, 60]);
  }, 30_000);
});
