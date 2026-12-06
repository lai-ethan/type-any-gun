// The mix, pure: which bus each sound goes to, each bus's EQ, compressor, level
// and reverb send, the master chain (headroom trim → limiter → soft clipper at
// −1 dBFS), sidechain-style ducking of music and ambience under gunfire and big
// blasts, the distance / pan / low-pass / occlusion maths for sounds placed in
// the room, and the player's volume settings. render/audio.ts builds the
// WebAudio graph from these numbers; dsp.ts renders the same graph in tests.
//
//   weapons ─┐                                     ┌─ reverb send ─→ room convolver ─┐
//   impacts ─┤ each: HP → EQ → compressor → fader ─┤                                 │
//   enemies ─┤                                     └──────────── dry ────────────────┤
//   ambience ─ duck ─┘                                                               ├→ world sum → low-health LP ─┐
//   music ──── duck ─────────────────────────────────────────────────────────────────┘                              │
//   player ─┐                                                                                                        ├→ master fader
//   ui ─────┴──────────────────────────────── (dry, no low-health filter) ──────────────────────────────────────────┘
//   each bus: input trim → high-pass → bell → air shelf → compressor → fader (→ duck)
//   master fader → headroom trim (−3 dB) → limiter (compressor, 20:1, its make-up gain cancelled)
//     → soft clipper (ceiling −1 dBFS) → out

import { compressorMakeup, type CompressorParams } from './dsp';
import type { Category } from './sounds';

export type Bus = 'weapons' | 'impacts' | 'enemies' | 'player' | 'ui' | 'ambience' | 'music';
export const BUSES: readonly Bus[] = ['weapons', 'impacts', 'enemies', 'player', 'ui', 'ambience', 'music'];

export interface BusSpec {
  /** Input trim before the EQ and compressor, dB: brings the raw voices up to where the compressor works. */
  trimDb: number;
  /** Fader, dB. */
  gainDb: number;
  /** High-pass (rumble cut), Hz; 0 for none. */
  hpHz: number;
  /** A peaking band: [Hz, dB, Q]; dB 0 for none. */
  bell: [number, number, number];
  /** High shelf at 6 kHz, dB. */
  airDb: number;
  comp: CompressorParams;
  /** Send to the room reverb, linear. */
  reverb: number;
  /** Ducked under gunfire and blasts. */
  ducked: boolean;
  /** Goes through the low-health filter (the world); the player's own sounds and the UI stay clear. */
  world: boolean;
}

/**
 * Levels set so a full storm reaches the limiter only lightly: weapons and impacts
 * lead, enemies sit just under, UI is present but small, music well under the
 * weapons (at least 6 dB) and ambience under that. Reverb sends are low: dry and close.
 */
export const BUS_SPECS: Record<Bus, BusSpec> = {
  weapons: { trimDb: 16, gainDb: 6, hpHz: 30, bell: [350, -2, 1], airDb: 1.5, comp: { threshold: -12, knee: 6, ratio: 2.5, attack: 0.002, release: 0.12 }, reverb: 0.12, ducked: false, world: true },
  impacts: { trimDb: 14, gainDb: 4, hpHz: 35, bell: [2500, 1.5, 1.2], airDb: 1, comp: { threshold: -18, knee: 6, ratio: 4, attack: 0.003, release: 0.15 }, reverb: 0.15, ducked: false, world: true },
  enemies: { trimDb: 16, gainDb: 5, hpHz: 40, bell: [800, 1, 1], airDb: 0, comp: { threshold: -20, knee: 8, ratio: 3, attack: 0.005, release: 0.2 }, reverb: 0.18, ducked: false, world: true },
  player: { trimDb: 14, gainDb: 3, hpHz: 30, bell: [200, 1, 1], airDb: 0, comp: { threshold: -18, knee: 8, ratio: 3, attack: 0.004, release: 0.15 }, reverb: 0.06, ducked: false, world: false },
  ui: { trimDb: 22, gainDb: 2, hpHz: 120, bell: [3000, 1, 1], airDb: 0, comp: { threshold: -20, knee: 6, ratio: 3, attack: 0.002, release: 0.1 }, reverb: 0, ducked: false, world: false },
  ambience: { trimDb: 10, gainDb: -15, hpHz: 25, bell: [500, -2, 0.8], airDb: -2, comp: { threshold: -24, knee: 10, ratio: 2, attack: 0.05, release: 0.4 }, reverb: 0.15, ducked: true, world: true },
  music: { trimDb: 8, gainDb: 4, hpHz: 30, bell: [300, -1.5, 0.8], airDb: 0, comp: { threshold: -20, knee: 10, ratio: 2.5, attack: 0.01, release: 0.25 }, reverb: 0.1, ducked: true, world: true },
};

/** Each sound category's bus. */
export function busOf(cat: Category): Bus {
  switch (cat) {
    case 'fire': return 'weapons';
    case 'hit': case 'kill': case 'effect': return 'impacts';
    case 'enemy': return 'enemies';
    case 'player': case 'step': return 'player';
    case 'ui': return 'ui';
    case 'ambience': return 'ambience';
    case 'music': return 'music';
  }
}

/** Master chain. */
export const MASTER = {
  /** Trim before the limiter: the headroom left for transients, dB. */
  headroomDb: -3,
  limiter: { threshold: -6, knee: 0, ratio: 20, attack: 0.0005, release: 0.1 } as CompressorParams,
  /** After the limiter: cancels the compressor node's automatic make-up gain, so it only ever turns down. */
  get postTrim(): number { return 1 / compressorMakeup(this.limiter); },
  /** The soft clipper's ceiling: −1 dBFS. Nothing leaves louder. */
  ceiling: 10 ** (-1 / 20),
  /** Low-health filter: open, and fully closed at one pip, Hz. */
  lowHealthOpenHz: 20000,
  lowHealthClosedHz: 2400,
};

/** The low-health filter cutoff at `pips` (≥ 3 open, 2 a gentle dip in the air, 1 dulled but never muffled). */
export function lowHealthCutoff(pips: number, fighting: boolean): number {
  if (!fighting || pips >= 3 || pips <= 0) return MASTER.lowHealthOpenHz;
  return pips === 2 ? 8000 : MASTER.lowHealthClosedHz;
}

// ------------------------------------------------------------------ ducking

/**
 * Sidechain-style ducking driven by events: each gunshot or blast pushes the duck
 * down to its depth at once (10 ms attack) and holds it, then it releases slowly.
 * Overlapping triggers keep the deepest. Pure: the caller passes its clock.
 */
export class Ducker {
  private depthDb = 0;
  private holdUntil = -1;
  private releaseFrom = 0;
  private releaseAt = -1;

  constructor(readonly attackS = 0.01, readonly releaseS = 0.6) {}

  /** Duck by `depthDb` (positive dB) for at least `holdS` seconds from `now`. */
  trigger(depthDb: number, holdS: number, now: number): void {
    const cur = this.gainDbAt(now);
    this.depthDb = Math.max(depthDb, -cur);
    this.holdUntil = Math.max(this.holdUntil, now + holdS);
    this.releaseAt = -1;
  }

  /** The duck gain at `now`, dB (≤ 0). */
  gainDbAt(now: number): number {
    if (this.depthDb <= 0) return 0;
    if (now < this.holdUntil) return -this.depthDb;
    if (this.releaseAt < 0) { this.releaseAt = this.holdUntil; this.releaseFrom = this.depthDb; }
    const k = (now - this.releaseAt) / this.releaseS;
    if (k >= 1) { this.depthDb = 0; return 0; }
    return -this.releaseFrom * (1 - k) * (1 - k);
  }
}

/** How deep each trigger ducks music and ambience, dB, and how long it holds: gentle (≤ 5 dB), so nothing pumps. */
export const DUCK = {
  /** A gunshot: a little deeper for heavy guns. */
  fire: (weight01: number) => ({ depthDb: 3 + 1.5 * Math.max(0, Math.min(1, weight01)), holdS: 0.18 }),
  explosion: { depthDb: 5, holdS: 0.35 },
  bossRoar: { depthDb: 5, holdS: 0.8 },
  hurt: { depthDb: 3, holdS: 0.25 },
};

// ------------------------------------------------------------------ space

export type Vec3 = readonly [number, number, number];

export interface Spatial {
  /** Linear gain from distance and occlusion. */
  gain: number;
  /** −1 (left) .. 1 (right), equal power. */
  pan: number;
  /** Low-pass cutoff from distance, facing away and occlusion, Hz. */
  lpHz: number;
  /** Source position in the listener's frame: x right, y up, z forward (for an HRTF panner, which faces −z). */
  local: [number, number, number];
  distance: number;
}

/** Distances in metres: full level within REF, inverse falloff, silent past MAX. */
export const SPACE = { ref: 3, max: 70, rolloff: 1.1, occludedDb: -7, occludedHz: 1100, behindHz: 9000 };

/**
 * Where a sound at `src` sits for a listener at `ear` looking along `fwd` (horizontal).
 * Inverse-distance gain, a low-pass that closes with distance (air absorption), a little
 * darker behind, and an occlusion cut when a wall is in the way.
 */
export function spatial(ear: Vec3, fwd: Vec3, src: Vec3, occluded = false): Spatial {
  const dx = src[0] - ear[0], dy = src[1] - ear[1], dz = src[2] - ear[2];
  const d = Math.hypot(dx, dy, dz);
  let fx = fwd[0], fz = fwd[2];
  const fl = Math.hypot(fx, fz);
  if (fl < 1e-6) { fx = 0; fz = -1; } else { fx /= fl; fz /= fl; }
  // Right vector in a y-up world: (−fz, 0, fx).
  const rx = -fz, rz = fx;
  const right = dx * rx + dz * rz;
  const ahead = dx * fx + dz * fz;
  const h = Math.hypot(right, ahead);
  const pan = h < 1e-6 ? 0 : Math.max(-1, Math.min(1, right / Math.max(h, 1)));
  let gain = d <= SPACE.ref ? 1 : SPACE.ref / (SPACE.ref + SPACE.rolloff * (d - SPACE.ref));
  if (d >= SPACE.max) gain = 0;
  else if (d > SPACE.max * 0.7) gain *= (SPACE.max - d) / (SPACE.max * 0.3);
  let lpHz = 20000 / (1 + Math.max(0, d - SPACE.ref) / 12);
  if (ahead < 0 && h > 1e-6) lpHz = Math.min(lpHz, SPACE.behindHz + (20000 - SPACE.behindHz) * (1 + ahead / h));
  if (occluded) { gain *= 10 ** (SPACE.occludedDb / 20); lpHz = Math.min(lpHz, SPACE.occludedHz); }
  return { gain, pan, lpHz: Math.max(200, lpHz), local: [right, dy, -ahead], distance: d };
}

export interface Box { min: readonly number[]; max: readonly number[] }

/** True if the segment a→b passes through any box (slab test): the occlusion-lite check. */
export function segmentBlocked(a: Vec3, b: Vec3, boxes: readonly Box[], skin = 0.15): boolean {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const bx of boxes) {
    let t0 = skin / Math.max(1e-6, Math.hypot(d[0]!, d[1]!, d[2]!)), t1 = 1 - t0;
    let hit = true;
    for (let k = 0; k < 3; k++) {
      const lo = bx.min[k]!, hi = bx.max[k]!;
      if (Math.abs(d[k]!) < 1e-9) {
        if (a[k]! < lo || a[k]! > hi) { hit = false; break; }
        continue;
      }
      let u = (lo - a[k]!) / d[k]!, v = (hi - a[k]!) / d[k]!;
      if (u > v) [u, v] = [v, u];
      t0 = Math.max(t0, u); t1 = Math.min(t1, v);
      if (t0 > t1) { hit = false; break; }
    }
    if (hit) return true;
  }
  return false;
}

// ------------------------------------------------------------------ settings

export interface AudioSettings { master: number; music: number; sfx: number; muted: boolean }
export const DEFAULT_SETTINGS: AudioSettings = { master: 0.8, music: 0.45, sfx: 0.9, muted: false };
export const SETTINGS_KEY = 'typeanygun.audio';
/** The old mute-only key (sounds.ts MUTE_KEY), still read so a saved mute survives. */
const OLD_MUTE_KEY = 'typeanygun.muted';

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

const vol01 = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d);

/** Reads saved settings; anything missing or broken reads as the default. */
export function loadSettings(storage: SettingsStorage | null | undefined): AudioSettings {
  const out = { ...DEFAULT_SETTINGS };
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (raw) {
      const o = JSON.parse(raw) as Partial<Record<keyof AudioSettings, unknown>>;
      out.master = vol01(o.master, out.master);
      out.music = vol01(o.music, out.music);
      out.sfx = vol01(o.sfx, out.sfx);
      out.muted = o.muted === true;
    } else if (storage?.getItem(OLD_MUTE_KEY) === '1') {
      out.muted = true;
    }
  } catch {
    // Private mode or junk: defaults.
  }
  return out;
}

/** Saves settings; storage errors are ignored. Also writes the old mute key. */
export function saveSettings(storage: SettingsStorage | null | undefined, s: AudioSettings): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify({ master: s.master, music: s.music, sfx: s.sfx, muted: s.muted }));
    storage?.setItem(OLD_MUTE_KEY, s.muted ? '1' : '0');
  } catch {
    // The settings last for this visit only.
  }
}

/** A volume slider (0..1) to gain: a −50 dB..0 dB taper with 0 silent. */
export function sliderGain(v: number): number {
  const x = Math.max(0, Math.min(1, v));
  return x <= 0 ? 0 : 10 ** ((-50 * (1 - x) ** 1.6) / 20);
}

/** A bus's linear input trim. */
export const busTrim = (bus: Bus) => 10 ** (BUS_SPECS[bus].trimDb / 20);

/** A bus's linear fader gain (spec plus the player's music or sfx slider). */
export function busGain(bus: Bus, s: AudioSettings): number {
  const base = 10 ** (BUS_SPECS[bus].gainDb / 20);
  return base * (bus === 'music' ? sliderGain(s.music) : sliderGain(s.sfx));
}
