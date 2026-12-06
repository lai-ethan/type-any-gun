// Keyframe curves for authored viewmodel motion (gunview.ts): a track is a flat
// list of [time, value, time, value, ...] with times rising from 0 to 1 (a
// fraction of the clip's length); between keys it eases with the shape of the
// key it is heading to. Pure: no three.js, no DOM, no clock, no allocation when
// sampled.

/** How a segment eases toward its end key. */
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'step';

export interface Track {
  /** [t0, v0, t1, v1, ...], t rising, in 0..1. */
  readonly keys: readonly number[];
  /** Ease per segment (segment i runs from key i to key i + 1); missing ones are 'inOut'. */
  readonly ease?: readonly Ease[];
}

/** Applies `e` to u in 0..1. */
export function ease(e: Ease, u: number): number {
  const x = u < 0 ? 0 : u > 1 ? 1 : u;
  switch (e) {
    case 'linear': return x;
    case 'in': return x * x * x;
    case 'out': { const v = 1 - x; return 1 - v * v * v; }
    case 'step': return x < 1 ? 0 : 1;
    default: return x * x * (3 - 2 * x);
  }
}

/** A track from key pairs, e.g. track([0, 0, 0.2, 1, 1, 0], ['out', 'inOut']). */
export function track(keys: readonly number[], eases?: readonly Ease[]): Track {
  if (keys.length < 2 || keys.length % 2 !== 0) throw new Error('track: keys come in [t, v] pairs');
  for (let i = 2; i < keys.length; i += 2) if (!(keys[i]! >= keys[i - 2]!)) throw new Error('track: times must rise');
  return eases ? { keys, ease: eases } : { keys };
}

/** The track's value at `t` (0..1); held at the first and last keys outside them. */
export function sample(tr: Track, t: number): number {
  const k = tr.keys;
  const n = k.length >> 1;
  if (!(t > k[0]!)) return k[1]!;
  if (t >= k[(n - 1) * 2]!) return k[(n - 1) * 2 + 1]!;
  for (let i = 1; i < n; i++) {
    const t1 = k[i * 2]!;
    if (t <= t1) {
      const t0 = k[(i - 1) * 2]!;
      const v0 = k[(i - 1) * 2 + 1]!;
      const v1 = k[i * 2 + 1]!;
      const span = t1 - t0;
      const u = span > 1e-9 ? (t - t0) / span : 1;
      return v0 + (v1 - v0) * ease(tr.ease?.[i - 1] ?? 'inOut', u);
    }
  }
  return k[(n - 1) * 2 + 1]!;
}

/** A named set of tracks played together over `seconds`. */
export interface Clip<C extends string = string> {
  readonly seconds: number;
  readonly tracks: Partial<Record<C, Track>>;
}

/** A clip being played: progress in seconds, and whether it has run out. */
export class ClipPlayer<C extends string = string> {
  clip: Clip<C> | null = null;
  t = 0;
  /** Seconds the clip is stretched to (defaults to its own length). */
  length = 0;

  play(clip: Clip<C>, seconds = clip.seconds): void {
    this.clip = clip;
    this.t = 0;
    this.length = Math.max(1e-3, seconds);
  }

  stop(): void {
    this.clip = null;
  }

  /** Advances; returns the clip's progress 0..1 (or -1 when nothing plays). */
  step(dt: number): number {
    if (!this.clip) return -1;
    this.t += Math.max(0, dt);
    const u = this.t / this.length;
    if (u >= 1) { this.clip = null; return -1; }
    return u;
  }

  get playing(): boolean {
    return this.clip !== null;
  }

  /** Channel `c` at the current progress; 0 when nothing plays or the clip has no such track. */
  value(c: C): number {
    const tr = this.clip?.tracks[c];
    return tr ? sample(tr, Math.min(1, this.t / this.length)) : 0;
  }
}
