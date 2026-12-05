import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GunView } from '../../src/game/render/gunview';
import { RECOIL_KINDS, STARTER, type Look } from '../../src/recipe/schema';

/** The moving part of the gun: camera → anchor → rig. */
function rigOf(camera: THREE.Camera): THREE.Object3D {
  return camera.children[0]!.children[0]!;
}

/** Fires once and returns the rig's peak push-back (z) and pitch over 1 s, and its z at the end. */
function recoil(recoilKind: Look['recoil'], kick = 0.5): { back: number; pitch: number; end: number } {
  const camera = new THREE.PerspectiveCamera();
  const gun = new GunView(camera);
  gun.build({ ...STARTER.look, recoil: recoilKind }, { ...STARTER.emitter, kick });
  for (let i = 0; i < 60; i++) gun.update(1 / 60, 0, 0); // fly-in settles
  const rig = rigOf(camera);
  const z0 = rig.position.z;
  gun.onEvent({ t: 'fire', kick });
  let back = 0;
  let pitch = 0;
  for (let i = 0; i < 120; i++) {
    gun.update(1 / 60, 0, 0);
    back = Math.max(back, rig.position.z - z0);
    pitch = Math.max(pitch, rig.rotation.x);
  }
  return { back, pitch, end: rig.position.z - z0 };
}

describe('GunView', () => {
  it('kicks back and up, then returns, for every recoil feel but none', () => {
    for (const kind of RECOIL_KINDS) {
      const r = recoil(kind);
      if (kind === 'none') {
        expect(r.back).toBe(0);
        expect(r.pitch).toBe(0);
      } else {
        expect(r.back, kind).toBeGreaterThan(0.01);
        expect(r.pitch, kind).toBeGreaterThan(0.02);
        expect(Math.abs(r.end), kind).toBeLessThan(0.01);
      }
    }
  });

  it('feels different per recoil kind and per kick', () => {
    const snap = recoil('snap');
    const heavy = recoil('heavy');
    const float = recoil('float');
    expect(heavy.back).toBeGreaterThan(snap.back);
    expect(float.back).not.toBeCloseTo(snap.back, 3);
    expect(recoil('snap', 1).back).toBeGreaterThan(recoil('snap', 0.1).back);
  });

  it('survives assemble, a rebuild mid-assembly, and a reload', () => {
    const camera = new THREE.PerspectiveCamera();
    const gun = new GunView(camera);
    gun.build(STARTER.look, STARTER.emitter);
    gun.assemble(6);
    for (let i = 0; i < 30; i++) gun.update(1 / 60, 7, 3);
    gun.build({ ...STARTER.look, body: 'orb' }, { ...STARTER.emitter, kind: 'beam' });
    gun.onEvent({ t: 'reload', s: 1 });
    gun.setCharge(0.8);
    for (let i = 0; i < 120; i++) gun.update(1 / 60, 7, 3);
    const rig = rigOf(camera);
    expect(Number.isFinite(rig.position.x + rig.position.y + rig.position.z)).toBe(true);
    // Thrown-out parts are gone; the orb's parts and the muzzle remain.
    expect(rig.children.length).toBeGreaterThan(4);
    expect(rig.children.length).toBeLessThan(20);
  });
});
