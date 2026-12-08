// The round-10 judge's typing findings, each as the run reads a start gun (interpret, then the start cap) and as
// the build panel says it.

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
  return { result, held, panel, row, kinds, shown, r: result.recipe };
}

describe('1. the head noun wins; no word is dropped silently', () => {
  it('the wooden spoon launches soup; "rainy" and the siege weapon do not take the gun over', async () => {
    for (const t of ['a wooden spoon that launches soup, like a medieval siege weapon, but only on rainy Tuesdays',
      'a wooden spoon that launches soup, I want it to feel like a medieval siege weapon used by tired grandmothers on rainy Tuesdays']) {
      const { r, row, held, kinds } = await start(t);
      expect(r.look.name).not.toMatch(/rain/i);
      expect(r.projectile.thing).toBe('soup');
      expect(r.emitter.count).toBe(1);
      expect(held).toEqual([]);
      expect(kinds).toEqual([]);
      expect(row('wooden spoon')!.became).toMatch(/THE GUN ITSELF/);
      expect(row('rainy')!.became).toMatch(/^NOT BUILT/);
      expect(row('siege')!.became).toMatch(/^FLAVOUR/);
    }
  });

  it('"3 shotguns": the count is a gun in each hand, said on its row', async () => {
    const { r, row } = await start('3 shotguns');
    expect(r.emitter.hands).toBe(2);
    expect(row('3')!.status).toBe('applied');
    expect(row('3')!.became).toMatch(/TWIN GUN/);
  });

  it('"no recoil silent pistol": each word has a note on the panel', async () => {
    const { shown, r } = await start('no recoil silent pistol');
    expect(r.look.silent).toBe(1);
    expect(shown).toContain('NO RECOIL · STEADY');
    expect(shown).toContain('SILENT · QUIET SHOT · NO MUZZLE BANG');
  });

  it('"totally" and "giant" are not guesses; giant is a size', async () => {
    const a = await start('totally silent pistol');
    expect(a.row('totally')!.status).toBe('filler');
    expect(a.r.look.name).not.toMatch(/totally/i);
    expect(a.result.recipe.guess).toBeUndefined();
    const b = await start('giant shotgun');
    expect(b.row('giant')!.became).toMatch(/BIGGER/);
    expect(b.r.projectile.model).toBeUndefined();
    expect(b.shown.join(' ')).toMatch(/GIANT|BIGGER/);
  });
});

describe('3. each row names what its own word did', () => {
  it('glass is a look and shoots says what it fires (not CHICKEN SHOT)', async () => {
    const { row } = await start('red glass crossbow that shoots chickens');
    expect(row('glass')!.became).not.toMatch(/CHICKEN/);
    expect(row('shoots')!.became).toBe('SAYS WHAT IT FIRES');
    expect(row('chickens')!.became).toMatch(/^CHICKEN SHOT/);
  });

  it('lasers on a shotgun are laser-bolt shots, not a spawn', async () => {
    const { row, kinds } = await start('two shotguns taped together that shoot lasers and fire and ice and acid and also explode and teleport');
    expect(kinds).not.toContain('spawn');
    expect(row('lasers')!.became).toMatch(/LASER/);
    expect(row('taped')!.became).toMatch(/^FLAVOUR/);
  });

  it('lightning bolt says its shock first', async () => {
    const { row } = await start('lightning bolt rifle');
    expect(row('lightning bolt')!.became).toMatch(/^SHOCK/);
  });

  it('the boomerang saw blade: a saw blade that comes back, bounce held LATER, no poison anywhere', async () => {
    const { r, row, held, kinds, result } = await start('a boomerang saw blade that bounces off walls and comes back');
    expect(r.projectile.thing).toBe('saw blade');
    expect(r.projectile.flight).toContain('boomerang');
    expect(kinds).not.toContain('poison');
    expect(held.map((h) => h.say)).toEqual(['RICOCHET']);
    expect(row('off walls')!.became).toMatch(/LATER · (?:[A-Z ]+ · )?RICOCHET/);
    expect(row('saw blade')!.became).toMatch(/^SAW BLADE SHOT/);
    expect(row('boomerang')!.became).toMatch(/COMES BACK/);
    expect((result.readback ?? []).some((s) => /POISON/.test(s.became))).toBe(false);
  });
});

describe('4. numbers say what they are', () => {
  it('"a revolver with 6 shots" is a 6-round magazine, nothing held', async () => {
    const { r, held, row } = await start('a revolver with 6 shots');
    expect(r.emitter.magazine).toBe(6);
    expect(r.emitter.count).toBe(1);
    expect(held).toEqual([]);
    expect(row('6 shots')!.became).toBe('MAG 6');
    const p = await start('a pistol with 8 rounds');
    expect(p.r.emitter.magazine).toBe(8);
  });

  it('"7 barrels" is a gun with seven barrels, said "7 BARRELS · ×3 NOW · ×7 LATER"', async () => {
    const { r, row, shown, held } = await start('7 barrels');
    expect(r.look.barrels).toBe(7);
    expect(r.projectile.thing).toBeUndefined();
    expect(r.look.name).not.toMatch(/barrel launcher/i);
    expect(row('7 barrels')!.became).toBe('7 BARRELS · ×3 NOW · ×7 LATER');
    expect(shown.some((s) => /7 BARRELS · ×3 NOW · ×7 LATER/.test(s))).toBe(true);
    expect(held.map((h) => h.say)).toEqual(['×7 SHOTS']);
  });

  it('"a pistol that fires 3 at once" is three shots', async () => {
    const { r } = await start('a pistol that fires 3 at once');
    expect(r.emitter.count).toBe(3);
  });
});

describe('5. a material or an odd thing is its look', () => {
  it('gold pays no score, tacos do not shatter, homework does not burn', async () => {
    expect((await start('a pink gold shotgun')).kinds).toEqual([]);
    expect((await start('a minigun that shoots tacos')).kinds).toEqual([]);
    expect((await start('a gun that shoots tacos')).kinds).toEqual([]);
    expect((await start('my homework')).kinds).toEqual([]);
  });

  it('"never misses" is said plainly as aim assist (and no spread), not homing', async () => {
    const { r, row } = await start('gold sniper that never misses and is totally silent');
    expect(r.projectile.flight).not.toContain('homing');
    expect(r.look.name).not.toMatch(/homing/i);
    expect(r.emitter.spreadDeg).toBe(0);
    expect(row('never misses')!.became).toMatch(/AIM ASSIST/);
  });

  it('a black hole gun shoots black holes (cats held with the explosion they come from)', async () => {
    const { r, held } = await start('a gun that shoots tiny black holes that pull enemies in, then explode into cats, while being invisible and on fire and electric and also homing');
    expect(r.projectile.thing).toBe('black hole');
    expect(held.find((h) => h.say === 'EXPLODES')!.text).toMatch(/cats/);
  });
});
