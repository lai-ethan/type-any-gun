// The node scenes: a small dressed diorama behind the Cache, Rest and Workshop screens, so a
// stop between fights is a place, not a dimmed arena. Each kind is built once on first use and
// kept (pooled) far below the arena (DIORAMA_Y); only the one on screen is visible. No lights of
// its own (the scene's light count stays fixed): the hemisphere and sun light it, and its fires
// and lamps are unlit materials that glow by themselves.
//
//   cache     a drop pod's supply crate burst open, scrap spilling, a beacon blinking
//   rest      a campfire in a ring of stones, a bedroll, a lean-to, a lantern
//   workshop  a workbench with a gun frame in the vise, a tool wall, an anvil, sparks
//
// Presentation only: no sim, no DOM. Pure three.js; allocation only while building.

import * as THREE from 'three';
import { Batch } from './arenadress';

export type DioramaKind = 'cache' | 'rest' | 'workshop';
export const DIORAMA_KINDS: readonly DioramaKind[] = ['cache', 'rest', 'workshop'];
/** The dioramas' floor height: far below any arena (whose floors sit near 0). */
export const DIORAMA_Y = -400;
const SPACING = 60;
/** Camera orbit: distance, height above the floor, slow sway (radians) and its rate. */
const CAM = { dist: 7.2, height: 2.7, sway: 0.1, rate: 0.16 };
/** Turns the view a little left of the subject, so the subject sits right of the screen's panel. */
const FRAME_YAW = 0.36;

interface Built {
  group: THREE.Group;
  centre: THREE.Vector3;
  /** Flames, sparks and blinking lights, animated each frame. */
  live: THREE.Object3D[];
}

const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
const glow = (c: number, k = 1.4, opacity = 1) => new THREE.MeshBasicMaterial({
  color: new THREE.Color(c).multiplyScalar(k), ...(opacity < 1 ? { transparent: true, opacity, depthWrite: false } : {}),
});
const BOX = new THREE.BoxGeometry(1, 1, 1);

function cube(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  return m;
}

/** The common stage: a floor plate, a darker rim, and a back wall that frames the scene. */
function stage(b: Batch, floor: number, rim: number, wall: number): void {
  const f = lam(floor), r = lam(rim), w = lam(wall);
  b.box(f, 40, 0.2, 40, 0, -0.1, 4);
  // Floor plates: a few seams, the stage's edge.
  for (let i = -2; i <= 2; i++) b.box(r, 0.04, 0.02, 7, i * 3, 0.01, 0.5);
  b.box(r, 15, 0.12, 0.3, 0, 0.06, 4.2);
  b.box(w, 14, 4.5, 0.5, 0, 2.25, -4.8);
  b.box(r, 14, 0.4, 0.6, 0, 4.5, -4.8);
  for (const x of [-6.5, -2.2, 2.2, 6.5]) b.box(r, 0.4, 4.6, 0.7, x, 2.3, -4.6);
}

function buildCache(): Omit<Built, 'centre'> {
  const g = new THREE.Group();
  const b = new Batch();
  stage(b, 0x3a4250, 0x262c36, 0x2e3542);
  const crate = lam(0x6a7a52), dark = lam(0x3c4632), metal = lam(0x8a929c), stripe = lam(0xd8a830);
  // The burst supply crate: floor, three standing walls, the lid fallen against it.
  b.box(crate, 2.6, 0.3, 2.0, 0, 0.15, 0);
  b.box(crate, 2.6, 1.3, 0.15, 0, 0.8, -0.95);
  b.box(crate, 0.15, 1.3, 2.0, -1.25, 0.8, 0);
  b.box(crate, 0.15, 1.3, 2.0, 1.25, 0.8, 0);
  b.box(dark, 2.8, 0.15, 2.2, 0.4, 0.5, 1.6, 0, -0.9);
  for (const x of [-1.25, 1.25]) b.box(stripe, 0.18, 0.18, 2.05, x, 1.35, 0);
  // Stacked crates and a fuel drum behind it.
  b.box(crate, 1.4, 1.4, 1.4, -3.1, 0.7, -1.6);
  b.box(dark, 1.1, 1.1, 1.1, -3.0, 1.95, -1.6, 0.4);
  b.box(crate, 1.2, 1.2, 1.2, 3.2, 0.6, -1.9, -0.3);
  b.box(metal, 0.9, 1.3, 0.9, 4.4, 0.65, -0.6);
  // Scrap spilling out.
  const bits: [number, number, number][] = [[1.6, 0.6, 0.9], [2.2, 0.3, 1.4], [-1.8, 0.4, 1.2], [0.9, 1.1, 2.1], [-0.6, 0.2, 2.4], [2.8, 0.9, 0.4]];
  for (const [x, r, z] of bits) b.box(metal, 0.3, 0.12, 0.22, x, 0.06, z, r);
  // The beacon mast.
  b.box(metal, 0.18, 3.2, 0.18, -4.6, 1.6, -2.6);
  b.into(g);
  const inner = cube(glow(0x7af0ff, 1.2, 0.85), 2.2, 0.9, 1.6, 0, 0.75, 0);
  inner.userData.pulse = 1;
  const beam = cube(glow(0x7af0ff, 1, 0.22), 0.9, 6, 0.9, 0, 3.6, 0);
  beam.userData.pulse = 0.5;
  const beacon = cube(glow(0xff5040, 1.6), 0.35, 0.35, 0.35, -4.6, 3.3, -2.6);
  beacon.userData.blink = 1;
  g.add(inner, beam, beacon);
  return { group: g, live: [inner, beam, beacon] };
}

function buildRest(): Omit<Built, 'centre'> {
  const g = new THREE.Group();
  const b = new Batch();
  stage(b, 0x3d3a34, 0x2a2722, 0x34302a);
  const stone = lam(0x6e6a62), log = lam(0x5a3a22), cloth = lam(0x3c6a8a), canvas = lam(0x8a7a5a), metal = lam(0x8a8a80);
  // The fire: a ring of stones and crossed logs.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    b.box(stone, 0.45, 0.3, 0.35, Math.cos(a) * 0.95, 0.15, Math.sin(a) * 0.95, -a);
  }
  b.box(log, 1.3, 0.22, 0.22, 0, 0.2, 0, 0.6);
  b.box(log, 1.3, 0.22, 0.22, 0, 0.3, 0, -0.6);
  // A bedroll, a lean-to of canvas, log seats, a pack.
  b.box(cloth, 0.9, 0.18, 2.1, -2.6, 0.09, 0.8, 0.25);
  b.box(lam(0xcfc8b0), 0.7, 0.22, 0.4, -2.85, 0.2, -0.1, 0.25);
  b.box(canvas, 3.2, 0.08, 2.4, -2.4, 1.15, -1.9, 0, 0.75);
  b.box(log, 0.12, 2.0, 0.12, -3.9, 1.0, -1.2);
  b.box(log, 0.12, 2.0, 0.12, -0.9, 1.0, -1.2);
  b.box(log, 1.6, 0.4, 0.4, 2.2, 0.2, 1.2, -0.5);
  b.box(log, 1.4, 0.4, 0.4, 1.8, 0.2, -1.6, 0.7);
  b.box(lam(0x4a5a3a), 0.6, 0.8, 0.4, 3.3, 0.4, -0.4, 0.3);
  // A lantern on a post.
  b.box(log, 0.12, 1.8, 0.12, 4.2, 0.9, -2.2);
  b.box(metal, 0.32, 0.08, 0.32, 4.2, 1.85, -2.2);
  b.into(g);
  const live: THREE.Object3D[] = [];
  const outer = glow(0xff8a30, 1.5, 0.9), core = glow(0xffe08a, 1.4);
  const flames: [number, number, number, number][] = [[0, 0.62, 0, 0.55], [0.2, 0.55, 0.15, 0.4], [-0.18, 0.5, -0.12, 0.38]];
  for (const [x, y, z, s] of flames) {
    const f = cube(outer, s, s, s, x, y, z);
    f.userData.s = s;
    live.push(f);
  }
  const c = cube(core, 0.24, 0.24, 0.24, 0, 0.5, 0);
  c.userData.s = 0.24;
  live.push(c);
  const lantern = cube(glow(0xffc060, 1.5), 0.26, 0.34, 0.26, 4.2, 1.65, -2.2);
  g.add(...live, lantern);
  return { group: g, live };
}

function buildWorkshop(): Omit<Built, 'centre'> {
  const g = new THREE.Group();
  const b = new Batch();
  stage(b, 0x34383e, 0x22252a, 0x2c3036);
  const wood = lam(0x6a4a2e), steel = lam(0x7a828c), dark = lam(0x2a2e34), accent = lam(0xd8a830), gun = lam(0x4a5260);
  // The bench, its legs, a vise, and a gun frame held in it.
  b.box(wood, 4.2, 0.18, 1.4, 0, 1.0, -0.6);
  for (const [x, z] of [[-1.9, -1.2], [1.9, -1.2], [-1.9, 0], [1.9, 0]] as const) b.box(dark, 0.14, 1.0, 0.14, x, 0.5, z);
  b.box(dark, 3.8, 0.1, 1.1, 0, 0.3, -0.6);
  b.box(steel, 0.5, 0.35, 0.4, 0.6, 1.27, -0.3);
  b.box(gun, 1.5, 0.22, 0.22, 0.45, 1.58, -0.3);
  b.box(gun, 0.22, 0.5, 0.2, 0.0, 1.35, -0.3, 0, 0, 0.25);
  b.box(gun, 0.5, 0.3, 0.24, 0.7, 1.62, -0.3);
  b.box(accent, 0.24, 0.12, 0.26, 1.15, 1.62, -0.3);
  // Loose parts on the bench.
  b.box(steel, 0.4, 0.1, 0.15, -1.2, 1.15, -0.4, 0.4);
  b.box(accent, 0.18, 0.18, 0.18, -0.6, 1.18, -0.9);
  b.box(steel, 0.08, 0.08, 0.6, -1.6, 1.13, -0.8, 1.1);
  // The tool wall: a pegboard with tools.
  b.box(dark, 5.2, 2.2, 0.1, 0, 2.6, -4.5);
  const tools: [number, number, number, number][] = [[-2.1, 2.9, 0.1, 0.9], [-1.5, 2.7, 0.14, 1.2], [-0.8, 3.0, 0.5, 0.12], [0, 2.6, 0.12, 1.0], [0.8, 2.9, 0.6, 0.14], [1.6, 2.6, 0.1, 1.3], [2.2, 3.0, 0.3, 0.3]];
  for (const [x, y, w, h] of tools) b.box(steel, w, h, 0.08, x, y, -4.4);
  // An anvil on a stump, a cable drum, a parts bin.
  b.box(wood, 0.8, 0.7, 0.8, 3.4, 0.35, 0.9);
  b.box(dark, 0.9, 0.28, 0.42, 3.4, 0.84, 0.9);
  b.box(dark, 0.4, 0.18, 0.3, 3.95, 0.92, 0.9);
  b.box(lam(0x8a5a30), 1.0, 1.0, 0.6, -3.6, 0.5, 0.4, 0.3);
  b.box(steel, 1.2, 0.7, 0.8, -3.4, 0.35, -2.4);
  // A hanging lamp over the bench.
  b.box(dark, 0.05, 1.6, 0.05, 0, 3.7, -0.6);
  b.box(steel, 0.7, 0.18, 0.5, 0, 2.85, -0.6);
  b.into(g);
  const lamp = cube(glow(0xfff0c0, 1.3), 0.6, 0.06, 0.4, 0, 2.74, -0.6);
  const live: THREE.Object3D[] = [];
  const spark = glow(0xffc040, 1.8);
  for (let i = 0; i < 6; i++) {
    const s = cube(spark, 0.05, 0.05, 0.05, 1.2, 1.6, -0.3);
    s.userData.spark = i;
    live.push(s);
  }
  g.add(lamp, ...live);
  return { group: g, live };
}

const BUILDERS: Record<DioramaKind, () => Omit<Built, 'centre'>> = { cache: buildCache, rest: buildRest, workshop: buildWorkshop };

export class Dioramas {
  private readonly root = new THREE.Group();
  private readonly built = new Map<DioramaKind, Built>();
  private shown: DioramaKind | null = null;
  private t = 0;

  constructor(scene: THREE.Object3D) {
    this.root.name = 'dioramas';
    scene.add(this.root);
  }

  /** Shows `kind` (building it the first time), hiding the others; null hides all. */
  show(kind: DioramaKind | null): void {
    if (kind === this.shown) return;
    this.shown = kind;
    if (kind && !this.built.has(kind)) {
      const i = DIORAMA_KINDS.indexOf(kind);
      const b = BUILDERS[kind]();
      b.group.position.set(i * SPACING, DIORAMA_Y, 0);
      this.root.add(b.group);
      this.built.set(kind, { ...b, centre: new THREE.Vector3(i * SPACING, DIORAMA_Y + 0.8, 0) });
    }
    for (const [k, b] of this.built) b.group.visible = k === kind;
  }

  get current(): DioramaKind | null { return this.shown; }

  groupOf(kind: DioramaKind): THREE.Group | null { return this.built.get(kind)?.group ?? null; }

  centreOf(kind: DioramaKind): THREE.Vector3 {
    const i = DIORAMA_KINDS.indexOf(kind);
    return new THREE.Vector3(i * SPACING, DIORAMA_Y + 0.8, 0);
  }

  /** The camera for `kind` at time `t` s: [x, y, z, yaw, pitch], a slow sway round the scene. */
  pose(kind: DioramaKind, t: number): [number, number, number, number, number] {
    const c = this.centreOf(kind);
    const a = CAM.sway * Math.sin(t * CAM.rate);
    const x = c.x + Math.sin(a) * CAM.dist;
    const z = c.z + Math.cos(a) * CAM.dist;
    const y = DIORAMA_Y + CAM.height;
    const yaw = Math.atan2(x - c.x, z - c.z) + FRAME_YAW;
    const pitch = Math.atan2(c.y - y, Math.hypot(x - c.x, z - c.z));
    return [x, y, z, yaw, pitch];
  }

  /** Flames flicker, the beacon blinks, the crate glow breathes, sparks fly off the vise. */
  animate(dt: number): void {
    this.t += dt;
    const b = this.shown ? this.built.get(this.shown) : undefined;
    if (!b) return;
    const t = this.t;
    for (let i = 0; i < b.live.length; i++) {
      const o = b.live[i]!;
      const u = o.userData;
      if (u.blink) o.visible = Math.sin(t * 3) > 0.2;
      else if (u.pulse) {
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = (0.55 + 0.3 * Math.sin(t * 2.2 + i)) * (u.pulse as number);
      } else if (u.spark !== undefined) {
        // Each spark arcs off the vise on its own 0.9 s loop.
        const k = ((t + (u.spark as number) * 0.15) % 0.9) / 0.9;
        const a = (u.spark as number) * 1.1;
        o.position.set(1.2 + Math.cos(a) * 0.9 * k, 1.6 + 1.2 * k - 2.2 * k * k, -0.3 + Math.sin(a) * 0.6 * k);
        o.visible = k < 0.8;
      } else if (u.s) {
        const s = u.s as number;
        const f = 1 + 0.14 * Math.sin(t * 13 + i * 1.7) + 0.08 * Math.sin(t * 29 + i);
        o.scale.set(s * (1.05 - 0.05 * f), s * 1.7 * f, s * (1.05 - 0.05 * f));
      }
    }
  }
}
