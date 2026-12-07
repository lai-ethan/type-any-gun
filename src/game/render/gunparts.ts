// The parts list for the gun in view: which boxes, cylinders, rings and balls make
// a gun of a given `look.body`, plus extras from the emitter (beam coils, a charge
// capacitor, burst drum, spread choke, thrown cup, drum or no magazine, cooling
// fins for fast guns, a muzzle brake for hard kickers). Chunky blocky shapes with
// glowing accent strips. Pure data: no three.js.
//
// Gun space: metres, the grip near the origin, the barrel pointing along -z,
// y up. GunView places this frame low and near the centre of the camera's view.

import type { Emitter, Look, Recipe } from '../../recipe/schema';
import { familyForEmitterKind, gunFamily, type GunFamily } from './gunfamily';

/** cone: a cone pointing +y (radius, height, radius); blob: a rounder ball (one subdivision more), for soft padded shapes. */
export type PartShape = 'box' | 'cyl' | 'ring' | 'ball' | 'cone' | 'blob';
/**
 * primary / secondary: the look's colours (toned toward gunmetal); glow: the accent, emissive; dark: gunmetal;
 * metal: bare steel detail; white: bone white (teeth, laces), whatever the gun's colours.
 */
export type PartPaint = 'primary' | 'secondary' | 'glow' | 'dark' | 'metal' | 'white'
  /** The payload's own colours (guntheme.ts): main, accent, detail, as they are (not toned to gunmetal); black for pupils and stripes. */
  | 'main' | 'accent' | 'detail' | 'black'
  /** Toasted bread (a toaster's slices). */
  | 'bread'
  /** A change's element, glowing in its own colour (modParts: a fire, frost, toxic, shock, blast or arcane cell). */
  | 'fx-fire' | 'fx-frost' | 'fx-toxic' | 'fx-shock' | 'fx-blast' | 'fx-arcane';
/**
 * What a part does in the animations: `mag` drops out and back in on reload;
 * `slide` snaps back on each shot; `snap` jumps up and forward on each shot (a jaw biting);
 * `thrust` shoots forward and up on each shot (a kick, a punch); `payload` stands in for what the hand
 * holds (GunView swaps in the payload's own model when it has one). Others just ride the gun.
 */
export type PartRole = 'mag' | 'slide' | 'snap' | 'thrust' | 'payload'
  /**
   * Theme roles (guntheme.ts): `pop` jumps up out of a slot on each shot (toast), `flap` flutters (wings),
   * `crawl` walks round the body (bees on a hive), `bob` floats up and down (bubbles), `loaded` is the
   * payload sitting in the muzzle (it leaves on each shot and slides back in).
   */
  | 'pop' | 'flap' | 'crawl' | 'bob' | 'loaded'
  /** Body clips (holdfamilies.ts): `bite` is the upper jaw that comes down as the lower `snap` comes up; `butt` is a forehead that rears back and slams forward. */
  | 'bite' | 'butt'
  /** A typed tool's own model (objectmodels.ts) standing in for the gun's body, filling the part's box (guntheme.ts). */
  | 'object'
  /** What a pick added (modParts): a new one snaps on with a flash when the gun is rebuilt. */
  | 'mod';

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
      part('box', [0.056, 0.13, 0.068], [0, -0.075, 0.045], 'dark', [-0.22, 0, 0]), // grip
      part('box', [0.06, 0.09, 0.012], [0.0, -0.07, 0.042], 'primary', [-0.22, 0, 0]), // grip panel
      part('box', [0.066, 0.05, 0.2], [0, -0.012, -0.03], 'primary'), // frame
      part('box', [0.03, 0.012, 0.1], [0, -0.044, -0.08], 'dark'), // accessory rail
      part('box', [0.07, 0.05, 0.25], [0, 0.04, -0.05], 'secondary', [0, 0, 0], 0, 'slide'), // slide
      part('box', [0.074, 0.03, 0.006], [0, 0.044, 0.04], 'dark', [0, 0, 0], 0, 'slide'), // rear serrations
      part('box', [0.074, 0.03, 0.006], [0, 0.044, 0.055], 'dark', [0, 0, 0], 0, 'slide'),
      part('box', [0.074, 0.03, 0.006], [0, 0.044, 0.025], 'dark', [0, 0, 0], 0, 'slide'),
      part('box', [0.02, 0.018, 0.05], [0.028, 0.06, -0.02], 'metal', [0, 0, 0], 0, 'slide'), // ejection port
      part('box', [0.072, 0.008, 0.12], [0, 0.026, -0.07], 'glow', [0, 0, 0], 0, 'slide'), // accent line
      part('box', [0.03, 0.02, 0.02], [0, 0.072, 0.06], 'dark'), // rear sight
      part('box', [0.008, 0.018, 0.012], [0, 0.072, -0.16], 'glow'), // front sight dot
      part('box', [0.012, 0.04, 0.05], [0, -0.05, -0.04], 'dark'), // trigger guard
      barrel(0.017, 0.07, [0, 0.035, -0.2], 'metal'),
      ...(e.magazine > 3 ? [part('box', [0.05, 0.045, 0.06], [0, -0.155, 0.065], 'secondary', [-0.22, 0, 0], 0, 'mag')] : []),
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
      part('box', [0.05, 0.09, 0.02], [0, -0.055, 0.185], 'dark'), // butt pad
      part('box', [0.07, 0.09, 0.28], [0, 0, -0.02], 'primary'), // receiver
      part('box', [0.04, 0.014, 0.26], [0, 0.052, -0.03], 'dark'), // top rail
      part('box', [0.074, 0.012, 0.22], [0, 0.026, -0.02], 'glow'), // side accent line
      part('box', [0.074, 0.03, 0.06], [0, -0.025, 0.06], 'metal'), // trigger housing
      part('box', [0.058, 0.058, 0.18], [0, -0.005, -0.24], 'secondary'), // handguard
      ...[0, 1, 2].map((i) => part('box', [0.062, 0.01, 0.03], [0, 0.014, -0.19 - i * 0.05], 'dark')), // handguard vents
      barrel(0.015, 0.42, [0, 0.012, -0.4], 'metal'),
      part('box', [0.034, 0.03, 0.04], [0, 0.012, -0.6], 'dark'), // flash hider
      part('box', [0.024, 0.04, 0.17], [0, 0.084, -0.03], 'dark'), // optic body
      part('ring', [0.028, 0.028, 0.028], [0, 0.084, -0.12], 'secondary'),
      part('box', [0.03, 0.03, 0.004], [0, 0.084, -0.118], 'glow'), // lens
      part('box', [0.045, 0.1, 0.055], [0, -0.085, 0.1], 'dark', [-0.3, 0, 0]), // grip
      part('box', [0.02, 0.02, 0.06], [0.04, 0.02, 0.04], 'metal', [0, 0, 0], 0, 'slide'), // charging handle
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
function wide(e: Emitter, look?: Look): GunLayout {
  const n = Math.max(2, Math.min(6, look?.barrels !== undefined && look.barrels > 1 ? look.barrels : e.count));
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
      part('box', [0.106, 0.03, 0.05], [0, -0.03, 0.07], 'metal'), // trigger plate
      part('box', [w, 0.03, 0.06], [0, by - 0.01, -0.06], 'primary'), // breech block under the barrels
      ...barrels,
      // Vented heat shield over the barrels: three slats with gaps.
      ...[0, 1, 2].map((i) => part('box', [w * 0.92, 0.012, 0.05], [0, by + 0.03, bz + 0.1 - i * 0.085], 'metal')),
      part('box', [w + 0.02, 0.07, 0.05], [0, by, muzzleZ + 0.035], 'secondary'), // choke block
      part('box', [0.02, 0.02, 0.02], [0, by + 0.05, muzzleZ + 0.04], 'glow'), // front bead
      part('box', [0.05, 0.03, 0.03], [0, by + 0.04, 0.06], 'dark'), // rear sight
      part('box', [0.12, 0.05, 0.13], [0, -0.035, -0.2], 'secondary', [0, 0, 0], 0, 'slide'), // pump
      ...[0, 1, 2].map((i) => part('box', [0.124, 0.008, 0.012], [0, -0.035, -0.16 - i * 0.03], 'dark', [0, 0, 0], 0, 'slide')), // pump grip ribs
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
      part('box', [0.04, 0.03, 0.05], [0, 0.0, 0.02], 'metal'), // core housing
      part('box', [0.016, 0.11, 0.024], [0.078, -0.015, -0.08], 'dark', [0, 0, -0.35]),
      part('box', [0.016, 0.11, 0.024], [-0.078, -0.015, -0.08], 'dark', [0, 0, 0.35]),
      barrel(0.011, 0.07, [0, 0.03, -0.21], 'metal'),
    ],
    muzzle: [0, 0.03, -0.25],
    scale: 0.85,
  };
}

function blocky(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.12, 0.12, 0.18], [0, 0, 0], 'primary'),
      part('box', [0.124, 0.03, 0.12], [0, 0.045, 0.0], 'dark'), // top armour
      part('box', [0.09, 0.09, 0.14], [0, 0.02, -0.15], 'secondary'),
      part('box', [0.06, 0.06, 0.1], [0, 0.03, -0.27], 'metal'),
      part('box', [0.07, 0.014, 0.014], [0, 0.03, -0.3], 'dark'),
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

/** SMG: a compact receiver, a vented shroud, a long stick magazine ahead of the grip, a vertical foregrip, a red dot. */
function smg(e: Emitter): GunLayout {
  const mag = Math.min(0.17, 0.08 + e.magazine * 0.0015);
  return {
    parts: [
      part('box', [0.066, 0.08, 0.24], [0, 0.005, -0.04], 'primary'), // receiver
      part('box', [0.07, 0.01, 0.14], [0, 0.03, -0.05], 'glow'), // accent line
      part('box', [0.036, 0.012, 0.2], [0, 0.052, -0.04], 'dark'), // top rail
      part('box', [0.036, 0.036, 0.05], [0, 0.076, 0.0], 'dark'), // red dot
      part('box', [0.028, 0.024, 0.004], [0, 0.078, -0.026], 'glow'),
      part('box', [0.056, 0.056, 0.13], [0, 0.012, -0.22], 'metal'), // shroud
      ...[0, 1, 2].map((i) => part('box', [0.06, 0.01, 0.018], [0, 0.03, -0.18 - i * 0.035], 'dark')), // shroud vents
      barrel(0.013, 0.05, [0, 0.012, -0.31], 'dark'),
      part('box', [0.044, 0.1, 0.054], [0, -0.085, 0.05], 'dark', [-0.25, 0, 0]), // grip
      part('box', [0.034, 0.07, 0.034], [0, -0.07, -0.2], 'dark'), // foregrip
      part('box', [0.02, 0.05, 0.13], [0.042, -0.015, 0.12], 'dark'), // folded stock
      part('box', [0.02, 0.02, 0.04], [0.04, 0.025, 0.02], 'metal', [0, 0, 0], 0, 'slide'), // charging handle
      part('box', [0.034, mag, 0.046], [0, -0.035 - mag / 2, -0.07], 'secondary', [0.12, 0, 0], 0, 'mag'),
    ],
    muzzle: [0, 0.012, -0.34],
    scale: 0.95,
  };
}

/** Sniper: a long receiver and barrel with a brake, a big scope with a glowing lens, a bolt handle, a thumbhole stock. */
function sniper(e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.066, 0.085, 0.32], [0, 0, -0.02], 'primary'), // receiver
      part('box', [0.07, 0.012, 0.26], [0, 0.02, -0.04], 'glow'), // accent
      part('box', [0.05, 0.1, 0.13], [0, -0.035, 0.18], 'primary'), // stock
      part('box', [0.052, 0.022, 0.09], [0, 0.03, 0.17], 'secondary'), // cheek rest
      part('cyl', [0.026, 0.26, 0.026], [0, 0.095, -0.04], 'dark', [HALF_PI, 0, 0]), // scope tube
      part('cyl', [0.036, 0.06, 0.036], [0, 0.095, -0.19], 'dark', [HALF_PI, 0, 0]), // objective bell
      part('cyl', [0.031, 0.04, 0.031], [0, 0.095, 0.1], 'dark', [HALF_PI, 0, 0]), // eyepiece
      part('box', [0.046, 0.046, 0.004], [0, 0.095, -0.222], 'glow'), // lens
      part('box', [0.03, 0.04, 0.02], [0, 0.058, -0.12], 'metal'), // mounts
      part('box', [0.03, 0.04, 0.02], [0, 0.058, 0.04], 'metal'),
      barrel(0.016, 0.48, [0, 0.012, -0.42], 'metal'),
      part('box', [0.046, 0.032, 0.06], [0, 0.012, -0.68], 'dark'), // muzzle brake
      part('box', [0.05, 0.008, 0.04], [0, 0.012, -0.67], 'metal'),
      part('box', [0.012, 0.012, 0.18], [0.018, -0.02, -0.3], 'dark'), // folded bipod
      part('box', [0.012, 0.012, 0.18], [-0.018, -0.02, -0.3], 'dark'),
      part('box', [0.05, 0.014, 0.014], [0.05, 0.02, 0.07], 'metal', [0, 0, 0], 0, 'slide'), // bolt handle
      part('ball', [0.014, 0.014, 0.014], [0.078, 0.02, 0.07], 'metal', [0, 0, 0], 0, 'slide'),
      part('box', [0.044, 0.1, 0.054], [0, -0.085, 0.09], 'dark', [-0.3, 0, 0]), // grip
      ...(e.magazine > 1 ? [part('box', [0.044, 0.05, 0.07], [0, -0.066, -0.06], 'secondary', [0, 0, 0], 0, 'mag')] : []),
    ],
    muzzle: [0, 0.012, -0.72],
    scale: 0.74,
  };
}

/** Launcher: a fat tube on the shoulder with a flared back, clamps, a flip sight, a warhead in the mouth, two grips under it. */
function launcher(e: Emitter, look?: Look): GunLayout {
  const ty = 0.07;
  const tubes = look?.barrels !== undefined && look.barrels > 1 ? 2 : e.count >= 3 ? 2 : 1;
  const out: PartSpec[] = [];
  for (let i = 0; i < tubes; i++) {
    const x = tubes === 1 ? 0 : (i - 0.5) * 0.1;
    const r = tubes === 1 ? 0.058 : 0.046;
    out.push(part('cyl', [r, 0.6, r], [x, ty, -0.12], 'primary', [HALF_PI, 0, 0])); // tube
    out.push(part('cyl', [r * 1.22, 0.06, r * 1.22], [x, ty, 0.19], 'dark', [HALF_PI, 0, 0])); // back collar
    out.push(part('cyl', [r * 1.15, 0.05, r * 1.15], [x, ty, -0.41], 'metal', [HALF_PI, 0, 0])); // front collar
    out.push(part('ring', [r * 1.02, r * 1.02, r * 1.02], [x, ty, -0.44], 'glow')); // hot mouth
    // The warhead sits out of the mouth: a fat body and a pointed nose, so the silhouette reads as a rocket launcher.
    out.push(part('ball', [r * 0.78, r * 0.78, r * 1.2], [x, ty, -0.42], 'secondary', [0, 0, 0], 0, 'mag'));
    out.push(part('cone', [r * 0.7, 0.05, r * 0.7], [x, ty, -0.465], 'secondary', [-HALF_PI, 0, 0], 0, 'mag'));
  }
  const w = tubes === 1 ? 0.13 : 0.22;
  return {
    parts: [
      ...out,
      part('box', [w, 0.022, 0.035], [0, ty, -0.27], 'dark'), // clamps
      part('box', [w, 0.022, 0.035], [0, ty, 0.06], 'dark'),
      part('box', [0.01, 0.014, 0.3], [w / 2 - 0.004, ty + 0.01, -0.1], 'glow'), // side accent
      part('box', [0.018, 0.05, 0.026], [-w / 2 - 0.004, ty + 0.06, -0.22], 'dark'), // flip sight
      part('box', [0.01, 0.01, 0.006], [-w / 2 - 0.004, ty + 0.08, -0.234], 'glow'),
      part('box', [0.05, 0.04, 0.13], [0, 0.0, 0.03], 'dark'), // trigger housing
      part('box', [0.044, 0.1, 0.054], [0, -0.06, 0.05], 'dark', [-0.25, 0, 0]), // grip
      part('box', [0.036, 0.075, 0.036], [0, -0.03, -0.2], 'dark'), // foregrip
      part('box', [0.03, 0.03, 0.1], [0, 0.005, -0.2], 'metal'),
    ],
    muzzle: [0, ty, -0.49],
    scale: 0.66,
  };
}

/** Beam: a projector with a ringed emitter and a prism tip, cooling fins, a glowing cell in the side (the reload swaps it). */
function beamGun(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.078, 0.088, 0.2], [0, 0, 0], 'primary'), // body
      part('box', [0.082, 0.02, 0.12], [0, 0.035, 0.0], 'dark'), // top plate
      part('cyl', [0.036, 0.14, 0.036], [0, 0.02, -0.17], 'dark', [HALF_PI, 0, 0]), // emitter housing
      ...[0, 1, 2].map((i) => part('ring', [0.04 - i * 0.003, 0.04 - i * 0.003, 0.04 - i * 0.003], [0, 0.02, -0.12 - i * 0.05], 'glow', [0, 0, 0], 3 + i * 1.5)),
      part('ball', [0.02, 0.02, 0.03], [0, 0.02, -0.255], 'glow'), // prism tip
      ...[0, 1, 2].map((i) => part('box', [0.07, 0.006, 0.07], [0, 0.056 + i * 0.014, -0.01], 'metal')), // fins
      part('cyl', [0.02, 0.1, 0.02], [0.058, -0.01, 0.02], 'glow', [HALF_PI, 0, 0], 0, 'mag'), // cell
      part('box', [0.03, 0.03, 0.02], [0.058, -0.01, 0.075], 'metal', [0, 0, 0], 0, 'mag'),
      part('box', [0.012, 0.012, 0.18], [0.032, 0.05, -0.09], 'secondary'), // conduit
      part('box', [0.05, 0.11, 0.06], [0, -0.09, 0.06], 'dark', [-0.25, 0, 0]), // grip
    ],
    muzzle: [0, 0.02, -0.28],
    scale: 0.9,
  };
}

/** Rail (charge): twin rails over a glowing core, ringed by coils, capacitor cells on top, a battery below. */
function rail(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.078, 0.092, 0.24], [0, 0, 0.0], 'primary'), // body
      part('box', [0.08, 0.012, 0.16], [0, 0.03, 0.0], 'glow'),
      part('box', [0.018, 0.034, 0.36], [0.03, 0.02, -0.3], 'dark'), // rails
      part('box', [0.018, 0.034, 0.36], [-0.03, 0.02, -0.3], 'dark'),
      part('box', [0.018, 0.01, 0.34], [0, 0.02, -0.3], 'glow'), // core
      ...[0, 1, 2].map((i) => part('ring', [0.046, 0.046, 0.046], [0, 0.02, -0.18 - i * 0.12], 'secondary')),
      part('cyl', [0.015, 0.09, 0.015], [0.022, 0.066, -0.02], 'glow', [HALF_PI, 0, 0]), // capacitors
      part('cyl', [0.015, 0.09, 0.015], [-0.022, 0.066, -0.02], 'glow', [HALF_PI, 0, 0]),
      part('box', [0.07, 0.01, 0.1], [0, 0.084, -0.02], 'metal'),
      part('box', [0.05, 0.11, 0.06], [0, -0.09, 0.07], 'dark', [-0.25, 0, 0]), // grip
      part('box', [0.048, 0.048, 0.07], [0, -0.07, -0.07], 'secondary', [0, 0, 0], 0, 'mag'), // battery
    ],
    muzzle: [0, 0.02, -0.49],
    scale: 0.88,
  };
}

/** Thrown: a grenade in the hand, banded, with a spoon and a pin. */
function thrownGun(_e: Emitter): GunLayout {
  const c: [number, number, number] = [0, 0.0, -0.02];
  return {
    parts: [
      part('ball', [0.046, 0.05, 0.046], c, 'primary'),
      part('ring', [0.047, 0.047, 0.047], c, 'dark', [HALF_PI, 0, 0]),
      part('ring', [0.048, 0.048, 0.048], c, 'glow', [0, HALF_PI, 0]),
      part('cyl', [0.016, 0.03, 0.016], [0, 0.055, -0.02], 'metal'), // fuse
      part('box', [0.012, 0.07, 0.02], [0.028, 0.03, -0.02], 'metal', [0, 0, 0.35]), // spoon
      part('ring', [0.014, 0.014, 0.014], [-0.03, 0.06, -0.02], 'metal', [0, HALF_PI, 0]), // pin
    ],
    muzzle: [0, 0.02, -0.08],
    scale: 1,
  };
}

/** Blade: a wrapped handle, a crossguard, a long blade angled forward and up with a glowing edge. */
function blade(_e: Emitter): GunLayout {
  const a = 0.22;
  const len = 0.36;
  const at = (k: number, up = 0): [number, number, number] => [0, 0.02 + up + Math.sin(a) * k, -Math.cos(a) * k];
  return {
    parts: [
      part('cyl', [0.018, 0.12, 0.018], [0, -0.06, 0.03], 'dark', [-0.25, 0, 0]), // handle
      ...[0, 1, 2].map((i) => part('ring', [0.02, 0.02, 0.02], [0, -0.03 - i * 0.03, 0.022 + i * 0.008], 'secondary', [HALF_PI - 0.25, 0, 0])),
      part('ball', [0.022, 0.022, 0.022], [0, -0.125, 0.047], 'metal'), // pommel
      part('box', [0.12, 0.024, 0.04], [0, 0.0, 0.012], 'metal'), // guard
      part('box', [0.014, 0.052, len], at(len / 2), 'primary', [a, 0, 0]), // blade
      part('box', [0.016, 0.008, len * 0.92], at(len / 2, -0.024), 'glow', [a, 0, 0]), // edge
      part('box', [0.018, 0.016, 0.06], at(0.04, 0.01), 'secondary', [a, 0, 0]), // ricasso
    ],
    muzzle: at(len),
    scale: 1,
  };
}

/**
 * Hammer: a long wrapped haft and, across its end, a heavy two-faced head lying side to side (a T, so it reads as a
 * hammer from behind, never a tube along the barrel line), a glowing band round its middle.
 */
function hammer(_e: Emitter): GunLayout {
  const a = 0.1;
  const at = (k: number, up = 0): [number, number, number] => [0, 0.02 + up + Math.sin(a) * k, -Math.cos(a) * k];
  const k = 0.29;
  return {
    parts: [
      part('cyl', [0.017, 0.12, 0.017], [0, -0.06, 0.03], 'dark', [-0.25, 0, 0]), // grip
      part('ball', [0.022, 0.022, 0.022], [0, -0.125, 0.047], 'metal'), // pommel
      part('cyl', [0.014, k, 0.014], at(k / 2), 'primary', [a - HALF_PI, 0, 0]), // haft
      part('box', [0.19, 0.075, 0.075], at(k), 'secondary', [a, 0, 0]), // head, across the haft
      part('box', [0.035, 0.082, 0.082], at(k), 'glow', [a, 0, 0]), // band
      part('box', [0.022, 0.088, 0.088], [0.095, ...at(k).slice(1)] as [number, number, number], 'metal', [a, 0, 0]), // striking face (right)
      part('box', [0.022, 0.088, 0.088], [-0.095, ...at(k).slice(1)] as [number, number, number], 'metal', [a, 0, 0]), // striking face (left)
    ],
    muzzle: at(k + 0.04),
    scale: 1,
  };
}

/** Saw: a chainsaw, motor housing over a rear handle, a long bar with a glowing chain running round it. */
function saw(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.07, 0.08, 0.14], [0, 0.0, 0.0], 'primary'), // motor housing
      part('box', [0.072, 0.02, 0.1], [0, 0.045, 0.0], 'secondary'), // top cover
      part('ring', [0.03, 0.03, 0.03], [0.04, 0.0, 0.02], 'dark', [0, HALF_PI, 0]), // pull start
      part('box', [0.03, 0.1, 0.04], [0, -0.07, 0.05], 'dark', [-0.2, 0, 0]), // rear handle
      part('box', [0.012, 0.045, 0.3], [0, -0.005, -0.21], 'metal'), // bar
      part('box', [0.016, 0.006, 0.3], [0, 0.019, -0.21], 'glow', [0, 0, 0], 0, 'slide'), // chain top
      part('box', [0.016, 0.006, 0.3], [0, -0.029, -0.21], 'glow', [0, 0, 0], 0, 'slide'), // chain bottom
      part('cyl', [0.024, 0.016, 0.024], [0, -0.005, -0.36], 'glow', [0, 0, HALF_PI]), // nose sprocket
      part('box', [0.08, 0.012, 0.03], [0, 0.06, -0.06], 'dark'), // front handle bar
    ],
    muzzle: [0, -0.005, -0.37],
    scale: 1,
  };
}

/**
 * Fist: one big padded boxing glove on the end of a sleeve, knuckles forward (the glove is the hand).
 * Rounded and overlapping so it reads as a single glove: the mitt, the knuckle roll and the thumb are
 * one colour and merge into each other, the cuff hugs the mitt's back. The glove punches out on a hit.
 */
function fist(_e: Emitter): GunLayout {
  const T = 'thrust' as const;
  return {
    parts: [
      // One padded mass, not blocks: rounded blobs that sink well into each other.
      part('blob', [0.066, 0.058, 0.076], [0, 0, -0.048], 'primary', [0, 0, 0], 0, T), // mitt
      part('blob', [0.064, 0.048, 0.042], [0, 0.012, -0.086], 'primary', [0, 0, 0], 0, T), // knuckle roll, half inside the mitt
      part('blob', [0.028, 0.036, 0.05], [-0.044, -0.01, -0.056], 'primary', [0, 0.25, 0.3], 0, T), // thumb, pressed into the side
      part('blob', [0.06, 0.05, 0.05], [0, -0.004, -0.004], 'primary', [0, 0, 0], 0, T), // heel of the glove, joining mitt and cuff
      part('cyl', [0.052, 0.052, 0.05], [0, -0.006, 0.02], 'secondary', [Math.PI / 2, 0, 0], 0, T), // cuff
      part('box', [0.016, 0.04, 0.004], [0, 0.03, 0.006], 'white', [0.5, 0, 0], 0, T), // laces
      part('box', [0.08, 0.08, 0.2], [0.01, -0.09, 0.12], 'dark', [-0.9, 0, 0]), // sleeve down off the bottom edge
    ],
    muzzle: [0, 0.01, -0.12],
    scale: 0.78,
  };
}

const MELEE_SHOWS = ['thrown', 'single', 'burst', 'spread', 'beam', 'charge', 'melee'] as const;

/** A family's model: its parts, where the hands hold it, and which emitter kinds it already shows (no extras for those). */
export interface FamilyDef {
  layout: (e: Emitter, look?: Look) => GunLayout;
  hold: Hold;
  /** Emitter kinds whose extra parts (gunparts extras) this family already has. */
  shows?: readonly Emitter['kind'][] | readonly string[];
  /** A named weapon's own silhouette (gunframes.ts): no emitter extras (fins, brakes, drums) beyond what was typed. */
  plain?: boolean;
  /** Has its own scope (a sniper): a typed scope is not added twice. */
  scoped?: boolean;
  /** Draws its own barrels from Look.barrels (a double barrel, a minigun, a shotgun's fan, a launcher's tubes). */
  barrels?: boolean;
  /** Takes no attachments at all (a bow, a staff, a wand: a scope or a bayonet has nowhere to go). */
  bare?: boolean;
}

/** Where the hands hold a gun, in gun space: the grip hand, the off hand, and how the off hand closes. */
export interface Hold {
  grip: [number, number, number]; off: [number, number, number]; offPose: HandPose; offHidden?: boolean;
  /** No grip hand either: the model is the hand (a glove), a foot or a mouth. */
  gripHidden?: boolean;
}
export type HandPose = 'fist' | 'cup' | 'flat';

const FAMILIES = new Map<string, FamilyDef>([
  ['pistol', { layout: pistol, hold: { grip: [0, -0.085, 0.05], off: [-0.03, -0.11, 0.035], offPose: 'cup' } }],
  ['rifle', { layout: long, hold: { grip: [0, -0.095, 0.1], off: [0, -0.05, -0.24], offPose: 'cup' } }],
  ['shotgun', { layout: wide, hold: { grip: [0, -0.1, 0.09], off: [0, -0.07, -0.2], offPose: 'cup' }, shows: ['spread'], barrels: true }],
  ['orb', { layout: orb, hold: { grip: [0, -0.09, 0.03], off: [-0.07, -0.07, -0.06], offPose: 'flat' } }],
  ['heavy', { layout: blocky, hold: { grip: [0, -0.11, 0.05], off: [0, -0.07, -0.15], offPose: 'cup' } }],
  ['smg', { layout: smg, hold: { grip: [0, -0.088, 0.05], off: [0, -0.08, -0.2], offPose: 'fist' } }],
  ['sniper', { layout: sniper, hold: { grip: [0, -0.09, 0.09], off: [0, -0.05, -0.2], offPose: 'cup' }, scoped: true }],
  ['launcher', { layout: launcher, hold: { grip: [0, -0.065, 0.05], off: [0, -0.04, -0.2], offPose: 'fist' }, shows: ['charge', 'single', 'burst', 'spread'] }],
  ['beam', { layout: beamGun, hold: { grip: [0, -0.1, 0.06], off: [0, -0.06, -0.12], offPose: 'cup' }, shows: ['beam'] }],
  ['rail', { layout: rail, hold: { grip: [0, -0.1, 0.07], off: [0, -0.06, -0.2], offPose: 'cup' }, shows: ['charge'] }],
  ['thrown', { layout: thrownGun, hold: { grip: [0, -0.012, -0.012], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true }, shows: ['thrown'] }],
  ['blade', { layout: blade, hold: { grip: [0, -0.06, 0.03], off: [-0.04, -0.22, 0.1], offPose: 'flat', offHidden: true }, shows: ['thrown', 'single', 'burst', 'spread', 'beam', 'charge', 'melee'] }],
  ['hammer', { layout: hammer, hold: { grip: [0, -0.06, 0.03], off: [-0.04, -0.22, 0.1], offPose: 'flat', offHidden: true }, shows: MELEE_SHOWS }],
  ['saw', { layout: saw, hold: { grip: [0, -0.07, 0.05], off: [0, 0.06, -0.06], offPose: 'fist' }, shows: MELEE_SHOWS }],
  ['fist', { layout: fist, hold: { grip: [0, 0, 0], off: [-0.04, -0.2, 0.1], offPose: 'fist', offHidden: true, gripHidden: true }, shows: MELEE_SHOWS }],
]);

/**
 * Adds (or replaces) a weapon family's model, keyed by name; `emitterKind` (e.g.
 * 'melee') makes guns with that emitter kind pick it. One line to wire a new family.
 */
export function registerGunFamily(name: string, def: FamilyDef, emitterKind?: string): void {
  FAMILIES.set(name, def);
  if (emitterKind) familyForEmitterKind(emitterKind, name);
}

/** The family's definition (pistol's when the name is unknown). */
export function familyDef(name: GunFamily): FamilyDef {
  return FAMILIES.get(name) ?? FAMILIES.get('pistol')!;
}

/** Every registered family name. */
export function familyNames(): string[] {
  return [...FAMILIES.keys()];
}


/** Extra parts from the emitter, placed relative to the muzzle. */
function extras(e: Emitter, m: [number, number, number], shows: readonly string[]): PartSpec[] {
  const [mx, my, mz] = m;
  const out: PartSpec[] = [];
  switch (shows.includes(e.kind) ? 'single' : e.kind) {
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
    case 'stream':
      // A squirter: a round tank under the barrel and a thin nozzle.
      out.push(part('ball', [0.035, 0.035, 0.035], [mx, my - 0.05, Math.min(0, mz + 0.16)], 'secondary'));
      out.push(part('cyl', [0.008, 0.06, 0.008], [mx, my, mz - 0.03], 'glow', [HALF_PI, 0, 0]));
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

/** A scope on top for a zooming gun (emitter.zoom > 1): a tube, two bells and a glowing lens. Longer the more it zooms. */
function scopeParts(e: Emitter, top: number, mz: number): PartSpec[] {
  const zoom = e.zoom ?? 1;
  if (zoom <= 1) return [];
  const len = 0.08 + 0.03 * Math.min(3, zoom - 1);
  const z = Math.min(-0.04, mz * 0.35);
  return [
    part('cyl', [0.016, len, 0.016], [0, top + 0.04, z], 'dark', [HALF_PI, 0, 0]),
    part('ring', [0.022, 0.022, 0.022], [0, top + 0.04, z - len / 2], 'secondary'),
    part('ring', [0.02, 0.02, 0.02], [0, top + 0.04, z + len / 2], 'secondary'),
    part('box', [0.026, 0.026, 0.004], [0, top + 0.04, z - len / 2 - 0.004], 'glow'),
    part('box', [0.012, 0.03, 0.02], [0, top + 0.015, z], 'metal'), // mount
  ];
}

/**
 * What was typed onto the gun, each one visible and countable: extra barrels round the muzzle (Look.barrels: a
 * grid of up to three a row, each with a glowing bore, held by a clamp), a drum magazine, a bayonet under the
 * muzzle, a silencer on it (the muzzle moves to its end), a laser sight. Moves `base.muzzle` for a silencer.
 */
function attachParts(look: Look, e: Emitter, base: GunLayout, def: FamilyDef): PartSpec[] {
  const out: PartSpec[] = [];
  // A swung weapon (a hammer, a sword) wears no gun parts: a "silent" hammer is not a hammer with a silencer tube.
  if (e.kind === 'melee') return out;
  const attach = new Set(look.attach ?? []);
  const [mx, my, mz] = base.muzzle;
  const n = Math.max(1, Math.min(8, look.barrels ?? 1));
  if (n > 1 && !def.barrels) {
    // The cluster sticks out past the muzzle, so the count reads from behind the gun too.
    const len = 0.11, ahead = attach.has('silencer') ? 0.005 : n > 4 ? 0.035 : 0.06;
    const front = mz - ahead;
    const gap = 0.036;
    const cells = barrelGridAt(n, mx, my, gap);
    for (const [x, y] of cells) {
      out.push(barrel(0.013, len, [x, y, front + len / 2], 'metal'));
      out.push(part('ring', [0.015, 0.015, 0.015], [x, y, front - 0.004], 'glow'));
    }
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    out.push(part('box', [Math.max(...xs) - Math.min(...xs) + gap, Math.max(...ys) - Math.min(...ys) + gap, 0.03],
      [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, mz + 0.01], 'secondary'));
    base.muzzle = [mx, my, front - 0.01];
  }
  if (attach.has('drum') && e.magazine < 50) {
    const z = Math.min(-0.02, mz * 0.3);
    out.push(part('cyl', [0.05, 0.04, 0.05], [mx, -0.075, z], 'secondary', [0, 0, HALF_PI], 1.5, 'mag'));
    out.push(part('cyl', [0.03, 0.044, 0.03], [mx, -0.075, z], 'dark', [0, 0, HALF_PI], 1.5, 'mag'));
  }
  if (attach.has('bayonet')) {
    out.push(part('box', [0.006, 0.022, 0.14], [mx, my - 0.03, mz - 0.05], 'metal')); // blade
    out.push(part('box', [0.008, 0.006, 0.12], [mx, my - 0.02, mz - 0.045], 'glow')); // edge
    out.push(part('box', [0.016, 0.02, 0.03], [mx, my - 0.02, mz + 0.02], 'dark')); // mount
  }
  if (attach.has('laser')) {
    out.push(part('box', [0.018, 0.018, 0.06], [mx, my - 0.03, mz + 0.06], 'dark'));
    out.push(part('ball', [0.007, 0.007, 0.007], [mx, my - 0.03, mz + 0.028], 'glow'));
  }
  if (attach.has('silencer')) {
    const sz = base.muzzle[2];
    out.push(part('cyl', [0.022, 0.1, 0.022], [mx, my, sz - 0.045], 'dark', [HALF_PI, 0, 0]));
    out.push(part('ring', [0.023, 0.023, 0.023], [mx, my, sz - 0.005], 'secondary'));
    base.muzzle = [mx, my, sz - 0.095];
  }
  return out;
}

/** Barrel centres for `n` barrels round (x, y): rows of up to three, stacked, the first on (x, y) itself. */
export function barrelGridAt(n: number, x: number, y: number, gap: number): [number, number][] {
  const cols = n <= 3 ? n : n === 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols;
    const inRow = r === rows - 1 ? n - cols * (rows - 1) : cols;
    out.push([(c - (inRow - 1) / 2) * gap, ((rows - 1) / 2 - r) * gap]);
  }
  // Shift so the cell nearest the centre sits on the gun's own barrel.
  let best = out[0]!;
  for (const p of out) if (Math.hypot(...p) < Math.hypot(...best)) best = p;
  return out.map(([px, py]) => [px - best[0] + x, py - best[1] + y]);
}

/** The colour family each effect's cell glows in (modParts). */
export const FX_PAINT: Readonly<Partial<Record<string, PartPaint>>> = {
  burn: 'fx-fire', zone: 'fx-fire', rateBoost: 'fx-fire',
  freeze: 'fx-frost', freezeTime: 'fx-frost', slowEnemies: 'fx-frost', glue: 'fx-frost', slowTime: 'fx-frost',
  poison: 'fx-toxic', gasCloud: 'fx-toxic', leech: 'fx-toxic', heal: 'fx-toxic',
  shock: 'fx-shock', ricochet: 'fx-shock', mark: 'fx-shock', blind: 'fx-shock',
  explode: 'fx-blast', corpseExplode: 'fx-blast', split: 'fx-blast', spawn: 'fx-blast', slam: 'fx-blast', push: 'fx-blast', damageBoost: 'fx-blast',
};
/** The most element cores, flight fins and charms a gun shows (the newest, so a change past them still shows). */
export const MOD_CELLS_MAX = 4;
export const MOD_FINS_MAX = 3;
export const MOD_CHARMS_MAX = 3;

/** Triggers that make an effect a hit's (an EFFECT card): the rest are rules (a WILD card), drawn as a charm. */
const HIT_TRIGGERS = new Set(['onHit', 'onExpire', 'onBounce']);
/** Emitter extras a card adds (a held shield, a rear barrel's twin, desperation…): each hangs a charm. */
const CHARM_EXTRAS = ['guard', 'desperation', 'critBonus', 'aimAssist', 'bayonet', 'hands'] as const;

/**
 * What the run's changes did to the gun, big enough to read in first person (the camera sees the gun's top and
 * its left side, from behind): each effect a glowing core on the top rail in the effect's colour (a glow strip
 * down the left side in the newest one's), each way its shots fly a fin on top (homing a dish, bounce coils,
 * pierce a spike at the muzzle, the rest a swept fin), each rule or extra a charm hanging off the left side.
 * Built from the gun's existing parts' extent; every part has the `mod` role (GunView snaps new ones on).
 */
export function modParts(parts: readonly PartSpec[], muzzle: readonly [number, number, number], recipe: Partial<Pick<Recipe, 'rules' | 'projectile' | 'emitter'>>): PartSpec[] {
  if (parts.length === 0) return [];
  let x0 = Infinity, top = -Infinity, bot = Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of parts) {
    x0 = Math.min(x0, p.pos[0]); top = Math.max(top, p.pos[1]); bot = Math.min(bot, p.pos[1]);
    z0 = Math.min(z0, p.pos[2]); z1 = Math.max(z1, p.pos[2]);
  }
  const len = Math.max(0.12, z1 - z0);
  const mid = (top + bot) / 2;
  const out: PartSpec[] = [];
  const mod = (shape: PartShape, size: [number, number, number], pos: [number, number, number], paint: PartPaint, rot: [number, number, number] = [0, 0, 0], spin = 0) =>
    out.push(part(shape, size, pos, paint, rot, spin, 'mod'));
  const rules = recipe.rules ?? [];
  const hitKinds = [...new Set(rules.filter((r) => HIT_TRIGGERS.has(r.trigger) && r.of !== 'arch').map((r) => r.effect.kind as string))];
  // Effect cores on the top rail, from the rear forward (the rear is nearest the eye: the newest sits there).
  const cores = hitKinds.slice(-MOD_CELLS_MAX).reverse();
  const coreR = 0.02, coreL = Math.min(0.075, len / 5);
  cores.forEach((k, i) => {
    const z = z1 - len * 0.12 - i * (coreL + 0.012);
    const paint = FX_PAINT[k] ?? 'fx-arcane';
    mod('cyl', [coreR, coreL, coreR], [-0.006, top + coreR + 0.006, z], paint, [HALF_PI, 0, 0], 0);
    mod('cyl', [coreR * 1.15, 0.008, coreR * 1.15], [-0.006, top + coreR + 0.006, z - coreL / 2], 'dark', [HALF_PI, 0, 0]);
    mod('cyl', [coreR * 1.15, 0.008, coreR * 1.15], [-0.006, top + coreR + 0.006, z + coreL / 2], 'dark', [HALF_PI, 0, 0]);
  });
  if (cores.length > 0) {
    // A glow strip down the left side in the newest effect's colour (the whole gun reads as "it burns now").
    mod('box', [0.006, 0.014, len * 0.72], [x0 - 0.006, mid + 0.004, (z0 + z1) / 2], FX_PAINT[cores[0]!] ?? 'fx-arcane');
  }
  const flights = (recipe.projectile?.flight ?? []).filter((f) => f !== 'straight');
  const finTop = top + (cores.length > 0 ? 2 * coreR + 0.01 : 0.004);
  flights.slice(-MOD_FINS_MAX).forEach((f, i) => {
    const z = z1 - len * (0.5 + 0.14 * i);
    if (f === 'homing') {
      mod('box', [0.006, 0.02, 0.006], [0, finTop + 0.01, z], 'metal');
      mod('ring', [0.022, 0.022, 0.022], [0, finTop + 0.03, z], 'glow', [HALF_PI * 0.6, 0, 0], 2);
      mod('ball', [0.009, 0.009, 0.009], [0, finTop + 0.03, z], 'glow');
    } else if (f === 'bouncing') {
      for (let k = 0; k < 3; k++) mod('ring', [0.018, 0.018, 0.018], [0, finTop + 0.014 + k * 0.012, z], 'glow', [HALF_PI, 0, 0], 1.5);
    } else if (f === 'piercing') {
      mod('cone', [0.012, 0.07, 0.012], [muzzle[0], muzzle[1] + 0.03, muzzle[2] + 0.02], 'glow', [-HALF_PI, 0, 0]);
    } else {
      mod('box', [0.006, 0.034, 0.06], [0, finTop + 0.016, z], 'glow', [0.45, 0, 0]);
    }
  });
  // Charms: one per rule that is not a hit's (kills explode, crouch shield…) or a card's extra, hanging off the left side.
  const ruleKinds = [...new Set(rules.filter((r) => !HIT_TRIGGERS.has(r.trigger) && r.of !== 'arch').map((r) => `${r.trigger}:${r.effect.kind}`))];
  const extras = CHARM_EXTRAS.filter((k) => { const v = recipe.emitter?.[k]; return typeof v === 'number' && v > (k === 'hands' ? 1 : 0); });
  const charms = [...ruleKinds.map((k) => FX_PAINT[k.split(':')[1]!] ?? 'fx-arcane'), ...extras.map((): PartPaint => 'glow')].slice(-MOD_CHARMS_MAX);
  charms.forEach((paint, i) => {
    // Off the left side, on a short chain from the top of the frame: in view above the hand.
    const z = z1 - len * (0.38 + 0.12 * i);
    const hang = mid + 0.01;
    mod('box', [0.004, 0.03, 0.004], [x0 - 0.022, hang, z], 'metal');
    mod('ball', [0.024, 0.03, 0.024], [x0 - 0.026, hang - 0.03, z], paint, [0, 0, 0], 1.2);
  });
  return out;
}

/** The rear twin (emitter.rear): a short reversed barrel under the gun with a glowing ring, pointing back past the hand. */
function rearParts(e: Emitter, bottom: number): PartSpec[] {
  if (!(e.rear && e.rear > 0)) return [];
  return [
    barrel(0.013, 0.1, [0.035, bottom, 0.0], 'metal'),
    coil(0.016, [0.035, bottom, 0.045], 'glow'),
    part('box', [0.02, 0.02, 0.05], [0.035, bottom + 0.018, -0.01], 'dark'),
  ];
}

/**
 * The parts and muzzle for a gun with this look and emitter (and its rules, when
 * known: an exploding shot makes a launcher): built by its family (gunfamily.ts).
 * Always at least four parts.
 */
export function gunLayout(look: Look, emitter: Emitter, recipe?: Pick<Recipe, 'rules'> & Partial<Pick<Recipe, 'projectile' | 'emitter'>>, family: GunFamily = gunFamily(look, emitter, recipe)): GunLayout {
  const def = familyDef(family);
  const base = def.layout(emitter, look);
  const melee = family === 'thrown' || family === 'blade' || family === 'hammer' || family === 'saw' || family === 'fist';
  // A body (a mouth, a foot, a head) wears no magazines, scopes or barrels.
  if (!melee && !def.hold.gripHidden && !def.plain) base.parts.push(...extras(emitter, base.muzzle, def.shows ?? []));
  if (!melee && !def.hold.gripHidden && !def.bare) {
    let top = -Infinity, bottom = Infinity;
    for (const p of base.parts) { top = Math.max(top, p.pos[1]); bottom = Math.min(bottom, p.pos[1]); }
    // A typed scope shows even when the gun does not zoom (a sniper has its own already).
    const scoped = !def.scoped && (look.attach ?? []).includes('scope') ? { ...emitter, zoom: Math.max(emitter.zoom ?? 1, 2.5) } : emitter;
    // A typed scope sits low on a tall gun (it rides the receiver), so it stays below the crosshair.
    base.parts.push(...scopeParts(scoped, scoped === emitter ? top : Math.min(top, 0.05), base.muzzle[2]), ...rearParts(emitter, Math.max(bottom, -0.06)));
    base.parts.push(...attachParts(look, emitter, base, def));
  }
  // What the run's changes added (a blade or a bow wears them too; a body does not).
  if (recipe && !def.hold.gripHidden) base.parts.push(...modParts(base.parts, base.muzzle, { ...recipe, emitter }));
  return base;
}

// ------------------------------------------------------------------ arms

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
  /** The off hand is not on the gun (a grenade, a blade): GunView keeps it out of view. */
  offHidden: boolean;
}

/**
 * A hand and forearm at the origin, the forearm running along `dir`. The first
 * three parts are the hand's core (palm, back plate, finger row). `pose`: fist
 * (closed round a vertical grip), cup (palm under a handguard, fingers up its far
 * side, thumb along the near side), flat (an open brace). Gloved in dark with
 * metal knuckle plates, a cuff with an accent line, a sleeve with an armour plate.
 */
function arm(dir: [number, number, number], side: number, pose: HandPose): PartSpec[] {
  const rot = eulerToward(dir);
  const at = (k: number, dx = 0, dy = 0, dz = 0): [number, number, number] => [dir[0] * k + dx, dir[1] * k + dy, dir[2] * k + dz];
  const s = side;
  const hand: PartSpec[] = [];
  if (pose === 'fist') {
    hand.push(
      part('box', [0.05, 0.078, 0.07], [0.012 * s, 0, 0.012], 'dark', [-0.22, 0, 0]), // palm, wrapped round the grip's back and side
      part('box', [0.016, 0.07, 0.06], [0.038 * s, -0.002, 0.008], 'metal', [-0.22, 0, 0]), // back of the hand
    );
    // Four fingers curled round the front of the grip, each two knuckles.
    for (let i = 0; i < 4; i++) {
      const y = 0.026 - i * 0.019, z = -0.034 + i * 0.004;
      hand.push(part('box', [0.066, 0.016, 0.022], [0.004 * s, y, z], 'dark', [-0.22, 0, 0]));
    }
    hand.push(part('box', [0.018, 0.016, 0.02], [-0.03 * s, 0.022, -0.03], 'dark'), part('box', [0.018, 0.016, 0.02], [-0.03 * s, 0.003, -0.026], 'dark'));
    hand.push(part('box', [0.02, 0.02, 0.05], [-0.032 * s, 0.036, -0.004], 'dark', [0.1, 0.3 * s, 0])); // thumb over the top
    hand.push(part('box', [0.03, 0.012, 0.03], [0.038 * s, 0.02, -0.02], 'metal')); // knuckle plate
  } else if (pose === 'cup') {
    hand.push(
      part('box', [0.07, 0.026, 0.085], [0, -0.034, 0], 'dark'), // palm under the handguard
      part('box', [0.014, 0.05, 0.08], [0.042 * s, -0.01, 0.0], 'metal'), // heel of the hand on the near side
      part('box', [0.016, 0.045, 0.02], [-0.04 * s, -0.006, -0.03], 'dark'), // first finger up the far side
    );
    for (let i = 1; i < 4; i++) hand.push(part('box', [0.016, 0.042 - i * 0.004, 0.018], [-0.04 * s, -0.008, -0.03 + i * 0.021], 'dark'));
    hand.push(part('box', [0.018, 0.018, 0.06], [0.04 * s, 0.02, -0.02], 'dark', [0, -0.15 * s, 0])); // thumb along the near side
  } else {
    hand.push(
      part('box', [0.066, 0.03, 0.08], [0, 0, 0], 'dark'),
      part('box', [0.06, 0.01, 0.06], [0, 0.018, 0.0], 'metal'),
      part('box', [0.06, 0.026, 0.04], [0, -0.004, -0.055], 'dark', [0.3, 0, 0]),
    );
    hand.push(part('box', [0.018, 0.018, 0.045], [0.04 * s, 0.004, -0.02], 'dark', [0, 0.4 * s, 0]));
  }
  return [
    ...hand,
    part('box', [0.06, 0.05, 0.05], at(0.055), 'dark', rot), // wrist
    part('box', [0.074, 0.068, 0.07], at(0.1), 'secondary', rot), // cuff
    part('box', [0.078, 0.01, 0.072], at(0.1, 0, 0, 0), 'glow', [rot[0] + 0.0, rot[1], rot[2]]), // cuff accent
    part('box', [0.08, 0.08, FOREARM], at(0.12 + FOREARM / 2), 'primary', rot), // sleeve
    part('box', [0.05, 0.03, FOREARM * 0.55], at(0.16 + FOREARM * 0.3, 0.03 * s, 0.02, 0), 'secondary', rot), // forearm plate
  ];
}

/** The arms that hold a gun (gun space; GunView paints them as gloves and sleeves). */
export function armLayout(look: Look, emitter: Emitter, recipe?: Pick<Recipe, 'rules'>, family: GunFamily = gunFamily(look, emitter, recipe)): ArmLayout {
  const h = familyDef(family).hold;
  const layout = gunLayout(look, emitter, recipe, family);
  const magPart = layout.parts.find((p) => p.role === 'mag');
  const mag: [number, number, number] = magPart ? [magPart.pos[0], magPart.pos[1] - 0.03, magPart.pos[2]] : [h.grip[0], h.grip[1] - 0.08, h.grip[2]];
  return { grip: h.grip, gripParts: h.gripHidden ? [] : arm(GRIP_ARM_DIR, 1, 'fist'), off: h.off, offParts: arm(OFF_ARM_DIR, -1, h.offPose), mag, offHidden: h.offHidden === true };
}

/** Arm parts placed at a hand position (for bounds checks): `parts` shifted by `at`. */
export function placed(parts: readonly PartSpec[], at: readonly [number, number, number]): PartSpec[] {
  return parts.map((p) => ({ ...p, pos: [p.pos[0] + at[0], p.pos[1] + at[1], p.pos[2] + at[2]] }));
}
