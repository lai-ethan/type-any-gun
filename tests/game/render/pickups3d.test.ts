import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PICKUP_KINDS } from '../../../src/sim/world';
import { BuffAuras, PICKUP_MODELS, PickupLayer, pickupModelFor, registerPickupModel } from '../../../src/game/render/pickups3d';
import { FALLBACK_MODEL, MAX_PARTS, MODEL_RADIUS, modelExtent } from '../../../src/game/render/shotmodels';
import { modelGeometries } from '../../../src/game/render/shotmesh';

describe('pickup models', () => {
  it('models every sim pickup kind inside the unit sphere', () => {
    for (const k of PICKUP_KINDS) {
      const m = PICKUP_MODELS[k];
      expect(m, k).toBeDefined();
      expect(pickupModelFor(k)).toBe(m);
      expect(m!.parts.length, k).toBeLessThanOrEqual(MAX_PARTS);
      expect(modelExtent(m!), k).toBeLessThanOrEqual(MODEL_RADIUS + 1e-6);
      const g = modelGeometries(m!);
      expect(g.lit ?? g.glow, k).not.toBeNull();
    }
  });

  it('falls back to the gem for unknown kinds and takes new ones by key', () => {
    expect(pickupModelFor('mystery')).toBe(FALLBACK_MODEL);
    const m = { motion: 'spin' as const, parts: [{ s: 'box' as const, w: 1, h: 1, d: 1, c: '#ffffff' }] };
    registerPickupModel('Jetpack', m);
    expect(pickupModelFor('jetpack')).toBe(m);
  });

  it('draws drops without growing past its cap, and auras switch on and off', () => {
    const scene = new THREE.Scene();
    const layer = new PickupLayer(scene, 4);
    const drops = Array.from({ length: 10 }, (_, i) => ({ id: i, kind: 'pip', pos: [i, 0, 0], ageS: 0 }));
    layer.sync(drops, 1 / 60);
    const meshes = scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    for (const mesh of meshes) expect(mesh.count).toBeLessThanOrEqual(4);
    layer.sync([], 1 / 60);
    for (const mesh of meshes) expect(mesh.visible).toBe(false);
    const cam = new THREE.PerspectiveCamera();
    const auras = new BuffAuras(scene, cam);
    const muzzle = new THREE.Object3D();
    auras.update(1 / 60, { speed: 1, shield: 1, damage: 1 }, new THREE.Vector3(), muzzle);
    const vis = scene.children.filter((o) => o.visible && !(o as THREE.InstancedMesh).isInstancedMesh).length;
    expect(vis).toBeGreaterThanOrEqual(2);
    auras.update(1 / 60, { speed: 0, shield: 0, damage: 0 }, new THREE.Vector3(), muzzle);
    expect(scene.children.filter((o) => o.visible && !(o as THREE.InstancedMesh).isInstancedMesh).length).toBe(0);
  });
});
