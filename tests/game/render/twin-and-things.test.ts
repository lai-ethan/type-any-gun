// The round-11 judge's look findings: a gun that IS a typed thing is drawn as the thing (a spoon, a wedge of cheese),
// two guns in hand are two guns on screen, and a rocket launcher shows its warhead.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GunView } from '../../../src/game/render/gunview';
import { objectGunModel } from '../../../src/game/render/gunframes';
import { gunFamily } from '../../../src/game/render/gunfamily';
import { THING_MODELS } from '../../../src/game/render/thingmodels';
import { MAX_PARTS, MODEL_RADIUS, findShotModel, modelExtent } from '../../../src/game/render/shotmodels';
import { gunLayout } from '../../../src/game/render/gunparts';
import { interpret } from '../../../src/interpret/index';
import { STARTER, type Look } from '../../../src/recipe/schema';

const look = (x: Partial<Look>): Look => ({ ...STARTER.look, name: 'Gun', ...x });

describe('everyday things have models of their own', () => {
  it('each is small, fits its radius and is found by its noun', () => {
    expect(Object.keys(THING_MODELS).length).toBeGreaterThanOrEqual(16);
    for (const [id, { keys, model }] of Object.entries(THING_MODELS)) {
      expect(model.parts.length, id).toBeLessThanOrEqual(MAX_PARTS);
      expect(modelExtent(model), id).toBeLessThanOrEqual(MODEL_RADIUS + 1e-6);
      for (const k of keys) expect(findShotModel(k), `${id}: ${k}`).toBe(model);
    }
  });

  it('a gun that is the thing is drawn as it', () => {
    for (const noun of ['spoon', 'cheese', 'banana', 'teddy bear', 'wrench', 'rubber duck', 'apple', 'paper']) {
      expect(objectGunModel(noun), noun).not.toBeNull();
      expect(gunFamily(look({ object: noun }), STARTER.emitter), noun).toBe('objectgun');
    }
  });

  it('"a <thing>" alone is a gun that is the thing; a launcher of it, many of it, or a live one fires it', async () => {
    for (const t of ['spoon', 'cheese', 'a banana', 'a teddy bear', 'a rubber duck', 'my homework']) {
      expect((await interpret(t, undefined, {})).recipe.look.object, t).toBeDefined();
    }
    for (const t of ['banana launcher', 'bees', 'a cat', 'a gun that shoots spoons']) {
      expect((await interpret(t, undefined, {})).recipe.look.object, t).toBeUndefined();
    }
  });
});

describe('two guns in hand', () => {
  it('a second gun is mirrored into the left of the view; one gun draws none', () => {
    const count = (hands: number) => {
      const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.01, 100);
      const gun = new GunView(camera);
      gun.build({ ...STARTER.look, frame: 'pistol' }, { ...STARTER.emitter, hands });
      for (let i = 0; i < 90; i++) gun.update(1 / 60, 0, 0);
      const twin = camera.children[1]!;
      let meshes = 0;
      twin.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
      return { meshes, x: twin.position.x, anchorX: camera.children[0]!.position.x, visible: twin.visible };
    };
    const one = count(1);
    expect(one.visible).toBe(false);
    const two = count(2);
    expect(two.visible).toBe(true);
    expect(two.meshes).toBeGreaterThan(4);
    expect(two.x).toBeCloseTo(-two.anchorX, 5);
    expect(two.anchorX).toBeGreaterThan(0);
  });
});

describe('a rocket launcher shows its warhead', () => {
  it('a pointed nose sits in its mouth', () => {
    const l = gunLayout(look({ frame: 'launcher' }), { ...STARTER.emitter, kind: 'single' }, undefined, 'launcher');
    expect(l.parts.some((p) => p.shape === 'cone' && p.pos[2] < -0.44)).toBe(true);
  });
});
