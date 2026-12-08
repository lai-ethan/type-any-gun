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
import { registerFrameFamilies, registerHeldThings } from './gunfamily';
import { registerGunFamily, type GunLayout, type PartPaint, type PartRole, type PartSpec } from './gunparts';
import { OBJECT_MODELS, fitModel } from './objectmodels';
import { findShotModel, type ModelPart, type ShotModel } from './shotmodels';
import { lookup } from '../../interpret/concepts/knowledge';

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
      // The thing, big enough to read past the hand at a glance (a guitar, a piano, a shoe).
      part('box', [0.17, 0.16, 0.3], [0, 0.05, -0.1], 'main', [0, 0, 0], 'object'), // the thing
      tube(0.014, 0.08, [0, 0.04, -0.28], 'metal'), // barrel out of its front
      part('ring', [0.017, 0.017, 0.017], [0, 0.04, -0.32], 'glow'),
    ],
    muzzle: [0, 0.04, -0.33],
    scale: 1,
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
/**
 * An acoustic guitar held body near, neck forward: two bouts and a waist with a darker rim, a sound hole and its
 * rosette, a bridge and a pickguard, a fretboard with frets, six strings to a headstock with its tuning pegs.
 */
const GUITAR_DARK = '#2a1608', FRET = '#d8d8d8';
const guitar = fitModel({
  parts: [
    { s: 'ball', w: 1.04, h: 0.2, d: 0.9, y: -0.05, z: 0.5, c: 's' }, // the rim, under the top
    { s: 'ball', w: 1.0, h: 0.26, d: 0.86, z: 0.5, c: 'p' }, // lower bout
    { s: 'ball', w: 0.78, h: 0.26, d: 0.66, z: -0.05, c: 'p' }, // upper bout
    { s: 'box', w: 0.62, h: 0.24, d: 0.3, z: 0.22, c: 'p' }, // the waist
    { s: 'cyl', w: 0.26, h: 0.28, d: 0.26, y: 0.02, z: 0.15, c: '#1a0c06' }, // sound hole
    { s: 'ring', w: 0.34, h: 0.03, d: 0.34, y: 0.14, z: 0.15, c: '#e8d8b0' }, // rosette
    { s: 'box', w: 0.42, h: 0.05, d: 0.08, y: 0.14, z: 0.62, c: GUITAR_DARK }, // bridge
    { s: 'ball', w: 0.22, h: 0.02, d: 0.26, x: 0.2, y: 0.13, z: 0.02, c: '#3a2010' }, // pickguard
    { s: 'box', w: 0.16, h: 0.08, d: 1.05, y: 0.08, z: -0.85, c: '#5a3a1a' }, // neck
    { s: 'box', w: 0.15, h: 0.02, d: 1.0, y: 0.13, z: -0.85, c: GUITAR_DARK }, // fretboard
    ...[-0.45, -0.6, -0.75, -0.9, -1.05, -1.2].map((z): ModelPart => ({ s: 'box', w: 0.16, h: 0.025, d: 0.015, y: 0.14, z, c: FRET })), // frets
    { s: 'box', w: 0.24, h: 0.07, d: 0.3, y: 0.09, z: -1.52, c: '#3a2410' }, // headstock
    ...[-1.42, -1.52, -1.62].flatMap((z): ModelPart[] => [-0.15, 0.15].map((x) => ({ s: 'ball', w: 0.07, h: 0.07, d: 0.07, x, y: 0.09, z, c: FRET }))), // tuning pegs
    ...[-0.05, -0.03, -0.01, 0.01, 0.03, 0.05].map((x): ModelPart => ({ s: 'box', w: 0.008, h: 0.008, d: 2.1, x, y: 0.16, z: -0.42, c: '#f0f0f0' })), // strings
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

const GLASS = '#cfe6ee', GLASS_EDGE = '#9fc4d0';
/** A glass jar on its side, mouth forward, with what it holds (the gun's colour) showing through and crawling out. */
const jar = fitModel({
  parts: [
    { s: 'cyl', w: 1.0, h: 1.3, d: 1.0, z: 0.15, rx: H, c: GLASS }, // the jar
    { s: 'cyl', w: 0.78, h: 1.0, d: 0.78, z: 0.2, rx: H, c: 'p' }, // what is inside, seen through it
    { s: 'cyl', w: 1.04, h: 0.08, d: 1.04, z: 0.55, rx: H, c: GLASS_EDGE }, // a glass rib
    { s: 'ring', w: 0.86, h: 0.16, d: 0.86, z: -0.55, rx: H, c: '#8a8f98' }, // the open mouth's rim
    { s: 'cyl', w: 1.02, h: 0.06, d: 1.02, z: 0.82, rx: H, c: GLASS_EDGE }, // the base
    { s: 'ball', w: 0.16, h: 0.12, d: 0.22, x: 0.32, y: 0.42, z: -0.2, c: 'p' }, { s: 'ball', w: 0.16, h: 0.12, d: 0.22, x: -0.25, y: 0.46, z: 0.25, c: 'p' },
    { s: 'ball', w: 0.14, h: 0.1, d: 0.2, x: 0.05, y: 0.5, z: -0.45, c: 'p' },
  ],
  motion: 'face',
});
/** A bottle on its side, neck forward. */
const bottle = fitModel({
  parts: [
    { s: 'cyl', w: 0.8, h: 1.2, d: 0.8, z: 0.3, rx: H, c: GLASS },
    { s: 'cyl', w: 0.6, h: 0.9, d: 0.6, z: 0.35, rx: H, c: 'p' },
    { s: 'cone', w: 0.8, h: 0.35, d: 0.8, z: -0.45, rx: -H, c: GLASS },
    { s: 'cyl', w: 0.3, h: 0.45, d: 0.3, z: -0.75, rx: H, c: GLASS_EDGE },
  ],
  motion: 'face',
});

/**
 * A fridge stood up, its doors to the player: a freezer door over a tall fridge door with a seam between, a chrome
 * handle on each, magnets and a note on the door, the dark grille at its foot.
 */
const CHROME = '#b8c0c8';
const fridge = fitModel({
  parts: [
    { s: 'box', w: 0.9, h: 1.8, d: 0.8, c: 'p' }, // the cabinet
    { s: 'box', w: 0.86, h: 0.5, d: 0.04, y: 0.6, z: 0.42, c: '#e6e9ec' }, // freezer door
    { s: 'box', w: 0.86, h: 1.12, d: 0.04, y: -0.26, z: 0.42, c: '#e6e9ec' }, // fridge door
    { s: 'box', w: 0.92, h: 0.04, d: 0.84, y: 0.33, c: '#8a929c' }, // the seam between the doors
    { s: 'box', w: 0.06, h: 0.3, d: 0.08, x: 0.34, y: 0.55, z: 0.48, c: CHROME }, // freezer handle
    { s: 'box', w: 0.06, h: 0.62, d: 0.08, x: 0.34, y: 0.0, z: 0.48, c: CHROME }, // fridge handle
    { s: 'box', w: 0.22, h: 0.28, d: 0.02, x: -0.16, y: 0.02, z: 0.45, c: '#fff8d0' }, // a note
    { s: 'box', w: 0.08, h: 0.08, d: 0.04, x: -0.16, y: 0.17, z: 0.46, c: '#ff4040' }, // its magnet
    { s: 'ball', w: 0.1, h: 0.1, d: 0.05, x: -0.3, y: -0.4, z: 0.46, c: '#40a0ff' }, // magnets
    { s: 'ball', w: 0.1, h: 0.1, d: 0.05, x: 0.05, y: -0.55, z: 0.46, c: '#ffd21f' },
    { s: 'box', w: 0.8, h: 0.1, d: 0.05, y: -0.84, z: 0.42, c: '#3a3f47' }, // the grille at its foot
  ],
  motion: 'face',
});

/**
 * A grand piano, keys to the player: the black case rounded at its tail, the lid propped open on its stick over the
 * gold plate and strings, the keyboard (white keys and their black keys in twos and threes), the music stand, three legs.
 */
const PIANO_WHITE = '#f8f6f0', PIANO_BLACK = '#141418', PIANO_GOLD = '#c9a03a';
const pianoKeys: ModelPart[] = [{ s: 'box', w: 1.2, h: 0.06, d: 0.3, y: 0.08, z: 0.6, c: PIANO_WHITE }];
for (let i = 1; i < 10; i++) pianoKeys.push({ s: 'box', w: 0.01, h: 0.065, d: 0.3, x: -0.6 + i * 0.12, y: 0.08, z: 0.6, c: '#8a8a8a' }); // the gaps
for (const i of [1, 2, 4, 5, 6, 8, 9]) pianoKeys.push({ s: 'box', w: 0.06, h: 0.06, d: 0.17, x: -0.6 + i * 0.12, y: 0.13, z: 0.53, c: PIANO_BLACK });
const piano = fitModel({
  parts: [
    { s: 'box', w: 1.3, h: 0.35, d: 1.1, z: -0.15, c: 'p' }, // the case
    { s: 'cyl', w: 1.3, h: 0.35, d: 0.9, z: -0.7, c: 'p' }, // its rounded tail
    { s: 'box', w: 1.2, h: 0.02, d: 1.4, y: 0.17, z: -0.4, c: PIANO_GOLD }, // the gold plate
    ...[-0.4, -0.2, 0, 0.2, 0.4].map((x): ModelPart => ({ s: 'box', w: 0.01, h: 0.01, d: 1.3, x, y: 0.19, z: -0.4, c: '#e0e0e0' })), // strings
    { s: 'box', w: 1.25, h: 0.04, d: 1.6, x: 0.2, y: 0.52, z: -0.45, rz: -0.5, c: 'p' }, // the lid, propped open
    { s: 'cyl', w: 0.04, h: 0.5, d: 0.04, x: -0.45, y: 0.4, z: -0.45, c: PIANO_BLACK }, // the prop stick
    { s: 'box', w: 1.3, h: 0.14, d: 0.36, y: 0.0, z: 0.58, c: 'p' }, // the keybed
    ...pianoKeys,
    { s: 'box', w: 0.7, h: 0.28, d: 0.03, y: 0.32, z: 0.36, rx: -0.25, c: PIANO_BLACK }, // the music stand
    { s: 'cyl', w: 0.12, h: 0.42, d: 0.12, x: -0.55, y: -0.38, z: 0.5, c: PIANO_BLACK }, // legs
    { s: 'cyl', w: 0.12, h: 0.42, d: 0.12, x: 0.55, y: -0.38, z: 0.5, c: PIANO_BLACK },
    { s: 'cyl', w: 0.12, h: 0.42, d: 0.12, y: -0.38, z: -0.9, c: PIANO_BLACK },
    { s: 'box', w: 0.2, h: 0.04, d: 0.1, y: -0.5, z: 0.62, c: PIANO_GOLD }, // pedals
  ],
  motion: 'face',
});

/** The things a gun can be (interpret/frame.ts OBJECT_NOUNS, containers), each with a hand-made model. */
export const OBJECT_GUNS: Readonly<Record<string, ShotModel>> = {
  duck, vacuum, mirror, umbrella, guitar, 'hair dryer': hairDryer, teapot, trumpet, toaster, jar, bottle, flask: bottle, vial: bottle,
  fridge, refrigerator: fridge, freezer: fridge, piano, 'grand piano': piano,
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

// ------------------------------------------------------------------ held things (judge round)
// A melee weapon or a thing the gun is, with no hand-made model, is drawn by its kind, so it reads at a glance:
// a rolling pin is a roller with a handle at each end, an axe a haft and a blade, a bottle a body, neck and cap,
// a ball a ball, a brick a brick, an instrument its body and neck. Generic but recognisable, original shapes.

/** A point `k` along a haft tipped forward-up by `a` from the grip, raised `up` off its line. */
const along = (a: number, k: number, up = 0): [number, number, number] => [0, 0.02 + up + Math.sin(a) * k, -Math.cos(a) * k];
/** A cylinder on the haft line from `k0` to `k1`. */
const haft = (a: number, k0: number, k1: number, r: number, paint: PartPaint): PartSpec =>
  part('cyl', [r, k1 - k0, r], along(a, (k0 + k1) / 2), paint, [a - H, 0, 0]);
const GRIP_WRAP = (): PartSpec[] => [
  part('cyl', [0.017, 0.12, 0.017], [0, -0.06, 0.03], 'dark', [-0.25, 0, 0]),
  part('ball', [0.02, 0.02, 0.02], [0, -0.122, 0.046], 'metal'),
];

/** A rolling pin: a thick roller with a thin handle at each end (one in the hand). */
function rollingPin(): GunLayout {
  const a = 0.25;
  return {
    parts: [
      part('cyl', [0.014, 0.12, 0.014], [0, -0.06, 0.03], 'secondary', [-0.25, 0, 0]), // near handle, in the hand
      part('ball', [0.018, 0.018, 0.018], [0, -0.122, 0.046], 'secondary'), // its knob
      haft(a, -0.005, 0.03, 0.013, 'secondary'),
      haft(a, 0.03, 0.31, 0.038, 'primary'), // the roller
      part('ring', [0.039, 0.039, 0.039], along(a, 0.035), 'dark', [a, 0, 0]),
      part('ring', [0.039, 0.039, 0.039], along(a, 0.305), 'dark', [a, 0, 0]),
      haft(a, 0.31, 0.39, 0.013, 'secondary'), // far handle
      part('ball', [0.018, 0.018, 0.018], along(a, 0.395), 'secondary'), // its knob
    ],
    muzzle: along(a, 0.4),
    scale: 1,
  };
}

/** A stick held by one end, its head by what it is: a broom's bristles, a mop's strands, a shovel's scoop, a flame, a knob. */
function stick(head: 'knob' | 'bristles' | 'mop' | 'scoop' | 'flame' | 'tines' | 'paddle'): () => GunLayout {
  return () => {
    const a = 0.18, len = head === 'knob' ? 0.34 : 0.4;
    const parts: PartSpec[] = [...GRIP_WRAP(), haft(a, 0, len, head === 'knob' ? 0.02 : 0.012, 'primary')];
    const tip = along(a, len);
    if (head === 'knob') parts.push(haft(a, len * 0.55, len, 0.03, 'primary'), part('ball', [0.03, 0.03, 0.03], tip, 'primary'));
    if (head === 'bristles') parts.push(part('box', [0.1, 0.05, 0.05], tip, 'secondary', [a, 0, 0]), part('box', [0.11, 0.012, 0.055], along(a, len - 0.03), 'dark', [a, 0, 0]));
    if (head === 'mop') for (let i = 0; i < 5; i++) parts.push(part('blob', [0.025, 0.045, 0.025], [(i - 2) * 0.018, tip[1] - 0.01, tip[2] - 0.01], 'white'));
    if (head === 'scoop') parts.push(part('box', [0.085, 0.012, 0.1], along(a, len + 0.04), 'metal', [a, 0, 0]), part('box', [0.09, 0.03, 0.01], along(a, len), 'dark', [a, 0, 0]));
    if (head === 'flame') parts.push(part('cone', [0.03, 0.06, 0.03], along(a, len + 0.02, 0.02), 'glow'), part('cyl', [0.022, 0.03, 0.022], tip, 'dark', [a - H, 0, 0]));
    if (head === 'tines') {
      parts.push(part('box', [0.12, 0.014, 0.014], tip, 'metal', [a, 0, 0]));
      for (let i = 0; i < 5; i++) parts.push(part('box', [0.006, 0.006, 0.05], [(i - 2) * 0.026, tip[1] - 0.004, tip[2] - 0.025], 'metal', [a, 0, 0]));
    }
    if (head === 'paddle') parts.push(part('box', [0.07, 0.012, 0.13], along(a, len + 0.05), 'primary', [a, 0, 0]));
    return { parts, muzzle: along(a, len + 0.06), scale: 1 };
  };
}

/** An axe: a haft, a heavy head across its top and a broad blade with a bright edge (a pickaxe: a point each side). */
function axe(pick: boolean): () => GunLayout {
  return () => {
    const a = 0.12, len = 0.34;
    const top = along(a, len);
    const parts: PartSpec[] = [...GRIP_WRAP(), haft(a, 0, len + 0.03, 0.014, 'primary'),
      part('box', [0.032, 0.05, 0.05], top, 'dark', [a, 0, 0])]; // the head's eye
    if (pick) {
      parts.push(part('cone', [0.018, 0.12, 0.018], [0, top[1] + 0.005, top[2] - 0.07], 'metal', [-H, 0, 0]));
      parts.push(part('cone', [0.018, 0.1, 0.018], [0, top[1] + 0.005, top[2] + 0.06], 'metal', [H, 0, 0]));
    } else {
      parts.push(part('box', [0.012, 0.1, 0.075], [0, top[1] - 0.01, top[2] - 0.055], 'metal', [a, 0, 0])); // the blade
      parts.push(part('box', [0.014, 0.11, 0.008], [0, top[1] - 0.01, top[2] - 0.095], 'glow', [a, 0, 0])); // its edge
      parts.push(part('box', [0.02, 0.03, 0.03], [0, top[1], top[2] + 0.035], 'dark', [a, 0, 0])); // the poll behind
    }
    return { parts, muzzle: [0, top[1], top[2] - 0.1], scale: 1 };
  };
}

/** A frying pan: a handle and a flat round pan facing what it hits. */
function pan(): GunLayout {
  const a = 0.2, len = 0.17;
  const c = along(a, len + 0.09);
  return {
    parts: [...GRIP_WRAP(), haft(a, 0, len, 0.014, 'dark'),
      part('cyl', [0.09, 0.016, 0.09], c, 'dark', [a + H, 0, 0]), // the pan
      part('ring', [0.09, 0.09, 0.09], c, 'metal', [a, 0, 0]), // its rim
      part('cyl', [0.075, 0.004, 0.075], [c[0], c[1], c[2] - 0.01], 'primary', [a + H, 0, 0])], // the cooking face
    muzzle: [c[0], c[1], c[2] - 0.02],
    scale: 1,
  };
}

/** A vessel held in the hand, its mouth forward: a bottle (body, neck, cap), a jar (wide, a lid), a can, a cup (a handle). */
function vessel(kind: 'bottle' | 'jar' | 'can' | 'cup'): () => GunLayout {
  return () => {
    const r = kind === 'bottle' ? 0.04 : kind === 'jar' ? 0.055 : kind === 'can' ? 0.04 : 0.045;
    const len = kind === 'bottle' ? 0.14 : kind === 'jar' ? 0.12 : kind === 'can' ? 0.12 : 0.09;
    const z = -0.04;
    const parts: PartSpec[] = [
      tube(r, len, [0, 0.0, z], 'primary'), // the body
      part('ring', [r * 1.02, r * 1.02, r * 1.02], [0, 0, z], 'glow'), // a label band
    ];
    let mouth = z - len / 2;
    if (kind === 'bottle') {
      parts.push(part('cone', [r, 0.04, r], [0, 0, mouth - 0.02], 'primary', [-H, 0, 0])); // the shoulder
      parts.push(tube(0.015, 0.05, [0, 0, mouth - 0.06], 'primary')); // the neck
      parts.push(tube(0.018, 0.018, [0, 0, mouth - 0.09], 'dark')); // the cap
      mouth -= 0.1;
    } else if (kind === 'jar') {
      parts.push(tube(r * 1.05, 0.022, [0, 0, mouth - 0.011], 'dark')); // the lid
      mouth -= 0.025;
    } else if (kind === 'can') {
      parts.push(part('ring', [r, r, r], [0, 0, mouth], 'metal'), part('ring', [r, r, r], [0, 0, z + len / 2], 'metal'));
    } else {
      parts.push(part('ring', [0.03, 0.03, 0.03], [r + 0.01, 0, z], 'primary', [0, H, 0])); // the handle
    }
    return { parts, muzzle: [0, 0, mouth - 0.01], scale: 1 };
  };
}

/** A ball held out: the ball, a seam round it (a bowling ball: three finger holes). */
function ballThing(bowling: boolean): GunLayout {
  const c: [number, number, number] = [0, 0.01, -0.06];
  const parts: PartSpec[] = [part('ball', [0.075, 0.075, 0.075], c, 'primary'), part('ring', [0.076, 0.076, 0.076], c, 'secondary', [0, H, 0])];
  if (bowling) for (const [x, y] of [[-0.02, 0.05], [0.02, 0.05], [0, 0.02]] as const) parts.push(part('ball', [0.012, 0.012, 0.012], [x, c[1] + y, c[2] - 0.045], 'black'));
  return { parts, muzzle: [0, c[1], c[2] - 0.08], scale: 1 };
}

/** A brick (or a box) held out: the block and its mortar lines. */
function brick(): GunLayout {
  return {
    parts: [part('box', [0.09, 0.055, 0.17], [0, 0.0, -0.05], 'primary'),
      part('box', [0.092, 0.006, 0.172], [0, 0.0, -0.05], 'white'),
      part('box', [0.092, 0.057, 0.006], [0, 0.0, -0.05], 'white')],
    muzzle: [0, 0, -0.14],
    scale: 1,
  };
}

/** An instrument: strings (a body, a neck, strings), a drum (a shell, two rims), a wind (a long tube, keys, a bell). */
function instrument(kind: 'strings' | 'drum' | 'wind'): () => GunLayout {
  return () => {
    if (kind === 'drum') {
      return { parts: [tube(0.08, 0.09, [0, 0.0, -0.06], 'primary'), part('ring', [0.082, 0.082, 0.082], [0, 0, -0.015], 'metal'),
        part('ring', [0.082, 0.082, 0.082], [0, 0, -0.105], 'metal'), part('cyl', [0.079, 0.004, 0.079], [0, 0, -0.106], 'white', [H, 0, 0])],
      muzzle: [0, 0, -0.11], scale: 1 };
    }
    if (kind === 'wind') {
      const parts: PartSpec[] = [tube(0.014, 0.3, [0, 0.01, -0.1], 'metal'), part('cone', [0.04, 0.07, 0.04], [0, 0.01, -0.27], 'metal', [-H, 0, 0])];
      for (let i = 0; i < 4; i++) parts.push(part('ball', [0.008, 0.008, 0.008], [0, 0.026, -0.03 - i * 0.04], 'glow'));
      return { parts, muzzle: [0, 0.01, -0.31], scale: 1 };
    }
    const parts: PartSpec[] = [
      part('box', [0.1, 0.035, 0.11], [0, 0.0, 0.0], 'primary'), // the lower bout
      part('box', [0.08, 0.035, 0.08], [0, 0.0, -0.09], 'primary'), // the upper bout
      part('box', [0.06, 0.036, 0.03], [0, 0.0, -0.045], 'secondary'), // the waist
      part('box', [0.022, 0.016, 0.17], [0, 0.01, -0.21], 'dark'), // the neck
      part('ball', [0.016, 0.016, 0.016], [0, 0.012, -0.305], 'dark'), // the scroll
    ];
    for (let i = 0; i < 4; i++) parts.push(part('box', [0.002, 0.002, 0.32], [(i - 1.5) * 0.005, 0.02, -0.13], 'glow'));
    return { parts, muzzle: [0, 0.01, -0.31], scale: 1 };
  };
}

// ------------------------------------------------------------------ shape classes (known things, no hand model)
// A thing the knowledge base knows but nothing draws by hand (a chair, a bicycle, a fridge, a remote, a horse) is drawn
// by its class, in its own colours: an animal (a body, a head, legs, a tail), a vehicle (a body, a cab, wheels; a
// boat a hull; a plane wings), an appliance (a box, a door, knobs), a device (a slab, a screen, buttons), furniture
// (a seat, a back, legs). Original, generic shapes that read at a glance.

/** An animal held out by its middle, its head forward (the muzzle at its mouth). */
function animalThing(): GunLayout {
  const parts: PartSpec[] = [
    part('ball', [0.075, 0.06, 0.12], [0, 0.0, -0.06], 'primary'), // the body
    part('ball', [0.05, 0.05, 0.05], [0, 0.04, -0.18], 'primary'), // the head
    part('ball', [0.026, 0.022, 0.03], [0, 0.03, -0.225], 'secondary'), // the snout
    part('cone', [0.016, 0.035, 0.016], [-0.025, 0.085, -0.17], 'primary'), // ears
    part('cone', [0.016, 0.035, 0.016], [0.025, 0.085, -0.17], 'primary'),
    part('ball', [0.009, 0.009, 0.009], [-0.02, 0.055, -0.222], 'black'), // eyes
    part('ball', [0.009, 0.009, 0.009], [0.02, 0.055, -0.222], 'black'),
    part('cone', [0.012, 0.07, 0.012], [0, 0.03, 0.05], 'secondary', [-1.0, 0, 0]), // the tail
  ];
  for (const [x, z] of [[-0.04, -0.11], [0.04, -0.11], [-0.04, -0.01], [0.04, -0.01]] as const) parts.push(part('cyl', [0.014, 0.06, 0.014], [x, -0.06, z], 'secondary'));
  return { parts, muzzle: [0, 0.03, -0.25], scale: 1.35 };
}

/** A vehicle held out nose first: a car (a body, a cab, four wheels), a boat (a hull, a deck house), a plane (a body, wings, a tail). */
function vehicleThing(kind: 'car' | 'boat' | 'plane' | 'bike' | 'tank'): () => GunLayout {
  return () => {
    if (kind === 'bike') {
      // Two big wheels, the frame between them, a seat and the handlebars.
      return { parts: [part('ring', [0.06, 0.06, 0.06], [0, -0.01, -0.17], 'black', [0, H, 0]), part('ring', [0.06, 0.06, 0.06], [0, -0.01, 0.02], 'black', [0, H, 0]),
        part('box', [0.012, 0.012, 0.18], [0, 0.03, -0.075], 'primary', [0.25, 0, 0]), part('box', [0.012, 0.07, 0.012], [0, 0.02, -0.02], 'primary'),
        part('box', [0.012, 0.07, 0.012], [0, 0.02, -0.15], 'primary'), part('box', [0.03, 0.01, 0.04], [0, 0.06, -0.02], 'secondary'),
        part('box', [0.08, 0.01, 0.01], [0, 0.07, -0.16], 'secondary')], muzzle: [0, 0.03, -0.24], scale: 1.35 };
    }
    if (kind === 'tank') {
      // Tracks, a hull, a turret and its long gun forward.
      return { parts: [part('box', [0.03, 0.04, 0.22], [-0.05, -0.02, -0.07], 'black'), part('box', [0.03, 0.04, 0.22], [0.05, -0.02, -0.07], 'black'),
        part('box', [0.08, 0.035, 0.2], [0, 0.01, -0.07], 'primary'), part('box', [0.06, 0.03, 0.07], [0, 0.04, -0.06], 'secondary'),
        tube(0.01, 0.14, [0, 0.045, -0.16], 'secondary')], muzzle: [0, 0.045, -0.24], scale: 1.35 };
    }
    if (kind === 'plane') {
      return { parts: [tube(0.03, 0.26, [0, 0.01, -0.08], 'primary'), part('cone', [0.03, 0.05, 0.03], [0, 0.01, -0.235], 'secondary', [-H, 0, 0]),
        part('box', [0.26, 0.008, 0.06], [0, 0.01, -0.09], 'primary'), part('box', [0.1, 0.006, 0.035], [0, 0.015, 0.03], 'primary'),
        part('box', [0.006, 0.05, 0.035], [0, 0.04, 0.03], 'secondary')], muzzle: [0, 0.01, -0.26], scale: 1.3 };
    }
    if (kind === 'boat') {
      return { parts: [part('box', [0.08, 0.04, 0.24], [0, -0.01, -0.07], 'primary'), part('cone', [0.04, 0.06, 0.02], [0, -0.01, -0.21], 'primary', [-H, 0, 0]),
        part('box', [0.05, 0.035, 0.08], [0, 0.03, -0.03], 'secondary'), part('cyl', [0.008, 0.05, 0.008], [0, 0.07, -0.04], 'dark')],
      muzzle: [0, 0.0, -0.25], scale: 1.3 };
    }
    const parts: PartSpec[] = [part('box', [0.09, 0.04, 0.22], [0, 0.0, -0.07], 'primary'), part('box', [0.075, 0.035, 0.1], [0, 0.035, -0.04], 'secondary'),
      part('box', [0.07, 0.025, 0.004], [0, 0.035, -0.092], 'glow'), // the windscreen
      part('box', [0.06, 0.012, 0.004], [0, 0.0, -0.182], 'white')]; // the grille
    for (const [x, z] of [[-0.05, -0.14], [0.05, -0.14], [-0.05, 0.0], [0.05, 0.0]] as const) parts.push(part('cyl', [0.025, 0.018, 0.025], [x, -0.02, z], 'black', [0, 0, H]));
    return { parts, muzzle: [0, 0.0, -0.19], scale: 1.35 };
  };
}

/** An appliance held out: a box, its door with a window and a handle, two knobs on top. */
function applianceThing(): GunLayout {
  return {
    parts: [part('box', [0.1, 0.09, 0.15], [0, 0.0, -0.06], 'primary'), part('box', [0.08, 0.07, 0.004], [0, 0.0, -0.137], 'secondary'),
      part('box', [0.05, 0.04, 0.004], [-0.008, 0.005, -0.14], 'dark'), part('box', [0.008, 0.05, 0.008], [0.032, 0.0, -0.143], 'metal'),
      part('cyl', [0.012, 0.01, 0.012], [-0.025, 0.05, -0.1], 'metal'), part('cyl', [0.012, 0.01, 0.012], [0.025, 0.05, -0.1], 'metal')],
    muzzle: [0, 0.0, -0.15], scale: 1.35,
  };
}

/** A hand-held device: a slab, its screen and a row of buttons. */
function deviceThing(): GunLayout {
  const parts: PartSpec[] = [part('box', [0.05, 0.018, 0.17], [0, 0.0, -0.06], 'primary'), part('box', [0.04, 0.004, 0.06], [0, 0.011, -0.1], 'glow')];
  for (let i = 0; i < 3; i++) parts.push(part('ball', [0.008, 0.006, 0.008], [(i - 1) * 0.013, 0.012, -0.03], 'secondary'));
  return { parts, muzzle: [0, 0.0, -0.15], scale: 1.3 };
}

/** Furniture held out: a seat, its back, four legs (a chair, a stool, a sofa). */
function furnitureThing(): GunLayout {
  // Side on (its back to the left), so the seat, the back and the legs all show from behind the hand.
  const parts: PartSpec[] = [part('box', [0.11, 0.02, 0.11], [0, 0.0, -0.07], 'primary'), part('box', [0.02, 0.1, 0.11], [-0.045, 0.06, -0.07], 'primary'),
    part('box', [0.1, 0.012, 0.1], [0, 0.015, -0.07], 'secondary')];
  for (const [x, z] of [[-0.045, -0.115], [0.045, -0.115], [-0.045, -0.025], [0.045, -0.025]] as const) parts.push(part('box', [0.012, 0.07, 0.012], [x, -0.045, z], 'secondary'));
  return { parts, muzzle: [0, 0.0, -0.13], scale: 1.35 };
}

/** The shape class a known thing is drawn by, from what the knowledge base says it is (its kinds, its shape). */
export function thingClass(e: { word?: string; chain: readonly string[]; props: { shape?: string } } | undefined): string | undefined {
  if (!e) return undefined;
  const c = new Set(e.chain);
  if (c.has('animal') || c.has('creature') || c.has('bird') || c.has('fish') || c.has('insect') || c.has('reptile')) return 'animal';
  if (c.has('aircraft') || c.has('plane')) return 'plane';
  if (c.has('boat') || c.has('ship')) return 'boat';
  if (c.has('vehicle') && /^(?:bicycle|bike|motorbike|motorcycle|scooter|moped|tricycle|unicycle|dirt bike)$/.test((e as { word?: string }).word ?? '')) return 'bike';
  if (c.has('vehicle') && /^(?:tank|army tank|battle tank)$/.test((e as { word?: string }).word ?? '')) return 'tank';
  if (c.has('vehicle')) return 'vehicle';
  if (c.has('instrument')) return 'strings';
  if (c.has('furniture')) return 'furniture';
  if (c.has('appliance')) return 'appliance';
  if (c.has('electronic') || c.has('device')) return 'device';
  const s = e.props.shape;
  if (s === 'stick') return 'stick';
  if (s === 'ball' || s === 'drop' || s === 'blob' || s === 'egg') return 'ball';
  if (s === 'slab' || s === 'disc') return 'device';
  if (s === 'box' || s === 'cube') return 'brick';
  if (s === 'creature') return 'animal';
  return undefined;
}

type ThingHold = { grip: [number, number, number]; off: [number, number, number]; offPose: 'flat' | 'cup'; offHidden?: boolean };
const SWING_HOLD: ThingHold = { grip: [0, -0.06, 0.03], off: [-0.04, -0.22, 0.1], offPose: 'flat', offHidden: true };
const CRADLE_HOLD: ThingHold = { grip: [0, -0.05, 0.02], off: [-0.04, -0.03, -0.08], offPose: 'cup' };
const HELD_THING_DEFS: readonly [string, () => GunLayout, ThingHold][] = [
  ['pin', rollingPin, SWING_HOLD], ['stick', stick('knob'), SWING_HOLD], ['broom', stick('bristles'), SWING_HOLD], ['mop', stick('mop'), SWING_HOLD],
  ['shovel', stick('scoop'), SWING_HOLD], ['torch', stick('flame'), SWING_HOLD], ['rake', stick('tines'), SWING_HOLD], ['oar', stick('paddle'), SWING_HOLD],
  ['axe', axe(false), SWING_HOLD], ['pickaxe', axe(true), SWING_HOLD], ['pan', pan, SWING_HOLD],
  ['bottle', vessel('bottle'), CRADLE_HOLD], ['jar', vessel('jar'), CRADLE_HOLD], ['can', vessel('can'), CRADLE_HOLD], ['cup', vessel('cup'), CRADLE_HOLD],
  ['ball', () => ballThing(false), CRADLE_HOLD], ['bowling', () => ballThing(true), CRADLE_HOLD], ['brick', brick, CRADLE_HOLD],
  ['strings', instrument('strings'), CRADLE_HOLD], ['drum', instrument('drum'), CRADLE_HOLD], ['wind', instrument('wind'), CRADLE_HOLD],
  ['animal', animalThing, CRADLE_HOLD], ['vehicle', vehicleThing('car'), CRADLE_HOLD], ['boat', vehicleThing('boat'), CRADLE_HOLD],
  ['plane', vehicleThing('plane'), CRADLE_HOLD], ['bike', vehicleThing('bike'), CRADLE_HOLD], ['tank', vehicleThing('tank'), CRADLE_HOLD], ['appliance', applianceThing, CRADLE_HOLD], ['device', deviceThing, CRADLE_HOLD],
  ['furniture', furnitureThing, CRADLE_HOLD],
];
/** The held-thing families, by name ("held-pin", "held-axe", ...). */
export const HELD_THING_FAMILIES: readonly string[] = HELD_THING_DEFS.map(([n]) => `held-${n}`);
for (const [name, layout, hold] of HELD_THING_DEFS) registerGunFamily(`held-${name}`, { layout, hold, shows: NO_EXTRAS, plain: true, bare: true });

/** The kind of held thing each word names (the first match wins: "rolling pin" before "pin", "pickaxe" before "axe"). */
const HELD_THING_WORDS: readonly [string, RegExp][] = [
  ['pin', /\brolling[\s-]*pins?\b/i],
  ['pickaxe', /\b(?:pick[\s-]?axes?|picks)\b/i],
  ['axe', /\b(?:axes?|hatchets?|tomahawks?|battle[\s-]?axes?)\b/i],
  ['pan', /\b(?:frying[\s-]*pans?|skillets?|pans?|woks?)\b/i],
  ['broom', /\bbrooms?(?:sticks?)?\b/i], ['mop', /\bmops?\b/i], ['shovel', /\b(?:shovels?|spades?)\b/i], ['rake', /\brakes?\b/i],
  ['torch', /\b(?:torch(?:es)?|candles?)\b/i], ['oar', /\b(?:oars?|paddles?)\b/i],
  ['stick', /\b(?:bats?|clubs?|sticks?|canes?|batons?|staffs?|cudgels?|truncheons?|nightsticks?|logs?|branch(?:es)?|plungers?)\b/i],
  ['bottle', /\b(?:bottles?|flasks?|vials?|potions?)\b/i], ['jar', /\bjars?\b/i], ['can', /\b(?:cans?|buckets?|tins?)\b/i],
  ['cup', /\b(?:cups?|mugs?|teacups?)\b/i],
  ['bowling', /\bbowling\b/i], ['ball', /\b(?:balls?|snowballs?|globes?|melons?|watermelons?|coconuts?)\b/i],
  ['brick', /\b(?:bricks?|boxe?s?|crates?|books?|blocks?)\b/i],
  ['strings', /\b(?:violins?|fiddles?|cellos?|banjos?|ukuleles?|ukes?|harps?|lutes?)\b/i],
  ['drum', /\b(?:drums?|tambourines?|bongos?)\b/i],
  ['wind', /\b(?:flutes?|clarinets?|saxophones?|sax|tubas?|horns?|recorders?|oboes?|kazoos?|bagpipes?)\b/i],
];
/** Things with a hand-made model (thingmodels.ts) drawn as it when the gun IS the thing. */
const OWN_MODEL_THINGS: ReadonlySet<string> = new Set(['violin', 'banjo', 'ukulele', 'fiddle', 'harpoon', 'dragon', 'shark', 'octopus', 'pumpkin',
  'cupcake', 'pineapple', 'burger', 'penguin', 'crab', 'snake', 'giraffe']);
/** Weapons that keep their own family whatever thing words come with them ("baseball bat sword"). */
const OWN_FAMILY_WORDS = /\b(?:sword|katana|knife|knives|dagger|machete|saber|sabre|scythe|cleaver|glaive|spear|hammer|mallet|chainsaw|saw|fist|gloves?)\b/i;

/** What the gun shoots or is made of, to the end of its phrase. */
const AMMO_CLAUSE = /\b(?:that|which|shoots?|shooting|firing|throws?|throwing|launch(?:es|ing)?|spits?|of|with|made)\b[^,.;]*/gi;
/** A gun word just after a thing word ("snowball gun", "bowling ball launcher"): the thing is its ammo. */
const GUN_AFTER = /^(?:[\s-]+[a-z]+){0,2}?[\s-]+(?:guns?|launchers?|blasters?|cannons?|shooters?|rifles?|pistols?|throwers?|bows?|slingers?|turrets?|smgs?|minigun|gatling|spitters?|sprayers?|catapults?)\b/i;

/**
 * The held-thing family for a melee weapon, a thing held in the hands, or a gun that is a thing with no hand-made
 * model; undefined for a named weapon class or a thing that has its own model.
 */
export function heldThingFamily(look: Partial<Look>, e: Pick<Emitter, 'kind'>, said: string): string | undefined {
  // A thing with a hand-made model of its own (a guitar, a violin, a banjo) is drawn as that model, not by its kind,
  // swung or not (a banjo swung as a club is still a banjo).
  const ownModel = look.object !== undefined && (OBJECT_GUNS[look.object] !== undefined || (OWN_MODEL_THINGS.has(look.object) && objectGunModel(look.object) !== null));
  if (ownModel) return e.kind === 'melee' ? 'objectgun' : undefined;
  // A held thing drawn by its kind (a hatchet, a brick) stays that, even when a shot model of it exists.
  if (look.object) for (const [name, re] of HELD_THING_WORDS) if (re.test(look.object)) return `held-${name}`;
  if (look.object && objectGunModel(look.object)) return undefined;
  const isThing = e.kind === 'melee' || look.hold === 'hands' || look.hold === 'held' || look.object !== undefined
    || (look.frame === undefined && e.kind !== 'beam' && e.kind !== 'stream');
  if (!isThing || (look.frame !== undefined && e.kind !== 'melee')) return undefined;
  if (look.object) {
    for (const [name, re] of HELD_THING_WORDS) if (re.test(look.object)) return `held-${name}`;
  }
  if (OWN_FAMILY_WORDS.test(said) && !look.object) return undefined;
  // A melee weapon is the thing it names. A gun is a thing only when the thing is what it IS: not its ammo
  // ("a gun that shoots bricks", "a snowball gun", "a brick launcher") nor what it is made of.
  const text = e.kind === 'melee' || look.object ? said : said.replace(AMMO_CLAUSE, ' ');
  for (const [name, re] of HELD_THING_WORDS) {
    const g = new RegExp(re.source, 'gi');
    for (const m of text.matchAll(g)) {
      if (e.kind === 'melee' || look.object || !GUN_AFTER.test(text.slice(m.index! + m[0].length))) return `held-${name}`;
    }
  }
  // A gun that IS a known thing nothing draws by hand: drawn by the thing's class (an animal, a vehicle, furniture ...).
  if (look.object) {
    const cls = thingClass(lookup(look.object, 'n')?.entry);
    if (cls) return `held-${cls}`;
  }
  return undefined;
}
registerHeldThings(heldThingFamily);
