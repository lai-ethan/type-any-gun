// Pooled particles and debris chunks shared by every effect layer of a scene
// (fx.ts, robots.ts, shots.ts): one Points draw for glowing sparks (additive),
// one for smoke (normal blending, dithered edges), one InstancedMesh for solid
// chunks that tumble, bounce on the floor and shrink away. Fixed capacity; the
// oldest slot is reused when full. Nothing allocates after construction.
// Nothing gets huge right at the camera: a spark is at most MAX_POINT_FRAC of the
// view's height, and a chunk at most CHUNK_MAX_ANGLE radians across (feel.ts).

import * as THREE from 'three';
import { screenSizeClamp } from './feel';

/** Spark particles (additive). Smoke has its own, smaller pool. */
export const SPARKS = 1200;
export const SMOKE = 400;
export const CHUNKS = 320;
/** A spark or smoke puff is never drawn taller than this fraction of the view. */
export const MAX_POINT_FRAC = 0.045;
/** A chunk is never wider on screen than this (radians): about a fifteenth of the view. */
export const CHUNK_MAX_ANGLE = 0.1;

const POINT_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
uniform float uScale;
uniform float uMaxPx;
uniform float uGlare;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(uMaxPx, aSize * uScale / max(0.05, -mv.z));
  vColor = aColor;
  // Faded out near the eye (glare.ts GLARE.nearGoneM .. nearFadeM): a puff at the camera is never a wall.
  vAlpha = aAlpha * uGlare * smoothstep(0.35, 1.5, -mv.z);
}`;
const ADD_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = abs(gl_PointCoord - 0.5);
  // A chunky square spark with a bright centre.
  float a = 1.0 - smoothstep(0.32, 0.5, max(d.x, d.y));
  a *= 0.6 + 0.4 * (1.0 - smoothstep(0.0, 0.3, length(d)));
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
  #include <colorspace_fragment>
}`;
const SMOKE_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}`;

const drawSize = new THREE.Vector2();

export class Particles {
  private readonly cap: number;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly vel: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private readonly attrs: THREE.BufferAttribute[];
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private live = 0;
  /** Floor height: particles never sink below it. */
  floorY = 0;
  /** New particles live this share of their life (feel.ts effectLife: a busy screen keeps fewer at once). */
  lifeMul = 1;
  /** New particles are drawn at most this opaque (feel.ts crowdAlpha: a crowded screen draws them faint). */
  alphaMul = 1;
  private readonly amax: Float32Array;

  constructor(scene: THREE.Scene, cap: number, smoke: boolean) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.amax = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3);
    this.size0 = new Float32Array(cap);
    this.size1 = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap);
    this.grav = new Float32Array(cap);
    this.drag = new Float32Array(cap);
    const geo = new THREE.BufferGeometry();
    this.attrs = [
      new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage),
      new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage),
      new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage),
      new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage),
    ];
    geo.setAttribute('position', this.attrs[0]!);
    geo.setAttribute('aColor', this.attrs[1]!);
    geo.setAttribute('aSize', this.attrs[2]!);
    geo.setAttribute('aAlpha', this.attrs[3]!);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT, fragmentShader: smoke ? SMOKE_FRAG : ADD_FRAG, uniforms: { uScale: { value: 500 }, uMaxPx: { value: 60 }, uGlare: { value: 1 } },
      transparent: true, depthWrite: false, blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, this.mat);
    points.frustumCulled = false;
    points.renderOrder = smoke ? 2 : 3;
    // Pixels per metre at 1 m, from the real drawing buffer and the camera's fov.
    points.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(drawSize);
      const fov = (camera as THREE.PerspectiveCamera).fov ?? 75;
      this.mat.uniforms.uScale!.value = drawSize.y / (2 * Math.tan((fov * Math.PI) / 360));
      this.mat.uniforms.uMaxPx!.value = drawSize.y * MAX_POINT_FRAC;
    };
    scene.add(points);
  }

  get count(): number { return this.live; }

  /** One particle. `grow`: size multiplier reached at the end of its life (smoke billows). */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color,
    life: number, size: number, gravity: number, drag: number, grow = 0.4): void {
    const i = this.next;
    this.next = (i + 1) % this.cap;
    if (this.life[i]! <= 0) this.live++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = c.r; this.col[i3 + 1] = c.g; this.col[i3 + 2] = c.b;
    const l = life * this.lifeMul;
    this.life[i] = l; this.maxLife[i] = l;
    this.size0[i] = size;
    this.size1[i] = size * grow;
    this.size[i] = size;
    this.amax[i] = this.alphaMul;
    this.alpha[i] = this.alphaMul;
    this.grav[i] = gravity;
    this.drag[i] = drag;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    let live = 0;
    const floor = this.floorY + 0.02;
    for (let i = 0; i < this.cap; i++) {
      let l = this.life[i]!;
      if (l <= 0) continue;
      l -= dt;
      if (l <= 0) {
        this.life[i] = 0;
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      live++;
      this.life[i] = l;
      const i3 = i * 3;
      const k = Math.max(0, 1 - this.drag[i]! * dt);
      const vx = this.vel[i3]! * k;
      let vy = (this.vel[i3 + 1]! - this.grav[i]! * dt) * k;
      const vz = this.vel[i3 + 2]! * k;
      let y = this.pos[i3 + 1]! + vy * dt;
      if (y < floor) { y = floor; vy = -vy * 0.35; }
      this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
      this.pos[i3] = this.pos[i3]! + vx * dt;
      this.pos[i3 + 1] = y;
      this.pos[i3 + 2] = this.pos[i3 + 2]! + vz * dt;
      const f = l / this.maxLife[i]!;
      this.alpha[i] = (f < 0.5 ? f * 2 : 1) * this.amax[i]!;
      this.size[i] = this.size1[i]! + (this.size0[i]! - this.size1[i]!) * f;
    }
    this.live = live;
    for (const a of this.attrs) a.needsUpdate = true;
  }
}

/** Solid tumbling chunks (robot parts, rubble). Lit, coloured per instance, shrink out at the end. */
export class Chunks {
  private readonly mesh: THREE.InstancedMesh;
  private readonly pos = new Float32Array(CHUNKS * 3);
  private readonly vel = new Float32Array(CHUNKS * 3);
  private readonly axis = new Float32Array(CHUNKS * 3);
  private readonly ang = new Float32Array(CHUNKS);
  private readonly spin = new Float32Array(CHUNKS);
  private readonly size = new Float32Array(CHUNKS * 3);
  private readonly life = new Float32Array(CHUNKS);
  private next = 0;
  private live = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  floorY = 0;
  /** The eye, for the on-screen size clamp (Fx.update sets it each frame). */
  readonly eye = new THREE.Vector3(0, -1e4, 0);

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), CHUNKS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    for (let i = 0; i < CHUNKS; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.frustumCulled = false;
    this.mesh.count = CHUNKS;
    scene.add(this.mesh);
  }

  get count(): number { return this.live; }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number,
    c: THREE.Color, life: number): void {
    const i = this.next;
    this.next = (i + 1) % CHUNKS;
    if (this.life[i]! <= 0) this.live++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.size[i3] = sx; this.size[i3 + 1] = sy; this.size[i3 + 2] = sz;
    const ax = Math.random() - 0.5, ay = Math.random() - 0.5, az = Math.random() - 0.5;
    const l = Math.hypot(ax, ay, az) || 1;
    this.axis[i3] = ax / l; this.axis[i3 + 1] = ay / l; this.axis[i3 + 2] = az / l;
    this.ang[i] = 0;
    this.spin[i] = 6 + Math.random() * 12;
    this.life[i] = life;
    this.mesh.setColorAt(i, c);
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    let live = 0;
    const floor = this.floorY;
    for (let i = 0; i < CHUNKS; i++) {
      let l = this.life[i]!;
      if (l <= 0) continue;
      l -= dt;
      this.life[i] = l;
      if (l <= 0) { this.mesh.setMatrixAt(i, this.zero); continue; }
      live++;
      const i3 = i * 3;
      let vy = this.vel[i3 + 1]! - 22 * dt;
      let y = this.pos[i3 + 1]! + vy * dt;
      const half = this.size[i3 + 1]! * 0.5;
      let spin = this.spin[i]!;
      if (y < floor + half) {
        y = floor + half;
        vy = Math.abs(vy) > 1.5 ? -vy * 0.4 : 0;
        this.vel[i3] = this.vel[i3]! * 0.6;
        this.vel[i3 + 2] = this.vel[i3 + 2]! * 0.6;
        spin *= 0.6;
        this.spin[i] = spin;
      }
      this.vel[i3 + 1] = vy;
      this.pos[i3] = this.pos[i3]! + this.vel[i3]! * dt;
      this.pos[i3 + 1] = y;
      this.pos[i3 + 2] = this.pos[i3 + 2]! + this.vel[i3 + 2]! * dt;
      this.ang[i] = this.ang[i]! + spin * dt;
      const sx = this.size[i3]!, sy = this.size[i3 + 1]!, sz = this.size[i3 + 2]!;
      const big = sx > sy ? (sx > sz ? sx : sz) : (sy > sz ? sy : sz);
      const ex = this.pos[i3]! - this.eye.x, ey = y - this.eye.y, ez = this.pos[i3 + 2]! - this.eye.z;
      const shrink = Math.min(1, l / 0.35) * screenSizeClamp(big, Math.sqrt(ex * ex + ey * ey + ez * ez), CHUNK_MAX_ANGLE);
      this.q.setFromAxisAngle(this.a.set(this.axis[i3]!, this.axis[i3 + 1]!, this.axis[i3 + 2]!), this.ang[i]!);
      this.s.set(sx * shrink, sy * shrink, sz * shrink);
      this.p.set(this.pos[i3]!, y, this.pos[i3 + 2]!);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.live = live;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export interface SharedFx { sparks: Particles; smoke: Particles; chunks: Chunks; updatedAt: number }

const shared = new WeakMap<THREE.Scene, SharedFx>();

/** The particle pools of `scene`, made on first use. */
export function sharedFx(scene: THREE.Scene): SharedFx {
  let s = shared.get(scene);
  if (!s) {
    s = { smoke: new Particles(scene, SMOKE, true), sparks: new Particles(scene, SPARKS, false), chunks: new Chunks(scene), updatedAt: -1 };
    shared.set(scene, s);
  }
  return s;
}

/** Steps the shared pools (Fx.update calls this once a frame). */
export function updateSharedFx(s: SharedFx, dt: number): void {
  s.sparks.update(dt);
  s.smoke.update(dt);
  s.chunks.update(dt);
}
