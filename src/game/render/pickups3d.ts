// Pickup models and buff auras. A pickup is a small blocky part-table model (the
// same format and renderer as themed shots: shotmodels.ts / shotmesh.ts), keyed by
// its kind string, so a new pickup kind is one registerPickupModel call. Unknown
// kinds get a faceted gem. PickupLayer draws the floor's drops bobbing and turning
// (one instanced draw per kind, nothing allocated per frame); BuffAuras shows the
// player's running buffs: speed lines at the feet, a hex shield bubble, a damage
// glow on the gun.

import * as THREE from 'three';
import { ModelLayer } from './shotmesh';
import { FALLBACK_MODEL, modelKey, type ModelPart, type ShotModel } from './shotmodels';

const table = new Map<string, ShotModel>();

/** Adds or replaces the model for a pickup kind ('pip', 'shield', ... or any new kind). */
export function registerPickupModel(kind: string, model: ShotModel): void {
  const k = modelKey(kind);
  if (k) table.set(k, model);
}

/** The model for a pickup kind, or the faceted fallback. */
export function pickupModelFor(kind: string): ShotModel {
  return table.get(modelKey(kind)) ?? FALLBACK_MODEL;
}

/** Kinds registered so far (for checks). */
export function pickupKinds(): string[] {
  return [...table.keys()];
}

const W = '#ffffff';
const m = (motion: ShotModel['motion'], parts: ModelPart[], rate = 2.5): ShotModel => ({ motion, rate, parts });

/** The built-in pickups, one per sim DropKind. Each fits the unit sphere, +y up. */
export const PICKUP_MODELS: Record<string, ShotModel> = {
  // A chunky red heart: two lobes and a point, a white glint.
  pip: m('spin', [
    { s: 'ball', w: 0.62, h: 0.62, d: 0.4, x: -0.24, y: 0.2, c: '#ff2a4a' },
    { s: 'ball', w: 0.62, h: 0.62, d: 0.4, x: 0.24, y: 0.2, c: '#ff2a4a' },
    { s: 'box', w: 0.62, h: 0.62, d: 0.38, y: -0.14, rz: Math.PI / 4, c: '#e01a3a' },
    { s: 'box', w: 0.14, h: 0.14, d: 0.06, x: -0.3, y: 0.32, z: 0.2, c: W, glow: true },
  ]),
  // A kite shield: steel rim, blue face, a glowing boss.
  shield: m('spin', [
    { s: 'box', w: 0.9, h: 0.8, d: 0.14, y: 0.18, c: '#8a96a8' },
    { s: 'wedge', w: 0.9, h: 0.55, d: 0.14, y: -0.48, rx: Math.PI / 2, c: '#8a96a8' },
    { s: 'box', w: 0.72, h: 0.64, d: 0.16, y: 0.18, c: '#2a7aff' },
    { s: 'gem', w: 0.26, h: 0.26, d: 0.22, y: 0.12, z: 0.06, c: '#bfe8ff', glow: true },
  ]),
  // Speed: two chevrons and a bolt, yellow on cyan.
  speed: m('spin', [
    { s: 'box', w: 0.16, h: 0.6, d: 0.16, x: -0.38, y: 0.15, rz: -0.6, c: '#3affd0' },
    { s: 'box', w: 0.16, h: 0.6, d: 0.16, x: -0.38, y: -0.25, rz: 0.6, c: '#3affd0' },
    { s: 'box', w: 0.16, h: 0.6, d: 0.16, x: 0.0, y: 0.15, rz: -0.6, c: '#3affd0' },
    { s: 'box', w: 0.16, h: 0.6, d: 0.16, x: 0.0, y: -0.25, rz: 0.6, c: '#3affd0' },
    { s: 'box', w: 0.2, h: 0.5, d: 0.16, x: 0.42, y: 0.18, rz: 0.4, c: '#ffe94a', glow: true },
    { s: 'box', w: 0.2, h: 0.5, d: 0.16, x: 0.36, y: -0.2, rz: 0.4, c: '#ffe94a', glow: true },
  ]),
  // Damage: a red sword point up over a crossguard.
  damage: m('spin', [
    { s: 'box', w: 0.18, h: 0.95, d: 0.08, y: 0.2, c: '#ffd0d0' },
    { s: 'cone', w: 0.18, h: 0.2, d: 0.08, y: 0.77, c: '#ffd0d0' },
    { s: 'box', w: 0.6, h: 0.12, d: 0.16, y: -0.3, c: '#c01818' },
    { s: 'box', w: 0.12, h: 0.32, d: 0.12, y: -0.52, c: '#4a2a1a' },
    { s: 'gem', w: 0.16, h: 0.16, d: 0.18, y: -0.3, z: 0.06, c: '#ff3a2a', glow: true },
  ]),
  // Rapid: three brass rounds side by side.
  rapid: m('spin', [
    { s: 'cyl', w: 0.2, h: 0.5, d: 0.2, x: -0.28, y: -0.15, c: '#d9a020' },
    { s: 'cyl', w: 0.2, h: 0.5, d: 0.2, x: 0, y: -0.15, c: '#d9a020' },
    { s: 'cyl', w: 0.2, h: 0.5, d: 0.2, x: 0.28, y: -0.15, c: '#d9a020' },
    { s: 'cone', w: 0.2, h: 0.3, d: 0.2, x: -0.28, y: 0.25, c: '#ff8a3a', glow: true },
    { s: 'cone', w: 0.2, h: 0.3, d: 0.2, x: 0, y: 0.25, c: '#ff8a3a', glow: true },
    { s: 'cone', w: 0.2, h: 0.3, d: 0.2, x: 0.28, y: 0.25, c: '#ff8a3a', glow: true },
  ]),
  // Ammo (infinite): two linked rings.
  ammo: m('spin', [
    { s: 'ring', w: 0.62, h: 0.5, d: 0.62, x: -0.27, rx: Math.PI / 2, c: '#ffd84a' },
    { s: 'ring', w: 0.62, h: 0.5, d: 0.62, x: 0.27, rx: Math.PI / 2, c: '#ffd84a' },
    { s: 'gem', w: 0.16, h: 0.16, d: 0.16, c: W, glow: true },
  ]),
  // Magnet: a red U with steel tips.
  magnet: m('spin', [
    { s: 'box', w: 0.2, h: 0.6, d: 0.2, x: -0.3, y: 0.05, c: '#e02a2a' },
    { s: 'box', w: 0.2, h: 0.6, d: 0.2, x: 0.3, y: 0.05, c: '#e02a2a' },
    { s: 'box', w: 0.8, h: 0.2, d: 0.2, y: -0.35, c: '#e02a2a' },
    { s: 'box', w: 0.22, h: 0.18, d: 0.22, x: -0.3, y: 0.44, c: '#dfe6ee', glow: true },
    { s: 'box', w: 0.22, h: 0.18, d: 0.22, x: 0.3, y: 0.44, c: '#dfe6ee', glow: true },
  ]),
  // Star (invulnerable): a fat five-point star.
  star: m('spin', [
    ...Array.from({ length: 5 }, (_, i): ModelPart => {
      const a = (i / 5) * Math.PI * 2;
      return { s: 'cone', w: 0.32, h: 0.48, d: 0.22, x: Math.sin(a) * 0.38, y: Math.cos(a) * 0.38, rz: -a, c: '#ffd21a' };
    }),
    { s: 'gem', w: 0.5, h: 0.5, d: 0.3, c: '#fff27a', glow: true },
  ], 3.5),
  // Slow (time): an hourglass with glowing sand.
  slow: m('spin', [
    { s: 'box', w: 0.7, h: 0.1, d: 0.7, y: 0.55, c: '#6a4a2a' },
    { s: 'box', w: 0.7, h: 0.1, d: 0.7, y: -0.55, c: '#6a4a2a' },
    { s: 'cone', w: 0.56, h: 0.48, d: 0.56, y: 0.26, rx: Math.PI, c: '#a8d8ff' },
    { s: 'cone', w: 0.56, h: 0.48, d: 0.56, y: -0.26, c: '#a8d8ff' },
    { s: 'cone', w: 0.36, h: 0.26, d: 0.36, y: -0.36, c: '#ffe08a', glow: true },
  ], 1.5),
  // Score: a gold coin stamped ×2.
  score: m('spin', [
    { s: 'cyl', w: 0.9, h: 0.16, d: 0.9, rx: Math.PI / 2, c: '#e8b020' },
    { s: 'box', w: 0.1, h: 0.42, d: 0.04, x: -0.14, z: 0.09, rz: 0.6, c: '#fff2b0', glow: true },
    { s: 'box', w: 0.1, h: 0.42, d: 0.04, x: -0.14, z: 0.09, rz: -0.6, c: '#fff2b0', glow: true },
    { s: 'box', w: 0.22, h: 0.06, d: 0.04, x: 0.2, y: 0.13, z: 0.09, c: '#fff2b0', glow: true },
    { s: 'box', w: 0.06, h: 0.14, d: 0.04, x: 0.28, y: 0.05, z: 0.09, c: '#fff2b0', glow: true },
    { s: 'box', w: 0.22, h: 0.06, d: 0.04, x: 0.2, y: -0.02, z: 0.09, c: '#fff2b0', glow: true },
    { s: 'box', w: 0.06, h: 0.14, d: 0.04, x: 0.12, y: -0.1, z: 0.09, c: '#fff2b0', glow: true },
    { s: 'box', w: 0.22, h: 0.06, d: 0.04, x: 0.2, y: -0.17, z: 0.09, c: '#fff2b0', glow: true },
  ], 3),
  // Nuke: a black bomb with yellow trefoil blades and a lit fuse.
  nuke: m('spin', [
    { s: 'ball', w: 0.8, h: 0.8, d: 0.8, y: -0.08, c: '#2a2a30' },
    ...Array.from({ length: 3 }, (_, i): ModelPart => {
      const a = (i / 3) * Math.PI * 2;
      return { s: 'wedge', w: 0.24, h: 0.22, d: 0.08, x: Math.sin(a) * 0.17, y: -0.08 + Math.cos(a) * 0.17, z: 0.38, rz: -a, c: '#ffd21a' };
    }),
    { s: 'cyl', w: 0.18, h: 0.16, d: 0.18, y: 0.38, c: '#5a5a62' },
    { s: 'gem', w: 0.18, h: 0.24, d: 0.18, y: 0.56, c: '#ff8a1a', glow: true },
  ]),
  // Overcharge: a battery with a glowing bolt.
  overcharge: m('spin', [
    { s: 'box', w: 0.5, h: 0.85, d: 0.36, y: -0.06, c: '#2c3442' },
    { s: 'box', w: 0.22, h: 0.12, d: 0.2, y: 0.43, c: '#9aa6b8' },
    { s: 'box', w: 0.12, h: 0.36, d: 0.04, x: 0.03, y: 0.08, z: 0.2, rz: 0.45, c: '#7affff', glow: true },
    { s: 'box', w: 0.12, h: 0.36, d: 0.04, x: -0.03, y: -0.22, z: 0.2, rz: 0.45, c: '#7affff', glow: true },
    { s: 'box', w: 0.2, h: 0.06, d: 0.04, y: -0.07, z: 0.2, c: '#7affff', glow: true },
  ]),
};
for (const [k, v] of Object.entries(PICKUP_MODELS)) registerPickupModel(k, v);

/** Drawn radius of a pickup model, m; bob height and rate; blink after this age (s). */
export const PICKUP_SIZE_M = 0.36;
export const PICKUP_LIFT_M = 0.6;
export const PICKUP_BOB_M = 0.12;
export const PICKUP_BLINK_AFTER_S = 12;

/** What PickupLayer needs of a drop (sim/world.ts Drop fits). */
export interface PickupLike { id: number; kind: string; pos: readonly number[]; ageS: number }

/** The floor's pickups as bobbing, turning models: one instanced draw per kind. */
export class PickupLayer {
  private readonly layer: ModelLayer;
  private readonly mat = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly white = new THREE.Color(1, 1, 1);
  private time = 0;

  constructor(scene: THREE.Scene, cap = 16) {
    this.layer = new ModelLayer(scene, cap, 2);
    for (const v of Object.values(PICKUP_MODELS)) this.layer.prepare(v);
  }

  /** Draws `drops` this frame (call once per frame; an empty list hides them all). */
  sync(drops: readonly PickupLike[], dt: number): void {
    this.time += dt;
    this.layer.begin();
    for (const d of drops) {
      if (d.ageS > PICKUP_BLINK_AFTER_S && Math.sin(this.time * 20) <= 0) continue;
      const model = pickupModelFor(d.kind);
      const bob = Math.sin(this.time * 3 + d.id);
      this.p.set(d.pos[0]!, d.pos[1]! + PICKUP_LIFT_M + bob * PICKUP_BOB_M, d.pos[2]!);
      this.q.setFromEuler(this.e.set(0.15 * Math.sin(this.time * 1.7 + d.id), this.time * (model.rate ?? 2.5) + d.id, 0));
      this.s.setScalar(PICKUP_SIZE_M);
      this.mat.compose(this.p, this.q, this.s);
      this.layer.add(model, this.mat, this.white, 1, 0.85 + 0.3 * Math.sin(this.time * 6 + d.id));
    }
    this.layer.end();
  }
}

/** The player's running buffs, as 0..1 strengths (0 = off). */
export interface AuraState { speed: number; shield: number; damage: number }

const STREAKS = 10;

/** A soft round dot (the damage glow's sprite). */
function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/**
 * Buff auras. Speed: thin streaks whipping back past the feet. Shield: a faint hex
 * bubble round the camera that flares at its rim. Damage: a red glow pulsing on the
 * gun's muzzle. All pooled; update() allocates nothing.
 */
export class BuffAuras {
  private readonly streaks: THREE.InstancedMesh;
  private readonly seeds = new Float32Array(STREAKS * 3);
  private readonly bubble: THREE.Mesh;
  private readonly bubbleMat: THREE.MeshBasicMaterial;
  private readonly glow: THREE.Sprite;
  private readonly glowMat: THREE.SpriteMaterial;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private time = 0;

  constructor(scene: THREE.Scene, private readonly camera: THREE.Camera) {
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
      new THREE.MeshBasicMaterial({ color: 0x9afff0, opacity: 0.55, ...add }), STREAKS);
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.frustumCulled = false;
    this.streaks.count = 0;
    scene.add(this.streaks);
    for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = Math.random();
    this.bubbleMat = new THREE.MeshBasicMaterial({ color: 0x4ac8ff, opacity: 0, wireframe: true, ...add });
    this.bubble = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), this.bubbleMat);
    this.bubble.frustumCulled = false;
    this.bubble.visible = false;
    this.bubble.renderOrder = 10;
    scene.add(this.bubble);
    const map = typeof document === 'undefined' ? null : glowTexture();
    this.glowMat = new THREE.SpriteMaterial({ map, color: 0xff3a2a, depthTest: false, ...add });
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.visible = false;
    this.glow.renderOrder = 20;
    scene.add(this.glow);
  }

  /** `feet` the player's floor position; `muzzle` the gun's muzzle (or null). */
  update(dt: number, st: AuraState, feet: THREE.Vector3, muzzle: THREE.Object3D | null): void {
    this.time += dt;
    // Speed lines: streaks start ahead and to the sides of the feet and slide back.
    let n = 0;
    if (st.speed > 0) {
      this.camera.getWorldDirection(this.fwd);
      this.fwd.y = 0;
      if (this.fwd.lengthSq() < 1e-6) this.fwd.set(0, 0, -1);
      this.fwd.normalize();
      const side = this.side.set(-this.fwd.z, 0, this.fwd.x);
      const yaw = Math.atan2(-this.fwd.x, -this.fwd.z);
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), yaw);
      for (let i = 0; i < STREAKS; i++) {
        const u = (this.time * (1.6 + this.seeds[i * 3]!) + this.seeds[i * 3 + 1]!) % 1;
        const lat = (this.seeds[i * 3 + 2]! - 0.5) * 1.4;
        const len = (0.3 + 0.5 * st.speed) * (1 - u);
        const x = feet.x + side.x * lat + this.fwd.x * (1.2 - u * 2.4);
        const z = feet.z + side.z * lat + this.fwd.z * (1.2 - u * 2.4);
        this.v.set(x, feet.y + 0.05 + 0.25 * this.seeds[i * 3]!, z);
        this.m.compose(this.v, this.q, this.s.set(0.015, 0.015, Math.max(0.01, len)));
        this.streaks.setMatrixAt(n++, this.m);
      }
    }
    this.streaks.count = n;
    if (n > 0) this.streaks.instanceMatrix.needsUpdate = true;
    // Shield bubble round the eye.
    this.bubble.visible = st.shield > 0;
    if (this.bubble.visible) {
      this.camera.getWorldPosition(this.v);
      this.bubble.position.copy(this.v);
      this.bubble.rotation.y = this.time * 0.4;
      this.bubbleMat.opacity = (0.04 + 0.02 * Math.sin(this.time * 5)) * Math.min(1, st.shield);
    }
    // Damage glow on the gun.
    this.glow.visible = st.damage > 0 && muzzle !== null;
    if (this.glow.visible && muzzle) {
      muzzle.getWorldPosition(this.v);
      this.glow.position.copy(this.v);
      const k = 0.12 + 0.05 * Math.sin(this.time * 9);
      this.glow.scale.setScalar(k * (0.7 + 0.3 * Math.min(1, st.damage)));
      this.glowMat.opacity = 0.7;
    }
  }
}
