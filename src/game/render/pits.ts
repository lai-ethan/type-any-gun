// Floor-plan maths for hazard pits, pure (no three.js, no DOM): the floor cut
// into rectangles round the pits, and the pits' outer edges cut into short
// pieces, leaving out the pieces two pits share (a moat built from several
// strips gets one rim round the whole, never a ridge down its middle).

export interface Rect { min: [number, number]; max: [number, number] }

/** A piece of a pit's edge from `a` to `b`; `out` is the unit normal pointing out of the pit. */
export interface EdgePiece { a: [number, number]; b: [number, number]; out: [number, number] }

const EPS = 1e-6;

/** True when (x, z) lies strictly inside any of `rects`. */
export function insideAny(rects: readonly Rect[], x: number, z: number): boolean {
  for (const r of rects) if (x > r.min[0] + EPS && x < r.max[0] - EPS && z > r.min[1] + EPS && z < r.max[1] - EPS) return true;
  return false;
}

/**
 * `outer` minus every hole, as rectangles that do not overlap: the grid made by
 * all the edges, with the cells inside a hole dropped and runs of kept cells in
 * a row merged. Holes may overlap each other and may reach past `outer`.
 */
export function floorRects(outer: Rect, holes: readonly Rect[]): Rect[] {
  if (holes.length === 0) return [{ min: [outer.min[0], outer.min[1]], max: [outer.max[0], outer.max[1]] }];
  const clampX = (v: number) => Math.min(outer.max[0], Math.max(outer.min[0], v));
  const clampZ = (v: number) => Math.min(outer.max[1], Math.max(outer.min[1], v));
  const xs = uniq([outer.min[0], outer.max[0], ...holes.flatMap((h) => [clampX(h.min[0]), clampX(h.max[0])])]);
  const zs = uniq([outer.min[1], outer.max[1], ...holes.flatMap((h) => [clampZ(h.min[1]), clampZ(h.max[1])])]);
  const out: Rect[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    const z0 = zs[j]!, z1 = zs[j + 1]!;
    let run: number | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const x0 = xs[i]!, x1 = xs[i + 1]!;
      const hole = insideAny(holes, (x0 + x1) / 2, (z0 + z1) / 2);
      if (!hole && run === null) run = x0;
      if (hole && run !== null) { out.push({ min: [run, z0], max: [x0, z1] }); run = null; }
    }
    if (run !== null) out.push({ min: [run, z0], max: [xs[xs.length - 1]!, z1] });
  }
  return out;
}

function uniq(v: number[]): number[] {
  const s = [...v].sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of s) if (out.length === 0 || x - out[out.length - 1]! > EPS) out.push(x);
  return out;
}

/** A grid over some rects: each cell's distance (metres, capped) to the nearest point outside all of them. */
export interface EdgeField {
  /** World (x, z) of cell (0, 0)'s corner. */
  origin: [number, number];
  /** Cells per metre. */
  res: number;
  nx: number;
  nz: number;
  /** Row-major (x fastest), metres, 0 outside the rects, at most `cap`. */
  dist: Float32Array;
  cap: number;
}

/**
 * How far each point of the union of `rects` lies from its edge, on a grid of
 * `res` cells a metre with one empty cell of border (a two-pass chamfer
 * transform). Shared edges between touching rects are not edges: a moat made of
 * strips glows along its banks only.
 */
export function edgeField(rects: readonly Rect[], res = 8, cap = 1): EdgeField {
  if (rects.length === 0) return { origin: [0, 0], res, nx: 1, nz: 1, dist: new Float32Array(1), cap };
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of rects) { x0 = Math.min(x0, r.min[0]); z0 = Math.min(z0, r.min[1]); x1 = Math.max(x1, r.max[0]); z1 = Math.max(z1, r.max[1]); }
  const ox = x0 - 1 / res, oz = z0 - 1 / res;
  const nx = Math.ceil((x1 - x0) * res) + 2, nz = Math.ceil((z1 - z0) * res) + 2;
  const big = 1e9;
  const d = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    d[j * nx + i] = insideAny(rects, ox + (i + 0.5) / res, oz + (j + 0.5) / res) ? big : 0;
  }
  const D = Math.SQRT2;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : d[j * nx + i]!);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (d[k] === 0) continue;
    d[k] = Math.min(d[k]!, at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + D, at(i + 1, j - 1) + D);
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    const k = j * nx + i;
    if (d[k] === 0) continue;
    d[k] = Math.min(d[k]!, at(i + 1, j) + 1, at(i, j + 1) + 1, at(i + 1, j + 1) + D, at(i - 1, j + 1) + D);
  }
  // Cell centres sit half a cell in from the edge: measure from the edge itself.
  for (let k = 0; k < d.length; k++) d[k] = d[k] === 0 ? 0 : Math.min(cap, (d[k]! - 0.5) / res);
  return { origin: [ox, oz], res, nx, nz, dist: d, cap };
}

/**
 * Every hole's four edges cut into pieces at most `step` long, without the
 * pieces that face into another hole (tested a little outside each piece's middle).
 */
export function openEdges(holes: readonly Rect[], step = 0.5): EdgePiece[] {
  const out: EdgePiece[] = [];
  const probe = 0.05;
  for (const h of holes) {
    const sides: [number, number, number, number, number, number][] = [
      [h.min[0], h.min[1], h.max[0], h.min[1], 0, -1],
      [h.max[0], h.max[1], h.min[0], h.max[1], 0, 1],
      [h.min[0], h.max[1], h.min[0], h.min[1], -1, 0],
      [h.max[0], h.min[1], h.max[0], h.max[1], 1, 0],
    ];
    for (const [ax, az, bx, bz, nx, nz] of sides) {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < EPS) continue;
      const n = Math.max(1, Math.ceil(len / step - EPS));
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const a: [number, number] = [ax + (bx - ax) * t0, az + (bz - az) * t0];
        const b: [number, number] = [ax + (bx - ax) * t1, az + (bz - az) * t1];
        const mx = (a[0] + b[0]) / 2 + nx * probe, mz = (a[1] + b[1]) / 2 + nz * probe;
        if (insideAny(holes, mx, mz)) continue;
        out.push({ a, b, out: [nx, nz] });
      }
    }
  }
  return out;
}
