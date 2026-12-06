// The authored half of the gun view's motion (gunview.ts keeps the springs):
// which animation style a gun gets from its emitter and weight, how its recoil
// springs are tuned for that style, and the keyframed clips it plays (the pump
// after a shotgun shot, a sniper's bolt, a throw, the reloads with their
// mag-out / mag-in / rack beats, the raise when a gun is built). Also the climb
// of an automatic's muzzle under sustained fire. Pure: no three.js, no DOM.
//
// Clip channels, all offsets added to the rig in the gun's own space: x, y, z
// (metres; +z is toward the eye), pitch, yaw, roll (radians; +pitch lifts the
// muzzle), mag (metres the magazine drops), pump (0..1 the forend or bolt is
// back), lower (0..1 the gun is lowered out of view).

import type { Emitter, Look } from '../../recipe/schema';
import { track, type Clip } from './curve';

export type AnimStyle = 'pistol' | 'auto' | 'pump' | 'charge' | 'beam' | 'throw' | 'sniper';
export type Channel = 'x' | 'y' | 'z' | 'pitch' | 'yaw' | 'roll' | 'mag' | 'pump' | 'lower';

/** Rate (shots/s) from which a single-shot gun animates as an automatic. */
export const AUTO_RATE = 6;

/** The gun's animation style, from how it fires and how hard it kicks. */
export function animStyle(e: Pick<Emitter, 'kind' | 'rate' | 'kick'>, look: Pick<Look, 'body'>): AnimStyle {
  switch (e.kind) {
    case 'thrown': return 'throw';
    case 'beam': return 'beam';
    case 'charge': return 'charge';
    case 'spread': return e.rate >= AUTO_RATE ? 'auto' : 'pump';
    case 'burst': return 'auto';
    default:
      if (e.rate >= AUTO_RATE) return 'auto';
      if ((e.kick >= 0.65 && e.rate <= 1.5) || (look.body === 'long' && e.rate <= 1.2)) return 'sniper';
      return 'pistol';
  }
}

/**
 * How a style scales the recoil springs set by look.recoil: stiffness and
 * damping multipliers and impulse multipliers. A pump gun is stiff and close to
 * critically damped (a short, tight shove, not a floaty pitch); a sniper kicks
 * hard and settles slowly; an automatic's single kicks are small (its climb does
 * the rest); a beam barely moves.
 */
export interface StyleTune { k: number; c: number; back: number; pitch: number; roll: number; yawJitter: number }
export const STYLE_TUNE: Record<AnimStyle, StyleTune> = {
  pistol: { k: 1.25, c: 1.25, back: 1, pitch: 0.95, roll: 1, yawJitter: 0 },
  auto: { k: 1.4, c: 1.2, back: 0.55, pitch: 0.35, roll: 0.4, yawJitter: 0.6 },
  pump: { k: 1.7, c: 1.9, back: 1.25, pitch: 0.42, roll: 0.6, yawJitter: 0 },
  charge: { k: 1, c: 1.1, back: 1.5, pitch: 0.8, roll: 0.6, yawJitter: 0 },
  beam: { k: 1, c: 1.2, back: 0.12, pitch: 0.08, roll: 0, yawJitter: 0 },
  throw: { k: 1, c: 1, back: 0.2, pitch: 0.2, roll: 0, yawJitter: 0 },
  sniper: { k: 0.55, c: 0.75, back: 1.45, pitch: 1.35, roll: 1.2, yawJitter: 0 },
};

// ---------------------------------------------------------------- clips

/** Pump-action shotgun: a beat after the shot the forend racks back and forward, the gun rolling into it. */
export const PUMP: Clip<Channel> = {
  seconds: 0.42,
  tracks: {
    pump: track([0, 0, 0.25, 0, 0.5, 1, 0.78, 0, 1, 0], ['linear', 'out', 'inOut', 'linear']),
    roll: track([0, 0, 0.25, 0, 0.5, 0.22, 0.85, 0, 1, 0]),
    y: track([0, 0, 0.25, 0, 0.5, -0.025, 0.85, 0, 1, 0]),
    z: track([0, 0, 0.25, 0, 0.5, 0.02, 0.8, 0, 1, 0]),
  },
};

/** Sniper: after the kick settles a little, the bolt is worked: roll in, bolt back, bolt home, roll out. */
export const BOLT: Clip<Channel> = {
  seconds: 0.9,
  tracks: {
    roll: track([0, 0, 0.3, 0, 0.45, 0.35, 0.8, 0.35, 1, 0]),
    yaw: track([0, 0, 0.3, 0, 0.45, 0.12, 0.8, 0.12, 1, 0]),
    pump: track([0, 0, 0.45, 0, 0.58, 1, 0.72, 1, 0.82, 0, 1, 0], ['linear', 'out', 'linear', 'in', 'linear']),
    y: track([0, 0, 0.3, 0, 0.45, -0.02, 0.85, -0.02, 1, 0]),
  },
};

/**
 * A throw: wind back and up, then whip forward and down past the rest pose
 * (the throw itself, on the fire event), and a new one is brought up from below.
 */
export const THROW: Clip<Channel> = {
  seconds: 0.55,
  tracks: {
    z: track([0, 0.07, 0.12, -0.16, 0.3, -0.05, 1, 0], ['out', 'inOut', 'inOut']),
    y: track([0, 0.05, 0.12, -0.08, 0.3, -0.1, 1, 0], ['out', 'inOut', 'inOut']),
    pitch: track([0, 0.55, 0.12, -0.7, 0.3, -0.45, 1, 0], ['out', 'inOut', 'inOut']),
    roll: track([0, -0.15, 0.12, 0.35, 0.3, 0.2, 1, 0], ['out', 'inOut', 'inOut']),
    lower: track([0, 0, 0.2, 0.35, 0.45, 0.6, 1, 0], ['linear', 'inOut', 'out']),
  },
};

/** Charge release: a hard slam back with the muzzle thrown up, then a vent shake. */
export const SLAM: Clip<Channel> = {
  seconds: 0.5,
  tracks: {
    z: track([0, 0, 0.08, 0.09, 1, 0], ['out', 'inOut']),
    pitch: track([0, 0, 0.08, 0.32, 1, 0], ['out', 'inOut']),
    y: track([0, 0, 0.08, 0.02, 1, 0], ['out', 'inOut']),
  },
};

/** The raise when a gun is built or changed: from low, barrel down and rolled, up into the hand. */
export const EQUIP: Clip<Channel> = {
  seconds: 0.42,
  tracks: {
    y: track([0, -0.2, 0.75, 0.008, 1, 0], ['out', 'inOut']),
    z: track([0, 0.08, 0.75, -0.005, 1, 0], ['out', 'inOut']),
    pitch: track([0, -0.75, 0.75, 0.04, 1, 0], ['out', 'inOut']),
    roll: track([0, 0.5, 0.75, -0.03, 1, 0], ['out', 'inOut']),
  },
};

/** The beats of a reload, as fractions of its length: magazine out, magazine in, rack / pump / vent. */
export interface ReloadBeats { out: number; in: number; rack: number }

export const RELOAD_BEATS: Record<AnimStyle, ReloadBeats> = {
  pistol: { out: 0.18, in: 0.58, rack: 0.8 },
  auto: { out: 0.16, in: 0.56, rack: 0.82 },
  sniper: { out: 0.22, in: 0.6, rack: 0.84 },
  charge: { out: 0.2, in: 0.62, rack: 0.82 },
  pump: { out: 0.2, in: 0.55, rack: 0.85 },
  beam: { out: 0.2, in: 0.55, rack: 0.8 },
  throw: { out: 0.15, in: 0.55, rack: 0.85 },
};

/** Seconds into a reload of `reloadS` at which each beat lands. */
export function reloadBeatTimes(style: AnimStyle, reloadS: number): ReloadBeats {
  const b = RELOAD_BEATS[style];
  const s = Math.max(0, reloadS);
  return { out: b.out * s, in: b.in * s, rack: b.rack * s };
}

/** The reload clip for a style; its beats line up with RELOAD_BEATS. Played over the recipe's reloadS. */
export function reloadClip(style: AnimStyle): Clip<Channel> {
  return RELOAD_CLIPS[style];
}

/** Magazine reload: tilt in, mag drops at `out`, hangs, seats at `in`, rack at `rack`, tilt back. */
function magReload(b: ReloadBeats, tilt: number, dip: number): Clip<Channel> {
  const o = b.out, i = b.in, r = b.rack;
  return {
    seconds: 1,
    tracks: {
      roll: track([0, 0, o, tilt, i, tilt, r, tilt * 0.6, r + 0.08, tilt * 0.6, 1, 0]),
      pitch: track([0, 0, o, 0.12, i - 0.06, 0.08, i, 0.16, r, 0.1, r + 0.04, -0.05, 1, 0]),
      y: track([0, 0, o, -dip, i - 0.04, -dip, i, -dip * 0.6, r, -dip * 0.5, 1, 0]),
      mag: track([0, 0, o, 0, o + 0.1, -0.24, i - 0.1, -0.24, i, 0, 1, 0], ['linear', 'in', 'linear', 'out', 'linear']),
      pump: track([0, 0, r, 0, r + 0.05, 1, r + 0.11, 0, 1, 0], ['linear', 'out', 'in', 'linear']),
    },
  };
}

const RELOAD_CLIPS: Record<AnimStyle, Clip<Channel>> = {
  pistol: magReload(RELOAD_BEATS.pistol, 0.55, 0.07),
  auto: magReload(RELOAD_BEATS.auto, 0.7, 0.09),
  sniper: magReload(RELOAD_BEATS.sniper, 0.5, 0.08),
  charge: magReload(RELOAD_BEATS.charge, 0.65, 0.1),
  // Shells: the gun rolls over on its side, bobs as shells go in, then a pump to finish.
  pump: {
    seconds: 1,
    tracks: {
      roll: track([0, 0, 0.15, -0.6, 0.8, -0.6, 0.9, 0, 1, 0]),
      pitch: track([0, 0, 0.15, 0.18, 0.8, 0.18, 0.88, 0.05, 1, 0]),
      y: track([0, 0, 0.15, -0.05, 0.3, -0.035, 0.38, -0.05, 0.47, -0.035, 0.55, -0.05, 0.64, -0.035, 0.72, -0.05, 0.85, -0.02, 1, 0]),
      pump: track([0, 0, 0.85, 0, 0.9, 1, 0.96, 0, 1, 0], ['linear', 'out', 'in', 'linear']),
    },
  },
  // Beam: tip up and vent the heat, then a latch.
  beam: {
    seconds: 1,
    tracks: {
      pitch: track([0, 0, 0.2, 0.5, 0.75, 0.5, 0.85, -0.04, 1, 0]),
      roll: track([0, 0, 0.2, 0.25, 0.75, 0.25, 1, 0]),
      y: track([0, 0, 0.2, -0.04, 0.75, -0.04, 1, 0]),
      z: track([0, 0, 0.2, 0.04, 0.75, 0.04, 1, 0]),
      pump: track([0, 0, 0.8, 0, 0.85, 1, 0.92, 0, 1, 0]),
    },
  },
  // Thrown: the hand drops out of view to fetch another and brings it back up.
  throw: {
    seconds: 1,
    tracks: {
      lower: track([0, 0, 0.15, 1, 0.55, 1, 0.85, 0, 1, 0], ['in', 'linear', 'out', 'linear']),
      roll: track([0, 0, 0.15, 0.4, 0.55, 0.4, 0.85, 0, 1, 0]),
    },
  },
};

/** The clip played on each shot (beyond the springs), or null. */
export function fireClip(style: AnimStyle): Clip<Channel> | null {
  switch (style) {
    case 'pump': return PUMP;
    case 'sniper': return BOLT;
    case 'throw': return THROW;
    case 'charge': return SLAM;
    default: return null;
  }
}

/** How long a fire clip plays for a gun firing `rate` shots/s: its own length, squeezed to fit between shots. */
export function fireClipSeconds(clip: Clip<Channel>, rate: number): number {
  const gap = rate > 0 ? 1 / rate : clip.seconds;
  return Math.max(0.12, Math.min(clip.seconds, gap * 0.9));
}

// ---------------------------------------------------------------- automatic climb

/** Muzzle climb added per automatic shot (rad), the most it climbs, and how fast it comes back down. */
export const CLIMB_PER_SHOT = 0.022;
export const CLIMB_MAX = 0.16;
export const CLIMB_RECOVER = 0.9;
/** The climb starts to recover this long after the last shot. */
export const CLIMB_HOLD_S = 0.08;

export function climbAfterShot(climb: number): number {
  return Math.min(CLIMB_MAX, climb + CLIMB_PER_SHOT * (1 - 0.5 * climb / CLIMB_MAX));
}

/** The climb after `dt` with the last shot `sinceShot` s ago: held briefly, then eased back to 0. */
export function climbRecover(climb: number, dt: number, sinceShot: number): number {
  if (sinceShot < CLIMB_HOLD_S) return climb;
  return Math.max(0, climb - CLIMB_RECOVER * dt * (0.4 + climb / CLIMB_MAX));
}

// ---------------------------------------------------------------- movement pose

/**
 * How lowered and tilted the gun is for movement (0..1 each): `sprint` past walking
 * speed on the ground, `slide` while sliding (the gun drops and cants hard).
 */
export function movePose(hSpeed: number, walkSpeed: number, sliding: boolean, airborne: boolean,
  out: { sprint: number; slide: number } = { sprint: 0, slide: 0 }): { sprint: number; slide: number } {
  const over = walkSpeed > 0 ? (hSpeed - walkSpeed * 0.9) / (walkSpeed * 0.6) : 0;
  out.sprint = sliding || airborne ? 0 : Math.max(0, Math.min(1, over));
  out.slide = sliding ? 1 : 0;
  return out;
}
