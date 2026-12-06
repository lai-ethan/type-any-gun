// Where the first-person gun sits on screen, and how much of it it covers: the
// view anchor GunView hangs the gun from, and a pure projection of a layout's
// parts (gunparts.ts) through it to normalised device coordinates (x, y in -1..1,
// x right, y up). The bounds test holds every gun to a corner of the screen.

import * as THREE from 'three';
import type { GunLayout, PartSpec } from './gunparts';

/** Where the gun's grip sits in camera space: low and right, clear of the crosshair. */
export const VIEW_ANCHOR: readonly [number, number, number] = [0.16, -0.165, -0.4];
/**
 * How the gun is turned in view (radians, XYZ): yawed left so its barrel points in
 * toward the crosshair and its left side shows, pitched up a touch and rolled a little.
 */
export const VIEW_TURN: readonly [number, number, number] = [0.04, 0.15, 0.06];
/** The gun's size in view (1 = the parts' metres). */
export const VIEW_SCALE = 0.74;
/** The camera's vertical field of view at rest, degrees (scene.ts FOV). */
export const VIEW_FOV = 80;
/** The camera's near plane, m (scene.ts). */
const NEAR = 0.05;
/** Most of the screen's width a gun may cover. */
export const MAX_VIEW_WIDTH = 0.22;
/** Most of the screen's area (its on-screen box, 0..1) a gun may cover. */
export const MAX_VIEW_AREA = 0.18;

/** The fraction of the screen an extent's on-screen box covers. */
export function viewArea(x: ViewExtent): number {
  return Math.max(0, x.maxX - x.minX) * Math.max(0, x.maxY - x.minY) / 4;
}

/** The local half-extents of a part's shape (gunparts.ts PartSpec sizes). */
function halfExtents(p: PartSpec, out: THREE.Vector3): THREE.Vector3 {
  const [a, b, c] = p.size;
  switch (p.shape) {
    case 'box': return out.set(a / 2, b / 2, c / 2);
    case 'cyl': return out.set(a, b / 2, c); // radius, half length (along y), radius
    case 'ring': return out.set(a * 1.16, b * 1.16, c * 0.16); // torus about z, tube 0.16
    case 'ball': case 'blob': return out.set(a, b, c);
    case 'cone': return out.set(a, b / 2, c);
  }
}

/** minDepth: the nearest corner's distance in front of the eye (m): under the near plane the gun clips the camera. */
export interface ViewExtent { minX: number; maxX: number; minY: number; maxY: number; width01: number; minDepth: number }

/** An animation pose of the rig (gun space offset and Euler XYZ turn), as GunView sets rig.position / rig.rotation. */
export interface RigPose { pos: readonly [number, number, number]; rot: readonly [number, number, number] }

const corner = new THREE.Vector3();
const half = new THREE.Vector3();
const anchorM = new THREE.Matrix4();
const partM = new THREE.Matrix4();
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const one = new THREE.Vector3(1, 1, 1);
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const poseM = new THREE.Matrix4();

/**
 * The on-screen box (NDC, clipped to the screen) covered by `parts` hung from the view anchor at the layout's
 * scale, on a screen of `aspect` with vertical FOV `fovDeg`; `width01` is the fraction of the screen's width.
 */
export function viewExtent(parts: readonly PartSpec[], layoutScale: number, aspect = 16 / 9, fovDeg = VIEW_FOV, pose?: RigPose): ViewExtent {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  anchorM.compose(pos.set(...VIEW_ANCHOR), q.setFromEuler(e.set(...VIEW_TURN)), scl.setScalar(VIEW_SCALE));
  // GunView: anchor (view scale) → rig (pose, then the layout's scale) → parts.
  poseM.compose(pos.set(...(pose?.pos ?? [0, 0, 0])), q.setFromEuler(e.set(...(pose?.rot ?? [0, 0, 0]))), scl.setScalar(layoutScale));
  anchorM.multiply(poseM);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minDepth = Infinity;
  for (const p of parts) {
    halfExtents(p, half);
    partM.compose(pos.set(...p.pos), q.setFromEuler(e.set(...p.rot)), one);
    m.multiplyMatrices(anchorM, partM);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z).applyMatrix4(m);
      // Corners at or behind the near plane are not drawn (they leave the view past its edge).
      const d = -corner.z;
      if (d < minDepth) minDepth = d;
      if (d < NEAR) continue;
      const x = (corner.x * f) / (aspect * d), y = (corner.y * f) / d;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // Only what is on screen counts: a part wholly off an edge covers nothing.
    if (x0 > x1 || x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) continue;
    minX = Math.min(minX, Math.max(-1, x0)); maxX = Math.max(maxX, Math.min(1, x1));
    minY = Math.min(minY, Math.max(-1, y0)); maxY = Math.max(maxY, Math.min(1, y1));
  }
  if (minX > maxX) return { minX: 0, maxX: 0, minY: 0, maxY: 0, width01: 0, minDepth };
  return { minX, maxX, minY, maxY, width01: (maxX - minX) / 2, minDepth };
}

/** viewExtent of a whole layout. */
export function layoutExtent(l: GunLayout, aspect = 16 / 9, fovDeg = VIEW_FOV, pose?: RigPose): ViewExtent {
  return viewExtent(l.parts, l.scale, aspect, fovDeg, pose);
}
