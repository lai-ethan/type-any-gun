// The owner's rulings, read over many prompts with the real interpreter:
//   (a) nothing is in the recipe without a readback row naming it: every rule and every flight that is not
//       straight is said on some row ("BURN", "HOMING", "FROM THE SKY", "LANDS · CHASES");
//   (b) no effect appears that the text did not ask for: beyond the words that ask (trace.ts ASK) and the weapon's
//       own parts, a gun has at most one effect of a thing's own, and beside a typed effect only an elemental one;
//   and the judge's own cases: what each got unasked is gone.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import { askedUnits, namedNature, unitSaid, unitsOf } from '../../src/interpret/trace';
import { normalize, type Recipe } from '../../src/recipe/schema';
import { allPrompts } from './sweep';
import { JUDGE_30, OWN } from './judge-prompts';

/** The readback rows' words, joined (what the player reads about the gun). */
const saidOf = (r: Awaited<ReturnType<typeof interpret>>): string => (r.readback ?? []).map((x) => `${x.became}`).join(' | ').toUpperCase();

const ELEMENTAL = new Set(['poison', 'freeze', 'shock']);

async function check(text: string): Promise<{ unnamed: string[]; unasked: string[] }> {
  const res = await interpret(text, undefined, {});
  const r = normalize(res.recipe);
  const said = saidOf(res);
  const unnamed = toName(r).filter((u) => !unitSaid(u).re.test(said));
  const units = unitsOf(r);
  const asked = askedUnits(units, `${text} ${res.readNotes.join(' ')}`);
  const named = namedNature(r, text);
  const free = units.filter((u) => !asked.has(u) && !named.has(u));
  // At most one unit of a thing's own, and beside an asked one only an elemental nature.
  const unasked = free.length > 1 || (free.length === 1 && asked.size > 0 && !ELEMENTAL.has(free[0]!) ) ? free : [];
  return { unnamed, unasked };
}

describe('nothing in the recipe without a readback row; nothing the text did not ask for', () => {
  const prompts = [...new Set([...JUDGE_30, ...OWN, ...allPrompts().filter((_, i) => i % 12 === 0)])];
  it(`covers at least 150 prompts (${prompts.length})`, () => expect(prompts.length).toBeGreaterThanOrEqual(150));
  it('(a) every rule and every flight that is not straight has a row naming it', async () => {
    const bad: string[] = [];
    for (const p of prompts) {
      const { unnamed } = await check(p);
      if (unnamed.length) bad.push(`${p}: ${unnamed.join(', ')}`);
    }
    expect(bad).toEqual([]);
  }, 300_000);
  it('(b) no effect the text did not ask for', async () => {
    const bad: string[] = [];
    for (const p of prompts) {
      const { unasked } = await check(p);
      if (unasked.length) bad.push(`${p}: ${unasked.join(', ')}`);
    }
    expect(bad).toEqual([]);
  }, 300_000);
});

const kinds = (r: Recipe) => [...new Set(r.rules.map((x) => x.effect.kind))];
const read = async (t: string, prev?: Recipe) => (await interpret(t, prev, {})).recipe;

describe("the judge's unasked extras are gone", () => {
  it('"a boomerang axe": comes back; no burn, no ricochet', async () => {
    const r = await read('a boomerang axe');
    expect(r.projectile.flight).toContain('boomerang');
    expect(kinds(r)).not.toContain('burn');
    expect(kinds(r)).not.toContain('ricochet');
  });
  it('"a trumpet that screams" (and a flute, a tuba): fear, no push', async () => {
    for (const t of ['a trumpet that screams', 'a flute that screams', 'a tuba that shouts']) {
      const k = kinds(await read(t));
      expect(k, t).toContain('fear');
      expect(k, t).not.toContain('push');
    }
  });
  it('"an angry thundercloud" (and grumpy, furious, mad): the mood is flavour, no damage boost', async () => {
    for (const t of ['an angry thundercloud', 'grumpy shotgun', 'furious minigun', 'a mad sniper']) {
      const res = await interpret(t, undefined, {});
      expect(kinds(res.recipe), t).not.toContain('damageBoost');
      const mood = res.readback!.find((x) => /angry|grumpy|furious|mad/.test(x.text))!;
      expect(mood.became, t).toMatch(/^FLAVOUR ONLY/);
    }
  });
  it('"a crossbow that fires three frozen bolts that explode": freezes and explodes, no pierce', async () => {
    const r = await read('a crossbow that fires three frozen bolts that explode');
    expect(kinds(r)).toEqual(expect.arrayContaining(['freeze', 'explode']));
    expect(r.projectile.flight).not.toContain('piercing');
    expect((await read('frozen arrows that explode')).projectile.flight).not.toContain('piercing');
  });
  it('"banana" (a banana, banana launcher): no boomerang; "banana that comes back" does', async () => {
    for (const t of ['banana', 'a banana', 'banana launcher']) expect((await read(t)).projectile.flight, t).not.toContain('boomerang');
    expect((await read('banana that comes back')).projectile.flight).toContain('boomerang');
  });
  it('"tornado in a bottle": pulls, no zone', async () => {
    const k = kinds(await read('tornado in a bottle'));
    expect(k).toContain('pull');
    expect(k).not.toContain('zone');
  });
  it('"shotgun that releases cats" (dogs, bees): they land and chase, no mark', async () => {
    for (const t of ['shotgun that releases cats', 'shotgun that releases dogs']) {
      const k = kinds(await read(t));
      expect(k, t).toContain('critter');
      expect(k, t).not.toContain('mark');
    }
  });
  it('"a shield that fires back" (shoots back, reflects, sends shots back): the reflect guard, no push', async () => {
    for (const t of ['a shield that fires back', 'a shield that shoots back', 'a shield that reflects', 'a shield that sends shots back']) {
      const r = await read(t);
      expect(r.emitter.guard, t).toBe(2);
      expect(kinds(r), t).not.toContain('push');
    }
  });
  it('"make it a sword" on a sniper: no pierce said, nothing added beyond the sword', async () => {
    const sniper = await read('sniper');
    const res = await interpret('make it a sword', sniper, {});
    expect(saidOf(res)).not.toMatch(/PIERC/);
    expect(kinds(res.recipe)).toEqual([]);
  });
});
