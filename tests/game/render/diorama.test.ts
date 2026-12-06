// The node scenes (Cache, Rest, Workshop): a small dressed diorama behind each screen, built
// once on first use and reused (pooled), far below the arena, adding no lights, and framed by
// a camera pose that looks at it.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DIORAMA_KINDS, DIORAMA_Y, Dioramas } from '../../../src/game/render/diorama';

function meshes(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; });
  return n;
}

describe('node dioramas', () => {
  it('each kind is built once, then reused; only the shown one is visible', () => {
    const scene = new THREE.Scene();
    const d = new Dioramas(scene);
    const first = new Map<string, THREE.Object3D>();
    for (const k of DIORAMA_KINDS) {
      d.show(k);
      const g = d.groupOf(k)!;
      expect(g).toBeTruthy();
      expect(meshes(g)).toBeGreaterThan(4);
      first.set(k, g);
      for (const o of DIORAMA_KINDS) if (d.groupOf(o)) expect(d.groupOf(o)!.visible).toBe(o === k);
    }
    for (const k of DIORAMA_KINDS) { d.show(k); expect(d.groupOf(k)).toBe(first.get(k)); }
    d.show(null);
    for (const k of DIORAMA_KINDS) expect(d.groupOf(k)!.visible).toBe(false);
  });

  it('adds no lights (the scene keeps its fixed light count)', () => {
    const scene = new THREE.Scene();
    const d = new Dioramas(scene);
    for (const k of DIORAMA_KINDS) d.show(k);
    let lights = 0;
    scene.traverse((c) => { if ((c as THREE.Light).isLight) lights++; });
    expect(lights).toBe(0);
  });

  it('the camera pose sits above the floor, far below the arena, and looks at the scene', () => {
    const d = new Dioramas(new THREE.Scene());
    for (const k of DIORAMA_KINDS) {
      d.show(k);
      for (const t of [0, 3, 20]) {
        d.animate(t === 0 ? 0 : 1 / 60);
        const p = d.pose(k, t);
        expect(p.every(Number.isFinite)).toBe(true);
        expect(p[1]).toBeLessThan(DIORAMA_Y + 6);
        expect(p[1]).toBeGreaterThan(DIORAMA_Y + 0.5);
        // The view direction (yaw, pitch as the game's camera reads them) points at the centre within 35 degrees.
        const c = d.centreOf(k);
        const dir = new THREE.Vector3(-Math.sin(p[3]) * Math.cos(p[4]), Math.sin(p[4]), -Math.cos(p[3]) * Math.cos(p[4]));
        const to = new THREE.Vector3(c.x - p[0], c.y - p[1], c.z - p[2]).normalize();
        expect(dir.angleTo(to)).toBeLessThan((35 * Math.PI) / 180);
      }
    }
  });
});
