// The weapon classes the player names, each as its own silhouette in the hand (Look.frame, set by
// interpret/frame.ts): a revolver's cylinder, a bolt rifle's handle, a double barrel's two tubes side by
// side, a pump gun's fore-end, a minigun's barrel cluster, a bow's limbs and string, a crossbow, a
// flamethrower's tank and nozzle, a staff, a wand; and a gun that IS a typed thing (Look.object: a
// rubber duck with a barrel in its beak, a vacuum cleaner, a framed mirror), drawn as that thing.
// Pistol, SMG, rifle, sniper and launcher frames use the families gunparts.ts already has.
//
// Registered with gunparts.registerGunFamily (one line each) and picked first by gunfamily.gunFamily.
// Pure data apart from the registration: parts are built once per gun change, never per frame.

import type { Emitter, Frame, Look } from '../../recipe/schema';
import { registerFrameFamilies } from './gunfamily';
import { registerGunFamily, type GunLayout, type PartPaint, type PartRole, type PartSpec } from './gunparts';
import { OBJECT_MODELS, fitModel } from './objectmodels';
import { findShotModel, type ModelPart, type ShotModel } from './shotmodels';

const H = Math.PI / 2;

function part(shape: PartSpec['shape'], size: [number, number, number], pos: [number, number, number], paint: PartPaint,
  rot: [number, number, number] = [0, 0, 0], role?: PartRole, spin = 0): PartSpec {
  return role ? { shape, size, pos, rot, paint, spin, role } : { shape, size, pos, rot, paint, spin };
}
/** A cylinder along z (a barrel), centred at `pos`. */
const tube = (r: number, len: number, pos: [number, number, number], paint: PartPaint = 'dark', role?: PartRole): PartSpec =>
  part('cyl', [r, len, r], pos, paint, [H, 0, 0], role);
/** A thin box from `a` to `b` in the y-z plane (a bow string, a staff). */
function rod(a: readonly [number, number], b: readonly [number, number], x: number, thick: number, paint: PartPaint, shape: 'box' | 'cyl' = 'box'): PartSpec {
  const dy = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dy, dz);
  const th = Math.atan2(dz, dy);
  return part(shape, [thick, len, thick], [x, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2], paint, [th, 0, 0]);
}

/** Barrel positions for `n` barrels round (x, y): a row of up to three, rows stacked (a grid that stays narrow). */
export function barrelGrid(n: number, x: number, y: number, gap: number): [number, number][] {
  const out: [number, number][] = [];
  const cols = n <= 3 ? n : n === 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols;
    const inRow = r === rows - 1 ? n - cols * (rows - 1) : cols;
    out.push([x + (c - (inRow - 1) / 2) * gap, y + ((rows - 1) / 2 - r) * gap]);
  }
  return out;
}

function revolver(): GunLayout {
  const cy = 0.022, cz = -0.035;
  const chambers: PartSpec[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    chambers.push(tube(0.008, 0.062, [Math.sin(a) * 0.021, cy + Math.cos(a) * 0.021, cz], 'black'));
  }
  return {
    parts: [
      part('box', [0.048, 0.12, 0.058], [0, -0.078, 0.052], 'primary', [-0.32, 0, 0]), // wooden grip
      part('box', [0.05, 0.1, 0.01], [0, -0.075, 0.05], 'secondary', [-0.32, 0, 0]), // grip panel
      part('box', [0.05, 0.05, 0.13], [0, -0.005, -0.005], 'secondary'), // frame
      tube(0.035, 0.056, [0, cy, cz], 'metal', 'slide'), // the cylinder
      ...chambers,
      tube(0.013, 0.2, [0, 0.036, -0.165], 'metal'), // barrel
      part('box', [0.012, 0.012, 0.2], [0, 0.05, -0.165], 'secondary'), // top rib
      tube(0.006, 0.1, [0, 0.014, -0.12], 'dark'), // ejector rod
      part('box', [0.008, 0.016, 0.012], [0, 0.062, -0.255], 'glow'), // front sight
      part('box', [0.014, 0.03, 0.02], [0, 0.04, 0.035], 'dark', [-0.5, 0, 0], 'slide'), // hammer
      part('box', [0.01, 0.035, 0.045], [0, -0.04, -0.012], 'dark'), // trigger guard
      part('box', [0.052, 0.006, 0.1], [0, -0.022, -0.005], 'glow'), // accent line
    ],
    muzzle: [0, 0.036, -0.27],
    scale: 1,
  };
}

function bolt(): GunLayout {
  return {
    parts: [
      part('box', [0.044, 0.08, 0.13], [0, -0.04, 0.17], 'primary'), // stock
      part('box', [0.048, 0.088, 0.02], [0, -0.04, 0.24], 'dark'), // butt pad
      part('box', [0.04, 0.085, 0.07], [0, -0.07, 0.085], 'primary', [-0.3, 0, 0]), // wrist
      part('box', [0.05, 0.05, 0.36], [0, -0.008, -0.2], 'primary'), // fore-end
      part('box', [0.052, 0.008, 0.24], [0, 0.0, -0.2], 'glow'), // accent inlay
      tube(0.024, 0.2, [0, 0.03, 0.0], 'metal'), // receiver
      tube(0.012, 0.5, [0, 0.03, -0.38], 'metal'), // barrel
      part('cyl', [0.007, 0.06, 0.007], [0.036, 0.03, 0.05], 'metal', [0, 0, H], 'slide'), // bolt handle
      part('ball', [0.014, 0.014, 0.014], [0.066, 0.026, 0.05], 'metal', [0, 0, 0], 'slide'), // its knob
      part('box', [0.008, 0.016, 0.012], [0, 0.05, -0.62], 'glow'), // front sight
      part('box', [0.02, 0.014, 0.014], [0, 0.056, -0.05], 'dark'), // rear sight
      part('box', [0.01, 0.035, 0.045], [0, -0.05, 0.03], 'dark'), // trigger guard
      part('box', [0.04, 0.012, 0.06], [0, -0.04, -0.02], 'dark', [0, 0, 0], 'mag'), // floor plate
    ],
    muzzle: [0, 0.03, -0.64],
    scale: 0.76,
  };
}

function double(_e: Emitter, look?: Look): GunLayout {
  const n = Math.max(2, Math.min(8, look?.barrels ?? 2));
  const tubes: PartSpec[] = [];
  for (const [x, y] of barrelGrid(n, 0, 0.022, 0.031)) {
    tubes.push(tube(0.015, 0.42, [x, y, -0.25], 'dark'));
    tubes.push(part('ring', [0.017, 0.017, 0.017], [x, y, -0.462], 'glow'));
  }
  return {
    parts: [
      part('box', [0.05, 0.085, 0.14], [0, -0.05, 0.16], 'primary'), // stock
      part('box', [0.04, 0.085, 0.07], [0, -0.078, 0.075], 'primary', [-0.35, 0, 0]), // wrist
      part('box', [0.064, 0.06, 0.08], [0, 0.0, 0.0], 'metal'), // action
      ...tubes,
      part('box', [0.05, 0.035, 0.16], [0, -0.02, -0.12], 'primary'), // fore-end
      part('box', [0.012, 0.006, 0.03], [0, 0.045, 0.03], 'metal', [0, 0, 0], 'slide'), // top lever
      part('box', [0.01, 0.035, 0.045], [0, -0.045, 0.03], 'dark'), // trigger guard
      part('box', [0.008, 0.008, 0.008], [0, 0.045, -0.455], 'glow'), // bead
    ],
    muzzle: [0, 0.022, -0.47],
    scale: 0.84,
  };
}

function pump(): GunLayout {
  return {
    parts: [
      part('box', [0.048, 0.085, 0.14], [0, -0.045, 0.16], 'primary'), // stock
      part('box', [0.04, 0.085, 0.07], [0, -0.075, 0.075], 'primary', [-0.35, 0, 0]), // wrist
      part('box', [0.06, 0.07, 0.16], [0, 0, 0], 'secondary'), // receiver
      part('box', [0.062, 0.008, 0.12], [0, 0.012, 0], 'glow'), // accent line
      tube(0.015, 0.46, [0, 0.022, -0.3], 'metal'), // barrel
      tube(0.013, 0.34, [0, -0.012, -0.25], 'dark'), // magazine tube
      part('box', [0.056, 0.046, 0.12], [0, -0.014, -0.25], 'primary', [0, 0, 0], 'slide'), // the pump
      ...[0, 1, 2].map((i) => part('box', [0.06, 0.008, 0.012], [0, -0.014, -0.21 - i * 0.03], 'dark', [0, 0, 0], 'slide')),
      part('box', [0.014, 0.05, 0.09], [0.036, 0.0, -0.01], 'dark'), // side saddle
      ...[0, 1, 2, 3].map((i) => part('box', [0.012, 0.03, 0.016], [0.045, 0.0, 0.02 - i * 0.022], 'glow')),
      part('box', [0.01, 0.035, 0.045], [0, -0.05, 0.04], 'dark'), // trigger guard
      part('box', [0.008, 0.008, 0.008], [0, 0.04, -0.52], 'glow'), // bead
    ],
    muzzle: [0, 0.022, -0.54],
    scale: 0.84,
  };
}

function minigun(_e: Emitter, look?: Look): GunLayout {
  const n = Math.max(3, Math.min(8, look?.barrels ?? 6));
  const ring: PartSpec[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring.push(tube(0.009, 0.46, [Math.sin(a) * 0.03, 0.02 + Math.cos(a) * 0.03, -0.3], 'dark'));
  }
  return {
    parts: [
      ...ring,
      part('ring', [0.042, 0.042, 0.042], [0, 0.02, -0.16], 'secondary', [0, 0, 0], undefined, 5),
      part('ring', [0.042, 0.042, 0.042], [0, 0.02, -0.42], 'secondary', [0, 0, 0], undefined, 5),
      part('ring', [0.04, 0.04, 0.04], [0, 0.02, -0.53], 'glow', [0, 0, 0], undefined, 5),
      tube(0.05, 0.04, [0, 0.02, -0.07], 'metal'), // front plate
      part('box', [0.1, 0.1, 0.17], [0, 0.0, 0.04], 'primary'), // motor housing
      part('box', [0.102, 0.012, 0.12], [0, 0.02, 0.04], 'glow'), // accent band
      part('box', [0.012, 0.045, 0.012], [0, 0.07, -0.0], 'dark'), part('box', [0.012, 0.045, 0.012], [0, 0.07, 0.09], 'dark'),
      part('box', [0.014, 0.014, 0.11], [0, 0.093, 0.045], 'dark'), // carry handle
      part('box', [0.07, 0.07, 0.09], [0.07, -0.06, 0.05], 'secondary', [0, 0, 0], 'mag'), // ammo box
      ...[0, 1, 2].map((i) => part('box', [0.02, 0.012, 0.012], [0.036, -0.02 + i * 0.018, 0.02], 'glow')), // belt
      part('box', [0.04, 0.1, 0.05], [0, -0.09, 0.08], 'dark', [-0.2, 0, 0]), // grip
    ],
    muzzle: [0, 0.02, -0.55],
    scale: 0.68,
  };
}

function bow(): GunLayout {
  const z = -0.11;
  const top: [number, number] = [0.19, z + 0.06], bot: [number, number] = [-0.19, z + 0.06], nock: [number, number] = [0, 0.03];
  return {
    parts: [
      part('box', [0.022, 0.12, 0.03], [0, 0, z], 'primary'), // riser
      part('box', [0.026, 0.05, 0.034], [0, -0.01, z], 'dark'), // grip wrap
      rod([0.05, z], top, 0, 0.016, 'primary'), // upper limb
      rod([-0.05, z], bot, 0, 0.016, 'primary'), // lower limb
      part('ball', [0.012, 0.012, 0.012], [0, top[0], top[1]], 'secondary'),
      part('ball', [0.012, 0.012, 0.012], [0, bot[0], bot[1]], 'secondary'),
      rod(top, nock, 0, 0.004, 'white'), rod(bot, nock, 0, 0.004, 'white'), // string
      part('cyl', [0.005, 0.22, 0.005], [0.012, 0.0, -0.08], 'secondary', [H, 0, 0], 'slide'), // the arrow
      part('cone', [0.012, 0.03, 0.012], [0.012, 0.0, -0.205], 'metal', [-H, 0, 0], 'slide'),
      part('box', [0.003, 0.016, 0.03], [0.012, 0.008, 0.01], 'glow', [0, 0, 0], 'slide'), // fletching
      part('box', [0.016, 0.003, 0.03], [0.012, 0.0, 0.01], 'glow', [0, 0, 0], 'slide'),
    ],
    muzzle: [0.012, 0.0, -0.22],
    scale: 0.7,
  };
}

function crossbow(): GunLayout {
  const lz = -0.2, nz = -0.02;
  const lt: [number, number, number] = [0.15, 0.02, -0.15], rt: [number, number, number] = [-0.15, 0.02, -0.15];
  const limb = (tip: [number, number, number]): PartSpec => {
    const dx = tip[0], dz = tip[2] - lz;
    return part('box', [Math.hypot(dx, dz), 0.016, 0.022], [dx / 2, 0.02, lz + dz / 2], 'primary', [0, -Math.atan2(-dz, dx) * Math.sign(dx), 0]);
  };
  const string = (tip: [number, number, number]): PartSpec => {
    const dx = tip[0], dz = tip[2] - nz;
    return part('box', [Math.hypot(dx, dz), 0.004, 0.004], [dx / 2, 0.022, nz + dz / 2], 'white', [0, -Math.atan2(-dz, dx) * Math.sign(dx), 0]);
  };
  return {
    parts: [
      part('box', [0.04, 0.045, 0.36], [0, -0.0, -0.05], 'primary'), // stock
      part('box', [0.045, 0.08, 0.1], [0, -0.03, 0.17], 'primary'), // butt
      part('box', [0.042, 0.006, 0.28], [0, 0.024, -0.06], 'glow'), // flight groove
      limb(lt), limb(rt),
      part('box', [0.03, 0.03, 0.04], [0, 0.02, lz], 'metal'), // prod mount
      string(lt), string(rt),
      part('cyl', [0.005, 0.2, 0.005], [0, 0.034, -0.12], 'secondary', [H, 0, 0], 'slide'), // the bolt
      part('cone', [0.01, 0.026, 0.01], [0, 0.034, -0.232], 'metal', [-H, 0, 0], 'slide'),
      part('ring', [0.022, 0.022, 0.022], [0, 0.0, -0.25], 'metal', [H, 0, 0]), // stirrup
      part('box', [0.04, 0.09, 0.05], [0, -0.07, 0.08], 'dark', [-0.25, 0, 0]), // grip
    ],
    muzzle: [0, 0.034, -0.25],
    scale: 0.78,
  };
}

function flamer(): GunLayout {
  return {
    parts: [
      part('box', [0.07, 0.08, 0.2], [0, 0, 0], 'primary'), // body
      tube(0.042, 0.22, [0, -0.08, -0.07], 'secondary'), // fuel tank
      tube(0.044, 0.02, [0, -0.08, 0.045], 'dark'), tube(0.044, 0.02, [0, -0.08, -0.185], 'dark'), // tank caps
      part('ball', [0.014, 0.014, 0.014], [0.04, -0.06, -0.07], 'glow'), // gauge
      ...[0, 1, 2].map((i) => part('ring', [0.016, 0.016, 0.016], [0.0, -0.035 + i * 0.016, -0.2 - i * 0.012], 'dark', [0.5, 0, 0])), // hose
      tube(0.016, 0.26, [0, 0.02, -0.23], 'metal'), // nozzle
      tube(0.026, 0.045, [0, 0.02, -0.37], 'dark'), // flared tip
      part('ball', [0.012, 0.012, 0.012], [0, -0.012, -0.37], 'glow'), // pilot light
      part('box', [0.03, 0.07, 0.03], [0, -0.03, -0.27], 'dark'), // front handle
      part('box', [0.044, 0.1, 0.054], [0, -0.09, 0.06], 'dark', [-0.25, 0, 0]), // grip
    ],
    muzzle: [0, 0.02, -0.4],
    scale: 0.85,
  };
}

function staff(): GunLayout {
  const lo: [number, number] = [-0.16, 0.06], hi: [number, number] = [0.05, -0.3];
  return {
    parts: [
      rod(lo, hi, 0, 0.012, 'primary', 'cyl'), // the pole
      ...[0.2, 0.45, 0.7].map((k) => part('ring', [0.015, 0.015, 0.015], [0, lo[0] + (hi[0] - lo[0]) * k, lo[1] + (hi[1] - lo[1]) * k], 'dark', [Math.atan2(hi[1] - lo[1], hi[0] - lo[0]) - H, 0, 0])),
      part('ball', [0.034, 0.034, 0.034], [0, hi[0] + 0.03, hi[1] - 0.03], 'glow'), // the crystal
      ...[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return part('box', [0.008, 0.06, 0.008], [Math.sin(a) * 0.03, hi[0] + 0.02 + Math.cos(a) * 0.012, hi[1] - 0.02], 'metal', [0.6, 0, Math.sin(a) * 0.5]);
      }),
      part('ring', [0.03, 0.03, 0.03], [0, hi[0] + 0.0, hi[1] + 0.0], 'secondary', [H - 0.6, 0, 0]),
    ],
    muzzle: [0, hi[0] + 0.03, hi[1] - 0.07],
    scale: 0.8,
  };
}

function wand(): GunLayout {
  const lo: [number, number] = [-0.03, 0.04], hi: [number, number] = [0.02, -0.2];
  return {
    parts: [
      part('cyl', [0.012, 0.09, 0.012], [0, -0.035, 0.035], 'dark', [H - 0.2, 0, 0]), // handle
      part('ring', [0.013, 0.013, 0.013], [0, -0.028, -0.008], 'secondary', [-0.2, 0, 0]),
      rod(lo, hi, 0, 0.008, 'primary', 'cyl'), // the wand
      part('ball', [0.016, 0.016, 0.016], [0, hi[0] + 0.01, hi[1] - 0.008], 'glow'), // the tip
      part('box', [0.03, 0.004, 0.004], [0, hi[0] + 0.01, hi[1] - 0.008], 'glow', [0, 0, 0.8], undefined, 3), // sparkle
      part('box', [0.03, 0.004, 0.004], [0, hi[0] + 0.01, hi[1] - 0.008], 'glow', [0, 0, -0.8], undefined, 3),
    ],
    muzzle: [0, hi[0] + 0.01, hi[1] - 0.03],
    scale: 1,
  };
}

/** A gun that is a thing: the grip and a short barrel under an `object` part (GunView draws the thing's model in its box). */
function objectGun(): GunLayout {
  return {
    parts: [
      part('box', [0.05, 0.11, 0.058], [0, -0.075, 0.05], 'dark', [-0.25, 0, 0]), // grip
      part('box', [0.01, 0.035, 0.045], [0, -0.04, 0.0], 'dark'), // trigger guard
      part('box', [0.04, 0.045, 0.12], [0, -0.03, -0.03], 'dark'), // the mount the thing sits on
      part('box', [0.12, 0.12, 0.22], [0, 0.02, -0.07], 'main', [0, 0, 0], 'object'), // the thing
      tube(0.014, 0.1, [0, 0.03, -0.23], 'metal'), // barrel out of its front
      part('ring', [0.017, 0.017, 0.017], [0, 0.03, -0.28], 'glow'),
    ],
    muzzle: [0, 0.03, -0.29],
    scale: 0.95,
  };
}

const PISTOL_HOLD = { grip: [0, -0.085, 0.05] as [number, number, number], off: [-0.03, -0.11, 0.035] as [number, number, number], offPose: 'cup' as const };
const LONG_HOLD = (offZ: number) => ({ grip: [0, -0.09, 0.09] as [number, number, number], off: [0, -0.05, offZ] as [number, number, number], offPose: 'cup' as const });
const NO_EXTRAS = ['single', 'burst', 'spread', 'beam', 'charge', 'thrown', 'stream', 'melee'] as const;

/** The frame families this file adds, by name. */
export const FRAME_FAMILIES: readonly string[] = ['revolver', 'bolt', 'double', 'pump', 'minigun', 'bow', 'crossbow', 'flamer', 'staff', 'wand', 'objectgun'];

registerGunFamily('revolver', { layout: revolver, hold: PISTOL_HOLD, shows: NO_EXTRAS, plain: true });
registerGunFamily('bolt', { layout: bolt, hold: LONG_HOLD(-0.22), shows: NO_EXTRAS, plain: true });
registerGunFamily('double', { layout: double, hold: LONG_HOLD(-0.14), shows: NO_EXTRAS, plain: true, barrels: true });
registerGunFamily('pump', { layout: pump, hold: { grip: [0, -0.09, 0.08], off: [0, -0.055, -0.25], offPose: 'cup' }, shows: NO_EXTRAS, plain: true });
registerGunFamily('minigun', { layout: minigun, hold: { grip: [0, -0.09, 0.08], off: [0, -0.05, -0.12], offPose: 'cup' }, shows: NO_EXTRAS, plain: true, barrels: true });
registerGunFamily('bow', { layout: bow, hold: { grip: [0, -0.01, -0.11], off: [0.0, -0.01, 0.04], offPose: 'fist' }, shows: NO_EXTRAS, plain: true, bare: true });
registerGunFamily('crossbow', { layout: crossbow, hold: { grip: [0, -0.08, 0.085], off: [0, -0.04, -0.13], offPose: 'cup' }, shows: NO_EXTRAS, plain: true });
registerGunFamily('flamer', { layout: flamer, hold: { grip: [0, -0.09, 0.06], off: [0, -0.06, -0.27], offPose: 'fist' }, shows: NO_EXTRAS, plain: true });
registerGunFamily('staff', { layout: staff, hold: { grip: [0, -0.1, 0.03], off: [0, -0.03, -0.13], offPose: 'fist' }, shows: NO_EXTRAS, plain: true, bare: true });
registerGunFamily('wand', { layout: wand, hold: { grip: [0, -0.04, 0.03], off: [-0.04, -0.22, 0.1], offPose: 'flat', offHidden: true }, shows: NO_EXTRAS, plain: true, bare: true });
registerGunFamily('objectgun', { layout: objectGun, hold: PISTOL_HOLD, shows: NO_EXTRAS, plain: true });

const FRAME_FAMILY: Readonly<Record<Frame, string>> = {
  pistol: 'pistol', revolver: 'revolver', smg: 'smg', rifle: 'rifle', bolt: 'bolt', sniper: 'sniper', shotgun: 'pump', double: 'double',
  pump: 'pump', minigun: 'minigun', launcher: 'launcher', bow: 'bow', crossbow: 'crossbow', flamer: 'flamer', staff: 'staff', wand: 'wand',
};

// ------------------------------------------------------------------ object guns

const DUCK = '#ffd21f', BEAK = '#ff8a1f';
const duck = fitModel({
  parts: [
    { s: 'ball', w: 1.1, h: 0.8, d: 1.5, y: -0.15, z: 0.2, c: DUCK }, // body
    { s: 'ball', w: 0.7, h: 0.7, d: 0.7, y: 0.55, z: -0.35, c: DUCK }, // head
    { s: 'wedge', w: 0.4, h: 0.16, d: 0.45, y: 0.45, z: -0.85, c: BEAK }, // beak
    { s: 'ball', w: 0.12, h: 0.14, d: 0.1, x: 0.26, y: 0.68, z: -0.55, c: '#141418' }, // eyes
    { s: 'ball', w: 0.12, h: 0.14, d: 0.1, x: -0.26, y: 0.68, z: -0.55, c: '#141418' },
    { s: 'wedge', w: 0.5, h: 0.4, d: 0.35, y: 0.15, z: 0.95, rx: -0.6, c: DUCK }, // tail
    { s: 'ball', w: 0.25, h: 0.45, d: 0.8, x: 0.5, y: -0.05, z: 0.25, c: '#f0b800' }, // wings
    { s: 'ball', w: 0.25, h: 0.45, d: 0.8, x: -0.5, y: -0.05, z: 0.25, c: '#f0b800' },
  ],
  motion: 'face',
});
const vacuum = fitModel({
  parts: [
    { s: 'cyl', w: 0.9, h: 1.0, d: 0.9, z: 0.45, rx: H, c: 'p' }, // canister
    { s: 'cyl', w: 0.95, h: 0.12, d: 0.95, z: 0.0, rx: H, c: '#26282e' }, // band
    { s: 'box', w: 0.5, h: 0.12, d: 0.6, y: 0.5, z: 0.4, c: '#26282e' }, // handle
    { s: 'cyl', w: 0.22, h: 0.9, d: 0.22, y: -0.05, z: -0.45, rx: H, c: '#a9b0ba' }, // tube
    { s: 'box', w: 0.7, h: 0.2, d: 0.3, y: -0.1, z: -0.92, c: '#3d4048' }, // nozzle head
    { s: 'ring', w: 0.5, h: 0.08, d: 0.5, z: 0.5, rx: H, c: 's' }, // dust ring
    { s: 'ball', w: 0.2, h: 0.2, d: 0.2, x: 0.45, y: 0.3, z: 0.5, c: '#ff4040', glow: true }, // power light
  ],
  motion: 'face',
});
const FRAME_WOOD = '#8a5a30';
const mirror = fitModel({
  parts: [
    { s: 'box', w: 1.3, h: 1.7, d: 0.12, c: FRAME_WOOD }, // frame
    { s: 'box', w: 1.05, h: 1.45, d: 0.14, c: '#dff4ff', glow: true }, // glass
    { s: 'box', w: 0.12, h: 0.9, d: 0.16, x: -0.25, y: 0.2, rz: 0.5, c: '#ffffff', glow: true }, // glint
    { s: 'ball', w: 0.3, h: 0.3, d: 0.2, y: 0.92, c: '#c9a03a' }, // crest
    { s: 'box', w: 0.2, h: 0.5, d: 0.2, y: -1.0, c: FRAME_WOOD }, // handle
  ],
  motion: 'face',
});
const umbrella = fitModel({
  parts: [
    { s: 'cone', w: 1.8, h: 0.6, d: 1.8, y: 0.5, c: 'p' }, // canopy
    { s: 'cyl', w: 0.08, h: 1.6, d: 0.08, y: -0.2, c: '#26282e' }, // shaft
    { s: 'ring', w: 0.35, h: 0.08, d: 0.35, y: -1.0, x: 0.15, rz: H, c: '#3d4048' }, // hook handle
  ],
  motion: 'face',
});
const guitar = fitModel({
  parts: [
    { s: 'ball', w: 1.0, h: 0.3, d: 0.9, z: 0.45, c: 'p' }, // lower bout
    { s: 'ball', w: 0.8, h: 0.3, d: 0.6, z: -0.1, c: 'p' }, // upper bout
    { s: 'cyl', w: 0.22, h: 0.32, d: 0.22, y: 0.1, z: 0.25, rx: 0, c: '#141418' }, // sound hole
    { s: 'box', w: 0.16, h: 0.1, d: 1.0, y: 0.08, z: -0.75, c: '#5a3a1a' }, // neck
    { s: 'box', w: 0.24, h: 0.08, d: 0.22, y: 0.08, z: -1.25, c: '#3a2410' }, // head
    { s: 'box', w: 0.1, h: 0.04, d: 1.6, y: 0.16, z: -0.3, c: '#e8e8e8' }, // strings
  ],
  motion: 'face',
});
const hairDryer = fitModel({
  parts: [
    { s: 'cyl', w: 0.6, h: 1.1, d: 0.6, z: -0.1, rx: H, c: 'p' }, // body
    { s: 'cyl', w: 0.4, h: 0.4, d: 0.4, z: -0.8, rx: H, c: 's' }, // nozzle
    { s: 'cyl', w: 0.65, h: 0.15, d: 0.65, z: 0.5, rx: H, c: '#26282e' }, // intake
    { s: 'box', w: 0.3, h: 0.9, d: 0.35, y: -0.6, z: 0.15, rx: -0.2, c: 'p' }, // handle
  ],
  motion: 'face',
});
const teapot = fitModel({
  parts: [
    { s: 'ball', w: 1.2, h: 1.0, d: 1.2, c: 'p' }, // pot
    { s: 'cyl', w: 0.5, h: 0.2, d: 0.5, y: 0.55, c: 's' }, // lid
    { s: 'ball', w: 0.18, h: 0.18, d: 0.18, y: 0.72, c: 's' }, // knob
    { s: 'cyl', w: 0.16, h: 0.8, d: 0.16, y: 0.15, z: -0.75, rx: 0.9, c: 'p' }, // spout
    { s: 'ring', w: 0.6, h: 0.12, d: 0.6, z: 0.6, rx: H, c: 'p' }, // handle
  ],
  motion: 'face',
});
const trumpet = fitModel({
  parts: [
    { s: 'cyl', w: 0.12, h: 1.3, d: 0.12, rx: H, c: '#e0b040' }, // lead pipe
    { s: 'cone', w: 0.7, h: 0.6, d: 0.7, z: -0.85, rx: -H, c: '#e0b040' }, // bell
    { s: 'box', w: 0.3, h: 0.35, d: 0.35, y: 0.25, z: 0.1, c: '#a8781e' }, // valves
    { s: 'cyl', w: 0.1, h: 0.2, d: 0.1, y: 0.5, z: 0.05, c: '#e0b040' }, { s: 'cyl', w: 0.1, h: 0.2, d: 0.1, y: 0.5, z: 0.18, c: '#e0b040' },
    { s: 'ring', w: 0.5, h: 0.08, d: 0.3, y: -0.15, z: 0.35, rx: H, c: '#e0b040' }, // loop
  ],
  motion: 'face',
});
const toaster = fitModel({
  parts: [
    { s: 'box', w: 1.1, h: 0.9, d: 1.4, c: 'p' }, // body
    { s: 'box', w: 0.2, h: 0.1, d: 1.0, x: 0.25, y: 0.46, c: '#141418' }, { s: 'box', w: 0.2, h: 0.1, d: 1.0, x: -0.25, y: 0.46, c: '#141418' }, // slots
    { s: 'box', w: 0.18, h: 0.35, d: 0.9, x: 0.25, y: 0.55, c: '#d8a050' }, { s: 'box', w: 0.18, h: 0.35, d: 0.9, x: -0.25, y: 0.55, c: '#d8a050' }, // toast
    { s: 'box', w: 0.08, h: 0.12, d: 0.2, x: 0.6, y: 0.1, c: '#26282e' }, // lever
  ],
  motion: 'face',
});

/** The things a gun can be (interpret/frame.ts OBJECT_NOUNS), each with a hand-made model. */
export const OBJECT_GUNS: Readonly<Record<string, ShotModel>> = {
  duck, vacuum, mirror, umbrella, guitar, 'hair dryer': hairDryer, teapot, trumpet, toaster,
};

/** The model a gun that is `noun` is drawn as: a hand-made one, else a shot model or a typed tool's model of that name. */
export function objectGunModel(noun: string | undefined): ShotModel | null {
  if (!noun) return null;
  const own = OBJECT_GUNS[noun];
  if (own) return own;
  const tool = (OBJECT_MODELS as Record<string, ShotModel>)[noun === 'hotdog' ? 'hotDog' : noun];
  return tool ?? findShotModel(noun) ?? null;
}

const painted = new Map<string, ShotModel>();
/**
 * The model in a gun's colours: its 'p' parts in `primary`, 's' parts in gunmetal. A typed colour (`typed`) also
 * repaints the model's own main colour (a purple duck is purple). Memoised, so one model per (thing, colour).
 */
export function paintModel(m: ShotModel, primary: string, typed = false, key = ''): ShotModel {
  const k = `${key}|${primary}|${typed}`;
  const hit = key ? painted.get(k) : undefined;
  if (hit) return hit;
  // The model's main colour: the one covering the most volume.
  const vol = new Map<string, number>();
  for (const p of m.parts) if (p.c !== 'p' && p.c !== 's') vol.set(p.c, (vol.get(p.c) ?? 0) + p.w * p.h * p.d);
  const main = typed && !m.parts.some((p) => p.c === 'p') ? [...vol.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] : undefined;
  const parts: ModelPart[] = m.parts.map((p) => (p.c === 'p' || (main !== undefined && p.c === main) ? { ...p, c: primary } : p.c === 's' ? { ...p, c: '#3a3f47' } : p));
  const out = { ...m, parts };
  if (key) painted.set(k, out);
  return out;
}

registerFrameFamilies((look) => {
  if (look.object && objectGunModel(look.object)) return 'objectgun';
  return look.frame ? FRAME_FAMILY[look.frame] : undefined;
});
