// three.js drawing for the game shell: a bright open sky, the arena dressed as a
// place (world.ts, painted per room by theme.ts), the targets (range dummies as
// blocky posts, enemies as animated robots, robots.ts) and hostile orbs. The
// live shots (shots.ts, ShotLayer), the gun in view (gunview.ts, GunView) and the
// effects (fx.ts) draw themselves into this scene and camera; ShotDrawer and
// GunDrawer are the small interfaces those two implement.
//
// Rendering is at native resolution with antialiasing; textures are small
// pixel-art tiles with nearest filtering. The light count never changes (sun,
// sky fill, two lamps, plus the muzzle and explosion lights in fx.ts), so
// switching rooms only recolours and moves lights, never recompiles shaders.
//
// Darkness (the BLACKOUT room modifier, render-only): the sky, fog, sun and fill
// drop to a dim blue, one lamp rides with the camera as a short-range light, the
// robots' eyes get glowing halos and hostile orbs burn brighter and bigger.

import * as THREE from 'three';
import type { Emitter, Look } from '../../recipe/schema';
import type { AABB, Orb, Shot, SimEvent, Target } from '../../sim/types';
import { MAX_ORBS } from '../../sim/enemies';
import { isBossRoom, type Layout } from '../rooms';
import type { World } from '../../sim/world';
import { MarksLayer } from './marks';
import { sharedFx, type SharedFx } from './particles';
import { crowd01, crowdAlpha, effectLife } from './feel';
import { RobotLayer } from './robots';
import { enemyOutline, layoutSeed, roomTheme, themeFor, type RoomTheme } from './theme';
import { animateDress, buildDress, type DressBuild } from './arenadress';
import { Dioramas } from './diorama';
import { buildWorld, floorGeometry, FLOOR_TILE, type WorldBuild } from './world';
import { HazardLayer } from './hazards';
import { setLavaRects } from './impactpool';
import { impactFx } from './impacts';
import { matterFx } from './matterfx';
import { BuffAuras, type AuraState } from './pickups3d';
import { ORB_MIN_PX, WindupGlints, minPxScale, orbTrailLength } from './danger';
import './holdfamilies';

/** Draws the sim's live shots each frame (ShotLayer). */
export interface ShotDrawer { sync(shots: Shot[]): void }
/** Draws the gun in view (GunView). */
export interface GunDrawer {
  build(look: Look, emitter: Emitter): void;
  onEvent(e: SimEvent): void;
  update(dt: number, moveSpeed: number, yawRate: number): void;
}

/**
 * An arena to draw. `room` picks the palette (0 or absent: the practice range;
 * boss rooms get the boss palette); `name` varies the prop placement.
 */
export interface ArenaLayout {
  bounds: AABB; wallHeight: number; solids: AABB[]; room?: number; name?: string;
  /** rooms.ts Layout dressing: the landmark, dress points, and the act biome (palette and floor props). */
  landmark?: Layout['landmark']; dress?: Layout['dress']; biome?: string;
}

/** Vertical field of view, degrees: wide for a fast arena shooter. */
export const FOV = 80;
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

function dispose(root: THREE.Object3D): void {
  const seen = new Set<unknown>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !seen.has(mesh.geometry)) { seen.add(mesh.geometry); mesh.geometry.dispose(); }
    const m = mesh.material;
    const list = Array.isArray(m) ? m : m ? [m] : [];
    for (const x of list) if (!seen.has(x)) { seen.add(x); x.dispose(); }
  });
}

/** Dummies: one blocky post per target with a target board, coloured by health and hidden while dead. */
class TargetLayer {
  private readonly meshes = new Map<number, { group: THREE.Group; mat: THREE.MeshLambertMaterial }>();
  private readonly flash = new Map<number, number>();
  private readonly post = new THREE.BoxGeometry(1, 1, 1);
  private readonly board = new THREE.CylinderGeometry(1, 1, 0.12, 12).rotateX(Math.PI / 2);
  private readonly boardMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: bullseye() });
  private readonly drum = new THREE.CylinderGeometry(1, 1, 2, 12);
  private readonly hoopMat = new THREE.MeshLambertMaterial({ color: 0x3a2c2a, flatShading: true });
  private readonly lidMat = new THREE.MeshLambertMaterial({ color: 0x4a4648, flatShading: true });
  private readonly seamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a24).multiplyScalar(0.9) });
  private readonly barrelBody = new THREE.Color(0xa8382c);
  private readonly full = new THREE.Color(0xf0d890);
  private readonly empty = new THREE.Color(0xc03020);
  private readonly frozen = new THREE.Color(0x80c8ff);
  private readonly charred = new THREE.Color(0x401010);
  readonly robots: RobotLayer;

  constructor(private readonly scene: THREE.Scene) {
    this.robots = new RobotLayer(scene);
  }

  onEvent(e: SimEvent): void {
    if (e.t === 'hit' && this.meshes.has(e.target)) this.flash.set(e.target, 0.08);
    this.robots.onEvent(e);
  }

  /** Forgets every dummy and robot (a new sim reuses target ids). */
  clear(): void {
    for (const m of this.meshes.values()) { this.scene.remove(m.group); m.mat.dispose(); }
    this.meshes.clear();
    this.flash.clear();
    this.robots.clear();
  }

  sync(targets: Target[], dt: number, cam: THREE.Vector3): void {
    this.robots.sync(targets, dt, cam);
    for (const tg of targets) {
      if (tg.kind !== 'dummy') continue;
      const barrel = tg.variant === 'barrel';
      let entry = this.meshes.get(tg.id);
      if (!entry) {
        const mat = new THREE.MeshLambertMaterial({ flatShading: true });
        const group = new THREE.Group();
        if (barrel) {
          // An explosive drum: oxide-red body, two dark rolling hoops, a dark lid with a
          // filler bung, and a thin hot seam glowing under the lid (what marks it as live).
          group.add(new THREE.Mesh(this.drum, mat));
          for (const y of [-0.45, 0.45]) {
            const hoop = new THREE.Mesh(this.drum, this.hoopMat);
            hoop.scale.set(1.05, 0.06, 1.05);
            hoop.position.y = y;
            group.add(hoop);
          }
          const seam = new THREE.Mesh(this.drum, this.seamMat);
          seam.scale.set(1.012, 0.03, 1.012);
          seam.position.y = 0.82;
          group.add(seam);
          const lid = new THREE.Mesh(this.drum, this.lidMat);
          lid.scale.set(0.9, 0.025, 0.9);
          lid.position.y = 1.0;
          group.add(lid);
          const bung = new THREE.Mesh(this.post, this.lidMat);
          bung.scale.set(0.24, 0.1, 0.24);
          bung.position.set(0.45, 1.04, 0.1);
          group.add(bung);
        } else {
          group.add(new THREE.Mesh(this.post, mat));
          group.add(new THREE.Mesh(this.board, this.boardMat));
        }
        entry = { group, mat };
        this.meshes.set(tg.id, entry);
        this.scene.add(group);
      }
      const { group, mat } = entry;
      group.visible = tg.alive;
      if (!tg.alive) continue;
      if (barrel) {
        // The hit sphere sits just above the floor; the drum stands on the floor under it.
        const r = tg.radius;
        const floor = tg.pos[1] - r - 0.05;
        group.position.set(tg.pos[0], floor + r, tg.pos[2]);
        group.scale.set(r * 0.9, r, r * 0.9);
        const fl = this.flash.get(tg.id) ?? 0;
        if (fl > 0) { mat.color.set(0xffffff); this.flash.set(tg.id, fl - dt); }
        else mat.color.copy(this.barrelBody).lerp(this.charred, 1 - Math.max(0, tg.hp / tg.maxHp));
        continue;
      }
      // A post from the floor to the top of the hit sphere, as wide as the sphere, the board facing the player side.
      const h = Math.max(tg.radius * 2, tg.pos[1] + tg.radius);
      const post = group.children[0]!;
      post.position.set(0, tg.radius - h / 2, 0);
      post.scale.set(tg.radius * 1.6, h, tg.radius * 1.6);
      const board = group.children[1]!;
      board.position.set(0, 0, tg.radius * 0.85);
      board.scale.set(tg.radius * 0.8, tg.radius * 0.8, 1);
      group.position.set(tg.pos[0], tg.pos[1], tg.pos[2]);
      group.rotation.y = Math.atan2(cam.x - tg.pos[0], cam.z - tg.pos[2]);
      const f = this.flash.get(tg.id) ?? 0;
      if (f > 0) {
        mat.color.set(0xffffff);
        mat.emissive.setRGB(0.7, 0.7, 0.7);
        this.flash.set(tg.id, f - dt);
      } else if ((tg.status.freeze ?? 0) > 0) {
        mat.color.copy(this.frozen);
        mat.emissive.setRGB(0, 0, 0);
      } else {
        mat.color.copy(this.empty).lerp(this.full, Math.max(0, tg.hp / tg.maxHp));
        mat.emissive.setRGB(0, 0, 0);
      }
    }
  }
}

/** A red and white bullseye, pixel-crisp. */
function bullseye(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const c = canvas.getContext('2d')!;
  for (let r = 16, i = 0; r > 0; r -= 4, i++) {
    c.fillStyle = i % 2 ? '#ffffff' : '#e03030';
    c.beginPath(); c.arc(16, 16, r, 0, Math.PI * 2); c.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

/**
 * Hostile orbs: a white-hot core in a spiky spinning danger-coloured shell inside a dark rim, with a short tapered
 * trail along its flight (danger.ts orbTrailLength) and trailing sparks; unlike any player shot. They draw over every
 * effect (after the sparks, smoke and the gun's tracers), unfogged (a dark room's fog never dims one into a dark dot),
 * and never under ORB_MIN_PX on screen: far off the whole orb grows (danger.ts minPxScale), so it reads at 25 m.
 */
export const ORB_RENDER_ORDER = 20;
/** The dark outline round every hostile orb, as a multiple of its radius: wider than the spiky shell at its pulse's peak. */
export const ORB_RIM = 1.6;
/** Up to this many orbs all trail sparks; past it only about this many do at a time. */
export const ORB_TRAIL_FULL = 12;
/** The shell's radius as a share of the orb's (OctahedronGeometry(1.15) at a pulse of 1). */
const ORB_SHELL = 1.15;
class OrbLayer {
  private readonly core: THREE.InstancedMesh;
  private readonly shell: THREE.InstancedMesh;
  private readonly rim: THREE.InstancedMesh;
  private readonly trail: THREE.InstancedMesh;
  private readonly trailRim: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly d = new THREE.Vector3();
  private readonly c = new THREE.Color(1, 0.3, 0.55);
  private readonly fx: SharedFx;
  private time = 0;
  private frame = 0;
  /** Orbs are drawn this much bigger (darkness: they glow). */
  glow = 1;

  constructor(scene: THREE.Scene) {
    this.fx = sharedFx(scene);
    // Transparent (drawn in the late pass, after the sparks), but fully opaque to look at.
    this.core = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshBasicMaterial({ color: 0xfff6fa, transparent: true, opacity: 1, depthWrite: false, fog: false }), MAX_ORBS);
    this.shell = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(ORB_SHELL, 0),
      new THREE.MeshBasicMaterial({ color: 0xff1f6a, transparent: true, opacity: 0.9, depthWrite: false, fog: false }),
      MAX_ORBS,
    );
    // A dark rim behind the shell (back faces of a larger ball): the orb's outline against bright effects.
    this.rim = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(ORB_RIM, 1),
      new THREE.MeshBasicMaterial({ color: 0x14000a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.BackSide, fog: false }),
      MAX_ORBS,
    );
    // The trail: a cone from the orb's edge back along its flight (a unit cone, its base at y = 0, its tip at y = 1), and a
    // wider dark one behind it, its outline.
    const cone = new THREE.ConeGeometry(1, 1, 6, 1, true).translate(0, 0.5, 0);
    this.trail = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color: 0xff3a78, transparent: true, opacity: 0.8, depthWrite: false, fog: false, side: THREE.DoubleSide }), MAX_ORBS);
    this.trailRim = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color: 0x14000a, transparent: true, opacity: 0.7, depthWrite: false, fog: false, side: THREE.DoubleSide }), MAX_ORBS);
    this.trailRim.renderOrder = ORB_RENDER_ORDER - 1;
    this.rim.renderOrder = ORB_RENDER_ORDER;
    this.trail.renderOrder = ORB_RENDER_ORDER + 1;
    this.shell.renderOrder = ORB_RENDER_ORDER + 2;
    this.core.renderOrder = ORB_RENDER_ORDER + 3;
    for (const mesh of [this.trailRim, this.rim, this.trail, this.shell, this.core]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
  }

  sync(orbs: Orb[], dt: number, eye: THREE.Vector3, fovDeg: number, viewH: number): void {
    this.time += dt;
    this.frame++;
    const n = Math.min(orbs.length, MAX_ORBS);
    const pulse = 1 + 0.18 * Math.sin(this.time * 20);
    for (let i = 0; i < n; i++) {
      const o = orbs[i]!;
      const dist = Math.hypot(o.pos[0] - eye.x, o.pos[1] - eye.y, o.pos[2] - eye.z);
      // Far off, the whole orb grows so its shell is never under ORB_MIN_PX on screen.
      const g = minPxScale(o.radius * ORB_SHELL * this.glow, dist, fovDeg, viewH, ORB_MIN_PX);
      const R = o.radius * g;
      this.v.set(o.pos[0], o.pos[1], o.pos[2]);
      this.m.makeScale(R, R, R).setPosition(this.v);
      this.core.setMatrixAt(i, this.m);
      const r = R * pulse * this.glow;
      this.q.setFromEuler(this.e.set(this.time * 3 + o.id, this.time * 5, 0));
      this.m.compose(this.v, this.q, this.s.set(r, r, r));
      this.shell.setMatrixAt(i, this.m);
      this.m.makeScale(R * this.glow, R * this.glow, R * this.glow).setPosition(this.v);
      this.rim.setMatrixAt(i, this.m);
      // The trail points back along the flight: its base at the orb, its tip behind.
      const sp = Math.hypot(o.vel[0], o.vel[1], o.vel[2]);
      if (sp > 1e-3) this.d.set(-o.vel[0] / sp, -o.vel[1] / sp, -o.vel[2] / sp);
      else this.d.set(0, 1, 0);
      this.q.setFromUnitVectors(Y_UP, this.d);
      const len = orbTrailLength(sp) * g;
      const w = R * 0.75 * this.glow;
      this.m.compose(this.v, this.q, this.s.set(w, len, w));
      this.trail.setMatrixAt(i, this.m);
      this.m.compose(this.v, this.q, this.s.set(w * 1.45, len * 1.08, w * 1.45));
      this.trailRim.setMatrixAt(i, this.m);
      // Each orb trails sparks; a hail of them trails fewer (ORB_TRAIL_FULL), so a spiral is orbs, not a pink fog.
      if (dt > 0 && (this.frame + o.id) % 3 === 0 && (n <= ORB_TRAIL_FULL || (o.id * 7 + this.frame) % n < ORB_TRAIL_FULL)) {
        this.fx.sparks.spawn(o.pos[0], o.pos[1], o.pos[2], 0, 0, 0, this.c, 0.22, o.radius * 0.9, 0, 0, 0.1);
      }
    }
    for (const mesh of [this.trailRim, this.rim, this.trail, this.shell, this.core]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
const Y_UP = new THREE.Vector3(0, 1, 0);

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

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSun;
uniform vec3 uSunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(uHorizon, uGround, clamp(-h * 4.0, 0.0, 1.0));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSun * (step(0.9985, s) * 1.2 + pow(s, 64.0) * 0.35);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The renderer, scene and first-person camera, plus the sky, arena, targets and hostile orbs. */
export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly targets: TargetLayer;
  private readonly orbs: OrbLayer;
  private readonly glints: WindupGlints;
  /** The player's feet (main.ts sets it each frame): shooters aim their wind-up glints at the chest above. */
  readonly playerPos: [number, number, number] = [0, 0, 0];
  private readonly shieldFlash: ShieldFlash;
  private arena: THREE.Group;
  private clouds: THREE.Object3D | null = null;
  /** The Cache, Rest and Workshop scenes (diorama.ts): built on first use, parked far below the arena. */
  readonly dioramas: Dioramas;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly lamps: THREE.PointLight[] = [];
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly fog: THREE.Fog;
  private readonly shared: SharedFx;
  private readonly marks: MarksLayer;
  private readonly hazards: HazardLayer;
  private built: WorldBuild | null = null;
  private floorY = 0;
  private fovKick = 0;
  /** Aiming-down-sights zoom (1 = none): the view's FOV is (FOV + kick) / zoom. */
  private zoom = 1;
  private auras: BuffAuras | null = null;
  private warmed = false;
  private dark = false;
  /** The palette in use. */
  theme: RoomTheme;

  constructor(canvas: HTMLCanvasElement, layout: ArenaLayout) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 600);
    this.camera.rotation.order = 'YXZ';
    this.dioramas = new Dioramas(this.scene);
    this.scene.add(this.camera); // the gun is a child of the camera
    // Dev builds: the scene and camera for in-page checks (glare.ts measureGlare); stripped from production.
    if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV && typeof window !== 'undefined') {
      (window as unknown as { __looks: unknown }).__looks = { scene: this.scene, camera: this.camera };
      void import('./devlooks');
    }
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.4);
    this.sun.position.set(14, 30, 9);
    this.scene.add(this.sun);
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xffffff, 30, 34, 1.4);
      this.lamps.push(l);
      this.scene.add(l);
    }
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uSun: { value: new THREE.Color() }, uSunDir: { value: this.sun.position.clone().normalize() },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.fog = new THREE.Fog(0xffffff, 70, 320);
    this.scene.fog = this.fog;
    this.shared = sharedFx(this.scene);
    this.theme = roomTheme(0);
    this.arena = this.buildArena(layout);
    this.scene.add(this.arena);
    this.targets = new TargetLayer(this.scene);
    this.targets.robots.setOutlineColor(enemyOutline(this.theme));
    this.orbs = new OrbLayer(this.scene);
    this.glints = new WindupGlints(this.scene);
    this.marks = new MarksLayer(this.scene);
    this.hazards = new HazardLayer(this.scene, this.renderer);
    this.hazards.setTheme(this.theme);
    this.hazards.setArena(layout.solids, layout.bounds.min[1]);
    this.shieldFlash = new ShieldFlash(this.camera);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** The world for `layout`, painted by its room's theme; recolours the sky, fog and lights to match. */
  private buildArena(layout: ArenaLayout): THREE.Group {
    const room = layout.room ?? 0;
    const theme = themeFor(room, { name: layout.name, biome: layout.biome, boss: room > 0 && isBossRoom(room) });
    this.theme = theme;
    const w = buildWorld(layout.bounds, layout.wallHeight, layout.solids, theme, layoutSeed(layout.name ?? 'arena', room));
    this.built = w;
    // The layout's landmark, dress points and the biome's floor props (arenadress.ts).
    const accent = layout.name === 'warden-coliseum' ? 0xb8283c : undefined;
    this.dress = buildDress({ solids: layout.solids, bounds: layout.bounds, theme, seed: layoutSeed(layout.name ?? 'arena', room), landmark: layout.landmark, dress: layout.dress, biome: layout.biome, accent });
    w.group.add(this.dress.group);
    this.floorY = layout.bounds.min[1];
    this.clouds = w.group.children.find((o) => o.userData.drift) ?? null;
    const u = this.skyMat.uniforms;
    (u.uTop!.value as THREE.Color).setHex(theme.skyTop);
    (u.uHorizon!.value as THREE.Color).setHex(theme.skyHorizon);
    (u.uGround!.value as THREE.Color).setHex(theme.fog).multiplyScalar(0.8);
    (u.uSun!.value as THREE.Color).setHex(theme.sun);
    this.fog.color.setHex(theme.fog);
    this.hemi.color.setHex(theme.hemiSky);
    this.hemi.groundColor.setHex(theme.hemiGround);
    this.sun.color.setHex(theme.sun);
    this.sun.intensity = theme.sunIntensity;
    // Lamps at two opposite corners.
    this.lampDistance0 ||= this.lamps[0]!.distance;
    this.lamps[0]!.position.copy(w.lampSpots[0]!);
    this.lamps[1]!.position.copy(w.lampSpots[3] ?? w.lampSpots[0]!);
    for (const l of this.lamps) l.color.setHex(theme.lamp);
    this.shared.sparks.floorY = this.shared.smoke.floorY = this.shared.chunks.floorY = layout.bounds.min[1];
    // Fx reads the arena for impact marks and the colour of the dust they kick up.
    this.scene.userData.arena = { bounds: layout.bounds, solids: layout.solids, colors: { floor: theme.floor, wall: theme.wall, block: theme.block } };
    this.targets?.robots.setOutlineColor(enemyOutline(theme));
    this.lampHome = this.lamps[1]!.position.clone();
    this.applyDarkness();
    return w.group;
  }

  private lampHome = new THREE.Vector3();
  private dress: DressBuild | null = null;
  private dressT = 0;
  private lampDistance0 = 0;

  /** The BLACKOUT modifier: dims the room (render-only). Cheap to call every frame; works only on a change. */
  /** The challenge room's world markers (render/marks.ts MarksLayer.objective). */
  get objectiveMarks(): MarksLayer['objective'] {
    return this.marks.objective;
  }

  /** Which act boss the room's boss is drawn as (render/robots.ts BOSS_LOOKS). */
  setBossLook(id: string): void {
    if (this.targets) this.targets.robots.bossLook = id;
  }

  setDarkness(on: boolean): void {
    on = on || !!this.targets?.robots.bossDark; // WIRING (boss art): the Lamplighter's phase 3 dims the room.
    if (on === this.dark) return;
    this.dark = on;
    this.applyDarkness();
  }

  private applyDarkness(): void {
    const t = this.theme;
    const on = this.dark;
    const u = this.skyMat.uniforms;
    const k = on ? 0.08 : 1;
    (u.uTop!.value as THREE.Color).setHex(t.skyTop).multiplyScalar(k);
    (u.uHorizon!.value as THREE.Color).setHex(t.skyHorizon).multiplyScalar(on ? 0.12 : 1);
    (u.uGround!.value as THREE.Color).setHex(t.fog).multiplyScalar(0.8 * k);
    (u.uSun!.value as THREE.Color).setHex(t.sun).multiplyScalar(on ? 0 : 1);
    this.fog.color.setHex(on ? 0x05070d : t.fog);
    this.fog.near = on ? 6 : 70;
    this.fog.far = on ? 55 : 320;
    this.hemi.intensity = on ? 0.22 : 1.6;
    this.hemi.color.setHex(on ? 0x5a6a9a : t.hemiSky);
    this.sun.intensity = on ? t.sunIntensity * 0.06 : t.sunIntensity;
    // Lamp 0 stays a far beacon; lamp 1 becomes the player's own light.
    this.lamps[0]!.intensity = on ? 40 : 30;
    if (!on) { this.lamps[0]!.color.setHex(t.lamp); this.lamps[0]!.distance = this.lampDistance0; }
    this.lamps[1]!.intensity = on ? 22 : 30;
    this.lamps[1]!.distance = on ? 16 : 34;
    this.lamps[1]!.color.setHex(on ? 0xc8d8ff : t.lamp);
    if (!on) this.lamps[1]!.position.copy(this.lampHome);
    // Built after the first arena (the constructor's buildArena runs before them).
    // The clouds are unlit and unfogged: dim them by hand or they glow white against a black sky.
    const cloud = (this.clouds as THREE.Mesh | null)?.material as THREE.MeshBasicMaterial | undefined;
    if (cloud?.color) cloud.color.setHex(on ? 0x1a1f2c : 0xffffff);
    if (this.orbs) this.orbs.glow = on ? 1.5 : 1;
    if (this.targets) this.targets.robots.setDarkness(on);
  }

  /** Swaps the arena for `layout` (a new room) and forgets the old sim's targets. */
  setArena(layout: ArenaLayout): void {
    this.scene.remove(this.arena);
    dispose(this.arena);
    this.arena = this.buildArena(layout);
    this.scene.add(this.arena);
    this.targets.clear();
    this.hazards.setTheme(this.theme);
    this.hazards.setArena(layout.solids, layout.bounds.min[1]);
    this.hazards.clear();
    this.targets.robots.floorY = layout.bounds.min[1];
    // A new room: no lava yet (render() picks the new pools up), old marks, puddles and clouds gone.
    setLavaRects([]);
    impactFx(this.scene).clear();
    matterFx(this.scene).clear();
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

  /** Robot and dummy roots, for debug.measure (render/measure.ts). */
  measureTargets(): { id: number; kind: string; root: THREE.Object3D }[] {
    const out: { id: number; kind: string; root: THREE.Object3D }[] = [];
    this.targets.robots.measureRoots(out);
    return out;
  }

  /** Robots currently drawn (alive or dying), for checks. */
  get robotCount(): number {
    return this.targets.robots.count;
  }

  /**
   * Warms the GPU once so the first fight, the first explosion and the first gun
   * never stall: with each robot kind, every pooled effect and a stand-in for the
   * gun's lit materials forced visible (and every empty instanced pool drawing one
   * instance), it compiles every program and then draws the whole scene once into
   * a tiny off-screen target with culling off, which also uploads every texture
   * and instance buffer. Runs on the first render (after the shot and effect layers exist).
   */
  private prewarm(): void {
    this.warmed = true;
    this.targets.robots.prewarm();
    // The gun is built later from MeshStandardMaterial: warm both its plain and emissive kinds.
    const stand = new THREE.Group();
    for (const m of [
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.5, metalness: 0.2 }),
      new THREE.MeshStandardMaterial({ flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.9 }),
    ]) stand.add(new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), m));
    stand.position.set(0, 0, -1);
    this.camera.add(stand);
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    const empty: THREE.InstancedMesh[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && im.count === 0) { empty.push(im); im.count = 1; }
    });
    const target = new THREE.WebGLRenderTarget(8, 8);
    try {
      this.renderer.compile(this.scene, this.camera);
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(null);
      target.dispose();
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      for (const im of empty) im.count = 0;
      // Kept (hidden) rather than disposed: a disposed material's program is freed with it.
      stand.visible = false;
      this.targets.robots.park();
    }
  }

  /** Debug: the enemies' weak points as wire spheres (robots.ts). */
  setHeadZones(on: boolean): void {
    this.targets.robots.setHeadZones(on);
  }

  /** Extra field of view in degrees (speed and dash kick, player.ts motion). */
  setFovKick(deg: number): void {
    const k = Number.isFinite(deg) ? Math.max(0, Math.min(20, deg)) : 0;
    if (Math.abs(k - this.fovKick) < 0.01) return;
    this.fovKick = k;
    this.applyFov();
  }

  /** Aiming-down-sights zoom (Emitter.zoom eased by the caller): 1 = none, 4 = a quarter of the FOV. */
  setZoom(zoom: number): void {
    const z = Number.isFinite(zoom) ? Math.max(1, Math.min(8, zoom)) : 1;
    if (Math.abs(z - this.zoom) < 1e-3) return;
    this.zoom = z;
    this.applyFov();
  }

  private applyFov(): void {
    const fov = (FOV + this.fovKick) / this.zoom;
    if (Math.abs(this.camera.fov - fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** The player's buff auras this frame (pickups3d.ts): speed lines at `feet`, a shield bubble, a glow on the gun's `muzzle`. */
  setAuras(dt: number, st: AuraState, feet: THREE.Vector3, muzzle: THREE.Object3D | null): void {
    this.auras ??= new BuffAuras(this.scene, this.camera);
    this.auras.update(dt, st, feet, muzzle);
  }

  /**
   * Places the camera at the eye and draws a frame. `roll` tilts the view (strafe
   * and dash lean); `world` is the sim's room extras (hazards, pickups, warnings).
   */
  /** Puts the camera (and the gun hung on it) at this frame's pose now, before render: world positions read after this are current. */
  pose(eye: readonly [number, number, number], yaw: number, pitch: number, roll = 0): void {
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(pitch, yaw, roll);
    this.camera.updateMatrixWorld(true);
  }

  /** How busy the screen is (feel.ts clutter01): enemies wear their outlines, sparks and smoke live shorter. */
  setClutter(c: number): void {
    const fx = sharedFx(this.scene);
    // A screen crowded with effect particles counts as busy too: the new ones are faint and short, every enemy outlined.
    const crowd = crowd01(fx.sparks.count + fx.smoke.count);
    const busy = Math.max(c, crowd);
    this.targets.robots.busy01 = busy;
    fx.sparks.lifeMul = effectLife(busy);
    fx.smoke.lifeMul = effectLife(busy);
    fx.sparks.alphaMul = crowdAlpha(crowd);
    fx.smoke.alphaMul = crowdAlpha(crowd);
  }

  render(eye: [number, number, number], yaw: number, pitch: number, targets: Target[], dt: number, orbs: Orb[] = [], roll = 0,
    world: World | null = null): void {
    if (!this.warmed) this.prewarm();
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(pitch, yaw, roll);
    if (this.dark) this.lamps[1]!.position.set(eye[0], eye[1] + 0.6, eye[2]);
    if (this.dress) {
      this.dressT += dt;
      animateDress(this.dress, this.dressT);
      // In the dark the far lamp hangs over the nearest brazier or lamp post: the room's light pools.
      const L = this.dress.lights;
      if (this.dark && L.length > 0) {
        let best = L[0]!, bd = Infinity;
        for (const p of L) { const d = (p.x - eye[0]) ** 2 + (p.z - eye[2]) ** 2; if (d < bd) { bd = d; best = p; } }
        this.lamps[0]!.position.set(best.x, best.y + 0.4, best.z);
        this.lamps[0]!.color.setHex(0xffa040);
        this.lamps[0]!.distance = 14;
      }
    }
    this.camera.getWorldPosition(this.marks.eye);
    this.marks.sync(world, dt);
    const lavaChanged = this.hazards.sync(world, dt);
    // Impacts and puddles skip the lava pools (impactpool.overLava); robots wade into them.
    if (lavaChanged) setLavaRects(this.hazards.lavaRects);
    if (lavaChanged && this.built) {
      // Cut the floor round the lava pits (or close it again).
      const w = this.built;
      w.floor.geometry.dispose();
      w.floor.geometry = floorGeometry(w.floorMin, w.floorMax, this.floorY, this.hazards.lavaRects, FLOOR_TILE);
    }
    this.sky.position.copy(this.camera.position);
    if (this.clouds) this.clouds.rotation.y += dt * 0.004;
    this.dioramas.animate(dt);
    this.targets.robots.setView(this.camera.fov, this.renderer.domElement.clientHeight || window.innerHeight);
    this.targets.sync(targets, dt, this.camera.position);
    const viewH = this.renderer.domElement.clientHeight || window.innerHeight;
    this.orbs.sync(orbs, dt, this.camera.position, this.camera.fov, viewH);
    this.glints.sync(world?.telegraphs ?? [], targets, this.playerPos, this.camera.position, this.camera.fov, viewH, dt);
    this.shieldFlash.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
