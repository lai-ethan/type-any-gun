// Typos that split or join words (matcher.correctSpelling: joinTypo, splitTypo): a weapon word typed in two
// ("shot gun", "snipe r", "flaim thrower", "rocket lawn cher") or two words typed as one ("rocketlauncher",
// "icebullets") build what the right spelling builds, and one row stays on the words as typed.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

const read = (t: string) => interpret(t, undefined, {});
const face = (r: Recipe) => ({ kind: r.emitter.kind, cls: r.cls ?? null, frame: r.look.frame ?? null, units: toName(r).sort(), thing: r.projectile.thing ?? null });

const CASES: [string, string][] = [
  ['shot gun', 'shotgun'],
  ['mini gun', 'minigun'],
  ['snipe r', 'sniper'],
  ['flaim thrower', 'flamethrower'],
  ['flamme thrower', 'flamethrower'],
  ['rocket lawn cher', 'rocket launcher'],
  ['grenade launch er', 'grenade launcher'],
  ['cross bow', 'crossbow'],
  ['revol ver', 'revolver'],
  ['baz ooka', 'bazooka'],
  ['hand gun', 'handgun'],
  ['chain gun', 'chaingun'],
  ['sling shot', 'slingshot'],
  ['blow gun', 'blowgun'],
  ['freezing shot gun', 'freezing shotgun'],
  ['homing mini gun', 'homing minigun'],
  ['bouncy snipe r', 'bouncy sniper'],
  ['a shot gun that shoots bees', 'a shotgun that shoots bees'],
  ['explosive cross bow', 'explosive crossbow'],
  ['pist ol', 'pistol'],
  ['rocketlauncher', 'rocket launcher'],
  ['grenadelauncher', 'grenade launcher'],
  ['icebullets', 'ice bullets'],
  ['firebullets', 'fire bullets'],
  ['shotgunpistol', 'shotgun pistol'],
  ['laserpistol', 'laser pistol'],
  ['poisonshotgun', 'poison shotgun'],
  ['freezingminigun', 'freezing minigun'],
  ['homingrockets', 'homing rockets'],
  ['explodingarrows', 'exploding arrows'],
];

describe('a word typed in two, or two typed as one, builds what the right spelling builds', () => {
  it('30 cases', () => expect(CASES.length).toBe(30));
  it.each(CASES)('"%s" = "%s"', async (typo, right) => {
    const a = await read(typo);
    const b = await read(right);
    expect(face(a.recipe), typo).toEqual(face(b.recipe));
    // The rows stay on the words as typed: every typed letter is in a row, no row twice over the same words.
    const rows = a.readback ?? [];
    for (const m of typo.matchAll(/[a-z]+/g)) expect(rows.some((x) => x.start <= m.index! && m.index! < x.end), `${typo}: ${m[0]}`).toBe(true);
    const spans = rows.map((x) => `${x.start}-${x.end}`);
    expect(new Set(spans).size, typo).toBe(spans.length);
  }, 30_000);

  it('real two-word phrases and real words are never joined or split', async () => {
    for (const [t, frame] of [['machine gun', 'rifle'], ['flame thrower', 'flamer'], ['ice launcher', 'launcher'], ['a launcher', 'launcher']] as const) {
      expect((await read(t)).recipe.look.frame, t).toBe(frame);
    }
  }, 30_000);
});
