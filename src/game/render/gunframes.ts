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
import { playerTyped, registerFrameFamilies, registerHeldThings } from './gunfamily';
import { familyDef, registerGunFamily, type GunLayout, type PartPaint, type PartRole, type PartSpec } from './gunparts';
import { OBJECT_MODELS, fitModel } from './objectmodels';
import { findShotModel, type ModelPart, type ShotModel } from './shotmodels';
import { both, limb, spider } from './thingmodels';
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
function objectGun(e: Emitter, look?: Look): GunLayout {
  // A creature (a cat, a spider) is held bigger and nearer, so its face, ears and legs read past the hand; so is a
  // thing dressed in what it is made of (a cactus bristling with knives).
  if (look && (creatureGunNoun(look, e, playerTyped(look.name)) || madeOf(playerTyped(look.name))?.detail)) {
    return {
      parts: [
        part('box', [0.05, 0.11, 0.058], [0, -0.075, 0.05], 'dark', [-0.25, 0, 0]), // grip
        part('box', [0.01, 0.035, 0.045], [0, -0.04, 0.0], 'dark'), // trigger guard
        part('box', [0.3, 0.26, 0.34], [0, 0.07, -0.08], 'main', [0, 0, 0], 'object'), // the creature
        tube(0.013, 0.1, [0, 0.03, -0.26], 'metal'), // barrel out under it
        part('ring', [0.016, 0.016, 0.016], [0, 0.03, -0.31], 'glow'),
      ],
      muzzle: [0, 0.03, -0.32],
      scale: 1,
    };
  }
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

/**
 * A chainsaw, the saw family's own drawing: a chunky engine housing (cooling fins, the pull starter on its left, an
 * air filter cover), a rear handle the hand grips, a wraparound front handle over the top for the other hand, a
 * hand guard, and the long guide bar out front with its chain and a row of teeth along each edge and round the nose.
 */
function chainsaw(): GunLayout {
  const bx = 0.022, by = -0.018, bz = -0.28, bl = 0.36; // the guide bar's centre and length
  const teeth: PartSpec[] = [];
  for (let i = 0; i < 12; i++) {
    const z = bz + bl / 2 - 0.02 - i * 0.029;
    teeth.push(part('box', [0.02, 0.018, 0.013], [bx, by + 0.039, z], 'metal', [0.55, 0, 0], 'slide')); // top teeth, raking back
    teeth.push(part('box', [0.02, 0.018, 0.013], [bx, by - 0.039, z], 'metal', [-0.55, 0, 0], 'slide')); // bottom teeth
  }
  for (let i = 0; i < 5; i++) {
    const a = -H + (i / 4) * Math.PI; // round the nose
    teeth.push(part('box', [0.02, 0.018, 0.013], [bx, by + Math.sin(a) * 0.04, bz - bl / 2 - Math.cos(a) * 0.04], 'metal', [a, 0, 0], 'slide'));
  }
  return {
    parts: [
      part('box', [0.1, 0.105, 0.19], [0, 0.0, 0.0], 'primary'), // engine housing
      part('ball', [0.05, 0.03, 0.095], [0, 0.05, -0.005], 'primary'), // its rounded top cover
      part('box', [0.102, 0.014, 0.15], [0, -0.025, 0.0], 'glow'), // the stripe
      ...[0, 1, 2, 3].map((i) => part('box', [0.008, 0.07, 0.012], [0.053, 0.008, -0.06 + i * 0.026], 'dark')), // cooling fins
      part('cyl', [0.04, 0.016, 0.04], [-0.056, 0.0, 0.012], 'secondary', [0, 0, H]), // the pull starter
      part('box', [0.012, 0.014, 0.05], [-0.066, 0.035, 0.012], 'dark'), // its pull handle
      part('box', [0.072, 0.028, 0.07], [0, 0.072, 0.055], 'dark'), // air filter cover
      part('cyl', [0.012, 0.016, 0.012], [-0.03, 0.06, -0.06], 'secondary'), // fuel cap
      part('box', [0.03, 0.1, 0.036], [0, -0.075, 0.06], 'dark', [-0.2, 0, 0]), // rear handle (the grip)
      part('box', [0.026, 0.016, 0.1], [0, -0.125, 0.025], 'dark'), // its loop under the trigger
      part('box', [0.02, 0.06, 0.016], [0, -0.095, -0.02], 'dark'),
      part('box', [0.016, 0.07, 0.016], [0.062, 0.05, -0.07], 'dark'), part('box', [0.016, 0.07, 0.016], [-0.062, 0.05, -0.07], 'dark'), // front handle
      part('box', [0.14, 0.018, 0.018], [0, 0.085, -0.07], 'dark'),
      part('box', [0.11, 0.075, 0.01], [0, 0.075, -0.105], 'secondary', [0.25, 0, 0]), // hand guard
      part('box', [0.03, 0.075, 0.075], [0.04, -0.012, -0.09], 'dark'), // clutch cover where the bar bolts on
      part('ball', [0.008, 0.008, 0.008], [0.057, 0.0, -0.08], 'metal'), part('ball', [0.008, 0.008, 0.008], [0.057, -0.025, -0.1], 'metal'), // bar nuts
      part('box', [0.03, 0.026, 0.035], [-0.035, -0.04, -0.105], 'metal'), // the muffler
      part('box', [0.012, 0.064, bl], [bx, by, bz], 'metal'), // the guide bar
      part('cyl', [0.032, 0.012, 0.032], [bx, by, bz - bl / 2], 'metal', [0, 0, H]), // its round nose
      part('box', [0.016, 0.008, bl], [bx, by + 0.033, bz], 'dark', [0, 0, 0], 'slide'), // the chain, top
      part('box', [0.016, 0.008, bl], [bx, by - 0.033, bz], 'dark', [0, 0, 0], 'slide'), // and bottom
      ...teeth,
    ],
    muzzle: [bx, by, bz - bl / 2 - 0.04],
    scale: 1,
  };
}
type Quat = [number, number, number, number];
const quatOf = (r: readonly [number, number, number]): Quat => {
  // Euler XYZ (three's): q = qx * qy * qz.
  const [cx, cy, cz] = r.map((v) => Math.cos(v / 2)) as [number, number, number];
  const [sx, sy, sz] = r.map((v) => Math.sin(v / 2)) as [number, number, number];
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];
};
const quatMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const eulerOf = (q: Quat): [number, number, number] => {
  const [x, y, z, w] = q;
  const m13 = 2 * (x * z + w * y), m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z);
  const m23 = 2 * (y * z - w * x), m33 = 1 - 2 * (x * x + y * y), m22 = 1 - 2 * (x * x + z * z), m32 = 2 * (y * z + w * x);
  const ry = Math.asin(Math.max(-1, Math.min(1, m13)));
  return Math.abs(m13) < 0.9999999 ? [Math.atan2(-m23, m33), ry, Math.atan2(-m12, m11)] : [Math.atan2(m32, m22), ry, 0];
};
/** A layout turned by Euler XYZ `r` about `pivot` (every part, the muzzle): a held thing tipped to show its side. */
export function turnLayout(l: GunLayout, r: readonly [number, number, number], pivot: readonly [number, number, number]): GunLayout {
  const q = quatOf(r);
  const at = (p: readonly [number, number, number]): [number, number, number] => {
    const v = rotXYZ([p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]], r);
    return [v[0] + pivot[0], v[1] + pivot[1], v[2] + pivot[2]];
  };
  return { ...l, parts: l.parts.map((p) => ({ ...p, pos: at(p.pos), rot: eulerOf(quatMul(q, quatOf(p.rot))) })), muzzle: at(l.muzzle) };
}
// Held tipped up and turned a little across, so the bar, its chain and the engine's side show from behind the hand.
const SAW_TURN: [number, number, number] = [0.22, 0.38, 0];
// The saw family (gunparts.ts) keeps its hold and what it shows; only its drawing is this one (and the off hand follows the front handle).
const SAW_DEF = familyDef('saw');
const SAW_GRIP = SAW_DEF.hold.grip;
registerGunFamily('saw', {
  ...SAW_DEF, layout: () => turnLayout(chainsaw(), SAW_TURN, SAW_GRIP),
  hold: { ...SAW_DEF.hold, off: turnLayout({ parts: [], muzzle: [...SAW_DEF.hold.off] as [number, number, number], scale: 1 }, SAW_TURN, SAW_GRIP).muzzle },
});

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
/**
 * A rubber chicken, the gag kind: a long plucked pale-yellow body, a skinny neck stretched forward, a big red comb and
 * wattle, the beak wide open mid-squawk (the muzzle), stubby wings and skinny legs trailing back to splayed toes.
 */
const RC_BODY = '#f2d64b', RC_SHADE = '#d9b832', RC_RED = '#e0281e', RC_BEAK = '#f39a1c';
const rubberChicken = fitModel({
  parts: [
    { s: 'ball', w: 0.5, h: 0.46, d: 1.0, y: -0.05, z: 0.22, c: RC_BODY }, // the body
    { s: 'ball', w: 0.42, h: 0.26, d: 0.78, y: -0.2, z: 0.24, c: RC_SHADE }, // its sagging belly
    { s: 'cone', w: 0.2, h: 0.3, d: 0.16, y: 0.14, z: 0.78, rx: H - 0.7, c: RC_BODY }, // the tail nub, cocked up
    limb([0, 0.08, -0.2], [0, 0.46, -0.52], 0.13, RC_BODY), // the long neck, stretched forward
    { s: 'ball', w: 0.3, h: 0.32, d: 0.38, y: 0.56, z: -0.62, c: RC_BODY }, // the head
    { s: 'ball', w: 0.1, h: 0.18, d: 0.13, y: 0.77, z: -0.5, c: RC_RED }, // the comb: three bumps
    { s: 'ball', w: 0.11, h: 0.22, d: 0.14, y: 0.8, z: -0.62, c: RC_RED },
    { s: 'ball', w: 0.1, h: 0.18, d: 0.13, y: 0.77, z: -0.74, c: RC_RED },
    { s: 'ball', w: 0.09, h: 0.17, d: 0.09, y: 0.36, z: -0.74, c: RC_RED }, // the wattle
    { s: 'cone', w: 0.15, h: 0.3, d: 0.11, y: 0.62, z: -0.88, rx: -H + 0.4, c: RC_BEAK }, // the beak, open wide
    { s: 'cone', w: 0.13, h: 0.26, d: 0.09, y: 0.5, z: -0.86, rx: -H - 0.45, c: RC_BEAK },
    { s: 'ball', w: 0.1, h: 0.1, d: 0.06, y: 0.56, z: -0.82, c: '#5a1010' }, // its open throat
    ...both({ s: 'ball', w: 0.1, h: 0.11, d: 0.05, x: 0.13, y: 0.64, z: -0.7, c: '#ffffff' }, // eyes, bulging
      { s: 'ball', w: 0.05, h: 0.06, d: 0.04, x: 0.16, y: 0.64, z: -0.72, c: '#141418' },
      { s: 'ball', w: 0.12, h: 0.24, d: 0.46, x: 0.26, y: 0.02, z: 0.16, rz: -0.3, c: RC_SHADE }, // stubby wings
      limb([0.1, -0.2, 0.4], [0.14, -0.46, 0.62], 0.055, RC_BEAK), // skinny legs, trailing back
      { s: 'box', w: 0.04, h: 0.03, d: 0.22, x: 0.14, y: -0.48, z: 0.66, c: RC_BEAK }, // splayed toes
      { s: 'box', w: 0.04, h: 0.03, d: 0.2, x: 0.19, y: -0.48, z: 0.68, ry: 0.55, c: RC_BEAK },
      { s: 'box', w: 0.04, h: 0.03, d: 0.2, x: 0.09, y: -0.48, z: 0.68, ry: -0.55, c: RC_BEAK }),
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

// ------------------------------------------------------------------ creatures held as the gun
// Seen from behind and above in first person, so each one is drawn by what shows from there: a spider's eight bent
// legs, a cat's pointed ears, whiskers and raised tail, a dog's floppy ears, collar and wagging tail, a bird's spread
// wings, a snake's S of a body and raised head, a bee's stripes and wings, a fish's tail and fins, a frog's eyes on
// top and folded legs. Front is -z (the barrel leaves the mouth).

/** A cat: a tabby body on four legs, a round head with tall pointed ears, green eyes, whiskers out each side, a tail curled up. */
const CAT_DARK = '#8a4a14', CAT_WHITE = '#f6ead8', CAT_PINK = '#f0a0a8';
const cat = fitModel({
  parts: [
    { s: 'ball', w: 0.58, h: 0.5, d: 1.05, y: 0.02, z: 0.12, c: 'p' }, // the body
    { s: 'ball', w: 0.5, h: 0.5, d: 0.46, y: 0.08, z: -0.34, c: 'p' }, // the chest
    ...[-0.1, 0.12, 0.34].map((z): ModelPart => ({ s: 'box', w: 0.46, h: 0.06, d: 0.08, y: 0.26, z, c: CAT_DARK })), // tabby stripes
    { s: 'ball', w: 0.6, h: 0.52, d: 0.5, y: 0.42, z: -0.62, c: 'p' }, // the head
    ...both({ s: 'cone', w: 0.22, h: 0.32, d: 0.14, x: 0.19, y: 0.78, z: -0.6, rz: -0.28, c: 'p' }, // ears
      { s: 'cone', w: 0.12, h: 0.2, d: 0.04, x: 0.19, y: 0.75, z: -0.68, rz: -0.28, c: CAT_PINK }),
    { s: 'ball', w: 0.32, h: 0.2, d: 0.16, y: 0.3, z: -0.86, c: CAT_WHITE }, // the muzzle
    { s: 'box', w: 0.08, h: 0.06, d: 0.05, y: 0.38, z: -0.93, c: '#d86a7a' }, // the nose
    ...both({ s: 'ball', w: 0.12, h: 0.14, d: 0.05, x: 0.14, y: 0.5, z: -0.85, c: '#68d040', glow: true }, // eyes
      { s: 'box', w: 0.025, h: 0.11, d: 0.03, x: 0.14, y: 0.5, z: -0.88, c: '#101010' },
      limb([0.12, 0.33, -0.9], [0.62, 0.38, -0.84], 0.016, '#ffffff'), // whiskers, out past the head
      limb([0.12, 0.29, -0.9], [0.62, 0.24, -0.82], 0.016, '#ffffff')),
    ...both({ s: 'box', w: 0.14, h: 0.42, d: 0.14, x: 0.17, y: -0.36, z: -0.38, c: 'p' }, // legs
      { s: 'box', w: 0.15, h: 0.4, d: 0.16, x: 0.17, y: -0.36, z: 0.5, c: 'p' },
      { s: 'ball', w: 0.17, h: 0.09, d: 0.2, x: 0.17, y: -0.57, z: -0.42, c: CAT_WHITE }, // paws
      { s: 'ball', w: 0.17, h: 0.09, d: 0.2, x: 0.17, y: -0.57, z: 0.46, c: CAT_WHITE }),
    limb([0, 0.12, 0.6], [0.16, 0.5, 0.84], 0.11, 'p'), // the tail, up and out to the side
    limb([0.16, 0.5, 0.84], [0.3, 0.86, 0.72], 0.1, 'p'),
    { s: 'ball', w: 0.13, h: 0.16, d: 0.13, x: 0.32, y: 0.92, z: 0.68, c: CAT_DARK }, // its tip
  ],
  motion: 'wobble',
});

/** A dog: a sturdy body, a long snout with a black nose and a pink tongue, floppy ears, a red collar with a tag, a wagging tail. */
const DOG_EAR = '#6a4422';
const dog = fitModel({
  parts: [
    { s: 'ball', w: 0.6, h: 0.52, d: 1.1, y: 0.02, z: 0.12, c: 'p' }, // the body
    { s: 'ball', w: 0.52, h: 0.48, d: 0.5, y: 0.42, z: -0.58, c: 'p' }, // the head
    { s: 'box', w: 0.3, h: 0.24, d: 0.34, y: 0.34, z: -0.92, c: 'p' }, // the snout
    { s: 'ball', w: 0.14, h: 0.1, d: 0.08, y: 0.46, z: -1.08, c: '#141418' }, // the nose
    { s: 'box', w: 0.12, h: 0.16, d: 0.06, y: 0.18, z: -0.98, rx: 0.3, c: '#e86a80' }, // the tongue
    ...both({ s: 'box', w: 0.1, h: 0.4, d: 0.24, x: 0.3, y: 0.42, z: -0.52, rz: -0.25, c: DOG_EAR }, // floppy ears
      { s: 'ball', w: 0.1, h: 0.1, d: 0.05, x: 0.13, y: 0.54, z: -0.8, c: '#141418' }, // eyes
      { s: 'box', w: 0.15, h: 0.42, d: 0.15, x: 0.18, y: -0.38, z: -0.34, c: 'p' }, // legs
      { s: 'box', w: 0.16, h: 0.42, d: 0.16, x: 0.18, y: -0.38, z: 0.5, c: 'p' }),
    { s: 'cyl', w: 0.5, h: 0.1, d: 0.42, y: 0.28, z: -0.36, rx: 0.5, c: '#d02828' }, // the collar
    { s: 'ball', w: 0.1, h: 0.1, d: 0.04, y: 0.12, z: -0.52, c: '#e8c040' }, // its tag
    { s: 'ball', w: 0.26, h: 0.12, d: 0.3, y: 0.3, z: 0.2, c: DOG_EAR }, // a patch on the back
    limb([0, 0.2, 0.62], [-0.2, 0.62, 0.86], 0.1, 'p'), // the tail, up and wagging
    limb([-0.2, 0.62, 0.86], [-0.3, 0.86, 0.72], 0.08, 'p'),
  ],
  motion: 'wobble',
});

/** A bird: a round body and head, an orange beak, wings spread wide with fingered tips, a fanned tail. */
const BIRD_BEAK = '#ff9a1f';
const birdWing: ModelPart[] = [
  { s: 'box', w: 0.64, h: 0.07, d: 0.44, x: 0.5, y: 0.2, z: 0.04, rz: 0.35, c: 'p' }, // the wing, raised outward
  ...[-0.15, 0.0, 0.15].map((dz): ModelPart => ({ s: 'box', w: 0.36, h: 0.05, d: 0.13, x: 0.92, y: 0.36, z: 0.04 + dz * 1.2, rz: 0.35, ry: -dz * 1.4, c: 's' })), // its long feathers
];
const bird = fitModel({
  parts: [
    { s: 'ball', w: 0.56, h: 0.52, d: 0.9, y: 0.0, z: 0.1, c: 'p' }, // the body
    { s: 'ball', w: 0.46, h: 0.4, d: 0.6, y: -0.08, z: -0.1, c: '#f2d27a' }, // the breast
    { s: 'ball', w: 0.44, h: 0.44, d: 0.44, y: 0.3, z: -0.46, c: 'p' }, // the head
    { s: 'cone', w: 0.16, h: 0.3, d: 0.14, y: 0.26, z: -0.78, rx: -H, c: BIRD_BEAK }, // the beak
    ...both({ s: 'ball', w: 0.1, h: 0.11, d: 0.06, x: 0.15, y: 0.38, z: -0.58, c: '#141418' }), // eyes
    ...both(...birdWing),
    ...[-0.4, 0, 0.4].map((ry): ModelPart => ({ s: 'box', w: 0.14, h: 0.04, d: 0.46, x: ry * 0.4, y: 0.08, z: 0.74, ry, rx: -0.25, c: 's' })), // tail fan
    ...both({ s: 'cyl', w: 0.04, h: 0.22, d: 0.04, x: 0.12, y: -0.36, z: 0.0, c: BIRD_BEAK }), // legs
  ],
  motion: 'flap',
});

/** A snake reared up to strike: coils on the ground, its body rising into a wide hood, a head with yellow eyes and a forked tongue. */
const SNAKE_BELLY = '#e8e090', SNAKE_MARK = '#24441a';
const snakeGun = fitModel({
  parts: [
    { s: 'ring', w: 1.0, h: 0.24, d: 0.9, y: -0.62, z: 0.12, c: 'p' }, // coils on the ground
    { s: 'ring', w: 0.7, h: 0.22, d: 0.64, y: -0.44, z: 0.12, c: 'p' },
    { s: 'ball', w: 0.2, h: 0.1, d: 0.2, x: 0.42, y: -0.52, z: 0.12, c: SNAKE_MARK }, // marks on the coils
    { s: 'ball', w: 0.2, h: 0.1, d: 0.2, x: -0.3, y: -0.52, z: 0.42, c: SNAKE_MARK },
    limb([0, -0.42, 0.14], [0.06, 0.06, 0.1], 0.22, 'p'), // the body, rising
    limb([0.06, 0.06, 0.1], [0, 0.46, -0.06], 0.2, 'p'),
    { s: 'ball', w: 0.74, h: 0.62, d: 0.16, y: 0.48, z: 0.0, c: 'p' }, // the hood
    { s: 'box', w: 0.2, h: 0.62, d: 0.05, y: 0.34, z: -0.08, c: SNAKE_BELLY }, // its pale scales
    ...both({ s: 'ball', w: 0.16, h: 0.2, d: 0.05, x: 0.22, y: 0.52, z: -0.08, c: SNAKE_MARK }), // marks on the hood
    { s: 'ball', w: 0.38, h: 0.26, d: 0.46, y: 0.8, z: -0.22, c: 'p' }, // the head
    ...both({ s: 'ball', w: 0.09, h: 0.09, d: 0.08, x: 0.13, y: 0.88, z: -0.38, c: '#f0e020', glow: true }, // eyes
      limb([0, 0.74, -0.56], [0.05, 0.72, -0.68], 0.02, '#d02020'), // the tongue's fork
      { s: 'cone', w: 0.04, h: 0.08, d: 0.04, x: 0.07, y: 0.68, z: -0.4, rx: Math.PI, c: '#f4f0e0' }), // fangs
    { s: 'box', w: 0.025, h: 0.025, d: 0.14, y: 0.74, z: -0.5, c: '#d02020' }, // the tongue
  ],
  motion: 'scurry',
});

/** A bee: a striped yellow and black body, a fuzzy dark middle, big dark eyes and antennae, four clear wings, a stinger. */
const BEE_BLACK = '#1a1a1a', WING = '#e6f6ff';
const bee = fitModel({
  parts: [
    { s: 'ball', w: 0.66, h: 0.6, d: 0.9, y: 0.0, z: 0.32, c: 'p' }, // the striped abdomen
    ...[0.12, 0.34, 0.56].map((z, i): ModelPart => ({ s: 'cyl', w: 0.68 - i * 0.08, h: 0.1, d: 0.62 - i * 0.08, z, rx: H, c: BEE_BLACK })),
    { s: 'cone', w: 0.12, h: 0.24, d: 0.12, z: 0.86, rx: H, c: BEE_BLACK }, // the stinger
    { s: 'ball', w: 0.48, h: 0.46, d: 0.42, y: 0.04, z: -0.24, c: '#3a2a14' }, // the fuzzy thorax
    { s: 'ball', w: 0.4, h: 0.38, d: 0.32, y: 0.04, z: -0.56, c: BEE_BLACK }, // the head
    ...both({ s: 'ball', w: 0.14, h: 0.2, d: 0.14, x: 0.16, y: 0.08, z: -0.64, c: '#2a2a3a' }, // eyes
      limb([0.06, 0.2, -0.64], [0.16, 0.5, -0.86], 0.03, BEE_BLACK), // antennae
      { s: 'ball', w: 0.07, h: 0.07, d: 0.07, x: 0.16, y: 0.5, z: -0.86, c: BEE_BLACK },
      { s: 'ball', w: 0.62, h: 0.04, d: 0.32, x: 0.34, y: 0.36, z: -0.12, rz: -0.45, ry: -0.3, c: WING }, // wings
      { s: 'ball', w: 0.44, h: 0.04, d: 0.24, x: 0.28, y: 0.3, z: 0.12, rz: -0.35, ry: 0.3, c: WING },
      limb([0.18, -0.16, -0.24], [0.34, -0.46, -0.3], 0.04, BEE_BLACK)), // legs
  ],
  motion: 'flap',
});

/** A fish, side on (head to the left): a deep body with white bands, a forked tail, a tall dorsal fin, side fins, a round eye, an open mouth. */
const FIN = '#ffb060';
const fish = fitModel({
  parts: [
    { s: 'ball', w: 1.25, h: 0.8, d: 0.42, c: 'p' }, // the body
    { s: 'ball', w: 0.9, h: 0.3, d: 0.36, x: 0.08, y: -0.2, c: '#ffd8a0' }, // the pale belly
    ...[0.22, -0.22].map((x): ModelPart => ({ s: 'cyl', w: 0.76, h: 0.1, d: 0.44, x, rz: H, c: '#ffffff' })), // bands
    { s: 'box', w: 0.5, h: 0.2, d: 0.05, x: -0.8, y: 0.2, rz: -0.75, c: FIN }, // the tail's fork
    { s: 'box', w: 0.5, h: 0.2, d: 0.05, x: -0.8, y: -0.2, rz: 0.75, c: FIN },
    { s: 'cone', w: 0.56, h: 0.34, d: 0.05, x: -0.05, y: 0.48, rz: 0.25, c: FIN }, // the dorsal fin
    { s: 'cone', w: 0.3, h: 0.2, d: 0.05, x: -0.1, y: -0.46, rz: Math.PI - 0.3, c: FIN }, // the belly fin
    ...[-1, 1].map((sz): ModelPart => ({ s: 'cone', w: 0.24, h: 0.26, d: 0.04, x: 0.18, y: -0.1, z: sz * 0.24, rz: 2.2, c: FIN })), // side fins
    ...[-1, 1].flatMap((sz): ModelPart[] => [{ s: 'ball', w: 0.17, h: 0.17, d: 0.08, x: 0.4, y: 0.1, z: sz * 0.16, c: '#ffffff' }, // eyes
      { s: 'ball', w: 0.09, h: 0.09, d: 0.05, x: 0.43, y: 0.1, z: sz * 0.2, c: '#101010' }]),
    { s: 'ring', w: 0.2, h: 0.06, d: 0.2, x: 0.62, y: -0.04, rz: H, c: '#d85040' }, // the open mouth
  ],
  motion: 'wobble',
});

/** A frog: a squat wide body, two bulging eyes on top, a wide mouth, big folded back legs and webbed feet, spots. */
const FROG_BELLY = '#e8f0a0', FROG_SPOT = '#2a6a1a';
const frog = fitModel({
  parts: [
    { s: 'ball', w: 0.92, h: 0.5, d: 0.96, y: 0.0, z: 0.06, c: 'p' }, // the body
    { s: 'ball', w: 0.8, h: 0.34, d: 0.6, y: -0.1, z: -0.2, c: FROG_BELLY }, // the pale throat
    { s: 'box', w: 0.7, h: 0.03, d: 0.04, y: -0.02, z: -0.46, c: '#1a3a10' }, // the wide mouth
    ...both({ s: 'ball', w: 0.3, h: 0.3, d: 0.3, x: 0.24, y: 0.28, z: -0.24, c: 'p' }, // eyes on top
      { s: 'ball', w: 0.2, h: 0.2, d: 0.12, x: 0.26, y: 0.32, z: -0.36, c: '#f0e070' },
      { s: 'box', w: 0.1, h: 0.05, d: 0.04, x: 0.26, y: 0.32, z: -0.42, c: '#101010' },
      { s: 'ball', w: 0.32, h: 0.34, d: 0.6, x: 0.46, y: -0.1, z: 0.36, c: 'p' }, // folded back legs
      { s: 'box', w: 0.26, h: 0.05, d: 0.36, x: 0.56, y: -0.28, z: 0.1, ry: 0.4, c: 'p' }, // webbed feet
      limb([0.24, -0.1, -0.24], [0.36, -0.3, -0.4], 0.07, 'p'), // front legs
      { s: 'ball', w: 0.14, h: 0.06, d: 0.1, x: 0.16, y: 0.24, z: 0.24, c: FROG_SPOT }), // spots
    { s: 'ball', w: 0.16, h: 0.06, d: 0.12, y: 0.25, z: 0.0, c: FROG_SPOT },
  ],
  motion: 'wobble',
});

/** The creatures a gun can be (typed alone: "spider", "angry cat", "a frog gun"), each with a hand-made model. */
export const CREATURE_GUNS: Readonly<Record<string, ShotModel>> = { spider, cat, dog, bird, snake: snakeGun, bee, fish, frog };
/** The creature each typed word names (the first match wins). */
const CREATURE_WORDS: readonly [string, RegExp][] = [
  ['spider', /^(?:spiders?|tarantulas?)$/], ['cat', /^(?:cats?|kittens?|kitty|kitties|kitty ?cats?)$/],
  ['dog', /^(?:dogs?|pupp(?:y|ies)|doggos?|doggies?|hounds?|pups?)$/], ['bird', /^(?:birds?|parrots?|sparrows?|pigeons?|crows?|robins?|songbirds?)$/],
  ['snake', /^(?:snakes?|serpents?|cobras?|pythons?|vipers?|rattlesnakes?)$/], ['bee', /^(?:bees?|bumblebees?|honeybees?|wasps?|hornets?)$/],
  ['fish', /^(?:fish(?:es)?|goldfish|piranhas?|clownfish)$/], ['frog', /^(?:frogs?|toads?)$/],
];
/** Words that may stand with the creature and still leave the gun the creature (role nouns, articles, what it is like). */
const CREATURE_ROLE = /^(?:gun|guns|launcher|blaster|shooter|pistol)$/;
const CREATURE_STOP = /^(?:that|which|shoots?|shooting|fires?|firing|throws?|launch(?:es|ing)?|spits?|of|with|made|and|or|plus|like|into|from|on|in|for|robot|robotic|mech|tank|drone|hot|corn|sea|star)$/;

/**
 * The creature a gun IS ("spider", "an angry cat", "frog gun"): what was typed is the creature, with only describing
 * words and a plain role noun round it, nothing it shoots, no weapon class. Undefined otherwise.
 */
export function creatureGunNoun(look: Partial<Pick<Look, 'name' | 'frame' | 'object' | 'hold'>>, e: Pick<Emitter, 'kind'>, typed: string | undefined): string | undefined {
  if (look.frame !== undefined || (look.hold !== undefined && look.hold !== 'gun')) return undefined;
  if (e.kind === 'melee' || e.kind === 'beam' || e.kind === 'stream' || e.kind === 'thrown') return undefined;
  const text = (typed ?? (look.name ?? '').replace(/\b(?:launcher|gun|blaster)\s*$/i, '')).toLowerCase();
  const ws = text.split(/[^a-z]+/).filter((w) => w && !/^(?:a|an|the|my|some|big|giant|huge|tiny|little|small|angry|mad|cute|evil|baby|fat|furry|hairy|scary|crazy|wild|fluffy|mean|happy|sad|fierce|creepy)$/.test(w));
  while (ws.length > 0 && CREATURE_ROLE.test(ws.at(-1)!)) ws.pop();
  const head = ws.at(-1);
  if (!head) return undefined;
  const hit = CREATURE_WORDS.find(([, re]) => re.test(head));
  if (!hit) return undefined;
  // Another noun-ish word before it that changes what it is ("hot dog", "sea snake", "robot spider", "cat fish") or a clause.
  if (ws.slice(0, -1).some((w) => CREATURE_STOP.test(w) || CREATURE_WORDS.some(([, re]) => re.test(w)))) return undefined;
  if (look.object !== undefined && look.object !== hit[0] && !hit[1].test(look.object)) return undefined;
  return hit[0];
}

/** "rubber chicken" in what was typed. */
const RUBBER_CHICKEN = /\brubber[\s-]*chick(?:en|ens)?\b/i;
/**
 * True when the gun IS a rubber chicken ("rubber chicken", "a red rubber chicken that squeaks"): typed as the gun,
 * not as what it shoots ("a gun that shoots rubber chickens", "rubber chicken launcher") nor under a weapon class.
 */
export function rubberChickenGun(look: Partial<Pick<Look, 'name' | 'frame' | 'object' | 'hold'>>, e: Pick<Emitter, 'kind'>, typed: string | undefined): boolean {
  if (look.object === 'rubber chicken') return true;
  if (look.frame !== undefined || (look.hold !== undefined && look.hold !== 'gun')) return false;
  if (e.kind === 'beam' || e.kind === 'stream' || e.kind === 'thrown') return false;
  const text = (typed ?? look.name ?? '').replace(AMMO_CLAUSE, ' ');
  const m = RUBBER_CHICKEN.exec(text);
  return !!m && !GUN_AFTER.test(text.slice(m.index + m[0].length));
}

/** The noun the gun in hand is drawn as when it is a thing: the creature it is (creatureGunNoun), a rubber chicken, else its object. */
export function gunObjectNoun(look: Partial<Pick<Look, 'name' | 'frame' | 'object' | 'hold'>>, e: Pick<Emitter, 'kind'>, typed: string | undefined): string | undefined {
  return creatureGunNoun(look, e, typed) ?? (rubberChickenGun(look, e, typed) ? 'rubber chicken' : undefined) ?? look.object;
}

/** The things a gun can be (interpret/frame.ts OBJECT_NOUNS, containers), each with a hand-made model. */
export const OBJECT_GUNS: Readonly<Record<string, ShotModel>> = {
  duck, vacuum, mirror, umbrella, guitar, 'hair dryer': hairDryer, teapot, trumpet, toaster, jar, bottle, flask: bottle, vial: bottle,
  fridge, refrigerator: fridge, freezer: fridge, piano, 'grand piano': piano, 'rubber chicken': rubberChicken,
  ...CREATURE_GUNS,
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

/**
 * An axe raised to chop: a haft rising forward from the hand, and at its top the head, its broad blade out to the
 * left facing the eye (flared at both corners, a bright edge), the poll behind (a pickaxe: a long point each side).
 */
function axe(pick: boolean): () => GunLayout {
  return () => {
    const a = 0.72, len = 0.33;
    const top = along(a, len);
    const flat: [number, number, number] = [a - H, 0, 0]; // lying along the haft, its face to the eye
    const parts: PartSpec[] = [...GRIP_WRAP(), haft(a, 0, len + 0.04, 0.015, 'primary'),
      part('box', [0.04, 0.06, 0.034], top, 'dark', flat)]; // the head's eye round the haft
    if (pick) {
      parts.push(part('cone', [0.016, 0.15, 0.016], [top[0] - 0.09, top[1] - 0.01, top[2]], 'metal', [0, 0, H + 0.2]));
      parts.push(part('cone', [0.016, 0.13, 0.016], [top[0] + 0.08, top[1] - 0.01, top[2]], 'metal', [0, 0, -H - 0.2]));
    } else {
      const bx = top[0] - 0.07;
      parts.push(part('box', [0.1, 0.07, 0.012], [bx, top[1], top[2]], 'metal', flat)); // the blade
      parts.push(part('box', [0.06, 0.05, 0.012], [bx - 0.04, top[1] + 0.03 * Math.sin(a), top[2] - 0.03 * Math.cos(a)], 'metal', [a - H, 0, -0.5])); // its flared corners
      parts.push(part('box', [0.06, 0.05, 0.012], [bx - 0.04, top[1] - 0.03 * Math.sin(a), top[2] + 0.03 * Math.cos(a)], 'metal', [a - H, 0, 0.5]));
      parts.push(part('box', [0.014, 0.13, 0.016], [bx - 0.072, top[1], top[2]], 'glow', flat)); // its bright edge
      parts.push(part('box', [0.035, 0.045, 0.03], [top[0] + 0.035, top[1], top[2]], 'dark', flat)); // the poll behind
    }
    return { parts, muzzle: [top[0] - 0.13, top[1], top[2]], scale: 1 };
  };
}

/** An open-ended wrench raised in the hand: a flat steel handle, a jaw open at its top end, a ring at the other. */
function wrench(): GunLayout {
  const a = 0.72, len = 0.3;
  const flat: [number, number, number] = [a - H, 0, 0];
  const top = along(a, len + 0.02);
  return {
    parts: [
      part('box', [0.026, 0.12, 0.016], [0, -0.06, 0.03], 'primary', [-0.25, 0, 0]), // the rubber grip
      part('box', [0.024, len, 0.012], along(a, len / 2), 'metal', flat), // the handle
      part('box', [0.04, 0.01, 0.014], along(a, len * 0.55), 'glow', flat), // a bright band
      part('box', [0.075, 0.04, 0.016], top, 'metal', flat), // the jaw's head
      part('box', [0.024, 0.055, 0.016], along(a, len + 0.055).map((v, i) => (i === 0 ? v - 0.026 : v)) as [number, number, number], 'metal', [a - H, 0, 0.18]), // its two prongs
      part('box', [0.024, 0.055, 0.016], along(a, len + 0.055).map((v, i) => (i === 0 ? v + 0.026 : v)) as [number, number, number], 'metal', [a - H, 0, -0.18]),
      part('ring', [0.024, 0.024, 0.024], [0, -0.13, 0.05], 'metal', [0, 0, 0]), // the ring end, below the hand
    ],
    muzzle: along(a, len + 0.09),
    scale: 1,
  };
}

/** A cordless drill: a pistol grip on a battery pack, a short fat motor body with vents, a big ridged chuck and a long spiral bit. */
function drill(): GunLayout {
  const parts: PartSpec[] = [
    part('box', [0.042, 0.1, 0.05], [0, -0.07, 0.05], 'primary', [-0.18, 0, 0]), // the grip
    part('box', [0.046, 0.06, 0.02], [0, -0.07, 0.072], 'dark', [-0.18, 0, 0]), // its rubber back
    part('box', [0.064, 0.042, 0.095], [0, -0.135, 0.06], 'dark'), // the battery pack
    part('box', [0.066, 0.006, 0.075], [0, -0.112, 0.06], 'glow'), // its charge light
    tube(0.038, 0.12, [0, 0.0, 0.02], 'primary'), // the motor body
    part('ball', [0.038, 0.038, 0.03], [0, 0.0, 0.08], 'dark'), // its rounded back cap
    ...[0, 1, 2].map((i) => part('box', [0.08, 0.006, 0.01], [0, 0.014 - i * 0.014, 0.05], 'dark')), // vents
    part('box', [0.08, 0.016, 0.03], [0, 0.03, -0.01], 'secondary'), // the speed switch on top
    part('box', [0.012, 0.024, 0.014], [0, -0.038, -0.01], 'dark'), // the trigger
    tube(0.033, 0.03, [0, 0.0, -0.055], 'dark'), // the clutch ring
    tube(0.028, 0.05, [0, 0.0, -0.095], 'dark'), // the chuck
    ...[0, 1, 2, 3, 4, 5].map((i) => { const t = (i / 6) * Math.PI * 2; return part('box', [0.008, 0.008, 0.048], [Math.cos(t) * 0.029, Math.sin(t) * 0.029, -0.095], 'metal'); }), // its ridges
    part('cone', [0.02, 0.025, 0.02], [0, 0.0, -0.13], 'metal', [-H, 0, 0]), // its nose
    tube(0.008, 0.19, [0, 0.0, -0.23], 'metal', 'slide'), // the bit
  ];
  for (let i = 0; i < 9; i++) parts.push(part('box', [0.024, 0.006, 0.008], [0, 0.0, -0.165 - i * 0.017], 'white', [0, 0, i * 0.7], 'slide')); // its spiral flutes
  // Turned a little across, so its side (the T of grip and body, the chuck and bit) shows past the hand.
  return turnLayout({ parts, muzzle: [0, 0.0, -0.33], scale: 1 }, [0.04, 0.42, 0], [0, -0.085, 0.05]);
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
  ['wrench', wrench, SWING_HOLD], ['drill', drill, { grip: [0, -0.085, 0.05], off: [-0.03, -0.11, 0.035], offPose: 'cup' }],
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
  ['drill', /\b(?:power[\s-]*|electric[\s-]*|cordless[\s-]*)?drills?\b(?![\s-]*(?:sergeants?|bits?|press))/i],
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
const WRENCH = /\b(?:wrench(?:es)?|spanners?)\b/i;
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
  // A creature typed as the gun ("spider", "an angry cat") is held as that creature, the barrel in its mouth.
  if (creatureGunNoun(look, e, playerTyped(look.name)) || rubberChickenGun(look, e, playerTyped(look.name))) return 'objectgun';
  // A thing with a hand-made model of its own (a guitar, a violin, a banjo) is drawn as that model, not by its kind,
  // swung or not (a banjo swung as a club is still a banjo).
  const ownModel = look.object !== undefined && (OBJECT_GUNS[look.object] !== undefined || (OWN_MODEL_THINGS.has(look.object) && objectGunModel(look.object) !== null));
  if (ownModel) return e.kind === 'melee' ? 'objectgun' : undefined;
  // A wrench swung in melee is a wrench in the hand (a gun that IS a wrench keeps its own model).
  if (e.kind === 'melee' && WRENCH.test(look.object ?? said)) return 'held-wrench';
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

// ------------------------------------------------------------------ "X made of Y": the look of what it is made of
// "a cactus made of knives", "a sword made of lightning", "a gun made of ice": the material colours the body, and one
// telling detail shows it (knives sticking out, a jagged glowing bolt for a blade, flames, ice crystals, spikes).

/** What a gun is made of, as it is drawn. */
export interface MadeOf {
  word: string;
  /** The body's colour. */
  color: string;
  /** It lights itself (lightning, fire, lava, crystal). */
  glow: boolean;
  /** Bare steel (knives, metal). */
  metal: boolean;
  detail?: 'blades' | 'bolt' | 'flames' | 'crystals' | 'spikes';
}

const MATERIALS: readonly [RegExp, Omit<MadeOf, 'word'>][] = [
  [/^(?:knives|knife|blades?|swords?|daggers?|razors?|razor blades?|scissors|machetes?)$/, { color: '#c8ced6', glow: false, metal: true, detail: 'blades' }],
  [/^(?:nails?|spikes?|needles?|thorns?|pins?|teeth|tooth|fangs?|claws?)$/, { color: '#b8bec6', glow: false, metal: true, detail: 'spikes' }],
  [/^(?:lightning|electricity|thunder|thunderbolts?|plasma|sparks?|static)$/, { color: '#9fd4ff', glow: true, metal: false, detail: 'bolt' }],
  [/^(?:fire|flames?|lava|magma|embers?|hellfire|the sun|sun|sunlight)$/, { color: '#ff6a1a', glow: true, metal: false, detail: 'flames' }],
  [/^(?:ice|frost|snow|icicles?|glaciers?)$/, { color: '#bfe8ff', glow: false, metal: false, detail: 'crystals' }],
  [/^(?:crystals?|diamonds?|glass|gems?|jewels?|quartz|rubies|ruby|emeralds?|sapphires?)$/, { color: '#cff4ff', glow: true, metal: false, detail: 'crystals' }],
  [/^(?:gold|golden|solid gold|pure gold)$/, { color: '#e8b830', glow: false, metal: true }],
  [/^(?:silver|steel|iron|metal|chrome|titanium|tin|aluminium|aluminum)$/, { color: '#c4cad2', glow: false, metal: true }],
  [/^(?:wood|timber|planks?|sticks?|bamboo)$/, { color: '#9a6a3a', glow: false, metal: false }],
  [/^(?:stone|rock|rocks|marble|granite|bricks?|concrete)$/, { color: '#8a8580', glow: false, metal: false }],
  [/^(?:bones?|skulls?|ivory)$/, { color: '#eee6d0', glow: false, metal: false, detail: 'spikes' }],
  [/^(?:chocolate|cocoa)$/, { color: '#5a341c', glow: false, metal: false }],
  [/^(?:candy|sugar|lollipops?|gummy bears?|sweets)$/, { color: '#ff7ac8', glow: false, metal: false }],
  [/^(?:water|bubbles?|jelly|jello)$/, { color: '#4aa0e8', glow: false, metal: false }],
  [/^(?:slime|goo|toxic waste|acid)$/, { color: '#7ad040', glow: true, metal: false }],
  [/^(?:shadows?|darkness|void|night)$/, { color: '#2a1a40', glow: false, metal: false }],
];

/** What the typed words say the gun is made of ("made of knives", "made out of pure lightning"), or undefined. */
export function madeOf(text: string | undefined): MadeOf | undefined {
  if (!text) return undefined;
  const m = /\b(?:made|built|forged|carved|crafted|formed|constructed|sculpted)\s+(?:entirely\s+|completely\s+|only\s+)?(?:out\s+)?(?:of|from)\s+((?:(?:a|an|the|pure|solid|nothing\s+but|many|lots\s+of|tiny|little|sharp)\s+)*)([a-z]+(?:\s+[a-z]+)?)/i.exec(text);
  if (!m) return undefined;
  const words = m[2]!.toLowerCase().split(/\s+/);
  for (const cand of [words.join(' '), words[0]!]) {
    const hit = MATERIALS.find(([re]) => re.test(cand));
    if (hit) return { word: cand, ...hit[1] };
  }
  return undefined;
}

/** A point rotated by Euler XYZ angles `r` (three's order: the matrix Rx·Ry·Rz). */
function rotXYZ(v: readonly [number, number, number], r: readonly [number, number, number]): [number, number, number] {
  let [x, y, z] = v;
  let c = Math.cos(r[2]), s = Math.sin(r[2]);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(r[1]); s = Math.sin(r[1]);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(r[0]); s = Math.sin(r[0]);
  [y, z] = [y * c - z * s, y * s + z * c];
  return [x, y, z];
}
/** A thin box `w` wide and `t` thick from `a` to `b` (its long side along z before the rotation). */
function strut(a: readonly [number, number, number], b: readonly [number, number, number], t: number, paint: PartPaint, w = t): PartSpec {
  const d: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  const ry = Math.asin(Math.max(-1, Math.min(1, d[0] / len)));
  const rx = Math.atan2(-d[1], d[2]);
  return part('box', [w, t, len], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], paint, [rx, ry, 0]);
}
/** A small deterministic sequence in [0, 1). */
const hashes = (n: number, seed: number): number[] => Array.from({ length: n }, (_, i) => { const v = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453; return v - Math.floor(v); });
const pt = (v: readonly [number, number, number]) => ({ x: v[0], y: v[1], z: v[2] });

/**
 * The detail parts that show what a drawn gun is made of: along its longest body part (a sword's blade, a barrel)
 * a jagged glowing bolt; or knives, spikes, flames or crystals sticking out along it.
 */
export function madeOfParts(parts: readonly PartSpec[], made: MadeOf): PartSpec[] {
  if (!made.detail) return [];
  const body = parts.filter((p) => (p.paint === 'primary' || p.paint === 'main') && p.role !== 'mod' && p.role !== 'object' && p.role !== 'loaded' && p.role !== 'crawl');
  if (body.length === 0) return [];
  const big = [...body].sort((a, b) => Math.max(...b.size) - Math.max(...a.size))[0]!;
  const out: PartSpec[] = [];
  // Along the longest part: its own long axis (a cylinder's y, a box's z).
  const along = big.shape === 'cyl' ? 1 : 2;
  const len = big.size[along];
  const axis = (k: number, side: number, up: number): [number, number, number] => {
    const local: [number, number, number] = along === 1 ? [side, k * len, up] : [side, up, k * len];
    const r = rotXYZ(local, big.rot);
    return [big.pos[0] + r[0], big.pos[1] + r[1], big.pos[2] + r[2]];
  };
  const thick = along === 1 ? big.size[0] : big.size[1];
  if (made.detail === 'bolt') {
    // A jagged bolt the length of it, zigzagging across, with two forks off it.
    const n = 7, amp = Math.max(0.03, thick * 1.15);
    const pts = Array.from({ length: n + 1 }, (_, i) => axis(-0.5 + (i / n) * 1.04, 0, i === 0 || i === n ? 0 : (i % 2 ? amp : -amp)));
    for (let i = 0; i < n; i++) out.push(strut(pts[i]!, pts[i + 1]!, 0.02, 'fx-shock', 0.024));
    for (const i of [2, 5]) {
      const q = axis(-0.5 + ((i + 0.8) / n) * 1.04, 0.012, (i % 2 ? 1 : -1) * amp * 2.4);
      out.push(strut(pts[i]!, q, 0.009, 'fx-shock', 0.012));
    }
    return out;
  }
  const n = made.detail === 'flames' ? 5 : 8;
  const r = hashes(n * 3, made.word.length);
  const reach = (along === 1 ? big.size[0] : Math.max(big.size[0], big.size[1])) * 0.5;
  for (let i = 0; i < n; i++) {
    const k = -0.42 + (i / (n - 1)) * 0.84;
    const side = i % 2 ? 1 : -1;
    const a = (r[i * 3]! - 0.5) * 1.2 + (side > 0 ? 0.6 : Math.PI - 0.6); // out to either side and up
    const base = axis(k, Math.cos(a) * reach, Math.abs(Math.sin(a)) * reach);
    const dir: [number, number, number] = [Math.cos(a) * 0.7, Math.abs(Math.sin(a)) + 0.25, (r[i * 3 + 1]! - 0.5) * 0.6];
    const dl = Math.hypot(...dir);
    const tipAt = (l: number): [number, number, number] => [base[0] + (dir[0] / dl) * l, base[1] + (dir[1] / dl) * l, base[2] + (dir[2] / dl) * l];
    if (made.detail === 'blades') {
      out.push(strut(base, tipAt(0.018), 0.012, 'dark', 0.014)); // the knife's handle, sunk in
      out.push(strut(tipAt(0.016), tipAt(0.07), 0.016, 'metal', 0.004)); // its blade
    } else if (made.detail === 'spikes') {
      out.push(strut(base, tipAt(0.04), 0.008, 'metal', 0.008));
    } else if (made.detail === 'crystals') {
      out.push(strut(base, tipAt(0.05), 0.014, 'fx-frost', 0.014));
    } else {
      out.push(part('cone', [0.016, 0.05, 0.016], [base[0], base[1] + 0.025, base[2]], 'fx-fire'));
    }
  }
  return out;
}

/**
 * A thing's model dressed in what it is made of: knives sticking out of it, spikes, ice crystals, flames on top,
 * or glowing bolts round it (model space, so it fits wherever the model is drawn).
 */
const dressed = new WeakMap<ShotModel, Map<string, ShotModel>>();
export function madeOfModel(m: ShotModel, made: MadeOf): ShotModel {
  if (!made.detail) return m;
  let memo = dressed.get(m);
  if (!memo) { memo = new Map(); dressed.set(m, memo); }
  const key = made.word;
  const hit = memo.get(key);
  if (hit) return hit;
  // The surface: the biggest parts, out from their centres.
  const big = [...m.parts].filter((p) => !p.glow).sort((a, b) => b.w * b.h * b.d - a.w * a.h * a.d).slice(0, 4);
  if (big.length === 0) return m;
  const add: ModelPart[] = [];
  const r = hashes(60, made.word.length + m.parts.length);
  const n = made.detail === 'bolt' ? 4 : made.detail === 'flames' ? 6 : 12;
  for (let i = 0; i < n; i++) {
    const p = big[i % big.length]!;
    const u = r[i * 3]! * Math.PI * 2, v = (r[i * 3 + 1]! - 0.5) * 1.4;
    // A point on the part's ellipsoid, and the way out from it.
    const dir: [number, number, number] = [Math.cos(u) * Math.cos(v), Math.sin(v) + 0.15, Math.sin(u) * Math.cos(v)];
    const dl = Math.hypot(...dir);
    const nd: [number, number, number] = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
    const at = (l: number): [number, number, number] => [(p.x ?? 0) + nd[0] * (p.w / 2 * 0.85 + l), (p.y ?? 0) + nd[1] * (p.h / 2 * 0.85 + l), (p.z ?? 0) + nd[2] * (p.d / 2 * 0.85 + l)];
    const turn = { rx: Math.atan2(nd[2], nd[1]), rz: -Math.asin(Math.max(-1, Math.min(1, nd[0]))) };
    if (made.detail === 'blades') {
      add.push(limb(at(-0.06), at(0.14), 0.1, '#2a2a30')); // the handle, sunk in
      add.push({ ...limb(at(0.14), at(0.62), 0.14, '#eef2f6'), d: 0.03 }); // the blade, flat
    } else if (made.detail === 'spikes') {
      add.push({ s: 'cone', w: 0.08, h: 0.3, d: 0.08, ...pt(at(0.12)), ...turn, c: '#d8dce2' });
    } else if (made.detail === 'crystals') {
      add.push({ s: 'gem', w: 0.12, h: 0.32, d: 0.12, ...pt(at(0.1)), ...turn, c: '#bff0ff', glow: true });
    } else if (made.detail === 'flames') {
      const top = at(0.05);
      add.push({ s: 'cone', w: 0.2, h: 0.4, d: 0.2, x: top[0], y: Math.max(top[1], (p.y ?? 0) + p.h / 2) + 0.15, z: top[2], c: '#ffb020', glow: true });
    } else {
      // A bolt: a zigzag out from the surface.
      let a = at(0.0);
      for (let j = 0; j < 4; j++) {
        const b: [number, number, number] = [a[0] + nd[0] * 0.14 + (j % 2 ? 0.08 : -0.08) * nd[2], a[1] + nd[1] * 0.14 + 0.04, a[2] + nd[2] * 0.14 - (j % 2 ? 0.08 : -0.08) * nd[0]];
        add.push(limb(a, b, 0.05, '#fff6a0', true));
        a = b;
      }
    }
  }
  const out = { ...m, parts: [...m.parts, ...add] };
  memo.set(key, out);
  return out;
}

/** `a` mixed toward `b` by `k` ('#rrggbb'). */
export function mixHex(a: string, b: string, k: number): string {
  const p = (h: string, i: number) => parseInt(h.replace('#', '').padEnd(6, '0').slice(i, i + 2), 16) || 0;
  return '#' + [0, 2, 4].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0')).join('');
}

// ------------------------------------------------------------------ the mark of what a named gun fires
// "pizza cannon", "a banana launcher": a named weapon keeps its own silhouette, so the thing it fires is shown on it,
// a badge of the thing tilted up to the eye on top of the body near the hand.

const MARKED_FAMILIES: ReadonlySet<string> = new Set(['launcher', 'rifle', 'pistol', 'smg', 'shotgun', 'sniper', 'heavy', 'minigun', 'pump', 'double', 'revolver', 'bolt', 'rail', 'crossbow', 'flamer']);
const MARK_WORDS = /\b(?:cannons?|launchers?|blasters?|bazookas?|mortars?|guns?|shooters?)\b/i;

/** Where the mark of the thing a named gun fires sits (a model, its place, turn and size), or undefined. */
export function thingMark(parts: readonly PartSpec[], family: string, named: boolean, typed: string | undefined, thing: string | undefined):
  { model: ShotModel; pos: [number, number, number]; rot: [number, number, number]; size: number } | undefined {
  if (!named || !thing || !typed || !MARKED_FAMILIES.has(family) || !MARK_WORDS.test(typed)) return undefined;
  if (!new RegExp(`\\b${thing.split(/\s+/).at(-1)!.replace(/[^a-z]/gi, '')}`, 'i').test(typed)) return undefined;
  const model = objectGunModel(thing);
  if (!model) return undefined;
  // On the body's biggest part (a launcher's tube, a rifle's receiver): on top of it, toward the hand.
  const vol = (p: PartSpec) => p.size[0] * p.size[1] * p.size[2] * (p.shape === 'cyl' ? 3 : 1);
  const body = parts.filter((p) => !p.role && (p.paint === 'primary' || p.paint === 'main' || p.paint === 'secondary' || p.paint === 'accent') && p.pos[1] > -0.03)
    .sort((a, b) => vol(b) - vol(a))[0];
  if (!body) return undefined;
  const lying = body.shape === 'cyl' && Math.abs(Math.abs(body.rot[0]) - H) < 0.4;
  const top = body.pos[1] + (body.shape === 'cyl' ? body.size[0] : body.size[1] / 2);
  const half = lying ? body.size[1] / 2 : body.size[2] / 2;
  const size = 0.06;
  return { model, pos: [body.pos[0], top + size * 0.55, body.pos[2] + half * 0.35], rot: [0.85, 0, 0], size };
}
