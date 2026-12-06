// Builds and draws the part-table models of shotmodels.ts (themed shots) and
// pickups3d.ts (pickups). A model becomes two merged geometries: its lit parts
// (flat-shaded Lambert) and its glow parts (unlit). Vertex colours carry the
// fixed colours; parts coloured 'p'/'s' take the instance colour (the shot's
// primary), so one geometry serves every gun. A per-instance `iPulse` scales a
// layer's brightness (glows pulse, a bounce flashes).
//
// ModelLayer keeps one InstancedMesh pair per model, made on first use, each
// with `cap` slots; begin() / add() / end() per frame allocates nothing.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ModelPart, ShotModel } from './shotmodels';

/** One unit primitive per shape (size 1, centred), low-poly. */
function primitive(s: ModelPart['s']): THREE.BufferGeometry {
  switch (s) {
    case 'box': return new THREE.BoxGeometry(1, 1, 1);
    case 'ball': return new THREE.IcosahedronGeometry(0.5, 1);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 7);
    case 'cyl': return new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
    case 'gem': return new THREE.OctahedronGeometry(0.5, 0);
    case 'tet': return new THREE.TetrahedronGeometry(0.5, 0);
    case 'ring': return new THREE.TorusGeometry(0.42, 0.08, 4, 12).rotateX(Math.PI / 2).scale(1, 1 / 0.16, 1);
    case 'wedge': {
      const g = new THREE.BoxGeometry(1, 1, 1);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      // Pinch the top front edge back: a ramp falling toward +z.
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getZ(i) > 0) p.setZ(i, -0.5);
      return g;
    }
  }
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();

/** A part's geometry, placed, with its colour and tint flag baked into vertex attributes. */
function partGeometry(p: ModelPart): THREE.BufferGeometry {
  const raw = primitive(p.s);
  const g = raw.index ? raw.toNonIndexed() : raw;
  // The ring primitive is scaled so h means its tube thickness.
  const sy = p.s === 'ring' ? p.h * 0.16 : p.h;
  tmpM.compose(tmpP.set(p.x ?? 0, p.y ?? 0, p.z ?? 0), tmpQ.setFromEuler(tmpE.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0)), tmpS.set(p.w, sy, p.d));
  g.applyMatrix4(tmpM);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  const tint = new Float32Array(n);
  let t = 0;
  if (p.c === 'p') { tmpC.setRGB(1, 1, 1); t = 1; } else if (p.c === 's') { tmpC.setRGB(0.5, 0.5, 0.55); t = 1; } else tmpC.set(p.c);
  for (let i = 0; i < n; i++) { col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b; tint[i] = t; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
  g.deleteAttribute('uv');
  return g;
}

/** The merged lit and glow geometries of a model (either may be null when it has no such parts). */
export function modelGeometries(m: ShotModel): { lit: THREE.BufferGeometry | null; glow: THREE.BufferGeometry | null } {
  const lit: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  for (const p of m.parts) (p.glow ? glow : lit).push(partGeometry(p));
  const merge = (gs: THREE.BufferGeometry[]) => {
    if (gs.length === 0) return null;
    const g = mergeGeometries(gs);
    g.computeVertexNormals();
    return g;
  };
  return { lit: merge(lit), glow: merge(glow) };
}

/** Patches a material so 'p'/'s' parts take the instance colour, the rest keep theirs, and iPulse scales it. */
function patch<M extends THREE.Material>(mat: M): M {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTint;\nattribute float iPulse;')
      .replace('#include <color_vertex>', THREE.ShaderChunk.color_vertex
        .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb = mix(vColor.rgb, vColor.rgb * instanceColor.rgb, aTint) * iPulse;'));
  };
  mat.customProgramCacheKey = () => 'partmodel';
  return mat;
}

let litMat: THREE.MeshLambertMaterial | null = null;
let glowMat: THREE.MeshBasicMaterial | null = null;
/** The shared materials for every part model. */
export function modelMaterials(): { lit: THREE.MeshLambertMaterial; glow: THREE.MeshBasicMaterial } {
  litMat ??= patch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  glowMat ??= patch(new THREE.MeshBasicMaterial({ vertexColors: true }));
  return { lit: litMat, glow: glowMat };
}

function finish(mesh: THREE.InstancedMesh, n: number): void {
  mesh.count = n;
  mesh.visible = n > 0;
  if (n === 0) return;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;
  (mesh.geometry.getAttribute('iPulse') as THREE.InstancedBufferAttribute).needsUpdate = true;
}

interface Slot { lit: THREE.InstancedMesh | null; glow: THREE.InstancedMesh | null; litPulse: Float32Array | null; glowPulse: Float32Array | null; n: number }

/** Instanced draws of part models, one mesh pair per model, made on first use. */
export class ModelLayer {
  private readonly slots = new Map<ShotModel, Slot>();
  private readonly used: Slot[] = [];
  private readonly white = new THREE.Color(1, 1, 1);

  constructor(private readonly scene: THREE.Scene, private readonly cap: number, private readonly order = 0) {}

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material): { mesh: THREE.InstancedMesh; pulse: Float32Array } {
    const pulse = new Float32Array(this.cap).fill(1);
    const g = geo.clone();
    const a = new THREE.InstancedBufferAttribute(pulse, 1);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPulse', a);
    const mesh = new THREE.InstancedMesh(g, mat, this.cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, this.white);
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = this.order;
    this.scene.add(mesh);
    return { mesh, pulse };
  }

  /** Makes a model's meshes now (prewarm), instead of on its first shot. */
  prepare(m: ShotModel): void {
    if (this.slots.has(m)) return;
    const geo = modelGeometries(m);
    const mats = modelMaterials();
    const lit = geo.lit ? this.mesh(geo.lit, mats.lit) : null;
    const glow = geo.glow ? this.mesh(geo.glow, mats.glow) : null;
    this.slots.set(m, { lit: lit?.mesh ?? null, glow: glow?.mesh ?? null, litPulse: lit?.pulse ?? null, glowPulse: glow?.pulse ?? null, n: 0 });
  }

  begin(): void {
    for (const s of this.used) s.n = 0;
  }

  /** One instance of model `m` with matrix `mat`, tint `color` (for 'p'/'s' parts), lit brightness and glow brightness. */
  add(m: ShotModel, mat: THREE.Matrix4, color: THREE.Color, bright = 1, glow = 1): void {
    let s = this.slots.get(m);
    if (!s) { this.prepare(m); s = this.slots.get(m)!; }
    if (s.n >= this.cap) return;
    if (s.n === 0 && !this.used.includes(s)) this.used.push(s);
    const i = s.n++;
    if (s.lit) { s.lit.setMatrixAt(i, mat); s.lit.setColorAt(i, color); s.litPulse![i] = bright; }
    if (s.glow) { s.glow.setMatrixAt(i, mat); s.glow.setColorAt(i, color); s.glowPulse![i] = glow; }
  }

  end(): void {
    for (const s of this.used) {
      if (s.lit) finish(s.lit, s.n);
      if (s.glow) finish(s.glow, s.n);
    }
  }

  /** Instances drawn this frame across all models (for checks). */
  get drawn(): number {
    let n = 0;
    for (const s of this.used) n += s.n;
    return n;
  }
}
