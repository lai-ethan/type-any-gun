// The muzzle and gun side of a shot, by the gun's family (gunfamily.ts):
//   star       pistol, smg, heavy: a crisp four-to-six point star with a hot core;
//   cone       rifle, shotgun: a forward cone of fire with side prongs (shotgun: wide and fat);
//   brake      sniper: a cone plus two side jets out of the muzzle brake and a ring;
//   ring       rail: a tight shock ring that races forward, and a bloom;
//   bloom      beam, orb: a soft glow ball, no fire;
//   backblast  launcher: a fat forward cone, and smoke and sparks blown back past the shooter;
//   none       thrown, blade.
// The gun's light flashes for FLASH_LIGHT_S (one or two frames), the flash shape
// for at most FLASH_S. Ballistic families eject a casing (a red hull for a
// shotgun) that tumbles and bounces on the floor. After sustained fire the barrel
// smokes: a thin wisp curls up from the muzzle while it cools.
// Pure numbers first (testable), then the three.js layer (meshes on the muzzle).

import * as THREE from 'three';
import type { GunFamily } from './gunfamily';
import type { SharedFx } from './particles';
import { flashMaxSize } from './glare';

/**
 * Flash size factor for a gun firing `rate` shots/s: full up to 4/s, then shrinking with the
 * square root of the rate (a bullet hose flickers small, it does not strobe the screen), never under 0.4.
 */
export function flashRateScale(rate: number): number {
  return rate > 4 ? Math.max(0.4, Math.sqrt(4 / rate)) : 1;
}


export type FlashShape = 'star' | 'cone' | 'brake' | 'ring' | 'bloom' | 'backblast' | 'none';
export type Casing = 'brass' | 'big' | 'hull' | 'none';

export interface MuzzleStyle { flash: FlashShape; size: number; casing: Casing; sparks: number }

/** The flash light lasts this long (s): one or two frames at 60 Hz. */
export const FLASH_LIGHT_S = 0.034;
/** The flash shape lasts at most this long (s): additive, well under the 75 ms cap. */
export const FLASH_S = 0.05;
/** Never longer than this (the blast-flash cap, feel.BLAST_FLASH_S). */
export const FLASH_CAP_S = 0.075;

const STYLES: Record<string, MuzzleStyle> = {
  pistol: { flash: 'star', size: 1, casing: 'brass', sparks: 5 },
  smg: { flash: 'star', size: 0.8, casing: 'brass', sparks: 3 },
  heavy: { flash: 'star', size: 1.35, casing: 'big', sparks: 8 },
  rifle: { flash: 'cone', size: 1.1, casing: 'brass', sparks: 5 },
  shotgun: { flash: 'cone', size: 1.6, casing: 'hull', sparks: 12 },
  sniper: { flash: 'brake', size: 1.5, casing: 'big', sparks: 8 },
  rail: { flash: 'ring', size: 1.2, casing: 'none', sparks: 6 },
  beam: { flash: 'bloom', size: 0.7, casing: 'none', sparks: 2 },
  orb: { flash: 'bloom', size: 1, casing: 'none', sparks: 3 },
  launcher: { flash: 'backblast', size: 1.6, casing: 'none', sparks: 10 },
  thrown: { flash: 'none', size: 0, casing: 'none', sparks: 0 },
  blade: { flash: 'none', size: 0, casing: 'none', sparks: 0 },
};

/** How a family's shot leaves the gun (unknown families flash like a pistol). */
export function muzzleStyle(family: GunFamily): MuzzleStyle {
  return STYLES[family] ?? STYLES.pistol!;
}

/** Heat added to the barrel per shot, lost per second, and the heat at which it smokes once firing stops. */
export const HEAT_PER_SHOT = 0.12;
export const HEAT_DECAY = 0.35;
export const SMOKE_HEAT = 0.6;
/** Firing must have paused this long (s) before the barrel smokes. */
export const SMOKE_AFTER_S = 0.12;

/** Barrel heat after one more shot (0..1.5). */
export function addHeat(heat: number): number {
  return Math.min(1.5, heat + HEAT_PER_SHOT);
}

/** Smoke wisps a second from a barrel at `heat`, `since` s after its last shot (0 while firing or cool). */
export function wispRate(heat: number, since: number): number {
  if (since < SMOKE_AFTER_S || heat < SMOKE_HEAT) return 0;
  return Math.min(18, 22 * heat);
}

// ---------------------------------------------------------------- three.js

const add = (opacity = 1) => new THREE.MeshBasicMaterial({ transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

/** A flat star of `n` spikes in the xy plane (the muzzle's face), radius 1. */
function starGeometry(n: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = a + Math.PI / n, c = a - Math.PI / n;
    const r = i % 2 === 0 ? 1 : 0.6;
    pos.push(0, 0, 0, Math.cos(c) * 0.2, Math.sin(c) * 0.2, 0, Math.cos(a) * r, Math.sin(a) * r, 0);
    pos.push(0, 0, 0, Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(b) * 0.2, Math.sin(b) * 0.2, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export class MuzzleFx {
  private readonly group = new THREE.Group();
  private readonly star: THREE.Mesh;
  private readonly core: THREE.Mesh;
  private readonly cone: THREE.Mesh;
  private readonly prongs: THREE.Mesh[] = [];
  private readonly ring: THREE.Mesh;
  private readonly bloom: THREE.Mesh;
  private readonly hot = add(1);
  private readonly fireMat = add(0.95);
  private readonly glow = add(0.55);
  private style: MuzzleStyle = muzzleStyle('pistol');
  private muzzle: THREE.Object3D | null = null;
  private t = 1;
  private lightT = 1;
  private size = 0.1;
  private heat = 0;
  private since = 9;
  private wispAcc = 0;
  private readonly w = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly tint = new THREE.Color(1, 0.85, 0.5);

  constructor(private readonly fx: SharedFx, private readonly camera: THREE.Camera, private readonly light: THREE.PointLight) {
    this.star = new THREE.Mesh(starGeometry(10), this.hot);
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), this.hot);
    // The muzzle looks down -z: cones point that way.
    this.cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1, 6, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5), this.fireMat);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 4).rotateX(-Math.PI / 2).translate(0, 0, -0.27), this.fireMat);
      this.prongs.push(p);
      this.group.add(p);
    }
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.07, 4, 16), this.glow);
    this.bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), this.glow);
    this.group.add(this.star, this.core, this.cone, this.ring, this.bloom);
    for (const o of this.group.children) o.renderOrder = 5;
    this.group.visible = false;
    this.group.userData.measure = 'fx'; // debug.measure: an effect, not the gun
  }

  /** The gun now in hand: its muzzle, family, colour and kick. */
  setGun(muzzle: THREE.Object3D, family: GunFamily, secondary: THREE.Color, kick: number, count: number, rate = 1, scale = 1): void {
    if (muzzle !== this.muzzle) { muzzle.add(this.group); this.muzzle = muzzle; }
    this.style = muzzleStyle(family);
    this.size = (0.13 + 0.12 * kick + 0.006 * Math.min(8, count)) * this.style.size * flashRateScale(rate) * scale;
    this.hot.color.copy(secondary).lerp(this.c.setRGB(1, 0.95, 0.8), 0.5);
    this.fireMat.color.copy(secondary).lerp(this.c.setRGB(1, 0.75, 0.35), 0.55);
    this.glow.color.copy(secondary).lerp(this.c.setRGB(1, 1, 1), 0.25);
    this.light.color.copy(secondary).lerp(this.c.setRGB(1, 0.85, 0.6), 0.5);
    this.tint.copy(this.fireMat.color);
    const f = this.style.flash;
    this.star.visible = this.core.visible = f === 'star' || f === 'brake' || f === 'cone' || f === 'backblast';
    // A cone flash is mostly the cone: its star is a small hot core behind it.
    this.star.scale.setScalar(f === 'star' ? 1 : 0.65);
    this.cone.visible = f === 'cone' || f === 'brake' || f === 'backblast';
    for (const p of this.prongs) p.visible = f === 'cone' || f === 'brake';
    this.ring.visible = f === 'ring' || f === 'brake';
    this.bloom.visible = f === 'bloom' || f === 'ring';
    this.heat = 0;
  }

  /** Marks the flash shapes as effects for the glare guard (they are under the camera, so not found by a scene scan). */
  markEffects(): void {
    for (const o of this.group.children) o.userData.fx = true;
  }

  private readonly cam = new THREE.Vector3();
  private readonly box = new THREE.Box3();
  private readonly sphere = new THREE.Sphere();
  /** Factor (≤ 1) that keeps the flash at group scale `s` within GLARE.flashCover of the screen. */
  private coverClamp(s: number): number {
    const cam = this.camera as THREE.PerspectiveCamera;
    if (!cam.isPerspectiveCamera || !this.muzzle) return 1;
    this.group.updateWorldMatrix(true, true);
    // The visible shapes' world bounds (cone and prongs reach forward, the ring races out).
    this.box.makeEmpty();
    for (const o of this.group.children) if (o.visible) this.box.expandByObject(o);
    if (this.box.isEmpty()) return 1;
    this.box.getBoundingSphere(this.sphere);
    cam.getWorldPosition(this.cam);
    // Seen from the eye, a shape reaching along the view is about as wide as its cross-section: use the
    // sphere's radius at its nearest depth (conservative).
    const depth = Math.max(0.05, this.sphere.center.distanceTo(this.cam) - this.sphere.radius * 0.5);
    const most = flashMaxSize(depth, cam.fov / (cam.zoom || 1), cam.aspect || 1) / 2;
    return this.sphere.radius > most && s > 0 ? most / this.sphere.radius : 1;
  }

  /** A shot leaves the gun. */
  fire(kick: number): void {
    this.since = 0;
    this.heat = addHeat(this.heat);
    if (this.style.flash === 'none' || !this.muzzle) return;
    this.t = 0;
    this.lightT = 0;
    this.group.visible = true;
    this.group.rotation.z = Math.random() * Math.PI;
    const shot = this.style.flash;
    // Shapes per shot: prongs fan at random lengths, the cone stretches with the kick.
    for (let i = 0; i < this.prongs.length; i++) {
      const p = this.prongs[i]!;
      const a = (i / this.prongs.length) * Math.PI * 2;
      const spread = shot === 'brake' ? 1.45 : 0.55;
      p.rotation.set(Math.sin(a) * spread, Math.cos(a) * spread, 0);
      p.scale.setScalar(0.7 + Math.random() * 0.6);
    }
    this.cone.scale.set(shot === 'cone' && this.style.size > 1.4 ? 1.6 : 1, shot === 'cone' && this.style.size > 1.4 ? 1.6 : 1, 0.8 + 0.6 * kick + Math.random() * 0.4);
    this.emit(kick);
  }

  /** Sparks, the casing, and for a launcher the back-blast. */
  private emit(kick: number): void {
    const m = this.muzzle!;
    m.updateWorldMatrix(true, false);
    m.getWorldPosition(this.w);
    this.camera.getWorldDirection(this.fwd);
    this.right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const x = this.w.x, y = this.w.y, z = this.w.z;
    const st = this.style;
    for (let i = 0; i < st.sparks; i++) {
      const sp = 4 + Math.random() * 10;
      this.fx.sparks.spawn(x, y, z, this.fwd.x * sp + rr(1.5), this.fwd.y * sp + rr(1.5), this.fwd.z * sp + rr(1.5), this.tint, 0.06 + Math.random() * 0.1, 0.02 + Math.random() * 0.02, 0, 4);
    }
    if (st.flash === 'backblast') {
      // Blown back past the shooter's shoulder: smoke and sparks out of the tube's rear.
      const bx = x - this.fwd.x * 0.9 + this.right.x * 0.1, by = y - this.fwd.y * 0.9 + 0.05, bz = z - this.fwd.z * 0.9 + this.right.z * 0.1;
      this.c.setRGB(0.7, 0.68, 0.66);
      for (let i = 0; i < 6; i++) {
        this.fx.smoke.spawn(bx, by, bz, -this.fwd.x * (3 + Math.random() * 3) + this.right.x * rr(2), 0.6 + Math.random(), -this.fwd.z * (3 + Math.random() * 3) + this.right.z * rr(2),
          this.c, 0.7 + Math.random() * 0.4, 0.18 + Math.random() * 0.1, -0.3, 2.2, 3.5);
      }
      for (let i = 0; i < 8; i++) {
        this.fx.sparks.spawn(bx, by, bz, -this.fwd.x * (6 + Math.random() * 6) + rr(2), rr(2), -this.fwd.z * (6 + Math.random() * 6) + rr(2), this.tint, 0.15, 0.04, 4, 2);
      }
    }
    // A puff where the shot left (all but beams and bloom guns).
    if (st.flash !== 'bloom') {
      this.c.setRGB(0.78, 0.78, 0.8);
      this.fx.smoke.spawn(x, y, z, this.fwd.x * 1.4, this.fwd.y * 1.4 + 0.3, this.fwd.z * 1.4, this.c, 0.3, 0.05 + 0.04 * kick, -0.3, 3, 4);
    }
    if (st.casing === 'none') return;
    const hull = st.casing === 'hull', big = st.casing === 'big';
    if (hull) this.c.setRGB(0.85, 0.14, 0.1); else this.c.setRGB(1, 0.76, 0.26);
    const w = hull ? 0.024 : big ? 0.019 : 0.013, l = hull ? 0.065 : big ? 0.07 : 0.038;
    this.fx.chunks.spawn(x - this.fwd.x * 0.25 + this.right.x * 0.04, y - this.fwd.y * 0.25 - 0.02, z - this.fwd.z * 0.25 + this.right.z * 0.04,
      this.right.x * (2 + Math.random() * 1.5) + this.fwd.x * 0.4, 2.2 + Math.random() * 1.4, this.right.z * (2 + Math.random() * 1.5) + this.fwd.z * 0.4, w, w, l, this.c, 1.6 + Math.random() * 0.6);
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    this.since += dt;
    this.heat = Math.max(0, this.heat - HEAT_DECAY * dt);
    if (this.lightT < FLASH_LIGHT_S) {
      this.lightT += dt;
      this.light.intensity = this.lightT < FLASH_LIGHT_S ? 6 + 60 * this.size : 0;
    }
    if (this.group.visible) {
      this.t += dt;
      const u = this.t / FLASH_S;
      if (u >= 1) this.group.visible = false;
      else {
        const k = 1 - u;
        let s = this.size * (0.85 + 0.3 * Math.random()) * (0.6 + 0.6 * k);
        this.group.scale.setScalar(s);
        // Never more than GLARE.flashCover of the screen, however close the muzzle sits to the eye.
        s *= this.coverClamp(s);
        this.group.scale.setScalar(s);
        this.hot.opacity = k;
        this.fireMat.opacity = 0.95 * k;
        this.glow.opacity = 0.55 * k;
        // The rail ring races forward off the muzzle.
        this.ring.position.z = -u * 3;
        this.ring.scale.setScalar(1 + u * 1.5);
      }
    }
    // A cooling barrel smokes.
    const rate = wispRate(this.heat, this.since);
    if (rate > 0 && this.muzzle) {
      this.wispAcc += rate * dt;
      if (this.wispAcc >= 1) {
        this.wispAcc -= 1;
        this.muzzle.getWorldPosition(this.w);
        this.c.setRGB(0.82, 0.82, 0.85);
        const t = this.since * 3;
        this.fx.smoke.spawn(this.w.x, this.w.y + 0.01, this.w.z, Math.sin(t) * 0.12, 0.35 + Math.random() * 0.2, Math.cos(t) * 0.12, this.c,
          0.9 + Math.random() * 0.4, 0.018 + 0.015 * Math.min(1, this.heat), -0.25, 1.5, 4.5);
      }
    } else this.wispAcc = 0;
  }
}

function rr(a: number): number { return (Math.random() * 2 - 1) * a; }
