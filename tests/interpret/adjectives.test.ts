// The owner's adjective table (adjectives.ts), as properties over the vocabulary:
//   (a) size words change size only; (b) speed words the fire rate (on the gun) or the shot speed (on the shots),
//   never a RANGE row; (c) stat words their stat; (d) every other describing word and (f) every abstract noun
//   changes nothing (stats, effects, flights, counts equal the base gun's), says LOOK ONLY / NOT BUILT, and an
//   abstract noun never names a gun that has a weapon noun; (e) questions and filler build the plain gun.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import { SIZE_WORDS, SPEED_WORDS, adjClass, lookOnlyWords } from '../../src/interpret/adjectives';
import { isThingWord } from '../../src/interpret/matcher';
import type { Recipe } from '../../src/recipe/schema';
import { knowledge, lookup } from '../../src/interpret/concepts/knowledge';

knowledge();
/** A thing the reader shoots, or a noun the knowledge base knows as itself ("canary", "viking"): no describing word. */
const isThing = (w: string) => isThingWord(w) || lookup(w, 'n')?.stem === w;

const read = (t: string) => interpret(t, undefined, {});
const sig = (r: Recipe) => ({
  kind: r.emitter.kind, count: r.emitter.count, rate: r.emitter.rate, mag: r.emitter.magazine, spread: r.emitter.spreadDeg,
  dmg: r.projectile.damage, size: r.projectile.size, speed: r.projectile.speed, life: r.projectile.lifeS,
  flight: r.projectile.flight.join(','), units: toName(r).join(','), scale: r.look.scale ?? 1, thing: r.projectile.thing ?? '',
  frame: r.look.frame ?? '',
});

const all = lookOnlyWords(isThing);
// About 400 words, spread over the whole list.
const step = Math.max(1, Math.floor(all.length / 400));
const words = all.filter((_, i) => i % step === 0);
const BASES = ['pistol', 'shotgun', 'rifle', 'minigun'];

describe('(d) describing words and (f) abstract nouns change nothing but the look', () => {
  it('the sample is big enough', () => expect(words.length).toBeGreaterThanOrEqual(350));
  const base = new Map<string, ReturnType<typeof sig>>();
  it.each(words.map((w, i) => [w, BASES[i % BASES.length]!] as const))('%s %s', async (w, gun) => {
    if (!base.has(gun)) base.set(gun, sig((await read(gun)).recipe));
    const r = await read(`${w} ${gun}`);
    expect(sig(r.recipe), w).toEqual(base.get(gun));
    const row = (r.readback ?? []).find((x) => x.text.toLowerCase() === w);
    expect(row?.became ?? '', w).toMatch(/LOOK ONLY|NOT BUILT|FLAVOUR ONLY|^[A-Z ]+ LOOK$/);
    if (adjClass(w, isThing) === 'abstract') expect(r.recipe.look.name.toLowerCase(), w).not.toContain(w);
  }, 30_000);
});

describe('(a) size words: size only, one row', () => {
  it.each(SIZE_WORDS.filter((w) => !/^(?:long|short|tall|stubby|thick)$/.test(w)))('%s pistol', async (w) => {
    const p = sig((await read('pistol')).recipe);
    const r = await read(`${w} pistol`);
    const s = sig(r.recipe);
    expect({ ...s, size: p.size, scale: p.scale }, w).toEqual(p);
    expect((r.readback ?? []).filter((x) => x.text.toLowerCase() === w && x.status === 'applied').length, w).toBeLessThanOrEqual(1);
  }, 30_000);
});

describe('(b) speed words: the fire rate on the gun, the shot speed on the shots, never RANGE', () => {
  it.each([...SPEED_WORDS.fast, ...SPEED_WORDS.slow])('%s', async (w) => {
    const fast = SPEED_WORDS.fast.includes(w);
    for (const gun of ['pistol', 'rifle']) {
      const p = sig((await read(gun)).recipe);
      const r = await read(`${w} ${gun}`);
      const s = sig(r.recipe);
      expect(s.speed, `${w} ${gun}`).toBe(p.speed);
      expect(fast ? s.rate > p.rate : s.rate < p.rate, `${w} ${gun} rate ${s.rate}`).toBe(true);
      const row = (r.readback ?? []).find((x) => x.text.toLowerCase().startsWith(w));
      expect(row?.became, `${w} ${gun}`).toMatch(/FIRE RATE/);
      expect(row?.became, `${w} ${gun}`).not.toMatch(/RANGE/);
    }
    const shots = await read(`pistol with ${w} bullets`);
    const p = sig((await read('pistol')).recipe);
    expect(sig(shots.recipe).rate, `${w} bullets`).toBe(p.rate);
    expect((shots.readback ?? []).map((x) => x.became).join(' | '), `${w} bullets`).not.toMatch(/RANGE/);
  }, 30_000);
});

describe('(c) stat words: their stat', () => {
  it.each(['powerful', 'strong', 'heavy', 'mighty'])('%s pistol hits harder', async (w) => {
    const p = sig((await read('pistol')).recipe);
    const r = await read(`${w} pistol`);
    expect(sig(r.recipe).dmg, w).toBeGreaterThan(p.dmg);
    expect((r.readback ?? []).find((x) => x.text === w)?.became ?? '', w).not.toMatch(/RANGE|RECOIL/);
    expect(r.recipe.look.name, w).toMatch(new RegExp(w, 'i'));
  }, 30_000);
});

describe('(e) questions, pronouns and filler, (f) a lone abstract noun', () => {
  it.each(['what gun', 'what is the best gun', 'please make me a gun', 'give me something', 'which one'])('%s: the plain gun, no look row', async (t) => {
    const r = await read(t);
    expect(r.recipe.look.frame, t).toBeUndefined();
    expect((r.readback ?? []).map((x) => x.became).join(' | '), t).not.toMatch(/\b(?:WHAT|WHICH|THIS|SOMETHING) LOOK\b/);
  }, 30_000);

  it('a lone abstract noun is a plain gun named for it, look only', async () => {
    const r = await read('justice');
    expect(r.recipe.look.name).toBe('Justice Gun');
    expect(r.recipe.rules).toEqual([]);
  }, 30_000);

  it('two abstract nouns never name the gun', async () => {
    const r = await read('justice and hope');
    expect(r.recipe.look.name).toBe('Gun');
  }, 30_000);
});

describe('people in a sentence are no ammo, unless shot', () => {
  it.each(['i want a big old gun like my grandpa had', 'a pistol my teacher would love', 'a shotgun for my mom'])('%s', async (t) => {
    const r = await read(t);
    expect(r.recipe.projectile.thing ?? '', t).not.toMatch(/grandpa|teacher|mom|mother/);
    expect(r.recipe.look.name, t).not.toMatch(/Grandpa|Teacher|Mom/);
  }, 30_000);
  it('a gun that shoots grandpas fires grandpas', async () => {
    expect((await read('a gun that shoots grandpas')).recipe.projectile.thing).toMatch(/grandpa/);
  }, 30_000);
});
