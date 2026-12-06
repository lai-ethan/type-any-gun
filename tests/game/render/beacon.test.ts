// Beacons: pooled columns of light over world points; a frame shows exactly the
// ones added, taller than any wall, and never allocates new meshes.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BEACON_HEIGHT_M, BEACON_SLOTS, BeaconLayer } from '../../../src/game/render/beacon';
import { WALL_HEIGHT } from '../../../src/game/rooms';

describe('BeaconLayer', () => {
  it('shows the beacons added this frame and hides the rest, from a fixed pool', () => {
    const scene = new THREE.Scene();
    const layer = new BeaconLayer(scene);
    const groups = scene.children.length;
    expect(groups).toBe(BEACON_SLOTS);
    const visible = () => scene.children.filter((c) => c.visible);

    layer.begin();
    layer.add([3, 0, -4], 0x6ad8ff, 2.5, false);
    layer.add([-6, 1, 2], 0x5aff9a);
    layer.end(1 / 60);
    expect(visible()).toHaveLength(2);
    expect(visible()[0]!.position.toArray()).toEqual([3, 0, -4]);

    layer.begin();
    layer.add([0, 0, 0], 0xffffff, 2, true);
    layer.end(1 / 60);
    expect(visible()).toHaveLength(1);

    layer.begin();
    for (let i = 0; i < BEACON_SLOTS + 3; i++) layer.add([i, 0, 0], 0xffffff);
    layer.end(1 / 60);
    expect(visible()).toHaveLength(BEACON_SLOTS);
    expect(scene.children.length).toBe(groups);

    layer.begin();
    layer.end(1 / 60);
    expect(visible()).toHaveLength(0);
  });

  it('stands taller than the arena walls and draws without writing depth', () => {
    expect(BEACON_HEIGHT_M).toBeGreaterThan(WALL_HEIGHT * 2);
    const scene = new THREE.Scene();
    new BeaconLayer(scene);
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.MeshBasicMaterial;
        expect(m.depthWrite).toBe(false);
        expect(m.blending).toBe(THREE.AdditiveBlending);
      }
    });
  });
});
