// No hidden stat change. Round 12 ruled a thing fired straight plays exactly like the plain gun; the owner's later
// ruling (a typed thing plays like what it is, interpret/nature.ts) gives a bare thing handling from its nature
// (heavy, swarm, long, lobbed ...). That handling is never hidden: the thing's own row says it in words. Words that
// name no thing ("bang"), or a thing fired from another ("a violin that shoots bees"), still play like the plain gun.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';

const PLAIN = [12, 4, 0, 60];
const NATURE_SAID = /\b(?:HEAVY|SWARM|LONG|TINY|LOBBED|BIG|SLOW SHOTS|SMALL|QUICK|LIGHT)\b/;

describe('no hidden stat change from a thing fired straight', () => {
  it.each(['violin', 'wooden spoon', 'pineapple', 'teapot', 'sock'])('%s plays like the plain gun, or its row says how it plays', async (t) => {
    const res = await interpret(t, undefined, {});
    const r = res.recipe;
    expect(r.emitter.kind).toBe('single');
    const stats = [r.projectile.damage, r.emitter.rate, r.emitter.spreadDeg, r.projectile.speed];
    if (JSON.stringify(stats) === JSON.stringify(PLAIN)) return;
    expect((res.readback ?? []).some((x) => NATURE_SAID.test(x.became)), `${t}: ${(res.readback ?? []).map((x) => x.became).join(' | ')}`).toBe(true);
    // A thing's nature never adds spread: it is still one shot.
    expect(r.emitter.spreadDeg).toBe(0);
  }, 30_000);

  it.each(['bang', 'a violin that shoots bees'])('%s plays like the plain gun', async (t) => {
    const r = (await interpret(t, undefined, {})).recipe;
    expect(r.emitter.kind).toBe('single');
    expect([r.projectile.damage, r.emitter.rate, r.emitter.spreadDeg, r.projectile.speed]).toEqual(PLAIN);
  }, 30_000);
});
