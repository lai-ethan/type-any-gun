// Enemy navigation: a coarse flow field toward the player over the arena floor.
// Pure and deterministic (no clock, no randomness, no allocation per query).
//
// The floor is cut into NAV_CELL squares. A cell is blocked when a solid that
// blocks enemies (taller than HOP_H and reaching down into the enemies' band,
// see blocksEnemies) comes within NAV_INFLATE of its centre. Lower solids
// (crates, the first steps of a stair) are not walked round: enemies hop onto
// them (floorAt). The field is a Dijkstra distance from the player's cell, 8-way
// without cutting corners; blocked cells may be crossed at a high cost, so a
// player standing on a tower still pulls enemies to its foot.
//
// enemies.ts refreshes the field at a low rate (when the player changes cell, at
// most every NAV_REFRESH_S) and an enemy without a clear straight line to its
// goal walks down it (flowDir).

import type { AABB } from './types';

/** Cell size, metres. */
export const NAV_CELL = 1;
/** Solids whose top is at most this high are hopped onto, not walked round (enemies lift over them). */
export const HOP_H = 1.3;
/** Solids whose bottom is above this pass over the enemies (bridges). */
export const NAV_BAND_TOP = 2.4;
/** Blocked cells are those whose centre is within this of a blocking solid. */
export const NAV_INFLATE = 0.55;
/** Extra cost for crossing a blocked cell (so the field still leads to a player on a tower). */
const BLOCK_COST = 40;
/** Seconds between field refreshes at most (the player changing cell refreshes sooner, but not faster than NAV_MIN_S). */
export const NAV_REFRESH_S = 1;
export const NAV_MIN_S = 0.2;

export function blocksEnemies(b: AABB): boolean {
  return b.max[1] > HOP_H && b.min[1] < NAV_BAND_TOP;
}

/** Solids an enemy hops onto: standing on the floor and no taller than HOP_H. */
export function hoppable(b: AABB): boolean {
  return b.max[1] <= HOP_H && b.min[1] <= 0.05;
}

export interface NavGrid {
  x0: number; z0: number; nx: number; nz: number;
  /** 1 where blocked. */
  blocked: Uint8Array;
  /** Distance to the goal cell along the field (Infinity before the first refresh). */
  cost: Float32Array;
  /** The goal's cell index, or -1 before the first refresh. */
  goal: number;
  /** Sim time of the last refresh. */
  at: number;
  /** Heap scratch. */
  heap: Int32Array; keys: Float32Array;
}

export function buildGrid(bounds: AABB, solids: readonly AABB[]): NavGrid {
  const x0 = bounds.min[0];
  const z0 = bounds.min[2];
  const nx = Math.max(1, Math.ceil((bounds.max[0] - x0) / NAV_CELL));
  const nz = Math.max(1, Math.ceil((bounds.max[2] - z0) / NAV_CELL));
  const blocked = new Uint8Array(nx * nz);
  for (const b of solids) {
    if (!blocksEnemies(b)) continue;
    const i0 = Math.max(0, Math.floor((b.min[0] - NAV_INFLATE - x0) / NAV_CELL));
    const i1 = Math.min(nx - 1, Math.floor((b.max[0] + NAV_INFLATE - x0) / NAV_CELL));
    const j0 = Math.max(0, Math.floor((b.min[2] - NAV_INFLATE - z0) / NAV_CELL));
    const j1 = Math.min(nz - 1, Math.floor((b.max[2] + NAV_INFLATE - z0) / NAV_CELL));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const cx = x0 + (i + 0.5) * NAV_CELL;
      const cz = z0 + (j + 0.5) * NAV_CELL;
      const qx = cx < b.min[0] ? b.min[0] : cx > b.max[0] ? b.max[0] : cx;
      const qz = cz < b.min[2] ? b.min[2] : cz > b.max[2] ? b.max[2] : cz;
      if ((cx - qx) ** 2 + (cz - qz) ** 2 < NAV_INFLATE * NAV_INFLATE) blocked[j * nx + i] = 1;
    }
  }
  const n = nx * nz;
  return { x0, z0, nx, nz, blocked, cost: new Float32Array(n).fill(Infinity), goal: -1, at: -Infinity, heap: new Int32Array(n * 8 + 8), keys: new Float32Array(n * 8 + 8) };
}

export function cellOf(g: NavGrid, x: number, z: number): number {
  const i = Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.x0) / NAV_CELL)));
  const j = Math.min(g.nz - 1, Math.max(0, Math.floor((z - g.z0) / NAV_CELL)));
  return j * g.nx + i;
}

const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/** Recomputes the field toward world point (x, z). */
export function refreshField(g: NavGrid, x: number, z: number, now: number): void {
  const { nx, nz, blocked, cost, heap, keys } = g;
  cost.fill(Infinity);
  const goal = cellOf(g, x, z);
  g.goal = goal;
  g.at = now;
  // Lazy-deletion binary heap of cell indices keyed by cost at push time (keys kept in a parallel array).
  let size = 0;
  const push = (c: number, k: number) => {
    if (size >= heap.length) return; // cannot happen with 8 pushes per cell, but never overrun
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p]! <= k) break;
      heap[i] = heap[p]!; keys[i] = keys[p]!;
      i = p;
    }
    heap[i] = c; keys[i] = k;
  };
  const pop = (): number => {
    const top = heap[0]!;
    size--;
    if (size > 0) {
      const c = heap[size]!;
      const k = keys[size]!;
      let i = 0;
      for (;;) {
        let m = 2 * i + 1;
        if (m >= size) break;
        if (m + 1 < size && keys[m + 1]! < keys[m]!) m++;
        if (keys[m]! >= k) break;
        heap[i] = heap[m]!; keys[i] = keys[m]!;
        i = m;
      }
      heap[i] = c; keys[i] = k;
    }
    return top;
  };
  cost[goal] = 0;
  push(goal, 0);
  while (size > 0) {
    const k = keys[0]!;
    const c = pop();
    if (k > cost[c]!) continue;
    const ci = c % nx;
    const cj = (c - ci) / nx;
    for (let d = 0; d < 8; d++) {
      const i = ci + DI[d]!;
      const j = cj + DJ[d]!;
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      const n = j * nx + i;
      // Diagonals need both side cells open (no corner cutting).
      if (d >= 4 && (blocked[cj * nx + i]! || blocked[j * nx + ci]!)) continue;
      const step = DC[d]! + (blocked[n]! ? BLOCK_COST : 0);
      const nc = cost[c]! + step;
      if (nc < cost[n]!) { cost[n] = nc; push(n, nc); }
    }
  }
}

/**
 * Unit xz direction down the field from (x, z), written to out[0], out[1]
 * (toward the cheapest neighbouring cell's centre). False if (x, z) is in the
 * goal cell or the field has not been built.
 */
export function flowDir(g: NavGrid, x: number, z: number, out: [number, number]): boolean {
  if (g.goal < 0) return false;
  const c = cellOf(g, x, z);
  if (c === g.goal) return false;
  const { nx, nz, cost, blocked } = g;
  const ci = c % nx;
  const cj = (c - ci) / nx;
  let best = cost[c]!;
  let bi = -1;
  let bj = -1;
  for (let d = 0; d < 8; d++) {
    const i = ci + DI[d]!;
    const j = cj + DJ[d]!;
    if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
    if (d >= 4 && (blocked[cj * nx + i]! || blocked[j * nx + ci]!)) continue;
    const k = cost[j * nx + i]!;
    if (k < best) { best = k; bi = i; bj = j; }
  }
  if (bi < 0) return false;
  const tx = g.x0 + (bi + 0.5) * NAV_CELL - x;
  const tz = g.z0 + (bj + 0.5) * NAV_CELL - z;
  const l = Math.hypot(tx, tz);
  if (l < 1e-9) return false;
  out[0] = tx / l;
  out[1] = tz / l;
  return true;
}

/** True if the xz segment a→b keeps `r` clear of every enemy-blocking solid. */
export function pathClear(solids: readonly AABB[], ax: number, az: number, bx: number, bz: number, r: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (let s = 0; s < solids.length; s++) {
    const b = solids[s]!;
    if (!blocksEnemies(b)) continue;
    // Slab test against the box grown by r.
    let t0 = 0;
    let t1 = 1;
    const lo0 = b.min[0] - r, hi0 = b.max[0] + r, lo2 = b.min[2] - r, hi2 = b.max[2] + r;
    if (Math.abs(dx) < 1e-12) { if (ax <= lo0 || ax >= hi0) continue; }
    else {
      let u0 = (lo0 - ax) / dx;
      let u1 = (hi0 - ax) / dx;
      if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 >= t1) continue;
    }
    if (Math.abs(dz) < 1e-12) { if (az <= lo2 || az >= hi2) continue; }
    else {
      let u0 = (lo2 - az) / dz;
      let u1 = (hi2 - az) / dz;
      if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 >= t1) continue;
    }
    return false;
  }
  return true;
}

/** True if the 3D segment a→b passes through no solid (line of sight for fire). */
export function sightClear(solids: readonly AABB[], ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  // Scalars only: this runs for every enemy every step.
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  for (let s = 0; s < solids.length; s++) {
    const b = solids[s]!;
    let t0 = 0;
    let t1 = 1;
    if (Math.abs(dx) < 1e-12) { if (ax <= b.min[0] || ax >= b.max[0]) continue; }
    else {
      let u0 = (b.min[0] - ax) / dx;
      let u1 = (b.max[0] - ax) / dx;
      if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 >= t1) continue;
    }
    if (Math.abs(dy) < 1e-12) { if (ay <= b.min[1] || ay >= b.max[1]) continue; }
    else {
      let u0 = (b.min[1] - ay) / dy;
      let u1 = (b.max[1] - ay) / dy;
      if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 >= t1) continue;
    }
    if (Math.abs(dz) < 1e-12) { if (az <= b.min[2] || az >= b.max[2]) continue; }
    else {
      let u0 = (b.min[2] - az) / dz;
      let u1 = (b.max[2] - az) / dz;
      if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 >= t1) continue;
    }
    return false;
  }
  return true;
}

/** The top of the highest hoppable solid under a circle of radius r at (x, z), or 0 (the floor). */
export function floorAt(solids: readonly AABB[], x: number, z: number, r: number): number {
  let top = 0;
  for (let s = 0; s < solids.length; s++) {
    const b = solids[s]!;
    if (!hoppable(b) || b.max[1] <= top) continue;
    const qx = x < b.min[0] ? b.min[0] : x > b.max[0] ? b.max[0] : x;
    const qz = z < b.min[2] ? b.min[2] : z > b.max[2] ? b.max[2] : z;
    if ((x - qx) ** 2 + (z - qz) ** 2 < r * r) top = b.max[1];
  }
  return top;
}
