// Ambience, pure: each room theme's background (render/theme.ts names): a room
// tone (filtered noise), distant machinery (a low hum with a slow wobble), wind
// with gusts in the open rooms, and occasional one-shots (drips in the dark
// rooms, metal creaks and far clanks in the metal ones; all rare), plus a subtle
// lava bubbling near lava tiles. render/audio.ts runs the loops and rolls the one-shots; all of it
// sits on the ambience bus, which ducks under gunfire. Silence is used on
// purpose: ambienceLevel drops the bed out before the boss and fades it on death.

import { noise, osc, type Filter, type Layer, type Rand, type Sound, type Wave } from './sounds';

export interface AmbienceSpec {
  /** Room tone: a filtered noise bed. */
  tone: { filter: Filter; f: number; q: number; vol: number };
  /** Distant machinery: a low oscillator, low-passed, with a slow level wobble. */
  hum: { f: number; wave: Wave; vol: number; lfoHz: number; lp: number } | null;
  /** Wind: band-passed noise whose level and band wander (gusts). */
  wind: { f: number; q: number; vol: number; lfoHz: number; depth: number } | null;
  /** One-shots per second: water drips (caverns), metal creaks and clanks (metal rooms). */
  drips: number;
  creaks: number;
}

export function ambienceSpec(theme: string): AmbienceSpec {
  switch (theme) {
    case 'dust': // open sandstone: hot wind and sand hiss
      return { tone: { filter: 'highpass', f: 3500, q: 0, vol: 0.02 }, hum: null, wind: { f: 500, q: 0.8, vol: 0.09, lfoHz: 0.13, depth: 0.3 }, drips: 0, creaks: 0 };
    case 'dusk':
      return { tone: { filter: 'bandpass', f: 900, q: 0.7, vol: 0.02 }, hum: null, wind: { f: 380, q: 0.9, vol: 0.06, lfoHz: 0.09, depth: 0.25 }, drips: 0, creaks: 0.02 };
    case 'snow': // cold, high and thin; everything else muffled
      return { tone: { filter: 'lowpass', f: 600, q: 0, vol: 0.02 }, hum: null, wind: { f: 1400, q: 1.6, vol: 0.06, lfoHz: 0.17, depth: 0.35 }, drips: 0, creaks: 0 };
    case 'mint': // small metal room: air handling and creaks
      return { tone: { filter: 'bandpass', f: 1200, q: 0.6, vol: 0.025 }, hum: { f: 50, wave: 'sawtooth', vol: 0.05, lfoHz: 0.3, lp: 220 }, wind: null, drips: 0, creaks: 0.04 };
    case 'toxic':
      return { tone: { filter: 'lowpass', f: 900, q: 0, vol: 0.03 }, hum: { f: 60, wave: 'square', vol: 0.035, lfoHz: 0.6, lp: 300 }, wind: null, drips: 0.06, creaks: 0.02 };
    case 'neon': // electrical buzz
      return { tone: { filter: 'bandpass', f: 2400, q: 1, vol: 0.015 }, hum: { f: 120, wave: 'sawtooth', vol: 0.025, lfoHz: 0.8, lp: 900 }, wind: null, drips: 0, creaks: 0.03 };
    case 'lava': // dark cavern: deep rumble, drips
      return { tone: { filter: 'lowpass', f: 180, q: 0, vol: 0.06 }, hum: { f: 31, wave: 'sine', vol: 0.06, lfoHz: 0.07, lp: 120 }, wind: null, drips: 0.08, creaks: 0 };
    case 'boss':
      return { tone: { filter: 'lowpass', f: 140, q: 0, vol: 0.07 }, hum: { f: 27.5, wave: 'sawtooth', vol: 0.05, lfoHz: 0.05, lp: 90 }, wind: null, drips: 0.04, creaks: 0 };
    default: // the range: open air, a light breeze
      return { tone: { filter: 'bandpass', f: 1800, q: 0.5, vol: 0.012 }, hum: null, wind: { f: 600, q: 0.7, vol: 0.035, lfoHz: 0.11, depth: 0.25 }, drips: 0, creaks: 0 };
  }
}

/** The bed's level (0..1) by run phase: present while fighting, softer while typing, gone before the boss. */
export function ambienceLevel(phase: string, bossIntro: boolean): number {
  if (bossIntro) return 0;
  switch (phase) {
    case 'dead': return 0.25;
    case 'typing': case 'building': case 'paused': return 0.6;
    default: return 1;
  }
}

/** A water drip in the dark: a quick pitched plink. */
export function dripSound(rand: Rand): Sound {
  const f = 1400 + rand() * 1600;
  return { cat: 'ambience', priority: 0, layers: [osc('sine', f, f * 1.6, 0.05, 0.05, 0, 0.002), osc('sine', f * 0.5, f * 0.8, 0.04, 0.02, 0.01, 0.002)] };
}

/** Metal settling somewhere: a slow creak and, sometimes, a far clank. */
export function creakSound(rand: Rand): Sound {
  const f = 180 + rand() * 160;
  const layers: Layer[] = [osc('sawtooth', f, f * (0.85 + rand() * 0.3), 0.5, 0.012, 0, 0.15, { lp: 900 }), noise('bandpass', f * 4, f * 3, 0.45, 0.02, 0, 6, 0.15)];
  if (rand() < 0.4) layers.push(osc('sine', 300 + rand() * 300, 280, 0.6, 0.02, 0.4, 0.002, { fm: { ratio: 2.76, index: 1.5 } }));
  return { cat: 'ambience', priority: 0, layers };
}

/** Lava bubbles per second at `distance` m from the nearest lava tile (none past LAVA_RANGE). */
export const LAVA_RANGE = 14;
export function lavaBubbleRate(distance: number): number {
  if (!Number.isFinite(distance) || distance >= LAVA_RANGE) return 0;
  return 0.2 + 0.8 * (1 - Math.max(0, distance) / LAVA_RANGE);
}

/** The bed as held layers, for measuring its level offline (the engine runs it as loops with wobble). */
export function ambienceLayers(spec: AmbienceSpec, seconds: number): Layer[] {
  const hold = Math.max(0, seconds - 0.6);
  const L: Layer[] = [noise(spec.tone.filter, spec.tone.f, spec.tone.f, seconds, spec.tone.vol, 0, spec.tone.q, 0.3, hold)];
  if (spec.hum) L.push(osc(spec.hum.wave, spec.hum.f, spec.hum.f, seconds, spec.hum.vol, 0, 0.3, { hold, lp: spec.hum.lp }));
  if (spec.wind) L.push(noise('bandpass', spec.wind.f, spec.wind.f, seconds, spec.wind.vol, 0, spec.wind.q, 0.3, hold));
  return L;
}
