// The camera's movement feel, on top of what player.ts already gives the eye
// (bob, landing dip, crouch drop, strafe tilt, its own FOV kick): a stronger FOV
// curve at slide-hop speeds, a lower eye and a canted roll while sliding, speed
// lines past a sprint, and a landing thump (a quick pitch dip). Values only: the
// renderer applies them. Reads the movement, never changes it, and adds nothing to
// the aim: the thump and roll are camera pose only.
//
// On top of the movement: a roll when the player is hurt, a small FOV and pitch
// punch on a kill (more on a crit), and a faint handheld drift. Every one is
// capped by the constants below and scaled by `intensity` (0 turns them all off,
// for players who get sick from camera motion). Sim events reach the live CamFeel
// through `feelEvent` (gunview.ts forwards every event it gets), or call
// `onEvent` directly.

import type { SimEvent } from '../../sim/types';

/** Above this horizontal speed (m/s) the FOV curve starts; at FOV_FULL it is all the way out. */
export const FOV_FROM = 6;
export const FOV_FULL = 17;
/** Most extra FOV from speed, and from a dash, degrees. */
export const FOV_SPEED_DEG = 15;
export const FOV_DASH_DEG = 6;
/** The camera's extra FOV never passes this (scene.ts clamps 0..20 too). */
export const FOV_MAX_DEG = 18;
/** Speed lines show from this speed (m/s) and are full at LINES_FULL. */
export const LINES_FROM = 11;
export const LINES_FULL = 17;
/** Extra eye drop while sliding, m (under player.ts's crouch drop). */
export const SLIDE_DROP_M = 0.09;
/** Slide roll: the cant, and the most roll of all (slide plus strafe tilt), radians. */
export const SLIDE_ROLL_RAD = 0.045;
export const MAX_ROLL_RAD = 0.07;
/** Landing thump: pitch dip per unit of impact, radians, and its spring. */
export const THUMP_RAD = 0.04;

/** Hurt roll per hit, radians (inside MAX_ROLL_RAD with everything else), and its spring. */
export const HURT_ROLL_RAD = 0.045;
/** A hit that a shield absorbed rolls this much of a full one. */
export const HURT_ABSORBED = 0.4;
/** Kill punch: extra FOV, degrees, and pitch up, radians; a crit kill is CRIT_PUNCH times as strong. */
export const KILL_FOV_DEG = 1.4;
export const KILL_PITCH_RAD = 0.006;
export const CRIT_PUNCH = 1.6;
/** Kill punches stack to at most this much FOV, degrees. */
export const KILL_FOV_MAX_DEG = 3;
/** Handheld drift: the most pitch it ever adds, radians (roll and yaw take a fraction). Slow, under 1.2 Hz. */
export const HANDHELD_RAD = 0.0015;
const HANDHELD_ROLL = 0.35;
/** Default scale on every camera kick (0 = off). */
export const CAMFEEL_INTENSITY = 1;

const clamp01 = (x: number) => (x > 0 ? (x < 1 ? x : 1) : 0);
const clamp = (x: number, a: number) => (x > a ? a : x < -a ? -a : x);

/** Extra FOV (degrees) at horizontal speed `hSpeed` and dash progress `dashT` (0 when not dashing). */
export function fovCurve(hSpeed: number, dashT: number): number {
  const s = clamp01(((Number.isFinite(hSpeed) ? hSpeed : 0) - FOV_FROM) / (FOV_FULL - FOV_FROM));
  // Eased in: little at a run, most of it at slide-hop speeds.
  const speed = FOV_SPEED_DEG * s * s * (3 - 2 * s);
  const dash = dashT > 0 && dashT < 1 ? FOV_DASH_DEG * Math.sin(Math.PI * dashT) : 0;
  return Math.min(FOV_MAX_DEG, speed + dash);
}

/** Speed lines 0..1 at horizontal speed `hSpeed`. */
export function speedLines(hSpeed: number): number {
  return clamp01(((Number.isFinite(hSpeed) ? hSpeed : 0) - LINES_FROM) / (LINES_FULL - LINES_FROM));
}

/** The motion the camera feel reads (a subset of player.ts PlayerMotion). */
export interface CamMotion { hSpeed: number; dashT: number; sliding?: boolean; strafeTilt: number }

/** Eased camera feel state; step it once per rendered frame. */
export class CamFeel {
  /** Extra FOV, degrees. */
  fov = 0;
  /** Extra eye height, m (≤ 0). */
  drop = 0;
  /** Roll, radians, including the player's strafe tilt, clamped to ±MAX_ROLL_RAD. */
  roll = 0;
  /** Pitch offset, radians (the landing thump; negative = down). */
  pitch = 0;
  /** Speed lines 0..1. */
  lines = 0;
  /** Scale on the hurt roll, kill punch, landing thump and handheld drift (0..1). */
  intensity = CAMFEEL_INTENSITY;
  private slideRoll = 0;
  private pitchV = 0;
  private thump = 0;
  private speedFov = 0;
  private hurtRoll = 0;
  private hurtV = 0;
  private hurtSide = 1;
  private punch = 0;
  private punchV = 0;
  private time = 0;

  /** The CamFeel that `feelEvent` drives: the last one made. */
  static active: CamFeel | null = null;
  constructor() { CamFeel.active = this; }

  /** The player was hit: a roll to one side (alternating), then back. */
  hurt(amount = 1, absorbed = false): void {
    const k = clamp01(amount) * (absorbed ? HURT_ABSORBED : 1);
    if (k <= 0) return;
    this.hurtSide = -this.hurtSide;
    this.hurtV += this.hurtSide * HURT_ROLL_RAD * 22 * k;
  }

  /** An enemy died to the player: a short FOV swell and a nod up. */
  kill(crit = false): void {
    this.punchV += (crit ? CRIT_PUNCH : 1) * 40;
  }

  /** Sim events: playerHurt rolls, kill punches. */
  onEvent(e: SimEvent): void {
    if (e.t === 'playerHurt') this.hurt(1, e.absorbed === true);
    else if (e.t === 'kill') this.kill(e.crit === true);
  }

  /** A landing of `impact` (0..1, player.ts land event): a quick dip and recovery. */
  land(impact: number): void {
    const k = clamp01(impact);
    if (k < 0.15) return;
    this.pitchV -= THUMP_RAD * 14 * k * this.intensity;
  }

  /** `side`: velocity across the view, m/s (+ right): the slide cants away from it. */
  step(dt: number, m: CamMotion, side: number): void {
    if (!(dt > 0)) return;
    const d = Math.min(dt, 0.1);
    const fovT = fovCurve(m.hSpeed, m.dashT);
    // Out fast, back slowly: speed reads at once and does not snap away.
    this.speedFov += (fovT - this.speedFov) * (1 - Math.exp(-(fovT > this.speedFov ? 9 : 3.5) * d));
    this.time += d;
    const k = clamp01(this.intensity);
    const slide = m.sliding === true;
    this.drop += ((slide ? -SLIDE_DROP_M : 0) - this.drop) * (1 - Math.exp(-10 * d));
    const cant = slide ? SLIDE_ROLL_RAD * (side < -1 ? -1 : 1) : 0;
    this.slideRoll += (cant - this.slideRoll) * (1 - Math.exp(-7 * d));
    // Springs: the thump (stiff, well damped), the hurt roll (a touch looser), the kill punch (fast).
    for (let t = d; t > 1e-6; t -= 1 / 120) {
      const h = Math.min(t, 1 / 120);
      this.pitchV += (-260 * this.thump - 26 * this.pitchV) * h;
      this.thump = clamp(this.thump + this.pitchV * h, 0.08);
      this.hurtV += (-220 * this.hurtRoll - 22 * this.hurtV) * h;
      this.hurtRoll = clamp(this.hurtRoll + this.hurtV * h, HURT_ROLL_RAD);
      this.punchV += (-400 * this.punch - 36 * this.punchV) * h;
      this.punch = clamp(this.punch + this.punchV * h, KILL_FOV_MAX_DEG / KILL_FOV_DEG);
    }
    // Handheld: three slow incommensurate sines with weights summing to 1, so |drift| <= HANDHELD_RAD.
    const tt = this.time;
    const hp = HANDHELD_RAD * k * (0.5 * Math.sin(tt * 1.9 + 0.3) + 0.3 * Math.sin(tt * 3.7 + 1.1) + 0.2 * Math.sin(tt * 6.9 + 2.6));
    const hr = HANDHELD_RAD * HANDHELD_ROLL * k * (0.6 * Math.sin(tt * 1.3 + 2) + 0.4 * Math.sin(tt * 4.1));
    const punch = this.punch > 0 ? this.punch : 0;
    this.fov = Math.min(FOV_MAX_DEG, this.speedFov + punch * KILL_FOV_DEG * k);
    this.pitch = clamp(this.thump + punch * KILL_PITCH_RAD * k + hp, 0.08);
    this.roll = clamp(this.slideRoll + (Number.isFinite(m.strafeTilt) ? m.strafeTilt : 0) + this.hurtRoll * k + hr, MAX_ROLL_RAD);
    this.lines += (speedLines(m.hSpeed) - this.lines) * (1 - Math.exp(-6 * d));
  }
}
