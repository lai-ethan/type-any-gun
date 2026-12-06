// A pure-JS model of the WebAudio graph the game builds, so the sound can be
// measured without ears or a browser: render a Sound (sounds.ts) to samples the
// way render/audio.ts plays it (same envelope curve, same filter maths, same
// frequency sweeps), run it through the bus compressors and the master limiter
// and soft clipper (mix.ts), and measure peaks, loudness, spectra and clicks.
//
// The filters follow the WebAudio spec's biquad formulas (lowpass/highpass Q in
// dB, bandpass Q plain), the compressor follows DynamicsCompressorNode's shape
// including its automatic make-up gain, and the envelopes follow
// setValueAtTime → linearRamp → exponentialRamp. Oscillators are band-limited
// with PolyBLEP as WebAudio's are. Randomness comes in as a function.

import type { Layer, Sound } from './sounds';

export type Rand = () => number;

/** mulberry32: a small seeded generator in [0, 1). */
export function seededRand(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ biquad

export type BiquadType = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

/** A biquad with the WebAudio spec's coefficient formulas (Q in dB for lowpass and highpass). */
export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(readonly type: BiquadType, private readonly sr: number, f: number, q = 1, gainDb = 0, private readonly specQ = true) {
    this.set(f, q, gainDb);
  }

  set(f: number, q: number, gainDb = 0): void {
    const nyq = this.sr / 2;
    const fr = Math.min(Math.max(f, 10), nyq * 0.999);
    const w0 = (2 * Math.PI * fr) / this.sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const A = 10 ** (gainDb / 40);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    switch (this.type) {
      case 'lowpass': case 'highpass': {
        const alpha = this.specQ ? sw / (2 * 10 ** (q / 20)) : sw / (2 * q);
        if (this.type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
        else { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
        a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
        break;
      }
      case 'bandpass': {
        const alpha = sw / (2 * Math.max(1e-4, q));
        b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
        break;
      }
      case 'peaking': {
        const alpha = sw / (2 * Math.max(1e-4, q));
        b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A;
        break;
      }
      case 'lowshelf': case 'highshelf': {
        const alpha = (sw / 2) * Math.SQRT2; // shelf slope S = 1
        const s = 2 * Math.sqrt(A) * alpha;
        if (this.type === 'lowshelf') {
          b0 = A * ((A + 1) - (A - 1) * cw + s); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - s);
          a0 = (A + 1) + (A - 1) * cw + s; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - s;
        } else {
          b0 = A * ((A + 1) + (A - 1) * cw + s); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s);
          a0 = (A + 1) - (A - 1) * cw + s; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s;
        }
        break;
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }

  tick(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }

  run(buf: Float32Array): Float32Array {
    for (let i = 0; i < buf.length; i++) buf[i] = this.tick(buf[i]!);
    return buf;
  }
}

// ------------------------------------------------------------------ layers and sounds

/** Gain of a layer's envelope `t` seconds after it starts (setValueAtTime → linearRamp → [hold] → exponentialRamp). */
export function envelopeAt(l: Pick<Layer, 'attack' | 'dur' | 'vol' | 'hold'>, t: number): number {
  const FLOOR = 0.0001;
  const a = Math.min(l.attack ?? 0.003, l.dur * 0.5);
  const hold = Math.min(l.hold ?? 0, Math.max(0, l.dur - a - 0.005));
  if (t < 0) return 0;
  if (t < a) return FLOOR + (l.vol - FLOOR) * (t / a);
  if (t < a + hold) return l.vol;
  const d0 = a + hold;
  if (t < l.dur) return l.vol * (FLOOR / l.vol) ** ((t - d0) / (l.dur - d0));
  return FLOOR;
}

/** Instantaneous frequency of an exponential sweep f0 → f1 over `dur`. */
const sweep = (f0: number, f1: number, dur: number, t: number) => (f0 === f1 || t <= 0 ? f0 : t >= dur ? f1 : f0 * (f1 / f0) ** (t / dur));

function polyBlep(t: number, dt: number): number {
  if (t < dt) { const x = t / dt; return x + x - x * x - 1; }
  if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; }
  return 0;
}

/** The length a layer sounds for, seconds (as render/audio.ts stops it). */
export const layerEnd = (l: Layer) => l.at + l.dur + 0.02;
export const soundLength = (s: Sound) => s.layers.reduce((m, l) => Math.max(m, layerEnd(l)), 0);

/** Adds layer `l` into `out` (mono) starting `offsetS` seconds in. */
export function renderLayer(l: Layer, sr: number, out: Float32Array, offsetS: number, rand: Rand): void {
  const start = Math.round((offsetS + l.at) * sr);
  const n = Math.round((l.dur + 0.02) * sr);
  const det = 2 ** ((l.detune ?? 0) / 1200);
  if (l.src === 'osc') {
    const lp = l.lp ? new Biquad('lowpass', sr, l.lp, 0) : null;
    let ph = 0;
    let mph = 0;
    let tri = 0;
    for (let i = 0; i < n; i++) {
      const j = start + i;
      if (j < 0) continue;
      if (j >= out.length) break;
      const t = i / sr;
      const base = sweep(l.f0, l.f1, l.dur, t) * det;
      let f = base;
      if (l.fm) {
        // Modulator at base × ratio into the carrier's frequency, depth index × base Hz.
        f = base + l.fm.index * base * Math.sin(2 * Math.PI * mph);
        mph += (base * l.fm.ratio) / sr;
        mph -= Math.floor(mph);
      }
      const dt = Math.min(0.5, Math.abs(f) / sr);
      let v: number;
      switch (l.wave ?? 'sine') {
        case 'sine': v = Math.sin(2 * Math.PI * ph); break;
        case 'sawtooth': v = 2 * ph - 1 - polyBlep(ph, dt); break;
        case 'square': {
          v = (ph < 0.5 ? 1 : -1) + polyBlep(ph, dt) - polyBlep((ph + 0.5) % 1, dt);
          break;
        }
        case 'triangle': {
          // Integrated band-limited square (leaky), scaled to ±1.
          const sq = (ph < 0.5 ? 1 : -1) + polyBlep(ph, dt) - polyBlep((ph + 0.5) % 1, dt);
          tri = 0.999 * tri + 4 * dt * sq;
          v = tri;
          break;
        }
      }
      out[j]! += (lp ? lp.tick(v) : v) * envelopeAt(l, t);
      ph += f / sr;
      ph -= Math.floor(ph);
    }
    return;
  }
  // Filtered noise; the filter frequency sweeps exponentially, coefficients refreshed every 16 samples.
  const bq = new Biquad(l.filter ?? 'lowpass', sr, l.f0, l.q ?? 1);
  for (let i = 0; i < n; i++) {
    const j = start + i;
    const t = i / sr;
    if ((i & 15) === 0 && l.f0 !== l.f1) bq.set(sweep(l.f0, l.f1, l.dur, t), l.q ?? 1);
    const y = bq.tick(rand() * 2 - 1);
    if (j < 0) continue;
    if (j >= out.length) break;
    out[j]! += y * envelopeAt(l, t);
  }
}

/** A sound rendered mono at `sr`, `gain` applied, with `padS` silence after it. */
export function renderSound(s: Sound, sr: number, rand: Rand, gain = 1, padS = 0.02): Float32Array {
  const out = new Float32Array(Math.ceil((soundLength(s) + padS) * sr));
  for (const l of s.layers) renderLayer(l, sr, out, 0, rand);
  if (gain !== 1) for (let i = 0; i < out.length; i++) out[i]! *= gain;
  return out;
}

/** Mixes `src` into `dst` at `offsetS`, times `gain`. */
export function mixInto(dst: Float32Array, src: Float32Array, sr: number, offsetS: number, gain = 1): void {
  const o = Math.round(offsetS * sr);
  for (let i = 0; i < src.length; i++) {
    const j = o + i;
    if (j < 0) continue;
    if (j >= dst.length) break;
    dst[j]! += src[i]! * gain;
  }
}

// ------------------------------------------------------------------ dynamics

export interface CompressorParams { threshold: number; knee: number; ratio: number; attack: number; release: number }

const db = (x: number) => 20 * Math.log10(Math.max(1e-12, x));
const undb = (d: number) => 10 ** (d / 20);

/** The compressor's static curve: output level (dB) for an input level (dB). */
export function compressorCurve(p: CompressorParams, inDb: number): number {
  const lo = p.threshold - p.knee / 2;
  const hi = p.threshold + p.knee / 2;
  if (inDb <= lo) return inDb;
  if (inDb >= hi || p.knee <= 0) return p.threshold + (inDb - p.threshold) / p.ratio;
  const x = inDb - lo;
  return inDb + ((1 / p.ratio - 1) * x * x) / (2 * p.knee);
}

/** DynamicsCompressorNode's automatic make-up gain: (1 / gain at 0 dBFS) ^ 0.6. */
export function compressorMakeup(p: CompressorParams): number {
  return (1 / undb(compressorCurve(p, 0))) ** 0.6;
}

/** DynamicsCompressorNode's built-in look-ahead (Chromium and Firefox delay the signal 6 ms behind the detector). */
export const COMPRESSOR_LOOKAHEAD_S = 0.006;

/**
 * Runs a compressor over channels in place (linked peak detector, look-ahead
 * delay, make-up gain), shaped like DynamicsCompressorNode. The output is delayed
 * by the look-ahead, as the node's is.
 */
export function compress(chs: Float32Array[], sr: number, p: CompressorParams, lookaheadS = COMPRESSOR_LOOKAHEAD_S): void {
  const aC = Math.exp(-1 / (Math.max(1e-4, p.attack) * sr));
  const rC = Math.exp(-1 / (Math.max(1e-4, p.release) * sr));
  const makeup = compressorMakeup(p);
  const L = Math.max(0, Math.round(lookaheadS * sr));
  let grDb = 0;
  const n = chs[0]!.length;
  const src = chs.map((c) => Float32Array.from(c));
  for (let i = 0; i < n; i++) {
    let pk = 0;
    for (const c of src) pk = Math.max(pk, Math.abs(c[i]!));
    const x = db(pk);
    const want = compressorCurve(p, x) - x; // ≤ 0
    grDb = want < grDb ? aC * grDb + (1 - aC) * want : rC * grDb + (1 - rC) * want;
    const g = undb(grDb) * makeup;
    for (let k = 0; k < chs.length; k++) chs[k]![i] = i >= L ? src[k]![i - L]! * g : 0;
  }
}

/** The master soft clipper: linear below 60% of the ceiling, then a tanh knee that never passes `ceiling`. */
export function softClip(x: number, ceiling: number): number {
  const k = 0.6 * ceiling;
  const a = Math.abs(x);
  if (a <= k) return x;
  const y = k + (ceiling - k) * Math.tanh((a - k) / (ceiling - k));
  return x < 0 ? -y : y;
}

// ------------------------------------------------------------------ FFT and convolution

/** In-place radix-2 FFT (re, im length a power of two). */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi;
        re[a] = re[a]! + xr; im[a] = im[a]! + xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i]! /= n; im[i]! /= n; }
}

const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));

/** Linear convolution of x with h (FFT), length x + h - 1. ConvolverNode with normalize off does this. */
export function convolve(x: Float32Array, h: Float32Array): Float32Array {
  const n = pow2(x.length + h.length);
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(x); br.set(h);
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < n; i++) {
    const r = ar[i]! * br[i]! - ai[i]! * bi[i]!;
    ai[i] = ar[i]! * bi[i]! + ai[i]! * br[i]!;
    ar[i] = r;
  }
  fft(ar, ai, true);
  const out = new Float32Array(x.length + h.length - 1);
  for (let i = 0; i < out.length; i++) out[i] = ar[i]!;
  return out;
}

// ------------------------------------------------------------------ measurements

export function peak(buf: Float32Array): number {
  let m = 0;
  for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i]!));
  return m;
}
export const peakDb = (buf: Float32Array) => db(peak(buf));
export function rms(buf: Float32Array, from = 0, to = buf.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += buf[i]! * buf[i]!;
  return Math.sqrt(s / Math.max(1, to - from));
}
export const rmsDb = (buf: Float32Array, from?: number, to?: number) => db(rms(buf, from, to));

/** K-weighted (BS.1770 shape) copy of a signal. */
function kWeight(buf: Float32Array, sr: number): Float32Array {
  const out = Float32Array.from(buf);
  new Biquad('highshelf', sr, 1681, 0.707, 4, false).run(out);
  new Biquad('highpass', sr, 38, 0.5, 0, false).run(out);
  return out;
}

/**
 * Approximate loudness, LUFS-like: the loudest 400 ms K-weighted window (momentary max),
 * which is what a short game sound is judged by.
 */
export function momentaryLufs(buf: Float32Array, sr: number): number {
  const k = kWeight(buf, sr);
  const w = Math.max(1, Math.round(0.4 * sr));
  const hop = Math.max(1, Math.round(0.05 * sr));
  let best = 0;
  if (k.length <= w) {
    let s = 0;
    for (let i = 0; i < k.length; i++) s += k[i]! * k[i]!;
    best = s / w;
  } else {
    for (let i = 0; i + w <= k.length; i += hop) {
      let s = 0;
      for (let j = i; j < i + w; j++) s += k[j]! * k[j]!;
      best = Math.max(best, s / w);
    }
  }
  return -0.691 + 10 * Math.log10(Math.max(1e-12, best));
}

/** Power spectrum of the whole signal (zero-padded to a power of two), bin width sr / n. */
export function powerSpectrum(buf: Float32Array, sr: number): { power: Float64Array; binHz: number } {
  const n = pow2(buf.length);
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < buf.length; i++) re[i] = buf[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, buf.length - 1)));
  fft(re, im);
  const power = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) power[i] = re[i]! * re[i]! + im[i]! * im[i]!;
  return { power, binHz: sr / n };
}

/** Spectral centroid, Hz (magnitude weighted). */
export function centroid(buf: Float32Array, sr: number): number {
  const { power, binHz } = powerSpectrum(buf, sr);
  let a = 0, b = 0;
  for (let i = 1; i < power.length; i++) { const m = Math.sqrt(power[i]!); a += i * binHz * m; b += m; }
  return b > 0 ? a / b : 0;
}

/** Fraction of the signal's energy between lo and hi Hz. */
export function bandEnergy(buf: Float32Array, sr: number, lo: number, hi: number): number {
  const { power, binHz } = powerSpectrum(buf, sr);
  let inB = 0, all = 0;
  for (let i = 1; i < power.length; i++) {
    const f = i * binHz;
    all += power[i]!;
    if (f >= lo && f < hi) inB += power[i]!;
  }
  return all > 0 ? inB / all : 0;
}

/** Largest absolute sample in the first and the last `ms` of a buffer, relative to its peak. */
export function edgeLevels(buf: Float32Array, sr: number, ms = 1): { start: number; end: number } {
  const n = Math.max(1, Math.round((ms / 1000) * sr));
  const pk = Math.max(1e-12, peak(buf));
  let s = 0, e = 0;
  for (let i = 0; i < Math.min(n, buf.length); i++) s = Math.max(s, Math.abs(buf[i]!));
  for (let i = Math.max(0, buf.length - n); i < buf.length; i++) e = Math.max(e, Math.abs(buf[i]!));
  return { start: s / pk, end: e / pk };
}

/** Largest sample-to-sample jump in buf[from, to). */
export function maxStep(buf: Float32Array, from = 1, to = buf.length): number {
  let m = 0;
  for (let i = Math.max(1, from); i < Math.min(to, buf.length); i++) m = Math.max(m, Math.abs(buf[i]! - buf[i - 1]!));
  return m;
}

/** A percentile (0..1) of |Δsample| over a buffer. */
export function stepPercentile(buf: Float32Array, p: number): number {
  const d: number[] = [];
  for (let i = 1; i < buf.length; i++) d.push(Math.abs(buf[i]! - buf[i - 1]!));
  d.sort((a, b) => a - b);
  return d[Math.min(d.length - 1, Math.floor(p * d.length))] ?? 0;
}

/** Schroeder backward-integration RT60 (from the −5 to −25 dB slope, extrapolated), seconds. */
export function rt60(ir: Float32Array, sr: number): number {
  const e = new Float64Array(ir.length);
  let acc = 0;
  for (let i = ir.length - 1; i >= 0; i--) { acc += ir[i]! * ir[i]!; e[i] = acc; }
  const total = e[0]!;
  let t5 = -1, t25 = -1;
  for (let i = 0; i < e.length; i++) {
    const d = 10 * Math.log10(Math.max(1e-30, e[i]! / total));
    if (t5 < 0 && d <= -5) t5 = i / sr;
    if (t25 < 0 && d <= -25) { t25 = i / sr; break; }
  }
  if (t5 < 0 || t25 < 0) return ir.length / sr;
  return (t25 - t5) * 3;
}

/** Normalised cross-correlation of two equal-length signals at lag 0. */
export function correlation(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { ab += a[i]! * b[i]!; aa += a[i]! * a[i]!; bb += b[i]! * b[i]!; }
  return ab / Math.sqrt(Math.max(1e-30, aa * bb));
}

export { db as toDb, undb as fromDb };
