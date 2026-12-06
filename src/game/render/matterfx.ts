// Trails, impacts and lingering zones by what a payload is MADE of (payloadmodel.ts
// descriptors: material + surface + colours), one pooled set per scene: matterFx(scene).
//
//   goo / liquid   drips and droplets in flight; a splat and a lingering puddle where it lands
//   gas            soft puffs in flight; a drifting, breathing cloud where it pops
//   glass / ice / brittle   shatters into shards with a glint
//   bouncy         a bonk: a white flare and a ring of dust (the squash is shots.ts's)
//   sticky         a gloopy splat that stays put
//   food           crumbs;   creature / flesh / cloth: a fur-and-feather poof
//   fire           embers;   metal: sparks;  stone: grit;  wood: splinters;  paper: confetti;  energy: a flare
//
// Puddles and gas clouds are pooled instanced meshes tinted per instance; the first
// ZONE_SLOTS of each are kept for the sim's zones (syncZones), the next ones for the
// sim's matter patches (patchPuddle / patchCloud, sim/matter.ts MAX_PUDDLES and
// MAX_CLOUDS), the rest recycle oldest-first for impacts. Nothing allocates per
// frame. Lava swallows puddles.

import * as THREE from 'three';
import type { Vec3, Zone } from '../../sim/types';
import { floorBelow } from './flightfx';
import { overLava } from './impactpool';
import { impactFx } from './impacts';
import { sharedFx, type SharedFx } from './particles';
import type { ModelMatter } from './shotmodels';
import { MAX_CLOUDS, MAX_PUDDLES } from '../../sim/matter';

/** Instances per pool; the first ZONE_SLOTS are the zones', the next MAX_PUDDLES / MAX_CLOUDS the patches'. */
export const ZONE_SLOTS = 8;
export const PUDDLES = 40 + MAX_PUDDLES;
export const CLOUDS = 20 + MAX_CLOUDS;
export const PUFFS_PER_CLOUD = 6;
/** The first slot impacts recycle from. */
const FREE_PUDDLE = ZONE_SLOTS + MAX_PUDDLES;
const FREE_CLOUD = ZONE_SLOTS + MAX_CLOUDS;
/** A gas cloud puff's opacity (two overlapping stay just over the glare cap's strong 0.35), and inside one. */
const CLOUD_OPACITY = 0.3;
const CLOUD_INSIDE_OPACITY = 0.12;
/** Seconds a landed puddle / popped cloud lingers, and its fade at the end. */
export const PUDDLE_S = 6;
export const CLOUD_S = 3;
export const MATTER_FADE_S = 1.2;
/** Trail particles emitted per frame across all shots at most. */
export const TRAIL_BUDGET = 48;

function rand(a: number, b: number): number { return a + Math.random() * (b - a); }

/** How a material lands: what a pooled impact does for it (pure, for checks). */
export type Landing = 'puddle' | 'cloud' | 'shatter' | 'bonk' | 'stick' | 'crumbs' | 'poof' | 'embers' | 'sparks' | 'grit' | 'splinters' | 'confetti' | 'flare';
const LANDINGS: readonly string[] = ['puddle', 'cloud', 'shatter', 'bonk', 'stick', 'crumbs', 'poof', 'embers', 'sparks', 'grit', 'splinters', 'confetti', 'flare'];
export function landingOf(m: Pick<ModelMatter, 'material' | 'surface' | 'alive' | 'landing'>): Landing {
  // The look's impact (conceptlook.ts IMPACT_LANDING) wins over the material.
  if (m.landing && LANDINGS.includes(m.landing)) return m.landing as Landing;
  switch (m.material) {
    case 'goo': case 'liquid': return 'puddle';
    case 'gas': return 'cloud';
    case 'glass': case 'ice': return 'shatter';
    default: break;
  }
  if (m.surface === 'brittle') return 'shatter';
  if (m.surface === 'bouncy') return 'bonk';
  if (m.surface === 'sticky') return 'stick';
  if (m.alive || m.material === 'flesh' || m.material === 'cloth') return 'poof';
  switch (m.material) {
    case 'food': return 'crumbs';
    case 'fire': return 'embers';
    case 'metal': return 'sparks';
    case 'wood': return 'splinters';
    case 'paper': return 'confetti';
    case 'energy': return 'flare';
    default: return 'grit';
  }
}

/** A ragged round blob, white, for puddles (tinted per instance). */
function puddleGeometry(): THREE.BufferGeometry {
  const n = 14;
  const shape = new THREE.Shape();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 0.5 * (0.82 + 0.18 * Math.sin(a * 3 + 1) * Math.cos(a * 2));
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** `shown`: its matrix is drawn (so turning it off must re-upload the pool). */
interface Slot { t: number; life: number; x: number; y: number; z: number; r: number; on: boolean; shown: boolean }
const slot = (): Slot => ({ t: 0, life: 1, x: 0, y: 0, z: 0, r: 1, on: false, shown: false });

export class MatterFx {
  private readonly shared: SharedFx;
  private readonly puddleMesh: THREE.InstancedMesh;
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly puddles = Array.from({ length: PUDDLES }, slot);
  private readonly clouds = Array.from({ length: CLOUDS }, slot);
  private readonly cloudVel = new Float32Array(CLOUDS * 3);
  private readonly puffOff = new Float32Array(CLOUDS * PUFFS_PER_CLOUD * 4);
  private nextPuddle = FREE_PUDDLE;
  private nextCloud = FREE_CLOUD;
  private budget = TRAIL_BUDGET;
  private time = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly c1 = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly c3 = new THREE.Color();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly scene: THREE.Scene) {
    this.shared = sharedFx(scene);
    this.puddleMesh = new THREE.InstancedMesh(puddleGeometry(), new THREE.MeshLambertMaterial({
      transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }), PUDDLES);
    this.puddleMesh.userData.noGlare = true; // a floor mark, not glare (glare.ts)
    this.puddleMesh.userData.measure = 'world'; // nor an effect for debug.measure
    this.cloudMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({
      transparent: true, opacity: CLOUD_OPACITY, depthWrite: false, flatShading: true,
    }), CLOUDS * PUFFS_PER_CLOUD);
    for (const mesh of [this.puddleMesh, this.cloudMesh]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < mesh.count; i++) { mesh.setMatrixAt(i, this.zero); mesh.setColorAt(i, this.c.setRGB(1, 1, 1)); }
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    this.puddleMesh.renderOrder = 1;
    this.cloudMesh.renderOrder = 5;
    for (let i = 0; i < this.puffOff.length; i += 4) {
      const a = Math.random() * Math.PI * 2, r = (i / 4) % PUFFS_PER_CLOUD === 0 ? 0 : rand(0.35, 0.65);
      this.puffOff[i] = Math.cos(a) * r; this.puffOff[i + 1] = rand(-0.15, 0.3); this.puffOff[i + 2] = Math.sin(a) * r; this.puffOff[i + 3] = rand(0.45, 0.75);
    }
  }

  private colours(m: ModelMatter): void {
    this.c1.set(m.colours[0]); this.c2.set(m.colours[1]); this.c3.set(m.colours[2]);
  }

  /** A puddle `r` m across on the floor under `pos` (none over lava or high in the air). Slot -1 = the oldest. */
  puddle(pos: readonly number[], r: number, col: THREE.Color, life = PUDDLE_S, at = -1): void {
    const a = this.scene.userData.arena as { bounds: { min: number[] }; solids: { min: number[]; max: number[] }[] } | undefined;
    const fy = a ? floorBelow(a.solids as never, pos[0]!, pos[1]! + 0.05, pos[2]!, a.bounds.min[1]!) : 0;
    if (pos[1]! - fy > 3 || overLava(pos[0]!, pos[2]!)) return;
    const i = at >= 0 ? at : this.nextPuddle;
    if (at < 0) this.nextPuddle = this.nextPuddle + 1 >= PUDDLES ? FREE_PUDDLE : this.nextPuddle + 1;
    const p = this.puddles[i]!;
    p.on = true; p.t = 0; p.life = life; p.x = pos[0]!; p.y = fy + 0.015; p.z = pos[2]!; p.r = r;
    this.puddleMesh.setColorAt(i, col);
    this.puddleMesh.instanceColor!.needsUpdate = true;
  }

  /** A gas cloud of radius `r` at `pos`, drifting up and with the air. Slot -1 = the oldest. */
  cloud(pos: readonly number[], r: number, col: THREE.Color, life = CLOUD_S, at = -1): void {
    const i = at >= 0 ? at : this.nextCloud;
    if (at < 0) this.nextCloud = this.nextCloud + 1 >= CLOUDS ? FREE_CLOUD : this.nextCloud + 1;
    const c = this.clouds[i]!;
    c.on = true; c.t = 0; c.life = life; c.x = pos[0]!; c.y = pos[1]!; c.z = pos[2]!; c.r = r;
    this.cloudVel[i * 3] = rand(-0.25, 0.25); this.cloudVel[i * 3 + 1] = rand(0.1, 0.3); this.cloudVel[i * 3 + 2] = rand(-0.25, 0.25);
    for (let k = 0; k < PUFFS_PER_CLOUD; k++) {
      this.c.copy(col).offsetHSL(0, 0, (k % 3 - 1) * 0.06);
      this.cloudMesh.setColorAt(i * PUFFS_PER_CLOUD + k, this.c);
    }
    this.cloudMesh.instanceColor!.needsUpdate = true;
  }

  /** A payload of `matter` ends at `pos` (hit or expired); `size` its drawn radius, m. */
  hit(pos: Vec3, matter: ModelMatter, size: number): void {
    const fx = this.shared;
    this.colours(matter);
    const k = Math.max(0.6, Math.min(2.5, size / 0.3));
    const [x, y, z] = pos;
    switch (landingOf(matter)) {
      case 'puddle': {
        for (let i = 0; i < 10; i++) {
          const s = rand(0.03, 0.07) * k;
          fx.chunks.spawn(x, y, z, rand(-3, 3), rand(1, 4), rand(-3, 3), s, s * 0.6, s, i % 3 ? this.c1 : this.c2, rand(0.4, 0.8));
        }
        for (let i = 0; i < 8; i++) fx.sparks.spawn(x, y, z, rand(-2.5, 2.5), rand(0.5, 3), rand(-2.5, 2.5), this.c1, rand(0.3, 0.5), 0.06 * k, 9, 1, 0);
        this.puddle(pos, 0.7 * k, this.c1, matter.material === 'liquid' ? PUDDLE_S * 0.5 : PUDDLE_S);
        break;
      }
      case 'cloud':
        this.cloud(pos, 0.6 * k, this.c1);
        for (let i = 0; i < 4; i++) fx.smoke.spawn(x, y, z, rand(-1, 1), rand(0.2, 0.8), rand(-1, 1), this.c2, rand(0.8, 1.3), 0.25 * k, -0.2, 1.5, 3);
        break;
      case 'shatter':
        for (let i = 0; i < 12; i++) {
          const s = rand(0.03, 0.06) * k;
          fx.chunks.spawn(x, y, z, rand(-4, 4), rand(1, 5), rand(-4, 4), s * 0.4, s, s * 1.6, i % 2 ? this.c1 : this.c3, rand(0.5, 1));
        }
        this.c.setRGB(1, 1, 1);
        for (let i = 0; i < 10; i++) fx.sparks.spawn(x, y, z, rand(-3, 3), rand(-1, 3), rand(-3, 3), this.c, rand(0.1, 0.25), 0.04, 2, 3);
        if (matter.material === 'ice') impactFx(this.scene).ice(pos, 0.5 * k);
        break;
      case 'bonk':
        impactFx(this.scene).flare(pos, this.c.setRGB(1, 1, 1), 0.5 * k, 0.06);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          fx.smoke.spawn(x, y, z, Math.cos(a) * 2, 0.3, Math.sin(a) * 2, this.c3, rand(0.3, 0.5), 0.1 * k, 0, 4, 2);
        }
        break;
      case 'stick':
        this.puddle(pos, 0.45 * k, this.c2, PUDDLE_S);
        for (let i = 0; i < 4; i++) fx.chunks.spawn(x, y, z, rand(-1, 1), rand(0.5, 2), rand(-1, 1), 0.02, 0.12 * k, 0.02, this.c2, rand(0.6, 1));
        break;
      case 'crumbs':
        for (let i = 0; i < 14; i++) {
          const s = rand(0.02, 0.05) * k;
          fx.chunks.spawn(x, y, z, rand(-2.5, 2.5), rand(1, 3.5), rand(-2.5, 2.5), s, s, s, i % 3 === 0 ? this.c3 : i % 3 === 1 ? this.c2 : this.c1, rand(0.6, 1.1));
        }
        break;
      case 'poof':
        // Fur and feathers: soft puffs in its colour, flakes that drift down slowly.
        for (let i = 0; i < 5; i++) fx.smoke.spawn(x, y, z, rand(-1.5, 1.5), rand(0, 1.5), rand(-1.5, 1.5), this.c1, rand(0.35, 0.6), 0.14 * k, -0.3, 3, 2.5);
        for (let i = 0; i < 10; i++) fx.sparks.spawn(x, y, z, rand(-2.5, 2.5), rand(1, 3), rand(-2.5, 2.5), i % 2 ? this.c1 : this.c3, rand(0.8, 1.4), 0.05, 1.5, 3, 0);
        break;
      case 'embers':
        impactFx(this.scene).fire(pos, 0.5 * k);
        break;
      case 'sparks':
        this.c.setRGB(1, 0.85, 0.5);
        for (let i = 0; i < 14; i++) fx.sparks.spawn(x, y, z, rand(-5, 5), rand(0, 5), rand(-5, 5), this.c, rand(0.15, 0.35), 0.035, 12, 1);
        for (let i = 0; i < 3; i++) fx.chunks.spawn(x, y, z, rand(-2, 2), rand(1, 3), rand(-2, 2), 0.04 * k, 0.02 * k, 0.04 * k, this.c3, rand(0.5, 0.9));
        break;
      case 'splinters':
        for (let i = 0; i < 9; i++) fx.chunks.spawn(x, y, z, rand(-3, 3), rand(1, 4), rand(-3, 3), 0.02 * k, 0.02 * k, rand(0.08, 0.16) * k, i % 2 ? this.c1 : this.c2, rand(0.5, 0.9));
        break;
      case 'confetti':
        for (let i = 0; i < 12; i++) fx.chunks.spawn(x, y, z, rand(-2.5, 2.5), rand(1.5, 4), rand(-2.5, 2.5), 0.07 * k, 0.006, 0.05 * k, i % 2 ? this.c1 : this.c3, rand(0.8, 1.3));
        break;
      case 'flare':
        impactFx(this.scene).flare(pos, this.c.copy(this.c2).lerp(this.c3, 0.4), 0.7 * k, 0.07);
        for (let i = 0; i < 10; i++) fx.sparks.spawn(x, y, z, rand(-4, 4), rand(-2, 4), rand(-4, 4), this.c2, rand(0.15, 0.3), 0.05, 0, 4);
        break;
      case 'grit':
        for (let i = 0; i < 7; i++) {
          const s = rand(0.03, 0.07) * k;
          fx.chunks.spawn(x, y, z, rand(-3, 3), rand(1, 4), rand(-3, 3), s, s, s, i % 2 ? this.c1 : this.c2, rand(0.5, 0.9));
        }
        fx.smoke.spawn(x, y, z, 0, 0.5, 0, this.c3, 0.5, 0.15 * k, -0.1, 2.5, 3);
        break;
    }
  }

  /** One frame of a payload's flight trail at `p` going `dir` at `speed` m/s (budgeted across shots). */
  trail(p: THREE.Vector3, dir: THREE.Vector3, speed: number, matter: ModelMatter, size: number): void {
    if (this.budget <= 0) return;
    if (matter.flavour) this.flavour(p, dir, matter, size);
    const fx = this.shared;
    const back = Math.min(2, speed * 0.05);
    const x = p.x - dir.x * size * 0.8, y = p.y - dir.y * size * 0.8, z = p.z - dir.z * size * 0.8;
    const r = Math.random();
    switch (matter.material) {
      case 'goo':
        if (r < 0.25) { this.c.set(matter.colours[0]); fx.sparks.spawn(x, y - size * 0.4, z, rand(-0.3, 0.3), -0.5, rand(-0.3, 0.3), this.c, 0.6, 0.06, 9, 0.5, 0); this.budget--; }
        break;
      case 'liquid':
        if (r < 0.6) { this.c.set(r < 0.3 ? matter.colours[0] : matter.colours[2]); fx.sparks.spawn(x, y, z, -dir.x * back + rand(-0.6, 0.6), rand(-0.3, 0.6), -dir.z * back + rand(-0.6, 0.6), this.c, rand(0.3, 0.5), 0.05, 9, 1, 0); this.budget--; }
        break;
      case 'gas':
        if (r < 0.4) { this.c.set(matter.colours[r < 0.2 ? 0 : 1]); fx.smoke.spawn(x, y, z, rand(-0.3, 0.3), rand(0.1, 0.4), rand(-0.3, 0.3), this.c, rand(0.6, 1), size * 0.5, -0.15, 1.5, 3); this.budget--; }
        break;
      case 'fire':
        if (r < 0.6) { this.c.set(matter.colours[r < 0.3 ? 1 : 0]); fx.sparks.spawn(x, y, z, rand(-0.5, 0.5), rand(0.5, 1.5), rand(-0.5, 0.5), this.c, rand(0.2, 0.4), 0.06, -2, 2); this.budget--; }
        break;
      case 'ice':
      case 'glass':
        if (r < 0.2) { this.c.setRGB(1, 1, 1); fx.sparks.spawn(x, y, z, rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3), this.c, 0.2, 0.035, 0, 3); this.budget--; }
        break;
      case 'energy':
        if (r < 0.35) { this.c.set(matter.colours[1]); fx.sparks.spawn(x, y, z, rand(-1, 1), rand(-1, 1), rand(-1, 1), this.c, 0.2, 0.04, 0, 3); this.budget--; }
        break;
      case 'food':
        if (r < 0.08) { this.c.set(matter.colours[2]); fx.chunks.spawn(x, y, z, rand(-0.5, 0.5), 0.5, rand(-0.5, 0.5), 0.025, 0.025, 0.025, this.c, 0.6); this.budget--; }
        break;
      default:
        break;
    }
  }

  /**
   * The look's trail flavour (conceptlook.ts FLAVOUR_TRAILS) behind a payload: stink wisps and a fly,
   * drips, sparkles, bubbles, confetti, leaves, feathers, dust, hearts, notes. Budgeted with trail().
   */
  private flavour(p: THREE.Vector3, dir: THREE.Vector3, matter: ModelMatter, size: number): void {
    const fx = this.shared;
    const x = p.x - dir.x * size, y = p.y - dir.y * size, z = p.z - dir.z * size;
    const r = Math.random();
    switch (matter.flavour) {
      case 'stink':
        // Green-brown wisps that curl up, now and then a buzzing speck.
        if (r < 0.35) {
          this.c.set(matter.colours[0]).lerp(this.c1.setRGB(0.55, 0.62, 0.2), 0.6);
          fx.smoke.spawn(x, y, z, rand(-0.3, 0.3), rand(0.5, 0.9), rand(-0.3, 0.3), this.c, rand(0.7, 1.1), size * 0.35, -0.2, 1.2, 3);
          this.budget--;
        } else if (r < 0.42) {
          this.c.setRGB(0.08, 0.08, 0.06);
          fx.sparks.spawn(x + rand(-0.3, 0.3), y + rand(0, 0.3), z + rand(-0.3, 0.3), rand(-2, 2), rand(-1, 1.5), rand(-2, 2), this.c, 0.5, 0.03, 0, 2);
          this.budget--;
        }
        break;
      case 'drips':
        if (r < 0.4) { this.c.set(matter.colours[0]); fx.sparks.spawn(x, y - size * 0.5, z, rand(-0.2, 0.2), -0.4, rand(-0.2, 0.2), this.c, 0.7, 0.05, 9, 0.5, 0); this.budget--; }
        break;
      case 'sparkle':
        if (r < 0.4) { this.c.setRGB(1, 1, 0.85); fx.sparks.spawn(x + rand(-0.2, 0.2), y + rand(-0.2, 0.2), z + rand(-0.2, 0.2), 0, 0.2, 0, this.c, 0.35, 0.05, 0, 3); this.budget--; }
        break;
      case 'bubbles':
        if (r < 0.3) { this.c.setRGB(0.75, 0.9, 1); fx.smoke.spawn(x, y, z, rand(-0.3, 0.3), rand(0.4, 0.8), rand(-0.3, 0.3), this.c, rand(0.5, 0.8), size * 0.18, 0, 1, 1); this.budget--; }
        break;
      case 'confetti':
        if (r < 0.35) {
          this.c.setHSL(Math.random(), 0.85, 0.6);
          fx.chunks.spawn(x, y, z, rand(-1, 1), rand(0, 1.2), rand(-1, 1), 0.05, 0.005, 0.035, this.c, rand(0.7, 1.1));
          this.budget--;
        }
        break;
      case 'leaves':
      case 'feathers':
        if (r < 0.2) {
          if (matter.flavour === 'leaves') this.c.setRGB(0.35, 0.6, 0.2); else this.c.set(matter.colours[2]);
          fx.chunks.spawn(x, y, z, rand(-0.6, 0.6), rand(-0.2, 0.4), rand(-0.6, 0.6), 0.05, 0.006, 0.03, this.c, rand(0.8, 1.3));
          this.budget--;
        }
        break;
      case 'dust':
        if (r < 0.3) { this.c.setRGB(0.72, 0.66, 0.55); fx.smoke.spawn(x, y, z, rand(-0.4, 0.4), 0.3, rand(-0.4, 0.4), this.c, 0.6, size * 0.3, -0.3, 1.5, 2); this.budget--; }
        break;
      case 'hearts':
        // Pink pairs side by side that float up (a heart's two lobes).
        if (r < 0.25) {
          this.c.setRGB(1, 0.35, 0.6);
          const vy = rand(0.8, 1.2);
          fx.sparks.spawn(x - 0.04, y, z, 0, vy, 0, this.c, 0.6, 0.07, -0.5, 1.5);
          fx.sparks.spawn(x + 0.04, y, z, 0, vy, 0, this.c, 0.6, 0.07, -0.5, 1.5);
          this.budget -= 2;
        }
        break;
      case 'notes':
        // Dark note heads that bob up on a little stem of spark.
        if (r < 0.2) {
          this.c.set(matter.colours[1]).multiplyScalar(0.4);
          fx.chunks.spawn(x, y, z, rand(-0.4, 0.4), rand(1, 1.6), rand(-0.4, 0.4), 0.045, 0.035, 0.02, this.c, rand(0.6, 0.9));
          this.c1.setRGB(1, 1, 0.9);
          fx.sparks.spawn(x + 0.03, y + 0.06, z, 0, rand(1, 1.6), 0, this.c1, 0.4, 0.025, -1, 1.5);
          this.budget -= 2;
        }
        break;
      default:
        break;
    }
  }

  /**
   * The sim's zones as puddles (goo, liquid, sticky) or gas clouds (gas), in the payload's
   * colours, besides fx.ts's zone rings. `matter` null hides them. Call once a frame.
   */
  syncZones(zones: readonly Zone[], matter: ModelMatter | null): void {
    const kind = matter ? (matter.material === 'gas' ? 'cloud' : matter.material === 'goo' || matter.material === 'liquid' || matter.surface === 'sticky' ? 'puddle' : null) : null;
    for (let i = 0; i < ZONE_SLOTS; i++) {
      const z = kind && i < zones.length ? zones[i]! : null;
      const pud = this.puddles[i]!, cl = this.clouds[i]!;
      if (!z) { pud.on = false; cl.on = false; continue; }
      this.c.set(matter!.colours[0]);
      const life = Math.max(MATTER_FADE_S, z.secondsLeft);
      if (kind === 'puddle') {
        if (!pud.on) this.puddle(z.pos, z.radius * 2, this.c, life, i);
        pud.t = 0; pud.life = life; pud.r = z.radius * 2; pud.x = z.pos[0]; pud.z = z.pos[2];
        cl.on = false;
      } else {
        if (!cl.on) this.cloud([z.pos[0], z.pos[1] + z.radius * 0.4, z.pos[2]], z.radius * 0.8, this.c, life, i);
        cl.t = 0; cl.life = life; cl.r = z.radius * 0.8;
        this.cloudVel[i * 3] = this.cloudVel[i * 3 + 1] = this.cloudVel[i * 3 + 2] = 0;
        pud.on = false;
      }
    }
  }

  /**
   * Patch puddle `i` (0..MAX_PUDDLES-1) this frame: `d` m across under `pos`, `left` s still to go; null
   * hides it. It grows in when it appears and fades over its last MATTER_FADE_S.
   */
  patchPuddle(i: number, pos: readonly number[] | null, d = 1, col?: THREE.Color, left = 1): void {
    const k = ZONE_SLOTS + i;
    const p = this.puddles[k]!;
    if (!pos) { p.on = false; return; }
    if (!p.on) this.puddle(pos, d, col ?? this.c.setRGB(1, 1, 1), left + 1, k);
    if (!p.on) return; // over lava or high in the air
    p.r = d; p.x = pos[0]!; p.z = pos[2]!;
    p.life = p.t + Math.max(0, left);
  }

  /** Patch cloud `i` (0..MAX_CLOUDS-1) this frame: radius `r` at `pos`, `left` s still to go; null hides it. */
  patchCloud(i: number, pos: readonly number[] | null, r = 1, col?: THREE.Color, left = 1): void {
    const k = ZONE_SLOTS + i;
    const c = this.clouds[k]!;
    if (!pos) { c.on = false; return; }
    if (!c.on) this.cloud(pos, r, col ?? this.c.setRGB(1, 1, 1), left + 1, k);
    c.x = pos[0]!; c.y = pos[1]!; c.z = pos[2]!; c.r = r * 0.85;
    c.life = c.t + Math.max(0, left);
    this.cloudVel[k * 3] = this.cloudVel[k * 3 + 1] = this.cloudVel[k * 3 + 2] = 0;
  }

  update(dt: number, eye?: THREE.Vector3): void {
    this.time += dt;
    this.budget = TRAIL_BUDGET;
    let dirty = false;
    for (let i = 0; i < PUDDLES; i++) {
      const p = this.puddles[i]!;
      if (!p.on) { if (p.shown) { p.shown = false; this.puddleMesh.setMatrixAt(i, this.zero); dirty = true; } continue; }
      p.t += dt;
      if (p.t >= p.life) { p.on = false; p.shown = false; this.puddleMesh.setMatrixAt(i, this.zero); dirty = true; continue; }
      p.shown = true;
      const grow = Math.min(1, p.t / 0.18);
      const fade = Math.min(1, (p.life - p.t) / MATTER_FADE_S);
      const k = p.r * (0.4 + 0.6 * (1 - (1 - grow) * (1 - grow))) * fade;
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), i * 1.7);
      this.m.compose(this.v.set(p.x, p.y + i * 0.0004, p.z), this.q, this.s.set(k, 1, k));
      this.puddleMesh.setMatrixAt(i, this.m);
      dirty = true;
    }
    if (dirty) this.puddleMesh.instanceMatrix.needsUpdate = true;
    dirty = false;
    for (let i = 0; i < CLOUDS; i++) {
      const c = this.clouds[i]!;
      if (!c.on) { if (c.shown) { c.shown = false; for (let k = 0; k < PUFFS_PER_CLOUD; k++) this.cloudMesh.setMatrixAt(i * PUFFS_PER_CLOUD + k, this.zero); dirty = true; } continue; }
      c.t += dt;
      dirty = true;
      c.shown = true;
      if (c.t >= c.life) { c.on = false; c.shown = false; for (let k = 0; k < PUFFS_PER_CLOUD; k++) this.cloudMesh.setMatrixAt(i * PUFFS_PER_CLOUD + k, this.zero); continue; }
      c.x += this.cloudVel[i * 3]! * dt; c.y += this.cloudVel[i * 3 + 1]! * dt; c.z += this.cloudVel[i * 3 + 2]! * dt;
      const grow = Math.min(1, c.t / 0.3);
      const fade = Math.min(1, (c.life - c.t) / MATTER_FADE_S);
      for (let k = 0; k < PUFFS_PER_CLOUD; k++) {
        const o = (i * PUFFS_PER_CLOUD + k) * 4;
        const breathe = 1 + 0.12 * Math.sin(this.time * 2.2 + k * 1.3 + i);
        const r = c.r * this.puffOff[o + 3]! * breathe * (0.5 + 0.5 * grow) * (0.3 + 0.7 * fade);
        this.v.set(c.x + this.puffOff[o]! * c.r, c.y + this.puffOff[o + 1]! * c.r, c.z + this.puffOff[o + 2]! * c.r);
        this.q.setFromEuler(this.e.set(0, this.time * 0.3 + k, 0));
        this.m.compose(this.v, this.q, this.s.set(r, r * 0.85, r));
        this.cloudMesh.setMatrixAt(i * PUFFS_PER_CLOUD + k, this.m);
      }
    }
    if (dirty) this.cloudMesh.instanceMatrix.needsUpdate = true;
    // Standing in a cloud: its puffs all round the eye stack into a wall, so every cloud thins (one shared material).
    let inside = false;
    if (eye) for (const c of this.clouds) if (c.on && (c.x - eye.x) ** 2 + (c.y - eye.y) ** 2 + (c.z - eye.z) ** 2 < (c.r * 1.6 + 0.8) ** 2) { inside = true; break; }
    const mat = this.cloudMesh.material as THREE.MeshLambertMaterial;
    const want = inside ? CLOUD_INSIDE_OPACITY : CLOUD_OPACITY;
    mat.opacity += (want - mat.opacity) * Math.min(1, dt * 8);
  }

  /** Live puddles and clouds (for checks). */
  get live(): { puddles: number; clouds: number } {
    let p = 0, c = 0;
    for (const x of this.puddles) if (x.on) p++;
    for (const x of this.clouds) if (x.on) c++;
    return { puddles: p, clouds: c };
  }

  clear(): void {
    for (const x of this.puddles) x.on = false;
    for (const x of this.clouds) x.on = false;
  }
}

const perScene = new WeakMap<THREE.Scene, MatterFx>();
/** The scene's matter effects (made on first use). */
export function matterFx(scene: THREE.Scene): MatterFx {
  let m = perScene.get(scene);
  if (!m) { m = new MatterFx(scene); perScene.set(scene, m); }
  return m;
}
