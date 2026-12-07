// A mood prompt is a modest, coherent guess themed on its words: rain is a gun of raindrops, at most one effect,
// never an exotic flight; the theme word's row says it is a guess, the rest is flavour. The gun's colour comes
// from the mood (rain: blue-grey) and the name colour (look.primary) is the colour the shots are drawn in.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { parseModel } from '../../src/recipe/model';

const VIBES = ['vibes of a sad rainy monday', 'rainy day vibes', 'vibes of a happy sunny morning', 'cozy autumn evening vibes', 'gloomy foggy night vibes',
  'spooky halloween vibes', 'snowy winter vibes', 'the aesthetic of a starry night', 'feels like a rainy sunday', 'midnight vibes'];

describe('vibe prompts', () => {
  it.each(VIBES)('%s: a modest themed guess', async (t) => {
    const r = await interpret(t, undefined, {});
    const kinds = new Set(r.recipe.rules.map((x) => x.effect.kind));
    expect(kinds.size, t).toBeLessThanOrEqual(1);
    for (const f of r.recipe.projectile.flight) expect(['straight', 'homing'], t).toContain(f);
    expect(r.recipe.emitter.count, t).toBeLessThanOrEqual(3);
    const guess = r.readback!.filter((x) => x.status === 'guess');
    expect(guess.length, t).toBe(1);
    expect(guess[0]!.became, t).toMatch(/GUESS FROM THE MOOD/);
    for (const x of r.readback!) if (x.status !== 'guess' && x.status !== 'filler') expect(x.became, `${t}: ${x.text}`).toMatch(/^FLAVOUR ONLY/);
  });

  it('rain is raindrops in blue-grey, the name the colour of the shots', async () => {
    const r = (await interpret('vibes of a sad rainy monday', undefined, {})).recipe;
    expect(r.look.name).toMatch(/Raindrop/);
    const hex = r.look.primary.replace('#', '');
    const [R, G, B] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(B!).toBeGreaterThan(R!);
    expect(B!).toBeGreaterThanOrEqual(G!);
    const m = parseModel(r.projectile.model);
    expect(m?.colours?.[0] ?? r.look.primary).toBe(r.look.primary);
  });

  it('a weapon named with a mood word is read as typed ("shotgun with rainy vibes" is a shotgun)', async () => {
    expect((await interpret('shotgun with rainy vibes', undefined, {})).recipe.cls).toBe('shotgun');
  });
});
