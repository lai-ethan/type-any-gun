// Which surface a point is touching, for impact marks: the floor, an arena wall
// or a face of a solid, within `eps` metres. Pure: no three.js.

type V3 = [number, number, number];
interface Box { min: V3 | readonly number[]; max: V3 | readonly number[] }

export interface Surface {
  /** Outward unit normal of the touched face (axis-aligned). */
  normal: V3;
  /** The point moved onto the face. */
  point: V3;
}

/**
 * The surface nearest to `p` within `eps`: the floor (bounds min y), the inside
 * of the bounds' walls, or the outside of a solid. Null when nothing is that close.
 */
export function impactSurface(p: readonly number[], bounds: Box, solids: readonly Box[], eps: number): Surface | null {
  let best = eps;
  let out: Surface | null = null;
  const take = (d: number, normal: V3, point: V3) => {
    if (d <= best) { best = d; out = { normal, point }; }
  };
  const x = p[0]!, y = p[1]!, z = p[2]!;
  const b = bounds;
  take(Math.abs(y - b.min[1]!), [0, 1, 0], [x, b.min[1]!, z]);
  take(Math.abs(x - b.min[0]!), [1, 0, 0], [b.min[0]!, y, z]);
  take(Math.abs(b.max[0]! - x), [-1, 0, 0], [b.max[0]!, y, z]);
  take(Math.abs(z - b.min[2]!), [0, 0, 1], [x, y, b.min[2]!]);
  take(Math.abs(b.max[2]! - z), [0, 0, -1], [x, y, b.max[2]!]);
  for (const s of solids) {
    const mn = s.min, mx = s.max;
    // Only faces whose rectangle the point lies over (with eps slack).
    const inX = x > mn[0]! - eps && x < mx[0]! + eps;
    const inY = y > mn[1]! - eps && y < mx[1]! + eps;
    const inZ = z > mn[2]! - eps && z < mx[2]! + eps;
    if (inY && inZ) {
      take(Math.abs(x - mn[0]!), [-1, 0, 0], [mn[0]!, y, z]);
      take(Math.abs(x - mx[0]!), [1, 0, 0], [mx[0]!, y, z]);
    }
    if (inX && inZ) take(Math.abs(y - mx[1]!), [0, 1, 0], [x, mx[1]!, z]);
    if (inX && inY) {
      take(Math.abs(z - mn[2]!), [0, 0, -1], [x, y, mn[2]!]);
      take(Math.abs(z - mx[2]!), [0, 0, 1], [x, y, mx[2]!]);
    }
  }
  return out;
}
