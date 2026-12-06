import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TrapLayer, buildTrapModel, hasTrapModel, registerTrapModel, trapKindOf } from '../../../src/game/render/traps3d';
import { gunFamily } from '../../../src/game/render/gunfamily';
import '../../../src/game/render/holdfamilies';
import { biteClip, buttClip, kickClip } from '../../../src/game/render/gunview';

describe('trap models', () => {
  it('every built-in kind and an unknown kind build a visible model', () => {
    for (const k of ['bear', 'mine', 'spike', 'glue', 'net', 'peel', 'tripwire', 'whatever']) {
      const o = buildTrapModel(k, '#ff8800');
      const box = new THREE.Box3().setFromObject(o);
      expect(box.isEmpty()).toBe(false);
      expect(box.max.y).toBeGreaterThan(0.01);
    }
  });
  it('registerTrapModel takes a builder, a descriptor or a model string, keyed by kind', () => {
    registerTrapModel('test-fn', () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    registerTrapModel('test-desc', { shape: 'ring', material: 'metal', colours: ['#888888'] });
    registerTrapModel('test-str', 'ring.metal.sh.-.8a9098.5a6068');
    for (const k of ['test-fn', 'test-desc', 'test-str']) {
      expect(hasTrapModel(k)).toBe(true);
      expect(new THREE.Box3().setFromObject(buildTrapModel(k)).isEmpty()).toBe(false);
    }
  });
  it('the layer keeps a trap object while it lies there and drops it when gone', () => {
    const scene = new THREE.Scene();
    const layer = new TrapLayer(scene);
    layer.sync([{ id: 1, kind: 'bear', pos: [1, 0, 2] }, { id: 2, kind: 'mine', pos: [0, 0, 0] }], 1 / 60);
    const first = layer.root.children[0];
    layer.sync([{ id: 1, kind: 'bear', pos: [1, 0, 2] }], 1 / 60);
    expect(layer.root.children.length).toBe(1);
    expect(layer.root.children[0]).toBe(first);
  });
});

describe('body holds and clips', () => {
  const melee = { kind: 'melee', rate: 1, kick: 0.5, count: 1 } as const;
  it('a headbutt is a head; traps and mines are a trap hold', () => {
    expect(gunFamily({ name: 'The Headbutt', body: 'fist', hold: 'none' }, melee)).toBe('head');
    expect(gunFamily({ name: 'Bear Trap', body: 'pistol' }, { kind: 'thrown', rate: 1, kick: 0.5, count: 1 })).toBe('trap');
    expect(gunFamily({ name: 'Minelayer', body: 'pistol' }, { kind: 'thrown', rate: 1, kick: 0.5, count: 1 })).toBe('trap');
  });
  it('a bite snaps shut and opens again; a kick and a headbutt go out and come home', () => {
    expect(biteClip(0)).toBe(0);
    expect(biteClip(0.08)).toBe(1);
    expect(biteClip(0.3)).toBe(0);
    expect(kickClip(0.12)[0]).toBeGreaterThan(0.15);
    expect(kickClip(0.02)[0]).toBeLessThan(0);
    expect(kickClip(0.5)).toEqual([0, 0, 0]);
    expect(buttClip(0.18)[0]).toBeGreaterThan(0.1);
    expect(buttClip(0.05)[1]).toBeGreaterThan(0);
    expect(buttClip(0.5)).toEqual([0, 0]);
  });
});

describe('laid traps (sim/traps.ts) drawn', () => {
  it('a typed trap picks its kind; anything else is a bear trap', () => {
    expect(trapKindOf('landmine Landmine Layer')).toBe('mine');
    expect(trapKindOf('caltrops')).toBe('spike');
    expect(trapKindOf('banana peel')).toBe('peel');
    expect(trapKindOf('tripwire')).toBe('tripwire');
    expect(trapKindOf('glue trap')).toBe('glue');
    expect(trapKindOf('snare')).toBe('net');
    expect(trapKindOf('bear trap Bear Launcher')).toBe('bear');
    expect(trapKindOf('')).toBe('bear');
  });
  it('a trap shows its reach as a floor ring: faint until armed, brighter once armed, gone with the trap', () => {
    const scene = new THREE.Scene();
    const layer = new TrapLayer(scene);
    const t = { id: 3, kind: 'mine', pos: [1, 0, 2] as const, radius: 0.45, ring: 2.2, armed: false, color: '#ff8800' };
    layer.sync([t], 1 / 60);
    const ring = layer.root.getObjectByName('trap-ring') as THREE.Mesh;
    expect(ring).toBeTruthy();
    expect(ring.scale.x).toBeCloseTo(2.2);
    const faint = (ring.material as THREE.MeshBasicMaterial).opacity;
    layer.sync([{ ...t, armed: true }], 1 / 60);
    expect((ring.material as THREE.MeshBasicMaterial).opacity).toBeGreaterThan(faint);
    layer.sync([], 1 / 60);
    expect(layer.root.getObjectByName('trap-ring')).toBeUndefined();
    expect(layer.root.children.length).toBe(0);
  });
});
