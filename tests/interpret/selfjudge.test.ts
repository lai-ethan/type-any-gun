// Fresh prompts a self-judge typed (styles: kid, gun nerd, joker, poet, lazy, bad speller, limit-tester), each
// checked against the owner's rules: what failed, fixed and kept fixed.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';

const read = (t: string) => interpret(t, undefined, {});
const start = async (t: string) => capStartGun(t, await read(t), read);
const rowsOf = (r: Awaited<ReturnType<typeof read>>) => (r.readback ?? []).map((x) => `${x.text}=${x.became}`).join(' | ');

describe('self-judge pass 4', () => {
  it('"shotgun, no spread": the pellets fly tight', async () => {
    const [r, plain] = [await read('shotgun, no spread'), await read('shotgun')];
    expect(r.recipe.emitter.spreadDeg).toBeLessThan(plain.recipe.emitter.spreadDeg);
  });
  it('"small shiny silver revolver": shiny is a look, no stat', async () => {
    const r = await read('small shiny silver revolver');
    expect((r.readback ?? []).find((x) => x.text === 'shiny')?.became).toBe('SHINY · LOOK ONLY');
  });
  it('"um so like a gun that shoots ice i think": a hedge never names the gun', async () => {
    expect((await read('um so like a gun that shoots ice i think')).recipe.look.name).not.toMatch(/Think/);
  });
  it('"shotgn with explosiv shells": shells are the ammo word, no turtle shell fired', async () => {
    const r = (await read('shotgn with explosiv shells')).recipe;
    expect(r.projectile.thing ?? '').not.toMatch(/shell/);
    expect(toName(r)).toContain('explode');
  });
  it('"poisonous dart gun": named in the typed word', async () => {
    expect((await read('poisonous dart gun')).recipe.look.name).toBe('Poisonous Dart Gun');
  });
});

describe('self-judge pass 3', () => {
  it('"nine bees at a time": bees, nine a pull (×3 now)', async () => {
    const { result, held } = await start('nine bees at a time');
    expect(result.recipe.projectile.thing).toMatch(/bee/);
    expect(result.recipe.emitter.count).toBe(3);
    expect(held.some((h) => h.count === 9)).toBe(true);
  });
  it('"a revolver that fires twice per pull": two a pull, no name from it', async () => {
    const r = await read('a revolver that fires twice per pull');
    expect(r.recipe.emitter.count).toBe(2);
    expect(r.recipe.look.name).toBe('Revolver');
  });
  it('"massive rusty iron cannon": rusty is a look', async () => {
    const r = await read('massive rusty iron cannon');
    expect((r.readback ?? []).find((x) => x.text === 'rusty')?.became).toBe('RUSTY · LOOK ONLY');
  });
  it('asking words are filler: "whats up can u make a bow", "i was thinking maybe a sword or something"', async () => {
    for (const t of ['whats up can u make a bow', 'i was thinking maybe a sword or something']) {
      const r = await read(t);
      expect((r.readback ?? []).filter((x) => x.status === 'unknown').map((x) => x.text), t).toEqual([]);
    }
  });
});

describe('self-judge pass 2', () => {
  it('"lightning shotgun without the lightning": no lightning, not in the name, no empty row', async () => {
    const r = await read('lightning shotgun without the lightning');
    expect(toName(r.recipe)).not.toContain('shock');
    expect(r.recipe.look.name).toBe('Shotgun');
    expect((r.readback ?? []).every((x) => x.status === 'filler' || x.became !== '')).toBe(true);
  });
  it('a thing fired per pull stays the thing, capped: "three rockets per shot", "a dozen darts at once"', async () => {
    const a = await start('three rockets per shot');
    expect(a.result.recipe.look.frame).toBe('launcher');
    const b = await start('a dozen darts at once');
    expect(b.result.recipe.emitter.count).toBe(3);
    expect(b.held.some((h) => h.count === 12)).toBe(true);
  });
  it('"40 rounds per second minigun": a fire rate, no count held', async () => {
    const { result, held } = await start('40 rounds per second minigun');
    expect(result.recipe.emitter.rate).toBeGreaterThan(15);
    expect(held).toEqual([]);
  });
  it('"enormous slow crispy cannon": named in the typed words, not the reading\'s', async () => {
    expect((await read('enormous slow crispy cannon')).recipe.look.name).not.toMatch(/Slower|Fire/);
  });
  it('"give me whatever you think is best": the plain gun', async () => {
    const r = await read('give me whatever you think is best');
    expect(r.recipe.look.name).toBe('Gun');
    expect(r.recipe.emitter.kind).toBe('single');
  });
  it('"ten thousand angry hornets": the count is held, capped', async () => {
    const { held } = await start('ten thousand angry hornets');
    expect(held.some((h) => h.count === 24)).toBe(true);
  });
  it('"gold plated desert eagle": a gold magnum', async () => {
    expect((await read('gold plated desert eagle')).recipe.look.name).toBe('Gold Magnum');
  });
  it('"fires 5 arrows each pull crossbow": the crossbow keeps its frame', async () => {
    expect((await read('fires 5 arrows each pull crossbow')).recipe.look.frame).toBe('crossbow');
  });
  it('"dumb cheap gun": every look word has a row', async () => {
    const r = await read('dumb cheap gun');
    expect((r.readback ?? []).find((x) => x.text === 'cheap')?.became).toMatch(/LOOK ONLY/);
  });
});

describe('self-judge pass 1', () => {
  it('"a crossbow but not a slow one": the slowness negated, the crossbow as it is', async () => {
    const [r, plain] = [await read('a crossbow but not a slow one'), await read('crossbow')];
    expect(r.recipe.emitter.rate).toBe(plain.recipe.emitter.rate);
    expect(rowsOf(r)).toMatch(/NO SLOW · NOT BUILT/);
  });
  it('"four rounds each pull revolver": four a pull, not a magazine of four', async () => {
    const { result, held } = await start('four rounds each pull revolver');
    expect(result.recipe.emitter.magazine).toBe((await read('revolver')).recipe.emitter.magazine);
    expect(held.some((h) => h.count === 4)).toBe(true);
  });
  it('"giant glowing spooky haunted shotgun": the glow is the glowing word\'s, not the giant\'s', async () => {
    const r = await read('giant glowing spooky haunted shotgun');
    expect((r.readback ?? []).find((x) => x.text === 'giant')!.became).not.toMatch(/GLOW/);
  });
  it('"beautiful elegant golden crossbow": no stat from the look words', async () => {
    const r = await read('beautiful elegant golden crossbow');
    expect(rowsOf(r)).not.toMatch(/SMALL CHANGE|→/);
  });
  it('"can you make me a cool gun please": no filler in the base row\'s words', async () => {
    const r = await read('can you make me a cool gun please');
    expect(r.budget!.items.find((x) => x.base)!.words).not.toMatch(/please/);
    expect(r.recipe.look.name).toBe('Cool Gun');
  });
  it('questions and greetings about a gun: their asking words are filler', async () => {
    const a = await read('what kind of gun shoots the farthest');
    expect(rowsOf(a)).not.toMatch(/KIND · LOOK/);
    const b = await read('hello whats the best weapon in this game');
    expect(b.recipe.emitter.kind).not.toBe('melee');
    expect(rowsOf(b)).not.toMatch(/BEST · LOOK|MELEE/);
  });
  it('"i dunno just something that goes boom i guess": it explodes, nothing made up', async () => {
    const r = await read('i dunno just something that goes boom i guess');
    expect(toName(r.recipe)).toContain('explode');
    expect(rowsOf(r)).not.toMatch(/MADE-UP/);
  });
  it('split typos with a slip in a half, and a join\'s plural tie', async () => {
    expect((await read('grenadelaunchr')).recipe.look.frame).toBe('launcher');
    expect((await read('rocketlauncer with homing')).recipe.look.frame).toBe('launcher');
    expect((await read('shot gunn that freezes')).recipe.look.frame).toBe('pump');
  });
  it('"fireworks": the base row and the thing row are not the same words twice', async () => {
    const r = await read('fireworks');
    const base = r.budget!.items.find((x) => x.base)!;
    expect(base.became).not.toMatch(/FIRES/);
  });
  it('"a thousand storms": held as the most a gun can fire at once', async () => {
    const { held } = await start('the thunder of a thousand storms in a bottle');
    for (const h of held) if (h.count !== undefined) expect(h.count).toBeLessThanOrEqual(24);
  });
  it('a lone light or sound word is the plain gun\'s look: "moonlight", "pew pew", "yes"', async () => {
    for (const t of ['moonlight', 'pew pew', 'yes']) {
      const r = (await read(t)).recipe;
      expect(r.projectile.thing ?? '', t).toBe('');
      expect(r.look.object ?? '', t).toBe('');
      expect(r.rules, t).toEqual([]);
    }
  });
  it('"a melancholy violin that weeps lightning": the violin it is, never NOT BUILT', async () => {
    const r = await read('a melancholy violin that weeps lightning');
    expect(rowsOf(r)).not.toMatch(/violin=NOT BUILT/i);
  });
});
