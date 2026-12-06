// Room reverbs, generated: a stereo impulse response per acoustic, built from a
// seeded generator (no recordings). Each room theme maps to one acoustic:
//
//   metal   a small hard room: early reflections packed in the first 30 ms,
//           a short bright tail with a few metallic resonances ringing in it
//   open    sandstone under the sky: a late slap off far walls, sparse, a mid
//           tail that darkens as it goes
//   cavern  dark and big: long, heavily damped highs, a low resonant bloom
//   range   the practice range: small and neutral
//
// The tail is decaying noise through a low-pass that closes over time (highs die
// first, as in real rooms), different noise per ear for width, faded in after
// the pre-delay and out at the end so the convolver never clicks. Normalised to
// unit energy: the bus sends set how wet each bus is (mix.ts).

import { Biquad, seededRand } from './dsp';

export type Acoustic = 'metal' | 'open' | 'cavern' | 'range';

export interface AcousticSpec {
  /** Seconds for the tail to fall 60 dB. */
  rt60: number;
  predelayS: number;
  /** Early reflections: how many, over how long after the pre-delay. */
  early: number;
  earlySpreadS: number;
  /** Tail low-pass: starts at brightHz and closes to dampHz by the end. */
  brightHz: number;
  dampHz: number;
  /** Resonances ringing in the tail: [Hz, Q]; and how much of them. */
  modes: [number, number][];
  modeMix: number;
  /** 1 = dense smooth tail; higher = sparser, grainier (an open space). */
  sparse: number;
  /** Return level, linear (the reverb's own fader, after the per-bus sends). */
  wet: number;
}

export const ACOUSTICS: Record<Acoustic, AcousticSpec> = {
  metal: { rt60: 0.55, predelayS: 0.005, early: 14, earlySpreadS: 0.03, brightHz: 9000, dampHz: 4500, modes: [[392, 9], [933, 11], [1761, 12]], modeMix: 0.35, sparse: 1, wet: 0.7 },
  open: { rt60: 0.95, predelayS: 0.04, early: 5, earlySpreadS: 0.14, brightHz: 6000, dampHz: 1600, modes: [], modeMix: 0, sparse: 2, wet: 0.55 },
  cavern: { rt60: 1.35, predelayS: 0.022, early: 9, earlySpreadS: 0.09, brightHz: 3500, dampHz: 700, modes: [[98, 3], [147, 3]], modeMix: 0.25, sparse: 1, wet: 0.75 },
  range: { rt60: 0.7, predelayS: 0.018, early: 6, earlySpreadS: 0.06, brightHz: 7000, dampHz: 2500, modes: [], modeMix: 0, sparse: 1.4, wet: 0.45 },
};

/** The acoustic of a room theme (render/theme.ts names). */
export function acousticOf(theme: string): Acoustic {
  switch (theme) {
    case 'mint': case 'toxic': case 'neon': return 'metal';
    case 'dust': case 'dusk': case 'snow': return 'open';
    case 'lava': case 'boss': return 'cavern';
    default: return 'range';
  }
}

/** Impulse length, seconds: the tail to −60 dB plus a little, capped at 3 s. */
export const impulseSeconds = (a: AcousticSpec) => Math.min(3, a.predelayS + a.rt60 * 1.1);

/** A stereo impulse response for acoustic `ac` at `sr`, seeded. */
export function impulse(ac: Acoustic, sr: number, seed = 7): [Float32Array, Float32Array] {
  const spec = ACOUSTICS[ac];
  const n = Math.ceil(impulseSeconds(spec) * sr);
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const pre = Math.round(spec.predelayS * sr);
  for (let ch = 0; ch < 2; ch++) {
    const rand = seededRand(seed * 31 + ch * 977 + ac.length);
    const buf = out[ch]!;
    // Late tail.
    let lp = 0;
    const fadeIn = Math.round(0.006 * sr);
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr;
      const life = t / Math.max(1e-3, n / sr - spec.predelayS);
      const cut = spec.brightHz * (spec.dampHz / spec.brightHz) ** Math.min(1, life);
      const a = 1 - Math.exp((-2 * Math.PI * cut) / sr);
      let w = rand() * 2 - 1;
      if (spec.sparse > 1) w = Math.sign(w) * Math.abs(w) ** (1 + 2 * (spec.sparse - 1));
      lp += a * (w - lp);
      const env = Math.exp((-6.9078 * t) / spec.rt60);
      const fin = i - pre < fadeIn ? (i - pre) / fadeIn : 1;
      buf[i] = lp * env * fin;
    }
    // Resonant modes ringing in the tail.
    if (spec.modes.length > 0 && spec.modeMix > 0) {
      const ring = new Float32Array(n);
      for (const [f, q] of spec.modes) {
        const bq = new Biquad('bandpass', sr, f, q);
        for (let i = 0; i < n; i++) ring[i]! += bq.tick(buf[i]!);
      }
      for (let i = 0; i < n; i++) buf[i] = buf[i]! * (1 - spec.modeMix) + ring[i]! * spec.modeMix * 3;
    }
    // Early reflections: discrete taps, falling in level, signs and times different per ear.
    for (let k = 0; k < spec.early; k++) {
      const t = spec.predelayS + (spec.earlySpreadS * (k + rand())) / spec.early;
      const i = Math.round(t * sr);
      if (i >= n) continue;
      const amp = (0.9 - (0.6 * k) / Math.max(1, spec.early)) * (rand() < 0.5 ? -1 : 1) * 0.35;
      // A 3-sample smeared tap rather than a single sample (softer, no fizz).
      for (let d = -1; d <= 1; d++) if (i + d >= 0 && i + d < n) buf[i + d]! += amp * (d === 0 ? 0.6 : 0.2);
    }
    // Fade the last 8% out to exactly zero.
    const fo = Math.max(1, Math.round(n * 0.08));
    for (let i = n - fo; i < n; i++) buf[i]! *= 0.5 + 0.5 * Math.cos((Math.PI * (i - (n - fo))) / fo);
    buf[n - 1] = 0;
  }
  // Unit energy across both ears.
  let e = 0;
  for (const b of out) for (let i = 0; i < n; i++) e += b[i]! * b[i]!;
  const g = 1 / Math.sqrt(Math.max(1e-12, e / 2));
  for (const b of out) for (let i = 0; i < n; i++) b[i]! *= g;
  return out;
}
