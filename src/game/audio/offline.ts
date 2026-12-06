// The whole mix rendered offline in plain JS, node for node as render/audio.ts
// builds it in WebAudio (mix.ts has the diagram): voices → distance gain and
// low-pass → equal-power pan → bus (high-pass, bell, air shelf, compressor,
// fader, duck) → room reverb send → world sum → low-health filter → master
// (slider, headroom trim, limiter, soft clipper). Tests use it to measure the
// mix without a browser or ears; the game never calls it.

import { Biquad, compress, convolve, renderLayer, seededRand, softClip, soundLength, type Rand } from './dsp';
import { BUSES, BUS_SPECS, busGain, busTrim, busOf, DEFAULT_SETTINGS, MASTER, sliderGain, type AudioSettings, type Bus } from './mix';
import { ACOUSTICS, impulse, type Acoustic } from './reverb';
import type { Sound } from './sounds';

export interface MixEvent {
  sound: Sound;
  /** Start, seconds. */
  at: number;
  /** Linear gain (distance); default 1. */
  gain?: number;
  /** −1..1; default 0. */
  pan?: number;
  /** Distance / occlusion low-pass, Hz; none by default. */
  lpHz?: number;
  /** Bus override (music and ambience beds); default busOf(cat). */
  bus?: Bus;
}

export interface MixOptions {
  sr: number;
  seconds: number;
  acoustic?: Acoustic;
  settings?: AudioSettings;
  /** Duck gain (dB, ≤ 0) applied to the ducked buses at time t. */
  duckDb?: (t: number) => number;
  /** Low-health filter cutoff, Hz (default open). */
  lowHealthHz?: number;
  seed?: number;
}

export interface MixResult {
  /** The output, stereo. */
  out: [Float32Array, Float32Array];
  /** The master just before the soft clipper (after the limiter). */
  preClip: [Float32Array, Float32Array];
  /** Each bus after its own chain (fader and duck included), stereo. */
  buses: Record<Bus, [Float32Array, Float32Array]>;
}

/** Runs one bus's chain in place: high-pass, bell, air shelf, compressor, fader. */
export function busChain(ch: [Float32Array, Float32Array], sr: number, bus: Bus, settings: AudioSettings): void {
  const spec = BUS_SPECS[bus];
  const trim = busTrim(bus);
  for (const c of ch) for (let i = 0; i < c.length; i++) c[i]! *= trim;
  for (const c of ch) {
    if (spec.hpHz > 0) new Biquad('highpass', sr, spec.hpHz, 0).run(c);
    if (spec.bell[1] !== 0) new Biquad('peaking', sr, spec.bell[0], spec.bell[2], spec.bell[1]).run(c);
    if (spec.airDb !== 0) new Biquad('highshelf', sr, 6000, 1, spec.airDb).run(c);
  }
  compress(ch, sr, spec.comp);
  const g = busGain(bus, settings);
  for (const c of ch) for (let i = 0; i < c.length; i++) c[i]! *= g;
}

/** Renders a set of events through the full mix. */
export function renderMix(events: readonly MixEvent[], o: MixOptions): MixResult {
  const sr = o.sr;
  const n = Math.ceil(o.seconds * sr);
  const settings = o.settings ?? DEFAULT_SETTINGS;
  const rand: Rand = seededRand(o.seed ?? 1);
  const buses = {} as Record<Bus, [Float32Array, Float32Array]>;
  for (const b of BUSES) buses[b] = [new Float32Array(n), new Float32Array(n)];
  const used = new Set<Bus>();
  for (const e of events) {
    const mono = new Float32Array(Math.ceil((soundLength(e.sound) + 0.01) * sr));
    for (const l of e.sound.layers) renderLayer(l, sr, mono, 0, rand);
    if (e.lpHz !== undefined && e.lpHz < sr / 2) new Biquad('lowpass', sr, e.lpHz, 0).run(mono);
    const g = e.gain ?? 1;
    const pan = Math.max(-1, Math.min(1, e.pan ?? 0));
    const gl = g * Math.cos(((pan + 1) * Math.PI) / 4), gr = g * Math.sin(((pan + 1) * Math.PI) / 4);
    const bus = e.bus ?? busOf(e.sound.cat);
    used.add(bus);
    const [L, R] = buses[bus];
    const o0 = Math.round(e.at * sr);
    for (let i = 0; i < mono.length; i++) {
      const j = o0 + i;
      if (j < 0 || j >= n) continue;
      L[j]! += mono[i]! * gl;
      R[j]! += mono[i]! * gr;
    }
  }
  const world: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const dry: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const send = new Float32Array(n);
  for (const b of BUSES) {
    if (!used.has(b)) continue;
    const ch = buses[b];
    busChain(ch, sr, b, settings);
    const spec = BUS_SPECS[b];
    if (spec.ducked && o.duckDb) {
      for (let i = 0; i < n; i++) {
        const g = 10 ** (Math.min(0, o.duckDb(i / sr)) / 20);
        ch[0][i]! *= g; ch[1][i]! *= g;
      }
    }
    const to = spec.world ? world : dry;
    for (let i = 0; i < n; i++) {
      to[0][i]! += ch[0][i]!; to[1][i]! += ch[1][i]!;
      send[i]! += (ch[0][i]! + ch[1][i]!) * 0.5 * spec.reverb;
    }
  }
  if (o.acoustic) {
    const [hl, hr] = impulse(o.acoustic, sr);
    const wet = ACOUSTICS[o.acoustic].wet;
    const yl = convolve(send, hl), yr = convolve(send, hr);
    for (let i = 0; i < n; i++) { world[0][i]! += yl[i]! * wet; world[1][i]! += yr[i]! * wet; }
  }
  if (o.lowHealthHz !== undefined && o.lowHealthHz < sr / 2) for (const c of world) new Biquad('lowpass', sr, o.lowHealthHz, 0).run(c);
  const master: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const mg = (settings.muted ? 0 : sliderGain(settings.master)) * 10 ** (MASTER.headroomDb / 20);
  for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) master[c]![i] = (world[c]![i]! + dry[c]![i]!) * mg;
  compress(master, sr, MASTER.limiter);
  const post = MASTER.postTrim;
  for (const c of master) for (let i = 0; i < n; i++) c[i]! *= post;
  const preClip: [Float32Array, Float32Array] = [Float32Array.from(master[0]), Float32Array.from(master[1])];
  for (const c of master) for (let i = 0; i < n; i++) c[i] = softClip(c[i]!, MASTER.ceiling);
  return { out: master, preClip, buses };
}
