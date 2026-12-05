// The parts list for the gun in view: which boxes, cylinders, rings and balls make
// a gun of a given `look.body`, plus extras from the emitter (beam coils, a charge
// capacitor, burst drum, spread choke, thrown cup, drum or no magazine, cooling
// fins for fast guns, a muzzle brake for hard kickers). Pure data: no three.js.
//
// Gun space: metres, the grip near the origin, the barrel pointing along -z,
// y up. GunView places this frame in the lower right of the camera's view.

import type { Emitter, Look } from '../../recipe/schema';

export type PartShape = 'box' | 'cyl' | 'ring' | 'ball';
/** primary / secondary: the look's colours; glow: secondary, emissive; dark: gunmetal. */
export type PartPaint = 'primary' | 'secondary' | 'glow' | 'dark';

export interface PartSpec {
  shape: PartShape;
  /**
   * box: width, height, depth. cyl: radius, length, radius (axis along y before `rot`).
   * ring (axis z): radius ×3. ball: radius ×3.
   */
  size: [number, number, number];
  pos: [number, number, number];
  /** Euler XYZ, radians. */
  rot: [number, number, number];
  paint: PartPaint;
  /** Idle spin about the part's own y axis (rings: their axis), rad/s; 0 for none. */
  spin: number;
}

export interface GunLayout {
  parts: PartSpec[];
  /** Muzzle position in gun space: flashes and the charge orb sit here. */
  muzzle: [number, number, number];
  /** Overall scale of the gun in view. */
  scale: number;
}

const HALF_PI = Math.PI / 2;

function part(shape: PartShape, size: [number, number, number], pos: [number, number, number], paint: PartPaint,
  rot: [number, number, number] = [0, 0, 0], spin = 0): PartSpec {
  return { shape, size, pos, rot, paint, spin };
}
/** A cylinder lying along z (a barrel), centred at `pos`. */
function barrel(r: number, len: number, pos: [number, number, number], paint: PartPaint = 'dark'): PartSpec {
  return part('cyl', [r, len, r], pos, paint, [HALF_PI, 0, 0]);
}
/** A ring around the z axis (a coil on a barrel). */
function coil(r: number, pos: [number, number, number], paint: PartPaint, spin = 0): PartSpec {
  return part('ring', [r, r, r], pos, paint, [0, 0, 0], spin);
}

function pistol(e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.05, 0.12, 0.06], [0, -0.07, 0.04], 'primary', [-0.25, 0, 0]),
      part('box', [0.062, 0.065, 0.24], [0, 0, -0.04], 'primary'),
      part('box', [0.022, 0.012, 0.2], [0, 0.038, -0.04], 'secondary'),
      part('box', [0.012, 0.03, 0.05], [0, -0.045, -0.04], 'dark'),
      barrel(0.016, 0.08, [0, 0.005, -0.2]),
      ...(e.magazine > 3 ? [part('box', [0.04, 0.02, 0.05], [0, -0.135, 0.055], 'secondary', [-0.25, 0, 0])] : []),
    ],
    muzzle: [0, 0.005, -0.245],
    scale: 1,
  };
}

function long(e: Emitter): GunLayout {
  const mag = Math.min(0.12, 0.04 + e.magazine * 0.002);
  return {
    parts: [
      part('box', [0.045, 0.085, 0.2], [0, -0.025, 0.21], 'primary'),
      part('box', [0.06, 0.08, 0.26], [0, 0, -0.02], 'primary'),
      part('box', [0.05, 0.05, 0.17], [0, -0.005, -0.23], 'secondary'),
      barrel(0.013, 0.44, [0, 0.01, -0.38]),
      part('cyl', [0.022, 0.17, 0.022], [0, 0.072, -0.03], 'dark', [HALF_PI, 0, 0]),
      part('ring', [0.026, 0.026, 0.026], [0, 0.072, -0.12], 'secondary'),
      part('box', [0.04, 0.09, 0.05], [0, -0.08, 0.1], 'dark', [-0.3, 0, 0]),
      ...(e.magazine > 3 ? [part('box', [0.035, mag, 0.05], [0, -0.04 - mag / 2, -0.04], 'secondary', [0.15, 0, 0])] : []),
    ],
    muzzle: [0, 0.01, -0.61],
    scale: 1,
  };
}

function wide(e: Emitter): GunLayout {
  const n = Math.max(2, Math.min(6, e.count));
  const span = 0.13;
  const barrels: PartSpec[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
    barrels.push(barrel(0.018, 0.3, [x, 0.015, -0.27]));
  }
  return {
    parts: [
      part('box', [0.17, 0.09, 0.24], [0, 0, 0], 'primary'),
      ...barrels,
      part('box', [0.18, 0.025, 0.03], [0, 0.015, -0.36], 'secondary'),
      part('box', [0.13, 0.045, 0.1], [0, -0.04, -0.2], 'secondary'),
      part('box', [0.05, 0.11, 0.06], [0, -0.085, 0.08], 'dark', [-0.25, 0, 0]),
      part('box', [0.17, 0.02, 0.2], [0, 0.055, 0.0], 'secondary'),
    ],
    muzzle: [0, 0.015, -0.43],
    scale: 1.05,
  };
}

function orb(_e: Emitter): GunLayout {
  const c: [number, number, number] = [0, 0.03, -0.11];
  return {
    parts: [
      part('ball', [0.065, 0.065, 0.065], c, 'glow'),
      part('ring', [0.1, 0.1, 0.1], c, 'secondary', [HALF_PI, 0, 0], 2.2),
      part('ring', [0.085, 0.085, 0.085], c, 'primary', [0, HALF_PI, 0.5], -3.1),
      part('cyl', [0.02, 0.15, 0.02], [0, -0.07, 0.03], 'primary', [-0.2, 0, 0]),
      part('box', [0.014, 0.1, 0.022], [0.075, -0.015, -0.08], 'dark', [0, 0, -0.35]),
      part('box', [0.014, 0.1, 0.022], [-0.075, -0.015, -0.08], 'dark', [0, 0, 0.35]),
      barrel(0.01, 0.07, [0, 0.03, -0.21], 'primary'),
    ],
    muzzle: [0, 0.03, -0.25],
    scale: 0.8,
  };
}

function blocky(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.12, 0.12, 0.18], [0, 0, 0], 'primary'),
      part('box', [0.09, 0.09, 0.14], [0, 0.02, -0.15], 'secondary'),
      part('box', [0.06, 0.06, 0.1], [0, 0.03, -0.27], 'primary'),
      part('box', [0.045, 0.05, 0.06], [0.085, 0.035, 0.02], 'secondary'),
      part('box', [0.045, 0.05, 0.06], [-0.085, 0.035, 0.02], 'secondary'),
      part('box', [0.06, 0.1, 0.07], [0, -0.1, 0.05], 'dark'),
      part('box', [0.05, 0.04, 0.08], [0, 0.08, -0.02], 'dark'),
    ],
    muzzle: [0, 0.03, -0.33],
    scale: 1.1,
  };
}

const BODIES: Record<Look['body'], (e: Emitter) => GunLayout> = { pistol, long, wide, orb, blocky };

/** Extra parts from the emitter, placed relative to the muzzle. */
function extras(e: Emitter, m: [number, number, number]): PartSpec[] {
  const [mx, my, mz] = m;
  const out: PartSpec[] = [];
  switch (e.kind) {
    case 'beam':
      for (let i = 0; i < 3; i++) out.push(coil(0.03 - i * 0.004, [mx, my, mz + 0.03 + i * 0.035], 'glow', 4 + i * 2));
      break;
    case 'charge':
      out.push(part('cyl', [0.026, 0.11, 0.026], [mx, my - 0.05, mz + 0.14], 'glow', [HALF_PI, 0, 0]));
      out.push(part('box', [0.01, 0.03, 0.01], [mx + 0.03, my - 0.03, mz + 0.14], 'dark'));
      out.push(part('box', [0.01, 0.03, 0.01], [mx - 0.03, my - 0.03, mz + 0.14], 'dark'));
      break;
    case 'burst':
      out.push(part('cyl', [0.045, 0.06, 0.045], [mx, my - 0.07, Math.min(0, mz + 0.24)], 'secondary', [0, 0, HALF_PI], 0));
      break;
    case 'spread': {
      const w = 0.04 + (e.spreadDeg / 60) * 0.08;
      out.push(part('box', [w, 0.03, 0.04], [mx, my, mz + 0.01], 'secondary'));
      break;
    }
    case 'thrown':
      out.push(part('cyl', [0.045, 0.05, 0.045], [mx, my + 0.01, mz + 0.01], 'secondary', [HALF_PI, 0, 0]));
      out.push(part('box', [0.008, 0.06, 0.008], [mx + 0.045, my + 0.02, mz + 0.06], 'dark', [0.6, 0, 0]));
      break;
    case 'single':
      break;
  }
  if (e.magazine >= 50) out.push(part('cyl', [0.05, 0.04, 0.05], [mx, -0.08, Math.min(0, mz + 0.3)], 'dark', [0, 0, HALF_PI], 1.5));
  if (e.rate >= 10) {
    for (let i = 0; i < 3; i++) out.push(part('box', [0.07, 0.006, 0.012], [mx, my, mz + 0.07 + i * 0.03], 'dark'));
  }
  if (e.kick >= 0.6) out.push(part('box', [0.05, 0.035, 0.035], [mx, my, mz - 0.01], 'dark'));
  return out;
}

/** The parts and muzzle for a gun with this look and emitter. Always at least four parts. */
export function gunLayout(look: Look, emitter: Emitter): GunLayout {
  const base = (BODIES[look.body] ?? pistol)(emitter);
  base.parts.push(...extras(emitter, base.muzzle));
  return base;
}
