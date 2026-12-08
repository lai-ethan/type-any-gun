// The gun in first-person view: built from boxes, cylinders, rings and balls by
// `look.body` and the emitter (gunparts.ts), coloured by `look.primary` and
// `look.secondary`, and moved by springs plus authored keyframe clips
// (viewanim.ts, curve.ts), per animation style (pistol, auto, pump, charge, beam,
// throw, sniper: from the emitter's kind, rate and kick):
//   - recoil: z push and pitch up on every `fire`, scaled by the emitter's kick,
//     felt by `look.recoil` (snap 320/22, heavy 140/14 with a roll, float 60/6
//     drifting up, none: no kick at all) and tuned per style (a pistol snaps, a
//     pump gun shoves tight then racks, a sniper kicks hard, settles slowly and
//     works its bolt, an automatic chatters with a climbing muzzle that recovers,
//     a beam hums and shimmers with heat, a charge gun winds up shaking and slams
//     on release, a thrown gun winds back and throws);
//   - sway from the yaw rate, bob from the move speed;
//   - a reload clip timed to the reload's seconds, with mag-out, mag-in and rack
//     beats (shells and a pump for a shotgun, a vent for a beam, a fresh one
//     fetched from below for a thrown gun);
//   - an equip raise whenever a gun is built;
//   - slide parts snap back on every shot (and with each pump or bolt) and the glow parts flare;
//   - a landing dip, an airborne lag, a dash lean, a sprint pose and a low canted
//     slide pose (setMotion, from the player's motion; the eye's own bob and dip are main.ts's);
//   - a charge shake and glow that grow while a charge gun is held (setCharge);
//   - blocky arms (gunparts.ts armLayout): a gloved grip hand and sleeved forearm on
//     the grip, and an off hand on the foregrip or pump that rides the pump and bolt
//     and reaches down to the magazine through a reload (a thrown gun leaves the grip hand);
//   - desperation (setDesperation): the gun runs hot as health goes, its glow parts
//     pulsing faster, a red heat aura at the muzzle, a tremor, and its shot
//     clips played faster with the fire rate it gains.
// `assemble(s)` plays while a gun is being built: the current parts burst into
// an exploded view and drift back together over `s` seconds; `build` then throws
// those parts out and flies the new gun's parts in from off-screen.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Emitter, Look, Recipe } from '../../recipe/schema';
import type { SimEvent } from '../../sim/types';
import { armLayout, familyDef, gunLayout, type PartSpec } from './gunparts';
import { gunTheme, themeLayout, typedOf, viewSignature, type Finish, type GunTheme } from './guntheme';
import { buildPayloadModel } from './payloadmodel';
import { gunFamily, isHeldThing, setShownCompanion, type GunFamily } from './gunfamily';
import { HELD_PAYLOAD } from './holdfamilies';
import { GuardPlate } from './guardplate';
import { GUARD_REARM_S } from '../../sim/guard';
import { recipeModel } from './conceptlook';
import { typedObject } from './objectmodels';
import { creatureGunNoun, gunObjectNoun, rubberChickenGun, madeOf, madeOfModel, madeOfParts, mixHex, objectGunModel, paintModel, thingMark } from './gunframes';
import { buildTrapModel, trapKindOf } from './traps3d';
import { modelGeometries } from './shotmesh';
import type { ShotModel } from './shotmodels';
import { accentOf, gunMaterialColors } from './gunmats';
import { VIEW_ANCHOR, VIEW_FOV, VIEW_SCALE, VIEW_TURN } from './viewbounds';
import { colorOf, type GunDrawer } from './scene';
import { Spring } from './spring';
import { ClipPlayer } from './curve';
import { CamFeel } from './camfeel';
import {
  STYLE_TUNE, climbAfterShot, climbRecover, EMPTY_CLICK, EQUIP, familyStyle, fireClip, fireClipSeconds, INSPECT, INSPECT_AFTER_S, meleeClip, movePose,
  reloadBeatTimes, reloadClip, type AnimStyle, type Channel, type ReloadBeats, type StyleTune,
} from './viewanim';

export { Spring } from './spring';

/** At most this many TUNE-UP rings show on the gun. */
export const TUNE_RINGS = 3;
const TUNE_RING_GEO = new THREE.TorusGeometry(0.028, 0.006, 6, 18);
/** Where the gun's grip sits in camera space, how it is turned and its size (viewbounds.ts, which checks the fit). */
const ANCHOR = new THREE.Vector3(...VIEW_ANCHOR);
const ANCHOR_TURN = new THREE.Euler(...VIEW_TURN);
const ANCHOR_SCALE = VIEW_SCALE;
/** Most of the screen (0..1) the gun's estimated cover may take (estimateCover errs high; measured pixels stay under 0.22). */
export const VIEW_COVER_CAP = 0.17;
/** Aiming down sights: the grip's camera-space spot (centred, a touch low) and how fast the pose eases in (1/s). */
/** The central region the gun is kept out of: ±this in normalised device coordinates (measure.ts CENTRE_BOX, the middle 40%). */
export const VIEW_CENTRE_NDC = 0.4;
/** Most of that central region the gun's estimated cover may take (the estimate errs high, by part boxes). */
export const VIEW_CENTRE_CAP = 0.2;
/**
 * The gun fades to this opacity while something the player could aim at sits behind it on screen (setBehind): a big
 * held thing never hides an enemy or the boss. Eased in and out at GUN_FADE_RATE (1/s).
 */
export const GUN_BEHIND_OPACITY = 0.55;
const GUN_FADE_RATE = 8;
/** The crosshair's own square (± NDC) is kept clear of the gun outside aiming down sights: a gun reaching it shrinks. */
export const VIEW_CROSS_NDC = 0.12;
/** The crosshair rule shrinks a gun no further than this (its fit): past it the fade (setBehind) does the rest. */
export const VIEW_CROSS_MIN_FIT = 0.45;
const ADS_ANCHOR: readonly [number, number, number] = [0.02, -0.12, -0.36];
const ADS_RATE = 12;

const HULL_IDX: number[] = [];
const HULL: number[] = [];
/** The area of the convex hull of `pts` (x, y), by monotone chain (no allocation after the first call). */
export function hullArea(pts: readonly { x: number; y: number }[]): number {
  const idx = HULL_IDX, h = HULL;
  idx.length = 0;
  for (let i = 0; i < pts.length; i++) idx.push(i);
  idx.sort((a, b) => pts[a]!.x - pts[b]!.x || pts[a]!.y - pts[b]!.y);
  const cross = (o: number, a: number, b: number) =>
    (pts[a]!.x - pts[o]!.x) * (pts[b]!.y - pts[o]!.y) - (pts[a]!.y - pts[o]!.y) * (pts[b]!.x - pts[o]!.x);
  h.length = 0;
  // Lower hull, then upper, in one array.
  for (const i of idx) { while (h.length >= 2 && cross(h[h.length - 2]!, h[h.length - 1]!, i) <= 0) h.pop(); h.push(i); }
  const lowerLen = h.length + 1;
  for (let k = idx.length - 2; k >= 0; k--) { const i = idx[k]!; while (h.length >= lowerLen && cross(h[h.length - 2]!, h[h.length - 1]!, i) <= 0) h.pop(); h.push(i); }
  h.pop();
  let a = 0;
  for (let i = 0; i < h.length; i++) { const p = pts[h[i]!]!, q = pts[h[(i + 1) % h.length]!]!; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}
/** How much of an "invisible" gun (look.faint) shows: a faint outline. */
export const FAINT_OPACITY = 0.16;
/** How strongly a glowing gun's (look.glow) parts light themselves. */
export const GLOW_LOOK_INTENSITY = 0.7;

/**
 * How much bigger the gun in view is drawn for look.scale (0.4-3, "make it huge"): the square root, held to
 * 0.75-1.45, so a huge gun is plainly bigger and a tiny one plainly smaller while both stay inside the frame.
 */
export function gunViewScale(scale: number | undefined): number {
  const s = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
  return Math.min(1.45, Math.max(0.75, Math.sqrt(s)));
}
/** Arm paints: glove, cuff, sleeve (the same for every gun). */
const ARM_PAINT: Record<PartSpec['paint'], number> = {
  dark: 0x1c1f24, secondary: 0x4a5462, primary: 0x323944, glow: 0x55606e, metal: 0x6a717c, white: 0xf2efe4,
  main: 0x323944, accent: 0x4a5462, detail: 0x6a717c, black: 0x111114, bread: 0xd8a050,
  'fx-fire': 0x55606e, 'fx-frost': 0x55606e, 'fx-toxic': 0x55606e, 'fx-shock': 0x55606e, 'fx-blast': 0x55606e, 'fx-arcane': 0x55606e,
};
/** The element cells' colours (gunparts.ts modParts). */
const FX_COLOR: Readonly<Record<string, number>> = {
  'fx-fire': 0xff6a1e, 'fx-frost': 0x6ad8ff, 'fx-toxic': 0x7cff4a, 'fx-shock': 0xffe84a, 'fx-blast': 0xff3a3a, 'fx-arcane': 0xc46aff,
};
/** How each finish takes light: roughness, metalness, and an emissive share of the colour. */
const FINISH_MAT: Record<Finish, { rough: number; metal: number; glow: number }> = {
  metal: { rough: 0.35, metal: 0.3, glow: 0.06 }, matte: { rough: 0.9, metal: 0, glow: 0 }, gloss: { rough: 0.35, metal: 0, glow: 0 },
  wet: { rough: 0.12, metal: 0.05, glow: 0.04 }, glass: { rough: 0.08, metal: 0.1, glow: 0.12 }, glow: { rough: 0.6, metal: 0, glow: 0.45 },
  fuzzy: { rough: 1, metal: 0, glow: 0 },
};
/**
 * What the gun reads of the player's movement (a subset of player.ts PlayerMotion).
 * `bobPhase` (player.ts: π per footstep) ties the gun's bob to the feet.
 */
export interface GunMotion { landImpulse: number; dashT: number; crouch: number; bobSide: number; sliding?: boolean; bobPhase?: number }
/** Walking speed (player.ts PLAYER.speed): past it on the ground the gun takes its sprint pose. */
const WALK_SPEED = 8.5;

/**
 * Recoil feel: spring stiffness and damping, and the impulse per unit of kick
 * (back and lift in m/s, pitch and roll in rad/s). Peaks come out near 4 cm and
 * 7° for the starter's snap at kick 0.3, 15 cm and 17° for a heavy gun at kick 1.
 */
const FEEL: Record<Look['recoil'], { k: number; c: number; back: number; pitch: number; roll: number; lift: number }> = {
  snap: { k: 320, c: 22, back: 2.3, pitch: 7, roll: 0, lift: 0 },
  heavy: { k: 140, c: 14, back: 2.6, pitch: 5, roll: 2.5, lift: -0.6 },
  float: { k: 60, c: 6, back: 0.8, pitch: 2, roll: 1, lift: 1.2 },
  none: { k: 320, c: 22, back: 0, pitch: 0, roll: 0, lift: 0 },
};

/** Fly-in: each part's progress springs 0 → 1, a little overshoot. */
const PART_K = 260;
const PART_C = 18.5;
/** Seconds over which the parts start flying in, first to last. */
const FLY_IN_STAGGER_S = 0.18;
/** Old parts thrown out by `build` are removed after this long. */
const THROW_S = 0.4;

// Shared geometry: unit shapes, scaled per part. Never disposed.
const GEO: Record<PartSpec['shape'], THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
  ring: new THREE.TorusGeometry(1, 0.16, 4, 12),
  ball: new THREE.IcosahedronGeometry(1, 0),
  cone: new THREE.ConeGeometry(1, 1, 6),
  blob: new THREE.IcosahedronGeometry(1, 1),
};
const DARK = 0x2a2d34;

interface Part {
  mesh: THREE.Object3D;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  awayPos: THREE.Vector3;
  awayQuat: THREE.Quaternion;
  /** 0 = away, 1 = at rest. */
  p: Spring;
  /** Seconds before `p` starts moving. */
  delay: number;
  spin: number;
  spinAngle: number;
  /** Rings spin about z; everything else about y. */
  spinAxis: THREE.Vector3;
  /** Per-part phase for the hover wobble while assembling. */
  phase: number;
  role: PartSpec['role'];
  /** Rest scale (the theme roles scale from it). */
  baseScale: THREE.Vector3;
  /** A part a pick just added (modParts): it snaps on with a flash once the gun is together. */
  fresh?: boolean;
}

/** A new pick part's snap-on: it lands this long after the rebuild, pops to this scale and settles over MOD_SNAP_S. */
export const MOD_SNAP_AT_S = 0.55;
export const MOD_SNAP_S = 0.5;
export const MOD_SNAP_POP = 1.9;
const SPARK_GEO = new THREE.IcosahedronGeometry(1, 0);

/** A trap held in the hand: its world model (about 1 m across) at this scale, here in gun space, tilted to show its top. */
export const HELD_TRAP_SCALE = 0.13;
const HELD_TRAP_AT: readonly [number, number, number] = [0, 0.03, -0.07];
/** The size a held payload is drawn at, m (models fit the unit sphere). */
export const HELD_SIZE = 0.06;
/** The paints a rainbow gun spreads its hues over. */
const BODY_PAINTS = new Set<PartSpec['paint']>(['primary', 'secondary', 'main', 'accent', 'dark']);
const heldGeo = new WeakMap<ShotModel, THREE.BufferGeometry>();
let heldMat: THREE.MeshLambertMaterial | null = null;
/** A payload model as one mesh for the hand (lit and glow parts together; geometry cached per model). */
function heldMesh(m: ShotModel): THREE.Mesh {
  let g = heldGeo.get(m);
  if (!g) {
    const { lit, glow } = modelGeometries(m);
    g = lit && glow ? mergeGeometries([lit, glow]) ?? lit : lit ?? glow ?? new THREE.SphereGeometry(1, 8, 6);
    heldGeo.set(m, g);
  }
  heldMat ??= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x111111 });
  const mesh = new THREE.Mesh(g, heldMat);
  mesh.scale.setScalar(HELD_SIZE);
  return mesh;
}

/** True when a model stands taller than it is long (a lava lamp, a cactus in its pot). */
function tallModel(m: ShotModel): boolean {
  let y = 0, z = 0;
  for (const p of m.parts) { y = Math.max(y, Math.abs(p.y ?? 0) + p.h / 2); z = Math.max(z, Math.abs(p.z ?? 0) + p.d / 2); }
  return y > z;
}

/** The lowest point of a model's parts (model units, ≤ 0). */
export function modelFloor(m: ShotModel): number {
  let y = 0;
  for (const p of m.parts) y = Math.min(y, (p.y ?? 0) - p.h / 2);
  return y;
}

/** The scale that fits a typed tool's model (radius 1) to its body box: its longest reach to the box's longest side. */
export function objectScale(m: ShotModel, size: readonly [number, number, number]): number {
  let x = 0, y = 0, z = 0;
  for (const p of m.parts) {
    x = Math.max(x, Math.abs(p.x ?? 0) + p.w / 2);
    y = Math.max(y, Math.abs(p.y ?? 0) + p.h / 2);
    z = Math.max(z, Math.abs(p.z ?? 0) + p.d / 2);
  }
  // Long things (a stapler, a trombone) span the box's length; tall ones (a lava lamp, a cactus) its height, a little taller.
  const k = z >= y ? size[2] / 2 / Math.max(0.3, z) : (size[1] * 1.25) / 2 / Math.max(0.3, y);
  return Math.min(k, (size[2] * 0.75) / Math.max(0.3, x));
}

interface Thrown { mesh: THREE.Object3D; vel: THREE.Vector3; axis: THREE.Vector3; rate: number; left: number }

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** `x` clamped to ±`a`. */
function clampAbs(x: number, a: number): number {
  return Math.max(-a, Math.min(a, x));
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/**
 * What the view would show for a recipe (guntheme.viewSignature over the themed layout): main.ts
 * rebuilds the gun whenever it changes, so an edit's new name, payload, colours or family always
 * reaches the hand.
 */
/** A bite's jaw closure (0 open, 1 shut) at `t` s after the bite: shut in 0.06 s, held, open by 0.24 s. */
export function biteClip(t: number): number {
  if (t < 0 || t >= 0.24) return 0;
  if (t < 0.06) return t / 0.06;
  if (t < 0.1) return 1;
  const k = (t - 0.1) / 0.14;
  return 1 - k * k * (3 - 2 * k);
}

/** A kick's (or punch's) reach forward, lift and toe-up pitch at `t` s: a short wind-up back, out by 0.12 s, home by 0.38 s. */
export function kickClip(t: number): [number, number, number] {
  if (t < 0 || t >= 0.38) return [0, 0, 0];
  if (t < 0.04) { const k = t / 0.04; return [-0.03 * k, -0.01 * k, -0.1 * k]; }
  if (t < 0.12) { const k = (t - 0.04) / 0.08; const e = 1 - (1 - k) * (1 - k); return [-0.03 + 0.2 * e, -0.01 + 0.07 * e, -0.1 + 0.45 * e]; }
  const k = (t - 0.12) / 0.26; const e = k * k * (3 - 2 * k);
  return [0.17 * (1 - e), 0.06 * (1 - e), 0.35 * (1 - e)];
}

/** A headbutt's forward and vertical move at `t` s: rears up and back for 0.1 s, slams forward and down by 0.18 s, recovers by 0.45 s. */
export function buttClip(t: number): [number, number] {
  if (t < 0 || t >= 0.45) return [0, 0];
  if (t < 0.1) { const k = t / 0.1; return [-0.04 * k, 0.03 * k]; }
  if (t < 0.18) { const k = (t - 0.1) / 0.08; return [-0.04 + 0.16 * k, 0.03 - 0.09 * k]; }
  const k = (t - 0.18) / 0.27; const e = k * k * (3 - 2 * k);
  return [0.12 * (1 - e), -0.06 * (1 - e)];
}

export function viewKey(r: Pick<Recipe, 'look' | 'emitter' | 'rules'> & Partial<Pick<Recipe, 'projectile'>>): string {
  const family = gunFamily(r.look, r.emitter, r);
  const theme = gunTheme(r);
  const layout = themeLayout(gunLayout(r.look, r.emitter, r, family), family, familyDef(family).hold.grip, theme);
  return `${viewSignature(family, theme, layout)}|${typedOf(r) ?? ''}|${r.look.primary}|${r.look.secondary}|${r.look.recoil}|${r.emitter.kind}|${r.emitter.rate}|${r.look.glow ?? 0}|${r.look.faint ?? 0}|${r.look.scale ?? 1}|${r.look.paint ?? 0}|${r.look.object ?? ''}`;
}

export class GunView implements GunDrawer {
  /** Muzzle point, a child of the moving gun; Fx hangs the flash and light here. */
  readonly muzzle = new THREE.Object3D();
  private readonly anchor = new THREE.Group();
  /** The whole held gun (debug.measure; the twin is marked measure 'gun' itself). */
  get root(): THREE.Object3D { return this.anchor; }
  /** Shows or hides the whole held gun (debug.view's parked camera hides it). */
  setVisible(on: boolean): void { this.anchor.visible = on; }
  private readonly rig = new THREE.Group();
  /**
   * A second gun in the other hand (Emitter.hands 2: "two pistols", "akimbo", "3 shotguns"): the gun and its
   * grip hand mirrored to the left of the view, following the right gun's every move each frame.
   */
  private readonly twinAnchor = new THREE.Group();
  private readonly twinRig = new THREE.Group();
  private twinPairs: { src: THREE.Object3D; dst: THREE.Object3D }[] = [];
  private parts: Part[] = [];
  private thrown: Thrown[] = [];
  /** Materials of thrown-out builds, disposed once their parts are gone. */
  private oldMaterials: { mats: THREE.Material[]; left: number }[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  /** Materials that light themselves (a gun made of lightning or fire): their own emissive, kept under the desperation pulse. */
  private selfLit = new Map<THREE.MeshStandardMaterial, THREE.Color>();
  /** An invisible gun's (look.faint) see-through copies of unlit materials, disposed with the gun. */
  private faintMats: THREE.Material[] = [];
  private glow: THREE.MeshStandardMaterial | null = null;
  private readonly chargeOrb: THREE.Mesh;
  private readonly chargeMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  /** Desperation heat aura at the muzzle. */
  private readonly despOrb: THREE.Mesh;
  private readonly despMat = new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  /** TUNE-UP rings: one gold band round the muzzle for each tune-up bought (setTunes), at most TUNE_RINGS. */
  private readonly tuneRings: THREE.Mesh[] = [];
  /** Desperation: 0..1 missing health (0 for a gun without it), and the fire-rate multiplier it gives. */
  private despLevel = 0;
  private despRate = 1;

  private feel = FEEL.snap;
  /** The theme the gun in hand was built with, and its view signature (guntheme.ts). */
  theme: GunTheme | null = null;
  signature = '';
  /** Seconds since the last shot left the muzzle (the loaded payload slides back in). */
  private sinceFire = 10;
  /** The weapon family on screen (gunfamily.ts). */
  family: GunFamily = 'pistol';
  /** Inspect (after a while idle) and dry-fire clicks; `inspectW` eases the inspect out when interrupted. */
  private readonly miscAnim = new ClipPlayer<Channel>();
  private inspectW = 1;
  private inspectFading = false;
  private idleS = 0;
  private stepPhase: number | null = null;
  private lastStepPhase = 0;
  private armGlow: THREE.MeshStandardMaterial | null = null;
  private offHidden = false;
  private kickScale = 0.3;
  private style: AnimStyle = 'pistol';
  private tune: StyleTune = STYLE_TUNE.pistol;
  private rate = 4;
  // Recoil springs (feel- and style-dependent).
  private readonly back = new Spring(320, 22);
  private readonly pitch = new Spring(320, 22);
  private readonly roll = new Spring(320, 22);
  private readonly lift = new Spring(320, 22);
  private readonly kickYaw = new Spring(320, 22);
  // Authored clips: one per shot (pump, bolt, throw, slam), the reload, the equip raise.
  private readonly fireAnim = new ClipPlayer<Channel>();
  private readonly reloadAnim = new ClipPlayer<Channel>();
  private readonly equipAnim = new ClipPlayer<Channel>();
  private beats: ReloadBeats = { out: 0, in: 0, rack: 0 };
  /** Reload beats already played (bit 1 out, 2 in, 4 rack). */
  private beatsDone = 0;
  /** An automatic's muzzle climb (rad), and seconds since the last shot. */
  private climb = 0;
  private sinceShot = 10;
  /** A beam's heat 0..1: builds while it fires, cools after. */
  private heat = 0;
  /** Sprint and slide pose, eased. */
  private readonly sprintPose = new Spring(80, 16);
  private readonly slidePose = new Spring(110, 18);
  private sliding = false;
  private airborne = false;
  // Sway, bob, reload and shake springs (fixed feel).
  private readonly swayX = new Spring(90, 13);
  private readonly swayYaw = new Spring(90, 13);
  private readonly swayRoll = new Spring(90, 13);
  private readonly bobY = new Spring(160, 18);
  private readonly dip = new Spring(120, 16);
  /** A held shield's re-arm (sim.shieldRearmS > 0): 1 lowered and dimmed, 0 up and ready. */
  private readonly rearm = new Spring(60, 14);
  private readonly twist = new Spring(120, 16);
  private readonly shakeX = new Spring(700, 12);
  private readonly shakeY = new Spring(700, 12);
  private readonly slide = new Spring(900, 30);
  private readonly mag = new Spring(260, 26);
  private readonly land = new Spring(180, 14);
  private readonly air = new Spring(60, 12);
  private readonly dash = new Spring(140, 18);
  private readonly springs = [this.back, this.pitch, this.roll, this.lift, this.kickYaw, this.swayX, this.swayYaw, this.swayRoll,
    this.bobY, this.dip, this.twist, this.shakeX, this.shakeY, this.slide, this.mag, this.land, this.air, this.dash,
    this.sprintPose, this.slidePose, this.rearm];
  /** The first RECOIL_SPRINGS of `springs` take the gun's feel. */
  private static readonly RECOIL_SPRINGS = 5;
  private flare = 0;
  private crouch = 0;
  /** This frame's pump/bolt and magazine clip offsets, for the parts. */
  private pumpX = 0;
  private magX = 0;
  private bobSide = 0;

  private bobPhase = 0;
  private reloadT = 0;
  private reloadS = 0;
  private charge = 0;
  /** Seconds into an assembly, and its planned length (0: not assembling). */
  private assembleT = 0;
  private assembleS = 0;
  private time = 0;

  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  // Arms: built once; the hands move to each gun's holds.
  private readonly gripArm = new THREE.Group();
  private readonly offArm = new THREE.Group();
  private readonly offHome = new THREE.Vector3();
  private readonly magAt = new THREE.Vector3();
  /** Scratch for movePose (no per-frame allocation). */
  private readonly pose = { sprint: 0, slide: 0 };
  /** A channel's value summed over the fire, reload and equip clips (bound once, not per frame). */
  private readonly ch = (name: Channel): number => this.fireAnim.value(name) + this.reloadAnim.value(name) + this.equipAnim.value(name)
    + this.miscAnim.value(name) * this.inspectW;

  private readonly camera: THREE.Camera;
  /** Aiming down sights, eased 0..1 (setAds): the gun slides to the centre, square to the view. */
  private adsW = 0;
  private adsOn = false;
  /** 1 while scoped in far enough that the scope overlay replaces the gun. */
  private scopeHide = false;
  /** The screen budget's scale on the gun (≤ 1): shrinks it toward the cap instead of letting it grow past. */
  private fit = 1;
  /** The last frame's estimated screen cover (0..1), for checks. */
  viewCover = 0;
  /** The last frame's estimated cover of the central region (VIEW_CENTRE_NDC), for checks. */
  viewCentre = 0;
  private centreEst = 0;
  /** Each visible part's on-screen box from the last estimate (NDC), the first `nBoxes` in use. */
  private readonly boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  private nBoxes = 0;
  /** The last estimate found a part reaching into the crosshair's square (VIEW_CROSS_NDC). */
  private crossHit = false;
  /** Seconds since the crosshair rule last shrank the gun: it grows back only once this has stayed clear a while. */
  private sinceCross = 10;
  /** Screen points (NDC) of what could be aimed at this frame (setBehind), and the eased opacity they set. */
  private behind: readonly { x: number; y: number }[] = [];
  private fade = 1;
  /** The last frame's gun opacity (1: solid), for checks. */
  viewOpacity = 1;
  private readonly fadeOrig = new Map<THREE.Material, { transparent: boolean; opacity: number }>();

  /** What could be aimed at this frame, as on-screen points (NDC, y up): the gun fades while one is behind it. */
  setBehind(points: readonly { x: number; y: number }[]): void { this.behind = points; }

  /** Aiming down sights (eased), and whether a scope overlay hides the gun once in. */
  setAds(on: boolean, scope = false): void { this.adsOn = on; this.scopeHide = scope; }
  /**
   * The gun's shield re-arming (sim.shieldRearmS seconds left; 0 when ready): a held shield
   * drops and its glow goes dark until it is back, then snaps up. No effect on other holds.
   */
  private rearmDrop(): number { return 0.35 * Math.max(0, Math.min(1, this.rearm.x)); }
  setShieldRearm(s: number): void { this.rearm.target = this.family === 'shield' && s > 0 ? 1 : 0; }
  /** A gun's held shield (Emitter.guard): its plate, or the held riot shield raised (guardRaise). */
  private readonly guard = new GuardPlate();
  private readonly guardRaise = new Spring(140, 18);
  private hasGuard = false;
  /** A melee weapon's reach (Emitter.reach), for its swing clip. */
  private reach = 0;
  /**
   * The sim's held shield each frame (sim.guardUp, guardHits, shieldRearmS): a gun's plate comes up
   * across the lower middle; a held riot shield comes up square in front of the off side.
   */
  setGuard(up: boolean, hits: number, rearmS: number): void {
    const held = this.hasGuard && this.family === 'shield';
    this.guard.setState(up && this.hasGuard && !held, hits, rearmS > 0, 1 - rearmS / GUARD_REARM_S);
    this.guardRaise.target = held && up ? 1 : 0;
  }
  /** The ADS weight now (0..1), for the crosshair and the scope overlay. */
  get ads(): number { return this.adsW; }

  /** The pick parts of the gun last built (null before the first): a part not among them is new. */
  private modKeys: Set<string> | null = null;
  /** Seconds since the last build (the snap-on clock). */
  private sinceBuild = 0;
  /** The snap-on sparks in flight. */
  private sparks: { mesh: THREE.Mesh; t: number; at: THREE.Vector3; size: number }[] = [];
  /** Called once when a new pick part snaps on (main.ts plays a quiet click). */
  onSnap: (() => void) | null = null;

  constructor(camera: THREE.Camera) {
    this.camera = camera;
    this.anchor.position.copy(ANCHOR);
    this.anchor.rotation.copy(ANCHOR_TURN);
    this.anchor.scale.setScalar(ANCHOR_SCALE);
    this.anchor.add(this.rig);
    this.rig.add(this.muzzle);
    this.chargeOrb = new THREE.Mesh(GEO.ball, this.chargeMat);
    this.chargeOrb.visible = false;
    this.chargeOrb.userData.measure = 'fx';
    this.muzzle.add(this.chargeOrb);
    this.despOrb = new THREE.Mesh(GEO.ball, this.despMat);
    this.despOrb.visible = false;
    this.despOrb.userData.measure = 'fx';
    this.muzzle.add(this.despOrb);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc640 });
    for (let i = 0; i < TUNE_RINGS; i++) {
      const ring = new THREE.Mesh(TUNE_RING_GEO, ringMat);
      ring.position.z = 0.035 + i * 0.03;
      ring.visible = false;
      ring.userData.measure = 'fx';
      this.tuneRings.push(ring);
      this.muzzle.add(ring);
    }
    this.rig.add(this.gripArm, this.offArm);
    camera.add(this.anchor);
    this.twinAnchor.add(this.twinRig);
    this.twinAnchor.visible = false;
    // debug.measure counts the twin as the gun too.
    this.twinAnchor.userData.measure = 'gun';
    camera.add(this.twinAnchor);
    camera.add(this.guard.node, ...this.guard.rearmBar);
  }

  /** Builds the hands for a gun's family (their pose differs per family) and places them. Materials are shared and kept. */
  private readonly armMats = new Map<PartSpec['paint'], THREE.MeshStandardMaterial>();
  private holdWith(look: Look, emitter: Emitter, recipe: Pick<Recipe, 'rules'> | undefined, accent: THREE.Color): void {
    const a = armLayout(look, emitter, recipe, this.family);
    const mat = (p: PartSpec['paint']) => {
      let m = this.armMats.get(p);
      if (!m) {
        m = p === 'glow'
          ? new THREE.MeshStandardMaterial({ color: ARM_PAINT.glow, emissive: 0xffffff, emissiveIntensity: 0.9, flatShading: true })
          : new THREE.MeshStandardMaterial({ color: ARM_PAINT[p], flatShading: true, roughness: p === 'metal' ? 0.35 : 0.85, metalness: p === 'metal' ? 0.6 : 0.05 });
        this.armMats.set(p, m);
      }
      return m;
    };
    const add = (g: THREE.Group, parts: readonly PartSpec[]) => {
      g.clear();
      for (const spec of parts) {
        const mesh = new THREE.Mesh(GEO[spec.shape], mat(spec.paint));
        mesh.scale.set(...spec.size);
        mesh.position.set(...spec.pos);
        mesh.rotation.set(...spec.rot);
        g.add(mesh);
      }
    };
    add(this.gripArm, a.gripParts);
    add(this.offArm, a.offParts);
    this.armGlow = mat('glow');
    this.armGlow.color.copy(accent);
    this.armGlow.emissive.copy(accent);
    this.gripArm.position.set(...a.grip);
    this.offHome.set(...a.off);
    this.offArm.position.copy(this.offHome);
    this.offHidden = a.offHidden;
    this.magAt.set(...a.mag);
  }

  /**
   * Builds the gun in view. `recipe` (optional) lets the rules pick the family (an
   * exploding shot is a launcher) and the accent (an element's colour).
   */
  build(look: Look, emitter: Emitter, recipe?: Pick<Recipe, 'rules'> & Partial<Pick<Recipe, 'projectile'>>): void {
    this.throwOut();
    this.sinceBuild = 0;
    for (const sp of this.sparks) { this.rig.remove(sp.mesh); (sp.mesh.material as THREE.Material).dispose(); }
    this.sparks = [];
    this.family = gunFamily(look, emitter, recipe);
    this.assembleS = 0;
    this.assembleT = 0;

    this.feel = FEEL[look.recoil] ?? FEEL.snap;
    this.style = familyStyle(this.family, emitter, look);
    this.tune = STYLE_TUNE[this.style];
    for (let i = 0; i < GunView.RECOIL_SPRINGS; i++) {
      this.springs[i]!.stiffness = this.feel.k * this.tune.k;
      this.springs[i]!.damping = this.feel.c * this.tune.c;
    }
    this.kickScale = emitter.kick;
    this.rate = emitter.rate;
    this.reach = emitter.kind === 'melee' ? emitter.reach ?? 3.2 : 0;
    this.hasGuard = (emitter.guard ?? 0) > 0;
    this.guard.setEnabled(this.hasGuard && this.family !== 'shield', look.primary, (emitter.guard ?? 0) >= 2);
    this.climb = 0;
    this.heat = 0;
    this.fireAnim.stop();
    this.reloadAnim.stop();
    // A new gun is raised into the hand (a head is not raised: it is yours).
    if (!this.headFixed()) this.equipAnim.play(EQUIP);
    this.miscAnim.stop();
    this.idleS = 0;

    // The theme (guntheme.ts): the payload's colours, finish, stretch, signature parts and loaded payload.
    const full = { look, emitter, ...(recipe ?? {}) };
    const theme = gunTheme(full);
    this.theme = theme;
    const typedText = typedOf(full);
    // What it is made of ("a sword made of lightning"): its colour, and one telling detail on a drawn gun (a thing's model is dressed).
    const made = madeOf(typedText);
    // Paints: the look's colours toned toward gunmetal (no toy plastic), the accent from the element (gunmats.ts);
    // a payload's theme paints the body in the payload's own colours and finish.
    const typedPaint = (look.paint ?? 0) > 0;
    const pal = gunMaterialColors(colorOf(look.primary), colorOf(look.secondary), accentOf(recipe, colorOf(theme.derived ? look.secondary : theme.colours[1])), typedPaint);
    const fin = FINISH_MAT[theme.finish];
    // A typed colour is the colour shown, over a payload's own colours too.
    const tc = typedPaint ? [pal.primary.clone(), pal.secondary.clone(), colorOf(theme.colours[2]).clone()] : theme.colours.map((c) => colorOf(c).clone());
    const themed = !theme.derived;
    const mat = (paint: PartSpec['paint']): THREE.MeshStandardMaterial => {
      switch (paint) {
        case 'primary': return new THREE.MeshStandardMaterial({ color: pal.primary, flatShading: true, roughness: 0.5, metalness: 0.35 });
        case 'secondary': return new THREE.MeshStandardMaterial({ color: pal.secondary, flatShading: true, roughness: 0.4, metalness: 0.4 });
        case 'glow': return new THREE.MeshStandardMaterial({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.9, flatShading: true });
        case 'metal': return new THREE.MeshStandardMaterial({ color: pal.metal, flatShading: true, roughness: 0.28, metalness: 0.8 });
        case 'white': return new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0x2a2822, flatShading: true, roughness: 0.3, metalness: 0 });
        case 'black': return new THREE.MeshStandardMaterial({ color: 0x141418, flatShading: true, roughness: 0.4, metalness: 0.1 });
        case 'bread': return new THREE.MeshStandardMaterial({ color: 0xd8a050, emissive: 0x3a2008, flatShading: true, roughness: 0.95, metalness: 0 });
        case 'fx-fire': case 'fx-frost': case 'fx-toxic': case 'fx-shock': case 'fx-blast': case 'fx-arcane':
          return new THREE.MeshStandardMaterial({ color: FX_COLOR[paint], emissive: FX_COLOR[paint], emissiveIntensity: 1.1, flatShading: true, roughness: 0.4 });
        case 'main': case 'accent': case 'detail': {
          const c = tc[paint === 'main' ? 0 : paint === 'accent' ? 1 : 2]!;
          return new THREE.MeshStandardMaterial({
            color: c, emissive: c, emissiveIntensity: fin.glow + 0.06, flatShading: true, roughness: fin.rough, metalness: fin.metal,
          });
        }
        default:
          // Dark parts (grips, rails) of a themed gun are the payload's main colour in shadow, not gunmetal.
          if (themed) {
            const c = tc[0]!.clone().multiplyScalar(0.42).lerp(colorOf('#2a2d34'), 0.25);
            return new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: Math.max(0.35, fin.rough), metalness: fin.metal * 0.6 });
          }
          return new THREE.MeshStandardMaterial({ color: DARK, flatShading: true, roughness: 0.35, metalness: 0.6 });
      }
    };
    const byPaint = new Map<PartSpec['paint'], THREE.MeshStandardMaterial>();
    const paint = (p: PartSpec['paint']) => {
      let m = byPaint.get(p);
      if (!m) { m = mat(p); byPaint.set(p, m); }
      return m;
    };
    this.glow = paint('glow');
    this.chargeMat.color.copy(pal.accent);
    // Made of something: the body is that colour (lit from within when it glows: lightning, fire, crystal).
    this.selfLit = new Map();
    if (made) {
      for (const k of ['primary', 'main'] as const) {
        const m = paint(k);
        m.color.set(made.color);
        m.metalness = made.metal ? 0.75 : 0.15;
        m.roughness = made.metal ? 0.25 : 0.5;
        if (made.glow) { m.emissive.set(made.color); m.emissiveIntensity = 0.85; this.selfLit.set(m, m.emissive.clone()); }
      }
      // A bolt of lightning is white hot, not a yellow paint.
      if (made.detail === 'bolt') { const m = paint('fx-shock'); m.color.set(0xfffbe8); m.emissive.set(0xfff4b0); m.emissiveIntensity = 1.6; this.selfLit.set(m, m.emissive.clone()); }
      // Flames and ice crystals sticking out of it light themselves too.
      const fx = made.detail === 'flames' ? 'fx-fire' : made.detail === 'crystals' ? 'fx-frost' : undefined;
      if (fx) { const m = paint(fx); this.selfLit.set(m, m.emissive.clone().multiplyScalar(0.8)); }
    }

    this.holdWith(look, emitter, recipe, pal.accent);
    const layout0 = themeLayout(gunLayout(look, emitter, recipe, this.family), this.family, familyDef(this.family).hold.grip, theme);
    // A creature held as the gun (a spider, a cat): nothing crawls over it, and its element cells sit under it, not over its face.
    // A rubber chicken firing chickens is the chicken: no little chickens crawl over it either.
    const creature = this.family === 'objectgun' ? creatureGunNoun(look, emitter, typedText) ?? (rubberChickenGun(look, emitter, typedText) ? 'rubber chicken' : undefined) : undefined;
    const layoutParts = creature ? layout0.parts.filter((p) => p.role !== 'crawl').map((p) => p.role === 'mod' ? { ...p, pos: [p.pos[0] * 0.5 + 0.05, -0.03, p.pos[2] * 0.5 - 0.02] as [number, number, number], size: p.size.map((v) => v * 0.6) as [number, number, number] } : p) : layout0.parts;
    const layout = { ...layout0, parts: made && this.family !== 'objectgun' ? [...layoutParts, ...madeOfParts(layoutParts, made)] : layoutParts };
    this.signature = viewSignature(this.family, theme, layout);
    this.rig.scale.setScalar(layout.scale * gunViewScale(look.scale));
    this.muzzle.position.set(...layout.muzzle);
    // The payload's own model: held in bare hands, sitting in the muzzle, crawling over the body.
    // A thing typed by name (objectmodels.ts) is what flies, and a typed tool is what is held.
    const obj = typedObject(typedOf(full), look.name, recipe?.projectile?.thing);
    setShownCompanion(look.companion);
    const own = recipe?.projectile ? recipeModel({ projectile: recipe.projectile, look }) : null;
    const payload = obj ? obj.shot : own && !(own.parts.length <= 4 && !own.matter && recipe?.projectile?.shape !== 'glyph') ? own : buildPayloadModel(theme.desc);
    const throwsIt = this.family === 'thrown' && (themed || !!obj);
    const held = this.family === 'hands' || throwsIt ? obj?.body ?? payload : null;
    // Bare hands drop the stand-in; a themed throw holds the thing itself instead of a grenade.
    // A trap is held as the very trap it lays (a banana peel, a tripwire, a bear trap), small in the hand.
    const trapKind = this.family === 'trap' ? trapKindOf(`${typedOf(full) ?? ''} ${look.name}`) : null;
    const specs = trapKind ? [] : throwsIt ? layout.parts.filter((p) => p.role === 'crawl') : held ? layout.parts.filter((p) => p.role !== 'payload') : layout.parts;
    const n = specs.length + (held ? 1 : 0);
    const away = (): [THREE.Vector3, THREE.Quaternion] => [
      new THREE.Vector3(rand(-0.2, 0.9), rand(-1.1, -0.6), rand(0.1, 0.6)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(-3, 3), rand(-3, 3), rand(-3, 3))),
    ];
    // Rainbow (Look.paint 2): each body part its own hue round the wheel.
    const rainbow = look.paint === 2;
    const hues = new Map<number, THREE.MeshStandardMaterial>();
    const rainbowMat = (i: number): THREE.MeshStandardMaterial => {
      const k = i % 6;
      let m = hues.get(k);
      if (!m) { m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(k / 6, 0.85, 0.55), flatShading: true, roughness: 0.4, metalness: 0.2 }); hues.set(k, m); }
      return m;
    };
    // A gun that is a thing (a duck cannon, a vacuum) is drawn as that thing, in a typed colour when one was typed.
    const objNoun = this.family === 'objectgun' ? gunObjectNoun(look, emitter, typedText) : undefined;
    const own0 = objNoun ? objectGunModel(objNoun) : null;
    const thing0 = own0 ? (made ? paintModel(own0, mixHex(look.primary, made.color, made.detail === 'blades' || made.detail === 'spikes' ? 0.45 : 0.8), true, `${objNoun}|${made.word}`) : paintModel(own0, look.primary, !!look.paint, objNoun)) : null;
    const thing = thing0 && made ? madeOfModel(thing0, made) : thing0;
    this.parts = specs.map((spec, i) => {
      const model = spec.role === 'loaded' || spec.role === 'crawl';
      const body = spec.role === 'object' ? (this.family === 'objectgun' ? thing : obj ? obj.body ?? obj.shot : null) : null;
      const mesh = body ? heldMesh(body) : model ? heldMesh(payload) : new THREE.Mesh(GEO[spec.shape], rainbow && BODY_PAINTS.has(spec.paint) ? rainbowMat(i) : paint(spec.paint));
      // A typed tool fills its box: the model (radius 1) as long as the box, facing down the barrel.
      // A thing dressed in what it is made of (knives sticking out) is sized by the thing itself.
      const fitBy = body && body === thing && thing0 ? thing0 : body;
      if (body) mesh.scale.setScalar(objectScale(fitBy!, spec.size));
      else if (model) mesh.scale.setScalar(spec.size[0]);
      else mesh.scale.set(...spec.size);
      const restPos = new THREE.Vector3(...spec.pos);
      // A tall thing stands on the bottom of its box (a lava lamp on the frame, not floating above it).
      if (body) restPos.y += -spec.size[1] / 2 - modelFloor(fitBy!) * mesh.scale.y - (tallModel(fitBy!) ? 0.035 : 0);
      const restQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(spec.rot[0], spec.rot[1] + (body ? Math.PI : 0), spec.rot[2]));
      // Off-screen: below, to the right and behind the view, tumbled.
      const [awayPos, awayQuat] = away();
      mesh.position.copy(awayPos);
      mesh.quaternion.copy(awayQuat);
      this.rig.add(mesh);
      return {
        mesh, restPos, restQuat, awayPos, awayQuat, p: new Spring(PART_K, PART_C),
        delay: n > 1 ? (FLY_IN_STAGGER_S * i) / (n - 1) : 0, spin: spec.spin, spinAngle: 0,
        spinAxis: spec.shape === 'ring' ? Z_AXIS : Y_AXIS, phase: rand(0, Math.PI * 2), role: spec.role, baseScale: mesh.scale.clone(),
      };
    });
    if (held) {
      const mesh = heldMesh(held);
      // A typed thing in the hand is held big enough to read past the glove (a stapler, an anvil, a sock).
      if (obj) mesh.scale.setScalar(HELD_SIZE * (obj.body ? 1.7 : 1.9));
      else if (throwsIt) mesh.scale.setScalar(HELD_SIZE * 0.9);
      const restPos = throwsIt ? new THREE.Vector3(0, 0, -0.02) : new THREE.Vector3(...HELD_PAYLOAD);
      if (obj) restPos.y += 0.035;
      const restQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.6, 0));
      const [awayPos, awayQuat] = away();
      mesh.position.copy(awayPos);
      this.rig.add(mesh);
      this.parts.push({
        mesh, restPos, restQuat, awayPos, awayQuat, p: new Spring(PART_K, PART_C), delay: FLY_IN_STAGGER_S,
        spin: 0.8, spinAngle: 0, spinAxis: Y_AXIS, phase: rand(0, Math.PI * 2), role: 'payload', baseScale: mesh.scale.clone(),
      });
    }
    if (trapKind) {
      const mesh = buildTrapModel(trapKind, look.primary);
      mesh.scale.setScalar(HELD_TRAP_SCALE);
      const restPos = new THREE.Vector3(...HELD_TRAP_AT);
      const restQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0.5, 0));
      const [awayPos, awayQuat] = away();
      mesh.position.copy(awayPos);
      this.rig.add(mesh);
      this.parts.push({
        mesh, restPos, restQuat, awayPos, awayQuat, p: new Spring(PART_K, PART_C), delay: 0,
        spin: 0, spinAngle: 0, spinAxis: Y_AXIS, phase: rand(0, Math.PI * 2), role: 'payload', baseScale: mesh.scale.clone(),
      });
    }
    // A named weapon firing a thing ("pizza cannon"): a badge of the thing on top of the body, tilted up to the eye.
    const mark = !trapKind && !held ? thingMark(layout.parts, this.family, !!theme.named && !theme.object, typedText, recipe?.projectile?.thing) : undefined;
    if (mark) {
      const mesh = heldMesh(paintModel(mark.model, look.primary, false, `mark|${recipe?.projectile?.thing ?? ''}`));
      mesh.scale.setScalar(mark.size);
      const restPos = new THREE.Vector3(...mark.pos);
      const restQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(...mark.rot));
      const [awayPos, awayQuat] = away();
      mesh.position.copy(awayPos);
      this.rig.add(mesh);
      this.parts.push({
        mesh, restPos, restQuat, awayPos, awayQuat, p: new Spring(PART_K, PART_C), delay: FLY_IN_STAGGER_S,
        spin: 0, spinAngle: 0, spinAxis: Y_AXIS, phase: rand(0, Math.PI * 2), role: undefined, baseScale: mesh.scale.clone(),
      });
    }
    // What a pick added since the last gun: those parts snap on with a spark once the gun is together.
    const modKey = (spec: PartSpec) => `${spec.shape}|${spec.paint}|${spec.pos.map((v) => v.toFixed(3)).join(',')}`;
    const mods = new Set(specs.filter((sp) => sp.role === 'mod').map(modKey));
    const fresh = this.modKeys === null ? new Set<string>() : new Set([...mods].filter((k) => !this.modKeys!.has(k)));
    specs.forEach((spec, i) => { if (spec.role === 'mod' && fresh.has(modKey(spec))) this.parts[i]!.fresh = true; });
    this.modKeys = mods;
    // Two guns in hand: the second one, mirrored, in the left hand (which then holds it instead of the right gun).
    const pair = (emitter.hands ?? 1) >= 2 && emitter.kind !== 'melee' && !isHeldThing(this.family)
      && !['hands', 'thrown', 'shield', 'whistle', 'remote', 'trap', 'fist', 'foot', 'head', 'mouth'].includes(this.family);
    this.buildTwin(pair);
    this.mats = [...byPaint.values(), ...hues.values()];
    // look.glow ("glowing", "neon"): every painted part lights itself in its own colour, so the gun reads in the dark.
    if (look.glow === 1) {
      for (const m of this.mats) {
        if (m.emissiveIntensity >= GLOW_LOOK_INTENSITY && m.emissive.getHex() !== 0) continue;
        // Its own colour, lifted toward the accent so even a black gun glows.
        m.emissive.copy(m.color).lerp(pal.accent, 0.55);
        m.emissiveIntensity = Math.max(m.emissiveIntensity, GLOW_LOOK_INTENSITY);
      }
    }
    // look.faint ("an invisible gun"): drawn nearly see-through, a faint glassy outline of itself.
    if (look.faint === 1) {
      const arms = new Set<THREE.Material>(this.armMats.values());
      this.rig.traverse((o) => {
        const mesh = o as THREE.Mesh;
        // The hands holding it stay as they are: only the gun is hard to see.
        if (!mesh.isMesh || (!Array.isArray(mesh.material) && arms.has(mesh.material))) return;
        const one = (m: THREE.Material) => {
          const c = m.clone() as THREE.MeshStandardMaterial;
          c.transparent = true; c.opacity = FAINT_OPACITY; c.depthWrite = false;
          // Only lit materials join the per-frame tint (an unlit one has no emissive to set).
          if (c.emissive) { c.emissive.set(0x9fd8ff); c.emissiveIntensity = 0.25; this.mats.push(c); } else this.faintMats.push(c);
          return c;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
      });
    }
    for (const part of this.parts) part.p.target = 1;
  }

  /**
   * Starts the building animation: the parts burst apart into an exploded view
   * and drift back together over `seconds`. Ends when `build` is called.
   */
  assemble(seconds: number): void {
    this.assembleS = Math.max(0.3, seconds);
    this.assembleT = 0;
    for (const part of this.parts) {
      // Away becomes an exploded pose near the gun; progress springs back from 1 toward 0.
      const dir = part.restPos.clone().add(new THREE.Vector3(rand(-0.05, 0.05), rand(0, 0.06), rand(-0.05, 0.05)));
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      dir.normalize();
      part.awayPos.copy(part.restPos).addScaledVector(dir, rand(0.1, 0.2));
      part.awayQuat.copy(part.restQuat).multiply(this.q.setFromEuler(this.e.set(rand(-1, 1), rand(-1, 1), rand(-1, 1))));
      part.delay = 0;
      part.p.target = 0;
    }
  }

  /**
   * The player's movement this frame (player.ts motionOf, plus airborne and the
   * vertical speed). The eye already bobs and dips (main.ts adds eyeOffset), so
   * the gun only adds its own lag on top: a landing dip from `landImpulse`, a lift
   * while rising and a sag while falling, a lean toward the dash's side while
   * `dashT` runs, a low tilted slide pose with `crouch`, and a sideways sway
   * against `bobSide`.
   */
  setMotion(m: GunMotion, airborne: boolean, vy: number, sideSpeed: number): void {
    this.stepPhase = typeof m.bobPhase === 'number' && Number.isFinite(m.bobPhase) ? m.bobPhase : null;
    this.land.target = -Math.max(0, Math.min(1, m.landImpulse || 0)) * 2;
    this.sliding = !!m.sliding;
    this.airborne = airborne;
    this.air.target = airborne ? Math.max(-0.03, Math.min(0.03, -vy * 0.004)) : 0;
    this.dash.target = m.dashT > 0 ? Math.max(-1, Math.min(1, sideSpeed / 12)) : 0;
    this.crouch = Math.max(0, Math.min(1, m.crouch || 0));
    this.bobSide = Number.isFinite(m.bobSide) ? m.bobSide : 0;
  }

  /** Charge progress 0..1 for a charge gun being held; 0 otherwise. */
  setCharge(f: number): void {
    this.charge = Math.max(0, Math.min(1, f));
  }

  /**
   * Desperation (flightfx.desperationLook): `level` 0..1 of missing health on a gun
   * with desperation (0 otherwise), and `rate`, the fire-rate multiplier it gives.
   */
  /** Tune-ups bought this run: a gold band round the muzzle for each (up to TUNE_RINGS), so the buy shows on the gun. */
  setTunes(n: number): void {
    for (let i = 0; i < this.tuneRings.length; i++) this.tuneRings[i]!.visible = i < n;
  }

  setDesperation(level: number, rate: number): void {
    this.despLevel = Math.max(0, Math.min(1, level || 0));
    this.despRate = rate > 1 ? rate : 1;
  }

  /** A head (a headbutt's helmet rim) stays put at the top edge: no equip, kick, reload or inspect clips. */
  private headFixed(): boolean {
    return this.family === 'head';
  }

  onEvent(e: SimEvent): void {
    // The camera's hurt roll and kill punch ride on the events main.ts already sends here.
    CamFeel.active?.onEvent(e);
    switch (e.t) {
      case 'fire': {
        this.interruptIdle();
        this.sinceFire = 0;
        // A headbutt is its own clip (buttClip on the `butt` parts): the frame does not kick.
        if (this.headFixed()) return;
        const f = this.feel;
        if (f.back === 0) {
          const clip0 = this.style === 'blade' ? meleeClip(this.family, this.reach) : fireClip(this.style);
          if (clip0) this.fireAnim.play(clip0, fireClipSeconds(clip0, this.rate * this.despRate));
          return;
        }
        const k = 0.25 + this.kickScale;
        const tn = this.tune;
        this.back.kick(f.back * k * tn.back);
        this.pitch.kick(f.pitch * k * tn.pitch);
        if (f.roll && tn.roll) this.roll.kick(f.roll * k * tn.roll * (Math.random() < 0.5 ? -1 : 1));
        if (f.lift) this.lift.kick(f.lift * k);
        if (tn.yawJitter) this.kickYaw.kick(rand(-1, 1) * tn.yawJitter * k);
        this.slide.kick(1.6 + 2.5 * this.kickScale);
        this.flare = 1;
        this.sinceShot = 0;
        if (this.style === 'auto') this.climb = climbAfterShot(this.climb);
        const clip = this.style === 'blade' ? meleeClip(this.family, this.reach) : fireClip(this.style);
        if (clip) this.fireAnim.play(clip, fireClipSeconds(clip, this.rate * this.despRate));
        break;
      }
      case 'guard':
        // A block on the held shield: the plate flashes; a held riot shield is knocked back a little.
        this.guard.flash(e.broke === true);
        if (this.family === 'shield') { this.back.kick(e.broke ? 1.4 : 0.7); this.shakeY.kick(-0.3); }
        break;
      case 'reload':
        this.interruptIdle();
        this.reloadS = Math.max(0.05, e.s);
        this.reloadT = 0;
        if (!this.headFixed()) this.reloadAnim.play(reloadClip(this.style), this.reloadS);
        this.beats = reloadBeatTimes(this.style, this.reloadS);
        this.beatsDone = 0;
        this.fireAnim.stop();
        break;
      case 'empty':
        // A dry click: the trigger breaks on nothing (a small dead twitch, no kick).
        this.interruptIdle();
        if (!this.miscAnim.playing) this.miscAnim.play(EMPTY_CLICK);
        break;
      case 'playerHurt':
        this.shakeX.kick(rand(-0.5, 0.5));
        this.shakeY.kick(-0.5);
        break;
      default:
        break;
    }
  }

  /** Firing, reloading or clicking dry stops the idle clock and eases an inspect out. */
  private interruptIdle(): void {
    this.idleS = 0;
    if (this.miscAnim.clip === INSPECT) this.inspectFading = true;
  }

  /** A fresh pick part, once the gun is together: popped big and settled back (MOD_SNAP_POP over MOD_SNAP_S). */
  private snapOn(part: Part): void {
    const t = this.sinceBuild - MOD_SNAP_AT_S;
    if (t < 0) { part.mesh.scale.copy(part.baseScale).multiplyScalar(0.01); return; }
    if (t > MOD_SNAP_S) { part.fresh = false; part.mesh.scale.copy(part.baseScale); return; }
    const k = t / MOD_SNAP_S;
    part.mesh.scale.copy(part.baseScale).multiplyScalar(1 + (MOD_SNAP_POP - 1) * Math.sin(Math.PI * Math.min(1, k * 1.6)) * (1 - k));
  }

  /** A bright spark burst where a pick part snapped on. */
  private spark(at: THREE.Vector3, size: number): void {
    const mesh = new THREE.Mesh(SPARK_GEO, new THREE.MeshBasicMaterial({ color: 0xfff4c8, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    mesh.position.copy(at);
    const s = Math.max(0.012, size * 0.6);
    mesh.scale.setScalar(s);
    this.rig.add(mesh);
    this.sparks.push({ mesh, t: 0, at: at.clone(), size: s });
  }

  update(dt: number, moveSpeed: number, yawRate: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    const was = this.sinceBuild;
    this.sinceBuild += dt;
    if (was < MOD_SNAP_AT_S && this.sinceBuild >= MOD_SNAP_AT_S && this.parts.some((p) => p.fresh)) {
      for (const part of this.parts) if (part.fresh) this.spark(part.restPos, Math.max(part.baseScale.x, part.baseScale.y, part.baseScale.z));
      this.onSnap?.();
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i]!;
      sp.t += dt;
      const k = sp.t / 0.45;
      if (k >= 1) { this.rig.remove(sp.mesh); (sp.mesh.material as THREE.Material).dispose(); this.sparks.splice(i, 1); continue; }
      sp.mesh.scale.setScalar(sp.size * (1 + 3 * k));
      (sp.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      sp.mesh.rotation.y += dt * 9;
    }

    // Sway: the gun lags behind a turn. Bob: a figure-eight from walking.
    const yr = Math.max(-8, Math.min(8, yawRate));
    this.swayX.target = yr * 0.008;
    this.swayYaw.target = -yr * 0.025;
    this.swayRoll.target = yr * 0.04;
    // The eye already bobs (player.ts): the gun adds only a small lag of its own.
    const amp = Math.min(1, moveSpeed / 7) * 0.004;
    // Tied to the feet when the player's step phase is known (π per footstep), else free-running.
    if (this.stepPhase !== null) {
      this.bobPhase += this.stepPhase - this.lastStepPhase;
      this.lastStepPhase = this.stepPhase;
    } else this.bobPhase += dt * (4 + moveSpeed * 1.2);
    this.bobY.target = amp * (1 - 2 * Math.abs(Math.sin(this.bobPhase)));
    const bobX = amp * Math.cos(this.bobPhase) - this.bobSide * 0.3;

    // Reload: the style's clip over the reload's seconds, with a kick on each beat.
    if (this.reloadS > 0) {
      this.reloadT += dt;
      const t = this.reloadT;
      if (!(this.beatsDone & 1) && t >= this.beats.out) { this.beatsDone |= 1; this.shakeY.kick(-0.2); this.mag.kick(-0.6); }
      if (!(this.beatsDone & 2) && t >= this.beats.in) {
        this.beatsDone |= 2;
        this.lift.kick(0.5); this.shakeY.kick(0.3); this.mag.kick(1.5); this.flare = 0.6;
      }
      if (!(this.beatsDone & 4) && t >= this.beats.rack) {
        this.beatsDone |= 4;
        this.back.kick(0.5); this.pitch.kick(1.2); this.slide.kick(3); this.flare = 1;
      }
      if (t >= this.reloadS) this.reloadS = 0;
    }
    this.fireAnim.step(dt);
    this.reloadAnim.step(dt);
    this.equipAnim.step(dt);
    // Inspect after standing idle a while; anything else eases it out (no pop).
    const still = moveSpeed < 0.5 && Math.abs(yawRate) < 0.6 && this.reloadS <= 0 && !this.fireAnim.playing && this.charge <= 0 && this.assembleS <= 0;
    this.idleS = still ? this.idleS + dt : 0;
    if (this.idleS >= INSPECT_AFTER_S && !this.miscAnim.playing && this.style !== 'beam' && !this.headFixed()) {
      this.miscAnim.play(INSPECT);
      this.inspectW = 1;
      this.idleS = -INSPECT.seconds;
    }
    if (!still && this.miscAnim.clip === INSPECT) this.inspectFading = true;
    if (this.inspectFading) {
      this.inspectW = Math.max(0, this.inspectW - dt * 5);
      if (this.inspectW <= 0) this.miscAnim.stop();
    }
    this.miscAnim.step(dt);
    if (!this.miscAnim.playing) { this.inspectW = 1; this.inspectFading = false; }
    // Automatic climb and beam heat.
    this.sinceShot += dt;
    this.sinceFire += dt;
    this.climb = climbRecover(this.climb, dt, this.sinceShot);
    const beaming = this.style === 'beam' && this.sinceShot < 0.15;
    this.heat = beaming ? Math.min(1, this.heat + dt / 2.5) : Math.max(0, this.heat - dt / 1.2);
    const mp = movePose(moveSpeed, WALK_SPEED, this.sliding, this.airborne, this.pose);
    this.sprintPose.target = mp.sprint;
    this.slidePose.target = mp.slide;
    // Idle breathing.
    const breathe = Math.sin(this.time * 1.6) * 0.003;

    // Charge: a shake that grows with the square of the charge, and the glow brightens.
    const c = this.charge;
    if (c > 0) {
      const s = c * c * 0.15;
      this.shakeX.kick(rand(-s, s));
      this.shakeY.kick(rand(-s, s));
    }
    this.flare = Math.max(0, this.flare - dt * 8);
    // Beam heat: a fast hum while firing and a shimmer that grows with the heat.
    const hum = beaming ? 0.0009 + 0.0016 * this.heat : 0;
    const shimmer = this.heat * (0.6 + 0.4 * Math.sin(this.time * 31));
    // Desperation: a heat pulse, faster and stronger the less health is left, and a tremor.
    const dl = this.despLevel;
    const despPulse = dl > 0 ? dl * (0.55 + 0.45 * Math.sin(this.time * (5 + 9 * dl))) : 0;
    if (dl > 0.3) {
      const s = (dl - 0.3) * 0.06;
      this.shakeX.kick(rand(-s, s));
      this.shakeY.kick(rand(-s, s));
    }
    if (this.glow) {
      const pulse = this.assembleS > 0 ? 0.6 + 0.6 * Math.sin(this.time * 12) : 0;
      this.glow.emissiveIntensity = (0.9 + 3 * c + pulse + 1.5 * this.flare + 2 * shimmer + 2.5 * despPulse) * (1 - 0.95 * Math.max(0, Math.min(1, this.rearm.x)));
    }
    for (const m of this.mats) {
      if (m === this.glow) continue;
      m.emissive.setRGB(0.55 * despPulse, 0.08 * despPulse, 0);
      const own = this.selfLit.get(m);
      if (own) m.emissive.add(own);
    }
    this.despOrb.visible = dl > 0.01;
    if (this.despOrb.visible) {
      this.despOrb.scale.setScalar(0.02 + 0.045 * dl + 0.012 * despPulse);
      this.despMat.opacity = 0.15 + 0.5 * despPulse;
    }
    this.chargeOrb.visible = c > 0.01;
    if (this.chargeOrb.visible) {
      this.chargeOrb.scale.setScalar(0.012 + 0.05 * c + 0.004 * Math.sin(this.time * 40));
      this.chargeMat.opacity = 0.4 + 0.6 * c;
    }

    for (const s of this.springs) s.step(dt);
    this.guardRaise.step(dt);
    this.guard.update(dt);
    const raise = Math.max(0, Math.min(1, this.guardRaise.x));

    // Clamped (clampAbs) so a fast gun's stacked kicks never push the gun out of view.
    const clamp = clampAbs;
    const dashK = this.dash.x;
    const ch = this.ch;
    const lower = Math.min(1, ch('lower')) + this.rearmDrop();
    const sprint = this.sprintPose.x, slideP = this.slidePose.x;
    const humX = hum * Math.sin(this.time * 97), humY = hum * Math.sin(this.time * 131 + 1);
    const charge = c * c;
    this.rig.position.set(
      this.swayX.x + bobX + this.shakeX.x - dashK * 0.03 - this.crouch * 0.02 + ch('x') + humX - slideP * 0.025 + sprint * 0.01,
      this.bobY.x + this.dip.x + clamp(this.lift.x, 0.12) + this.shakeY.x + clamp(this.land.x * 0.04, 0.08) + this.air.x + breathe
        - this.crouch * 0.025 + ch('y') + humY - lower * 0.26 - sprint * 0.03 - slideP * 0.045 + raise * 0.05,
      clamp(this.back.x, 0.2) + Math.abs(dashK) * 0.03 + ch('z') + 0.012 * ch('pump') + charge * 0.035 + sprint * 0.015,
    );
    this.rig.rotation.set(
      clamp(this.pitch.x, 0.6) + this.twist.x * 0.25 + clamp(this.land.x * 0.08, 0.15) + this.climb + ch('pitch')
        - lower * 0.6 - sprint * 0.16 - slideP * 0.1 - charge * 0.05 + shimmer * 0.004 * Math.sin(this.time * 23),
      this.swayYaw.x + clamp(this.kickYaw.x, 0.12) + ch('yaw') + sprint * 0.12,
      this.swayRoll.x + clamp(this.roll.x, 0.5) + this.twist.x - dashK * 0.3 + this.crouch * 0.18 + ch('roll')
        + sprint * 0.22 + slideP * 0.38,
    );
    this.pumpX = ch('pump');
    this.magX = ch('mag');
    // Off hand: rides the pump or bolt, and reaches down to the magazine and back through a reload.
    const reach = this.reloadS > 0 ? Math.sin(Math.PI * Math.min(1, this.reloadT / this.reloadS)) : 0;
    this.offArm.position.lerpVectors(this.offHome, this.magAt, Math.min(1, reach * 1.4));
    this.offArm.position.y += reach * (this.mag.x * 0.3 + this.magX);
    this.offArm.position.z += this.pumpX * 0.045 + Math.max(0, this.slide.x * 0.1) * (this.style === 'pump' ? 1 : 0);
    // A thrown gun: the off hand drops away while the throwing hand winds and throws.
    this.offArm.visible = !this.offHidden && (this.style !== 'throw' || lower < 0.5) && this.twinPairs.length === 0;

    this.updateParts(dt);
    this.updateThrown(dt);
    this.place(dt);
  }

  /**
   * Hangs the gun for this frame: the ADS pose, the zoom compensation (a narrower view would
   * magnify a gun hung on the camera: it is drawn smaller by the same ratio), and the screen
   * budget (fitView): over VIEW_COVER_CAP it is scaled down at once, under it eases back.
   */
  private place(dt: number): void {
    this.adsW += ((this.adsOn ? 1 : 0) - this.adsW) * Math.min(1, dt * ADS_RATE);
    if (Math.abs(this.adsW - (this.adsOn ? 1 : 0)) < 1e-3) this.adsW = this.adsOn ? 1 : 0;
    const cam = this.camera as THREE.PerspectiveCamera;
    const r = cam.isPerspectiveCamera ? Math.tan((cam.fov * Math.PI) / 360) / Math.tan((VIEW_FOV * Math.PI) / 360) : 1;
    const w = this.adsW;
    const pose = () => {
      this.anchor.position.set(
        (ANCHOR.x + (ADS_ANCHOR[0] - ANCHOR.x) * w) * r,
        (ANCHOR.y + (ADS_ANCHOR[1] - ANCHOR.y) * w) * r,
        ANCHOR.z + (ADS_ANCHOR[2] - ANCHOR.z) * w,
      );
      this.anchor.rotation.set(ANCHOR_TURN.x * (1 - w), ANCHOR_TURN.y * (1 - w), ANCHOR_TURN.z * (1 - w));
      this.anchor.scale.setScalar(ANCHOR_SCALE * this.fit * r * (1 - 0.12 * w));
      this.anchor.updateMatrixWorld(true);
      this.syncTwin(w);
      if (this.twinPairs.length > 0) this.twinAnchor.updateMatrixWorld(true);
    };
    // Ease back toward full size, then shrink at once if this pose is over the budget (both hands' guns together).
    this.sinceCross += dt;
    if (this.sinceCross > 0.6) this.fit = Math.min(1, this.fit + dt * 0.6);
    pose();
    let cover = this.estimateCover(w);
    if (cover > VIEW_COVER_CAP) {
      this.fit *= Math.sqrt(VIEW_COVER_CAP / cover) * 0.98;
      pose();
      cover = this.estimateCover(w);
    }
    // The middle of the view is where the enemies are: a gun reaching into it is drawn smaller (it shrinks toward its grip, low right).
    if (this.centreEst > VIEW_CENTRE_CAP && !(this.scopeHide && w > 0.85)) {
      this.fit *= Math.max(0.6, Math.sqrt(VIEW_CENTRE_CAP / this.centreEst)) * 0.99;
      pose();
      cover = this.estimateCover(w);
    }
    // The crosshair itself is never under the gun (outside ADS): an oversized thing shrinks until it clears it.
    for (let i = 0; i < 16 && this.crossHit && w < 0.5 && this.fit > VIEW_CROSS_MIN_FIT; i++) {
      this.sinceCross = 0;
      this.fit *= 0.96;
      pose();
      cover = this.estimateCover(w);
    }
    this.viewCover = cover;
    this.viewCentre = this.centreEst;
    this.fadeBehind(dt, w);
    // Fully scoped in: the overlay is the sight.
    this.rig.visible = !(this.scopeHide && w > 0.85);
    this.syncTwin(w);
  }

  /**
   * Fades the gun (GUN_BEHIND_OPACITY) while a point to aim at lies inside its on-screen box, and back once none
   * does; aiming down sights keeps it solid. Materials are made see-through only while faded, then restored.
   */
  private fadeBehind(dt: number, w: number): void {
    const pad = 0.04;
    let covered = false;
    if (w < 0.5) {
      for (const p of this.behind) {
        for (let i = 0; i < this.nBoxes && !covered; i++) {
          const b = this.boxes[i]!;
          covered = p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad;
        }
        if (covered) break;
      }
    }
    const target = covered ? GUN_BEHIND_OPACITY : 1;
    this.fade += (target - this.fade) * Math.min(1, dt * GUN_FADE_RATE);
    if (Math.abs(this.fade - target) < 0.01) this.fade = target;
    this.viewOpacity = this.fade;
    if (this.fade >= 1) {
      if (this.fadeOrig.size > 0) {
        for (const [m, o] of this.fadeOrig) { m.transparent = o.transparent; m.opacity = o.opacity; }
        this.fadeOrig.clear();
      }
      return;
    }
    const walk = (o: THREE.Object3D): void => {
      if (o.userData.measure === 'fx') return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          // Effects on the gun (additive glows) keep their own opacity.
          if (m.blending === THREE.AdditiveBlending) continue;
          let o0 = this.fadeOrig.get(m);
          if (!o0) { o0 = { transparent: m.transparent, opacity: m.opacity }; this.fadeOrig.set(m, o0); }
          m.transparent = true;
          m.opacity = o0.opacity * this.fade;
        }
      }
      for (const c of o.children) walk(c);
    };
    walk(this.anchor);
    walk(this.twinAnchor);
  }

  /** Builds the left-hand twin from the right gun's parts and grip hand (shared geometry and materials), or clears it. */
  private buildTwin(on: boolean): void {
    for (const c of [...this.twinRig.children]) this.twinRig.remove(c);
    this.twinPairs = [];
    this.twinAnchor.visible = on;
    if (!on) return;
    const srcs: THREE.Object3D[] = [...this.parts.map((p) => p.mesh), this.gripArm];
    for (const src of srcs) {
      const dst = src.clone(true);
      this.twinRig.add(dst);
      this.twinPairs.push({ src, dst });
    }
  }

  /** The twin mirrors the right gun across the view's middle; it lowers out of the way when aiming down sights. */
  private syncTwin(w: number): void {
    if (this.twinPairs.length === 0) return;
    const a = this.anchor;
    this.twinAnchor.visible = a.visible && w < 0.5 && this.rig.visible;
    this.twinAnchor.position.set(-a.position.x, a.position.y - w * 0.2, a.position.z);
    this.twinAnchor.rotation.set(a.rotation.x, -a.rotation.y, -a.rotation.z);
    this.twinAnchor.scale.set(-a.scale.x, a.scale.y, a.scale.z);
    this.twinRig.position.copy(this.rig.position);
    this.twinRig.quaternion.copy(this.rig.quaternion);
    this.twinRig.scale.copy(this.rig.scale);
    for (const { src, dst } of this.twinPairs) {
      dst.position.copy(src.position);
      dst.quaternion.copy(src.quaternion);
      dst.scale.copy(src.scale);
      dst.visible = src.visible;
    }
  }

  private readonly pts: THREE.Vector3[] = Array.from({ length: 8 }, () => new THREE.Vector3());
  private readonly viewM = new THREE.Matrix4();
  /**
   * The gun's screen cover, estimated: every visible mesh's box projected (its 2D hull, clipped to
   * the screen), summed, and never more than the union's box. Overlaps count twice, so it errs high.
   */
  private estimateCover(w = 0): number {
    const cam = this.camera as THREE.PerspectiveCamera;
    this.centreEst = 0;
    this.crossHit = false;
    this.nBoxes = 0;
    if (!cam.isPerspectiveCamera) return 0;
    cam.updateMatrixWorld();
    // Camera space → clip: the projection alone (the anchor hangs on the camera).
    let sum = 0, ux0 = 1, ux1 = -1, uy0 = 1, uy1 = -1, csum = 0;
    const C = VIEW_CENTRE_NDC;
    this.viewM.copy(cam.matrixWorldInverse);
    const X = VIEW_CROSS_NDC;
    const each = (o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox!;
      for (let i = 0; i < 8; i++) {
        const p = this.pts[i]!.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)
          .applyMatrix4(m.matrixWorld).applyMatrix4(this.viewM);
        if (-p.z < cam.near) p.z = -cam.near;
        p.applyMatrix4(cam.projectionMatrix);
        p.x = Math.max(-1, Math.min(1, p.x)); p.y = Math.max(-1, Math.min(1, p.y));
      }
      const a = hullArea(this.pts);
      sum += a / 4;
      let mx0 = 1, mx1 = -1, my0 = 1, my1 = -1;
      for (const p of this.pts) { mx0 = Math.min(mx0, p.x); mx1 = Math.max(mx1, p.x); my0 = Math.min(my0, p.y); my1 = Math.max(my1, p.y); }
      ux0 = Math.min(ux0, mx0); ux1 = Math.max(ux1, mx1); uy0 = Math.min(uy0, my0); uy1 = Math.max(uy1, my1);
      // Its share of the central region: the part's hull scaled by how much of its box lies inside it.
      const ix = Math.min(mx1, C) - Math.max(mx0, -C), iy = Math.min(my1, C) - Math.max(my0, -C);
      const bx = (mx1 - mx0) * (my1 - my0);
      if (ix > 0 && iy > 0 && bx > 0) csum += (a * (ix * iy)) / bx;
      if (this.nBoxes >= this.boxes.length) this.boxes.push({ x0: 0, x1: 0, y0: 0, y1: 0 });
      const pb = this.boxes[this.nBoxes++]!;
      pb.x0 = mx0; pb.x1 = mx1; pb.y0 = my0; pb.y1 = my1;
      // A part whose box reaches into the crosshair's square (a big thing's corner can, a sliver of barrel need not).
      if (w < 0.5 && Math.min(mx1, X) - Math.max(mx0, -X) > X * 0.25 && Math.min(my1, X) - Math.max(my0, -X) > X * 0.25) this.crossHit = true;
    };
    // Effects hung on the gun (the muzzle flash group, the charge orb) are skipped with everything under them.
    const walk = (o: THREE.Object3D): void => {
      if (!o.visible || o.userData.measure === 'fx') return;
      each(o);
      for (const c of o.children) walk(c);
    };
    walk(this.anchor);
    if (this.twinPairs.length > 0) walk(this.twinAnchor);
    const box = ux1 > ux0 && uy1 > uy0 ? ((ux1 - ux0) * (uy1 - uy0)) / 4 : 0;
    this.centreEst = Math.min(1, csum / (4 * C * C));
    return Math.min(sum, box);
  }

  private updateParts(dt: number): void {
    if (this.assembleS > 0) {
      this.assembleT += dt;
      // Exploded at first, then most of the way back by the planned end.
      const u = Math.min(1, this.assembleT / this.assembleS);
      const target = 0.85 * u * u;
      for (const part of this.parts) part.p.target = target;
    }
    const wobble = this.assembleS > 0 ? 0.25 : 0;
    for (const part of this.parts) {
      if (part.delay > 0) { part.delay -= dt; continue; }
      part.p.step(dt);
      const x = part.p.x;
      part.mesh.position.lerpVectors(part.awayPos, part.restPos, x);
      part.mesh.quaternion.slerpQuaternions(part.awayQuat, part.restQuat, Math.max(0, Math.min(1, x)));
      if (wobble > 0) {
        const w = Math.sin(this.time * 3 + part.phase) * wobble;
        part.mesh.quaternion.multiply(this.q.setFromEuler(this.e.set(w, w * 0.7, 0)));
        part.mesh.position.y += Math.sin(this.time * 2.3 + part.phase) * 0.01;
      }
      if (part.fresh) this.snapOn(part);
      if (part.role === 'slide') part.mesh.position.z += Math.min(0.05, Math.max(0, this.slide.x * 0.25) + this.pumpX * 0.045);
      else if (part.role === 'mag') part.mesh.position.y += this.mag.x * 0.3 + this.magX;
      else if (part.role === 'snap' || part.role === 'bite') {
        // A bite: both jaws clamp shut fast and spring back open (biteClip).
        const c = biteClip(this.sinceFire);
        if (part.role === 'snap') { part.mesh.position.y += 0.075 * c; part.mesh.position.z -= 0.03 * c; }
        else { part.mesh.position.y -= 0.075 * c; part.mesh.position.z -= 0.03 * c; }
      } else if (part.role === 'thrust') {
        // A kick or a punch: drawn back, driven out ahead and up, brought home (kickClip).
        const [z, y, pitch] = kickClip(this.sinceFire);
        part.mesh.position.z -= z;
        part.mesh.position.y += y;
        if (pitch !== 0) part.mesh.quaternion.premultiply(this.q.setFromAxisAngle(X_AXIS, pitch));
      } else if (part.role === 'butt') {
        // A headbutt: the forehead rears up, then slams forward and down into view (buttClip).
        const [z, y] = buttClip(this.sinceFire);
        part.mesh.position.z -= z;
        part.mesh.position.y += y;
      }
      if (part.role === 'pop') {
        // Toast: jumps up out of its slot on each shot and drops back.
        const t = this.sinceFire;
        part.mesh.position.y += t < 0.35 ? Math.sin(Math.PI * Math.min(1, t / 0.35)) * 0.05 : 0;
      } else if (part.role === 'flap') {
        part.mesh.quaternion.multiply(this.q.setFromAxisAngle(Z_AXIS, Math.sin(this.time * 26 + part.phase) * 0.35));
      } else if (part.role === 'bob') {
        part.mesh.position.y += Math.sin(this.time * 3 + part.phase) * 0.006;
      } else if (part.role === 'crawl') {
        // A live payload walks laps round the body.
        const a = this.time * part.spin + part.phase;
        part.mesh.position.x += Math.sin(a) * 0.03;
        part.mesh.position.z += Math.cos(a) * 0.05;
        part.mesh.quaternion.multiply(this.q.setFromAxisAngle(Y_AXIS, a + Math.PI / 2));
      } else if (part.role === 'loaded') {
        // The loaded payload leaves with each shot and slides back into the muzzle.
        const back = Math.min(0.12, 0.6 / Math.max(1, this.rate));
        const k = this.sinceFire < back ? 0 : Math.min(1, (this.sinceFire - back) / 0.12);
        part.mesh.scale.copy(part.baseScale).multiplyScalar(Math.max(0.001, k));
        part.mesh.position.z += (1 - k) * 0.04;
        part.mesh.quaternion.multiply(this.q.setFromAxisAngle(Y_AXIS, this.time * 0.8));
      }
      if (part.spin !== 0 && part.role !== 'crawl') {
        part.spinAngle += part.spin * dt * (1 + 4 * this.charge);
        part.mesh.quaternion.multiply(this.q.setFromAxisAngle(part.spinAxis, part.spinAngle));
      }
    }
  }

  /** The current parts fly out of view, tumbling, and are removed shortly. */
  private throwOut(): void {
    for (const part of this.parts) {
      const out = part.mesh.position.clone();
      if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
      out.normalize().multiplyScalar(rand(1.5, 3));
      out.x += rand(0.5, 2);
      out.y += rand(-0.5, 1.5);
      out.z += rand(0.5, 2);
      this.thrown.push({
        mesh: part.mesh, vel: out, axis: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
        rate: rand(6, 14), left: THROW_S,
      });
    }
    this.parts = [];
    if (this.mats.length > 0) this.oldMaterials.push({ mats: this.mats, left: THROW_S + 0.05 });
    if (this.faintMats.length > 0) this.oldMaterials.push({ mats: this.faintMats, left: THROW_S + 0.05 });
    this.mats = [];
    this.faintMats = [];
    this.glow = null;
  }

  private updateThrown(dt: number): void {
    if (this.thrown.length > 0) {
      for (const t of this.thrown) {
        t.left -= dt;
        t.vel.y -= 6 * dt;
        t.mesh.position.addScaledVector(t.vel, dt);
        t.mesh.quaternion.multiply(this.q.setFromAxisAngle(t.axis, t.rate * dt));
        if (t.left <= 0) this.rig.remove(t.mesh);
      }
      this.thrown = this.thrown.filter((t) => t.left > 0);
    }
    if (this.oldMaterials.length > 0) {
      for (const o of this.oldMaterials) {
        o.left -= dt;
        if (o.left <= 0) for (const m of o.mats) m.dispose();
      }
      this.oldMaterials = this.oldMaterials.filter((o) => o.left > 0);
    }
  }
}
