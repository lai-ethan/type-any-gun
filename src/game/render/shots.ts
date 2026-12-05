// The live shots, drawn from the sim's shot list each frame. Each shot is drawn
// with its own recipe's projectile (so a child gun's shots look like the child):
//   sphere: a glowing ball that pulses; cube: a lit tumbling block; shard: a lit
//   crystal stretched along its velocity; disc: a spinning flat saucer; glyph: the
//   recipe's characters on a camera-facing card, from a canvas atlas (letters take
//   the shot colour, emoji keep their own).
// Every shot also leaves a streak behind it in the secondary colour; a beam
// gun's streak is a long bright line in the primary colour, so beams read as beams.
//
// One InstancedMesh per shape and one for the streaks (capacity LIMITS.maxLive
// each); glyphs use one instanced billboard mesh. sync() allocates nothing.

import * as THREE from 'three';
import { LIMITS, type Projectile } from '../../recipe/schema';
import type { Shot } from '../../sim/types';
import { colorOf, type ShotDrawer } from './scene';

const CAP = LIMITS.maxLive;
const HOSTILE = '#ff3030';
const HOSTILE_STREAK = '#ff9a30';

type MeshShape = Exclude<Projectile['shape'], 'glyph'>;
const MESH_SHAPES: readonly MeshShape[] = ['sphere', 'cube', 'shard', 'disc'];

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

  add(s: Shot, color: THREE.Color): void {
    if (this.n >= CAP) return;
    const i = this.n++;
    const g = s.recipe.projectile.glyph || DEFAULT_GLYPH;
    const cell = this.atlas.cell(g);
    this.offset[i * 3] = s.pos[0];
    this.offset[i * 3 + 1] = s.pos[1];
    this.offset[i * 3 + 2] = s.pos[2];
    // The card is a little larger than the hit sphere so the character reads.
    this.size[i] = s.radius * 2.6;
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

function instanced(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, CAP);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, colorOf('#ffffff')); // creates instanceColor
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

export class ShotLayer implements ShotDrawer {
  private readonly meshes: Record<MeshShape, THREE.InstancedMesh>;
  private readonly counts: Record<MeshShape, number> = { sphere: 0, cube: 0, shard: 0, disc: 0 };
  private readonly streaks: THREE.InstancedMesh;
  private streakCount = 0;
  private readonly glyphs: GlyphLayer;

  // Scratch, reused every frame.
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    const lit = () => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.35, metalness: 0.1, emissive: 0x222222 });
    this.meshes = {
      sphere: instanced(scene, new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial()),
      cube: instanced(scene, new THREE.BoxGeometry(1.5, 1.5, 1.5), lit()),
      shard: instanced(scene, new THREE.OctahedronGeometry(1, 0), lit()),
      disc: instanced(scene, new THREE.CylinderGeometry(1.3, 1.3, 0.28, 18), lit()),
    };
    // A unit box from z = 0 to z = 1, stretched behind each shot.
    const streakGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    this.streaks = instanced(scene, streakGeo, new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.glyphs = new GlyphLayer(scene);
  }

  sync(shots: Shot[]): void {
    const counts = this.counts;
    counts.sphere = 0; counts.cube = 0; counts.shard = 0; counts.disc = 0;
    this.streakCount = 0;
    this.glyphs.begin();

    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]!;
      if (s.dead) continue;
      const r = s.recipe;
      const shape = r.projectile.shape;
      const color = colorOf(s.hostile ? HOSTILE : r.look.primary);
      const vx = s.vel[0], vy = s.vel[1], vz = s.vel[2];
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (speed > 1e-4) this.dir.set(vx / speed, vy / speed, vz / speed);
      else this.dir.set(0, 0, -1);
      const rad = s.radius;
      this.p.set(s.pos[0], s.pos[1], s.pos[2]);

      if (shape === 'glyph') {
        this.glyphs.add(s, color);
      } else {
        const k = counts[shape];
        if (k < CAP) {
          switch (shape) {
            case 'sphere': {
              this.q.identity();
              const pulse = rad * (1 + 0.12 * Math.sin(s.age * 30 + s.id));
              this.sc.set(pulse, pulse, pulse);
              break;
            }
            case 'cube':
              this.q.setFromEuler(this.e.set(s.age * 7 + s.id, s.age * 5, s.age * 3));
              this.sc.set(rad, rad, rad);
              break;
            case 'shard': {
              // Points along its flight, rolling slowly.
              this.q.setFromUnitVectors(this.fwd, this.dir);
              this.q.multiply(this.q2.setFromAxisAngle(this.fwd, s.age * 4 + s.id));
              const stretch = 2.2 + Math.min(2, speed * 0.02);
              this.sc.set(rad * 0.55, rad * 0.55, rad * stretch);
              break;
            }
            case 'disc':
              // A saucer flat to the world, tilted a little, spinning fast.
              this.q.setFromEuler(this.e.set(0.25 * Math.sin(s.id), s.age * 22, 0.2 * Math.cos(s.id)));
              this.sc.set(rad, rad, rad);
              break;
          }
          this.m.compose(this.p, this.q, this.sc);
          const mesh = this.meshes[shape];
          mesh.setMatrixAt(k, this.m);
          mesh.setColorAt(k, color);
          counts[shape] = k + 1;
        }
      }

      // Streak: from the shot back along its path, no longer than the path so far.
      if (speed > 3 && this.streakCount < CAP) {
        const beam = r.emitter.kind === 'beam';
        const travelled = speed * s.age;
        const len = Math.min(travelled, beam ? 8 : Math.min(2, speed * 0.03) + rad);
        if (len > 0.02) {
          const w = beam ? rad * 0.9 : rad * 0.7;
          this.dir.negate();
          this.q.setFromUnitVectors(this.fwd, this.dir);
          this.sc.set(w, w, len);
          this.m.compose(this.p, this.q, this.sc);
          this.streaks.setMatrixAt(this.streakCount, this.m);
          this.streaks.setColorAt(this.streakCount, colorOf(s.hostile ? HOSTILE_STREAK : beam ? r.look.primary : r.look.secondary));
          this.streakCount++;
        }
      }
    }

    for (const shape of MESH_SHAPES) this.finish(this.meshes[shape], counts[shape]);
    this.finish(this.streaks, this.streakCount);
    this.glyphs.end();
  }

  private finish(mesh: THREE.InstancedMesh, n: number): void {
    mesh.count = n;
    if (n === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}
