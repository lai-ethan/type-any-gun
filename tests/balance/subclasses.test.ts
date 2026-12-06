// Named gun classes come out of calibration feeling distinct: a revolver holds six, a bolt action
// cycles one heavy round, a double barrel fires two and reloads long, an assault rifle is full auto,
// a blade is one strong slash. Built by hand (the reading of the words is the interpreter's job).

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Emitter, type Recipe } from '../../src/recipe/schema';
import { calibrate } from '../../src/balance/range';
import { pullRate } from '../../src/balance/budget';
import { boundsFor, subclassOf } from '../../src/balance/classes';

function gun(name: string, cls: string | undefined, e: Partial<Emitter>, damage = 10): Recipe {
  return normalize({
    ...STARTER, ...(cls ? { cls } : {}),
    look: { ...STARTER.look, name },
    emitter: { ...STARTER.emitter, ...e },
    projectile: { ...STARTER.projectile, damage },
  });
}

// What a too-generic reading gives each (the shapes the matcher produced when this was written).
const RIFLE = { kind: 'burst', count: 3, magazine: 30, rate: 2.5, reloadS: 1.6, spreadDeg: 2 } as const;
const SHOTGUN = { kind: 'spread', count: 8, magazine: 6, rate: 1.2, reloadS: 1.8, spreadDeg: 16 } as const;
const PISTOL = { kind: 'single', count: 1, magazine: 12, rate: 4, reloadS: 1.2 } as const;

const perPull = (r: Recipe) => r.projectile.damage * r.emitter.count;

describe('named sub-classes', () => {
  const budget = 100;
  const pistol = calibrate(gun('Pistol', 'pistol', PISTOL), budget);

  it('a revolver holds six and hits harder per shot than a pistol', () => {
    const r = calibrate(gun('Revolver', 'pistol', PISTOL), budget);
    expect(subclassOf(r)?.id).toBe('revolver');
    expect(r.emitter.magazine).toBe(6);
    expect(perPull(r)).toBeGreaterThan(perPull(pistol) * 1.4);
  });

  it('a bolt action fires one heavy round a pull, about a second apart, from a small magazine', () => {
    const r = calibrate(gun('Bolt Action Rifle', 'rifle', RIFLE), budget);
    expect(r.emitter.count).toBe(1);
    expect(r.emitter.magazine).toBeLessThanOrEqual(6);
    expect(1 / r.emitter.rate).toBeGreaterThanOrEqual(1);
    expect(r.projectile.damage).toBeGreaterThanOrEqual(60);
  });

  it('a double barrel fires two shells and pays a long reload; each blast is far stronger than a pump shotgun\'s', () => {
    const pump = calibrate(gun('Shotgun', 'shotgun', SHOTGUN), budget);
    const r = calibrate(gun('Double Barrel', 'shotgun', SHOTGUN), budget);
    expect(r.emitter.magazine).toBe(2);
    expect(r.emitter.reloadS).toBeGreaterThanOrEqual(2.2);
    expect(perPull(r)).toBeGreaterThan(perPull(pump) * 1.2);
  });

  it('an assault rifle is full auto: one round a pull, eight or more a second', () => {
    const r = calibrate(gun('Assault Rifle', 'rifle', RIFLE), budget);
    expect(r.emitter.count).toBe(1);
    expect(r.emitter.rate).toBeGreaterThanOrEqual(8);
    expect(r.emitter.magazine).toBeGreaterThanOrEqual(25);
  });

  it('the classes stay distinct in pace: pulls a second differ by class', () => {
    const rate = (n: string, c: string, e: Partial<Emitter>) => pullRate(calibrate(gun(n, c, e), budget).emitter);
    const bolt = rate('Bolt Action Rifle', 'rifle', RIFLE);
    const db = rate('Double Barrel', 'shotgun', SHOTGUN);
    const rev = rate('Revolver', 'pistol', PISTOL);
    const ar = rate('Assault Rifle', 'rifle', RIFLE);
    expect(bolt).toBeLessThan(rev);
    expect(db).toBeLessThan(rev);
    expect(rev).toBeLessThan(ar);
    expect(ar).toBeGreaterThan(5);
  });

  it('a blade is one strong slash: under two swings a second, each swing at least a basic enemy\'s 40 hp', () => {
    const r = calibrate(gun('Katana', undefined, { kind: 'melee', count: 5, rate: 2.5, spreadDeg: 60 }, 22), budget);
    expect(r.emitter.rate).toBeLessThanOrEqual(1.6);
    expect(perPull(r)).toBeGreaterThanOrEqual(40);
  });

  it('a gun without a named sub-class is bounded as before', () => {
    expect(subclassOf(gun('Pistol', 'pistol', PISTOL))).toBeNull();
    expect(boundsFor(gun('Pistol', 'pistol', PISTOL)).magazine).toEqual([6, 30]);
    // A sub-class needs a matching emitter: a "sword" that shoots is not a blade.
    expect(subclassOf(gun('Sword Gun', 'pistol', PISTOL))).toBeNull();
  });
});
