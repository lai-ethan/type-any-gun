// The round-11 judge's typing findings (~58 prompts, "typing 6/10"), each as the run reads a start gun
// (interpret, then the start cap) and as the build panel lays it out. The owner's rules: nothing typed is silently
// ignored (built, LATER, or its own row); a typed thing brings its look and at most one obvious effect, said on its
// row; a made-up word never replaces the gun or its name and never adds an effect.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';
import type { ReadSpan } from '../../src/interpret/readback';

const read = (t: string) => interpret(t, undefined, {});
async function start(t: string) {
  const { result, held } = await capStartGun(t, await read(t), read);
  const panel = budgetPanel(result, t, null, result.recipe)!;
  const row = (w: string): ReadSpan | undefined => (result.readback ?? []).find((s) => s.text.toLowerCase() === w);
  const kinds = result.recipe.rules.map((r) => r.effect.kind);
  const shown = [...panel.items.map((i) => `${i.words} | ${i.said}`), ...panel.later, ...panel.notes.map((n) => n.said)];
  const notBuilt = panel.unknown.join(' · ').toUpperCase();
  return { result, held, panel, row, kinds, shown, notBuilt, r: result.recipe };
}

describe('1. a dropped phrase gets a NOT BUILT row; "never reloads" is built', () => {
  it('"crossbow of doom that never ever reloads": never reloads, said; doom is its look', async () => {
    const { r, shown, row } = await start('crossbow of doom that never ever reloads');
    expect(r.rules.some((x) => x.effect.kind === 'ammoRefill' && x.trigger === 'always')).toBe(true);
    expect(r.emitter.magazine).toBeGreaterThan(1);
    expect(shown.join(' ; ')).toMatch(/never ever reloads \| NEVER RELOADS/);
    expect(row('doom')!.became).toBe('DOOM LOOK');
  });

  it('no reload, infinite ammo and bottomless never weaken a gun: the magazine refills itself', async () => {
    for (const t of ['pistol with no reload', 'infinite ammo shotgun', 'bottomless revolver']) {
      const { r } = await start(t);
      expect(r.rules.some((x) => x.effect.kind === 'ammoRefill'), t).toBe(true);
      expect(r.emitter.magazine, t).toBeGreaterThanOrEqual(12);
    }
  });

  it('the long spoon prompt: "medieval siege" and "rainy Tuesdays" are on the NOT BUILT line', async () => {
    const { notBuilt } = await start('a wooden spoon that launches soup, I want it to feel like a medieval siege weapon used by tired grandmothers on rainy Tuesdays');
    expect(notBuilt).toMatch(/MEDIEVAL SIEGE/);
    expect(notBuilt).toMatch(/RAINY TUESDAYS|\+\d+ MORE/);
  });

  it('"a sniper with a laser": the laser is the look of its shots, said on its row', async () => {
    for (const t of ['sniper rifle with laser', 'sniper ryfle wth lazer']) {
      const { r, result } = await start(t);
      expect(r.projectile.shape, t).toBe('shard');
      const laser = (result.readback ?? []).find((s) => /^la[sz]er$/i.test(s.text))!;
      expect(laser.became, t).toBe('LASER-BOLT LOOK · LOOK ONLY');
    }
  });

  it('"silent" says what changed, and the gun is still a gun (no blob)', async () => {
    const { r, shown } = await start('silent pistol');
    expect(r.look.silent).toBe(1);
    expect(r.look.frame).toBe('pistol');
    expect(shown).toContain('SILENT · QUIET SHOT · NO MUZZLE BANG');
  });

  it('a known word that built nothing is NOT BUILT, not "already said"', async () => {
    const { notBuilt, row } = await start('sniper that never');
    expect(row('never')!.status).toBe('unknown');
    expect(notBuilt).toMatch(/NEVER/);
  });
});

describe('2. typos of joining words are filler; made-up words only tint the plain gun', () => {
  it('"sniper ryfle wth lazer": no "Wth Rifle", no guess', async () => {
    const { r, row, result } = await start('sniper ryfle wth lazer');
    expect(r.look.name).not.toMatch(/wth/i);
    expect(r.guess).toBeUndefined();
    expect(row('wth')?.status ?? 'filler').not.toBe('guess');
    expect((result.readback ?? []).some((s) => s.status === 'guess')).toBe(false);
  });

  it.each(['pistol wth fire', 'a shotgun tht shoots bees', 'rifle adn ice', 'shotgun an d fire', 'pistol whit fire', 'teh shotgun'])('"%s": the typo is filler', async (t) => {
    const { r, result } = await start(t);
    expect((result.readback ?? []).some((s) => s.status === 'guess'), t).toBe(false);
    expect(r.look.name, t).not.toMatch(/\b(?:wth|tht|adn|whit|teh)\b/i);
    expect(r.projectile.flight, t).toEqual(['straight']);
  });

  it('"xyzzy blorp": the plain gun, tinted, never renamed, no effect; each word said', async () => {
    const { r, shown, notBuilt } = await start('xyzzy blorp');
    expect(r.look.name).toBe('Gun');
    expect(r.emitter.kind).toBe('single');
    expect(r.rules).toEqual([]);
    expect(r.projectile.flight).toEqual(['straight']);
    expect(shown).toContain('XYZZY · MADE-UP · COLOUR ONLY');
    expect(notBuilt).toMatch(/BLORP/);
  });

  it('a made-up word beside a weapon keeps the weapon and its name', async () => {
    const { r } = await start('xyzzy shotgun');
    expect(r.look.name).toBe('Shotgun');
    expect(r.rules).toEqual([]);
    const look = await start('xyzzy look');
    expect(look.r.look.name).toBe('Gun');
    expect(look.r.projectile.shape).toBe('sphere');
    expect(look.notBuilt).not.toMatch(/LOOK/);
  });

  it('"fsh" is fish (a dropped letter), "mid-air" is not "mind"', async () => {
    expect((await start('pistol taht shoots fsh')).r.projectile.thing).toBe('fish');
    expect((await start('shockwave when I mid-air jump')).r.look.name).not.toMatch(/mind/i);
  });
});

describe('3. a thing brings only an obvious effect, named on its row', () => {
  it('"giant" is a size: a bigger gun and bigger shots, nothing else', async () => {
    for (const t of ['giant', 'a giant', 'giant gun']) {
      const { r, shown } = await start(t);
      expect(r.rules, t).toEqual([]);
      expect(r.projectile.thing, t).toBeUndefined();
      expect(r.look.scale ?? 1, t).toBeGreaterThan(1);
      expect(shown.join(' ; '), t).toMatch(/giant \| .*(?:GUN ×|BIGGER)/);
    }
  });

  it('a kitten or a cat marks nothing; a trombone makes no one dance', async () => {
    for (const t of ['kitten gun', 'a cat launcher', 'a pistol that shoots cats']) expect((await start(t)).kinds, t).not.toContain('mark');
    expect((await start('trombone')).kinds).not.toContain('stunDance');
  });

  it('a hammer\'s knock-back is said on its base row', async () => {
    expect((await start('a hammer')).shown.join(' ; ')).toMatch(/BASE · HAMMER · PUSH/);
  });

  it('a toaster burns, and its row says so with the time', async () => {
    const { kinds, shown } = await start('toaster');
    expect(kinds).toEqual(['burn']);
    expect(shown.join(' ; ')).toMatch(/BURN \d+(?:\.\d)? S/);
  });
});

describe('4. rows say the typed word and what it did', () => {
  it('"gold pistol": GOLD FINISH', async () => {
    expect((await start('gold pistol')).shown).toContain('GOLD · GOLD FINISH');
  });
  it('"7 barrels" keeps its whole capped row, said once', async () => {
    const { shown } = await start('7 barrels');
    expect(shown.join(' ; ')).toMatch(/7 BARRELS · ×3 NOW · ×7 LATER/);
    expect(shown.filter((x) => /×7 LATER/.test(x))).toHaveLength(1);
  });
});

describe('5. counts say the number typed', () => {
  it('"gatling gun with 10 barrels": named for 10, the cap said plainly', async () => {
    const { r, shown } = await start('gatling gun with 10 barrels');
    expect(r.look.name).toMatch(/^10-Barrel /);
    expect(r.look.name).not.toMatch(/Octo/);
    expect(shown.join(' ; ')).toMatch(/10 BARRELS · ×3 NOW · ×8 MAX LATER/);
  });
  it('"20 barrels" is a many-barrelled gun, not a launcher of wooden barrels', async () => {
    const { r, shown } = await start('20 barrels');
    expect(shown.join(' ; ')).toMatch(/20 BARRELS · ×3 NOW · ×8 MAX LATER/);
    expect(r.projectile.thing).toBeUndefined();
    expect(r.look.name).not.toMatch(/Launcher/);
    expect(r.look.barrels).toBe(8);
  });
});
