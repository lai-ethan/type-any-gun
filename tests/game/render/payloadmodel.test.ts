import { describe, expect, it } from 'vitest';
import {
  PAYLOAD_MATERIALS, PAYLOAD_SHAPES, PAYLOAD_SURFACES, buildPayloadModel, payloadFromProps, payloadKey, registerPayload, type PayloadDesc,
} from '../../../src/game/render/payloadmodel';
import { MAX_PARTS, MODEL_RADIUS, modelExtent, shotModelFor } from '../../../src/game/render/shotmodels';
import { modelGeometries } from '../../../src/game/render/shotmesh';
import { SHOT_MODELS } from '../../../src/game/render/shotmodeltable';
import { landingOf } from '../../../src/game/render/matterfx';

/** Its geometry, as a fingerprint (part shapes, sizes and colours). */
const print = (d: PayloadDesc) => JSON.stringify(buildPayloadModel(d).parts.map((p) => [p.s, p.c, p.w.toFixed(2), p.h.toFixed(2), (p.x ?? 0).toFixed(2)]));

describe('procedural payload models', () => {
  it('builds every shape × material × surface into a bounded model inside the unit sphere', () => {
    for (const shape of PAYLOAD_SHAPES) for (const material of PAYLOAD_MATERIALS) for (const surface of [undefined, ...PAYLOAD_SURFACES]) {
      for (const alive of [false, true]) {
        const m = buildPayloadModel({ shape, material, surface, alive, seed: 7 });
        const tag = `${shape} ${material} ${surface} ${alive}`;
        expect(m.parts.length, tag).toBeGreaterThanOrEqual(2);
        expect(m.parts.length, tag).toBeLessThanOrEqual(MAX_PARTS);
        expect(modelExtent(m), tag).toBeLessThanOrEqual(MODEL_RADIUS + 1e-6);
        expect(modelExtent(m), tag).toBeGreaterThan(0.8);
        expect(m.matter, tag).toBeDefined();
        for (const p of m.parts) expect(/^#[0-9a-f]{6}$/i.test(p.c), `${tag} ${p.c}`).toBe(true);
      }
    }
  });

  it('is deterministic from the descriptor and seed, and different shapes, materials, seeds or life differ', () => {
    const d: PayloadDesc = { shape: 'blob', material: 'goo', surface: 'sticky', seed: 42 };
    expect(print(d)).toBe(print({ ...d }));
    expect(buildPayloadModel(d)).toBe(buildPayloadModel({ ...d }));
    expect(print({ ...d, seed: 43 })).not.toBe(print(d));
    expect(print({ ...d, alive: true })).not.toBe(print(d));
    const shapes = new Set(PAYLOAD_SHAPES.map((shape) => print({ shape, material: 'stone', seed: 1 })));
    expect(shapes.size).toBe(PAYLOAD_SHAPES.length);
    const mats = new Set(PAYLOAD_MATERIALS.map((material) => print({ shape: 'ball', material, seed: 1 })));
    expect(mats.size).toBeGreaterThanOrEqual(PAYLOAD_MATERIALS.length - 1);
    expect(payloadKey(d)).toBe(payloadKey({ ...d }));
  });

  it('flies by what it is: gas puffs, goo drips, liquid streams, creatures scurry, shells spin', () => {
    expect(buildPayloadModel({ shape: 'cloud', material: 'gas' }).motion).toBe('puff');
    expect(buildPayloadModel({ shape: 'blob', material: 'goo' }).motion).toBe('drip');
    expect(buildPayloadModel({ shape: 'ball', material: 'liquid' }).motion).toBe('stream');
    expect(buildPayloadModel({ shape: 'creature', material: 'flesh' }).motion).toBe('scurry');
    expect(buildPayloadModel({ shape: 'shell', material: 'bone' }).motion).toBe('spin');
  });

  it('lands by what it is made of', () => {
    const land = (material: PayloadDesc['material'], surface?: PayloadDesc['surface'], alive = false) => landingOf(buildPayloadModel({ shape: 'ball', material, surface, alive }).matter!);
    expect(land('goo')).toBe('puddle');
    expect(land('liquid')).toBe('puddle');
    expect(land('gas')).toBe('cloud');
    expect(land('smoke')).toBe('cloud');
    expect(land('glass')).toBe('shatter');
    expect(land('crystal')).toBe('shatter');
    expect(land('stone', 'brittle')).toBe('shatter');
    expect(land('rubber')).toBe('bonk');
    expect(land('stone', 'bouncy')).toBe('bonk');
    expect(land('goo', 'sticky')).toBe('puddle');
    expect(land('wood', 'sticky')).toBe('stick');
    expect(land('food')).toBe('crumbs');
    expect(land('flesh', undefined, true)).toBe('poof');
  });

  it('turns concept properties into a descriptor, and hand-made models win their keys', () => {
    const d = payloadFromProps({ shape: 'blob', material: 'goo', surface: ['sticky', 'soft'], colors: ['#6a4020', 'nope'], traits: ['smelly'] }, 9);
    expect(d).toMatchObject({ shape: 'blob', material: 'goo', surface: 'sticky', colours: ['#6a4020'], alive: false, seed: 9 });
    expect(payloadFromProps({ surface: [], colors: [], traits: ['alive'], element: 'fire' }).material).toBe('fire');
    expect(payloadFromProps({ surface: [], colors: [], traits: ['alive'] }).alive).toBe(true);
    const poop = registerPayload('poop', d);
    expect(shotModelFor('poop')).toBe(poop);
    registerPayload('chicken', { shape: 'creature', material: 'flesh' });
    expect(shotModelFor('chicken')).toBe(SHOT_MODELS.chicken!.model);
    expect(registerPayload('chicken', { shape: 'creature', material: 'flesh' }, true)).toBe(shotModelFor('chicken'));
  });

  it('stays cheap to draw', () => {
    for (const shape of PAYLOAD_SHAPES) {
      const g = modelGeometries(buildPayloadModel({ shape, material: 'goo', surface: 'spiky', alive: true, seed: 3 }));
      let tris = 0;
      for (const x of [g.lit, g.glow]) if (x) tris += x.getAttribute('position').count / 3;
      expect(tris, shape).toBeLessThan(1500);
    }
  });
});
