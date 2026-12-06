// The parts list for the gun in view: which boxes, cylinders, rings and balls make
// a gun of a given `look.body`, plus extras from the emitter (beam coils, a charge
// capacitor, burst drum, spread choke, thrown cup, drum or no magazine, cooling
// fins for fast guns, a muzzle brake for hard kickers). Chunky blocky shapes with
// glowing accent strips. Pure data: no three.js.
//
// Gun space: metres, the grip near the origin, the barrel pointing along -z,
// y up. GunView places this frame low and near the centre of the camera's view.

import type { Emitter, Look } from '../../recipe/schema';

export type PartShape = 'box' | 'cyl' | 'ring' | 'ball';
/** primary / secondary: the look's colours; glow: secondary, emissive; dark: gunmetal. */
export type PartPaint = 'primary' | 'secondary' | 'glow' | 'dark';
/**
 * What a part does in the animations: `mag` drops out and back in on reload;
 * `slide` snaps back on each shot. Others just ride the gun.
 */
export type PartRole = 'mag' | 'slide';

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
  role?: PartRole;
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
  rot: [number, number, number] = [0, 0, 0], spin = 0, role?: PartRole): PartSpec {
  return role ? { shape, size, pos, rot, paint, spin, role } : { shape, size, pos, rot, paint, spin };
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
      part('box', [0.06, 0.13, 0.07], [0, -0.075, 0.045], 'dark', [-0.22, 0, 0]), // grip
      part('box', [0.07, 0.055, 0.2], [0, -0.012, -0.03], 'primary'), // frame
      part('box', [0.074, 0.05, 0.25], [0, 0.04, -0.05], 'secondary', [0, 0, 0], 0, 'slide'), // slide
      part('box', [0.078, 0.012, 0.13], [0, 0.04, -0.06], 'glow', [0, 0, 0], 0, 'slide'), // glow stripe on the slide
      part('box', [0.016, 0.02, 0.02], [0, 0.072, 0.06], 'dark'), // rear sight
      part('box', [0.012, 0.04, 0.05], [0, -0.05, -0.04], 'dark'), // trigger guard
      barrel(0.017, 0.07, [0, 0.035, -0.2]),
      ...(e.magazine > 3 ? [part('box', [0.046, 0.04, 0.056], [0, -0.155, 0.065], 'secondary', [-0.22, 0, 0], 0, 'mag')] : []),
    ],
    muzzle: [0, 0.035, -0.24],
    scale: 1,
  };
}

function long(e: Emitter): GunLayout {
  const mag = Math.min(0.13, 0.05 + e.magazine * 0.002);
  return {
    parts: [
      // Stock: short and low, so its butt stays off the bottom of the view rather than across it.
      part('box', [0.045, 0.08, 0.1], [0, -0.055, 0.13], 'primary'),
      part('box', [0.07, 0.09, 0.28], [0, 0, -0.02], 'primary'), // receiver
      part('box', [0.074, 0.016, 0.22], [0, 0.03, -0.02], 'glow'), // side glow strip
      part('box', [0.058, 0.058, 0.18], [0, -0.005, -0.24], 'secondary'), // handguard
      barrel(0.015, 0.42, [0, 0.012, -0.4]),
      part('box', [0.024, 0.04, 0.17], [0, 0.074, -0.03], 'dark'), // scope body
      part('ring', [0.028, 0.028, 0.028], [0, 0.074, -0.12], 'secondary'),
      part('box', [0.045, 0.1, 0.055], [0, -0.085, 0.1], 'dark', [-0.3, 0, 0]), // grip
      part('box', [0.02, 0.02, 0.06], [0.04, 0.02, 0.04], 'dark', [0, 0, 0], 0, 'slide'), // charging handle
      ...(e.magazine > 3 ? [part('box', [0.04, mag, 0.055], [0, -0.045 - mag / 2, -0.05], 'secondary', [0.15, 0, 0], 0, 'mag')] : []),
    ],
    muzzle: [0, 0.012, -0.62],
    scale: 0.9,
  };
}

/**
 * A scattergun seen from behind and above: the barrels ride on top of a narrow
 * receiver (so the camera sees them, not a slab), fanned a little, each with a
 * glowing bore ring at the muzzle; a vented heat shield bridges them, a chunky
 * choke block caps them, shells sit in a side saddle and a pump hangs below.
 */
function wide(e: Emitter): GunLayout {
  const n = Math.max(2, Math.min(6, e.count));
  const span = Math.min(0.2, 0.05 * (n - 1));
  const by = 0.06;
  const bz = -0.24;
  const len = 0.34;
  const muzzleZ = bz - len / 2;
  const barrels: PartSpec[] = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1) - 0.5;
    const x = u * span;
    // Outer barrels splay outward a touch: it reads as a spread gun at a glance.
    barrels.push(part('cyl', [0.021, len, 0.021], [x, by, bz], 'dark', [HALF_PI, 0, u * 0.12]));
    barrels.push(part('ring', [0.024, 0.024, 0.024], [x + u * 0.02, by, muzzleZ - 0.005], 'glow'));
  }
  const w = span + 0.07;
  return {
    parts: [
      part('box', [0.1, 0.09, 0.2], [0, 0, 0], 'primary'), // receiver
      part('box', [0.104, 0.016, 0.14], [0, 0.0, 0.01], 'glow'), // glow band
      part('box', [w, 0.03, 0.06], [0, by - 0.01, -0.06], 'primary'), // breech block under the barrels
      ...barrels,
      // Vented heat shield over the barrels: three slats with gaps.
      ...[0, 1, 2].map((i) => part('box', [w * 0.92, 0.012, 0.05], [0, by + 0.03, bz + 0.1 - i * 0.085], 'secondary')),
      part('box', [w + 0.02, 0.07, 0.05], [0, by, muzzleZ + 0.035], 'secondary'), // choke block
      part('box', [0.02, 0.02, 0.02], [0, by + 0.05, muzzleZ + 0.04], 'glow'), // front bead
      part('box', [0.05, 0.03, 0.03], [0, by + 0.04, 0.06], 'dark'), // rear sight
      part('box', [0.12, 0.05, 0.13], [0, -0.035, -0.2], 'secondary', [0, 0, 0], 0, 'slide'), // pump
      part('box', [0.055, 0.12, 0.065], [0, -0.09, 0.09], 'dark', [-0.25, 0, 0]), // grip
      // Side saddle: four shells in the gun's glow colour.
      part('box', [0.016, 0.05, 0.1], [0.06, 0.0, -0.02], 'dark'),
      ...[0, 1, 2, 3].map((i) => part('box', [0.014, 0.034, 0.018], [0.07, 0.0, 0.015 - i * 0.024], 'glow')),
    ],
    muzzle: [0, by, muzzleZ - 0.02],
    scale: 0.9,
  };
}

function orb(_e: Emitter): GunLayout {
  const c: [number, number, number] = [0, 0.03, -0.11];
  return {
    parts: [
      part('ball', [0.065, 0.065, 0.065], c, 'glow'),
      part('ring', [0.1, 0.1, 0.1], c, 'secondary', [HALF_PI, 0, 0], 2.2),
      part('ring', [0.085, 0.085, 0.085], c, 'primary', [0, HALF_PI, 0.5], -3.1),
      part('cyl', [0.022, 0.15, 0.022], [0, -0.07, 0.03], 'primary', [-0.2, 0, 0]),
      part('box', [0.016, 0.11, 0.024], [0.078, -0.015, -0.08], 'dark', [0, 0, -0.35]),
      part('box', [0.016, 0.11, 0.024], [-0.078, -0.015, -0.08], 'dark', [0, 0, 0.35]),
      barrel(0.011, 0.07, [0, 0.03, -0.21], 'primary'),
    ],
    muzzle: [0, 0.03, -0.25],
    scale: 0.85,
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
      part('box', [0.05, 0.04, 0.08], [0, 0.08, -0.02], 'dark', [0, 0, 0], 0, 'slide'),
      part('box', [0.124, 0.02, 0.1], [0, 0.0, 0.0], 'glow'),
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
  if (e.magazine >= 50) out.push(part('cyl', [0.05, 0.04, 0.05], [mx, -0.08, Math.min(0, mz + 0.3)], 'dark', [0, 0, HALF_PI], 1.5, 'mag'));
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

// ------------------------------------------------------------------ arms

/** Where the hands hold a gun of each body, in gun space: the grip hand, and the off hand (foregrip, pump or brace). */
const HOLDS: Record<Look['body'], { grip: [number, number, number]; off: [number, number, number] }> = {
  pistol: { grip: [0, -0.085, 0.05], off: [-0.03, -0.11, 0.035] },
  long: { grip: [0, -0.095, 0.1], off: [0, -0.05, -0.24] },
  wide: { grip: [0, -0.1, 0.09], off: [0, -0.07, -0.2] },
  orb: { grip: [0, -0.09, 0.03], off: [-0.07, -0.07, -0.06] },
  blocky: { grip: [0, -0.11, 0.05], off: [0, -0.07, -0.15] },
};

/** Euler XYZ (radians) turning +z onto the unit direction `d`. */
export function eulerToward(d: readonly [number, number, number]): [number, number, number] {
  const sp = -d[1];
  const cp = Math.sqrt(Math.max(0, 1 - sp * sp));
  const sy = cp > 1e-6 ? d[0] / cp : 0, cy = cp > 1e-6 ? d[2] / cp : 1;
  return [Math.atan2(sp, cy * cp), Math.asin(Math.max(-1, Math.min(1, sy * cp))), Math.atan2(-sy * sp, cy)];
}

function unit(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** Grip forearm: back toward the camera, down and out to the right, off the bottom of the view. */
export const GRIP_ARM_DIR = unit(0.12, -0.95, 0.3);
/** Off forearm: down, back and in from the left. */
export const OFF_ARM_DIR = unit(-0.3, -0.85, 0.55);
const FOREARM = 0.32;

export interface ArmLayout {
  /** The grip hand and its forearm, relative to `grip`. */
  grip: [number, number, number];
  gripParts: PartSpec[];
  /** The off hand and its forearm, relative to `off` (moved by the clips). */
  off: [number, number, number];
  offParts: PartSpec[];
  /** Where the magazine sits (the off hand reaches for it on reload). */
  mag: [number, number, number];
}

/** A blocky glove (palm, fingers wrapped over, thumb) and a sleeved forearm running along `dir`, at the origin. */
function arm(dir: [number, number, number], side: number): PartSpec[] {
  const rot = eulerToward(dir);
  const at = (k: number): [number, number, number] => [dir[0] * k, dir[1] * k, dir[2] * k];
  return [
    part('box', [0.068, 0.07, 0.08], [0, 0, 0], 'dark'), // palm round the grip
    part('box', [0.072, 0.03, 0.05], [0, 0.03, -0.03], 'dark'), // fingers over the front
    part('box', [0.024, 0.024, 0.05], [-0.04 * side, 0.025, -0.02], 'dark', [0, 0.3 * side, 0]), // thumb
    part('box', [0.07, 0.065, 0.06], at(0.07), 'secondary', rot), // cuff
    part('box', [0.078, 0.078, FOREARM], at(0.07 + FOREARM / 2), 'primary', rot), // sleeve
  ];
}

/** The arms that hold a gun of this body (gun space; GunView paints them as gloves and sleeves). */
export function armLayout(look: Look, emitter: Emitter): ArmLayout {
  const h = HOLDS[look.body] ?? HOLDS.pistol;
  const layout = gunLayout(look, emitter);
  const magPart = layout.parts.find((p) => p.role === 'mag');
  const mag: [number, number, number] = magPart ? [magPart.pos[0], magPart.pos[1] - 0.03, magPart.pos[2]] : [h.grip[0], h.grip[1] - 0.08, h.grip[2]];
  return { grip: h.grip, gripParts: arm(GRIP_ARM_DIR, 1), off: h.off, offParts: arm(OFF_ARM_DIR, -1), mag };
}

/** Arm parts placed at a hand position (for bounds checks): `parts` shifted by `at`. */
export function placed(parts: readonly PartSpec[], at: readonly [number, number, number]): PartSpec[] {
  return parts.map((p) => ({ ...p, pos: [p.pos[0] + at[0], p.pos[1] + at[1], p.pos[2] + at[2]] }));
}
