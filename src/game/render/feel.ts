// Pure timing and curve maths behind the feel effects (fx.ts, scene.ts), kept
// apart from three.js so it can be tested: screen-shake trauma from firing,
// damage-number merging and fade, the close-to-camera fade of robots, and the
// fade-out of zone rings.

/** Trauma lost per second (linear decay). Shake is trauma², so small kicks stay subtle. */
export const SHAKE_DECAY = 1.8;
/**
 * Firing alone never raises trauma above this: sustained fire sits at no more than
 * 35% of maximum shake (0.59² ≈ 0.35). A single kick-1 shot (0.57) is under it, so
 * heavy single shots keep their full kick. Kills, hurts and explosions still go to 1.
 */
export const FIRE_TRAUMA_CAP = Math.sqrt(0.35);
/** Shots per second at and below which each shot adds its full trauma. */
const FULL_KICK_RATE = 4;

/** Shake amount (0..1) for a trauma level. */
export function shakeOf(trauma: number): number {
  return trauma * trauma;
}

/**
 * Trauma after one shot from a gun firing `rate` shots/s with `kick` (0..1): adds
 * (0.12 + 0.45·kick) × min(1, 4 / rate), up to FIRE_TRAUMA_CAP; never lowers it.
 */
export function fireTrauma(trauma: number, kick: number, rate: number): number {
  const scale = rate > FULL_KICK_RATE ? FULL_KICK_RATE / rate : 1;
  const gain = (0.12 + 0.45 * kick) * scale;
  return Math.max(trauma, Math.min(FIRE_TRAUMA_CAP, trauma + gain));
}

/** Trauma after `dt` seconds of decay. */
export function decayTrauma(trauma: number, dt: number): number {
  return Math.max(0, trauma - SHAKE_DECAY * dt);
}

/** Seconds a damage number keeps absorbing new hits on the same target after its last hit. */
export const NUMBER_MERGE_S = 0.15;
/** A merged number (a continuous beam) stops absorbing hits this long after it appeared; the next hit starts a new one. */
export const NUMBER_MAX_AGE_S = 0.6;
/** Seconds a number lives after its last hit. */
export const NUMBER_LIFE_S = 0.8;

/** Whether a hit merges into a number `age` s old whose last hit was `sinceHit` s ago. */
export function canMergeNumber(age: number, sinceHit: number): boolean {
  return sinceHit < NUMBER_MERGE_S && age < NUMBER_MAX_AGE_S;
}

/** A number's opacity `sinceHit` s after its last hit: full for two thirds of its life, then down to 0. */
export function numberOpacity(sinceHit: number): number {
  return Math.max(0, Math.min(1, 3 * (1 - sinceHit / NUMBER_LIFE_S)));
}

/**
 * Robot surface distance (m) from the camera at and under which it is fully faded.
 * Kept short: a melee robot attacks from about a metre, and must read as solid there.
 */
export const CLOSE_FADE_NEAR_M = 0.5;
/** Surface distance (m) from which a robot is fully opaque again. */
export const CLOSE_FADE_FAR_M = 1.1;
/** Opacity of a robot in contact with the camera. */
export const CLOSE_FADE_MIN = 0.45;

/** Opacity factor for a robot whose surface is `surfaceDist` m from the camera (smoothstep between the two distances). */
export function closeFade(surfaceDist: number): number {
  if (surfaceDist >= CLOSE_FADE_FAR_M) return 1;
  if (surfaceDist <= CLOSE_FADE_NEAR_M) return CLOSE_FADE_MIN;
  const u = (surfaceDist - CLOSE_FADE_NEAR_M) / (CLOSE_FADE_FAR_M - CLOSE_FADE_NEAR_M);
  return CLOSE_FADE_MIN + (1 - CLOSE_FADE_MIN) * u * u * (3 - 2 * u);
}

/** A fireball puff whose surface is this far (m) or more from the eye is drawn at full strength. */
export const PUFF_NEAR_M = 2.5;
/** Strength of a puff the eye is inside (additive puffs stacked over the camera white out the screen). */
export const PUFF_INSIDE = 0.15;

/**
 * Brightness factor for an additive explosion puff whose surface is `gap` m from the
 * eye (negative: the eye is inside it): 1 from PUFF_NEAR_M out, down to PUFF_INSIDE
 * once the eye is a metre inside, smoothstep between.
 */
export function puffNearFade(gap: number): number {
  if (gap >= PUFF_NEAR_M) return 1;
  if (gap <= -1) return PUFF_INSIDE;
  const u = (gap + 1) / (PUFF_NEAR_M + 1);
  return PUFF_INSIDE + (1 - PUFF_INSIDE) * u * u * (3 - 2 * u);
}

/** A zone's ring fades out over its last ZONE_FADE_S seconds. */
export const ZONE_FADE_S = 0.5;

/** Opacity factor for a zone with `secondsLeft`. */
export function zoneOpacity(secondsLeft: number): number {
  return Math.max(0, Math.min(1, secondsLeft / ZONE_FADE_S));
}
