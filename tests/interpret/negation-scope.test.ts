// Negation scope, generated (the owner: a negator negates ONE noun phrase or one effect word, and stops there):
// negators × negated things × kept weapons × {comma, no comma, "just", "but"} → the base is the kept weapon,
// the negated thing is absent, and one NO/NOT row says it.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

const read = (t: string) => interpret(t, undefined, {});

const NEGATORS = ['not', 'no', 'without', 'never'];
/** What is negated, and how to see it is absent. */
const NEGATED: [string, (r: Recipe) => boolean][] = [
  ['a pistol', (r) => r.look.frame !== 'pistol' && !/pistol/i.test(r.look.name)],
  ['a shotgun', (r) => r.look.frame !== 'pump' && !/shotgun/i.test(r.look.name)],
  ['a sniper', (r) => r.look.frame !== 'sniper' && !/sniper/i.test(r.look.name)],
  ['bees', (r) => !/bee/i.test(`${r.projectile.thing ?? ''} ${r.look.name}`)],
  ['cats', (r) => !/cat/i.test(`${r.projectile.thing ?? ''} ${r.look.name}`)],
  ['fire', (r) => !toName(r).includes('burn') && !/fire|flam/i.test(r.look.name)],
  ['ice', (r) => !toName(r).includes('freeze') && !/ice|freez|frost/i.test(r.look.name)],
  ['poison', (r) => !toName(r).includes('poison') && !/poison/i.test(r.look.name)],
  ['homing', (r) => !r.projectile.flight.includes('homing') && !/homing/i.test(r.look.name)],
  ['lightning', (r) => !toName(r).includes('shock') && !/lightning|shock/i.test(r.look.name)],
  ['a big pistol', (r) => r.look.frame !== 'pistol' && !/pistol|big/i.test(r.look.name)],
  ['explosions', (r) => !toName(r).includes('explode') || r.look.frame === 'launcher'],
];
const KEPT = ['bazooka', 'crossbow', 'minigun', 'smg', 'revolver', 'railgun', 'harpoon', 'rifle', 'cannon', 'water gun', 'slingshot', 'grenade launcher'];
const FORMS: ((neg: string, x: string, y: string) => string)[] = [
  (n, x, y) => `${n} ${x}, a ${y}`,
  (n, x, y) => `${n} ${x} ${y}`,
  (n, x, y) => `${n} ${x} just a ${y}`,
  (n, x, y) => `${n} ${x} but a ${y}`,
];

const alone = new Map<string, Recipe>();
async function base(y: string): Promise<Recipe> {
  if (!alone.has(y)) alone.set(y, (await read(y)).recipe);
  return alone.get(y)!;
}

const cases: [string, number, string][] = [];
let k = 0;
for (let i = 0; i < NEGATED.length; i++) for (const y of KEPT) for (const form of FORMS) {
  const neg = NEGATORS[k++ % NEGATORS.length]!;
  // "no sniper rifle" is one weapon negated, not a sniper negated beside a rifle.
  if (NEGATED[i]![0] === 'a sniper' && y === 'rifle') continue;
  cases.push([form(neg, NEGATED[i]![0], y), i, y]);
}

describe('a negator negates one noun phrase or effect word; the weapon kept is the base', () => {
  it.each(cases)('%s', async (t, i, y) => {
    const r = await read(t);
    const want = await base(y);
    expect(r.recipe.look.frame, t).toBe(want.look.frame);
    expect(r.recipe.emitter.kind, t).toBe(want.emitter.kind);
    expect(NEGATED[i]![1](r.recipe), `${t} → ${r.recipe.look.name}`).toBe(true);
    const no = (r.readback ?? []).filter((x) => /^NOT? .+ · NOT BUILT$/.test(x.became));
    expect(no.length, t).toBe(1);
    expect(no[0]!.became, t).not.toMatch(new RegExp(`\\b${y.split(' ').at(-1)!.toUpperCase()}\\b`));
  }, 30_000);
});

describe('the other orders: "Y not X", "Y instead of X", "not X, Y"', () => {
  const more: [string, string, string][] = [
    ['a bazooka not a pistol', 'bazooka', 'PISTOL'],
    ['crossbow instead of a pistol', 'crossbow', 'PISTOL'],
    ['minigun, not bees', 'minigun', 'BEES'],
    ['not a pistol, a bazooka', 'bazooka', 'PISTOL'],
    ['no bees shotgun', 'shotgun', 'BEES'],
    ['not fire just water gun', 'water gun', 'FIRE'],
    ['not a pistol a bazooka', 'bazooka', 'PISTOL'],
    ["i don't want a pistol give me a bazooka", 'bazooka', 'PISTOL'],
    ['no rocket launcher, a pistol', 'pistol', 'ROCKET LAUNCHER'],
  ];
  it.each(more)('%s', async (t, y, said) => {
    const r = await read(t);
    const want = await base(y);
    expect(r.recipe.look.frame, t).toBe(want.look.frame);
    expect((r.readback ?? []).some((x) => x.became === `${/FIRE|BEES/.test(said) ? 'NO' : 'NOT'} ${said} · NOT BUILT`), t).toBe(true);
  }, 30_000);

  it('nothing left after the negation: the plain default gun', async () => {
    for (const [t, name] of [['not a pistol', 'Gun'], ['no shotgun', 'Gun'], ['not a pistol, something cool', 'Cool Gun']]) {
      const r = (await read(t!)).recipe;
      expect(r.look.frame, t).toBeUndefined();
      expect(r.look.name, t).toBe(name);
    }
  }, 30_000);
});
