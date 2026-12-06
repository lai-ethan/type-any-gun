// A small generative music loop, pure: tempo and intensity from the run, and
// the notes of each sixteenth step from a fixed four-bar chord loop with
// deterministic variation. render/audio.ts schedules the notes with WebAudio.
//
// Layers come in with intensity: bass and a soft arp always; hats from 0.25,
// kick from 0.3, snare from 0.5, sixteenth arps from 0.6, sixteenth hats from
// 0.75. Calm (between rooms, typing, dead) drops to a slow pad-like bass and a
// sparse arp.

export type MusicVoice = 'bass' | 'arp' | 'kick' | 'snare' | 'hat';
export interface MusicNote { voice: MusicVoice; midi: number; vel: number; /** Length in sixteenth steps. */ steps: number }

/** Chord roots (midi) of the four-bar loop, with whether each chord is minor. */
const LOOP: readonly { root: number; minor: boolean }[] = [
  { root: 45, minor: true }, // A minor
  { root: 41, minor: false }, // F
  { root: 43, minor: false }, // G
  { root: 40, minor: true }, // E minor
];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** 0..1: room number and enemies left push it up; calm holds it low. */
export function musicIntensity(room: number, enemies: number, calm: boolean): number {
  if (calm) return 0.12;
  return clamp01(0.3 + 0.05 * Math.max(0, room - 1) + 0.025 * Math.min(16, enemies));
}

/** Beats per minute: 96 calm; 118 in room 1, +4 per room and +0.75 per enemy left (up to 16), at most 160. */
export function musicTempo(room: number, enemies: number, calm: boolean): number {
  if (calm) return 96;
  return Math.min(160, 118 + 4 * Math.max(0, room - 1) + 0.75 * Math.min(16, Math.max(0, enemies)));
}

/** Seconds per sixteenth step at `bpm`. */
export const stepSeconds = (bpm: number) => 60 / bpm / 4;

/** A small integer hash for deterministic variation. */
function hash(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** The notes that start on sixteenth step `step` (counted from 0) at this intensity. */
export function musicStep(step: number, intensity: number): MusicNote[] {
  const s = ((step % 16) + 16) % 16;
  const bar = Math.floor(step / 16);
  const chord = LOOP[((bar % LOOP.length) + LOOP.length) % LOOP.length]!;
  const third = chord.minor ? 3 : 4;
  const tones = [0, third, 7, 12, 12 + third, 19];
  const k = clamp01(intensity);
  const out: MusicNote[] = [];
  const calm = k < 0.2;

  // Bass: roots on the beat when calm; driving eighths with an octave hop when not.
  if (calm) {
    if (s === 0) out.push({ voice: 'bass', midi: chord.root, vel: 0.5, steps: 14 });
  } else if (s % 2 === 0) {
    const up = s === 6 || s === 14;
    out.push({ voice: 'bass', midi: chord.root + (up ? 12 : 0), vel: s % 4 === 0 ? 0.8 : 0.55, steps: 2 });
  }

  // Arp: chord tones climbing; eighths, sixteenths at high intensity; sparse when calm.
  const arpEvery = calm ? 4 : k >= 0.6 ? 1 : 2;
  if (s % arpEvery === 0) {
    const i = Math.floor(s / arpEvery);
    const pick = (i + Math.floor(hash(bar * 31 + i) * 2)) % tones.length;
    const oct = hash(bar * 17 + s) < 0.2 ? 12 : 0;
    out.push({ voice: 'arp', midi: chord.root + 24 + tones[pick]! + oct, vel: calm ? 0.25 : 0.35 + 0.3 * k, steps: arpEvery });
  }

  if (!calm) {
    if (k >= 0.3 && (s === 0 || s === 8 || (k >= 0.65 && (s === 4 || s === 12)) || (s === 10 && hash(bar) < 0.5))) {
      out.push({ voice: 'kick', midi: 0, vel: 0.9, steps: 1 });
    }
    if (k >= 0.5 && (s === 4 || s === 12)) out.push({ voice: 'snare', midi: 0, vel: 0.7, steps: 1 });
    if (k >= 0.25 && (s % 2 === 0 || k >= 0.75)) out.push({ voice: 'hat', midi: 0, vel: s % 4 === 2 ? 0.6 : 0.35, steps: 1 });
  }
  return out;
}
