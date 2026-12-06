// Speed lines: thin white streaks rushing past the edges of the view when the
// player moves fast (camfeel.ts speedLines). A fixed pool of instances in camera
// space, kept out of the middle of the screen; nothing allocated per frame.

import * as THREE from 'three';

const N = 28;
/** Streaks live between these depths in front of the eye, m. */
const FAR = 7;
const NEAR = 0.6;

export class SpeedLines {
  private readonly mesh: THREE.InstancedMesh;
  private readonly mat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
  private readonly ang = new Float32Array(N);
  private readonly rad = new Float32Array(N);
  private readonly z = new Float32Array(N);
  private readonly len = new Float32Array(N);
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private shown = -1;

  constructor(camera: THREE.Camera) {
    // A thin bar along z (the view direction), centred.
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.mat, N);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N; i++) this.respawn(i, NEAR + Math.random() * (FAR - NEAR));
    camera.add(this.mesh);
  }

  private respawn(i: number, z: number): void {
    this.ang[i] = Math.random() * Math.PI * 2;
    // Out at the edges: 55% to 95% of the way from the centre.
    this.rad[i] = 0.55 + Math.random() * 0.4;
    this.z[i] = z;
    this.len[i] = 0.5 + Math.random() * 0.9;
  }

  /** `amount` 0..1 (camfeel lines), `speed` m/s (how fast they rush), `tanHalf` = tan(vertical FOV / 2), `aspect`. */
  update(dt: number, amount: number, speed: number, tanHalf: number, aspect: number): void {
    const a = Math.round(Math.max(0, Math.min(1, amount)) * 50) / 50;
    if (a !== this.shown) {
      this.shown = a;
      this.mesh.visible = a > 0;
      this.mat.opacity = 0.32 * a;
    }
    if (a <= 0 || !(dt > 0)) return;
    const rush = Math.max(8, speed) * 2.2 * dt;
    for (let i = 0; i < N; i++) {
      let z = this.z[i]! - rush;
      if (z < NEAR) { this.respawn(i, FAR - Math.random() * 1.5); z = this.z[i]!; }
      this.z[i] = z;
      const r = this.rad[i]!, an = this.ang[i]!;
      this.p.set(Math.cos(an) * r * z * tanHalf * aspect, Math.sin(an) * r * z * tanHalf, -z);
      const w = 0.006 + 0.004 * a;
      this.s.set(w, w, this.len[i]! * (0.4 + 0.6 * a));
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
