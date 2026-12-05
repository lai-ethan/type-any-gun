// Swept collision tests for spheres moving in a straight line over one step.
// Times are in seconds within [0, dt]. The `...Into` / out-parameter forms do
// not allocate, for the per-shot hot loop.

import type { AABB, Vec3 } from './types';

/**
 * Entry time of a sphere (centre p, velocity v, radius r) into a box within dt,
 * and the outward normal of the face it enters through. The box is expanded by r
 * on every side (corners are treated as square). A sphere already overlapping
 * the box returns t = 0 and the normal of the nearest face.
 * Returns -1 for no contact; otherwise writes the normal into `outNormal`.
 */
export function sweepSphereAABBInto(p: Vec3, v: Vec3, r: number, box: AABB, dt: number, outNormal: Vec3): number {
  let tEnter = -Infinity;
  let tExit = Infinity;
  let axis = -1;
  let sign = 0;
  let inside = true;
  for (let i = 0; i < 3; i++) {
    const lo = box.min[i]! - r;
    const hi = box.max[i]! + r;
    const pi = p[i]!;
    const vi = v[i]!;
    if (pi < lo || pi > hi) inside = false;
    if (vi === 0) {
      if (pi < lo || pi > hi) return -1;
      continue;
    }
    let t0 = (lo - pi) / vi;
    let t1 = (hi - pi) / vi;
    // Entering through the low face means moving +, so the face normal is -.
    let s = -1;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; s = 1; }
    if (t0 > tEnter) { tEnter = t0; axis = i; sign = s; }
    if (t1 < tExit) tExit = t1;
  }
  if (inside) {
    // Nearest face of the expanded box.
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const dLo = p[i]! - (box.min[i]! - r);
      const dHi = box.max[i]! + r - p[i]!;
      if (dLo < best) { best = dLo; axis = i; sign = -1; }
      if (dHi < best) { best = dHi; axis = i; sign = 1; }
    }
    outNormal[0] = 0; outNormal[1] = 0; outNormal[2] = 0;
    outNormal[axis] = sign;
    return 0;
  }
  if (axis < 0 || tEnter > tExit || tExit < 0 || tEnter > dt || tEnter < 0) return -1;
  outNormal[0] = 0; outNormal[1] = 0; outNormal[2] = 0;
  outNormal[axis] = sign;
  return tEnter;
}

export function sweepSphereAABB(p: Vec3, v: Vec3, r: number, box: AABB, dt: number): { t: number; normal: Vec3 } | null {
  const normal: Vec3 = [0, 0, 0];
  const t = sweepSphereAABBInto(p, v, r, box, dt, normal);
  return t < 0 ? null : { t, normal };
}

/**
 * Time at which a sphere inside a box (the arena bounds) first touches a wall
 * within dt, writing the wall's inward normal into `outNormal`. A sphere already
 * touching or past a wall returns 0. Returns -1 if no wall is reached this step.
 */
export function sweepSphereExit(p: Vec3, v: Vec3, r: number, box: AABB, dt: number, outNormal: Vec3): number {
  let best = Infinity;
  let axis = -1;
  let sign = 0;
  for (let i = 0; i < 3; i++) {
    const lo = box.min[i]! + r;
    const hi = box.max[i]! - r;
    const pi = p[i]!;
    const vi = v[i]!;
    let t = Infinity;
    let s = 0;
    if (pi <= lo && vi <= 0) { t = 0; s = 1; }
    else if (pi >= hi && vi >= 0) { t = 0; s = -1; }
    else if (vi > 0) { t = Math.max(0, (hi - pi) / vi); s = -1; }
    else if (vi < 0) { t = Math.max(0, (lo - pi) / vi); s = 1; }
    if (t < best) { best = t; axis = i; sign = s; }
  }
  if (axis < 0 || best > dt) return -1;
  outNormal[0] = 0; outNormal[1] = 0; outNormal[2] = 0;
  outNormal[axis] = sign;
  return best;
}

/** True if two spheres touch or overlap. */
export function sphereHit(a: Vec3, ar: number, b: Vec3, br: number): boolean {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  const rr = ar + br;
  return dx * dx + dy * dy + dz * dz <= rr * rr;
}

/**
 * First time within dt that a moving sphere (p, v, r) touches a still sphere
 * (c, cr). Already overlapping returns 0. Returns -1 for no contact.
 */
export function sweepSphereSphere(p: Vec3, v: Vec3, r: number, c: Vec3, cr: number, dt: number): number {
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  const dz = p[2] - c[2];
  const rr = r + cr;
  const cc = dx * dx + dy * dy + dz * dz - rr * rr;
  if (cc <= 0) return 0;
  const b = dx * v[0] + dy * v[1] + dz * v[2];
  if (b >= 0) return -1; // moving away or still
  const a = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const disc = b * b - a * cc;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  return t <= dt ? t : -1;
}
