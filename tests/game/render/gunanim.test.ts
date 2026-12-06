import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GunView } from '../../../src/game/render/gunview';
import { STARTER, type Emitter, type Look } from '../../../src/recipe/schema';

function gunWith(e: Partial<Emitter>, l: Partial<Look> = {}): { gun: GunView; rig: THREE.Object3D } {
  const camera = new THREE.PerspectiveCamera();
  const gun = new GunView(camera);
  gun.build({ ...STARTER.look, ...l }, { ...STARTER.emitter, ...e });
  for (let i = 0; i < 90; i++) gun.update(1 / 60, 0, 0);
  return { gun, rig: camera.children[0]!.children[0]! };
}

/** One shot: peak pitch, and the frame (of 60/s) by which pitch is back under 10% of its peak. */
function shot(e: Partial<Emitter>, l: Partial<Look> = {}): { pitch: number; settle: number } {
  const { gun, rig } = gunWith(e, l);
  const p0 = rig.rotation.x;
  gun.onEvent({ t: 'fire', kick: e.kick ?? 0.5 });
  let pitch = 0, settle = -1;
  for (let i = 0; i < 180; i++) {
    gun.update(1 / 60, 0, 0);
    const p = rig.rotation.x - p0;
    pitch = Math.max(pitch, p);
    if (settle < 0 && i > 5 && Math.abs(p) < pitch * 0.1) settle = i;
  }
  return { pitch, settle };
}

describe('per-gun viewmodel animation', () => {
  it('a pump shotgun pitches less than a pistol of the same kick', () => {
    const pistol = shot({ kind: 'single', rate: 3, kick: 0.6 });
    const pump = shot({ kind: 'spread', rate: 1.2, kick: 0.6, count: 8, spreadDeg: 12 });
    expect(pump.pitch).toBeLessThan(pistol.pitch * 0.7);
  });

  it('a sniper kicks harder and settles slower than a pistol', () => {
    const pistol = shot({ kind: 'single', rate: 3, kick: 0.6 });
    const sniper = shot({ kind: 'single', rate: 0.7, kick: 0.9 }, { body: 'long', recoil: 'snap' });
    expect(sniper.pitch).toBeGreaterThan(pistol.pitch);
    expect(sniper.settle).toBeGreaterThan(pistol.settle);
  });

  it('an automatic climbs under sustained fire and recovers after', () => {
    const { gun, rig } = gunWith({ kind: 'single', rate: 12, kick: 0.2 });
    const p0 = rig.rotation.x;
    for (let i = 0; i < 60; i++) { if (i % 5 === 0) gun.onEvent({ t: 'fire', kick: 0.2 }); gun.update(1 / 60, 0, 0); }
    const climbed = rig.rotation.x - p0;
    expect(climbed).toBeGreaterThan(0.08);
    for (let i = 0; i < 120; i++) gun.update(1 / 60, 0, 0);
    expect(Math.abs(rig.rotation.x - p0)).toBeLessThan(0.01);
  });

  it('a thrown gun winds up and throws (the gun moves forward and down, then back)', () => {
    const { gun, rig } = gunWith({ kind: 'thrown', rate: 1, kick: 0.4 });
    const z0 = rig.position.z, y0 = rig.position.y;
    gun.onEvent({ t: 'fire', kick: 0.4 });
    let fwd = 0, low = 0;
    for (let i = 0; i < 60; i++) { gun.update(1 / 60, 0, 0); fwd = Math.min(fwd, rig.position.z - z0); low = Math.min(low, rig.position.y - y0); }
    expect(fwd).toBeLessThan(-0.05);
    expect(low).toBeLessThan(-0.05);
    expect(Math.abs(rig.position.z - z0)).toBeLessThan(0.01);
  });

  it('raises into view on build', () => {
    const camera = new THREE.PerspectiveCamera();
    const gun = new GunView(camera);
    gun.build(STARTER.look, STARTER.emitter);
    gun.update(1 / 60, 0, 0);
    const rig = camera.children[0]!.children[0]!;
    expect(rig.position.y).toBeLessThan(-0.1);
    for (let i = 0; i < 60; i++) gun.update(1 / 60, 0, 0);
    expect(Math.abs(rig.position.y)).toBeLessThan(0.01);
  });

  it('a reload drops the magazine between its beats and seats it by the end', () => {
    const { gun } = gunWith({ kind: 'single', rate: 3, magazine: 12, reloadS: 1.2 });
    const mag = (gun as unknown as { parts: { role?: string; mesh: THREE.Mesh; restPos: THREE.Vector3 }[] }).parts.find((p) => p.role === 'mag')!;
    gun.onEvent({ t: 'reload', s: 1.2 });
    let lowest = 0;
    for (let i = 0; i < 90; i++) { gun.update(1 / 60, 0, 0); lowest = Math.min(lowest, mag.mesh.position.y - mag.restPos.y); }
    expect(lowest).toBeLessThan(-0.15);
    expect(Math.abs(mag.mesh.position.y - mag.restPos.y)).toBeLessThan(0.01);
  });

  it('lowers and cants while sliding', () => {
    const { gun, rig } = gunWith({});
    const y0 = rig.position.y, r0 = rig.rotation.z;
    for (let i = 0; i < 40; i++) { gun.setMotion({ landImpulse: 0, dashT: 0, crouch: 0, bobSide: 0, sliding: true }, false, 0, 0); gun.update(1 / 60, 12, 0); }
    expect(rig.position.y).toBeLessThan(y0 - 0.03);
    expect(rig.rotation.z).toBeGreaterThan(r0 + 0.25);
  });
});
