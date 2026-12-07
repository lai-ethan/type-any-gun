// The owner's hard ruling: a typed thing brings its look and at most ONE obvious intrinsic effect, and no
// homing, bounce, pierce or split nobody asked for unless that is the thing's one effect. Checked for the
// things named in the ruling, then swept over every thing the lexicon, the signatures and the knowledge
// data know: "<thing> gun" alone gets at most one effect (oneeffect.ts effectUnits).

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { LEXICON } from '../../src/interpret/lexicon';
import { SIGNATURES } from '../../src/interpret/signatures';
import { DATA_FILES } from '../../src/interpret/concepts/data';
import { effectUnits, thingOnly } from '../../src/interpret/oneeffect';
import type { Recipe } from '../../src/recipe/schema';

const gun = async (t: string): Promise<Recipe> => (await interpret(t, undefined, {})).recipe;
const kinds = (r: Recipe) => [...new Set(r.rules.map((x) => x.effect.kind))];
const BANNED = ['homing', 'bouncing', 'piercing', 'boomerang', 'orbiting'];

describe('each named thing keeps one obvious effect', () => {
  it.each([
    ['snake gun', 'poison'], ['spider gun', 'glue'], ['black hole gun', 'pull'], ['vortex gun', 'pull'], ['wormhole gun', 'pull'],
    ['hair dryer gun', 'push'], ['dog gun', 'mark'], ['acid gun', 'zone'], ['lava gun', 'zone'],
  ])('%s: only %s', async (t, k) => {
    const r = await gun(t);
    expect(kinds(r)).toEqual([k]);
    expect(r.projectile.flight.filter((f) => BANNED.includes(f))).toEqual([]);
    expect(effectUnits(r, t)).toHaveLength(1);
  }, 30_000);

  it('a hair dryer is one gust, not a spread', async () => {
    const r = await gun('hair dryer gun');
    expect(r.emitter.count).toBe(1);
  }, 30_000);

  it('a black hole, wormhole or vortex is one lasting pull, drawn as what it is (no second damaging zone)', async () => {
    for (const [t, thing] of [['black hole gun', 'black hole'], ['wormhole gun', 'wormhole'], ['vortex gun', 'vortex']] as const) {
      const r = await gun(t);
      const pull = r.rules.find((x) => x.effect.kind === 'pull')!;
      expect(pull.effect.thing).toBe(thing);
      expect(pull.effect.durationS).toBeGreaterThan(0);
    }
  }, 30_000);

  it('acid and lava leave the pool that is drawn as them, and nothing else', async () => {
    for (const [t, thing] of [['acid gun', 'acid'], ['lava gun', 'lava']] as const) {
      const r = await gun(t);
      expect(r.rules.map((x) => [x.effect.kind, x.effect.thing])).toEqual([['zone', thing]]);
    }
  }, 30_000);

  it('a missile is a blast that flies straight; a guided one homes because it was asked', async () => {
    expect((await gun('missile gun')).projectile.flight).not.toContain('homing');
    expect((await gun('gun that shoots missiles')).projectile.flight).not.toContain('homing');
    expect((await gun('guided missile gun')).projectile.flight).toContain('homing');
  }, 30_000);

  it('a describing word typed with a thing still adds its own effect ("explosive snake gun")', async () => {
    const r = await gun('explosive snake gun');
    expect(kinds(r)).toEqual(expect.arrayContaining(['poison', 'explode']));
  }, 30_000);
});

/** Every phrase of a kind the sweep reads as "<phrase> gun". */
function nounsOf(file: string): string[] {
  const text = DATA_FILES.find((f) => f.file === file)!.sections.NOUNS ?? '';
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .flatMap((l) => l.split(/[<\s]/)[0]!.split(',')).map((w) => w.replace(/_/g, ' ')).filter(Boolean);
}

async function offenders(phrases: readonly string[]): Promise<{ things: number; over: string[] }> {
  const over: string[] = [];
  let things = 0;
  for (const p of [...new Set(phrases)]) {
    const text = `${p} gun`;
    if (thingOnly(text) === undefined) continue;
    things++;
    const units = effectUnits(await gun(text), text);
    if (units.length > 1) over.push(`${p}: ${units.join(', ')}`);
  }
  return { things, over };
}

describe('sweep: "<thing> gun" alone gets at most one effect', () => {
  it('every thing in the lexicon', async () => {
    const { things, over } = await offenders(LEXICON.flatMap((e) => e.phrases.filter((p) => !p.includes('*'))));
    expect(things).toBeGreaterThan(500);
    expect(over).toEqual([]);
  }, 180_000);

  it('every signature thing', async () => {
    const { things, over } = await offenders(SIGNATURES.flatMap((s) => s.phrases));
    expect(things).toBeGreaterThan(100);
    expect(over).toEqual([]);
  }, 180_000);

  for (const file of ['objects', 'animals', 'food', 'play', 'body', 'core']) {
    it(`every ${file} noun in the knowledge data`, async () => {
      const { things, over } = await offenders(nounsOf(file));
      expect(things).toBeGreaterThan(20);
      expect(over).toEqual([]);
    }, 300_000);
  }
});
