// Plain three.js drawing for the game shell: a flat-shaded arena, the targets
// (range dummies as posts, enemies as geometric robots, enemies.ts) and hostile orbs.
// The live shots (shots.ts, ShotLayer), the gun in view (gunview.ts, GunView) and
// the effects (fx.ts) draw themselves into this scene and camera; ShotDrawer and
// GunDrawer are the small interfaces those two implement.

import * as THREE from 'three';
import type { Emitter, Look } from '../../recipe/schema';
import type { AABB, Orb, Shot, SimEvent, Target } from '../../sim/types';
import { MAX_ORBS } from '../../sim/enemies';
import { closeFade } from './feel';

/** Draws the sim's live shots each frame (ShotLayer). */
export interface ShotDrawer { sync(shots: Shot[]): void }
/** Draws the gun in view (GunView). */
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

/** The floor, walls, solids and grid of a layout, in one group (disposed when the layout changes). */
function buildArena(layout: ArenaLayout): THREE.Group {
  const scene = new THREE.Group();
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
  return scene;
}

function dispose(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const m = mesh.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}

/** Dummies: one cylinder per target, coloured by health and hidden while dead. Enemies: EnemyLayer. */
class TargetLayer {
  private readonly meshes = new Map<number, THREE.Mesh>();
  private readonly flash = new Map<number, number>();
  private readonly geo = new THREE.CylinderGeometry(1, 1, 1, 12);
  private readonly full = new THREE.Color(0xe8d9b0);
  private readonly empty = new THREE.Color(0xb03020);
  private readonly frozen = new THREE.Color(0x80c8ff);
  private readonly enemies: EnemyLayer;

  constructor(private readonly scene: THREE.Scene) {
    this.enemies = new EnemyLayer(scene);
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'hit' && this.meshes.has(e.target)) this.flash.set(e.target, 0.08);
    this.enemies.onEvent(e);
  }

  /** Forgets every dummy and robot (a new sim reuses target ids). */
  clear(): void {
    for (const mesh of this.meshes.values()) {
      this.scene.remove(mesh);
      (mesh.material as THREE.Material).dispose();
    }
    this.meshes.clear();
    this.flash.clear();
    this.enemies.clear();
  }

  sync(targets: Target[], dt: number, cam: THREE.Vector3): void {
    this.enemies.sync(targets, dt, cam);
    for (const tg of targets) {
      if (tg.kind !== 'dummy') continue;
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

// ---------------------------------------------------------------- enemies

type EnemyKind = Exclude<Target['kind'], 'dummy'>;

/** Body colour per kind; status tints override it. */
const ENEMY_COLOR: Record<EnemyKind, number> = {
  chaser: 0xd8452e,
  shooter: 0x8a5cf0,
  shield: 0x6c7a89,
  swarm: 0xc8e040,
  boss: 0x8a1c2c,
};
const EYE_COLOR = 0xfff2a0;
const PLATE_COLOR = 0x5fd6ff;
const TINT = {
  frozen: new THREE.Color(0x80c8ff),
  burning: new THREE.Color(0xff7a20),
  charmed: new THREE.Color(0xff60d0),
  marked: new THREE.Color(0xffe040),
  floating: new THREE.Color(0xb0a0ff),
  shrunk: new THREE.Color(0x60ff90),
  hurt: new THREE.Color(0x301010),
  white: new THREE.Color(0xffffff),
};

// Shared geometry, built for a robot of hit radius 1 facing +z (the rig is scaled by the radius).
const GEO = {
  wedge: (() => {
    // A ramp seen from the side: tall at the back (-z), down to a sharp edge at the front (+z).
    const side = new THREE.Shape();
    side.moveTo(-0.8, -0.4); // back, bottom  (shape x = robot z, shape y = robot y)
    side.lineTo(0.95, -0.4); // front edge
    side.lineTo(-0.8, 0.55); // back, top
    side.closePath();
    const g = new THREE.ExtrudeGeometry(side, { depth: 1.2, bevelEnabled: false });
    g.rotateY(-Math.PI / 2); // shape x -> +z, extrusion -> -x
    g.translate(0.6, 0, 0); // centred across x
    return g;
  })(),
  tread: new THREE.BoxGeometry(0.22, 0.3, 1.3),
  eye: new THREE.BoxGeometry(0.3, 0.14, 0.14),
  orb: new THREE.IcosahedronGeometry(0.85, 0),
  barrel: (() => {
    const g = new THREE.CylinderGeometry(0.16, 0.2, 0.9, 6);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 0.95);
    return g;
  })(),
  ring: (() => {
    const g = new THREE.TorusGeometry(1.0, 0.07, 4, 16);
    g.rotateX(Math.PI / 2);
    return g;
  })(),
  block: new THREE.BoxGeometry(1.2, 1.3, 0.9),
  plate: new THREE.BoxGeometry(1.7, 1.7, 0.14),
  tetra: new THREE.TetrahedronGeometry(1.1, 0),
  core: new THREE.DodecahedronGeometry(0.75, 0),
  pylon: new THREE.BoxGeometry(0.28, 1.1, 0.28),
  spike: new THREE.ConeGeometry(0.16, 0.5, 4),
  halo: new THREE.OctahedronGeometry(0.22, 0),
};

interface Rig {
  root: THREE.Group;
  /** Turns with `facing`. */
  body: THREE.Group;
  /** Materials that take the status tint. */
  mat: THREE.MeshStandardMaterial;
  base: THREE.Color;
  plate: THREE.MeshStandardMaterial | null;
  halo: THREE.Mesh;
  seen: number;
  spin: number;
  /** Every material of this robot (each rig owns its own), with its opacity and transparency as built. */
  mats: THREE.Material[];
  baseOpacity: number[];
  baseTransparent: boolean[];
  /** Close-to-camera opacity factor last applied (1 = as built). */
  fade: number;
}

function flatMat(color: number, emissive = 0x000000): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive, flatShading: true, roughness: 0.6, metalness: 0.2 });
}

/** Builds one robot's meshes into `body` (radius 1, facing +z); returns its front plate material, if any. */
function buildRobot(kind: EnemyKind, body: THREE.Group, mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial | null {
  const eye = flatMat(EYE_COLOR, 0xffd040);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    body.add(mesh);
    return mesh;
  };
  switch (kind) {
    case 'chaser':
      add(GEO.wedge, mat);
      add(GEO.tread, flatMat(0x2a2e36), -0.66, -0.45, -0.05);
      add(GEO.tread, flatMat(0x2a2e36), 0.66, -0.45, -0.05);
      add(GEO.eye, eye, 0, -0.05, 0.3); // on the slope, looking forward
      return null;
    case 'shooter':
      add(GEO.orb, mat);
      add(GEO.barrel, flatMat(0x2a2e36));
      add(GEO.ring, flatMat(0x2a2e36));
      add(GEO.eye, eye, 0, 0.3, 0.72);
      return null;
    case 'shield': {
      add(GEO.block, mat, 0, 0, -0.2);
      add(GEO.eye, eye, 0, 0.45, 0.27);
      const plate = flatMat(PLATE_COLOR, 0x1a6080);
      plate.transparent = true;
      plate.opacity = 0.85;
      add(GEO.plate, plate, 0, 0, 0.55);
      return plate;
    }
    case 'swarm':
      add(GEO.tetra, mat);
      return null;
    case 'boss': {
      add(GEO.core, mat);
      const dark = flatMat(0x2a2e36);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const p = add(GEO.pylon, dark, Math.sin(a) * 0.85, 0, Math.cos(a) * 0.85);
        p.rotation.y = a;
      }
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5;
        add(GEO.spike, mat, Math.sin(a) * 0.4, 0.85, Math.cos(a) * 0.4);
      }
      add(GEO.eye, eye, 0, 0.15, 0.78).scale.set(2, 1.4, 1);
      return null;
    }
  }
}

/** One flat-shaded robot per living enemy: shape by kind, turned to its facing, tinted by status. */
class EnemyLayer {
  private readonly rigs = new Map<number, Rig>();
  private readonly flash = new Map<number, number>();
  private readonly plateFlash = new Map<number, number>();
  private frame = 0;
  private time = 0;

  constructor(private readonly scene: THREE.Scene) {}

  onEvent(e: SimEvent): void {
    if (e.t === 'hit') this.flash.set(e.target, 0.08);
    else if (e.t === 'blocked') this.plateFlash.set(e.target, 0.12);
  }

  private make(tg: Target): Rig {
    const kind = tg.kind as EnemyKind;
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const base = new THREE.Color(ENEMY_COLOR[kind]);
    const mat = flatMat(ENEMY_COLOR[kind]);
    const plate = buildRobot(kind, body, mat);
    const halo = new THREE.Mesh(GEO.halo, new THREE.MeshBasicMaterial({ color: TINT.marked }));
    halo.position.y = 1.5;
    root.add(halo);
    this.scene.add(root);
    const mats: THREE.Material[] = [];
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m && !Array.isArray(m) && !mats.includes(m)) mats.push(m);
    });
    // Swarm spin phase differs per robot so a group does not turn in lockstep.
    return {
      root, body, mat, base, plate, halo, seen: 0, spin: (tg.id * 1.7) % (Math.PI * 2),
      mats, baseOpacity: mats.map((m) => m.opacity), baseTransparent: mats.map((m) => m.transparent), fade: 1,
    };
  }

  /**
   * Fades a robot toward 35% opacity as its surface comes within 1.6 m of the camera
   * (fully opaque again from 2.2 m), so one in contact never hides the crosshair and gun.
   * Materials turn transparent only while faded (a program change, so only on the edge).
   */
  private applyFade(rig: Rig, f: number): void {
    if (f === rig.fade) return;
    const was = rig.fade < 1;
    const now = f < 1;
    rig.fade = f;
    for (let i = 0; i < rig.mats.length; i++) {
      const m = rig.mats[i]!;
      m.opacity = rig.baseOpacity[i]! * f;
      if (was !== now) {
        m.transparent = now || rig.baseTransparent[i]!;
        m.needsUpdate = true;
      }
    }
  }

  /** Drops every robot. */
  clear(): void {
    this.frame++;
    this.drop();
  }

  /** `cam`: the camera's (eye's) world position, for the close fade. */
  sync(targets: Target[], dt: number, cam: THREE.Vector3): void {
    this.frame++;
    this.time += dt;
    for (const tg of targets) {
      if (tg.kind === 'dummy' || !tg.alive) continue;
      let rig = this.rigs.get(tg.id);
      if (!rig) { rig = this.make(tg); this.rigs.set(tg.id, rig); }
      rig.seen = this.frame;
      const st = tg.status;
      const floating = (st.float ?? 0) > 0;
      const bob = floating ? Math.sin(this.time * 4 + rig.spin) * 0.12 : 0;
      rig.root.position.set(tg.pos[0], tg.pos[1] + bob, tg.pos[2]);
      rig.root.scale.setScalar(tg.radius);
      rig.body.rotation.y = Math.atan2(tg.facing[0], tg.facing[2]);
      const surface = Math.hypot(tg.pos[0] - cam.x, tg.pos[1] - cam.y, tg.pos[2] - cam.z) - tg.radius;
      this.applyFade(rig, closeFade(surface));
      if (tg.kind === 'swarm' && !((st.freeze ?? 0) > 0)) {
        rig.body.rotation.x = this.time * 3 + rig.spin;
        rig.body.rotation.z = this.time * 2 + rig.spin;
      }
      // Status tint, strongest first; a hit flashes white.
      const f = this.flash.get(tg.id) ?? 0;
      let tint: THREE.Color | null = null;
      if ((st.freeze ?? 0) > 0) tint = TINT.frozen;
      else if ((st.charm ?? 0) > 0) tint = TINT.charmed;
      else if ((st.burn ?? 0) > 0) tint = TINT.burning;
      else if (floating) tint = TINT.floating;
      else if ((st.shrink ?? 0) > 0) tint = TINT.shrunk;
      const mat = rig.mat;
      if (f > 0) {
        mat.color.copy(TINT.white);
        mat.emissive.setRGB(0.6, 0.6, 0.6);
        this.flash.set(tg.id, f - dt);
      } else if (tint) {
        const pulse = tint === TINT.burning ? 0.5 + 0.5 * Math.sin(this.time * 18) : 1;
        mat.color.copy(rig.base).lerp(tint, 0.75);
        mat.emissive.copy(tint).multiplyScalar(0.35 * pulse);
      } else {
        // Darker as it is hurt.
        mat.color.copy(TINT.hurt).lerp(rig.base, 0.35 + 0.65 * Math.max(0, tg.hp / tg.maxHp));
        mat.emissive.setRGB(0, 0, 0);
      }
      // Marked: a spinning diamond overhead (shown with any other tint).
      const marked = (st.mark ?? 0) > 0;
      rig.halo.visible = marked;
      if (marked) rig.halo.rotation.y = this.time * 3;
      if (rig.plate) {
        const pf = this.plateFlash.get(tg.id) ?? 0;
        if (pf > 0) { rig.plate.emissive.setRGB(0.9, 0.95, 1); this.plateFlash.set(tg.id, pf - dt); }
        else rig.plate.emissive.setHex(0x1a6080);
      }
    }
    this.drop();
  }

  /** Dead or removed enemies (not seen this frame): drop their robots. */
  private drop(): void {
    for (const [id, rig] of this.rigs) {
      if (rig.seen === this.frame) continue;
      this.scene.remove(rig.root);
      rig.root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m && !Array.isArray(m)) m.dispose();
      });
      this.rigs.delete(id);
      this.flash.delete(id);
      this.plateFlash.delete(id);
    }
  }
}

/** Hostile orbs: a hot core in a translucent shell, unlike any player shot. */
class OrbLayer {
  private readonly core: THREE.InstancedMesh;
  private readonly shell: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.core = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshBasicMaterial({ color: 0xffe0f0 }), MAX_ORBS);
    this.shell = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ color: 0xff1f6a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      MAX_ORBS,
    );
    for (const mesh of [this.core, this.shell]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
  }

  sync(orbs: Orb[], dt: number): void {
    this.time += dt;
    const n = Math.min(orbs.length, MAX_ORBS);
    const pulse = 1 + 0.15 * Math.sin(this.time * 20);
    for (let i = 0; i < n; i++) {
      const o = orbs[i]!;
      this.m.makeScale(o.radius, o.radius, o.radius).setPosition(o.pos[0], o.pos[1], o.pos[2]);
      this.core.setMatrixAt(i, this.m);
      const r = o.radius * pulse;
      this.m.makeRotationY(this.time * 4 + o.id).scale(this.v.set(r, r, r)).setPosition(o.pos[0], o.pos[1], o.pos[2]);
      this.shell.setMatrixAt(i, this.m);
    }
    this.core.count = n;
    this.shell.count = n;
    this.core.instanceMatrix.needsUpdate = true;
    this.shell.instanceMatrix.needsUpdate = true;
  }
}

/** A blue bubble round the camera when the player's shield absorbs a hit. */
class ShieldFlash {
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private left = 0;
  private static readonly S = 0.45;

  constructor(camera: THREE.Camera) {
    this.mat = new THREE.MeshBasicMaterial({ color: 0x60c8ff, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), this.mat);
    this.mesh.renderOrder = 1000;
    this.mesh.visible = false;
    camera.add(this.mesh);
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'playerHurt' && e.absorbed) this.left = ShieldFlash.S;
  }

  update(dt: number): void {
    this.left = Math.max(0, this.left - dt);
    this.mesh.visible = this.left > 0;
    this.mat.opacity = 0.35 * (this.left / ShieldFlash.S);
  }
}

/** The renderer, scene and first-person camera, plus the arena, targets and hostile orbs. */
export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly targets: TargetLayer;
  private readonly orbs: OrbLayer;
  private readonly shieldFlash: ShieldFlash;
  private arena: THREE.Group;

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
    this.arena = buildArena(layout);
    this.scene.add(this.arena);
    this.targets = new TargetLayer(this.scene);
    this.orbs = new OrbLayer(this.scene);
    this.shieldFlash = new ShieldFlash(this.camera);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Swaps the arena for `layout` (a new room) and forgets the old sim's targets. */
  setArena(layout: ArenaLayout): void {
    this.scene.remove(this.arena);
    dispose(this.arena);
    this.arena = buildArena(layout);
    this.scene.add(this.arena);
    this.targets.clear();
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
    this.shieldFlash.onEvent(e);
  }

  /** Places the camera at the eye and draws a frame. */
  render(eye: [number, number, number], yaw: number, pitch: number, targets: Target[], dt: number, orbs: Orb[] = []): void {
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(pitch, yaw, 0);
    this.targets.sync(targets, dt, this.camera.position);
    this.orbs.sync(orbs, dt);
    this.shieldFlash.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
