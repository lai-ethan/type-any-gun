// Adaptive music, pure: original synthesised stems (pad, bass, drums, lead) that
// come in and out with the fight's intensity, a palette per act (key,
// progression, tempo, timbre), a calm variant for the typing and between-room
// screens, a boss theme whose motif changes with its phase, and deliberate
// silences (a bar of nothing after a room is cleared, two before the boss).
// render/audio.ts schedules the notes with WebAudio a little ahead of the clock;
// the Conductor below decides what plays and applies every change on a bar line.
//
// Restraint first: the music is a bed well under the weapons. Stems by intensity
// (stemLevels): pad and bass by default; drums only from 0.7; the lead only from
// 0.9 or in the boss fight; no running arpeggio. 'hush' (typing, building) is the
// pad alone, quietly. Intensity moves at most 0.1 per bar line, so the music never
// lurches with every kill. Low health and a long combo push intensity up.

import { noise, osc, type Layer, type Sound } from './sounds';

export type Stem = 'pad' | 'bass' | 'drums' | 'lead';
export const STEMS: readonly Stem[] = ['pad', 'bass', 'drums', 'lead'];
export type MusicVoice = 'pad' | 'bass' | 'kick' | 'snare' | 'hat' | 'lead' | 'arp';
export interface MusicNote { voice: MusicVoice; midi: number; vel: number; /** Length in sixteenth steps. */ steps: number }

export const stemOf = (v: MusicVoice): Stem => (v === 'pad' ? 'pad' : v === 'bass' ? 'bass' : v === 'lead' || v === 'arp' ? 'lead' : 'drums');

/** One chord of a progression: its root (midi, bass register) and whether it is minor. */
export interface Chord { root: number; minor: boolean }

/** An act's musical identity. */
export interface Palette {
  name: string;
  /** One chord per bar; the loop is this many bars. */
  progression: readonly Chord[];
  bpm: number;
  calmBpm: number;
  lead: 'square' | 'sawtooth' | 'triangle';
  pad: 'sawtooth' | 'triangle';
  /** 0..1: filter brightness of pad, bass and lead. */
  bright: number;
  /** Seeds the lead's motif. */
  seed: number;
}

/** Three acts (rooms 1–3, 4–6, 7 on) and the boss. */
export const ACTS: readonly Palette[] = [
  { name: 'ignition', progression: [{ root: 45, minor: true }, { root: 41, minor: false }, { root: 48, minor: false }, { root: 43, minor: false }], bpm: 118, calmBpm: 84, lead: 'square', pad: 'sawtooth', bright: 0.5, seed: 11 },
  { name: 'pressure', progression: [{ root: 38, minor: true }, { root: 46, minor: false }, { root: 41, minor: false }, { root: 48, minor: false }], bpm: 126, calmBpm: 88, lead: 'sawtooth', pad: 'sawtooth', bright: 0.65, seed: 23 },
  { name: 'meltdown', progression: [{ root: 40, minor: true }, { root: 41, minor: false }, { root: 38, minor: true }, { root: 47, minor: false }], bpm: 134, calmBpm: 90, lead: 'square', pad: 'triangle', bright: 0.8, seed: 37 },
];
export const BOSS_PALETTE: Palette = {
  name: 'warden',
  progression: [
    { root: 37, minor: true }, { root: 38, minor: false }, { root: 37, minor: true }, { root: 45, minor: false },
    { root: 42, minor: true }, { root: 38, minor: false }, { root: 44, minor: false }, { root: 44, minor: false },
  ],
  bpm: 140, calmBpm: 90, lead: 'sawtooth', pad: 'sawtooth', bright: 0.75, seed: 53,
};

/** The act of `room` (0 = the range plays act 1). */
export function actOf(room: number): number {
  const r = Math.max(1, Math.floor(Number.isFinite(room) ? room : 1));
  return r <= 3 ? 0 : r <= 6 ? 1 : 2;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** 0..1: room number and enemies left push it up; calm holds it low. */
export function musicIntensity(room: number, enemies: number, calm: boolean): number {
  if (calm) return 0.12;
  return clamp01(0.3 + 0.05 * Math.max(0, room - 1) + 0.025 * Math.min(16, enemies));
}

/** What the fight feels like: enemies left, the kill chain, low health and the boss push intensity up. */
export interface FightState { room: number; enemies: number; combo: number; pips: number; boss: boolean }
export function fightIntensity(f: FightState): number {
  let k = musicIntensity(f.room, f.enemies, false) + 0.012 * Math.min(25, Math.max(0, f.combo));
  if (f.pips === 1) k += 0.2;
  else if (f.pips === 2) k += 0.1;
  if (f.boss) k = Math.max(k, 0.8);
  return clamp01(k);
}

/** Beats per minute: 96 calm; 118 in room 1, +4 per room and +0.75 per enemy left (up to 16), at most 160. */
export function musicTempo(room: number, enemies: number, calm: boolean): number {
  if (calm) return 96;
  return Math.min(160, 118 + 4 * Math.max(0, room - 1) + 0.75 * Math.min(16, Math.max(0, enemies)));
}

/** Seconds per sixteenth step at `bpm`. */
export const stepSeconds = (bpm: number) => 60 / bpm / 4;

/** A small integer hash for deterministic variation, 0..1. */
function hash(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export type MusicMode = 'calm' | 'combat' | 'boss' | 'silent' | 'hush';

/** How loud each stem is (0..1) in this mode at this intensity. */
export function stemLevels(mode: MusicMode, intensity: number): Record<Stem, number> {
  const k = clamp01(intensity);
  if (mode === 'silent') return { pad: 0, bass: 0, drums: 0, lead: 0 };
  if (mode === 'hush') return { pad: 0.4, bass: 0, drums: 0, lead: 0 };
  if (mode === 'calm') return { pad: 0.6, bass: 0.35, drums: 0, lead: 0 };
  if (mode === 'boss') return { pad: 0.7, bass: 0.9, drums: 0.7, lead: 0.5 };
  return {
    pad: 0.8,
    bass: 0.7,
    drums: k >= 0.7 ? 0.5 + 0.3 * clamp01((k - 0.7) / 0.3) : 0,
    lead: k >= 0.9 ? 0.5 : 0,
  };
}

/** Keeps melodic notes at or under C7 (an octave down when above). */
const fold = (m: number) => (m > 96 ? m - 12 * Math.ceil((m - 96) / 12) : m);

/** Lead rhythms: sixteenth positions of the notes in a bar. */
const RHYTHMS: readonly (readonly number[])[] = [
  [0, 3, 6, 8, 10, 12, 14], [0, 2, 4, 7, 10, 12], [0, 4, 6, 8, 11, 14], [0, 3, 4, 8, 11, 12, 15], [0, 6, 8, 10, 14],
];

/**
 * The notes that start on sixteenth step `step` (counted from 0) at this intensity,
 * in palette `pal` (act 1 by default). `mode` 'calm' plays the calm variant,
 * 'boss' the boss arrangement (phase 1..3 changes its motif), 'silent' nothing.
 */
export function musicStep(step: number, intensity: number, pal: Palette = ACTS[0]!, mode?: MusicMode, phase = 1): MusicNote[] {
  const s = ((step % 16) + 16) % 16;
  const bar = Math.floor(step / 16);
  const n = pal.progression.length;
  const barInLoop = ((bar % n) + n) % n;
  // Variation repeats over two passes of the progression, so the music is an exact loop of 2n bars.
  const vb = ((bar % (2 * n)) + 2 * n) % (2 * n);
  const chord = pal.progression[barInLoop]!;
  const third = chord.minor ? 3 : 4;
  const tones = [0, third, 7, 12, 12 + third, 19];
  const k = clamp01(intensity);
  const m: MusicMode = mode ?? (k < 0.2 ? 'calm' : 'combat');
  const out: MusicNote[] = [];
  if (m === 'silent') return out;
  const calm = m === 'calm' || m === 'hush';
  const boss = m === 'boss';

  // Pad: the chord held for the bar, voiced around middle C.
  if (s === 0) {
    const base = chord.root + 12 + (chord.root < 42 ? 12 : 0);
    for (const t of [0, third, 7]) out.push({ voice: 'pad', midi: base + t, vel: calm ? 0.55 : 0.4, steps: 16 });
  }

  // Bass: roots held when calm; quarter notes with an octave hop in a fight; eighths for the boss.
  if (calm) {
    if (s === 0) out.push({ voice: 'bass', midi: chord.root, vel: 0.5, steps: 14 });
  } else if (boss) {
    if (s % 2 === 0) out.push({ voice: 'bass', midi: chord.root + (s === 14 ? 12 : 0), vel: s % 4 === 0 ? 0.75 : 0.45, steps: 2 });
  } else if (s % 4 === 0) {
    out.push({ voice: 'bass', midi: chord.root + (s === 12 && hash(vb + pal.seed * 3) < 0.5 ? 12 : 0), vel: s === 0 ? 0.75 : 0.55, steps: 3 });
  }

  // Lead melody (no running arpeggio): a motif per act (per boss phase), two bars
  // repeating, the loop's last bar a fill; only at the top of a fight and for the boss.
  if (boss || (!calm && k >= 0.9)) {
    const motifBar = barInLoop === n - 1 ? 2 : barInLoop % 2;
    const r = RHYTHMS[Math.floor(hash(pal.seed * 7 + motifBar * 13 + phase * 101) * RHYTHMS.length)]!;
    const idx = r.indexOf(s);
    if (idx >= 0) {
      const pick = Math.floor(hash(pal.seed + motifBar * 29 + idx * 7 + phase * 3) * 5);
      const len = (r[idx + 1] ?? 16) - s;
      const lift = boss && phase >= 3 ? 12 : 0;
      out.push({ voice: 'lead', midi: fold(chord.root + 24 + tones[pick]! + lift), vel: 0.5 + 0.2 * (idx === 0 ? 1 : 0), steps: Math.max(1, Math.min(4, len)) });
    }
  }

  // Drums.
  if (!calm) {
    // Sparse: kick, a backbeat, an offbeat hat; nothing on every sixteenth.
    if (boss) {
      if (s % 4 === 0) out.push({ voice: 'kick', midi: 0, vel: 0.85, steps: 1 });
      if (s === 4 || s === 12) out.push({ voice: 'snare', midi: 0, vel: 0.65, steps: 1 });
      if (s % 4 === 2) out.push({ voice: 'hat', midi: 0, vel: 0.45, steps: 1 });
    } else if (k >= 0.7) {
      if (s === 0 || s === 8 || (s === 10 && hash(vb + pal.seed) < 0.5)) out.push({ voice: 'kick', midi: 0, vel: 0.8, steps: 1 });
      if (k >= 0.8 && (s === 4 || s === 12)) out.push({ voice: 'snare', midi: 0, vel: 0.6, steps: 1 });
      if (s % 4 === 2) out.push({ voice: 'hat', midi: 0, vel: 0.4, steps: 1 });
    }
  }
  return out;
}

/** Most the music's intensity moves on one bar line. */
export const MAX_INTENSITY_STEP = 0.1;

/** What the music should be doing. */
export interface MusicTarget { mode: MusicMode; act: number; intensity: number; phase: number }

/**
 * Runs the music step by step. Requests (`want`) change the mode, act, phase and
 * the stems' levels only on the next bar line; `rest(n)` puts n bars of silence in
 * first (after a clear, before the boss). Stingers wait for the next beat.
 */
export class Conductor {
  /** Sixteenth steps played so far. */
  step = 0;
  /** What is playing now (changes only on bar lines). */
  cur: MusicTarget = { mode: 'calm', act: 0, intensity: 0.12, phase: 1 };
  private want: MusicTarget = { ...this.cur };
  private restBars = 0;
  /** Bar lines crossed (for the debug panel). */
  bars = 0;

  /** Asks for a new target; it starts on the next bar line. */
  request(t: MusicTarget): void {
    this.want = { ...t };
  }

  /** `bars` bars of silence from the next bar line, then the requested music. */
  rest(bars: number): void {
    this.restBars = Math.max(this.restBars, Math.floor(bars));
  }

  /** The palette playing. */
  palette(): Palette {
    return this.cur.mode === 'boss' ? BOSS_PALETTE : ACTS[Math.max(0, Math.min(ACTS.length - 1, this.cur.act))]!;
  }

  /** Beats per minute now. */
  bpm(): number {
    const p = this.palette();
    if (this.cur.mode === 'calm' || this.cur.mode === 'silent' || this.cur.mode === 'hush') return p.calmBpm;
    if (this.cur.mode === 'boss') return p.bpm + 4 * (this.cur.phase - 1);
    return p.bpm + 8 * clamp01(this.cur.intensity);
  }

  /** Steps until the next beat (quarter note). */
  toBeat(): number {
    return (4 - (this.step % 4)) % 4;
  }

  /** Plays one step: the notes, its length, and whether it was a bar line (where the levels change). */
  next(): { notes: MusicNote[]; stepS: number; barLine: boolean; target: MusicTarget } {
    const barLine = this.step % 16 === 0;
    if (barLine) {
      this.bars++;
      // Intensity moves at most MAX_INTENSITY_STEP a bar: the music follows the fight slowly.
      const d = this.want.intensity - this.cur.intensity;
      const intensity = this.cur.intensity + Math.max(-MAX_INTENSITY_STEP, Math.min(MAX_INTENSITY_STEP, d));
      if (this.restBars > 0) {
        this.restBars--;
        this.cur = { ...this.want, intensity, mode: 'silent' };
      } else {
        // A new mode or act starts the loop from its first bar.
        if (this.want.mode !== this.cur.mode || this.want.act !== this.cur.act) this.step = 0;
        this.cur = { ...this.want, intensity };
      }
    }
    const notes = musicStep(this.step, this.cur.intensity, this.palette(), this.cur.mode, this.cur.phase);
    const stepS = stepSeconds(this.bpm());
    this.step++;
    return { notes, stepS, barLine, target: this.cur };
  }
}

// ------------------------------------------------------------------ notes as sounds

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/**
 * A note as layers (sounds.ts), so the engine plays music through the same voice
 * path as everything else and dsp.ts can render it: detuned low-passed saws for the
 * pad, a filtered saw for the bass, the palette's lead, a pitched-sine kick, a
 * noise-and-body snare, a short bright hat. `level` is the note's stem level.
 */
export function noteSound(n: MusicNote, stepS: number, pal: Palette, intensity: number, level = 1): Sound {
  const k = clamp01(intensity);
  const v = n.vel * clamp01(level);
  const f = midiHz(n.midi);
  const L: Layer[] = [];
  switch (n.voice) {
    case 'pad': {
      const dur = Math.max(0.3, n.steps * stepS);
      const lp = 500 + 1500 * pal.bright * (0.6 + 0.4 * k);
      L.push(osc(pal.pad, f, f, dur, 0.05 * v, 0, Math.min(0.3, dur * 0.3), { detune: 8, hold: dur * 0.5, lp }));
      L.push(osc(pal.pad, f, f, dur, 0.05 * v, 0, Math.min(0.3, dur * 0.3), { detune: -8, hold: dur * 0.5, lp }));
      break;
    }
    case 'bass': {
      const dur = Math.max(0.08, n.steps * stepS * 0.9);
      L.push(osc('sawtooth', f, f, dur, 0.3 * v, 0, 0.008, { lp: 200 + 900 * k * pal.bright + 150, hold: dur * 0.3 }));
      L.push(osc('sine', f, f, dur, 0.18 * v, 0, 0.008, { hold: dur * 0.3 }));
      break;
    }
    case 'arp': {
      const dur = Math.min(0.25, n.steps * stepS * 1.5);
      L.push(osc(k > 0.5 ? 'square' : 'triangle', f, f, dur, 0.1 * v, 0, 0.004, { lp: 2500 + 2500 * pal.bright }));
      break;
    }
    case 'lead': {
      const dur = Math.max(0.08, n.steps * stepS * 0.95);
      L.push(osc(pal.lead, f, f, dur, 0.07 * v, 0, 0.012, { detune: 5, hold: dur * 0.4, lp: 1800 + 2000 * pal.bright }));
      break;
    }
    case 'kick':
      L.push(osc('sine', 150, 45, 0.16, 0.7 * v, 0, 0.002));
      L.push(noise('lowpass', 3000, 1000, 0.012, 0.15 * v, 0, 0, 0.0008));
      break;
    case 'snare':
      L.push(noise('highpass', 1500, 1200, 0.12, 0.32 * v, 0, 0, 0.002));
      L.push(osc('triangle', 200, 165, 0.07, 0.18 * v, 0, 0.002));
      break;
    case 'hat':
      L.push(noise('highpass', 7500, 7500, 0.03, 0.1 * v, 0, 0, 0.001));
      break;
  }
  return { cat: 'music', priority: 0, layers: L };
}

/** Music placed in time: what the engine schedules and what tests render. */
export interface PlacedNote { sound: Sound; at: number; stem: Stem }

/** Runs a conductor for `seconds` from time 0 and returns its notes as placed sounds (skipping silent stems). */
export function scheduleMusic(c: Conductor, seconds: number): PlacedNote[] {
  const out: PlacedNote[] = [];
  let t = 0;
  let levels = stemLevels(c.cur.mode, c.cur.intensity);
  let guard = 0;
  while (t < seconds && guard++ < 100000) {
    const r = c.next();
    if (r.barLine) levels = stemLevels(r.target.mode, r.target.intensity);
    for (const n of r.notes) {
      const stem = stemOf(n.voice);
      if (levels[stem] <= 0) continue;
      out.push({ sound: noteSound(n, r.stepS, c.palette(), r.target.intensity, levels[stem]), at: t, stem });
    }
    t += r.stepS;
  }
  return out;
}
