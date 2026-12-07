// A gun's held shield (Emitter.guard; sim/guard.ts), drawn as a wide see-through plate across the lower
// middle of the view. Lowered it sits out of sight below the frame; raised (sim.guardUp: aim or crouch)
// it comes up square to the view with its top edge well under the crosshair (the line of fire stays
// clear: the gun fires over it). Bars along its top edge are the blocks it has left; every block it has
// taken leaves a crack across the face; a block flashes it; a break flashes it white and drops it, and a
// re-arm bar fills under the crosshair until it is back whole.
// A held riot shield (the 'shield' family) is its own plate: GunView raises that one instead.
//
// Guard 1 (blocks) is a pale blue see-through energy plate. Guard 2 (reflects: a mirror shield) is a
// mirror: a brighter silver face with bands of reflected light and a sheen that sweeps across it, a double
// silver rim, so the two never look alike.

import * as THREE from 'three';
import { GUARD_HITS } from '../../sim/guard';
import { Spring } from './spring';

/**
 * Camera-space spots (metres, the camera looks down -z): raised, and lowered out of view. Raised it covers
 * the lower middle: about 35-65% across and 64-93% down at 16:9 and the 80° fov, its top edge some 14° under
 * the crosshair.
 */
export const UP = new THREE.Vector3(0, -0.3, -0.62);
const DOWN = new THREE.Vector3(0, -0.85, -0.62);
/** The plate's radius (a flat-topped hexagon) before its sideways stretch SX, metres in camera space. */
export const R = 0.17;
export const SX = 1.6;
/** Where the re-arm bar sits while the plate is broken (camera space), and its width. */
const REARM_AT = new THREE.Vector3(0, -0.12, -0.62);
const REARM_W = 0.22;
/** Seconds of the break's white flash. */
const BREAK_S = 0.3;

/** The raised plate's corners in camera space (for checks of what it covers). */
export function plateCorners(): THREE.Vector3[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return new THREE.Vector3(UP.x + Math.cos(a) * R * SX, UP.y + Math.sin(a) * R, UP.z);
  });
}

/** How a plate of guard level 1 (blocks) or 2 (reflects) is drawn. Pure: tests read it. */
export interface PlateLook {
  face: string; rim: string; faceOpacity: number;
  /** A mirror: the face carries reflected bands and a moving sheen, and an inner rim doubles the outer one. */
  mirror: boolean;
  /** Sheen sweeps across the face per second (0: none). */
  sheenRate: number;
}

export function plateLook(reflect: boolean): PlateLook {
  return reflect
    ? { face: '#dfe8f0', rim: '#ffffff', faceOpacity: 0.4, mirror: true, sheenRate: 0.45 }
    : { face: '#7fd8ff', rim: '#c8f2ff', faceOpacity: 0.16, mirror: false, sheenRate: 0 };
}

/**
 * The cracks a block leaves, in plate space (before the stretch): crack i is a short jagged line of
 * segments from a point on the face. Fixed (no randomness), one per block the plate can take.
 */
export function crackPaths(n = GUARD_HITS): [number, number][][] {
  const out: [number, number][][] = [];
  for (let i = 0; i < n; i++) {
    // Spread over the face: a golden-angle walk, kept inside the hexagon.
    const a0 = i * 2.39996 + 0.6;
    const r0 = R * (0.25 + 0.45 * ((i * 0.618) % 1));
    let x = Math.cos(a0) * r0 * 0.9;
    let y = Math.sin(a0) * r0 * 0.7;
    const path: [number, number][] = [[x, y]];
    let dir = a0 + Math.PI * 0.6;
    for (let k = 0; k < 4; k++) {
      dir += (k % 2 ? -0.7 : 0.55) * (1 + 0.2 * i);
      x = Math.max(-R * 0.9, Math.min(R * 0.9, x + Math.cos(dir) * R * 0.22));
      y = Math.max(-R * 0.8, Math.min(R * 0.8, y + Math.sin(dir) * R * 0.22));
      path.push([x, y]);
    }
    out.push(path);
  }
  return out;
}

/**
 * The mirror face's texture: cool silver with soft diagonal bands of sky and floor reflected in it, and one
 * bright diagonal glint (repeating along x, so offsetting it sweeps the glint across). A DataTexture: no DOM.
 */
function mirrorTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = y / (n - 1);
      // Sky above, floor below, a bright horizon line between.
      let r = 150 + 80 * v, g = 165 + 75 * v, b = 185 + 65 * v;
      const horizon = Math.exp(-((v - 0.48) ** 2) / 0.002);
      r += 60 * horizon; g += 60 * horizon; b += 55 * horizon;
      // The glint: a narrow band along a diagonal, wrapping in x.
      const d = ((x / n + v * 0.6) % 1 + 1) % 1;
      const glint = Math.exp(-((d - 0.5) ** 2) / 0.0025);
      r += 120 * glint; g += 120 * glint; b += 120 * glint;
      const i = (y * n + x) * 4;
      data[i] = Math.min(255, r); data[i + 1] = Math.min(255, g); data[i + 2] = Math.min(255, b); data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export class GuardPlate {
  readonly node = new THREE.Group();
  private readonly plate = new THREE.Group();
  private readonly face: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly innerRim: THREE.Mesh;
  private readonly bars: THREE.Mesh[] = [];
  private readonly cracks: THREE.Group[] = [];
  private readonly rearmBack: THREE.Mesh;
  private readonly rearmFill: THREE.Mesh;
  private readonly faceMat = new THREE.MeshBasicMaterial({ color: '#7fd8ff', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  private readonly rimMat = new THREE.MeshBasicMaterial({ color: '#c8f2ff', transparent: true, opacity: 0.85, depthWrite: false });
  private readonly innerRimMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false });
  private readonly crackMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
  private readonly rearmBackMat = new THREE.MeshBasicMaterial({ color: '#0a1820', transparent: true, opacity: 0.6, depthWrite: false });
  private readonly rearmFillMat = new THREE.MeshBasicMaterial({ color: '#7fd8ff', transparent: true, opacity: 0.9, depthWrite: false });
  private readonly mirrorMap = mirrorTexture();
  private readonly barMat: THREE.MeshBasicMaterial[] = [];
  private readonly lift = new Spring(140, 18);
  private flashT = 0;
  private breakT = 0;
  private enabled = false;
  private up = false;
  private hits = GUARD_HITS;
  private broken = false;
  private rearm01 = 1;
  private look: PlateLook = plateLook(false);
  private time = 0;

  constructor() {
    this.face = new THREE.Mesh(new THREE.CircleGeometry(R, 6), this.faceMat);
    this.rim = new THREE.Mesh(new THREE.RingGeometry(R * 0.94, R, 6), this.rimMat);
    this.innerRim = new THREE.Mesh(new THREE.RingGeometry(R * 0.78, R * 0.82, 6), this.innerRimMat);
    this.innerRim.position.z = 0.0005;
    this.innerRim.visible = false;
    this.plate.add(this.face, this.rim, this.innerRim);
    // Cracks: thin bright segments, one group per block taken.
    for (const path of crackPaths()) {
      const g = new THREE.Group();
      for (let k = 1; k < path.length; k++) {
        const [x0, y0] = path[k - 1]!;
        const [x1, y1] = path[k]!;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const seg = new THREE.Mesh(new THREE.PlaneGeometry(len, R * 0.022 * (1.4 - k * 0.2)), this.crackMat);
        seg.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0.001);
        seg.rotation.z = Math.atan2(y1 - y0, x1 - x0);
        g.add(seg);
      }
      g.visible = false;
      this.cracks.push(g);
      this.plate.add(g);
    }
    for (let i = 0; i < GUARD_HITS; i++) {
      const m = new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, opacity: 0.9, depthWrite: false });
      this.barMat.push(m);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.2, R * 0.07), m);
      b.position.set((i - (GUARD_HITS - 1) / 2) * R * 0.26, R * 0.72, 0.001);
      this.bars.push(b);
      this.plate.add(b);
    }
    // Stretched wide (the plate covers the lower middle), square to the view.
    this.plate.scale.set(SX, 1, 1);
    this.node.add(this.plate);
    // The re-arm bar: shown while broken, under the crosshair, filling as the plate comes back.
    this.rearmBack = new THREE.Mesh(new THREE.PlaneGeometry(REARM_W, 0.014), this.rearmBackMat);
    this.rearmFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.008), this.rearmFillMat);
    this.rearmBack.visible = false;
    this.rearmFill.visible = false;
    this.rearmBack.renderOrder = 11;
    this.rearmFill.renderOrder = 12;
    // Counted as part of the held gun by the screen measure (it is held, not an effect).
    this.node.userData.measure = 'gun';
    this.rearmBack.userData.measure = 'gun';
    this.rearmFill.userData.measure = 'gun';
    this.node.position.copy(DOWN);
    this.node.visible = false;
    this.node.renderOrder = 10;
  }

  /** The re-arm bar's meshes (GunView hangs them on the camera beside the plate). */
  get rearmBar(): THREE.Object3D[] { return [this.rearmBack, this.rearmFill]; }

  /** Whether the gun has a held shield (and so a plate), the gun's colour, and whether it reflects (guard 2: a mirror). */
  setEnabled(on: boolean, colour: string, reflect: boolean): void {
    this.enabled = on;
    this.look = plateLook(reflect);
    const c = new THREE.Color(colour);
    // Its own tint, nudged toward the gun's colour so it belongs to the gun (a mirror only a touch).
    this.faceMat.color.set(this.look.face).lerp(c, this.look.mirror ? 0.08 : 0.25);
    this.faceMat.map = this.look.mirror ? this.mirrorMap : null;
    this.faceMat.needsUpdate = true;
    this.rimMat.color.set(this.look.rim);
    this.innerRim.visible = this.look.mirror;
    this.lift.x = 0;
    this.lift.v = 0;
    this.node.visible = false;
    this.rearmBack.visible = false;
    this.rearmFill.visible = false;
  }

  /** The sim's guard each frame: raised, blocks left, whether it is broken (re-arming) and how far the re-arm is (0..1). */
  setState(up: boolean, hits: number, broken: boolean, rearm01 = 1): void {
    if (broken && !this.broken) this.breakT = BREAK_S;
    this.up = up;
    this.hits = hits;
    this.broken = broken;
    this.rearm01 = Math.max(0, Math.min(1, rearm01));
  }

  /** A block landed on it (sim 'guard' event): a bright flash; a break flashes harder as it drops. */
  flash(broke: boolean): void { this.flashT = broke ? 0.35 : 0.18; }

  /** Cracks showing now (one per block taken; all of them while broken). */
  get cracksShown(): number { return this.cracks.filter((c) => c.visible).length; }
  /** True while the re-arm bar is up. */
  get rearmShown(): boolean { return this.rearmFill.visible; }

  update(dt: number): void {
    if (!this.enabled) {
      this.node.visible = false;
      this.rearmBack.visible = false;
      this.rearmFill.visible = false;
      return;
    }
    this.time += dt;
    this.lift.target = this.up && !this.broken ? 1 : 0;
    this.lift.step(dt);
    const k = Math.max(0, Math.min(1.08, this.lift.x));
    this.breakT = Math.max(0, this.breakT - dt);
    this.node.visible = k > 0.02 || this.flashT > 0 || this.breakT > 0;
    this.node.position.lerpVectors(DOWN, UP, k);
    this.flashT = Math.max(0, this.flashT - dt);
    const f = this.flashT > 0 ? this.flashT / 0.18 : 0;
    const base = this.look.faceOpacity;
    // A break: a white flash that bulges the face a touch as it drops away.
    const b = this.breakT / BREAK_S;
    this.faceMat.opacity = Math.min(0.8, (this.broken ? 0.05 + 0.6 * b : base) + 0.45 * f);
    this.rimMat.opacity = this.broken ? 0.2 + 0.7 * b : Math.min(1, 0.8 + 0.2 * f);
    this.innerRimMat.opacity = this.broken ? 0.15 : 0.7;
    this.plate.scale.set(SX * (1 + 0.08 * b), 1 + 0.08 * b, 1);
    // The mirror's glint sweeps across it.
    if (this.look.mirror) this.mirrorMap.offset.x = (this.time * this.look.sheenRate) % 1;
    const taken = this.broken ? GUARD_HITS : Math.max(0, GUARD_HITS - this.hits);
    for (let i = 0; i < this.cracks.length; i++) this.cracks[i]!.visible = i < taken;
    this.crackMat.opacity = this.broken ? 0.4 * b : 0.85;
    for (let i = 0; i < GUARD_HITS; i++) this.barMat[i]!.opacity = i < this.hits && !this.broken ? 0.95 : 0.15;
    // Broken: the re-arm bar fills under the crosshair until the plate is back.
    const showBar = this.broken;
    this.rearmBack.visible = showBar;
    this.rearmFill.visible = showBar;
    if (showBar) {
      this.rearmBack.position.copy(REARM_AT);
      const w = Math.max(1e-3, REARM_W * this.rearm01);
      this.rearmFill.scale.set(w, 1, 1);
      this.rearmFill.position.set(REARM_AT.x - REARM_W / 2 + w / 2, REARM_AT.y, REARM_AT.z + 0.0005);
    }
  }
}
