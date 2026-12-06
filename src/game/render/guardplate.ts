// A gun's held shield (Emitter.guard; sim/guard.ts), drawn as an energy plate in the off hand's
// side of the view. Lowered it sits out of sight below the frame; raised (sim.guardUp: aim or
// crouch) it comes up left of centre, above the HUD text in the lower left, square to the view, never over the crosshair (its cover
// of the central region stays a few percent: debug.measure). Three bars along its top edge are the
// hits it has left; a block flashes it; a break drops it dark until the re-arm, then it is back.
// A held riot shield (the 'shield' family) is its own plate: GunView raises that one instead.
//
// Guard 1 (blocks) is a pale blue see-through energy hexagon. Guard 2 (reflects: a mirror shield) is a
// mirror: a brighter silver face with bands of reflected light and a sheen that sweeps across it, a double
// silver rim, so the two never look alike.

import * as THREE from 'three';
import { Spring } from './spring';

/**
 * Camera-space spots (metres, the camera looks down -z): raised, and lowered out of view. Raised it sits left
 * of centre between the middle and the lower third (about 21-34% across, 50-73% down at 16:9 and the 80° fov), clear of
 * the gun's readback and health text along the bottom left; it was lower and over that text.
 */
export const UP = new THREE.Vector3(-0.42, -0.12, -0.62);
const DOWN = new THREE.Vector3(-0.47, -0.6, -0.62);
/** The plate's radius (a hexagon, pointy side up), metres in camera space. */
export const R = 0.12;
/** Hit bars along the top: as many as the sim's GUARD_HITS. */
const BARS = 3;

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
    ? { face: '#dfe8f0', rim: '#ffffff', faceOpacity: 0.5, mirror: true, sheenRate: 0.45 }
    : { face: '#7fd8ff', rim: '#c8f2ff', faceOpacity: 0.2, mirror: false, sheenRate: 0 };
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
  private readonly face: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly innerRim: THREE.Mesh;
  private readonly bars: THREE.Mesh[] = [];
  private readonly faceMat = new THREE.MeshBasicMaterial({ color: '#7fd8ff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  private readonly rimMat = new THREE.MeshBasicMaterial({ color: '#c8f2ff', transparent: true, opacity: 0.85, depthWrite: false });
  private readonly innerRimMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false });
  private readonly mirrorMap = mirrorTexture();
  private readonly barMat: THREE.MeshBasicMaterial[] = [];
  private readonly lift = new Spring(140, 18);
  private flashT = 0;
  private enabled = false;
  private up = false;
  private hits = BARS;
  private broken = false;
  private look: PlateLook = plateLook(false);
  private time = 0;

  constructor() {
    this.face = new THREE.Mesh(new THREE.CircleGeometry(R, 6), this.faceMat);
    this.rim = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R, 6), this.rimMat);
    this.innerRim = new THREE.Mesh(new THREE.RingGeometry(R * 0.74, R * 0.79, 6), this.innerRimMat);
    this.face.rotation.z = Math.PI / 6;
    this.rim.rotation.z = Math.PI / 6;
    this.innerRim.rotation.z = Math.PI / 6;
    this.innerRim.position.z = 0.0005;
    this.innerRim.visible = false;
    this.node.add(this.face, this.rim, this.innerRim);
    for (let i = 0; i < BARS; i++) {
      const m = new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, opacity: 0.9, depthWrite: false });
      this.barMat.push(m);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.36, R * 0.08), m);
      b.position.set((i - (BARS - 1) / 2) * R * 0.44, R * 0.55, 0.001);
      this.bars.push(b);
      this.node.add(b);
    }
    // Tilted a little toward the centre, as if held on the forearm.
    this.node.rotation.set(0.05, 0.32, -0.08);
    // Counted as part of the held gun by the screen measure (it is held, not an effect).
    this.node.userData.measure = 'gun';
    this.node.position.copy(DOWN);
    this.node.visible = false;
    this.node.renderOrder = 10;
  }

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
  }

  /** The sim's guard each frame: raised, blocks left, and whether it is broken (re-arming). */
  setState(up: boolean, hits: number, broken: boolean): void {
    this.up = up;
    this.hits = hits;
    this.broken = broken;
  }

  /** A block landed on it (sim 'guard' event): a bright flash; a break flashes harder as it drops. */
  flash(broke: boolean): void { this.flashT = broke ? 0.35 : 0.18; }

  update(dt: number): void {
    if (!this.enabled) { this.node.visible = false; return; }
    this.time += dt;
    this.lift.target = this.up && !this.broken ? 1 : 0;
    this.lift.step(dt);
    const k = Math.max(0, Math.min(1.08, this.lift.x));
    this.node.visible = k > 0.02 || this.flashT > 0;
    this.node.position.lerpVectors(DOWN, UP, k);
    this.flashT = Math.max(0, this.flashT - dt);
    const f = this.flashT > 0 ? this.flashT / 0.18 : 0;
    const base = this.look.faceOpacity;
    this.faceMat.opacity = Math.min(0.8, (this.broken ? 0.06 : base) + 0.5 * f);
    this.rimMat.opacity = this.broken ? 0.25 : Math.min(1, 0.8 + 0.2 * f);
    this.innerRimMat.opacity = this.broken ? 0.15 : 0.7;
    // The mirror's glint sweeps across it.
    if (this.look.mirror) this.mirrorMap.offset.x = (this.time * this.look.sheenRate) % 1;
    for (let i = 0; i < BARS; i++) this.barMat[i]!.opacity = i < this.hits && !this.broken ? 0.95 : 0.15;
  }
}
