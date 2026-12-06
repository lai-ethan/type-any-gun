import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GuardPlate, R, UP, plateLook } from '../../../src/game/render/guardplate';
import { FOV } from '../../../src/game/render/scene';

describe('held guard plate placement', () => {
  it('raised, it sits left of centre, above the HUD text along the bottom left and off the crosshair', () => {
    for (const aspect of [16 / 9, 4 / 3]) {
      const cam = new THREE.PerspectiveCamera(FOV, aspect, 0.05, 100);
      cam.updateMatrixWorld(true);
      let lo = Infinity, hi = -Infinity, left = Infinity, right = -Infinity;
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 3;
        const p = new THREE.Vector3(UP.x + Math.cos(a) * R, UP.y + Math.sin(a) * R, UP.z).project(cam);
        lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); left = Math.min(left, p.x); right = Math.max(right, p.x);
      }
      // Screen fractions from the top / from the left.
      const bottom = (1 - lo) / 2, top = (1 - hi) / 2;
      expect(bottom, `aspect ${aspect}`).toBeLessThan(0.8); // the gun readback and health rows start lower
      expect(top).toBeGreaterThan(0.4);
      expect((right + 1) / 2).toBeLessThan(0.42); // clear of the crosshair
      expect((left + 1) / 2).toBeGreaterThan(0.1);
    }
  });
});

describe('guard 2 (reflect) is a mirror', () => {
  it('looks mirrored and shiny, unlike guard 1', () => {
    const a = plateLook(false), b = plateLook(true);
    expect(b.mirror).toBe(true);
    expect(a.mirror).toBe(false);
    expect(b.sheenRate).toBeGreaterThan(0);
    expect(b.face).not.toBe(a.face);
    expect(b.faceOpacity).toBeGreaterThan(a.faceOpacity);
  });

  it('the plate builds both ways without a DOM and puts a moving sheen on the mirror', () => {
    const p = new GuardPlate();
    p.setEnabled(true, '#ff0000', true);
    p.setState(true, 3, false);
    p.update(0.5);
    const face = p.node.children[0] as THREE.Mesh;
    const mat = face.material as THREE.MeshBasicMaterial;
    expect(mat.map).not.toBeNull();
    expect(mat.map!.offset.x).toBeGreaterThan(0);
    p.setEnabled(true, '#ff0000', false);
    expect(mat.map).toBeNull();
  });
});
