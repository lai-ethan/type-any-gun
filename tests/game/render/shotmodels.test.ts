import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  FALLBACK_MODEL, MAX_PARTS, MODEL_MAX_M, MODEL_MIN_M, MODEL_RADIUS, findShotModel, modelDrawRadius, modelExtent, registerShotModel, shotModelFor,
} from '../../../src/game/render/shotmodels';
import { SHOT_MODELS } from '../../../src/game/render/shotmodeltable';
import { ModelLayer, modelGeometries } from '../../../src/game/render/shotmesh';
import { GLYPHS } from '../../../src/interpret/lexicon';

/** The nouns the brief names (the table's own keys must cover every one). */
const NOUNS = ['chicken', 'banana', 'cat', 'dog', 'frog', 'sheep', 'fish', 'bee', 'skull', 'heart', 'star', 'snowball', 'fireball', 'rock', 'bomb',
  'grenade', 'rocket', 'arrow', 'axe', 'sword', 'shuriken', 'disc', 'bolt', 'cube', 'gear', 'bone', 'bottle', 'boot', 'book', 'pizza', 'donut', 'egg',
  'mushroom', 'carrot', 'coin', 'gem', 'note', 'bubble', 'leaf', 'ghost'];

describe('themed shot models', () => {
  it('has a model for every listed noun, inside the unit sphere with a bounded part count', () => {
    for (const noun of NOUNS) {
      const entry = SHOT_MODELS[noun];
      expect(entry, noun).toBeDefined();
      const m = entry!.model;
      expect(m.parts.length, noun).toBeGreaterThanOrEqual(3);
      expect(m.parts.length, noun).toBeLessThanOrEqual(MAX_PARTS);
      expect(modelExtent(m), noun).toBeLessThanOrEqual(MODEL_RADIUS + 1e-6);
      expect(modelExtent(m), noun).toBeGreaterThan(0.6);
      for (const p of m.parts) {
        expect(p.w > 0 && p.h > 0 && p.d > 0, noun).toBe(true);
        expect(/^(#[0-9a-f]{6}|p|s)$/i.test(p.c), `${noun} colour ${p.c}`).toBe(true);
      }
      // Its noun and every key resolve to it.
      expect(shotModelFor(noun)).toBe(m);
      for (const k of entry!.keys) expect(shotModelFor(k), `${noun} key ${k}`).toBe(m);
    }
  });

  it('resolves the matcher glyphs it models, with or without the emoji variation selector', () => {
    expect(shotModelFor('🐔')).toBe(SHOT_MODELS.chicken!.model);
    expect(shotModelFor('❤️')).toBe(SHOT_MODELS.heart!.model);
    expect(shotModelFor('❤')).toBe(SHOT_MODELS.heart!.model);
    expect(shotModelFor('🗡️')).toBe(SHOT_MODELS.sword!.model);
    for (const noun of ['chicken', 'banana', 'cat', 'dog', 'frog', 'fish', 'bee', 'skull', 'heart', 'star', 'bomb', 'rocket', 'egg', 'donut', 'carrot', 'coin', 'book', 'bubble', 'ghost']) {
      const g = GLYPHS[noun];
      if (g) expect(findShotModel(g), `${noun} ${g}`).toBeDefined();
    }
  });

  it('never draws a letter: unknown glyphs and the last-resort letter get the faceted fallback', () => {
    expect(shotModelFor('Q')).toBe(FALLBACK_MODEL);
    expect(shotModelFor('🦄')).toBe(FALLBACK_MODEL);
    expect(shotModelFor('')).toBe(FALLBACK_MODEL);
    expect(modelExtent(FALLBACK_MODEL)).toBeLessThanOrEqual(MODEL_RADIUS);
  });

  it('lets other systems register their own models by string key', () => {
    const m = { motion: 'spin' as const, parts: [{ s: 'box' as const, w: 1, h: 0.2, d: 1, c: '#ffffff' }] };
    registerShotModel('Widget', m);
    expect(shotModelFor('widget')).toBe(m);
  });

  it('draws a model big enough to read far away, never toy-sized near, never past its cap', () => {
    expect(modelDrawRadius(0.15, 2)).toBeGreaterThanOrEqual(MODEL_MIN_M);
    // At 30 m a default shot still covers ≥ 0.012 rad of radius on screen.
    expect(modelDrawRadius(0.15, 30) / 30).toBeGreaterThanOrEqual(0.012);
    // Up close it is its plain size (no far boost).
    expect(modelDrawRadius(0.15, 5)).toBeCloseTo(Math.max(MODEL_MIN_M, 0.15 * 2.6));
    expect(modelDrawRadius(5, 100)).toBeLessThanOrEqual(MODEL_MAX_M * 2);
    expect(modelDrawRadius(NaN, NaN)).toBe(MODEL_MIN_M);
  });

  it('builds every model into lit and glow geometry with colour and tint attributes', () => {
    for (const noun of NOUNS) {
      const g = modelGeometries(SHOT_MODELS[noun]!.model);
      expect(g.lit ?? g.glow, noun).not.toBeNull();
      for (const geo of [g.lit, g.glow]) {
        if (!geo) continue;
        expect(geo.getAttribute('color')).toBeDefined();
        expect(geo.getAttribute('aTint')).toBeDefined();
        // A model stays cheap: a few hundred triangles at most.
        expect(geo.getAttribute('position').count / 3, noun).toBeLessThan(1200);
      }
    }
  });

  it('never draws more instances of a model than its cap', () => {
    const scene = new THREE.Scene();
    const layer = new ModelLayer(scene, 8);
    const m = SHOT_MODELS.chicken!.model;
    const mat = new THREE.Matrix4();
    const c = new THREE.Color(1, 1, 1);
    layer.begin();
    for (let i = 0; i < 50; i++) layer.add(m, mat, c);
    layer.end();
    expect(layer.drawn).toBe(8);
    const meshes = scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    for (const mesh of meshes) expect(mesh.count).toBeLessThanOrEqual(8);
    layer.begin();
    layer.end();
    for (const mesh of meshes) expect(mesh.visible).toBe(false);
  });
});
