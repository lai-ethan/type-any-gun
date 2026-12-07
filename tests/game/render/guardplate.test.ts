import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GuardPlate, R, crackPaths, plateCorners, plateLook } from '../../../src/game/render/guardplate';
import { GUARD_HITS } from '../../../src/sim/guard';
import { FOV } from '../../../src/game/render/scene';

describe('held guard plate placement', () => {
  it('raised, it sits across the lower middle: under the crosshair, clear of the health and ammo corners', () => {
    for (const aspect of [16 / 9, 4 / 3]) {
      const cam = new THREE.PerspectiveCamera(FOV, aspect, 0.05, 100);
      cam.updateMatrixWorld(true);
      let lo = Infinity, hi = -Infinity, left = Infinity, right = -Infinity;
      for (const c of plateCorners()) {
        const p = c.clone().project(cam);
        lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); left = Math.min(left, p.x); right = Math.max(right, p.x);
      }
      // Screen fractions from the top / from the left.
      const bottom = (1 - lo) / 2, top = (1 - hi) / 2;
      expect(top, `aspect ${aspect}`).toBeGreaterThan(0.58); // the line of fire stays clear: it sits well under the crosshair
      expect(bottom).toBeLessThan(0.97);
      expect((left + 1) / 2).toBeLessThan(0.45); // it spans the middle
      expect((right + 1) / 2).toBeGreaterThan(0.55);
      expect((left + 1) / 2).toBeGreaterThan(0.2); // clear of the health pips (bottom left) and the ammo (bottom right)
      expect((right + 1) / 2).toBeLessThan(0.8);
    }
  });
});

describe('the plate shows what it has left', () => {
  it('each block taken leaves a crack; a break shows the re-arm bar until it is back', () => {
    const p = new GuardPlate();
    p.setEnabled(true, '#7fd8ff', false);
    p.setState(true, GUARD_HITS, false);
    p.update(0.1);
    expect(p.cracksShown).toBe(0);
    expect(p.rearmShown).toBe(false);
    p.setState(true, GUARD_HITS - 2, false);
    p.update(0.1);
    expect(p.cracksShown).toBe(2);
    p.setState(true, 0, true, 0.2);
    p.update(0.1);
    expect(p.rearmShown).toBe(true);
    p.setState(true, GUARD_HITS, false);
    p.update(0.1);
    expect(p.rearmShown).toBe(false);
    expect(p.cracksShown).toBe(0);
  });

  it('the cracks stay inside the face', () => {
    for (const path of crackPaths()) for (const [x, y] of path) expect(Math.hypot(x, y)).toBeLessThan(R);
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
    const face = p.node.children[0]!.children[0] as THREE.Mesh;
    const mat = face.material as THREE.MeshBasicMaterial;
    expect(mat.map).not.toBeNull();
    expect(mat.map!.offset.x).toBeGreaterThan(0);
    p.setEnabled(true, '#ff0000', false);
    expect(mat.map).toBeNull();
  });
});
