import { describe, expect, it } from 'vitest';
import { FRAME_FAMILIES, OBJECT_GUNS, objectGunModel, paintModel } from '../../../src/game/render/gunframes';
import { gunFamily } from '../../../src/game/render/gunfamily';
import { gunLayout } from '../../../src/game/render/gunparts';
import { gunTheme, themeLayout } from '../../../src/game/render/guntheme';
import { familyDef } from '../../../src/game/render/gunparts';
import { FRAME_KINDS, STARTER, type Look } from '../../../src/recipe/schema';

const look = (x: Partial<Look>): Look => ({ ...STARTER.look, name: 'Gun', ...x });
const glowRings = (l: { parts: { shape: string; paint: string }[] }) => l.parts.filter((p) => p.shape === 'ring' && p.paint === 'glow').length;

describe('the held gun is built from what was typed', () => {
  it('every frame the reader can name has its own family', () => {
    for (const frame of FRAME_KINDS) {
      const f = gunFamily(look({ frame }), STARTER.emitter);
      if (frame !== 'pistol' && frame !== 'rifle' && frame !== 'smg' && frame !== 'sniper' && frame !== 'launcher') expect(f, frame).not.toBe('pistol');
    }
    expect(gunFamily(look({ frame: 'revolver' }), STARTER.emitter)).toBe('revolver');
    expect(gunFamily(look({ frame: 'double' }), STARTER.emitter)).toBe('double');
    expect(gunFamily(look({ frame: 'bow' }), STARTER.emitter)).toBe('bow');
  });

  it('a thing-gun is drawn as that thing', () => {
    for (const noun of Object.keys(OBJECT_GUNS)) {
      expect(gunFamily(look({ object: noun }), STARTER.emitter), noun).toBe('objectgun');
      expect(objectGunModel(noun), noun).not.toBeNull();
    }
  });

  it('typed barrels are countable: one glowing bore each', () => {
    for (const n of [2, 3, 4, 5, 8]) {
      const l = gunLayout(look({ barrels: n }), STARTER.emitter, undefined, 'pistol');
      expect(glowRings(l), `${n} barrels`).toBeGreaterThanOrEqual(n);
      expect(glowRings(gunLayout(look({ barrels: n }), STARTER.emitter, undefined, 'double')), `double ${n}`).toBe(n);
    }
  });

  it('attachments add parts, and a silencer moves the muzzle forward', () => {
    const plain = gunLayout(look({}), STARTER.emitter, undefined, 'rifle');
    for (const a of ['scope', 'drum', 'bayonet', 'laser', 'silencer'] as const) {
      const l = gunLayout(look({ attach: [a] }), STARTER.emitter, undefined, 'rifle');
      expect(l.parts.length, a).toBeGreaterThan(plain.parts.length);
    }
    expect(gunLayout(look({ attach: ['silencer'] }), STARTER.emitter, undefined, 'rifle').muzzle[2]).toBeLessThan(plain.muzzle[2]);
  });

  it('a named frame keeps its silhouette under a payload theme (no shell, no stretch)', () => {
    for (const family of FRAME_FAMILIES) {
      const lk = look({ name: 'Bee Gun', frame: 'pump' });
      const r = { look: lk, emitter: STARTER.emitter, typed: 'bee gun' };
      const raw = gunLayout(lk, STARTER.emitter, undefined, family);
      const themed = themeLayout(raw, family, familyDef(family).hold.grip, gunTheme(r));
      for (let i = 0; i < raw.parts.length; i++) expect(themed.parts[i]!.size, family).toEqual(raw.parts[i]!.size);
    }
  });

  it('a typed colour repaints a thing-gun model', () => {
    const duck = objectGunModel('duck')!;
    const purple = paintModel(duck, '#8040d0', true, 'duck-test');
    expect(purple.parts.some((p) => p.c === '#8040d0')).toBe(true);
  });
});
