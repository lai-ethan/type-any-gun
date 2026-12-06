import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HURT_CUE_RAD, HURT_CUE_S, HurtCue, hurtCueOpacity } from '../../../src/game/render/hurtcue';

describe('hurt cue near the crosshair', () => {
  it('holds, then fades out within HURT_CUE_S', () => {
    expect(hurtCueOpacity(0)).toBeGreaterThan(0.8);
    expect(hurtCueOpacity(HURT_CUE_S * 0.3)).toBeGreaterThan(0.8);
    expect(hurtCueOpacity(HURT_CUE_S * 0.8)).toBeLessThan(0.5);
    expect(hurtCueOpacity(HURT_CUE_S)).toBe(0);
  });

  it('sits near the centre of the view, on the side the hit came from', () => {
    expect(HURT_CUE_RAD).toBeLessThan(0.35);
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 100);
    const cue = new HurtCue(cam);
    cue.show(Math.PI / 2); // from the right
    cue.update(0.01);
    cam.updateMatrixWorld(true);
    const arc = cam.children[0]!.children.find((m) => m.visible)!;
    const box = new THREE.Box3().setFromObject(arc);
    const c = box.getCenter(new THREE.Vector3()).project(cam);
    expect(c.x).toBeGreaterThan(0.05);
    expect(Math.abs(c.y)).toBeLessThan(0.05);
    expect(Math.hypot(c.x, c.y)).toBeLessThan(0.35);
    for (let i = 0; i < 60; i++) cue.update(1 / 60);
    expect(arc.visible).toBe(false);
  });
});
