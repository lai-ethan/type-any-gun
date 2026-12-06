// The sim's matter parts on screen: patches own their own puddle and cloud slots, creatures and
// glue blobs are drawn as models, the matter statuses have poses.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MATTER_STATES, matterLook, type MatterView } from '../../../src/game/render/matterlook';
import { CLOUDS, PUDDLES, ZONE_SLOTS, matterFx } from '../../../src/game/render/matterfx';
import { ENEMY_STATES } from '../../../src/game/render/rigmotion';
import { MAX_CLOUDS, MAX_PUDDLES, type Patch } from '../../../src/sim/matter';

const patch = (id: number, kind: Patch['kind'], x = 0): Patch => ({
  id, kind, pos: [x, 0, 0], vel: [0, 0, 0], radius: 1.2, maxRadius: 2, age: 0, life: 5, power: 0.5, status: 1, fuel: false,
  follow: false, color: '#6b4423', tickS: 0,
});

describe('matterlook', () => {
  it('draws each puddle and cloud patch in its own slot, keeps it by id, frees it when it ends', () => {
    const scene = new THREE.Scene();
    const look = matterLook(scene);
    const mfx = matterFx(scene);
    expect(PUDDLES).toBeGreaterThanOrEqual(ZONE_SLOTS + MAX_PUDDLES + 20);
    expect(CLOUDS).toBeGreaterThanOrEqual(ZONE_SLOTS + MAX_CLOUDS + 10);
    const view: MatterView = { patches: [patch(1, 'puddle'), patch(2, 'cloud', 3), patch(3, 'puddle', 6), patch(4, 'repel')], critters: [], targets: [] };
    look.sync(view, 1 / 60);
    mfx.update(1 / 60);
    expect(mfx.live).toEqual({ puddles: 2, clouds: 1 });
    // Impacts recycle their own slots and never take a patch's.
    for (let i = 0; i < 200; i++) mfx.cloud([0, 1, 0], 1, new THREE.Color(1, 1, 1));
    look.sync({ ...view, patches: [view.patches[2]!] }, 1 / 60);
    mfx.update(1 / 60);
    expect(mfx.live.puddles).toBe(1);
  });

  it('a patch that ends leaves the screen even when it was the last one drawn', () => {
    const scene = new THREE.Scene();
    const look = matterLook(scene);
    const mfx = matterFx(scene);
    const meshes = () => scene.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh);
    look.sync({ patches: [patch(1, 'puddle'), patch(2, 'cloud', 3)], critters: [], targets: [] }, 1 / 60);
    mfx.update(1 / 60);
    const before = meshes().map((m) => m.instanceMatrix.version);
    look.sync({ patches: [], critters: [], targets: [] }, 1 / 60);
    mfx.update(1 / 60);
    const after = meshes().map((m) => m.instanceMatrix.version);
    // Every pool that drew a patch re-uploads its (now zeroed) matrices.
    const m = new THREE.Matrix4();
    for (const mesh of meshes()) {
      for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); expect(m.elements[0], mesh.name).toBe(0); }
    }
    expect(after.some((v, i) => v > before[i]!)).toBe(true);
    expect(mfx.live).toEqual({ puddles: 0, clouds: 0 });
  });

  it('draws creatures and the goo on glued enemies as models', () => {
    const scene = new THREE.Scene();
    const look = matterLook(scene);
    look.sync({
      patches: [],
      critters: [{ id: 1, pos: [0, 0, 0], facing: [0, 0, 1], lifeS: 3, power: 0.5, model: 'creature.flesh.so.a.e0a060.92683e', color: '#ff0000', biteS: 0 },
        { id: 2, pos: [1, 0, 0], facing: [1, 0, 0], lifeS: 3, power: 0.5, model: '', color: '#00ff00', biteS: 0.2 }],
      targets: [{ id: 7, pos: [0, 1.2, 4], radius: 0.6, alive: true, status: { glue: 2 }, statusPower: { glueN: 2 } },
        { id: 8, pos: [0, 1.2, 6], radius: 0.6, alive: true, status: { root: 1 }, statusPower: {} },
        { id: 9, pos: [0, 1.2, 8], radius: 0.6, alive: true, status: {}, statusPower: {} }],
    }, 1 / 60);
    expect(look.drawn).toBe(2 + 2 + 3);
  });

  it('registers a pose for every matter status, and the knock-down tips the body over', () => {
    for (const [name, def] of Object.entries(MATTER_STATES)) expect(ENEMY_STATES.get(name)?.status).toBe(def.status);
    const o = { pitch: 0, roll: 0, yaw: 0, y: 0, x: 0, squash: 0, limbs: 0, head: 0, shake: 0, stop: 0 };
    MATTER_STATES.down.pose(0.3, 1, o);
    expect(Math.abs(o.roll) + Math.abs(o.pitch)).toBeGreaterThan(1);
    expect(o.stop).toBe(1);
  });

  it('every particle-only matter event has a beat and none throws', () => {
    const look = matterLook(new THREE.Scene());
    // (ignite, blind and slam also flash through impacts.ts, which needs a DOM canvas.)
    for (const kind of ['knockDown', 'glue', 'root', 'shatter', 'bite', 'chomp', 'eatHeal', 'critter', 'lunge', 'puddle', 'cloudGone']) {
      expect(() => look.onEvent({ t: 'matter', kind, pos: [0, 1, 0], radius: 2 })).not.toThrow();
    }
  });
});
