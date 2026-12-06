// The arc a melee swing cuts (sim 'swing' event, sim/melee.ts cutArc): a thin bright band out at
// the weapon's reach, as wide as the arc the sim cuts, tilted with the aim and a little under the
// eye, gone in a blink. It shows where the swing reaches, so a hit at the edge reads as a hit.
// Restrained: a narrow band near the tip, additive, under 0.2 s; never over an enemy for long.

import * as THREE from 'three';
import type { Vec3 } from '../../sim/types';

const POOL = 3;
const LIFE_S = 0.16;
/** The band covers the outer part of the reach only (inner radius as a fraction of it). */
const INNER = 0.82;
/** Under the eye, so the band never crosses the crosshair head-on. */
const BELOW_EYE_M = 0.3;

interface Arc { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; peak: number }

export class SwingArcs {
  private readonly arcs: Arc[] = [];
  private readonly geos = new Map<number, THREE.BufferGeometry>();
  private next = 0;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(this.geo(90), mat);
      mesh.visible = false;
      mesh.rotation.order = 'YXZ';
      mesh.userData.measure = 'fx';
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.arcs.push({ mesh, mat, t: 1, peak: 0 });
    }
  }

  /** A unit band (radius 1) lying flat, `deg` wide, centred straight ahead (-z). Cached per 10 degrees. */
  private geo(deg: number): THREE.BufferGeometry {
    const k = Math.max(10, Math.min(180, Math.round(deg / 10) * 10));
    let g = this.geos.get(k);
    if (!g) {
      const half = (k * Math.PI) / 360;
      g = new THREE.RingGeometry(INNER, 1, Math.max(6, Math.round(k / 6)), 1, Math.PI / 2 - half, 2 * half).rotateX(-Math.PI / 2);
      g.userData.fill = 1 - INNER * INNER;
      this.geos.set(k, g);
    }
    return g;
  }

  /** A swing from the eye `pos` along unit `dir`, `reach` m out and `arcDeg` wide; `heavy` (a hammer) burns a little longer. */
  show(pos: Vec3, dir: Vec3, reach: number, arcDeg: number, css: string, heavy: boolean): void {
    const a = this.arcs[this.next]!;
    this.next = (this.next + 1) % POOL;
    a.mesh.geometry = this.geo(arcDeg);
    a.mesh.position.set(pos[0], pos[1] - BELOW_EYE_M, pos[2]);
    const r = Math.max(0.8, reach * 0.95);
    a.mesh.scale.set(r, 1, r);
    const yaw = Math.atan2(-dir[0], -dir[2]);
    const pitch = Math.asin(Math.max(-1, Math.min(1, dir[1])));
    a.mesh.rotation.set(pitch, yaw, 0);
    a.mat.color.set(css);
    a.peak = heavy ? 0.75 : 0.6;
    a.t = heavy ? -0.4 : 0;
    a.mesh.visible = true;
  }

  update(dt: number): void {
    for (const a of this.arcs) {
      if (a.t >= 1) continue;
      a.t += dt / LIFE_S;
      if (a.t >= 1) { a.mesh.visible = false; continue; }
      const f = Math.min(1, 1 - Math.max(0, a.t));
      a.mat.opacity = a.peak * f * f;
    }
  }
}
