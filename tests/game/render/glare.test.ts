// The glare limits (glare.ts), checked on staged scenes: the real effects (Fx, MuzzleFx,
// the matter clouds) are built in a three.js scene without a renderer, driven by sim
// events, and every frame's effects are projected to the screen (measureGlare): no
// single effect and no sum of them may cover more than GLARE.maxCover at more than
// GLARE.strongAlpha past GLARE.graceS, and a muzzle flash never covers more than
// GLARE.flashCover.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLARE, GlareGuard, flashMaxSize, measureGlare, sphereCover } from '../../../src/game/render/glare';
import { flashRateScale } from '../../../src/game/render/muzzlefx';
import { VIEW_ANCHOR, VIEW_SCALE, VIEW_TURN } from '../../../src/game/render/viewbounds';
import type { Look, Emitter } from '../../../src/recipe/schema';

// ------------------------------------------------------------------ a DOM just big enough for Fx

const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};
beforeAll(() => {
  const ctx = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}),
    set: () => true,
  });
  const canvas = () => ({ width: 0, height: 0, getContext: () => ctx, style: {} });
  for (const k of ['document', 'window']) saved[k] = g[k];
  g.document = g.document ?? { createElement: canvas };
  g.window = g.window ?? { addEventListener() {}, devicePixelRatio: 1 };
});
afterAll(() => { for (const k of Object.keys(saved)) g[k] = saved[k]; });

const ASPECT = 16 / 9;
function stage() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(80, ASPECT, 0.05, 600);
  camera.position.set(0, 1.6, 0);
  scene.add(camera);
  // The gun's muzzle where GunView hangs it: the view anchor, turned and scaled, the muzzle ~0.25 m ahead of the grip.
  const anchor = new THREE.Group();
  anchor.position.set(...VIEW_ANCHOR);
  anchor.rotation.set(...VIEW_TURN);
  anchor.scale.setScalar(VIEW_SCALE);
  camera.add(anchor);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.04, -0.28);
  anchor.add(muzzle);
  scene.updateMatrixWorld(true);
  return { scene, camera, muzzle };
}

const LOOK: Look = { name: 'Test', primary: '#ffcc33', secondary: '#ff5522', sound: 'pew', recoil: 'snap', body: 'pistol' };
const emitter = (kind: Emitter['kind'], rate: number, kick: number, count = 1): Emitter =>
  ({ kind, rate, count, spreadDeg: 4, magazine: 30, reloadS: 1, chargeS: 0, kick, selfDamage: 0, desperation: 0 });

describe('screen cover maths', () => {
  it('a sphere the eye is inside covers the screen; one behind covers nothing', () => {
    expect(sphereCover(0, 0, -0.5, 1, 80, ASPECT)).toBe(1);
    expect(sphereCover(0, 0, 5, 1, 80, ASPECT)).toBe(0);
  });
  it('a small sphere ahead covers about its disc', () => {
    const d = 10, r = 0.5, t = Math.tan((40 * Math.PI) / 180);
    const want = (Math.PI * r * r) / (2 * d * t * 2 * d * t * ASPECT);
    expect(sphereCover(0, 0, -d, r, 80, ASPECT)).toBeCloseTo(want, 3);
  });
  it('a flash at its largest allowed size covers GLARE.flashCover', () => {
    const size = flashMaxSize(0.5, 80, ASPECT);
    const c = sphereCover(0, 0, -0.5, size / 2, 80, ASPECT);
    expect(c).toBeLessThanOrEqual(GLARE.flashCover);
    expect(c).toBeGreaterThan(GLARE.flashCover * 0.85);
  });
  it('fast guns flash smaller', () => {
    expect(flashRateScale(2)).toBe(1);
    expect(flashRateScale(11)).toBeLessThan(0.65);
    expect(flashRateScale(40)).toBe(0.4);
  });
});

describe('muzzle flash', () => {
  it.each([
    ['smg', emitter('single', 11, 0.3)], ['shotgun', emitter('spread', 1.2, 0.9, 8)], ['launcher', emitter('single', 0.8, 1)],
    ['pistol', emitter('single', 4, 0.6)], ['sniper', emitter('single', 0.6, 1)],
  ] as const)('a %s flash never covers more than GLARE.flashCover of the screen', async (name, e) => {
    const { Fx } = await import('../../../src/game/render/fx');
    const { scene, camera, muzzle } = stage();
    const fx = new Fx(scene, camera);
    const look = { ...LOOK, name: name === 'smg' ? 'SMG' : name === 'shotgun' ? 'Shotgun' : name === 'launcher' ? 'Rocket Launcher' : name === 'sniper' ? 'Sniper Rifle' : 'Pistol' };
    fx.setGun(look, e, muzzle, 60, { rules: [] });
    let worst = 0;
    for (let shot = 0; shot < 12; shot++) {
      fx.onEvent({ t: 'fire', kick: e.kick });
      for (let f = 0; f < 4; f++) {
        fx.update(1 / 120);
        scene.updateMatrixWorld(true);
        const r = measureGlare(scene, camera);
        // Only the flash shapes are under the camera: measure them alone, as one shape (they overlap at the muzzle).
        let flash = 0;
        for (const it of r.items) {
          let under = false;
          for (let p: THREE.Object3D | null = it.obj; p; p = p.parent) if (p === camera) under = true;
          if (under) flash = Math.max(flash, it.cover);
        }
        worst = Math.max(worst, flash);
      }
    }
    expect(worst).toBeLessThanOrEqual(GLARE.flashCover + 0.005);
  });
});

/** Runs `frames` frames at 60 Hz with the guard, returning the worst strong cover after the grace time. */
function run(fx: { update(dt: number): void; guardGlare(dt: number): void; glare: GlareGuard }, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
  frames: number, each?: (i: number) => void): number {
  let worstAfterGrace = 0, overS = 0;
  for (let i = 0; i < frames; i++) {
    each?.(i);
    fx.update(1 / 60);
    scene.updateMatrixWorld(true);
    fx.guardGlare(1 / 60);
    // Measure what is drawn this frame (after the guard).
    const r = measureGlare(scene, camera);
    overS = r.strong > GLARE.maxCover ? overS + 1 / 60 : 0;
    if (overS > GLARE.graceS) worstAfterGrace = Math.max(worstAfterGrace, r.strong);
  }
  return worstAfterGrace;
}

describe('explosions and clouds never blind', () => {
  it('a rocket blast a metre away fills at most GLARE.maxCover after the grace time', async () => {
    const { Fx } = await import('../../../src/game/render/fx');
    const { scene, camera, muzzle } = stage();
    const fx = new Fx(scene, camera);
    fx.setGun({ ...LOOK, name: 'Rocket Launcher' }, emitter('single', 0.8, 1), muzzle, 45, { rules: [] });
    const worst = run(fx, scene, camera, 90, (i) => {
      if (i % 20 === 0) fx.onEvent({ t: 'effect', kind: 'explode', pos: [0, 1.6, -1 - (i / 40)], radius: 4 });
    });
    expect(worst).toBeLessThanOrEqual(GLARE.maxCover + 1e-6);
  });

  it('a blast on the floor a few metres ahead stays under the cap: its scorch mark does not take the budget', async () => {
    const { Fx } = await import('../../../src/game/render/fx');
    const { scene, camera, muzzle } = stage();
    // An arena: scorch marks and holes land on its floor (fx.impact), right under the eye.
    scene.userData.arena = { bounds: { min: [-30, 0, -30], max: [30, 10, 30] }, solids: [] };
    camera.rotation.x = -0.45; // looking down at it
    scene.updateMatrixWorld(true);
    const fx = new Fx(scene, camera);
    fx.setGun({ ...LOOK, name: 'Rocket Launcher' }, emitter('single', 0.8, 1), muzzle, 45, { rules: [] });
    const worst = run(fx, scene, camera, 90, (i) => {
      if (i % 30 === 0) fx.onEvent({ t: 'effect', kind: 'explode', pos: [0, 0.05, -1.5 - (i / 30) * 1.5], radius: 4 });
    });
    expect(worst).toBeLessThanOrEqual(GLARE.maxCover + 1e-6);
  });

  it('surface marks (scorches, bullet holes, splats) are not glare: they never take the cut budget from a blast', async () => {
    const { Fx } = await import('../../../src/game/render/fx');
    const { scene, camera } = stage();
    new Fx(scene, camera);
    let marks = 0;
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((o as THREE.InstancedMesh).isInstancedMesh && m && !Array.isArray(m) && m.polygonOffset) {
        marks++;
        expect(o.userData.noGlare).toBe(true);
      }
    });
    expect(marks).toBeGreaterThanOrEqual(3);
  });

  it('a gas cloud the player stands in is a thin haze, never opaque', async () => {
    const { Fx } = await import('../../../src/game/render/fx');
    const { scene, camera, muzzle } = stage();
    const fx = new Fx(scene, camera);
    fx.setGun(LOOK, emitter('spread', 4, 0.3), muzzle, 28, { rules: [] });
    const patch = { id: 1, kind: 'cloud' as const, pos: [0, 1.4, -0.3] as [number, number, number], vel: [0, 0, 0] as [number, number, number], radius: 3, maxRadius: 3,
      age: 0, life: 6, power: 0.5, status: 1, fuel: false, follow: false, color: '#9aa060', tickS: 0 };
    const worst = run(fx, scene, camera, 90, (i) => {
      patch.age = i / 60;
      fx.syncMatter({ patches: [patch], critters: [], targets: [] }, 1 / 60);
      fx.syncZones([], 1 / 60);
      if (i === 0) fx.onEvent({ t: 'effect', kind: 'gasCloud', pos: [0, 1.5, -0.5], radius: 2.5 });
    });
    expect(worst).toBeLessThanOrEqual(GLARE.maxCover + 1e-6);
  });

  it('a pile of hits, kills and blasts in the face stays under the cap', async () => {
    const { Fx } = await import('../../../src/game/render/fx');
    const { scene, camera, muzzle } = stage();
    const fx = new Fx(scene, camera);
    fx.setGun({ ...LOOK, name: 'SMG' }, emitter('single', 12, 0.3), muzzle, 60, { rules: [] });
    const worst = run(fx, scene, camera, 120, (i) => {
      fx.onEvent({ t: 'fire', kick: 0.3 });
      fx.onEvent({ t: 'hit', target: 1, pos: [0.2, 1.5, -1.2], damage: 30, color: '#ff80c0' });
      if (i % 15 === 0) fx.onEvent({ t: 'kill', target: 1, pos: [0.1, 1.4, -1.5] });
      if (i % 30 === 0) fx.onEvent({ t: 'effect', kind: 'confetti', pos: [0, 1.5, -1.2], radius: 3 });
      if (i % 25 === 0) fx.onEvent({ t: 'effect', kind: 'burn', pos: [0, 1.5, -1], radius: 3 });
    });
    expect(worst).toBeLessThanOrEqual(GLARE.maxCover + 1e-6);
  });
});

describe('confetti reads as a party popper', () => {
  it('a confetti pop throws CONFETTI_PIECES paper squares (not glints) and still never blinds', async () => {
    const { Fx, CONFETTI_PIECES } = await import('../../../src/game/render/fx');
    const { sharedFx } = await import('../../../src/game/render/particles');
    const { scene, camera, muzzle } = stage();
    const fx = new Fx(scene, camera);
    fx.setGun(LOOK, emitter('single', 4, 0.3), muzzle, 30, { rules: [] });
    const before = sharedFx(scene).chunks.count;
    fx.onEvent({ t: 'effect', kind: 'confetti', pos: [0, 1, -8], radius: 3 });
    expect(sharedFx(scene).chunks.count - before).toBeGreaterThanOrEqual(CONFETTI_PIECES);
    const worst = run(fx, scene, camera, 60, (i) => { if (i % 10 === 0) fx.onEvent({ t: 'effect', kind: 'confetti', pos: [0, 1.5, -1.5], radius: 3 }); });
    expect(worst).toBeLessThanOrEqual(GLARE.maxCover + 1e-6);
  });
});
