// The hurt-direction cue near the crosshair: a short red arc on a ring round the
// centre of the view, on the side the hit came from (0 ahead = top, π/2 right =
// right side), so the player reads where it came from without looking away from
// what they aim at. The HUD's edge wedges stay; this one sits where the eye is.
//
// Camera-space: a few pooled arcs hung on the camera, drawn over the world (no
// depth test), each fading out over HURT_CUE_S. No allocation per hit or frame.

import * as THREE from 'three';

/** Seconds an arc shows (full for the first third, then fading). */
export const HURT_CUE_S = 0.7;
/** Ring radius as a share of the view's half-height: near the crosshair, clear of it. */
export const HURT_CUE_RAD = 0.2;
/** The arc's length (radians round the ring) and its thickness as a share of the half-height. */
export const HURT_CUE_ARC = 0.9;
export const HURT_CUE_THICK = 0.014;
const CUES = 3;
/** Distance in front of the camera (beyond the 0.05 near plane). */
const Z = 0.08;

/** Opacity of an arc `t` seconds in. */
export function hurtCueOpacity(t: number): number {
  if (t < 0 || t >= HURT_CUE_S) return 0;
  const hold = HURT_CUE_S / 3;
  return t <= hold ? 0.9 : 0.9 * (1 - (t - hold) / (HURT_CUE_S - hold));
}

export class HurtCue {
  private readonly arcs: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number }[] = [];
  private next = 0;
  private readonly root = new THREE.Group();

  constructor(private readonly camera: THREE.Camera) {
    // One arc centred on the top of the ring (thetaStart from +x, counter-clockwise), turned to each hit's side.
    const geo = new THREE.RingGeometry(1 - HURT_CUE_THICK / HURT_CUE_RAD, 1 + HURT_CUE_THICK / HURT_CUE_RAD, 20, 1, Math.PI / 2 - HURT_CUE_ARC / 2, HURT_CUE_ARC);
    for (let i = 0; i < CUES; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 1001;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.userData.measure = 'fx';
      mesh.userData.noGlare = true;
      this.root.add(mesh);
      this.arcs.push({ mesh, mat, t: HURT_CUE_S });
    }
    this.root.position.set(0, 0, -Z);
    camera.add(this.root);
  }

  /** A hit from `angle` (radians: 0 ahead, π/2 right; hudmodel.hurtAngle). */
  show(angle: number): void {
    const a = this.arcs[this.next]!;
    this.next = (this.next + 1) % CUES;
    a.t = 0;
    a.mesh.rotation.z = -angle;
    a.mesh.visible = true;
    a.mat.opacity = hurtCueOpacity(0);
  }

  update(dt: number): void {
    const cam = this.camera as THREE.PerspectiveCamera;
    const half = Z * Math.tan(((cam.fov ?? 70) * Math.PI) / 360);
    this.root.scale.setScalar(half * HURT_CUE_RAD);
    for (const a of this.arcs) {
      if (!a.mesh.visible) continue;
      a.t += dt;
      const o = hurtCueOpacity(a.t);
      if (o <= 0) { a.mesh.visible = false; continue; }
      a.mat.opacity = o;
    }
  }
}
