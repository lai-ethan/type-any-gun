// A gun's held shield (Emitter.guard; sim/guard.ts), drawn as an energy plate in the off hand's
// side of the view. Lowered it sits out of sight below the frame; raised (sim.guardUp: aim or
// crouch) it comes up left of centre, above the HUD text in the lower left, square to the view, never over the crosshair (its cover
// of the central region stays a few percent: debug.measure). Three bars along its top edge are the
// hits it has left; a block flashes it; a break drops it dark until the re-arm, then it is back.
// A held riot shield (the 'shield' family) is its own plate: GunView raises that one instead.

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

export class GuardPlate {
  readonly node = new THREE.Group();
  private readonly face: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly bars: THREE.Mesh[] = [];
  private readonly faceMat = new THREE.MeshBasicMaterial({ color: '#7fd8ff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  private readonly rimMat = new THREE.MeshBasicMaterial({ color: '#c8f2ff', transparent: true, opacity: 0.85, depthWrite: false });
  private readonly barMat: THREE.MeshBasicMaterial[] = [];
  private readonly lift = new Spring(140, 18);
  private flashT = 0;
  private enabled = false;
  private up = false;
  private hits = BARS;
  private broken = false;
  private reflect = false;

  constructor() {
    this.face = new THREE.Mesh(new THREE.CircleGeometry(R, 6), this.faceMat);
    this.rim = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R, 6), this.rimMat);
    this.face.rotation.z = Math.PI / 6;
    this.rim.rotation.z = Math.PI / 6;
    this.node.add(this.face, this.rim);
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

  /** Whether the gun has a held shield (and so a plate), and the gun's colours for it. */
  setEnabled(on: boolean, colour: string, reflect: boolean): void {
    this.enabled = on;
    this.reflect = reflect;
    const c = new THREE.Color(colour);
    // Its own cool tint, nudged toward the gun's colour so it belongs to the gun.
    this.faceMat.color.set(reflect ? '#ffe08a' : '#7fd8ff').lerp(c, 0.25);
    this.rimMat.color.set(reflect ? '#fff4d0' : '#c8f2ff');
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
    this.lift.target = this.up && !this.broken ? 1 : 0;
    this.lift.step(dt);
    const k = Math.max(0, Math.min(1.08, this.lift.x));
    this.node.visible = k > 0.02 || this.flashT > 0;
    this.node.position.lerpVectors(DOWN, UP, k);
    this.flashT = Math.max(0, this.flashT - dt);
    const f = this.flashT > 0 ? this.flashT / 0.18 : 0;
    this.faceMat.opacity = Math.min(0.75, (this.broken ? 0.06 : 0.2) + 0.5 * f);
    this.rimMat.opacity = this.broken ? 0.25 : Math.min(1, 0.8 + 0.2 * f);
    for (let i = 0; i < BARS; i++) this.barMat[i]!.opacity = i < this.hits && !this.broken ? 0.95 : 0.15;
    void this.reflect;
  }
}
