// The camera's movement feel, on top of what player.ts already gives the eye
// (bob, landing dip, crouch drop, strafe tilt, its own FOV kick): a stronger FOV
// curve at slide-hop speeds, a lower eye and a canted roll while sliding, speed
// lines past a sprint, and a landing thump (a quick pitch dip). Values only: the
// renderer applies them. Reads the movement, never changes it, and adds nothing to
// the aim: the thump and roll are camera pose only.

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
export const THUMP_RAD = 0.035;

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
  private slideRoll = 0;
  private pitchV = 0;

  /** A landing of `impact` (0..1, player.ts land event): a quick dip and recovery. */
  land(impact: number): void {
    const k = clamp01(impact);
    if (k < 0.15) return;
    this.pitchV -= THUMP_RAD * 14 * k;
  }

  /** `side`: velocity across the view, m/s (+ right): the slide cants away from it. */
  step(dt: number, m: CamMotion, side: number): void {
    if (!(dt > 0)) return;
    const d = Math.min(dt, 0.1);
    const fovT = fovCurve(m.hSpeed, m.dashT);
    // Out fast, back slowly: speed reads at once and does not snap away.
    this.fov += (fovT - this.fov) * (1 - Math.exp(-(fovT > this.fov ? 9 : 3.5) * d));
    const slide = m.sliding === true;
    this.drop += ((slide ? -SLIDE_DROP_M : 0) - this.drop) * (1 - Math.exp(-10 * d));
    const cant = slide ? SLIDE_ROLL_RAD * (side < -1 ? -1 : 1) : 0;
    this.slideRoll += (cant - this.slideRoll) * (1 - Math.exp(-7 * d));
    this.roll = clamp(this.slideRoll + (Number.isFinite(m.strafeTilt) ? m.strafeTilt : 0), MAX_ROLL_RAD);
    // Thump: a stiff, well-damped spring back to level.
    for (let t = d; t > 1e-6; t -= 1 / 120) {
      const h = Math.min(t, 1 / 120);
      this.pitchV += (-260 * this.pitch - 26 * this.pitchV) * h;
      this.pitch = clamp(this.pitch + this.pitchV * h, 0.08);
    }
    this.lines += (speedLines(m.hSpeed) - this.lines) * (1 - Math.exp(-6 * d));
  }
}
