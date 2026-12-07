// A gun of a thing wears the thing's own colours (the knowledge's palette: main and accent) unless the player
// typed a colour: a boomerang gun is wood, a duck gun has duck yellow, a tar gun is black, a lava gun orange.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { thingPalette } from '../../src/interpret/oneeffect';
import type { Recipe } from '../../src/recipe/schema';

const gun = async (t: string, prev?: Recipe): Promise<Recipe> => (await interpret(t, prev, {})).recipe;
const hue = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as [number, number, number];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d === 0) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const lum = (hex: string): number => { const n = parseInt(hex.slice(1), 16); return (((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255)) / 765; };

describe('a thing gun wears the thing\'s colours', () => {
  it.each(['boomerang gun', 'duck gun', 'rubber duck cannon', 'tar gun', 'lava gun', 'bee shotgun', 'pizza launcher', 'black hole gun', 'snake gun', 'banana gun'])(
    '%s: main and accent are the thing\'s palette', async (t) => {
      const r = await gun(t);
      const thing = t.replace(/\s+(?:gun|cannon|shotgun|launcher)$/, '');
      expect([r.look.primary, r.look.secondary]).toEqual(thingPalette(thing));
    }, 30_000);

  it('boomerang wood, duck yellow, tar black, lava orange', async () => {
    const boomerang = await gun('boomerang gun');
    expect(hue(boomerang.look.primary)).toBeGreaterThan(25);
    expect(hue(boomerang.look.primary)).toBeLessThan(50);
    expect(hue((await gun('duck gun')).look.secondary)).toBeGreaterThan(40);
    expect(hue((await gun('duck gun')).look.secondary)).toBeLessThan(60);
    expect(lum((await gun('tar gun')).look.primary)).toBeLessThan(0.1);
    const lava = (await gun('lava gun')).look.primary;
    expect(hue(lava)).toBeLessThan(40);
  }, 30_000);

  it('a typed colour wins, and stays through a thing change', async () => {
    const red = await gun('red duck gun');
    expect(red.look.primary).toBe('#e0262b');
    expect((await gun('make it a cat', red)).look.primary).toBe('#e0262b');
  }, 30_000);

  it('a new thing brings its colours; an edit that keeps the thing keeps them', async () => {
    const duck = await gun('duck gun');
    const snake = await gun('make it a snake', duck);
    expect([snake.look.primary, snake.look.secondary]).toEqual(thingPalette('snake'));
    const boom = await gun('make it explode', duck);
    expect([boom.look.primary, boom.look.secondary]).toEqual([duck.look.primary, duck.look.secondary]);
  }, 30_000);
});
