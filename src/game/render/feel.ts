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

/**
 * Damage numbers never read under these glyph heights on screen (px), however far the enemy: a plain hit, a big
 * one (NUMBER_BIG), a weak-point hit (drawn in hot gold). Near ones keep their world size (bigger than this).
 */
export const NUMBER_MIN_PX = 13;
export const NUMBER_BIG_MIN_PX = 16;
export const NUMBER_CRIT_MIN_PX = 21;
/** A number's digits fill this share of its sprite's width (the canvas card is 2:1, its glyphs ~0.52 of the height). */
export const NUMBER_GLYPH_SHARE = 0.26;
/**
 * The sprite width (m) for a damage number whose world width is `worldS`, `dist` m from the eye in a view `viewH` px
 * tall with a vertical FOV of `fovDeg`: grown so its digits are at least `minPx` tall on screen.
 */
export function numberScale(worldS: number, dist: number, fovDeg: number, viewH: number, minPx: number): number {
  const t = Math.tan((Math.max(1, fovDeg) * Math.PI) / 360);
  const ppm = Math.max(1, viewH) / (2 * t * Math.max(0.1, dist));
  return Math.max(worldS, minPx / (NUMBER_GLYPH_SHARE * ppm));
}
/** A target's older number, when a new one starts on it, jumps this far through its life (it fades out at once). */
export const NUMBER_STALE_SHARE = 0.85;
/** At most this many damage numbers show at once: past it a hit merges into its target's number, however old. */
export const NUMBERS_SHOWN_MAX = 8;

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
export const PUFF_NEAR_M = 4;
/** Strength of a puff the eye is inside (additive puffs stacked over the camera white out the screen). */
export const PUFF_INSIDE = 0.05;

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

/** After this long (s) a fireball puff on the line of sight starts to thin, so the target shows through. */
export const PUFF_CENTRE_HOLD_S = 0.08;
/** Puffs within this angle (rad) of the view axis thin the most; the fade eases out to twice it. */
export const PUFF_CENTRE_RAD = 0.22;
/** Strength of a puff dead on the crosshair once it has thinned. */
export const PUFF_CENTRE_MIN = 0.08;

/**
 * Brightness factor for an additive explosion puff `ageS` old whose centre is `off` rad
 * from the view axis: the flash reads at full strength, then a fireball over the crosshair
 * thins (down to PUFF_CENTRE_MIN over 0.1 s) so a blast at a boss does not hide the boss.
 */
export function puffCentreFade(off: number, ageS: number): number {
  if (ageS <= PUFF_CENTRE_HOLD_S || off >= PUFF_CENTRE_RAD * 2) return 1;
  const t = Math.min(1, (ageS - PUFF_CENTRE_HOLD_S) / 0.1);
  const near = off <= PUFF_CENTRE_RAD ? 1 : 1 - (off - PUFF_CENTRE_RAD) / PUFF_CENTRE_RAD;
  return 1 - (1 - PUFF_CENTRE_MIN) * t * near;
}

/** Explosion smoke billowing over the crosshair is drawn this much smaller (its spread is unchanged). */
export const SMOKE_CENTRE_SCALE = 0.6;

/** A puff's peak brightness (additive; above ~1 two overlapping puffs already clip to a flat white). */
export const PUFF_PEAK = 0.8;
/** Live puffs up to this many draw at full brightness; past it every puff dims so the stack stays readable. */
export const PUFF_CROWD = 36;

/** Brightness factor for every puff when `live` are on screen together: 1 up to PUFF_CROWD, then √(PUFF_CROWD / live). */
export function puffCrowdFade(live: number): number {
  return live > PUFF_CROWD ? Math.sqrt(PUFF_CROWD / live) : 1;
}

/**
 * Fraction (0.25..1) of a new explosion's fireball puffs, smoke and embers to spawn
 * when `live` puffs are already up: overlapping blasts (a bomb shotgun's pellets)
 * share one budget instead of stacking layer on layer.
 */
export function blastBudget(live: number): number {
  return Math.max(0.25, Math.min(1, 1 - (live - 20) / 120));
}

/** The explosion's opening flash lasts this long (s): additive, under 100 ms. */
export const BLAST_FLASH_S = 0.075;

/** A fireball is never drawn wider than this on screen (radians of its radius), however close it goes off. */
export const BLAST_MAX_ANGLE = 0.32;

/**
 * Drawn size factor for an explosion of radius `r` m at `dist` m: blastScale's boost far
 * away, and up close shrunk so the fireball's radius covers at most BLAST_MAX_ANGLE
 * (never below a quarter of its size: a point-blank blast still reads as a blast).
 */
export function blastDrawScale(r: number, dist: number): number {
  if (!(r > 0)) return 1;
  const boost = blastScale(r, dist);
  const cap = (BLAST_MAX_ANGLE * Math.max(0, Number.isFinite(dist) ? dist : 0)) / r;
  return Math.max(0.25, Math.min(boost, cap));
}

/** A zone's ring fades out over its last ZONE_FADE_S seconds. */
export const ZONE_FADE_S = 0.5;

/** Opacity factor for a zone with `secondsLeft`. */
export function zoneOpacity(secondsLeft: number): number {
  return Math.max(0, Math.min(1, secondsLeft / ZONE_FADE_S));
}

// ---------------------------------------------------------------- on-screen size

/**
 * Scale factor (≤ 1) that keeps an object of `size` m, `dist` m from the eye, no
 * wider on screen than `maxAngle` radians: debris flying past the camera stays a
 * chunk, not a wall.
 */
export function screenSizeClamp(size: number, dist: number, maxAngle: number): number {
  if (!(size > 0)) return 1;
  const most = Math.max(0, dist) * maxAngle;
  return size > most ? most / size : 1;
}

/** Explosions never look smaller on screen than this (radians of fireball radius). */
export const BLAST_MIN_ANGLE = 0.15;
/** ... nor grow past this many times their real size to get there. */
export const BLAST_MAX_BOOST = 2.6;

/**
 * Size boost for an explosion of radius `r` m seen from `dist` m: 1 up close (the
 * real radius), growing with distance so a blast at 15–30 m still reads as big as
 * its damage, capped at BLAST_MAX_BOOST.
 */
export function blastScale(r: number, dist: number): number {
  if (!(r > 0) || !(dist > 0)) return 1;
  const want = (BLAST_MIN_ANGLE * dist) / r;
  return Math.max(1, Math.min(BLAST_MAX_BOOST, want));
}

// ---------------------------------------------------------------- enemy readability

/** From this far out an enemy starts to glow a little and wear an outline; full by ENEMY_FAR_M. */
export const ENEMY_NEAR_M = 7;
export const ENEMY_FAR_M = 30;

/** 0..1: how far an enemy at `dist` m is into the far range (smoothstep). Drives its emissive lift and outline. */
export function enemyFar01(dist: number): number {
  if (!(dist > ENEMY_NEAR_M)) return 0;
  if (dist >= ENEMY_FAR_M) return 1;
  const u = (dist - ENEMY_NEAR_M) / (ENEMY_FAR_M - ENEMY_NEAR_M);
  return u * u * (3 - 2 * u);
}

/** Outline thickness in metres for an enemy `dist` m away: about OUTLINE_PX pixels at a 768 px tall view. */
export const OUTLINE_RAD = 0.0042;
export function outlineMetres(dist: number): number {
  return Math.max(0.012, Math.max(0, dist) * OUTLINE_RAD);
}

// ---------------------------------------------------------------- clutter

/**
 * How busy the screen is, 0..1, from the player's own live shots: nothing under CLUTTER_FROM, full from CLUTTER_FULL
 * (a stacked minigun with barrels and splits keeps 150+ in the air). Effects thin out with it so enemies stay readable.
 */
export const CLUTTER_FROM = 24;
export const CLUTTER_FULL = 140;
export function clutter01(playerShots: number): number {
  const n = Number.isFinite(playerShots) ? playerShots : 0;
  if (n <= CLUTTER_FROM) return 0;
  return Math.min(1, (n - CLUTTER_FROM) / (CLUTTER_FULL - CLUTTER_FROM));
}
/** Own-shot trails (their particles a frame, their ribbon's length) × this at clutter `c`: at full clutter about a third. */
export function trailScale(c: number): number {
  return 1 - 0.65 * Math.max(0, Math.min(1, c));
}
/** Own-shot ribbons are this much thinner at clutter `c`. */
export function trailWidth(c: number): number {
  return 1 - 0.5 * Math.max(0, Math.min(1, c));
}
/**
 * The screen's own effect particles (sparks and smoke) alive at once: from CROWD_FROM the screen counts as busy, and from
 * CROWD_N new ones are drawn at CROWD_ALPHA opacity at most (and live shorter, effectLife), so the gun's own sparks
 * never bury an enemy or a warning.
 */
export const CROWD_FROM = 160;
export const CROWD_N = 360;
export const CROWD_ALPHA = 0.4;
/** How crowded the screen is with effect particles, 0..1 (1 from CROWD_N alive). */
export function crowd01(liveParticles: number): number {
  const n = Number.isFinite(liveParticles) ? liveParticles : 0;
  if (n <= CROWD_FROM) return 0;
  return Math.min(1, (n - CROWD_FROM) / (CROWD_N - CROWD_FROM));
}
/** A new particle's opacity at crowd `c` (crowd01): 1 on a quiet screen, CROWD_ALPHA once crowded. */
export function crowdAlpha(c: number): number {
  return 1 - (1 - CROWD_ALPHA) * Math.max(0, Math.min(1, c));
}
/**
 * Chain lightning, beams and blasts drawn this many times a second or fewer keep their full size and time; past it each
 * is drawn smaller and shorter (rateScale), down to RATE_MIN_SCALE from RATE_FULL a second.
 */
export const RATE_FROM = 3;
export const RATE_FULL = 18;
export const RATE_MIN_SCALE = 0.35;
/** Size and duration × this for an effect drawn `perS` times a second (an exponential average). */
export function rateScale(perS: number): number {
  const r = Number.isFinite(perS) ? perS : 0;
  if (r <= RATE_FROM) return 1;
  return Math.max(RATE_MIN_SCALE, 1 - (1 - RATE_MIN_SCALE) * Math.min(1, (r - RATE_FROM) / (RATE_FULL - RATE_FROM)));
}
/** A per-second rate meter: `hit` adds one, `decay` (each frame) lets it fall off over RATE_TAU_S. */
export const RATE_TAU_S = 0.6;
export class RateMeter {
  perS = 0;
  hit(n = 1): void { this.perS += n / RATE_TAU_S; }
  decay(dt: number): void { this.perS *= Math.exp(-Math.max(0, dt) / RATE_TAU_S); }
}
/** Sparks and smoke live this share of their life at clutter `c` (fewer on screen at once). */
export function effectLife(c: number): number {
  return 1 - 0.5 * Math.max(0, Math.min(1, c));
}

// ---------------------------------------------------------------- hits and kills

/** Hit marker size (multiplier of its base size) for a hit of `damage`: 1 for a scratch, up to 1.8 for a big hit. */
export function hitMarkerScale(damage: number): number {
  const d = Math.max(0, Number.isFinite(damage) ? damage : 0);
  return 1 + 0.8 * Math.min(1, Math.sqrt(d / 80));
}

/** Seconds a kill slows the rendered effects (not the sim), and how slow (fraction of real time). */
export const HIT_STOP_S = 0.055;
export const HIT_STOP_SCALE = 0.12;

/** Render time scale `left` seconds into nothing (0 left = normal speed). */
export function hitStopScale(left: number): number {
  return left > 0 ? HIT_STOP_SCALE : 1;
}

/** A boss's death: the effects slow to BOSS_SLOW_SCALE and ease back to full speed over BOSS_SLOW_S (presentation only; the sim is never slowed). */
export const BOSS_SLOW_S = 1.4;
export const BOSS_SLOW_SCALE = 0.22;
/** Render time scale `left` seconds before a boss's slow-motion beat ends (0 = normal speed). */
export function bossSlowScale(left: number): number {
  if (left <= 0) return 1;
  const k = Math.min(1, left / BOSS_SLOW_S);
  // Held slow for the first half, then eased back.
  const e = k > 0.5 ? 1 : (k / 0.5) * (k / 0.5) * (3 - 2 * (k / 0.5));
  return 1 + (BOSS_SLOW_SCALE - 1) * e;
}

/** Kills closer together than this chain into a multi-kill. */
export const MULTI_KILL_S = 0.75;
const MULTI_NAMES = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'MEGA KILL'];

/** The callout for `n` kills in a chain ('' for one); past five it reads "RAMPAGE ×n". */
export function multiKillName(n: number): string {
  if (n < 2) return '';
  return n < MULTI_NAMES.length ? MULTI_NAMES[n]! : `RAMPAGE ×${n}`;
}

/** Counts kills that come within MULTI_KILL_S of each other. */
export class MultiKill {
  count = 0;
  private since = Infinity;

  /** A kill: returns the chain length so far (1 for a lone kill). */
  kill(): number {
    this.count = this.since < MULTI_KILL_S ? this.count + 1 : 1;
    this.since = 0;
    return this.count;
  }

  step(dt: number): void {
    this.since += Math.max(0, dt);
    if (this.since >= MULTI_KILL_S) this.count = 0;
  }

  reset(): void {
    this.count = 0;
    this.since = Infinity;
  }
}
