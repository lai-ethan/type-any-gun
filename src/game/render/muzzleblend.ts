// Where a gun's shot is drawn in its first metres. The sim fires every shot from
// the eye line (eye + aim × MUZZLE_OFFSET) so it flies exactly at the crosshair;
// the gun in view sits low and to the right. A shot is drawn displaced by the
// gap between the two (the gun's muzzle minus where the sim spawned it), and the
// gap closes over its first BLEND_M metres or BLEND_S seconds (whichever is
// first), so tracers visibly leave the barrel and still land on the crosshair.
// Tracers are also thinned when seen end-on. Pure: no three.js, no DOM, no clock.

/** The gap is gone once a shot has flown this far, m. */
export const BLEND_M = 9;
/** ... or once it is this old, s (slow lobbed shots). */
export const BLEND_S = 0.3;

/**
 * How much of the muzzle gap is still added to a shot `age` seconds old that has
 * flown `travelled` metres: 1 at the muzzle, easing to 0 (smoothstep).
 */
export function muzzleBlend(age: number, travelled: number): number {
  const u = Math.max(age / BLEND_S, travelled / BLEND_M);
  if (!(u < 1)) return 0;
  if (u <= 0) return 1;
  const v = 1 - u;
  return v * v * (3 - 2 * v);
}

/** Seen within this cosine of straight along the view, a tracer starts to thin. */
export const END_ON_COS = 0.85;
/** Thinnest a tracer gets when seen exactly end-on (fraction of its width). */
export const END_ON_MIN = 0.12;

/** End-on thinning applies fully to a shot this close to the eye, m, and fades out by END_ON_FAR_M. */
export const END_ON_NEAR_M = 2;
export const END_ON_FAR_M = 8;

/**
 * Width factor for a tracer whose direction makes cosine `cosToView` (either sign)
 * with the line of sight, its shot `dist` metres from the eye: 1 when seen side-on
 * or far away, down to END_ON_MIN end-on and close, so a tapered bar never blooms
 * into a diamond over the crosshair.
 */
export function endOnWidth(cosToView: number, dist = 0): number {
  const c = Math.abs(cosToView);
  if (!(c > END_ON_COS) || !(dist < END_ON_FAR_M)) return 1;
  const u = Math.min(1, (c - END_ON_COS) / (1 - END_ON_COS));
  const near = dist <= END_ON_NEAR_M ? 1 : 1 - (dist - END_ON_NEAR_M) / (END_ON_FAR_M - END_ON_NEAR_M);
  return 1 - (1 - END_ON_MIN) * u * near;
}

/** A beam's tracer is at least this long, m. */
export const BEAM_MIN_LEN = 9;

/**
 * Tracer length for a beam gun firing `rate` shots a second at `speed` m/s: long
 * enough that one shot's tracer reaches the next, so the beam reads as one line.
 */
export function beamLength(speed: number, rate: number): number {
  if (!(rate > 0) || !(speed > 0)) return BEAM_MIN_LEN;
  return Math.max(BEAM_MIN_LEN, Math.min(40, (speed / rate) * 1.15));
}

/** A shot closer to the eye than NEAR_FULL_M is drawn smaller, down to NEAR_MIN_SCALE at NEAR_MIN_M. */
export const NEAR_FULL_M = 3;
export const NEAR_MIN_M = 0.5;
export const NEAR_MIN_SCALE = 0.2;

/** Size factor for a shot drawn `dist` metres from the eye (1 from NEAR_FULL_M out). */
export function nearScale(dist: number): number {
  if (!(dist < NEAR_FULL_M)) return 1;
  if (dist <= NEAR_MIN_M) return NEAR_MIN_SCALE;
  return NEAR_MIN_SCALE + (1 - NEAR_MIN_SCALE) * (dist - NEAR_MIN_M) / (NEAR_FULL_M - NEAR_MIN_M);
}

/** The gun's own tracer glow is dimmed near the eye: full from OWN_GLOW_FULL_M out, down to OWN_GLOW_MIN at NEAR_MIN_M. */
export const OWN_GLOW_FULL_M = 5;
export const OWN_GLOW_MIN = 0.45;
export function ownNearGlow(dist: number): number {
  if (!(dist < OWN_GLOW_FULL_M)) return 1;
  if (dist <= NEAR_MIN_M) return OWN_GLOW_MIN;
  return OWN_GLOW_MIN + (1 - OWN_GLOW_MIN) * (dist - NEAR_MIN_M) / (OWN_GLOW_FULL_M - NEAR_MIN_M);
}

/**
 * The enemies' danger colour's hue (0..1): their orbs and every warning are hot magenta (marks.ts WARN_COLOR,
 * scene.ts orbs). The gun's own shots keep clear of it (ownShotRgb).
 */
export const DANGER_HUE = 0.95;
/** Own shots within this hue distance of DANGER_HUE (and saturated past DANGER_SAT) are moved off it. */
export const DANGER_HUE_NEAR = 0.1;
export const DANGER_SAT = 0.35;

/**
 * A gun's own shot colour (r, g, b 0..1), kept unlike the enemies' bullets: a saturated hot pink or magenta is
 * turned away from the danger hue (toward violet or toward orange, whichever it leans to) and paled toward white,
 * so the player's shots never read as more incoming fire. Every other colour is returned as is.
 */
export function ownShotRgb(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2, d = max - min;
  if (d < 1e-6) return [r, g, b];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  let dh = h - DANGER_HUE;
  if (dh > 0.5) dh -= 1; else if (dh < -0.5) dh += 1;
  if (Math.abs(dh) >= DANGER_HUE_NEAR || s < DANGER_SAT) return [r, g, b];
  // Off the danger hue (to its nearer side), then halfway to white.
  const h2 = (DANGER_HUE + (dh < 0 ? -1 : 1) * DANGER_HUE_NEAR * 1.6 + 1) % 1;
  const [r2, g2, b2] = hslRgb(h2, s, Math.max(l, 0.45));
  return [r2 + (1 - r2) * 0.45, g2 + (1 - g2) * 0.45, b2 + (1 - b2) * 0.45];
}

function hslRgb(h: number, s: number, l: number): [number, number, number] {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
