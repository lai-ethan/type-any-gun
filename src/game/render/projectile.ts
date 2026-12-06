// Pure numbers behind the projectile looks (shots.ts): the curling trail a
// homing, orbiting, boomerang or bouncing shot leaves (a bounded history of
// points per shot), stretch by speed, squash on a bounce, the pulse of a
// glowing head, and the piercing lance's after-images. No three.js.

/** Points kept per shot for its curling trail. */
export const TRAIL_POINTS = 10;
/** A new trail point is laid once the shot has moved this far from the last one, m. */
export const TRAIL_STEP_M = 0.35;
/** A trail is never drawn longer than this, m. */
export const TRAIL_MAX_M = 5;

const SA = [0, 0, 0];
const SB = [0, 0, 0];

/**
 * Per-shot point history in flat typed arrays (no allocation after construction):
 * `slots` shots × TRAIL_POINTS points, newest first when read.
 */
export class TrailHistory {
  private readonly pts: Float32Array;
  private readonly head: Int16Array;
  private readonly n: Int16Array;

  constructor(readonly slots: number) {
    this.pts = new Float32Array(slots * TRAIL_POINTS * 3);
    this.head = new Int16Array(slots);
    this.n = new Int16Array(slots);
  }

  reset(slot: number): void {
    this.n[slot] = 0;
    this.head[slot] = 0;
  }

  /** Lays a point at (x, y, z) if the shot has moved TRAIL_STEP_M since the last one (or none yet). */
  push(slot: number, x: number, y: number, z: number): void {
    const n = this.n[slot]!;
    const base = slot * TRAIL_POINTS * 3;
    if (n > 0) {
      const h = base + this.head[slot]! * 3;
      const dx = x - this.pts[h]!, dy = y - this.pts[h + 1]!, dz = z - this.pts[h + 2]!;
      if (dx * dx + dy * dy + dz * dz < TRAIL_STEP_M * TRAIL_STEP_M) return;
      this.head[slot] = (this.head[slot]! + 1) % TRAIL_POINTS;
    }
    const h = base + this.head[slot]! * 3;
    this.pts[h] = x; this.pts[h + 1] = y; this.pts[h + 2] = z;
    if (n < TRAIL_POINTS) this.n[slot] = n + 1;
  }

  /** Points held for `slot`. */
  count(slot: number): number {
    return this.n[slot]!;
  }

  /** The `i`th newest point of `slot` (0 = newest) into `out` [x, y, z]. */
  point(slot: number, i: number, out: number[]): void {
    const k = (this.head[slot]! - i + TRAIL_POINTS * 4) % TRAIL_POINTS;
    const h = slot * TRAIL_POINTS * 3 + k * 3;
    out[0] = this.pts[h]!; out[1] = this.pts[h + 1]!; out[2] = this.pts[h + 2]!;
  }

  /** Length of `slot`'s trail as drawn (capped at TRAIL_MAX_M). */
  length(slot: number): number {
    const a = SA, b = SB;
    let len = 0;
    const n = this.n[slot]!;
    for (let i = 1; i < n; i++) {
      this.point(slot, i - 1, a);
      this.point(slot, i, b);
      len += Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
      if (len >= TRAIL_MAX_M) return TRAIL_MAX_M;
    }
    return len;
  }
}

/** Seconds a bounce squash lasts. */
export const BOUNCE_SQUASH_S = 0.16;

/**
 * Scale along the bounce normal `t` s after a bounce: flattened to 55% at the moment of
 * contact, springing back by BOUNCE_SQUASH_S with a small overshoot; 1 otherwise. Draw
 * the bulge across the normal as 1/√squash so the volume holds.
 */
export function bounceSquash(t: number): number {
  if (!(t >= 0) || t >= BOUNCE_SQUASH_S) return 1;
  const u = t / BOUNCE_SQUASH_S;
  const squash = 1 - 0.45 * (1 - u) * Math.cos(u * Math.PI * 1.5);
  return Math.max(0.4, Math.min(1.3, squash));
}

/** Stretch along the flight for a shot at `speed` m/s: 1 when slow, up to 2.2 for a very fast round. */
export function speedStretch(speed: number): number {
  if (!(speed > 0)) return 1;
  return 1 + Math.min(1.2, speed * 0.012);
}

/** Longest a stream drop is drawn (m), and how far past the next drop it reaches (its tapered ends overlap). */
export const STREAM_DROP_MAX_M = 3.2;
export const STREAM_OVERLAP = 1.15;

/**
 * How long (m) one drop of a stream is drawn: a little past the next drop (`speed` / `rate` behind), so the
 * tapered drops overlap and the stream reads as one unbroken pour; 0 when nothing flows.
 */
export function streamDropLength(speed: number, rate: number): number {
  if (!(speed > 0) || !(rate > 0)) return 0;
  return Math.min(STREAM_DROP_MAX_M, STREAM_OVERLAP * (speed / rate));
}

/** A glowing head's brightness pulse (0.75..1.25), offset per shot so a volley shimmers. */
export function headPulse(time: number, id: number, hz = 7): number {
  return 1 + 0.25 * Math.sin(time * hz * Math.PI * 2 + id * 1.7);
}

/** After-images behind a piercing lance. */
export const PIERCE_ECHOES = 3;

/** Distance (m) between a piercing lance's after-images, for a shot at `speed` of radius `rad`. */
export function pierceGap(speed: number, rad: number): number {
  return Math.max(rad * 2.2, Math.min(1.4, speed * 0.016));
}

/** Scale and brightness of the `k`th (1-based) after-image. */
export function pierceEchoScale(k: number): number { return Math.max(0.3, 1 - 0.2 * k); }
export function pierceEchoBright(k: number): number { return Math.max(0.1, 0.7 - 0.2 * k); }

/** Blink rate (Hz) of a stuck sticky shot `age` s into a life of `life` s: 3, rising to 12 as it nears the end. */
export function stickyHz(age: number, life: number): number {
  const u = Math.max(0, Math.min(1, age / Math.max(0.1, life)));
  return 3 + 9 * u * u;
}

/** Whether a stuck sticky shot's light is on (blinking at stickyHz). */
export function stickyOn(age: number, life: number): boolean {
  return Math.sin(age * stickyHz(age, life) * Math.PI * 2) > -0.1;
}

/** Spin rate (rad/s) of a boomerang shot of radius `rad`: fast, a little slower for big ones. */
export function boomerangSpin(rad: number): number {
  return Math.max(14, 26 - rad * 10);
}
