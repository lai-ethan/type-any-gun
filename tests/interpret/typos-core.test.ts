// Weapon and effect words as players misspell them (round 13): each misspelt prompt builds the same base weapon
// (frame and class), the same effects and the same flights as its right spelling, the start cap included; an
// effect's row never says "LOOK"; a word no one knows never reads as built.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import type { Recipe } from '../../src/recipe/schema';

const read = (t: string) => interpret(t, undefined, {});
const start = async (t: string) => (await capStartGun(t, await read(t), read)).result;
const built = (r: Recipe) => ({
  frame: r.look.frame ?? null, cls: r.cls ?? null, kind: r.emitter.kind,
  effects: [...new Set(r.rules.map((x) => x.effect.kind))].sort(), flights: [...r.projectile.flight].sort(),
});

const PAIRS: readonly (readonly [string, string])[] = [
  ['pistle that frezes', 'pistol that freezes'],
  ['pistle with ice bulets', 'pistol with ice bullets'],
  ['lazer gun that bonces', 'laser gun that bounces'],
  ['shotgn that shots fir', 'shotgun that shoots fire'],
  ['shotgn', 'shotgun'],
  ['riffle', 'rifle'],
  ['snipr', 'sniper'],
  ['pistle', 'pistol'],
  ['explods pistol', 'explodes pistol'],
  ['poisen pistol', 'poison pistol'],
  ['lightnin rifle', 'lightning rifle'],
  ['homeing pistol', 'homing pistol'],
  ['peircing sniper', 'piercing sniper'],
  ['richochet pistol', 'ricochet pistol'],
  ['flamethrwer', 'flamethrower'],
  ['crosbow', 'crossbow'],
  ['revolvr', 'revolver'],
  ['canon', 'cannon'],
  ['granade launcher', 'grenade launcher'],
  ['misile launcher', 'missile launcher'],
  ['lazer', 'laser'],
  ['plazma rifle', 'plasma rifle'],
  ['rokcet launcher', 'rocket launcher'],
  ['minigan', 'minigun'],
  ['bazoka', 'bazooka'],
  ['railgn', 'railgun'],
  ['frezing shotgun', 'freezing shotgun'],
  ['burnin pistol', 'burning pistol'],
  ['electrik rifle', 'electric rifle'],
  ['bouncey grenade launcher', 'bouncy grenade launcher'],
  ['explosiv shotgun', 'explosive shotgun'],
  ['a revolvr that frezes', 'a revolver that freezes'],
  ['sniper that peirces', 'sniper that pierces'],
  ['shotgun that explods', 'shotgun that explodes'],
  ['rifle that bonces', 'rifle that bounces'],
  ['crosbow with poisen bolts', 'crossbow with poison bolts'],
  ['homeing misiles', 'homing missiles'],
  ['harpon gun', 'harpoon gun'],
];

describe('a misspelt weapon or effect builds what its right spelling builds', () => {
  for (const [typo, right] of PAIRS) {
    it(`"${typo}" = "${right}"`, async () => {
      const a = await start(typo);
      const b = await start(right);
      expect(built(a.recipe)).toEqual(built(b.recipe));
      // An effect's row says the effect, never "LOOK" ("FREZES · FREEZE 2 S", not "FREEZES LOOK · FREEZE").
      for (const x of a.readback ?? []) if (/FREEZE|BURN|POISON|EXPLODE|SHOCK|BOUNC|PIERC|HOMING|RICOCHET/.test(x.became)) expect(x.became).not.toMatch(/\bLOOK\b/);
    }, 30_000);
  }

  it('the judge\'s five, by name and base row', async () => {
    const r = await start('pistle that frezes');
    expect(r.recipe.look.name).toBe('Freezing Pistol');
    expect(r.readback!.some((x) => /^BASE GUN · PISTOL$/.test(x.became))).toBe(true);
    expect((await start('lazer gun that bonces')).recipe.projectile.flight).toContain('bouncing');
    expect((await start('shotgn that shots fir')).recipe.rules.map((x) => x.effect.kind)).toContain('burn');
    const lmg = (await start('belt fed lmg that never stops')).recipe;
    expect(lmg.emitter.magazine).toBe(200);
  }, 60_000);

  it('a word no one knows never reads as "<WORD> LOOK"', async () => {
    for (const t of ['zorbly pistol', 'glorp', 'pistle that frezes', 'blorptastic shotgun']) {
      for (const x of (await read(t)).readback ?? []) expect(x.became, `${t}: ${x.text}`).not.toBe(`${x.text.toUpperCase()} LOOK`);
    }
  }, 30_000);
});
