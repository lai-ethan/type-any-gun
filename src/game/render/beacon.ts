// Beacons: a tall column of light standing on a world point (a challenge's pad,
// the Mending Spring) so the player can find it from anywhere in the room,
// over cover and through the fog. A beacon is a soft outer shaft, a bright thin
// core and a ring on the floor; all additive, unlit and never writing depth, so
// they cost a few draw calls and nothing else.
//
// Pooled: a fixed handful of slots, shared geometry; per frame call begin(),
// add() for each point, then end(dt). Unused slots hide.

import * as THREE from 'three';

/** How many beacons can stand at once. */
export const BEACON_SLOTS = 4;
/** Column height in metres: taller than any room's walls. */
export const BEACON_HEIGHT_M = 40;

const SHAFT = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0);
const RING = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
const DISC = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
/** A loud beacon (the pad): its pulse ring runs out from the centre to the edge in this many seconds. */
export const PULSE_S = 1.2;

interface Slot {
  g: THREE.Group;
  shaft: THREE.Mesh; shaftMat: THREE.MeshBasicMaterial;
  core: THREE.Mesh; coreMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial;
  /** A loud beacon's floor: a filled disc that breathes and a ring that pulses outward. */
  disc: THREE.Mesh; discMat: THREE.MeshBasicMaterial;
  pulse: THREE.Mesh; pulseMat: THREE.MeshBasicMaterial;
}

const additive = (opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });

export class BeaconLayer {
  private readonly slots: Slot[] = [];
  private used = 0;
  private time = 0;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < BEACON_SLOTS; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const shaftMat = additive(0.16), coreMat = additive(0.55), ringMat = additive(0.6);
      const shaft = new THREE.Mesh(SHAFT, shaftMat);
      const core = new THREE.Mesh(SHAFT, coreMat);
      const ring = new THREE.Mesh(RING, ringMat);
      const discMat = additive(0), pulseMat = additive(0);
      const disc = new THREE.Mesh(DISC, discMat);
      const pulse = new THREE.Mesh(RING, pulseMat);
      shaft.scale.set(0.55, BEACON_HEIGHT_M, 0.55);
      core.scale.set(0.12, BEACON_HEIGHT_M, 0.12);
      ring.position.y = 0.04;
      disc.position.y = 0.03;
      pulse.position.y = 0.05;
      for (const m of [shaft, core, ring, disc, pulse]) { m.renderOrder = 5; m.frustumCulled = false; g.add(m); }
      scene.add(g);
      this.slots.push({ g, shaft, shaftMat, core, coreMat, ring, ringMat, disc, discMat, pulse, pulseMat });
    }
  }

  /** Start a frame's beacons. */
  begin(): void { this.used = 0; }

  /**
   * A beacon on `pos` (floor point) this frame. `radius` sizes the floor ring
   * (the pad's radius); `active` brightens it (the player is standing in it).
   */
  add(pos: ArrayLike<number>, color: number, radius = 2, active = false, loud = false): void {
    const s = this.slots[this.used];
    if (!s) return;
    this.used++;
    s.g.visible = true;
    s.g.position.set(pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0);
    s.shaftMat.color.setHex(color);
    s.coreMat.color.setHex(color);
    s.ringMat.color.setHex(color);
    s.ring.scale.set(radius, 1, radius);
    // A slow breath so it reads as alive; brighter and steadier when stood in.
    const breath = 0.75 + 0.25 * Math.sin(this.time * 2.4 + this.used);
    // A loud beacon (the pad) is a wide bright column over the whole pad, a filled floor disc and a pulse.
    const w = loud ? Math.max(0.55, radius * 0.45) : 0.55;
    s.shaft.scale.set(w, BEACON_HEIGHT_M, w);
    s.core.scale.set(loud ? 0.22 : 0.12, BEACON_HEIGHT_M, loud ? 0.22 : 0.12);
    s.shaftMat.opacity = (active ? 0.26 : loud ? 0.24 : 0.16) * breath;
    s.coreMat.opacity = active ? 0.8 : (loud ? 0.65 : 0.5) * breath + 0.1;
    s.ringMat.opacity = active ? 0.85 : loud ? 0.8 : 0.45 + 0.2 * breath;
    s.discMat.color.setHex(color);
    s.pulseMat.color.setHex(color);
    s.disc.scale.set(radius, 1, radius);
    s.discMat.opacity = loud ? (active ? 0.4 : 0.16 + 0.14 * breath) : 0;
    const k = (this.time % PULSE_S) / PULSE_S;
    s.pulse.scale.set(radius * (0.25 + 0.75 * k), 1, radius * (0.25 + 0.75 * k));
    s.pulseMat.opacity = loud ? 0.7 * (1 - k) : 0;
  }

  /** End the frame: unused slots hide. */
  end(dt: number): void {
    this.time += dt;
    for (let i = this.used; i < this.slots.length; i++) this.slots[i]!.g.visible = false;
  }
}
