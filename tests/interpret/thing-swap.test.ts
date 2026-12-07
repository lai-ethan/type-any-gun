// Owner ruling: "make it a X" REPLACES the old thing: its rules, companions, model and name words go, and the gun
// becomes what "<X> gun" is. What was typed beyond the old thing (homing, an explosion, a weapon noun, a colour)
// stays. A made-up word replaces nothing.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

const gun = async (t: string, prev?: Recipe): Promise<Recipe> => (await interpret(t, prev, {})).recipe;
const shape = (r: Recipe) => ({
  name: r.look.name, rules: r.rules.map((x) => `${x.trigger}:${x.effect.kind}${x.effect.thing ? `(${x.effect.thing})` : ''}`).sort(),
  flight: [...r.projectile.flight].sort(), shape: r.projectile.shape, glyph: r.projectile.glyph, model: r.projectile.model,
  thing: r.projectile.thing, object: r.look.object, emitter: r.emitter.kind, count: r.emitter.count, companion: r.look.companion,
  colours: [r.look.primary, r.look.secondary],
});

const PAIRS: readonly (readonly [string, string])[] = [
  ['boomerang', 'frisbee'], ['frisbee', 'boomerang'], ['duck', 'snake'], ['bee', 'black hole'], ['snake', 'rubber duck'], ['spider', 'dog'],
  ['dog', 'cat'], ['acid', 'lava'], ['lava', 'acid'], ['black hole', 'hair dryer'], ['hair dryer', 'snake'], ['chicken', 'bee'],
  ['banana', 'pizza'], ['pizza', 'banana'], ['saw', 'boomerang'], ['tornado', 'water balloon'], ['water balloon', 'tornado'],
  ['fireball', 'snowball'], ['snowball', 'fireball'], ['bowling ball', 'frisbee'], ['wormhole', 'vortex'], ['toaster', 'duck'],
  ['shark', 'bee'], ['taser', 'acid'], ['penguin', 'chicken'],
];

describe('"make it a X" on a gun of another thing is the X gun', () => {
  it('there are at least 20 pairs', () => expect(PAIRS.length).toBeGreaterThanOrEqual(20));

  it.each(PAIRS)('%s gun >> make it a %s', async (a, b) => {
    const edited = await gun(`make it a ${b}`, await gun(`${a} gun`));
    const fresh = await gun(`${b} gun`);
    expect(shape(edited)).toEqual(shape(fresh));
    // None of the old thing's own name words is left (unless the new thing shares them).
    for (const w of a.split(' ')) if (!b.split(' ').includes(w)) expect(edited.look.name.toLowerCase()).not.toContain(w);
  }, 60_000);

  it('a boomerang made a frisbee is a Frisbee Gun that bounces, not a "Bouncing Boomerang Gun"', async () => {
    const r = await gun('make it a frisbee', await gun('boomerang gun'));
    expect(r.look.name).toBe('Frisbee Gun');
    expect(r.projectile.flight).toEqual(['bouncing']);
    expect(r.projectile.shape).toBe('disc');
  }, 30_000);
});

describe('what was typed beyond the old thing stays', () => {
  it('homing typed with bees stays when the bees become a snake', async () => {
    const r = await gun('make it a snake', await gun('homing bee gun'));
    expect(r.projectile.flight).toContain('homing');
    expect(r.projectile.thing).toBe('snake');
    expect(r.rules.map((x) => x.effect.kind)).toEqual(['poison']);
  }, 30_000);

  it('an explosion typed with a snake stays when it becomes a spider; the snake\'s poison goes', async () => {
    const r = await gun('make it a spider', await gun('explosive snake gun'));
    const kinds = r.rules.map((x) => x.effect.kind);
    expect(kinds).toContain('explode');
    expect(kinds).toContain('glue');
    expect(kinds).not.toContain('poison');
    expect(r.look.name).toMatch(/Spider/);
    expect(r.look.name).not.toMatch(/Snake/);
  }, 30_000);

  it('a weapon noun typed with the thing stays ("bee shotgun" → "Snake Shotgun")', async () => {
    const before = await gun('bee shotgun');
    const r = await gun('make it a snake', before);
    expect(r.emitter.kind).toBe(before.emitter.kind);
    expect(r.emitter.count).toBe(before.emitter.count);
    expect(r.look.name).toBe('Snake Shotgun');
  }, 30_000);

  it('a typed colour stays', async () => {
    const r = await gun('make it a cat', await gun('red duck gun'));
    expect(r.look.primary).toBe('#e0262b');
    expect(r.projectile.thing).toBe('cat');
  }, 30_000);

  it('a made-up word replaces nothing', async () => {
    const before = await gun('snake gun');
    const r = await gun('make it a blorptastic', before);
    expect(r.projectile.thing).toBe('snake');
    expect(r.rules.map((x) => x.effect.kind)).toContain('poison');
  }, 30_000);

  it('undo brings the old thing back exactly', async () => {
    const before = await gun('boomerang gun');
    const r = await gun('undo', await gun('make it a frisbee', before));
    expect(shape(r)).toEqual(shape(before));
  }, 30_000);
});
