// The live shots, drawn from the sim's shot list each frame. Each shot is drawn
// by its own recipe (so a child gun's shots look like the child), in the style
// shotstyle.ts reads from it: plasma balls in glow shells, bombs with lit fuses,
// finned rockets with exhaust, spinning saw blades, glowing crystals, tumbling
// blocks, and glyph cards (the recipe's characters from a canvas atlas: letters
// take the shot colour, emoji keep their own). Every moving shot leaves a
// tapered tracer (a beam gun's is long and in its primary colour), and some
// leave particles: smoke and fire behind rockets, fuse sparks, flames, frost or
// sparks by what the shot does on hit (budgeted per frame).
//
// Flights add their own look on top (flightfx.ts): a phasing shot is a ghost in a
// wire shell with fading echoes, flickering and rippling while inside a solid; an
// accelerating shot drags a streak that stretches and heats to white with the speed
// it gains; an airdrop shot marks its landing spot on the floor with a ring that
// tightens and blinks faster as it falls, under a sky beam, and bursts on impact.
// `onCue` hears an airdrop start to fall and land, and a phasing shot enter a solid.
//
// One InstancedMesh per piece (capacity LIMITS.maxLive each); glyphs use one
// instanced billboard mesh. sync() allocates nothing.

import * as THREE from 'three';
import { LIMITS } from '../../recipe/schema';
import type { AABB, Shot, Vec3 } from '../../sim/types';
import { FLIGHT_ACCELERATING, FLIGHT_AIRDROP, FLIGHT_PHASING } from '../../sim/flight';
import { accelHeat, accelStreak, airdropMarker, fallSeconds, floorBelow, insideSolid, phaseVisible } from './flightfx';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorOf, type ShotDrawer } from './scene';
import { sharedFx, type SharedFx } from './particles';
import { shotLookOf, type ShotLook } from './shotstyle';
import { BLEND_M, beamLength, endOnWidth, muzzleBlend, nearScale } from './muzzleblend';

const CAP = LIMITS.maxLive;
const HOSTILE = '#ff3030';
const HOSTILE_STREAK = '#ff9a30';
/** A gun shot at least this fast (m/s) draws a long, bright bullet streak. */
const FAST_TRACER = 60;


// Glyph atlas: GRID × GRID cells of CELL_PX on one canvas.
const GRID = 16;
const CELL_PX = 64;
/** Drawn for a glyph shot whose recipe has no glyph. */
const DEFAULT_GLYPH = '✶';
const EMOJI = /\p{Extended_Pictographic}/u;

const GLYPH_VERT = /* glsl */ `
attribute vec3 aOffset;
attribute float aSize;
attribute float aSpin;
attribute vec2 aCell;
attribute vec4 aColor;
uniform float uCell;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
  float c = cos(aSpin);
  float s = sin(aSpin);
  vec2 p = position.xy;
  mv.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y) * aSize;
  gl_Position = projectionMatrix * mv;
  vUv = aCell + uv * uCell;
  vColor = aColor;
}`;

const GLYPH_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  if (t.a < 0.15) discard;
  gl_FragColor = vec4(mix(t.rgb, t.rgb * vColor.rgb, vColor.a), t.a);
  #include <colorspace_fragment>
}`;

/** Characters drawn into atlas cells on first use; when full, the oldest cell is redrawn. */
class GlyphAtlas {
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cells = new Map<string, number>();
  private readonly order: string[] = [];
  /** Per glyph: 1 when it should take the shot colour (not an emoji). */
  readonly tint = new Map<string, number>();

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = GRID * CELL_PX;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  /** The atlas cell index for `g`, drawing it if needed. */
  cell(g: string): number {
    const known = this.cells.get(g);
    if (known !== undefined) return known;
    let i: number;
    if (this.order.length < GRID * GRID) {
      i = this.order.length;
    } else {
      const old = this.order.shift()!;
      i = this.cells.get(old)!;
      this.cells.delete(old);
    }
    this.order.push(g);
    this.cells.set(g, i);
    this.draw(g, i);
    return i;
  }

  private draw(g: string, i: number): void {
    const x = (i % GRID) * CELL_PX;
    const y = Math.floor(i / GRID) * CELL_PX;
    const c = this.ctx;
    c.clearRect(x, y, CELL_PX, CELL_PX);
    const emoji = EMOJI.test(g);
    const chars = Array.from(g).length;
    const px = Math.round(CELL_PX * (chars > 1 && !emoji ? 0.5 : 0.72));
    c.font = `bold ${px}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const cx = x + CELL_PX / 2;
    const cy = y + CELL_PX / 2 + px * 0.04;
    if (!emoji) {
      c.lineWidth = CELL_PX * 0.09;
      c.strokeStyle = 'rgba(0,0,0,0.85)';
      c.strokeText(g, cx, cy, CELL_PX - 4);
    }
    c.fillStyle = '#ffffff';
    c.fillText(g, cx, cy, CELL_PX - 4);
    this.tint.set(g, emoji ? 0 : 1);
    this.texture.needsUpdate = true;
  }
}

class GlyphLayer {
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly offset = new Float32Array(CAP * 3);
  private readonly size = new Float32Array(CAP);
  private readonly spin = new Float32Array(CAP);
  private readonly cellUv = new Float32Array(CAP * 2);
  private readonly color = new Float32Array(CAP * 4);
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];
  private readonly atlas = new GlyphAtlas();
  private n = 0;

  constructor(scene: THREE.Scene) {
    const plane = new THREE.PlaneGeometry(1, 1);
    this.geo.index = plane.index;
    this.geo.setAttribute('position', plane.getAttribute('position'));
    this.geo.setAttribute('uv', plane.getAttribute('uv'));
    const add = (name: string, arr: Float32Array, k: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, k);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      this.attrs.push(a);
    };
    add('aOffset', this.offset, 3);
    add('aSize', this.size, 1);
    add('aSpin', this.spin, 1);
    add('aCell', this.cellUv, 2);
    add('aColor', this.color, 4);
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: GLYPH_VERT,
      fragmentShader: GLYPH_FRAG,
      uniforms: { uAtlas: { value: this.atlas.texture }, uCell: { value: 1 / GRID } },
      transparent: true,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  begin(): void { this.n = 0; }

  add(s: Shot, at: THREE.Vector3, radius: number, color: THREE.Color): void {
    if (this.n >= CAP) return;
    const i = this.n++;
    const g = s.recipe.projectile.glyph || DEFAULT_GLYPH;
    const cell = this.atlas.cell(g);
    this.offset[i * 3] = at.x;
    this.offset[i * 3 + 1] = at.y;
    this.offset[i * 3 + 2] = at.z;
    // The card is a little larger than the hit sphere so the character reads.
    this.size[i] = radius * 2.6;
    this.spin[i] = Math.sin(s.age * 6 + s.id) * 0.35;
    this.cellUv[i * 2] = (cell % GRID) / GRID;
    this.cellUv[i * 2 + 1] = 1 - (Math.floor(cell / GRID) + 1) / GRID;
    this.color[i * 4] = color.r;
    this.color[i * 4 + 1] = color.g;
    this.color[i * 4 + 2] = color.b;
    this.color[i * 4 + 3] = this.atlas.tint.get(g) ?? 1;
  }

  end(): void {
    this.geo.instanceCount = this.n;
    if (this.n > 0) for (const a of this.attrs) a.needsUpdate = true;
  }
}

/** One instanced mesh per drawn piece, capacity CAP; hidden while empty. */
function instanced(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, order = 0): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, CAP);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, colorOf('#ffffff')); // creates instanceColor
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}

const additive = (opacity: number) => new THREE.MeshBasicMaterial({
  transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
});

/** A rocket along +z, length 1 from z = -0.5 to 0.5: body, nose cone and four fins. */
function rocketGeometry(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.22, 0.22, 0.7, 8).rotateX(Math.PI / 2).translate(0, 0, -0.05);
  const nose = new THREE.ConeGeometry(0.22, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, 0.45);
  const parts: THREE.BufferGeometry[] = [body, nose];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.BoxGeometry(0.04, 0.26, 0.22).translate(0, 0.28, -0.32).rotateZ((i * Math.PI) / 2);
    parts.push(fin);
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  g.computeVertexNormals();
  return g;
}

/** A flat saw blade in the xz plane, radius 1: a toothed disc. */
function bladeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const TEETH = 10;
  for (let i = 0; i < TEETH * 2; i++) {
    const a = (i / (TEETH * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 1 : 0.78;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.22, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -0.06).rotateX(Math.PI / 2);
  return g;
}

/** A tracer: a tapered bar from z = 0 (wide, at the shot) to z = 1 (a point, behind it). */
export function tracerGeometry(): THREE.BufferGeometry {
  // The cone's point (+y) turned to +z, its base to z = 0 at the shot. (Turned the other
  // way the wide end sat behind the shot, where it bloomed over the crosshair.)
  return new THREE.CylinderGeometry(0, 0.5, 1, 4, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5);
}

/** A little quad drone, radius about 1: a body, four arms and rotors. */
function droneGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(0.8, 0.35, 0.8)];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    parts.push(new THREE.BoxGeometry(0.9, 0.08, 0.12).translate(0.55, 0, 0).rotateY(a));
    parts.push(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 8).translate(Math.cos(a) * 0.95, 0.12, -Math.sin(a) * 0.95));
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  g.computeVertexNormals();
  return g;
}

/** A funnel, narrow at the bottom (y = -1) and wide at the top (y = 1), open. */
function funnelGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1, 0.2, 2, 10, 3, true);
}

/** Spawns of trail particles allowed per frame across all shots. */
const TRAIL_BUDGET = 160;
/** Trail particles are not spawned within this distance of the eye, m. */
const TRAIL_NEAR_M = 2.5;
/** Slots for the per-shot muzzle gap, indexed by shot id (a power of two well above LIMITS.maxLive). */
const SLOTS = 2048;
/** Flight looks tracked per shot (airdrop and phasing cues), at most this many at once. */
const TRACK_CAP = 256;
const FLIGHT_LOOKS = FLIGHT_PHASING | FLIGHT_ACCELERATING | FLIGHT_AIRDROP;
/** An airdrop shot that vanishes within this height of the floor under it has landed (or struck something low). */
const AIRDROP_LAND_M = 4;

/** Moments the shot layer hears (main.ts turns them into sound and effects). Positions are scratch: copy to keep. */
export interface ShotCues {
  airdropFall(pos: Vec3, fallS: number): void;
  airdropLand(pos: Vec3, css: string): void;
  phaseEnter(pos: Vec3, css: string): void;
}

export class ShotLayer implements ShotDrawer {
  private readonly plasmaCore: THREE.InstancedMesh;
  private readonly plasmaGlow: THREE.InstancedMesh;
  private readonly bomb: THREE.InstancedMesh;
  private readonly fuse: THREE.InstancedMesh;
  private readonly rocket: THREE.InstancedMesh;
  private readonly flame: THREE.InstancedMesh;
  private readonly blade: THREE.InstancedMesh;
  private readonly bladeGlow: THREE.InstancedMesh;
  private readonly crystal: THREE.InstancedMesh;
  private readonly block: THREE.InstancedMesh;
  private readonly tracerCore: THREE.InstancedMesh;
  private readonly tracerGlow: THREE.InstancedMesh;
  private readonly mine: THREE.InstancedMesh;
  private readonly band: THREE.InstancedMesh;
  private readonly rock: THREE.InstancedMesh;
  private readonly funnel: THREE.InstancedMesh;
  private readonly drone: THREE.InstancedMesh;
  private readonly bubble: THREE.InstancedMesh;
  // Flight looks.
  private readonly ghost: THREE.InstancedMesh;
  private readonly ghostShell: THREE.InstancedMesh;
  private readonly streak: THREE.InstancedMesh;
  private readonly marker: THREE.InstancedMesh;
  private readonly skyBeam: THREE.InstancedMesh;
  private readonly all: THREE.InstancedMesh[];
  private readonly n = new Map<THREE.InstancedMesh, number>();
  private readonly glyphs: GlyphLayer;
  private readonly fx: SharedFx;
  private frame = 0;
  private budget = 0;

  // Per-shot muzzle gap (muzzleblend.ts), by shot id & (SLOTS - 1): the id held, the gap, and
  // the barrel point the shot left from (its tracer runs back to it while the gap closes).
  private readonly slotId = new Int32Array(SLOTS).fill(-1);
  private readonly gap = new Float32Array(SLOTS * 3);
  private readonly birth = new Float32Array(SLOTS * 3);
  /** The slot of the shot being drawn (set by blendFromMuzzle). */
  private slot = 0;
  private readonly eye = new THREE.Vector3();
  private readonly muzzleW = new THREE.Vector3();
  private hasMuzzle = false;
  private readonly view = new THREE.Vector3();

  /** The level's solids (phasing flicker, airdrop floor); set by setSolids. */
  private solids: readonly AABB[] = [];
  /** Listener for airdrop and phasing moments. */
  onCue: ShotCues | null = null;
  private time = 0;
  // Per-shot flight tracking by shot id & (SLOTS - 1): the id held, its flight bits, the
  // frame it was last drawn, whether it is inside a solid, where it was, its colour.
  private readonly trackId = new Int32Array(SLOTS).fill(-1);
  private readonly trackFlags = new Uint16Array(SLOTS);
  private readonly trackSeen = new Int32Array(SLOTS);
  private readonly trackInside = new Uint8Array(SLOTS);
  private readonly trackPos = new Float32Array(SLOTS * 3);
  private readonly trackCss: string[] = new Array<string>(SLOTS).fill('#ffffff');
  private readonly tracked = new Int32Array(TRACK_CAP);
  private nTracked = 0;
  private readonly cuePos: Vec3 = [0, 0, 0];
  private readonly up = new THREE.Vector3(0, 1, 0);

  // Scratch, reused every frame.
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3(0, 0, 1);
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly bombDark = new THREE.Color(0x24242c);
  private readonly smokeC = new THREE.Color(0.55, 0.55, 0.58);

  constructor(scene: THREE.Scene) {
    this.fx = sharedFx(scene);
    const lit = () => new THREE.MeshLambertMaterial({ flatShading: true });
    this.plasmaCore = instanced(scene, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), 4);
    this.plasmaGlow = instanced(scene, new THREE.IcosahedronGeometry(1, 1), additive(0.45), 5);
    this.bomb = instanced(scene, new THREE.IcosahedronGeometry(1, 1), lit());
    this.fuse = instanced(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    this.rocket = instanced(scene, rocketGeometry(), lit());
    this.flame = instanced(scene, new THREE.ConeGeometry(0.5, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.5), additive(0.9), 5);
    this.blade = instanced(scene, bladeGeometry(), new THREE.MeshLambertMaterial({ flatShading: true, emissive: 0x202020 }));
    this.bladeGlow = instanced(scene, new THREE.TorusGeometry(1.02, 0.07, 4, 20).rotateX(Math.PI / 2), additive(0.9), 5);
    this.crystal = instanced(scene, new THREE.OctahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true, emissive: 0x404040 }));
    this.block = instanced(scene, new THREE.BoxGeometry(1.5, 1.5, 1.5), lit());
    // The core is drawn solid (not added) so it reads against a bright sky or floor too.
    this.tracerCore = instanced(scene, tracerGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }), 6);
    this.tracerGlow = instanced(scene, tracerGeometry(), additive(0.35), 6);
    this.mine = instanced(scene, new THREE.CylinderGeometry(1, 1.15, 0.45, 8), lit());
    this.band = instanced(scene, new THREE.TorusGeometry(1.02, 0.12, 4, 16).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial());
    this.rock = instanced(scene, new THREE.DodecahedronGeometry(1, 0), lit());
    this.funnel = instanced(scene, funnelGeometry(), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, wireframe: true,
    }), 5);
    this.drone = instanced(scene, droneGeometry(), lit());
    this.bubble = instanced(scene, new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({
      transparent: true, opacity: 0.35, depthWrite: false, emissive: 0x203040,
    }), 5);
    this.ghost = instanced(scene, new THREE.IcosahedronGeometry(1, 1), additive(0.4), 6);
    this.ghostShell = instanced(scene, new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({
      // Seen through walls: a phasing shot stays readable while it is inside or behind one.
      transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, wireframe: true,
    }), 6);
    this.streak = instanced(scene, tracerGeometry(), additive(0.6), 6);
    this.marker = instanced(scene, new THREE.RingGeometry(0.82, 1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }), 3);
    this.skyBeam = instanced(scene, new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }), 5);
    this.all = [this.plasmaCore, this.plasmaGlow, this.bomb, this.fuse, this.rocket, this.flame, this.blade, this.bladeGlow,
      this.crystal, this.block, this.tracerCore, this.tracerGlow, this.mine, this.band, this.rock, this.funnel, this.drone, this.bubble,
      this.ghost, this.ghostShell, this.streak, this.marker, this.skyBeam];
    this.glyphs = new GlyphLayer(scene);
  }

  /**
   * A gun's own shot (depth 1, not hostile) is remembered the first time it is drawn: the gap
   * from where the sim spawned it to the gun's muzzle. Moves this.p by what is left of the
   * gap and returns true for such a shot (its tracer may then run back to the barrel).
   */
  private blendFromMuzzle(s: Shot, speed: number): boolean {
    if (s.hostile || s.depth !== 1) return false;
    const k = s.id & (SLOTS - 1);
    this.slot = k;
    const i = k * 3;
    if (this.slotId[k] !== s.id) {
      this.slotId[k] = s.id;
      if (!this.hasMuzzle || s.age > 0.12) { this.gap[i] = this.gap[i + 1] = this.gap[i + 2] = 0; return false; }
      // Where the sim spawned it: back along its flight (exact for a straight shot).
      const bx = s.pos[0] - s.vel[0] * s.age, by = s.pos[1] - s.vel[1] * s.age, bz = s.pos[2] - s.vel[2] * s.age;
      this.gap[i] = this.muzzleW.x - bx; this.gap[i + 1] = this.muzzleW.y - by; this.gap[i + 2] = this.muzzleW.z - bz;
      this.birth[i] = this.muzzleW.x; this.birth[i + 1] = this.muzzleW.y; this.birth[i + 2] = this.muzzleW.z;
    }
    if (this.gap[i] === 0 && this.gap[i + 1] === 0 && this.gap[i + 2] === 0) return false;
    const b = muzzleBlend(s.age, speed * s.age);
    this.p.x += this.gap[i]! * b; this.p.y += this.gap[i + 1]! * b; this.p.z += this.gap[i + 2]! * b;
    return true;
  }

  /** The level's solids: a phasing shot flickers inside them, an airdrop marks the floor on top of them. */
  setSolids(solids: readonly AABB[]): void {
    this.solids = solids;
  }

  /** Adds one instance to `mesh` with the current scratch matrix. */
  private put(mesh: THREE.InstancedMesh, color: THREE.Color): void {
    const k = this.n.get(mesh) ?? 0;
    if (k >= CAP) return;
    mesh.setMatrixAt(k, this.m);
    mesh.setColorAt(k, color);
    this.n.set(mesh, k + 1);
  }

  /**
   * Draws `shots`. `eye` is the camera's position this frame; `muzzle` the gun's muzzle in
   * the world (null: no gun in view, shots are drawn where they are).
   */
  sync(shots: Shot[], eye?: THREE.Vector3, muzzle?: THREE.Vector3 | null): void {
    if (eye) this.eye.copy(eye);
    this.hasMuzzle = !!muzzle;
    if (muzzle) this.muzzleW.copy(muzzle);
    for (const mesh of this.all) this.n.set(mesh, 0);
    this.glyphs.begin();
    this.frame++;
    this.budget = TRAIL_BUDGET;
    this.time = performance.now() / 1000;

    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]!;
      if (s.dead) continue;
      const r = s.recipe;
      const look = shotLookOf(r);
      const color = this.c.copy(colorOf(s.hostile ? HOSTILE : r.look.primary));
      const second = this.c2.copy(colorOf(s.hostile ? HOSTILE_STREAK : r.look.secondary));
      const vx = s.vel[0], vy = s.vel[1], vz = s.vel[2];
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (speed > 1e-4) this.dir.set(vx / speed, vy / speed, vz / speed);
      else this.dir.set(0, 0, -1);
      this.p.set(s.pos[0], s.pos[1], s.pos[2]);
      // A gun's own shot is drawn from the barrel at first (muzzleblend.ts); `fromGun` while it is.
      // An airdrop shot starts in the sky, not at the barrel.
      const flight = s.hostile ? 0 : s.flightFlags & FLIGHT_LOOKS;
      const fromGun = (flight & FLIGHT_AIRDROP) === 0 && this.blendFromMuzzle(s, speed);
      // Right against the eye a shot is drawn smaller, so it never fills the view as it leaves the barrel.
      const rad = s.radius * nearScale(this.p.distanceTo(this.eye));
      // A phasing shot inside a solid flickers: its body shows on alternate beats.
      const inside = (flight & FLIGHT_PHASING) !== 0 && insideSolid(this.solids, this.p.x, this.p.y, this.p.z);
      const hideBody = inside && !phaseVisible(this.time, s.id);

      if (!hideBody) switch (look.style) {
        case 'glyph':
          this.glyphs.add(s, this.p, rad, color);
          break;
        case 'plasma':
        case 'beam': {
          // Core: near-white, a little stretched along the flight; glow: the shot colour, bigger, pulsing.
          this.q.setFromUnitVectors(this.fwd, this.dir);
          const stretch = 1 + Math.min(1.5, speed * 0.012);
          this.sc.set(rad * 0.75, rad * 0.75, rad * 0.75 * stretch);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaCore, this.white.setRGB(1, 1, 1).lerp(color, 0.25));
          const pulse = rad * (1.6 + 0.2 * Math.sin(s.age * 30 + s.id));
          this.sc.set(pulse, pulse, pulse * stretch);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaGlow, color);
          break;
        }
        case 'mine': {
          // A puck lying flat; once stuck it blinks red (faster as its life runs out).
          this.q.setFromEuler(this.e.set(0, s.id, 0));
          this.sc.set(rad * 1.1, rad * 1.1, rad * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.mine, color);
          const life = r.projectile.lifeS;
          const rate = s.stuck ? 3 + 9 * Math.min(1, s.age / Math.max(0.1, life)) : 0;
          const on = !s.stuck || Math.sin(s.age * rate * Math.PI * 2) > 0;
          const f = on ? rad * (s.stuck ? 0.4 : 0.25) : 0.0001;
          this.p2.set(this.p.x, this.p.y + rad * 0.32, this.p.z);
          this.sc.set(f, f * 0.6, f);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.fuse, this.white.setRGB(1, 0.15, 0.1));
          if (s.stuck && on) {
            const g = rad * 1.6;
            this.sc.set(g, g * 0.5, g);
            this.m.compose(this.p2, this.q, this.sc);
            this.put(this.plasmaGlow, this.white.setRGB(1, 0.1, 0.05));
          }
          break;
        }
        case 'nuke': {
          // A fat bomb with tail fins' band glowing in the secondary colour, and a fuse.
          this.q.setFromEuler(this.e.set(s.age * 1.5 + s.id, s.age, 0));
          this.sc.set(rad * 1.15, rad * 1.3, rad * 1.15);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.bomb, this.white.copy(this.bombDark).lerp(color, 0.5));
          this.sc.set(rad * 1.2, rad * 1.2, rad * 1.2);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.band, second);
          const f = rad * (0.25 + 0.1 * Math.random());
          this.p2.set(this.p.x, this.p.y + rad * 1.35, this.p.z);
          this.sc.set(f, f, f);
          this.m.compose(this.p2, this.q.identity(), this.sc);
          this.put(this.fuse, this.white.setRGB(1, 0.9, 0.4));
          break;
        }
        case 'meteor': {
          // A tumbling rock inside a fire shell stretched back along its fall.
          this.q.setFromEuler(this.e.set(s.age * 4 + s.id, s.age * 3, 0));
          this.sc.set(rad, rad, rad);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.rock, this.white.setRGB(0.35, 0.25, 0.2));
          this.q.setFromUnitVectors(this.fwd, this.dir);
          const g = rad * (1.5 + 0.2 * Math.random());
          this.sc.set(g, g, g * 1.8);
          this.p2.copy(this.p).addScaledVector(this.dir, -rad * 0.5);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.plasmaGlow, this.white.setRGB(1, 0.45, 0.1));
          break;
        }
        case 'vortex': {
          // A spinning funnel standing upright, wobbling.
          this.q.setFromEuler(this.e.set(0.15 * Math.sin(s.age * 5 + s.id), s.age * 14, 0.15 * Math.cos(s.age * 4)));
          this.sc.set(rad * 1.6, rad * 2.2, rad * 1.6);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.funnel, color);
          this.q.setFromEuler(this.e.set(0, -s.age * 20, 0));
          this.sc.set(rad * 1.1, rad * 1.6, rad * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.funnel, second);
          break;
        }
        case 'bubble': {
          const w = 1 + 0.08 * Math.sin(s.age * 9 + s.id);
          this.sc.set(rad * w, rad / w, rad * w);
          this.m.compose(this.p, this.q.identity(), this.sc);
          this.put(this.bubble, color);
          const h = rad * 0.25;
          this.p2.set(this.p.x - rad * 0.4, this.p.y + rad * 0.45, this.p.z);
          this.sc.set(h, h, h);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.plasmaCore, this.white.setRGB(1, 1, 1));
          break;
        }
        case 'drone': {
          // Level, facing its flight in yaw, banking a little; a glowing eye.
          const yaw = Math.atan2(this.dir.x, this.dir.z);
          this.q.setFromEuler(this.e.set(0.25, yaw, 0.2 * Math.sin(s.age * 6 + s.id), 'YXZ'));
          this.sc.set(rad, rad, rad);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.drone, color);
          const g = rad * (0.5 + 0.1 * Math.sin(s.age * 20));
          this.sc.set(g, g, g);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaGlow, second);
          break;
        }
        case 'bomb': {
          this.q.setFromEuler(this.e.set(s.age * 3 + s.id, s.age * 2, 0));
          this.sc.set(rad * 1.15, rad * 1.15, rad * 1.15);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.bomb, this.white.copy(this.bombDark).lerp(color, 0.25));
          // Fuse spark on top, flickering.
          const f = rad * (0.28 + 0.12 * Math.random());
          this.p2.set(this.p.x, this.p.y + rad * 1.2, this.p.z);
          this.sc.set(f, f, f);
          this.m.compose(this.p2, this.q.identity(), this.sc);
          this.put(this.fuse, this.white.setRGB(1, 0.85 + Math.random() * 0.15, 0.4));
          break;
        }
        case 'rocket': {
          this.q.setFromUnitVectors(this.fwd, this.dir);
          this.q.multiply(this.q2.setFromAxisAngle(this.fwd, s.age * 8));
          const len = Math.max(0.35, rad * 3.2);
          this.sc.set(len, len, len);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.rocket, color);
          const fl = len * (0.5 + Math.random() * 0.4);
          this.p2.copy(this.p).addScaledVector(this.dir, -len * 0.5);
          this.sc.set(len * 0.32, len * 0.32, fl);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.flame, this.white.setRGB(1, 0.6, 0.2));
          break;
        }
        case 'blade': {
          // Flat to the world, a little tilted, spinning fast.
          this.q.setFromEuler(this.e.set(0.2 * Math.sin(s.id), s.age * 30, 0.15 * Math.cos(s.id)));
          this.sc.set(rad * 1.1, rad * 1.1, rad * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.blade, second);
          this.put(this.bladeGlow, color);
          break;
        }
        case 'crystal': {
          this.q.setFromUnitVectors(this.fwd, this.dir);
          this.q.multiply(this.q2.setFromAxisAngle(this.fwd, s.age * 5 + s.id));
          const stretch = 2.4 + Math.min(2, speed * 0.02);
          this.sc.set(rad * 0.6, rad * 0.6, rad * stretch);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.crystal, color);
          this.sc.set(rad * 1.1, rad * 1.1, rad * stretch * 1.2);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaGlow, color);
          break;
        }
        case 'block':
          this.q.setFromEuler(this.e.set(s.age * 7 + s.id, s.age * 5, s.age * 3));
          this.sc.set(rad, rad, rad);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.block, color);
          break;
      }

      // Tracer: from the shot back along its path (back toward the barrel while it leaves the gun),
      // no longer than the path so far; thinned when seen end-on so it never blooms over the crosshair.
      if (speed > 3) {
        const beam = look.style === 'beam';
        // Fast, bullet-like shots get a long, hot streak (hitscan feel); slow ones a short tail.
        const fast = !beam && !s.hostile && speed >= FAST_TRACER;
        const travelled = speed * s.age;
        let len = Math.min(travelled, beam ? beamLength(speed, r.emitter.rate) : fast ? Math.min(9, speed * 0.085) + rad : Math.min(5, speed * 0.06) + rad);
        if (fromGun && (beam || travelled < 2 * BLEND_M)) {
          this.back.set(this.birth[this.slot * 3]! - this.p.x, this.birth[this.slot * 3 + 1]! - this.p.y, this.birth[this.slot * 3 + 2]! - this.p.z);
          const toBarrel = this.back.length();
          len = Math.min(len, toBarrel);
          if (toBarrel > 1e-4) this.back.multiplyScalar(1 / toBarrel);
          else this.back.copy(this.dir).negate();
        } else {
          this.back.copy(this.dir).negate();
        }
        if (len > 0.03) {
          this.view.copy(this.p).sub(this.eye);
          const vd = this.view.length();
          const endOn = endOnWidth(vd > 1e-4 ? this.back.dot(this.view) / vd : 1, vd);
          this.q.setFromUnitVectors(this.fwd, this.back);
          const w = (beam ? Math.max(rad, 0.06) * 1.2 : Math.max(rad * 0.9, fast ? 0.03 : 0.035)) * endOn;
          this.sc.set(w, w, len);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.tracerCore, this.white.setRGB(1, 1, 0.92).lerp(beam ? color : second, beam ? 0.45 : fast ? 0.15 : 0.3));
          this.sc.set(w * 3, w * 3, len * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.tracerGlow, fast ? this.white.copy(second).multiplyScalar(1.8) : beam ? color : second);
        }
      }

      if (flight !== 0) this.flight(s, flight, speed, rad, inside, color);

      // No trail puffs right in front of the eye (a rocket's smoke would fog the crosshair).
      if (look.trail !== 'none' && this.budget > 0 && this.p.distanceToSquared(this.eye) > TRAIL_NEAR_M * TRAIL_NEAR_M) this.trail(look.trail, s, color);
    }

    this.untrack();
    for (const mesh of this.all) this.finish(mesh, this.n.get(mesh) ?? 0);
    this.glyphs.end();
  }

  /** The flight looks for one shot (this.p, this.dir set); tracks it for its cues. */
  private flight(s: Shot, flight: number, speed: number, rad: number, inside: boolean, color: THREE.Color): void {
    const k = s.id & (SLOTS - 1);
    const fresh = this.trackId[k] !== s.id;
    if (fresh) {
      this.trackId[k] = s.id;
      this.trackFlags[k] = flight;
      this.trackInside[k] = 0;
      this.trackCss[k] = s.recipe.look.primary;
      if (this.nTracked < TRACK_CAP) this.tracked[this.nTracked++] = k;
    }
    this.trackSeen[k] = this.frame;
    this.trackPos[k * 3] = this.p.x; this.trackPos[k * 3 + 1] = this.p.y; this.trackPos[k * 3 + 2] = this.p.z;
    const glow = this.white;

    if (flight & FLIGHT_PHASING) {
      // A translucent ghost in a turning wire shell, with three fading echoes behind it.
      const flick = inside ? 0.8 + 0.4 * Math.random() : 1;
      this.q.setFromEuler(this.e.set(s.age * 3 + s.id, s.age * 4, 0));
      this.sc.setScalar(rad * 2.1 * flick);
      this.m.compose(this.p, this.q, this.sc);
      this.put(this.ghostShell, glow.copy(color).lerp(this.c2.setRGB(1, 1, 1), inside ? 0.7 : 0.35));
      this.sc.setScalar(rad * 1.45);
      this.m.compose(this.p, this.q.identity(), this.sc);
      this.put(this.ghost, glow.copy(color).lerp(this.c2.setRGB(0.8, 0.9, 1), 0.4));
      for (let e = 1; e <= 3; e++) {
        this.p2.copy(this.p).addScaledVector(this.dir, -(rad * 1.7 + Math.min(0.6, speed * 0.012)) * e);
        this.sc.setScalar(rad * (1.35 - 0.25 * e));
        this.m.compose(this.p2, this.q, this.sc);
        this.put(this.ghost, glow.copy(color).multiplyScalar(0.75 - 0.2 * e));
      }
      if (inside && !this.trackInside[k]) {
        this.cuePos[0] = this.p.x; this.cuePos[1] = this.p.y; this.cuePos[2] = this.p.z;
        this.onCue?.phaseEnter(this.cuePos, this.trackCss[k]!);
      }
      this.trackInside[k] = inside ? 1 : 0;
    }

    if (flight & FLIGHT_ACCELERATING) {
      // A streak dragged behind, longer and whiter with the speed gained, and a heating glow.
      const u = accelHeat(speed, s.recipe.projectile.speed);
      const st = accelStreak(u, rad);
      const len = Math.min(st.len, speed * s.age);
      this.c2.setRGB(1, 0.95, 0.8);
      if (len > 0.05) {
        this.back.copy(this.dir).negate();
        this.q.setFromUnitVectors(this.fwd, this.back);
        this.sc.set(st.width * 2, st.width * 2, len);
        this.m.compose(this.p, this.q, this.sc);
        this.put(this.streak, glow.copy(color).lerp(this.c2, st.hot).multiplyScalar(0.7 + 0.6 * u));
      }
      const g = rad * st.glow * (1 + 0.12 * Math.sin(s.age * 40 + s.id));
      this.sc.setScalar(g);
      this.m.compose(this.p, this.q.identity(), this.sc);
      this.put(this.plasmaGlow, glow.copy(color).lerp(this.c2, st.hot));
      if (u > 0.55) {
        // Past half speed a shock ring rides just behind the nose.
        this.q.setFromUnitVectors(this.up, this.dir);
        this.p2.copy(this.p).addScaledVector(this.dir, -rad * 1.4);
        this.sc.setScalar(rad * (1.1 + 1.2 * u));
        this.m.compose(this.p2, this.q, this.sc);
        this.put(this.band, glow.setRGB(1, 1, 1).multiplyScalar(0.4 + 0.6 * u));
      }
    }

    if (flight & FLIGHT_AIRDROP) {
      const floor = floorBelow(this.solids, this.p.x, this.p.y, this.p.z, 0);
      const above = this.p.y - floor;
      if (fresh) {
        this.cuePos[0] = this.p.x; this.cuePos[1] = floor; this.cuePos[2] = this.p.z;
        this.onCue?.airdropFall(this.cuePos, fallSeconds(above - s.radius, s.vel[1]));
      }
      // The floor marker: a ring closing in and blinking faster as the shot nears, and a dot.
      const mk = airdropMarker(above, rad);
      const on = Math.sin(this.time * Math.PI * 2 * mk.blinkHz + s.id) > -0.2;
      this.p2.set(this.p.x, floor + 0.04, this.p.z);
      this.sc.set(mk.radius, 1, mk.radius);
      this.m.compose(this.p2, this.q.identity(), this.sc);
      this.put(this.marker, glow.copy(color).lerp(this.c2.setRGB(1, 0.3, 0.2), 0.35).multiplyScalar(mk.alpha * (on ? 1 : 0.35)));
      this.sc.set(mk.radius * 0.3, 1, mk.radius * 0.3);
      this.m.compose(this.p2, this.q, this.sc);
      this.put(this.marker, glow.setRGB(1, 1, 1).multiplyScalar(mk.alpha * 0.7));
      // A faint column from the shot up into the sky, and a hot falling streak behind it.
      const beam = 7;
      this.p2.set(this.p.x, this.p.y + beam * 0.5, this.p.z);
      this.sc.set(rad * 0.55, beam, rad * 0.55);
      this.m.compose(this.p2, this.q, this.sc);
      this.put(this.skyBeam, glow.copy(color));
      const len = Math.min(speed * s.age, 3.5);
      if (len > 0.05) {
        this.q.setFromUnitVectors(this.fwd, this.up);
        this.sc.set(rad * 2.4, rad * 2.4, len);
        this.m.compose(this.p, this.q, this.sc);
        this.put(this.streak, glow.copy(color).lerp(this.c2.setRGB(1, 0.9, 0.7), 0.5));
      }
    }
  }

  /** Shots tracked for flight cues that were not drawn this frame are gone: an airdrop near the floor has landed. */
  private untrack(): void {
    for (let i = 0; i < this.nTracked;) {
      const k = this.tracked[i]!;
      if (this.trackSeen[k] === this.frame) { i++; continue; }
      if (this.trackFlags[k]! & FLIGHT_AIRDROP) {
        const x = this.trackPos[k * 3]!, y = this.trackPos[k * 3 + 1]!, z = this.trackPos[k * 3 + 2]!;
        const floor = floorBelow(this.solids, x, y, z, 0);
        if (y - floor < AIRDROP_LAND_M) {
          this.cuePos[0] = x; this.cuePos[1] = Math.max(floor, y - 0.2); this.cuePos[2] = z;
          this.onCue?.airdropLand(this.cuePos, this.trackCss[k]!);
        }
      }
      this.trackId[k] = -1;
      this.tracked[i] = this.tracked[--this.nTracked]!;
    }
  }

  /** Trail particles behind one shot, within the frame's budget. */
  private trail(kind: ShotLook['trail'], s: Shot, color: THREE.Color): void {
    const sp = this.fx.sparks;
    const x = this.p.x, y = this.p.y, z = this.p.z;
    const r = s.radius;
    const j = () => (Math.random() - 0.5) * r;
    switch (kind) {
      case 'smoke':
        this.fx.smoke.spawn(x - this.dir.x * r * 2, y - this.dir.y * r * 2, z - this.dir.z * r * 2, j(), 0.4, j(), this.smokeC,
          0.6 + Math.random() * 0.4, 0.25 + r, -0.3, 1.5, 3);
        this.white.setRGB(1, 0.6 + Math.random() * 0.3, 0.2);
        sp.spawn(x, y, z, -this.dir.x * 4 + j() * 6, -this.dir.y * 4 + j() * 6, -this.dir.z * 4 + j() * 6, this.white, 0.18, 0.09, 0, 3);
        this.budget -= 2;
        break;
      case 'fuse':
        this.white.setRGB(1, 0.8, 0.3);
        sp.spawn(x, y + r * 1.25, z, j() * 8, 2 + Math.random() * 2, j() * 8, this.white, 0.2, 0.05, 9, 1);
        this.budget--;
        break;
      case 'fire':
        if ((this.frame + s.id) % 2) break;
        this.white.setRGB(1, 0.35 + Math.random() * 0.4, 0.05);
        sp.spawn(x + j(), y + j(), z + j(), 0, 1 + Math.random(), 0, this.white, 0.3, 0.12 + r * 0.4, -2, 2, 0.2);
        this.budget--;
        break;
      case 'dust':
        if ((this.frame + s.id) % 2) break;
        this.white.copy(color).lerp(this.c2.setRGB(0.8, 0.8, 0.75), 0.6);
        this.fx.smoke.spawn(x + j() * 2, y - r, z + j() * 2, j() * 6, 1.5, j() * 6, this.white, 0.6, 0.15 + r * 0.4, -0.5, 1, 2);
        this.budget--;
        break;
      case 'frost':
        if ((this.frame + s.id) % 2) break;
        this.white.setRGB(0.7, 0.92, 1);
        sp.spawn(x + j(), y + j(), z + j(), j(), -0.3, j(), this.white, 0.45, 0.07 + r * 0.2, 1.5, 2, 0.5);
        this.budget--;
        break;
      case 'spark':
        if ((this.frame + s.id) % 3) break;
        this.white.copy(color).lerp(this.c2.setRGB(1, 1, 1), 0.5);
        sp.spawn(x, y, z, j() * 14, j() * 14, j() * 14, this.white, 0.12, 0.06, 0, 4);
        this.budget--;
        break;
      default:
        break;
    }
  }

  private finish(mesh: THREE.InstancedMesh, n: number): void {
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}
