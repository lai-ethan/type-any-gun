// The start gun's cap: one powerful typed idea beyond the weapon, the rest said "LATER · …" and remembered;
// and the one table that says which ideas are powerful.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun, powerfulUnitsOf } from '../../src/interpret/startcap';
import {
  EFFECT_WEIGHT, EMITTER_EXTRA_NONE, EMITTER_EXTRA_WEIGHT, FLIGHT_WEIGHT, powerfulUnit, startShotCap, type EmitterExtra,
} from '../../src/interpret/powerful';
import { EFFECT_KINDS, FLIGHT_KINDS } from '../../src/recipe/schema';

const read = (t: string) => interpret(t, undefined, {});
async function start(text: string) {
  return capStartGun(text, await read(text), read);
}
const rows = (r: Awaited<ReturnType<typeof read>>) => (r.readback ?? []).map((s) => s.became.toUpperCase());

describe('powerful or free: one table', () => {
  it('classes every effect kind, every flight and every emitter extra', () => {
    for (const k of EFFECT_KINDS) expect(EFFECT_WEIGHT[k], k).toMatch(/^(powerful|free)$/);
    for (const f of FLIGHT_KINDS) expect(FLIGHT_WEIGHT[f], f).toMatch(/^(powerful|free)$/);
    const extras: EmitterExtra[] = ['desperation', 'aimAssist', 'zoom', 'hands', 'critBonus', 'rear', 'ring', 'lunge', 'trap', 'guard', 'reach', 'bayonet'];
    for (const x of extras) {
      expect(EMITTER_EXTRA_WEIGHT[x], x).toMatch(/^(powerful|free)$/);
      expect(x in EMITTER_EXTRA_NONE, x).toBe(true);
    }
    expect(Object.keys(EMITTER_EXTRA_WEIGHT).sort()).toEqual([...extras].sort());
  });

  it('says the ones the owner named are powerful and looks are free', () => {
    for (const u of ['flight:homing', 'flight:bouncing', 'flight:piercing', 'split', 'flight:orbiting', 'explode', 'freeze', 'burn',
      'poison', 'blink', 'leech', 'summonPet', 'shield']) expect(powerfulUnit(u), u).toBe(true);
    for (const u of ['flight:straight', 'confetti', 'scoreMult']) expect(powerfulUnit(u), u).toBe(false);
    expect(EMITTER_EXTRA_WEIGHT.guard).toBe('powerful');
    expect(EMITTER_EXTRA_WEIGHT.zoom).toBe('free');
  });

  it('caps a start multi-shot at ×3 for a one-shot gun', () => {
    expect(startShotCap(1)).toBe(3);
    expect(startShotCap(8)).toBe(12);
  });
});

describe('the start gun keeps one powerful idea', () => {
  it('keeps the first and holds the rest back in typed order, each on a LATER row', async () => {
    const { result, held } = await start('pistol that fires 5 shots with homing and freezing');
    expect(result.recipe.emitter.count).toBeLessThanOrEqual(3);
    expect(powerfulUnitsOf(result.recipe)).not.toContain('flight:homing');
    expect(powerfulUnitsOf(result.recipe)).not.toContain('freeze');
    expect(held.map((h) => h.say)).toEqual(['×5 SHOTS', 'HOMING', 'FREEZE']);
    const said = rows(result);
    expect(said.some((s) => /×\d+ LATER/.test(s))).toBe(true);
    expect(said).toContain('LATER · HOMING');
    expect(said).toContain('LATER · FREEZE');
  });

  it('holds a second effect back', async () => {
    const { result, held } = await start('freezing bouncy minigun');
    expect(powerfulUnitsOf(result.recipe)).toContain('freeze');
    expect(held.map((h) => h.say)).toEqual(['BOUNCES']);
    expect(rows(result)).toContain('LATER · BOUNCES');
  });

  it('leaves a gun with one idea alone', async () => {
    for (const t of ['pistol', 'pump shotgun', 'pistol with a shield', 'railgun that burns', 'bee gun that explodes']) {
      const r = await read(t);
      const { result, held } = await start(t);
      expect(held, t).toEqual([]);
      expect(result.recipe).toEqual(r.recipe);
    }
  });

  it('counts typed teleport as one idea (blink on dash)', async () => {
    const { held } = await start('burning teleport gun');
    expect(held.map((h) => h.say)).toEqual(['BLINK']);
  });
});
