// Nothing typed is silently ignored: every content word the player typed lies in a readback row that says what
// became of it (built, flavour only, not built, a guess, read as another word). Only small words are filler.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { JUDGE_30, OWN } from './judge-prompts';

/** Words that carry no idea of their own. */
const SMALL = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'and', 'or', 'but', 'that', 'which', 'who', 'it', 'its',
  'is', 'are', 'be', 'me', 'my', 'i', 'you', 'your', 'them', 'they', 'when', 'while', 'every', 'each', 'some', 'very', 'so', 'gun', 'guns',
  'weapon', 'made', 'make', 'turn', 'into', 'shoots', 'shoot', 'fires', 'fire', 'that', 'just', 'like', 'can', 'one', 'out', 'up', 'enemies', 'enemy',
  'this', 'from', 'as', 'all', 'does', 'do', 'now', 'also', 'has', 'have', 'times', 'time', 'bullets', 'shots', 'rounds']);

const words = (t: string) => [...t.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: m[0], at: m.index! }));

describe('every typed word gets a row', () => {
  const prompts = [...JUDGE_30, ...OWN, 'a revlover with lazer bullets', 'a shotgun of doom', 'pistol made of cheese', 'a gun that does a backflip',
    'glorpy zib blaster', 'my grandmas knitting needles'];
  it(`${prompts.length} prompts: no content word is silently dropped`, async () => {
    const bad: string[] = [];
    for (const p of prompts) {
      const r = await interpret(p, undefined, {});
      for (const { w, at } of words(p)) {
        if (SMALL.has(w) || /^\d+$/.test(w)) continue;
        const row = (r.readback ?? []).find((x) => x.start <= at && at < x.end);
        if (!row || row.status === 'filler' || row.became.trim() === '') bad.push(`${p}: "${w}" ${row ? `(${row.status})` : '(no row)'}`);
      }
    }
    expect(bad).toEqual([]);
  }, 300_000);

  it('a made-up word is said NOT BUILT, never dropped', async () => {
    const r = await interpret('glorpy zib blaster', undefined, {});
    const zib = r.readback!.find((x) => x.text.includes('zib'))!;
    expect(zib.status === 'unknown' || zib.status === 'guess', zib.became).toBe(true);
    if (zib.status === 'unknown') expect(zib.became).toMatch(/^NOT BUILT/);
  });

  it.each([['revlover', 'revolver'], ['a revlover with lazer bullets', 'a revolver with laser bullets'], ['shotgunn', 'shotgun'], ['crosbow', 'crossbow'], ['snipr rifle', 'sniper rifle']])(
    'a typo (%s) draws and fires as the word it stands for (%s)', async (typo, word) => {
      const a = (await interpret(typo, undefined, {})).recipe;
      const b = (await interpret(word, undefined, {})).recipe;
      expect(a.look.frame, typo).toBe(b.look.frame);
      expect(a.look.frame, typo).toBeDefined();
      expect([a.emitter.kind, a.projectile.shape, a.projectile.model, a.look.name], typo).toEqual([b.emitter.kind, b.projectile.shape, b.projectile.model, b.look.name]);
    });

  it('"laser bullets" on a gun that is no laser: laser-bolt shots, said as look only', async () => {
    for (const t of ['a revolver with laser bullets', 'a revlover with lazer bullets', 'pistol with laser rounds']) {
      const r = await interpret(t, undefined, {});
      expect(r.recipe.emitter.kind, t).not.toBe('beam');
      expect(r.recipe.projectile.shape, t).toBe('shard');
      expect(r.recipe.look.glow, t).toBe(1);
      const row = r.readback!.find((x) => /^la[sz]er\b/i.test(x.text))!;
      expect(row.became, t).toBe('LASER-BOLT LOOK · LOOK ONLY');
    }
  });
});
