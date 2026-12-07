// "make it a X" is a fresh X: its name, frame, shot and flight are fresh X's; the old class's name words, frame
// and rules go. Effects and a colour the player typed onto the old gun still apply.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

const BASES = ['pistol', 'sniper', 'shotgun', 'minigun', 'revolver', 'crossbow', 'rocket launcher', 'smg', 'flamethrower', 'sword'];
const XS = ['sword', 'banana', 'minigun', 'crossbow', 'rolling pin', 'shotgun', 'axe', 'bow', 'rocket launcher', 'sniper rifle', 'frisbee', 'hammer'];

const read = async (t: string, prev?: Recipe) => (await interpret(t, prev, {})).recipe;
const face = (r: Recipe) => ({ name: r.look.name, frame: r.look.frame, thing: r.projectile.model ?? r.projectile.glyph, flight: r.projectile.flight, kind: r.emitter.kind });

describe('make it a X equals a fresh X', () => {
  const pairs = BASES.flatMap((b, i) => XS.filter((_, j) => (i + j) % 3 === 0).map((x) => [b, x] as const)).filter(([b, x]) => b !== x);
  it(`sweeps ${pairs.length} (base, X) pairs`, async () => {
    expect(pairs.length).toBeGreaterThanOrEqual(30);
    const bad: string[] = [];
    for (const [b, x] of pairs) {
      const fresh = face(await read(x));
      for (const say of [`make it a ${x}`, `turn it into a ${x}`]) {
        const got = face(await read(say, await read(b)));
        if (JSON.stringify(got) !== JSON.stringify(fresh)) bad.push(`${b} + ${say}: ${JSON.stringify(got)} vs ${JSON.stringify(fresh)}`);
      }
    }
    expect(bad).toEqual([]);
  }, 300_000);

  it('the judge: a sniper made a sword is a Sword (no sniper frame, no sniper words)', async () => {
    const r = await read('make it a sword', await read('sniper'));
    expect(r.look.name).toBe((await read('sword')).look.name);
    expect(r.look.frame).not.toBe('sniper');
    expect(r.look.name).not.toMatch(/sniper/i);
  });

  it('typed effects and a typed colour still apply ("burning red pistol" made a minigun)', async () => {
    const r = await read('make it a minigun', await read('burning red pistol'));
    expect(r.cls).toBe('minigun');
    expect(r.rules.map((x) => x.effect.kind)).toContain('burn');
    expect(r.look.primary).toBe((await read('red pistol')).look.primary);
    expect(r.look.name).toMatch(/minigun/i);
    expect(r.look.name).not.toMatch(/pistol/i);
  });

  it('the old thing goes whole (a bee gun made a crossbow fires no bees)', async () => {
    const r = await read('make it a crossbow', await read('a gun that shoots bees'));
    expect(r.rules.map((x) => x.effect.kind)).not.toContain('poison');
    expect(r.projectile.glyph).not.toBe('🐝');
  });

  it('"make it a bit faster" is no swap', async () => {
    const r = await read('make it a bit faster', await read('shotgun'));
    expect(r.cls).toBe('shotgun');
  });
});
