import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { R, UP } from '../../../src/game/render/guardplate';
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
