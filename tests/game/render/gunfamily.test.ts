import { describe, expect, it } from 'vitest';
import { BUILTIN_FAMILIES, gunFamily } from '../../../src/game/render/gunfamily';
import { familyNames, gunLayout, registerGunFamily } from '../../../src/game/render/gunparts';
import { familyStyle } from '../../../src/game/render/viewanim';
import { STARTER, type Emitter, type Look, type Recipe } from '../../../src/recipe/schema';

const look = (name: string, body: Look['body'] = 'pistol'): Look => ({ ...STARTER.look, name, body });
const em = (e: Partial<Emitter> = {}): Emitter => ({ ...STARTER.emitter, ...e });
const boom: Pick<Recipe, 'rules'> = { rules: [{ trigger: 'onHit', everyS: 0, effect: { kind: 'explode', power: 0.8, radius: 3, durationS: 0, count: 1 } }] };

describe('gun family', () => {
  it('follows the name over the body: a rocket launcher with a pistol body is a launcher', () => {
    expect(gunFamily(look('Splitting Rocket Launcher'), em({ rate: 1, kick: 0.8 }))).toBe('launcher');
    expect(gunFamily(look('Pocket Shotgun'), em({ kind: 'spread', count: 8, rate: 1.2 }))).toBe('shotgun');
    expect(gunFamily(look('Bullet Hose SMG'), em({ rate: 14 }))).toBe('smg');
    expect(gunFamily(look('Deadeye Sniper', 'long'), em({ rate: 0.7, kick: 0.9 }))).toBe('sniper');
  });

  it('follows what the gun does when the name says nothing', () => {
    expect(gunFamily(look(''), em({ rate: 1 }), boom)).toBe('launcher');
    expect(gunFamily(look(''), em({ kind: 'beam', rate: 20 }))).toBe('beam');
    expect(gunFamily(look(''), em({ kind: 'charge' }))).toBe('rail');
    expect(gunFamily(look(''), em({ kind: 'thrown' }))).toBe('thrown');
    expect(gunFamily(look(''), em({ kind: 'spread', count: 6, rate: 1 }))).toBe('shotgun');
    expect(gunFamily(look(''), em({ rate: 12 }))).toBe('smg');
    expect(gunFamily(look('', 'long'), em({ rate: 7 }))).toBe('rifle');
    expect(gunFamily(look(''), em({ rate: 0.8, kick: 0.9 }))).toBe('sniper');
    expect(gunFamily(look(''), em())).toBe('pistol');
  });

  it('a name cannot make a spread gun a pistol or a pistol a grenade', () => {
    expect(gunFamily(look('Scatter Pistol'), em({ kind: 'spread', count: 6, rate: 1 }))).toBe('shotgun');
    expect(gunFamily(look('Bomb Pistol'), em())).toBe('pistol');
    expect(gunFamily(look('Throwing Knives'), em({ kind: 'thrown' }))).toBe('blade');
  });

  it('a melee emitter (another engineer\'s) is a blade, and a new family registers by name', () => {
    expect(gunFamily(look(''), em({ kind: 'melee' as Emitter['kind'] }))).toBe('blade');
    registerGunFamily('test-lance', { layout: () => ({ parts: [], muzzle: [0, 0, -0.3], scale: 1 }), hold: { grip: [0, -0.08, 0.05], off: [0, -0.05, -0.2], offPose: 'cup' } }, 'test-poke');
    expect(gunFamily(look(''), em({ kind: 'test-poke' as Emitter['kind'] }))).toBe('test-lance');
    expect(familyNames()).toContain('test-lance');
  });

  it('every built-in family has its own model and a muzzle ahead of the grip', () => {
    const keys = new Set<string>();
    for (const f of BUILTIN_FAMILIES) {
      const l = gunLayout(look(''), em(), undefined, f);
      expect(l.parts.length, f).toBeGreaterThanOrEqual(4);
      expect(l.muzzle[2], f).toBeLessThan(0);
      keys.add(JSON.stringify(l.parts.map((p) => [p.shape, p.size, p.pos])));
    }
    expect(keys.size).toBe(BUILTIN_FAMILIES.length);
  });

  it('launchers and blades get their own animation style', () => {
    expect(familyStyle('launcher', em({ rate: 1 }), look(''))).toBe('launcher');
    expect(familyStyle('blade', em(), look(''))).toBe('blade');
    expect(familyStyle('smg', em({ rate: 4 }), look(''))).toBe('auto');
  });
});
