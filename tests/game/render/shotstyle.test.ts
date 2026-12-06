import { describe, expect, it } from 'vitest';
import { shotLook, shotLookOf } from '../../../src/game/render/shotstyle';
import { STARTER, type EffectKind, type Recipe } from '../../../src/recipe/schema';

type Over = { emitter?: Partial<Recipe['emitter']>; projectile?: Partial<Recipe['projectile']>; fx?: [EffectKind, number?][] };
function recipe(o: Over = {}): Recipe {
  return {
    ...STARTER,
    emitter: { ...STARTER.emitter, ...o.emitter },
    projectile: { ...STARTER.projectile, ...o.projectile },
    rules: (o.fx ?? []).map(([kind, radius]) => ({
      trigger: 'onHit' as const, everyS: 1, effect: { kind, power: 0.5, radius: radius ?? 3, durationS: 2, count: 1 },
    })),
  };
}

describe('shotLook', () => {
  it('tells bombs, nukes, meteors, rockets and mines apart', () => {
    expect(shotLook(recipe({ emitter: { kind: 'thrown' }, projectile: { size: 0.4, gravity: 1, speed: 22 }, fx: [['explode', 4]] })).style).toBe('bomb');
    expect(shotLook(recipe({ emitter: { kind: 'thrown' }, projectile: { size: 0.8, gravity: 1, speed: 18 }, fx: [['explode', 10]] })).style).toBe('nuke');
    expect(shotLook(recipe({ projectile: { size: 0.6, gravity: 0.6, speed: 30 }, fx: [['explode', 4], ['burn']] })).style).toBe('meteor');
    expect(shotLook(recipe({ projectile: { size: 0.35, speed: 45 }, fx: [['explode', 4]] })).style).toBe('rocket');
    expect(shotLook(recipe({ projectile: { size: 0.35, speed: 45, flight: ['homing'] }, fx: [['explode', 4]] })).style).toBe('rocket');
    expect(shotLook(recipe({ emitter: { kind: 'thrown' }, projectile: { gravity: 1, flight: ['sticky'] }, fx: [['explode', 4]] })).style).toBe('mine');
  });

  it('gives each shape and special shot its own look', () => {
    expect(shotLook(recipe({ projectile: { shape: 'disc' } })).style).toBe('blade');
    expect(shotLook(recipe({ projectile: { shape: 'shard' } })).style).toBe('crystal');
    expect(shotLook(recipe({ projectile: { shape: 'cube' } })).style).toBe('block');
    expect(shotLook(recipe({ projectile: { shape: 'glyph', glyph: '🐝' } })).style).toBe('glyph');
    expect(shotLook(recipe({ emitter: { kind: 'beam' } })).style).toBe('beam');
    expect(shotLook(recipe({ fx: [['pull', 5]] })).style).toBe('vortex');
    expect(shotLook(recipe({ fx: [['gravityFlip', 1.5]] })).style).toBe('bubble');
    expect(shotLook(recipe({ projectile: { flight: ['homing'] }, fx: [['shock']] })).style).toBe('drone');
    expect(shotLook(recipe()).style).toBe('plasma');
  });

  it('picks trails by what the shot does', () => {
    expect(shotLook(recipe({ projectile: { speed: 45 }, fx: [['explode']] })).trail).toBe('smoke');
    expect(shotLook(recipe({ fx: [['burn']] })).trail).toBe('fire');
    expect(shotLook(recipe({ fx: [['freeze']] })).trail).toBe('frost');
    expect(shotLook(recipe({ fx: [['shock']] })).trail).toBe('spark');
    expect(shotLook(recipe()).trail).toBe('none');
  });

  it('caches per recipe object', () => {
    const r = recipe({ projectile: { shape: 'disc' } });
    expect(shotLookOf(r)).toBe(shotLookOf(r));
  });
});
