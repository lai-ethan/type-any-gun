// Plain three.js drawing for the game shell: a flat-shaded arena, the targets,
// the live shots, and a block of a gun in view. Deliberately simple; Task 10
// replaces the shot and gun drawing. Those two sit behind small interfaces
// (ShotDrawer, GunDrawer) that match Task 10's ShotLayer and GunView, so main.ts
// swaps a constructor and nothing else.

import * as THREE from 'three';
import { LIMITS, type Emitter, type Look } from '../../recipe/schema';
import type { AABB, Shot, SimEvent, Target } from '../../sim/types';

/** Draws the sim's live shots each frame (Task 10: ShotLayer). */
export interface ShotDrawer { sync(shots: Shot[]): void }
/** Draws the gun in view (Task 10: GunView). */
export interface GunDrawer {
  build(look: Look, emitter: Emitter): void;
  onEvent(e: SimEvent): void;
  update(dt: number, moveSpeed: number, yawRate: number): void;
}

export interface ArenaLayout { bounds: AABB; wallHeight: number; solids: AABB[] }

const FLOOR_COLOR = 0x3a4150;
const WALL_COLOR = 0x5b6475;
const SOLID_COLOR = 0x7b8496;
const SKY_COLOR = 0x1d2230;
const HOSTILE_COLOR = '#ff3030';
const NEUTRAL_COLOR = '#ffffff';

const colors = new Map<string, THREE.Color>();
/** A cached THREE.Color for a CSS colour string; empty or bad strings give white. */
export function colorOf(css: string): THREE.Color {
  let c = colors.get(css);
  if (!c) {
    c = new THREE.Color();
    try { c.setStyle(css || NEUTRAL_COLOR); } catch { c.set(NEUTRAL_COLOR); }
    colors.set(css, c);
  }
  return c;
}

function box(b: AABB, material: THREE.Material): THREE.Mesh {
  const sx = b.max[0] - b.min[0];
  const sy = b.max[1] - b.min[1];
  const sz = b.max[2] - b.min[2];
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
  mesh.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  return mesh;
}

function buildArena(scene: THREE.Scene, layout: ArenaLayout): void {
  const { bounds: b, wallHeight: h } = layout;
  const flat = (color: number) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9 });
  const t = 0.5; // wall thickness, outside the bounds
  scene.add(box({ min: [b.min[0] - t, b.min[1] - t, b.min[2] - t], max: [b.max[0] + t, b.min[1], b.max[2] + t] }, flat(FLOOR_COLOR)));
  const wall = flat(WALL_COLOR);
  const y0 = b.min[1];
  scene.add(box({ min: [b.min[0] - t, y0, b.min[2] - t], max: [b.max[0] + t, y0 + h, b.min[2]] }, wall));
  scene.add(box({ min: [b.min[0] - t, y0, b.max[2]], max: [b.max[0] + t, y0 + h, b.max[2] + t] }, wall));
  scene.add(box({ min: [b.min[0] - t, y0, b.min[2]], max: [b.min[0], y0 + h, b.max[2]] }, wall));
  scene.add(box({ min: [b.max[0], y0, b.min[2]], max: [b.max[0] + t, y0 + h, b.max[2]] }, wall));
  const solid = flat(SOLID_COLOR);
  for (const s of layout.solids) scene.add(box(s, solid));
  const grid = new THREE.GridHelper(b.max[0] - b.min[0], (b.max[0] - b.min[0]) / 2, 0x4a5262, 0x4a5262);
  grid.position.y = y0 + 0.01;
  scene.add(grid);
}

/** Every live shot as one instance of a sphere, in its recipe's primary colour. */
export class PlainShots implements ShotDrawer {
  private readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.SphereGeometry(1, 10, 8);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), LIMITS.maxLive);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, colorOf(NEUTRAL_COLOR)); // creates instanceColor
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  sync(shots: Shot[]): void {
    const n = Math.min(shots.length, LIMITS.maxLive);
    const m = this.m;
    let k = 0;
    for (let i = 0; i < n; i++) {
      const s = shots[i]!;
      if (s.dead) continue;
      const r = s.radius;
      m.makeScale(r, r, r).setPosition(s.pos[0], s.pos[1], s.pos[2]);
      this.mesh.setMatrixAt(k, m);
      this.mesh.setColorAt(k, colorOf(s.hostile ? HOSTILE_COLOR : s.recipe.look.primary));
      k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** A block with a barrel, fixed in the lower right of the view, in the gun's colours. */
export class PlainGun implements GunDrawer {
  private readonly group = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly barrel: THREE.Mesh;
  /** Metres the gun is pushed back by the last shot; returns linearly. */
  private kick = 0;

  constructor(camera: THREE.Camera) {
    this.body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.4), new THREE.MeshStandardMaterial({ flatShading: true }));
    this.barrel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), new THREE.MeshStandardMaterial({ flatShading: true }));
    this.barrel.position.set(0, 0.03, -0.32);
    this.group.add(this.body, this.barrel);
    this.group.position.set(0.25, -0.22, -0.5);
    camera.add(this.group);
  }

  build(look: Look, _emitter: Emitter): void {
    (this.body.material as THREE.MeshStandardMaterial).color.copy(colorOf(look.primary));
    (this.barrel.material as THREE.MeshStandardMaterial).color.copy(colorOf(look.secondary));
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'fire') this.kick = Math.max(this.kick, 0.03 + 0.07 * e.kick);
  }

  update(dt: number, _moveSpeed: number, _yawRate: number): void {
    this.kick = Math.max(0, this.kick - dt * 0.6);
    this.group.position.z = -0.5 + this.kick;
  }
}

/** One cylinder per target, coloured by health and hidden while dead. */
class TargetLayer {
  private readonly meshes = new Map<number, THREE.Mesh>();
  private readonly flash = new Map<number, number>();
  private readonly geo = new THREE.CylinderGeometry(1, 1, 1, 12);
  private readonly full = new THREE.Color(0xe8d9b0);
  private readonly empty = new THREE.Color(0xb03020);
  private readonly frozen = new THREE.Color(0x80c8ff);

  constructor(private readonly scene: THREE.Scene) {}

  onEvent(e: SimEvent): void {
    if (e.t === 'hit') this.flash.set(e.target, 0.08);
  }

  sync(targets: Target[], dt: number): void {
    for (const tg of targets) {
      let mesh = this.meshes.get(tg.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.geo, new THREE.MeshStandardMaterial({ flatShading: true }));
        this.meshes.set(tg.id, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = tg.alive;
      if (!tg.alive) continue;
      // A post from the floor to the top of the hit sphere, as wide as the sphere.
      const h = Math.max(tg.radius * 2, tg.pos[1] + tg.radius);
      mesh.position.set(tg.pos[0], tg.pos[1] + tg.radius - h / 2, tg.pos[2]);
      mesh.scale.set(tg.radius, h, tg.radius);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const f = this.flash.get(tg.id) ?? 0;
      if (f > 0) {
        mat.color.set(0xffffff);
        this.flash.set(tg.id, f - dt);
      } else if ((tg.status.freeze ?? 0) > 0) {
        mat.color.copy(this.frozen);
      } else {
        mat.color.copy(this.empty).lerp(this.full, Math.max(0, tg.hp / tg.maxHp));
      }
    }
  }
}

/** The renderer, scene and first-person camera, plus the arena and targets. */
export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly targets: TargetLayer;

  constructor(canvas: HTMLCanvasElement, layout: ArenaLayout) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(SKY_COLOR);
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 200);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera); // the gun is a child of the camera
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x30343c, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(8, 20, 5);
    this.scene.add(sun);
    buildArena(this.scene, layout);
    this.targets = new TargetLayer(this.scene);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  onEvent(e: SimEvent): void {
    this.targets.onEvent(e);
  }

  /** Places the camera at the eye and draws a frame. */
  render(eye: [number, number, number], yaw: number, pitch: number, targets: Target[], dt: number): void {
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(pitch, yaw, 0);
    this.targets.sync(targets, dt);
    this.renderer.render(this.scene, this.camera);
  }
}
