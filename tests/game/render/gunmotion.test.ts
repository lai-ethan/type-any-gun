import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GunView } from '../../../src/game/render/gunview';
import { gunLayout } from '../../../src/game/render/gunparts';
import { STARTER } from '../../../src/recipe/schema';

const still = { landImpulse: 0, dashT: 0, crouch: 0, bobSide: 0 };

function settled(): { gun: GunView; rig: THREE.Object3D } {
  const camera = new THREE.PerspectiveCamera();
  const gun = new GunView(camera);
  gun.build(STARTER.look, STARTER.emitter);
  for (let i = 0; i < 90; i++) gun.update(1 / 60, 0, 0);
  return { gun, rig: camera.children[0]!.children[0]! };
}

describe('GunView motion', () => {
  it('dips on a landing and comes back', () => {
    const { gun, rig } = settled();
    const y0 = rig.position.y;
    let low = y0;
    for (let i = 0; i < 20; i++) {
      gun.setMotion({ ...still, landImpulse: Math.max(0, 1 - i / 10) }, false, 0, 0);
      gun.update(1 / 60, 0, 0);
      low = Math.min(low, rig.position.y);
    }
    expect(low).toBeLessThan(y0 - 0.01);
    for (let i = 0; i < 120; i++) { gun.setMotion(still, false, 0, 0); gun.update(1 / 60, 0, 0); }
    expect(Math.abs(rig.position.y - y0)).toBeLessThan(0.01);
  });

  it('leans toward a dash and tilts low when crouching', () => {
    const { gun, rig } = settled();
    for (let i = 0; i < 20; i++) { gun.setMotion({ ...still, dashT: 0.5 }, false, 0, 14); gun.update(1 / 60, 14, 0); }
    expect(rig.rotation.z).toBeLessThan(-0.1);
    for (let i = 0; i < 60; i++) { gun.setMotion({ ...still, crouch: 1 }, false, 0, 0); gun.update(1 / 60, 0, 0); }
    expect(rig.rotation.z).toBeGreaterThan(0.1);
  });

  it('marks a slide and a magazine on the pistol', () => {
    const roles = gunLayout(STARTER.look, STARTER.emitter).parts.map((p) => p.role);
    expect(roles).toContain('slide');
    expect(roles).toContain('mag');
  });
});
