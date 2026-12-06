// Impacts by what was hit (one pooled set per scene, impactFx(scene)):
//   - walls and floor: chips and dust in the surface's own colour, a pock mark
//     (bullets) or a scorch (energy, fire), a short flare for energy shots;
//   - enemy armour: sparks and chips in the enemy's own paint, thrown back at the shooter;
//   - a weak-point crit: a gold star flare, gold flakes and a gold fountain (always gold, always bigger);
//   - a shield plate: a hex ripple across the plate;
//   - fire: licking flame tongues, embers and a scorch; ice: shards and a frost patch on
//     the floor; shock: arcs that jump to the nearest metal (blocks, walls);
//   - a beam's end: a flare and a scorch where it touches;
//   - a themed shot's own pop (feathers for a chicken, peel for a banana: its trail colour).
// Nothing lands on lava (impactpool.overLava): no dust, no decal there.
// Decals are pooled per kind (DecalPool: the oldest recycles) and shrink away;
// flares, ripples and arcs are small fixed pools. Particles are the shared pools.
// Nothing allocates per frame.

import * as THREE from 'three';
import type { AABB, Vec3 } from '../../sim/types';
import { floorBelow } from './flightfx';
import { ARC_REACH_M, ARC_S, DecalPool, IMPACT_FLASH_S, RIPPLE_S, hitDebris, nearestMetal, overLava } from './impactpool';
import { sharedFx, type SharedFx } from './particles';
import { impactSurface } from './surface';

const DECALS_PER_KIND = 48;
const FLARES = 20;
const RIPPLES = 8;
const ARCS = 8;
const ARC_SEGS = 7;

export type DecalKind = 'pock' | 'scorch' | 'frost';
export type SurfaceHit = 'bullet' | 'energy' | 'heavy';

function rand(a: number, b: number): number { return a + Math.random() * (b - a); }

function canvasTex(draw: (c: CanvasRenderingContext2D, s: number) => void, s = 64): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const c = cv.getContext('2d')!;
  draw(c, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Chunky pixel decals: a pock with a pale chipped rim, a ragged scorch, a frost star. */
function decalTexture(kind: DecalKind): THREE.CanvasTexture {
  return canvasTex((c, s) => {
    const m = s / 2;
    const px = (x: number, y: number, w: number, col: string) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, w); };
    if (kind === 'pock') {
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * s * 0.42;
        px(m + Math.cos(a) * r - 2, m + Math.sin(a) * r - 2, 4, r < s * 0.14 ? 'rgba(12,10,12,1)' : r < s * 0.24 ? 'rgba(232,226,212,0.85)' : 'rgba(70,66,62,0.5)');
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + Math.random() * 0.5;
        for (let k = 3; k < 13; k++) px(m + Math.cos(a) * k * 2.2, m + Math.sin(a) * k * 2.2, 2, 'rgba(20,18,20,0.7)');
      }
    } else if (kind === 'scorch') {
      for (let i = 0; i < 160; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), 0.7) * s * 0.48;
        const k = 1 - r / (s * 0.48);
        px(m + Math.cos(a) * r - 3, m + Math.sin(a) * r - 3, 6, `rgba(14,10,8,${(0.25 + 0.7 * k).toFixed(2)})`);
      }
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * s * 0.16;
        px(m + Math.cos(a) * r - 2, m + Math.sin(a) * r - 2, 4, 'rgba(255,140,40,0.55)');
      }
    } else {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        for (let k = 0; k < 14; k++) px(m + Math.cos(a) * k * 2.1 - 2, m + Math.sin(a) * k * 2.1 - 2, 4, `rgba(210,245,255,${(0.95 - k * 0.05).toFixed(2)})`);
      }
      for (let i = 0; i < 80; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * s * 0.46;
        px(m + Math.cos(a) * r - 2, m + Math.sin(a) * r - 2, 4, 'rgba(180,230,255,0.45)');
      }
    }
  });
}

/** A hard four-point star with a hot centre, for flares. */
function flareTexture(): THREE.CanvasTexture {
  return canvasTex((c, s) => {
    const m = s / 2;
    const g = c.createRadialGradient(m, m, 0, m, m, m);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.2)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const r = (k % 2 === 0 ? 0.5 : 0.12) * s;
      c.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
  }, 64);
}

interface Flare { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; t: number; dur: number; size: number }
interface Ripple { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; size: number }
interface Arc { line: THREE.LineSegments; pos: Float32Array; attr: THREE.BufferAttribute; mat: THREE.LineBasicMaterial; t: number; a: THREE.Vector3; b: THREE.Vector3 }

export class ImpactFx {
  private readonly shared: SharedFx;
  private readonly decals = new Map<DecalKind, { mesh: THREE.InstancedMesh; pool: DecalPool; mats: THREE.Matrix4[]; shown: Uint8Array }>();
  private readonly flares: Flare[] = [];
  private nextFlare = 0;
  private readonly ripples: Ripple[] = [];
  private nextRipple = 0;
  private readonly arcs: Arc[] = [];
  private nextArc = 0;
  /** Beam scorches are laid at most this often (a beam hits 20 times a second). */
  private beamScorchT = 0;

  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly zUp = new THREE.Vector3(0, 0, 1);
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly hitPt = [0, 0, 0];

  constructor(private readonly scene: THREE.Scene) {
    this.shared = sharedFx(scene);
    for (const kind of ['pock', 'scorch', 'frost'] as const) {
      const mat = new THREE.MeshBasicMaterial({
        map: decalTexture(kind), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        ...(kind === 'frost' ? { blending: THREE.NormalBlending } : {}),
      });
      mat.map!.magFilter = THREE.NearestFilter;
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, DECALS_PER_KIND);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const mats: THREE.Matrix4[] = [];
      for (let i = 0; i < DECALS_PER_KIND; i++) { mesh.setMatrixAt(i, this.zero); mats.push(new THREE.Matrix4()); }
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.userData.noGlare = true; // a surface mark, not glare (glare.ts)
      scene.add(mesh);
      this.decals.set(kind, { mesh, pool: new DecalPool(DECALS_PER_KIND), mats, shown: new Uint8Array(DECALS_PER_KIND) });
    }
    const flareTex = flareTexture();
    for (let i = 0; i < FLARES; i++) {
      const mat = new THREE.SpriteMaterial({ map: flareTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 7;
      scene.add(sprite);
      this.flares.push({ sprite, mat, t: 0, dur: 1, size: 1 });
    }
    // A hexagonal ripple: a thin ring of six sides, and a faint fill.
    const ringGeo = new THREE.RingGeometry(0.78, 1, 6, 1).rotateZ(Math.PI / 6);
    ringGeo.userData.fill = 1 - 0.78 * 0.78;
    for (let i = 0; i < RIPPLES; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.ripples.push({ mesh, mat, t: 1, size: 1 });
    }
    for (let i = 0; i < ARCS; i++) {
      const pos = new Float32Array(ARC_SEGS * 2 * 3);
      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', attr);
      const mat = new THREE.LineBasicMaterial({ color: 0xd8c8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.LineSegments(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.arcs.push({ line, pos, attr, mat, t: 0, a: new THREE.Vector3(), b: new THREE.Vector3() });
    }
  }

  private arena(): { bounds: AABB; solids: AABB[]; colors?: { floor: number; wall: number; block: number } } | undefined {
    return this.scene.userData.arena as { bounds: AABB; solids: AABB[]; colors?: { floor: number; wall: number; block: number } } | undefined;
  }

  /** The surface colour facing normal `ny` (floor up, else wall), lightened a little as dust or chips. */
  private surfaceColor(ny: number, out: THREE.Color, light = 0.3): THREE.Color {
    const cols = this.arena()?.colors;
    if (!cols) return out.setRGB(0.6, 0.58, 0.55);
    out.setHex(ny > 0.5 ? cols.floor : cols.wall);
    return out.lerp(this.c2.setRGB(0.92, 0.9, 0.86), light);
  }

  // ------------------------------------------------------------------ spawners

  /** A decal of `kind`, `size` m, at `p` on a face with normal `nrm`. */
  decal(kind: DecalKind, p: readonly number[], nrm: readonly number[], size: number): void {
    if (nrm[1]! > 0.5 && overLava(p[0]!, p[2]!)) return;
    const d = this.decals.get(kind)!;
    const i = d.pool.alloc();
    this.n.set(nrm[0]!, nrm[1]!, nrm[2]!);
    this.q.setFromUnitVectors(this.zUp, this.n);
    this.q.multiply(this.q2.setFromAxisAngle(this.zUp, Math.random() * Math.PI * 2));
    this.v.set(p[0]! + nrm[0]! * 0.012, p[1]! + nrm[1]! * 0.012, p[2]! + nrm[2]! * 0.012);
    this.s.set(size, size, 1);
    d.mats[i]!.compose(this.v, this.q, this.s);
    d.mesh.setMatrixAt(i, d.mats[i]!);
    d.shown[i] = 1;
    d.mesh.instanceMatrix.needsUpdate = true;
  }

  /** A quick additive star at `p`: `size` m, `dur` s, in `col`. */
  flare(p: readonly number[], col: THREE.Color, size: number, dur = IMPACT_FLASH_S): void {
    const f = this.flares[this.nextFlare]!;
    this.nextFlare = (this.nextFlare + 1) % FLARES;
    f.sprite.position.set(p[0]!, p[1]!, p[2]!);
    f.sprite.visible = true;
    f.mat.color.copy(col);
    f.mat.rotation = Math.random() * Math.PI;
    f.t = 0; f.dur = dur; f.size = size;
    f.sprite.scale.setScalar(size);
  }

  /**
   * A shot ends on a wall, the floor or a block at `pos`: chips and dust in the surface's colour,
   * a pock (bullets), a scorch (energy, heavy) and, for energy, a flare in the shot's colour.
   */
  surface(pos: Vec3, hit: SurfaceHit, shot: THREE.Color, mark = true): void {
    const a = this.arena();
    if (!a) return;
    const sf = impactSurface(pos, a.bounds, a.solids, 0.5);
    if (!sf) return;
    const nr = sf.normal, p = sf.point;
    const onLava = nr[1] > 0.5 && overLava(p[0], p[2]);
    const fx = this.shared;
    if (hit === 'energy') this.flare(p, this.c.copy(shot).lerp(this.c2.setRGB(1, 1, 1), 0.4), 0.55, 0.07);
    if (onLava) return;
    if (mark) this.decal(hit === 'bullet' ? 'pock' : 'scorch', p, nr, hit === 'bullet' ? rand(0.13, 0.17) : hit === 'heavy' ? rand(0.5, 0.7) : rand(0.28, 0.36));
    const chip = this.surfaceColor(nr[1], this.c, 0.12);
    const chips = hit === 'bullet' ? 3 : hit === 'heavy' ? 5 : 1;
    for (let k = 0; k < chips; k++) {
      const sz = rand(0.025, 0.05) * (hit === 'heavy' ? 1.8 : 1);
      fx.chunks.spawn(p[0] + nr[0] * 0.05, p[1] + nr[1] * 0.05, p[2] + nr[2] * 0.05,
        nr[0] * rand(2, 5) + rand(-1.5, 1.5), nr[1] * rand(2, 5) + rand(1, 3), nr[2] * rand(2, 5) + rand(-1.5, 1.5), sz, sz, sz, chip, rand(0.5, 0.9));
    }
    const dust = this.surfaceColor(nr[1], this.c, 0.45);
    for (let k = 0; k < 2; k++) {
      fx.smoke.spawn(p[0] + nr[0] * 0.08, p[1] + nr[1] * 0.08, p[2] + nr[2] * 0.08,
        nr[0] * rand(0.5, 1.4) + rand(-0.3, 0.3), nr[1] * rand(0.5, 1.4) + 0.35, nr[2] * rand(0.5, 1.4) + rand(-0.3, 0.3), dust, rand(0.5, 0.8), rand(0.12, 0.2), -0.1, 2.5, 3);
    }
  }

  /**
   * A shot strikes an enemy's armour at `pos`: hot sparks and chips of its paint (`paint`) thrown
   * back toward `eye`, scaled by `damage`.
   */
  armour(pos: Vec3, paint: THREE.Color, dark: THREE.Color, damage: number, eye: THREE.Vector3): void {
    const fx = this.shared;
    const d = hitDebris(damage);
    this.w.copy(eye).sub(this.v.set(pos[0], pos[1], pos[2])).normalize();
    for (let k = 0; k < d.chips; k++) {
      const sz = rand(0.035, 0.07) * (1 + Math.min(1, damage / 60));
      const sp = rand(2.5, 5.5);
      this.n.set(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize().addScaledVector(this.w, 0.9).normalize();
      fx.chunks.spawn(pos[0], pos[1], pos[2], this.n.x * sp, this.n.y * sp + 2, this.n.z * sp, sz, sz * 0.5, sz, k % 3 === 2 ? dark : paint, rand(0.5, 0.9));
    }
    this.c.setRGB(1, 0.86, 0.55);
    for (let k = 0; k < d.sparks; k++) {
      const sp = rand(5, 12);
      this.n.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().addScaledVector(this.w, 1.1).normalize();
      fx.sparks.spawn(pos[0], pos[1], pos[2], this.n.x * sp, this.n.y * sp, this.n.z * sp, this.c, rand(0.08, 0.18), rand(0.03, 0.05), 14, 3, 0.2);
    }
  }

  /** A weak-point hit: a gold star flare, gold flakes and a fountain of gold sparks, bigger than any plain hit. */
  crit(pos: Vec3, kill = false): void {
    const fx = this.shared;
    this.c.setRGB(1, 0.8, 0.22);
    this.flare(pos, this.c, kill ? 1.5 : 1.05, kill ? 0.12 : 0.09);
    this.flare(pos, this.c2.setRGB(1, 1, 0.85), kill ? 0.7 : 0.5, 0.05);
    this.c2.setRGB(1, 0.72, 0.12);
    for (let k = 0; k < (kill ? 10 : 6); k++) {
      const a = (k / 6) * Math.PI * 2 + rand(-0.3, 0.3);
      const sz = rand(0.05, 0.08);
      fx.chunks.spawn(pos[0], pos[1], pos[2], Math.cos(a) * rand(2, 4), rand(4, 7), Math.sin(a) * rand(2, 4), sz, sz * 0.25, sz, this.c2, rand(0.6, 1));
    }
    for (let k = 0; k < (kill ? 30 : 18); k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(2, 7);
      fx.sparks.spawn(pos[0], pos[1], pos[2], Math.cos(a) * sp * 0.6, rand(3, 9), Math.sin(a) * sp * 0.6, k % 4 ? this.c : this.c2, rand(0.35, 0.6), rand(0.05, 0.09), 12, 1.5, 0.3);
    }
  }

  /** A shot stopped by a shield plate: a hex ripple across the plate (normal `nx, nz` in xz), in `col`. */
  ripple(pos: Vec3, nx: number, nz: number, col: THREE.Color, size = 0.9): void {
    const r = this.ripples[this.nextRipple]!;
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
    r.mesh.position.set(pos[0], pos[1], pos[2]);
    this.n.set(nx, 0, nz).normalize();
    r.mesh.quaternion.setFromUnitVectors(this.zUp, this.n);
    r.mesh.visible = true;
    r.mat.color.copy(col);
    r.t = 0;
    r.size = size;
    r.mesh.scale.setScalar(0.05);
    this.c.copy(col).lerp(this.c2.setRGB(1, 1, 1), 0.5);
    for (let k = 0; k < 8; k++) {
      const sp = rand(2, 5);
      this.shared.sparks.spawn(pos[0], pos[1], pos[2], nx * sp + rand(-2, 2), rand(-1, 3), nz * sp + rand(-2, 2), this.c, rand(0.12, 0.22), 0.045, 6, 3);
    }
  }

  /** Fire lands: flame tongues licking up, embers spitting, a scorch on the floor below. */
  fire(pos: Vec3, radius: number): void {
    const fx = this.shared;
    const r = Math.max(0.4, Math.min(3, radius));
    const lava = overLava(pos[0], pos[2]);
    for (let k = 0; k < 10; k++) {
      this.c.setRGB(1, rand(0.35, 0.75), rand(0.02, 0.12));
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.6;
      // Tongues: fat, quick, rising and shrinking to a point.
      fx.sparks.spawn(pos[0] + Math.cos(a) * d, pos[1] + rand(-0.1, 0.2), pos[2] + Math.sin(a) * d, rand(-0.4, 0.4), rand(2.5, 4.5), rand(-0.4, 0.4),
        this.c, rand(0.25, 0.45), rand(0.16, 0.28) * (0.7 + r * 0.2), -3, 2, 0.1);
    }
    for (let k = 0; k < 12; k++) {
      this.c.setRGB(1, rand(0.55, 0.9), 0.2);
      fx.sparks.spawn(pos[0], pos[1] + 0.1, pos[2], rand(-3, 3), rand(3, 7), rand(-3, 3), this.c, rand(0.6, 1.2), rand(0.03, 0.05), 6, 0.8, 0.5);
    }
    if (!lava) this.floorDecal('scorch', pos, r * 0.9);
  }

  /** Ice lands: glinting shards thrown up and a frost patch spreading on the floor below. */
  ice(pos: Vec3, radius: number): void {
    const fx = this.shared;
    const r = Math.max(0.4, Math.min(3, radius));
    for (let k = 0; k < 9; k++) {
      this.c.setRGB(rand(0.7, 0.85), rand(0.92, 1), 1);
      const s = rand(0.04, 0.08) * (0.8 + r * 0.25);
      fx.chunks.spawn(pos[0], pos[1] + 0.1, pos[2], rand(-3, 3), rand(3, 7), rand(-3, 3), s * 0.6, s * 2.6, s * 0.6, this.c, rand(0.7, 1.2));
    }
    this.c.setRGB(0.85, 0.97, 1);
    for (let k = 0; k < 14; k++) {
      fx.sparks.spawn(pos[0] + rand(-r, r) * 0.5, pos[1] + rand(0, 0.6), pos[2] + rand(-r, r) * 0.5, rand(-0.5, 0.5), rand(0.2, 1), rand(-0.5, 0.5),
        this.c, rand(0.6, 1), rand(0.03, 0.06), -0.5, 2, 0.6);
    }
    if (!overLava(pos[0], pos[2])) this.floorDecal('frost', pos, r * 1.4);
  }

  /** Shock lands: up to three arcs jumping from `pos` to the nearest metal, with spark spits where they touch. */
  shock(pos: Vec3, radius: number, col: THREE.Color): void {
    const a = this.arena();
    const reach = Math.max(ARC_REACH_M, radius * 1.5);
    let n = 0;
    if (a) {
      // The nearest solid, the nearest wall of the bounds and the floor: what the arcs can find.
      if (nearestMetal(a.solids, pos[0], pos[1], pos[2], reach, this.hitPt)) { this.arc(pos, this.hitPt, col); n++; }
      const b = a.bounds;
      const wx = pos[0] - b.min[0] < b.max[0] - pos[0] ? b.min[0] : b.max[0];
      const wz = pos[2] - b.min[2] < b.max[2] - pos[2] ? b.min[2] : b.max[2];
      if (Math.abs(pos[0] - wx) < reach) { this.hitPt[0] = wx; this.hitPt[1] = pos[1] + rand(-0.5, 0.5); this.hitPt[2] = pos[2] + rand(-1, 1); this.arc(pos, this.hitPt, col); n++; }
      if (Math.abs(pos[2] - wz) < reach) { this.hitPt[0] = pos[0] + rand(-1, 1); this.hitPt[1] = pos[1] + rand(-0.5, 0.5); this.hitPt[2] = wz; this.arc(pos, this.hitPt, col); n++; }
      if (n < 2) {
        const fy = floorBelow(a.solids, pos[0], pos[1], pos[2], a.bounds.min[1]);
        if (pos[1] - fy < reach) { this.hitPt[0] = pos[0] + rand(-1, 1); this.hitPt[1] = fy; this.hitPt[2] = pos[2] + rand(-1, 1); this.arc(pos, this.hitPt, col); }
      }
    }
    this.flare(pos, this.c.copy(col).lerp(this.c2.setRGB(1, 1, 1), 0.5), 0.8, 0.06);
  }

  /** Where a beam touches: a flare each hit, a scorch at most every 0.12 s. */
  beamEnd(pos: Vec3, col: THREE.Color): void {
    this.flare(pos, this.c.copy(col).lerp(this.c2.setRGB(1, 1, 1), 0.55), rand(0.45, 0.65), 0.05);
    if (this.beamScorchT > 0) return;
    this.beamScorchT = 0.12;
    const a = this.arena();
    if (!a) return;
    const sf = impactSurface(pos, a.bounds, a.solids, 0.5);
    if (!sf) return;
    this.decal('scorch', sf.point, sf.normal, rand(0.2, 0.3));
    this.c.copy(col).lerp(this.c2.setRGB(1, 0.9, 0.6), 0.5);
    for (let k = 0; k < 4; k++) {
      this.shared.sparks.spawn(sf.point[0], sf.point[1], sf.point[2], sf.normal[0] * rand(2, 5) + rand(-2, 2), sf.normal[1] * rand(2, 5) + rand(0, 3),
        sf.normal[2] * rand(2, 5) + rand(-2, 2), this.c, rand(0.15, 0.3), 0.04, 10, 2);
    }
  }

  /** A themed shot's own pop where it ended: a puff of bits in its trail colour and its main colour. */
  pop(pos: Vec3, a: THREE.Color, b: THREE.Color, size: number): void {
    const fx = this.shared;
    for (let k = 0; k < 6; k++) {
      const s = rand(0.04, 0.08) * Math.max(0.6, Math.min(2, size / 0.3));
      fx.chunks.spawn(pos[0], pos[1], pos[2], rand(-3, 3), rand(1.5, 5), rand(-3, 3), s, s * 0.5, s, k % 2 ? a : b, rand(0.5, 0.9));
    }
    for (let k = 0; k < 8; k++) {
      fx.sparks.spawn(pos[0], pos[1], pos[2], rand(-3, 3), rand(-1, 3), rand(-3, 3), a, rand(0.2, 0.4), rand(0.05, 0.09), 3, 2, 0.3);
    }
  }

  /** A decal on the floor (or block top) under `pos`, if it is near enough. */
  private floorDecal(kind: DecalKind, pos: Vec3, size: number): void {
    const a = this.arena();
    if (!a) return;
    const fy = floorBelow(a.solids, pos[0], pos[1] + 0.05, pos[2], a.bounds.min[1]);
    if (pos[1] - fy > 2.5) return;
    this.hitPt[0] = pos[0]; this.hitPt[1] = fy; this.hitPt[2] = pos[2];
    this.decal(kind, this.hitPt, UP, size);
  }

  private arc(from: Vec3, to: readonly number[], col: THREE.Color): void {
    const ar = this.arcs[this.nextArc]!;
    this.nextArc = (this.nextArc + 1) % ARCS;
    ar.a.set(from[0], from[1], from[2]);
    ar.b.set(to[0]!, to[1]!, to[2]!);
    ar.t = ARC_S;
    ar.mat.color.copy(col).lerp(this.c2.setRGB(1, 1, 1), 0.55);
    ar.line.visible = true;
    this.jag(ar);
    this.c.setRGB(0.9, 0.85, 1);
    for (let k = 0; k < 5; k++) {
      this.shared.sparks.spawn(to[0]!, to[1]!, to[2]!, rand(-3, 3), rand(-1, 4), rand(-3, 3), this.c, rand(0.08, 0.16), 0.04, 8, 3);
    }
  }

  private jag(ar: Arc): void {
    const p = ar.pos;
    const len = ar.a.distanceTo(ar.b);
    let px = ar.a.x, py = ar.a.y, pz = ar.a.z;
    for (let i = 1, k = 0; i <= ARC_SEGS; i++) {
      const f = i / ARC_SEGS;
      const j = i === ARC_SEGS ? 0 : len * 0.1;
      const x = ar.a.x + (ar.b.x - ar.a.x) * f + rand(-j, j);
      const y = ar.a.y + (ar.b.y - ar.a.y) * f + rand(-j, j);
      const z = ar.a.z + (ar.b.z - ar.a.z) * f + rand(-j, j);
      p[k++] = px; p[k++] = py; p[k++] = pz; p[k++] = x; p[k++] = y; p[k++] = z;
      px = x; py = y; pz = z;
    }
    ar.attr.needsUpdate = true;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number): void {
    if (!(dt > 0)) return;
    this.beamScorchT = Math.max(0, this.beamScorchT - dt);
    for (const d of this.decals.values()) {
      let changed = false;
      d.pool.step(dt);
      for (let i = 0; i < d.pool.cap; i++) {
        const s = d.pool.scale(i);
        if (s <= 0) {
          if (d.shown[i]) { d.shown[i] = 0; d.mesh.setMatrixAt(i, this.zero); changed = true; }
          continue;
        }
        if (s >= 1) continue;
        this.m.copy(d.mats[i]!).scale(this.s.set(s, s, 1));
        d.mesh.setMatrixAt(i, this.m);
        changed = true;
      }
      if (changed) d.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const f of this.flares) {
      if (!f.sprite.visible) continue;
      f.t += dt;
      const u = f.t / f.dur;
      if (u >= 1) { f.sprite.visible = false; continue; }
      f.mat.opacity = 1 - u * u;
      f.sprite.scale.setScalar(f.size * (0.7 + 0.5 * u));
    }
    for (const r of this.ripples) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const u = r.t / RIPPLE_S;
      if (u >= 1) { r.mesh.visible = false; continue; }
      r.mesh.scale.setScalar(Math.max(0.05, r.size * (1 - (1 - u) * (1 - u))));
      r.mat.opacity = (1 - u) * 0.9;
    }
    for (const ar of this.arcs) {
      if (!ar.line.visible) continue;
      ar.t -= dt;
      if (ar.t <= 0) { ar.line.visible = false; continue; }
      ar.mat.opacity = Math.random() < 0.3 ? 0.35 : 1;
      if (Math.random() < 0.6) this.jag(ar);
    }
  }

  /** Live decals of every kind (for checks). */
  get liveDecals(): number {
    let n = 0;
    for (const d of this.decals.values()) n += d.pool.live;
    return n;
  }

  /** A new room: every decal goes. */
  clear(): void {
    for (const d of this.decals.values()) {
      d.pool.clear();
      d.shown.fill(0);
      for (let i = 0; i < d.pool.cap; i++) d.mesh.setMatrixAt(i, this.zero);
      d.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

const UP = [0, 1, 0] as const;

const byScene = new WeakMap<THREE.Scene, ImpactFx>();

/** The scene's one impact pool set (made on first use). */
export function impactFx(scene: THREE.Scene): ImpactFx {
  let f = byScene.get(scene);
  if (!f) { f = new ImpactFx(scene); byScene.set(scene, f); }
  return f;
}
