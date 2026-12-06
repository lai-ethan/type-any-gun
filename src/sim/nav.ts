// Enemy navigation: a coarse, height-aware flow field toward the player.
// Pure and deterministic (no clock, no randomness, no allocation per query).
//
// The arena is cut into NAV_CELL squares; each cell has up to two walkable
// surfaces (levels): its ground (the top of the highest solid standing on the
// floor over the cell centre, or 0) and, where a bridge passes high enough over
// that ground (NAV_HEADROOM), the bridge's top. A node is (cell, level).
//
// Moving from a node to a neighbouring one: up by at most WALK_UP is a walk (stairs,
// crates, the dais: enemies step onto them); up by at most LEAP_UP is a telegraphed
// leap (LEAP_COST extra); down by any amount is a drop. Cells within NAV_INFLATE of
// a solid that is a wall for their surface (taller than WALK_UP above it, reaching
// into the body band) cost EDGE_COST more, keeping bodies off walls, and diagonals
// never cut such corners. The field is a Dijkstra distance to the player's node,
// so a player on a tower pulls enemies up its stairs; nodes it cannot be reached
// from stay at Infinity (enemies.ts anti-camp leap handles them).
//
// enemies.ts refreshes the field at a low rate (when the player changes node, at
// most every NAV_REFRESH_S) and an enemy without a clear straight line to its goal
// walks down it (navStep), leaping where the next node is a leap up.

import type { AABB } from './types';

/** Cell size, metres. */
export const NAV_CELL = 1;
/** Enemies walk (hop) up onto surfaces at most this much higher than the one they are on. */
export const WALK_UP = 1.3;
/** Kept for older callers: the walk-up height from the floor. */
export const HOP_H = WALK_UP;
/** Enemies leap (telegraphed) up onto surfaces at most this much higher. */
export const LEAP_UP = 2.3;
/** Solids whose bottom is at least this far above a surface pass over the enemies on it (bridges). */
export const NAV_BAND_TOP = 2.4;
/** A bridge is a second level over its cell when its bottom is this far above the cell's ground. */
export const NAV_HEADROOM = 2;
/** Edge cells are those whose centre is within this of a wall for their surface. */
export const NAV_INFLATE = 0.55;
/** Extra cost of an edge cell, and of a leap. */
const EDGE_COST = 40;
const LEAP_COST = 4;
/** Seconds between field refreshes at most (the player changing node refreshes sooner, but not faster than NAV_MIN_S). */
export const NAV_REFRESH_S = 1;
export const NAV_MIN_S = 0.2;

/** True if `b` is a wall for an enemy whose feet are at `feet` (taller than a walk up, reaching into its body band). */
export function blocksEnemies(b: AABB, feet = 0): boolean {
  return b.max[1] > feet + WALK_UP && b.min[1] < feet + NAV_BAND_TOP;
}

/** Solids an enemy on the floor walks onto: standing on the floor and no taller than WALK_UP. */
export function hoppable(b: AABB): boolean {
  return b.max[1] <= WALK_UP && b.min[1] <= 0.05;
}

export interface NavGrid {
  x0: number; z0: number; nx: number; nz: number;
  /** Surface height per node: [0, n) the ground of each cell, [n, 2n) a bridge level (NaN where none). */
  h: Float32Array;
  /** 1 where the node is an edge (near a wall for its surface): per node, like `h`. [0, n) is the ground level. */
  blocked: Uint8Array;
  /** Distance to the goal node along the field (Infinity before the first refresh, or unreachable). Per node. */
  cost: Float32Array;
  /** The goal node, or -1 before the first refresh. */
  goal: number;
  /** Sim time of the last refresh. */
  at: number;
  /** Heap scratch. */
  heap: Int32Array; keys: Float32Array;
}

/** A cell takes the top of the highest solid over its centre (a centre on an edge counts as on it). */
const COVER_MARGIN = 0;
const covers = (b: AABB, x: number, z: number) =>
  x >= b.min[0] - COVER_MARGIN && x <= b.max[0] + COVER_MARGIN && z >= b.min[2] - COVER_MARGIN && z <= b.max[2] + COVER_MARGIN;

export function buildGrid(bounds: AABB, solids: readonly AABB[]): NavGrid {
  const x0 = bounds.min[0];
  const z0 = bounds.min[2];
  const nx = Math.max(1, Math.ceil((bounds.max[0] - x0) / NAV_CELL));
  const nz = Math.max(1, Math.ceil((bounds.max[2] - z0) / NAV_CELL));
  const n = nx * nz;
  const h = new Float32Array(2 * n).fill(NaN);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const cx = x0 + (i + 0.5) * NAV_CELL;
    const cz = z0 + (j + 0.5) * NAV_CELL;
    // Ground: solids stacked from the floor (each starting at or below the top so far).
    let g = 0;
    for (let again = true; again;) {
      again = false;
      for (const b of solids) {
        if (!covers(b, cx, cz) || b.max[1] <= g || b.min[1] > g + 0.05) continue;
        g = b.max[1];
        again = true;
      }
    }
    h[j * nx + i] = g;
    // A bridge level: the lowest solid top high enough over the ground to walk under.
    let up = NaN;
    for (const b of solids) {
      if (!covers(b, cx, cz) || b.min[1] < g + NAV_HEADROOM) continue;
      if (!(b.max[1] >= up)) up = b.max[1];
    }
    h[n + j * nx + i] = up;
  }
  const blocked = new Uint8Array(2 * n);
  for (let node = 0; node < 2 * n; node++) {
    const hv = h[node]!;
    if (Number.isNaN(hv)) continue;
    const c = node % n;
    const i = c % nx;
    const j = (c - i) / nx;
    const cx = x0 + (i + 0.5) * NAV_CELL;
    const cz = z0 + (j + 0.5) * NAV_CELL;
    for (const b of solids) {
      if (!blocksEnemies(b, hv)) continue;
      const qx = cx < b.min[0] ? b.min[0] : cx > b.max[0] ? b.max[0] : cx;
      const qz = cz < b.min[2] ? b.min[2] : cz > b.max[2] ? b.max[2] : cz;
      if ((cx - qx) ** 2 + (cz - qz) ** 2 < NAV_INFLATE * NAV_INFLATE) { blocked[node] = 1; break; }
    }
  }
  return { x0, z0, nx, nz, h, blocked, cost: new Float32Array(2 * n).fill(Infinity), goal: -1, at: -Infinity, heap: new Int32Array(2 * n * 8 + 8), keys: new Float32Array(2 * n * 8 + 8) };
}

export function cellOf(g: NavGrid, x: number, z: number): number {
  const i = Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.x0) / NAV_CELL)));
  const j = Math.min(g.nz - 1, Math.max(0, Math.floor((z - g.z0) / NAV_CELL)));
  return j * g.nx + i;
}

/** The node at (x, z) for something whose feet are at y: the bridge level when standing on (or above) it, else the ground. */
export function nodeOf(g: NavGrid, x: number, y: number, z: number): number {
  const c = cellOf(g, x, z);
  const up = g.h[c + g.nx * g.nz]!;
  return !Number.isNaN(up) && y >= up - 0.5 ? c + g.nx * g.nz : c;
}

/** Cost of moving from surface height `from` to `to` in a neighbouring cell (beyond distance), or -1 if impossible. */
function moveCost(from: number, to: number): number {
  const up = to - from;
  if (up <= WALK_UP + 1e-6) return 0;
  if (up <= LEAP_UP + 1e-6) return LEAP_COST;
  return -1;
}

const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/** Can a body on node `a` cut the corner to diagonal cell (i, j) via side cell `side`? (A side node it could walk onto and that is not an edge.) */
function sideOpen(g: NavGrid, ha: number, side: number): boolean {
  const h0 = g.h[side]!;
  if (!g.blocked[side] && Math.abs(h0 - ha) <= WALK_UP + 1e-6) return true;
  const s1 = side + g.nx * g.nz;
  const h1 = g.h[s1]!;
  return !Number.isNaN(h1) && !g.blocked[s1] && Math.abs(h1 - ha) <= WALK_UP + 1e-6;
}

/** Recomputes the field toward world point (x, z) at feet height y (the player's node). */
export function refreshField(g: NavGrid, x: number, z: number, now: number, y = 0): void {
  const { nx, nz, h, blocked, cost, heap, keys } = g;
  const n = nx * nz;
  cost.fill(Infinity);
  const goal = nodeOf(g, x, y, z);
  g.goal = goal;
  g.at = now;
  // Lazy-deletion binary heap of node indices keyed by cost at push time (keys kept in a parallel array).
  let size = 0;
  const push = (c: number, k: number) => {
    if (size >= heap.length) return; // cannot happen with 16 pushes per cell, but never overrun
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
    const node = pop();
    if (k > cost[node]!) continue;
    const c = node % n;
    const hc = h[node]!;
    const ci = c % nx;
    const cj = (c - ci) / nx;
    for (let d = 0; d < 8; d++) {
      const i = ci + DI[d]!;
      const j = cj + DJ[d]!;
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      const nc0 = j * nx + i;
      // Every node of the neighbouring cell that could move onto this one.
      for (let lv = 0; lv < 2; lv++) {
        const a = nc0 + lv * n;
        const ha = h[a]!;
        if (Number.isNaN(ha)) continue;
        const mc = moveCost(ha, hc);
        if (mc < 0) continue;
        // Diagonals need both side cells open at this height (no corner cutting).
        if (d >= 4 && (!sideOpen(g, ha, cj * nx + i) || !sideOpen(g, ha, j * nx + ci))) continue;
        const nc = cost[node]! + DC[d]! + mc + (blocked[a]! ? EDGE_COST : 0);
        if (nc < cost[a]!) { cost[a] = nc; push(a, nc); }
      }
    }
  }
}

/** The result of navStep: the direction to walk, the next node's surface and centre, and whether it is a leap up. */
export interface NavMove { dx: number; dz: number; tx: number; tz: number; th: number; leap: boolean }

/**
 * The next move down the field from feet (x, y, z): toward the cheapest neighbouring node it
 * can move onto (written to `out`). False if already at the goal node, the field is not
 * built, or nothing lower-cost is in reach (an unreachable node: cost Infinity).
 */
export function navStep(g: NavGrid, x: number, y: number, z: number, out: NavMove): boolean {
  if (g.goal < 0) return false;
  const a = nodeOf(g, x, y, z);
  if (a === g.goal) return false;
  const { nx, nz, cost, h } = g;
  const n = nx * nz;
  const c = a % n;
  const ha = Math.max(h[a]!, Math.min(y, h[a]! + WALK_UP));
  const ci = c % nx;
  const cj = (c - ci) / nx;
  let best = cost[a]!;
  let bn = -1;
  let bi = -1;
  let bj = -1;
  for (let d = 0; d < 8; d++) {
    const i = ci + DI[d]!;
    const j = cj + DJ[d]!;
    if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
    if (d >= 4 && (!sideOpen(g, ha, cj * nx + i) || !sideOpen(g, ha, j * nx + ci))) continue;
    for (let lv = 0; lv < 2; lv++) {
      const b = j * nx + i + lv * n;
      const hb = h[b]!;
      if (Number.isNaN(hb) || moveCost(ha, hb) < 0) continue;
      const k = cost[b]!;
      if (k < best) { best = k; bn = b; bi = i; bj = j; }
    }
  }
  if (bn < 0) return false;
  out.tx = g.x0 + (bi + 0.5) * NAV_CELL;
  out.tz = g.z0 + (bj + 0.5) * NAV_CELL;
  out.th = h[bn]!;
  out.leap = out.th - ha > WALK_UP + 1e-6;
  const tx = out.tx - x;
  const tz = out.tz - z;
  const l = Math.hypot(tx, tz);
  if (l < 1e-9) return false;
  out.dx = tx / l;
  out.dz = tz / l;
  return true;
}

/**
 * True if the xz line a→b stays over surfaces an enemy with feet at `feet` can walk along
 * without dropping off (no node on the way lower than feet − 0.3, or higher than a walk up).
 * Sampled every half cell. On the floor (feet ≈ 0) nothing is lower: always true.
 */
export function surfaceLine(g: NavGrid, ax: number, az: number, bx: number, bz: number, feet: number): boolean {
  if (feet < 0.3) return true;
  const l = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(l / (NAV_CELL * 0.5)));
  for (let k = 1; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n;
    const z = az + ((bz - az) * k) / n;
    const h = g.h[nodeOf(g, x, feet, z)]!;
    if (h < feet - 0.3 || h > feet + WALK_UP) return false;
  }
  return true;
}

const flowScratch: NavMove = { dx: 0, dz: 0, tx: 0, tz: 0, th: 0, leap: false };
/** Unit xz direction down the field from the floor at (x, z), written to out[0], out[1] (older callers: navStep at y 0). */
export function flowDir(g: NavGrid, x: number, z: number, out: [number, number]): boolean {
  if (!navStep(g, x, g.h[cellOf(g, x, z)]!, z, flowScratch)) return false;
  out[0] = flowScratch.dx;
  out[1] = flowScratch.dz;
  return true;
}

/**
 * Every node an enemy can get to from the floor at the given (x, z) points, by the field's own
 * moves (walk, step, leap, drop): 1 per reachable node. For the layout tests.
 */
export function navReachableFrom(g: NavGrid, starts: readonly (readonly [number, number])[]): Uint8Array {
  const { nx, nz, h } = g;
  const n = nx * nz;
  const seen = new Uint8Array(2 * n);
  const stack: number[] = [];
  for (const [x, z] of starts) { const a = nodeOf(g, x, 0, z); if (!seen[a]) { seen[a] = 1; stack.push(a); } }
  while (stack.length > 0) {
    const a = stack.pop()!;
    const c = a % n;
    const ci = c % nx;
    const cj = (c - ci) / nx;
    for (let d = 0; d < 8; d++) {
      const i = ci + DI[d]!;
      const j = cj + DJ[d]!;
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      if (d >= 4 && (!sideOpen(g, h[a]!, cj * nx + i) || !sideOpen(g, h[a]!, j * nx + ci))) continue;
      for (let lv = 0; lv < 2; lv++) {
        const b = j * nx + i + lv * n;
        if (seen[b] || Number.isNaN(h[b]!) || moveCost(h[a]!, h[b]!) < 0) continue;
        seen[b] = 1;
        stack.push(b);
      }
    }
  }
  return seen;
}

/**
 * True if the xz segment a→b keeps `r` clear of every solid that is a wall for feet at `feet`
 * (and the far end needs no climb past WALK_UP: `toFeet`, when given).
 */
export function pathClear(solids: readonly AABB[], ax: number, az: number, bx: number, bz: number, r: number, feet = 0, toFeet?: number): boolean {
  if (toFeet !== undefined && toFeet > feet + WALK_UP + 1e-6) return false;
  const dx = bx - ax;
  const dz = bz - az;
  for (let s = 0; s < solids.length; s++) {
    const b = solids[s]!;
    if (!blocksEnemies(b, feet)) continue;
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

/**
 * The surface under a circle of radius r at (x, z) for feet at `feet`: the top of the highest
 * solid under it that is at most WALK_UP above the feet (a step it walks onto), or 0 (the floor).
 */
export function floorAt(solids: readonly AABB[], x: number, z: number, r: number, feet = 0): number {
  let top = 0;
  const reach = feet + WALK_UP + 1e-6;
  for (let s = 0; s < solids.length; s++) {
    const b = solids[s]!;
    if (b.max[1] > reach || b.max[1] <= top) continue;
    const qx = x < b.min[0] ? b.min[0] : x > b.max[0] ? b.max[0] : x;
    const qz = z < b.min[2] ? b.min[2] : z > b.max[2] ? b.max[2] : z;
    if ((x - qx) ** 2 + (z - qz) ** 2 < r * r) top = b.max[1];
  }
  return top;
}
