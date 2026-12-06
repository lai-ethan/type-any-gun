// The pure half of the game's sound: every sound is a list of layers (an
// oscillator sweep, optionally FM'd, or a filtered noise burst, each with a
// start offset, length, envelope and volume), built here from the recipe or the
// event, and played by render/audio.ts with WebAudio (dsp.ts renders the same
// layers in tests). Nothing here touches WebAudio, the DOM or the clock;
// randomness comes in as a function. Original sound design throughout.
//
// A gun shot is built in parts, all driven by the recipe:
//   transient   a bright noise snap, shorter and harder on fast guns
//   body        the gun's character (look.sound), pitched by weight (kick, damage, size)
//   tail        filtered noise that rings off (the room reverb carries it further)
//   mechanism   bolt clack, servo whirr, pump, or a shell casing tinkling to the floor
//   sub         a low thump under heavy guns
//   elements    small tints from the gun's effects and flight (fire crackle, ice
//               shimmer, electric zap, void hum, homing chirp, rubbery bounce)
// and each family (single, burst, spread, beam, charge, thrown) shapes them its own
// way. A seed from the recipe (name, description, numbers) moves pitch, colour and
// mechanism, so every typed gun has its own voice; every repeat varies (vary()).

import type { EffectKind, EmitterKind, Look, Recipe } from '../../recipe/schema';

export type Rand = () => number;
export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export type Filter = 'lowpass' | 'highpass' | 'bandpass';

/** One voice of a sound: an oscillator sweep (f0 → f1) or filtered noise (filter sweeps f0 → f1). */
export interface Layer {
  src: 'osc' | 'noise';
  wave?: Wave;
  filter?: Filter;
  /** Filter Q for noise (default 1; dB for lowpass and highpass, as WebAudio reads it). */
  q?: number;
  f0: number;
  f1: number;
  /** Seconds after the sound starts. */
  at: number;
  dur: number;
  /** Peak gain, 0..1. */
  vol: number;
  /** Attack seconds (default 0.003: a click without a click). */
  attack?: number;
  /** Seconds held at peak before the decay. */
  hold?: number;
  /** Oscillator detune, cents. */
  detune?: number;
  /** FM: a sine modulator at f × ratio swings the frequency by index × f (metal, glass, bells). */
  fm?: { ratio: number; index: number };
  /** Oscillators: a fixed low-pass after the oscillator, Hz (warm pads and bass). */
  lp?: number;
}

/**
 * A sound to play. `cat` picks its bus and voice budget; `priority` decides what
 * still plays when voices run short (0 = first to drop, 3 = always).
 */
export interface Sound { cat: Category; priority: number; layers: Layer[] }

export type Category = 'fire' | 'hit' | 'kill' | 'effect' | 'enemy' | 'player' | 'step' | 'ui' | 'music' | 'ambience';

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const clamp01 = (x: number) => clamp(x, 0, 1);

type Extra = Pick<Layer, 'hold' | 'detune' | 'fm' | 'lp'>;
export function osc(wave: Wave, f0: number, f1: number, dur: number, vol: number, at = 0, attack?: number, extra?: Extra): Layer {
  return {
    src: 'osc', wave, f0: Math.max(20, f0), f1: Math.max(20, f1), at, dur, vol: clamp(vol, 1e-4, 1),
    ...(attack !== undefined ? { attack } : {}), ...(extra ?? {}),
  };
}
export function noise(filter: Filter, f0: number, f1: number, dur: number, vol: number, at = 0, q?: number, attack?: number, hold?: number): Layer {
  return {
    src: 'noise', filter, f0: clamp(f0, 20, 20000), f1: clamp(f1, 20, 20000), at, dur, vol: clamp(vol, 1e-4, 1),
    ...(q !== undefined ? { q } : {}), ...(attack !== undefined ? { attack } : {}), ...(hold !== undefined ? { hold } : {}),
  };
}
/** A metallic or glassy FM ping. */
const ping = (f: number, dur: number, vol: number, at = 0, ratio = 1.41, index = 0.8) => osc('sine', f, f * 0.995, dur, vol, at, 0.001, { fm: { ratio, index } });

/** Midi note to Hz. */
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** FNV-1a hash of a string to 32 bits. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** A deterministic 0..1 from a seed and a salt. */
function unit(seed: number, salt: number): number {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b9)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ guns

export type Element = 'fire' | 'ice' | 'shock' | 'explode' | 'void' | 'homing' | 'bounce' | 'heal';
export type Mechanism = 'bolt' | 'servo' | 'shell' | 'pump' | 'none';

/** What a recipe sounds like, worked out once per gun. */
export interface GunVoice {
  sound: Look['sound'];
  kind: EmitterKind;
  /** 0..1: kick, damage and projectile size together. */
  weight: number;
  /** 0..1: fire rate from slow (≤ 1/s) to very fast (≥ 16/s). */
  fast: number;
  /** Pitch multiplier: heavy guns are lower, fast ones a little higher, and the seed moves it ±7%. */
  pitch: number;
  /** Length multiplier for the body and tail. */
  len: number;
  /** Loudness of one shot, 0..1 (fast guns are quieter per shot). */
  vol: number;
  /** Heavy enough for a sub thump. */
  thump: boolean;
  /** Pellets per shot. */
  pellets: number;
  /** Shortest gap between two fire sounds, seconds. */
  gapS: number;
  /** The recipe's seed: the same gun always sounds the same, two guns differ. */
  seed: number;
  /** 0..1: the body's colour (dark → bright), from the seed. */
  color: number;
  mech: Mechanism;
  /** Up to two element tints. */
  elements: Element[];
  /** 0..1: how strong the gun is overall (the build fanfare). */
  power: number;
  /** Reload seconds (for the reload sequence). */
  reloadS: number;
  /** A silenced gun (recipe look.silent): each shot is a soft, muffled cough (fireSound). */
  silent?: boolean;
}

const ELEMENT_OF: Partial<Record<EffectKind, Element>> = {
  burn: 'fire', freeze: 'ice', shock: 'shock', explode: 'explode', corpseExplode: 'explode', pull: 'void', gravityFlip: 'void',
  gravityWorld: 'void', heal: 'heal', leech: 'heal',
};

/** The recipe's seed: its name, description and the numbers that shape it. */
export function recipeSeed(r: Recipe): number {
  const e = r.emitter, p = r.projectile;
  return hashString(`${r.look.name}|${r.description ?? ''}|${e.kind}|${e.rate}|${e.count}|${p.damage}|${p.size}|${p.speed}|${r.look.sound}`);
}

export function gunVoice(r: Recipe): GunVoice {
  const e = r.emitter;
  const p = r.projectile;
  const weight = clamp01(0.45 * e.kick + 0.3 * clamp01(p.damage / 50) + 0.25 * clamp01((p.size - 0.1) / 0.9));
  const fast = clamp01((e.rate - 1) / 15);
  const sound = r.look.sound;
  const seed = recipeSeed(r);
  const elements: Element[] = [];
  for (const rule of r.rules ?? []) {
    const el = ELEMENT_OF[rule.effect.kind];
    if (el && !elements.includes(el)) elements.push(el);
  }
  for (const f of p.flight ?? []) {
    if (f === 'homing' && !elements.includes('homing')) elements.push('homing');
    if (f === 'bouncing' && !elements.includes('bounce')) elements.push('bounce');
  }
  const energy = sound === 'zap' || sound === 'whir' || sound === 'chime' || e.kind === 'beam';
  const mech: Mechanism = e.kind === 'beam' || e.kind === 'thrown' ? 'none'
    : e.kind === 'spread' ? 'pump'
    : energy ? 'servo'
    : weight > 0.55 || e.kind === 'charge' ? 'bolt'
    : unit(seed, 3) < 0.75 ? 'shell' : 'bolt';
  const dps = Math.max(0.1, p.damage * e.rate * Math.max(1, e.kind === 'spread' ? e.count : 1));
  return {
    sound,
    kind: e.kind,
    weight,
    fast,
    pitch: (1.25 - 0.55 * weight) * (1 + 0.25 * fast) * (0.93 + 0.14 * unit(seed, 1)),
    len: (0.6 + 0.6 * weight) * (1 - 0.5 * fast),
    vol: (0.3 + 0.35 * weight) * (1 - 0.4 * fast),
    thump: weight > 0.5 || sound === 'boom' || (sound === 'thump' && weight > 0.3),
    pellets: e.kind === 'spread' ? e.count : 1,
    gapS: e.kind === 'beam' ? 0.09 : clamp(0.5 / Math.max(0.2, e.rate), 0.025, 0.06),
    seed,
    color: unit(seed, 2),
    mech,
    elements: elements.slice(0, 2),
    power: clamp01(Math.log10(dps) / 3),
    reloadS: e.reloadS,
    ...(r.look.silent === 1 ? { silent: true } : {}),
  };
}

/** Random pitch for one shot: ±4%. */
const jitter = (rand: Rand) => 0.96 + rand() * 0.08;

/** Layers a shot may use: fast guns 3, slow heavy guns the full 6, everything else 4 (spread 5 for its smear). */
export function shotBudget(v: Pick<GunVoice, 'fast' | 'weight' | 'kind'>): number {
  if (v.fast >= 0.4) return 3;
  if (v.weight > 0.55 && v.fast < 0.3) return 6;
  return v.kind === 'spread' ? 5 : 4;
}

/**
 * Per-shot gain by fire rate: a gun firing r shots a second plays each shot at
 * about sqrt(3 / r), so a second of a 15-shot/s gun is barely louder than a second
 * of a 3-shot/s one (and not fatiguing). 1 at 3 shots/s and slower.
 */
export function rateGain(fast: number): number {
  const rate = 1 + 15 * clamp01(fast);
  return clamp(Math.sqrt(3 / rate), 0.42, 1);
}

/**
 * One shot. Built in order of importance (transient, body, tail, then sub, family
 * shape, the rest of the body, element tint, mechanism) and cut to the gun's
 * budget (shotBudget): a fast gun is a clean 2-3 layer snap, only a slow heavy gun
 * gets the full voice. `charge01` (charge guns) makes the release bigger; `n`
 * counts shots (fast guns drop a shell casing only every few shots).
 */
/** How quiet a silenced shot is against the same gun unsilenced (peak gain). */
export const SILENT_SHOT_GAIN = 0.35;
/** A silenced shot keeps nothing above this (Hz): no crack, only the cough. */
export const SILENT_SHOT_LP = 900;

/** One shot of the gun `v` (a silenced gun's shot is the same shot, muffled: low-passed and soft). */
export function fireSound(v: GunVoice, rand: Rand, charge01 = 0, n = 0): Sound {
  const s = loudFire(v, rand, charge01, n);
  if (!v.silent) return s;
  const layers: Layer[] = [];
  for (const l of s.layers) {
    if (l.src === 'noise' && l.filter === 'highpass') continue; // the crack goes
    const m: Layer = { ...l, vol: l.vol * SILENT_SHOT_GAIN, f0: Math.min(l.f0, SILENT_SHOT_LP), f1: Math.min(l.f1, SILENT_SHOT_LP) };
    if (l.src === 'osc') m.lp = Math.min(l.lp ?? SILENT_SHOT_LP, SILENT_SHOT_LP);
    layers.push(m);
  }
  // The cough: a short low puff of air.
  layers.push(noise('lowpass', 800, 220, 0.06, clamp01(v.vol) * 0.25, 0, 1, 0.002));
  return { ...s, layers };
}

function loudFire(v: GunVoice, rand: Rand, charge01 = 0, n = 0): Sound {
  const c = clamp01(charge01);
  const p = v.pitch * jitter(rand) * (1 - 0.15 * c);
  const L = v.len * (1 + 0.6 * c);
  const V = clamp01(v.vol * rateGain(v.fast) * (1 + 0.5 * c));
  const bright = 0.75 + 0.5 * v.color;
  // Transient: a bright noise snap (shorter and harder on fast guns and bursts).
  const snap = v.kind === 'burst' ? 0.7 : 1;
  const transient = noise('highpass', 4200 * p * bright, 2500 * p, (0.016 + 0.01 * v.weight) * snap, V * 0.7, 0, 1, 0.0008);
  if (v.kind === 'beam') {
    // The beam's loop carries it; each pulse is only a soft tick.
    return { cat: 'fire', priority: 1, layers: [transient, osc('square', 1600 * p, 1200 * p, 0.02, V * 0.12)] };
  }
  // Body: the gun's character (the first layer is its core; the rest are colour).
  const body: Layer[] = [];
  switch (v.sound) {
    case 'pew':
      body.push(osc(v.color > 0.5 ? 'square' : 'sawtooth', 1250 * p, 240 * p, 0.08 * L, V * 0.3));
      body.push(osc('triangle', 2500 * p, 480 * p, 0.05 * L, V * 0.16, 0, 0.001, { detune: 9 }));
      break;
    case 'zap':
      body.push(osc('sawtooth', 2000 * p, 150 * p, 0.1 * L, V * 0.26));
      body.push(noise('bandpass', 3300 * p, 1500 * p, 0.05 * L, V * 0.3, 0, 3));
      break;
    case 'thump':
      body.push(osc('sine', 190 * p, 48 * p, 0.14 * L, V * 0.85));
      body.push(noise('lowpass', 1800 * p * bright, 300, 0.06 * L, V * 0.4, 0, 0.5));
      break;
    case 'boom':
      body.push(osc('sine', 110 * p, 32 * p, 0.3 * L, V * 0.9));
      body.push(noise('lowpass', 2200 * p * bright, 120, 0.25 * L, V * 0.8));
      break;
    case 'whir':
      body.push(osc('triangle', 320 * p, 950 * p, 0.09 * L, V * 0.32));
      body.push(osc('sawtooth', 334 * p, 990 * p, 0.09 * L, V * 0.1, 0, 0.003, { detune: -12 }));
      break;
    case 'chime':
      body.push(osc('sine', 1046 * p, 1046 * p, 0.22 * L, V * 0.3, 0, 0.002));
      body.push(ping(1568 * p, 0.16 * L, V * 0.18, 0, 2.0, 0.3));
      break;
  }
  // Tail: filtered noise that rings off, a little longer and darker for heavy guns.
  const tailDur = (0.04 + 0.12 * v.weight) * L * (v.kind === 'burst' ? 0.7 : 1);
  const tail = noise('lowpass', (3200 - 2200 * v.weight) * p * bright, 200, tailDur, V * (0.25 + 0.3 * v.weight));
  const extra: Layer[] = [];
  if (v.thump) extra.push(osc('sine', 95 * p, 34, 0.12 + 0.14 * v.weight + 0.2 * c, V * (0.6 + 0.3 * v.weight)));
  if (c > 0.05) {
    // The charge resolving: a falling whoosh of stored energy.
    extra.push(osc('sawtooth', 1800 * p, 120 * p, 0.2 * c + 0.05, V * 0.25 * c));
  }
  if (v.kind === 'spread') {
    // Pellets leaving a few hundred microseconds apart: a thick smeared blast, and a chesty low body.
    const k = Math.min(2, Math.max(1, Math.floor(v.pellets / 4)));
    for (let i = 0; i < k; i++) extra.push(noise('bandpass', (1800 + 500 * i) * p, 700 * p, 0.06 * L, V * Math.min(0.45, 0.12 + v.pellets * 0.03), 0.0015 * i + 0.0005, 0.8, 0.001));
    extra.push(osc('sine', 150 * p, 55, 0.1 * L, V * 0.5));
  }
  if (v.kind === 'thrown') extra.push(noise('bandpass', 600, 1800, 0.12, V * 0.25, 0, 2, 0.02)); // the toss whoosh
  // An element tint outranks the body's colour layer: a fire gun should sound like fire even when lean.
  if (v.elements[0]) extra.push(...elementLayers(v.elements[0], p, V, rand).slice(0, 1));
  extra.push(...body.slice(1));
  extra.push(...mechLayers(v, p, V, n));
  const layers = [transient, body[0]!, tail, ...extra].slice(0, shotBudget(v));
  // Priority 2: the player's own gun is never thinned; it takes the oldest quiet voices (steps, bounces, far enemy fire) instead.
  return { cat: 'fire', priority: 2, layers };
}

/** The mechanism: bolt clack, servo whirr, pump ka-chunk, or a shell casing landing a moment later. */
function mechLayers(v: GunVoice, p: number, V: number, n: number): Layer[] {
  switch (v.mech) {
    case 'bolt':
      return [
        noise('bandpass', 2600 * p, 2200 * p, 0.018, V * 0.22, 0.045 + 0.03 * v.weight, 6, 0.0008),
        noise('bandpass', 1900 * p, 1600 * p, 0.022, V * 0.2, 0.085 + 0.05 * v.weight, 5, 0.0008),
      ];
    case 'servo':
      return [osc('triangle', 700 * p, 1400 * p, 0.06, V * 0.07, 0.03, 0.01, { detune: 7 })];
    case 'pump':
      return [
        noise('bandpass', 900, 700, 0.05, V * 0.25, 0.22, 3, 0.004),
        noise('bandpass', 1500, 1300, 0.04, V * 0.3, 0.3, 4, 0.002),
      ];
    case 'shell': {
      // Fast guns drop a casing every few shots, so the floor is not a cymbal.
      const every = v.fast > 0.5 ? 4 : v.fast > 0.25 ? 2 : 1;
      if (n % every !== 0) return [];
      const f = 4200 + 1400 * v.color;
      return [ping(f, 0.04, V * 0.05, 0.24, 2.76, 0.6)];
    }
    default:
      return [];
  }
}

/** A gun's element tint on each shot (at most two layers per element). */
function elementLayers(el: Element, p: number, V: number, rand: Rand): Layer[] {
  switch (el) {
    case 'fire':
      return [
        noise('bandpass', 1500 + rand() * 2000, 1000, 0.012, V * 0.2, 0.02 + rand() * 0.08, 6, 0.001),
        noise('bandpass', 600, 1400, 0.14, V * 0.12, 0, 1, 0.03),
      ];
    case 'ice':
      return [ping(2637 * p, 0.18, V * 0.08, 0.01, 1.41, 0.5)];
    case 'shock':
      return [osc('sawtooth', 3200 * p, 600 * p, 0.05, V * 0.08), noise('bandpass', 4000, 2600, 0.05, V * 0.12, 0, 6)];
    case 'explode':
      return [noise('lowpass', 500, 120, 0.12, V * 0.3, 0, 0.5)];
    case 'void':
      return [osc('sine', 70, 40, 0.25, V * 0.25, 0, 0.02, { detune: 25 })];
    case 'homing':
      return [osc('triangle', 900 * p, 1300 * p, 0.05, V * 0.07, 0.02, 0.005)];
    case 'bounce':
      return [osc('sine', 300 * p, 600 * p, 0.06, V * 0.08, 0.01, 0.003)];
    case 'heal':
      return [osc('triangle', hz(84) * p, hz(84) * p, 0.1, V * 0.05, 0.02, 0.004)];
  }
}

/** Sustained beam loop while a beam fires: oscillators, filter, a wobble, and an element tint. */
export function beamHum(v: GunVoice): { f: number; wave: Wave; filterHz: number; vol: number; detune: number; lfoHz: number; lfoDepth: number; grit: number } {
  const base: Record<Look['sound'], [number, Wave]> = {
    pew: [220, 'square'], zap: [165, 'sawtooth'], thump: [82, 'sawtooth'], boom: [55, 'sawtooth'],
    whir: [196, 'triangle'], chime: [330, 'triangle'],
  };
  const [f, wave] = base[v.sound];
  const shock = v.elements.includes('shock');
  return {
    f: f * v.pitch, wave, filterHz: (900 + 2400 * (1 - v.weight)) * (0.8 + 0.4 * v.color), vol: 0.1 + 0.08 * v.weight, detune: 7,
    lfoHz: shock ? 23 : 5 + 6 * v.fast, lfoDepth: shock ? 0.5 : 0.25, grit: shock || v.elements.includes('fire') ? 0.08 : 0.02,
  };
}

/** The beam lighting: a snap and a rising ignition. */
export function beamStart(v: GunVoice): Sound {
  const h = beamHum(v);
  return { cat: 'fire', priority: 2, layers: [
    noise('highpass', 3000, 1500, 0.03, 0.3, 0, 1, 0.001),
    osc('sine', h.f * 0.5, h.f, 0.14, 0.3, 0, 0.004),
    osc(h.wave, h.f * 0.7, h.f * 2, 0.12, 0.08, 0, 0.004),
  ] };
}

/** The beam cutting out: a falling power-down and a puff. */
export function beamStop(v: GunVoice): Sound {
  const h = beamHum(v);
  return { cat: 'fire', priority: 1, layers: [
    osc(h.wave, h.f * 2, h.f * 0.5, 0.18, 0.07, 0, 0.004),
    noise('lowpass', 2400, 300, 0.12, 0.08, 0, 0.5, 0.004),
  ] };
}

/** Charge-up whine for a charge held to `c01`: rising pitch and loudness, a shimmer joining near the top. */
export function chargeWhine(v: GunVoice, c01: number): { f: number; vol: number; shimmer: number } {
  const c = clamp01(c01);
  return { f: (260 + 1400 * c * c) * v.pitch, vol: 0.02 + 0.1 * c, shimmer: c > 0.6 ? (c - 0.6) / 0.4 : 0 };
}

/**
 * The reload in parts, timed to the reload's length: release click, mag out,
 * (energy guns: a servo spin), mag in, and the bolt or charge at the end.
 */
export function reloadSound(seconds: number, v?: Pick<GunVoice, 'weight' | 'mech' | 'pitch'>): Sound {
  const s = clamp(Number.isFinite(seconds) ? seconds : 1, 0.2, 2.4);
  const w = v?.weight ?? 0.4;
  const p = clamp(v?.pitch ?? 1, 0.6, 1.5);
  const energy = v?.mech === 'servo';
  const clack = (at: number, f: number, vol: number): Layer[] => [noise('bandpass', f * p, f * 0.8 * p, 0.03, vol, at, 4, 0.0008)];
  const layers: Layer[] = [
    ...clack(0.02, 2800, 0.12), // release
    noise('bandpass', 1200 * p, 700 * p, 0.12 + 0.06 * w, 0.08, 0.08, 2, 0.02), // the mag sliding out
    ...clack(s * 0.62, 1700 - 500 * w, 0.2), // mag in
  ];
  if (energy) layers.push(osc('triangle', 300 * p, 1500 * p, s * 0.4, 0.05, s * 0.2, 0.05, { detune: 8 }));
  if (v?.mech === 'pump') layers.push(...clack(s * 0.85, 900, 0.22), ...clack(s * 0.93, 1400, 0.24));
  else layers.push(...clack(s * 0.9, 2200 - 600 * w, 0.18)); // bolt or charge
  if (energy) layers.push(osc('sine', hz(84) * p, hz(91) * p, 0.1, 0.05, s * 0.93, 0.004));
  return { cat: 'player', priority: 1, layers };
}

// ------------------------------------------------------------------ hits and kills

/**
 * The hit tick for a hit of `damage`, on a log scale from 1 to HIT_TICK_FULL: its pitch
 * falls, and its loudness, length and low body grow with the damage, so a scratch is
 * a thin click and a heavy hit a fat tock. `body` (0..1) fades in from 60% of the scale (about 18 damage).
 */
export const HIT_TICK_FULL = 120;
export function hitTick(damage: number): { f: number; vol: number; dur: number; body: number } {
  const d = clamp01(Math.log10(Math.max(1, Number.isFinite(damage) ? damage : 1)) / Math.log10(HIT_TICK_FULL));
  return { f: 3000 - 1300 * d, vol: 0.09 + 0.13 * d, dur: 0.022 + 0.03 * d, body: d > 0.6 ? (d - 0.6) / 0.4 : 0 };
}

/** Hit marker on a body: a crisp mid tick with a dull knock under it, scaled by damage (hitTick). */
export function hitSound(damage: number, rand: Rand): Sound {
  const k = hitTick(damage);
  const p = 1 + (rand() - 0.5) * 0.06;
  const layers: Layer[] = [
    osc('square', k.f * p, k.f * 0.85 * p, k.dur, k.vol * 0.8, 0, 0.001),
    noise('bandpass', 2200 * p, 1400, 0.03, 0.14 + 0.08 * k.body, 0, 2, 0.001),
  ];
  if (k.body > 0) layers.push(osc('triangle', 760 * p, 380 * p, 0.06, 0.12 * k.body), osc('sine', 190 * p, 90, 0.08, 0.22 * k.body));
  return { cat: 'hit', priority: k.body > 0.5 ? 2 : 1, layers };
}

/**
 * A weak-point hit (crit): brighter and glassier than a body hit, a metallic FM
 * "tink" a fifth above and a short ring, so it is told apart without looking.
 */
export function critSound(damage: number, rand: Rand): Sound {
  const k = hitTick(damage);
  const p = 1 + (rand() - 0.5) * 0.04;
  return {
    cat: 'hit', priority: 2, layers: [
      osc('square', k.f * 1.3 * p, k.f * 1.2 * p, k.dur, k.vol * 0.6, 0, 0.001),
      ping(3520 * p, 0.09, 0.14, 0, 1.5, 0.35),
      osc('sine', 5274 * p, 5200 * p, 0.12, 0.08, 0.01, 0.001),
      noise('bandpass', 7000, 6000, 0.04, 0.2, 0, 6, 0.001),
      ...(k.body > 0 ? [osc('sine', 200 * p, 90, 0.08, 0.2 * k.body)] : []),
    ],
  };
}

/** A hit on the boss: a heavy armour clank (inharmonic FM) with the tick on top. */
export function bossHitSound(damage: number, rand: Rand): Sound {
  const k = hitTick(damage);
  const p = 1 + (rand() - 0.5) * 0.08;
  return { cat: 'hit', priority: 1, layers: [
    osc('square', k.f * p, k.f * 0.85 * p, k.dur, k.vol * 0.7, 0, 0.001),
    ping(180 * p, 0.25, 0.2 + 0.1 * k.body, 0, 2.76, 1.6),
    noise('lowpass', 1600, 300, 0.12, 0.2, 0, 0.5, 0.001),
  ] };
}

/** A headshot kill: a short high ding with a glassy crack (plays on top of the kill sound). */
export function headshotSound(rand: Rand): Sound {
  const p = 1 + (rand() - 0.5) * 0.03;
  return {
    cat: 'kill', priority: 3, layers: [
      osc('sine', hz(96) * p, hz(96) * p, 0.18, 0.11, 0, 0.001),
      osc('square', 1760 * p, 880 * p, 0.06, 0.07, 0, 0.001),
      noise('highpass', 4000, 9000, 0.08, 0.1, 0, 1, 0.001),
    ],
  };
}

/** A shield enemy's plate stopped the shot: a hard deflection ping and a spray of sparks. */
export function blockedSound(rand: Rand): Sound {
  const p = 1 + (rand() - 0.5) * 0.1;
  return { cat: 'hit', priority: 0, layers: [
    ping(620 * p, 0.12, 0.1, 0, 2.31, 1.2),
    noise('bandpass', 1400 * p, 900, 0.06, 0.15, 0, 4, 0.001),
    noise('highpass', 6000, 3000, 0.05, 0.06, 0.01, 1, 0.001),
  ] };
}

export type BaseEnemyName = 'chaser' | 'shooter' | 'shield' | 'swarm' | 'boss';
export type VariantName = 'bomber' | 'sniper' | 'splitter' | 'splitling' | 'charger' | 'healer';
/** An enemy's real kind (sim/enemies.ts kindOf), or a dummy. */
export type EnemyKindName = BaseEnemyName | VariantName | 'dummy';
/** The body a variant borrows: its sound when it has none of its own. */
export const VARIANT_BASE: Record<VariantName, BaseEnemyName> = {
  bomber: 'shooter', sniper: 'shooter', healer: 'shooter', splitter: 'chaser', charger: 'chaser', splitling: 'swarm',
};
const baseOf = (k: EnemyKindName): BaseEnemyName | 'dummy' => (k in VARIANT_BASE ? VARIANT_BASE[k as VariantName] : k as BaseEnemyName | 'dummy');

/** Kill confirm (the same for every kill, so it reads at once) plus one short death layer per kind. */
export function killSound(real: EnemyKindName, rand: Rand): Sound {
  const kind = baseOf(real);
  const p = 0.95 + rand() * 0.1;
  const confirm: Layer[] = [
    osc('square', 1318, 1318, 0.045, 0.12, 0, 0.001),
    osc('square', 1975, 1975, 0.08, 0.11, 0.04, 0.001),
    // The crunch: a mid noise bite under the confirm.
    noise('bandpass', 1100 * p, 320, 0.1, 0.3, 0, 1.6, 0.002),
  ];
  let death: Layer[];
  switch (kind) {
    case 'chaser':
      death = [osc('sawtooth', 320 * p, 55, 0.18, 0.12)]; // a servo dying
      break;
    case 'shooter':
      death = [osc('triangle', 1400 * p, 180, 0.16, 0.15)];
      break;
    case 'shield':
      death = [ping(1247 * p, 0.24, 0.08, 0, 2.31, 1.0)];
      break;
    case 'swarm':
      return { cat: 'kill', priority: 1, layers: [
        osc('square', 1900 * p, 700, 0.04, 0.1, 0, 0.001), noise('bandpass', 1400 * p, 500, 0.06, 0.18, 0, 2, 0.002),
      ] };
    case 'boss':
      return {
        cat: 'kill', priority: 3, layers: [
          ...confirm,
          osc('sawtooth', 160, 30, 1.2, 0.3, 0, 0.01),
          osc('sine', 60, 22, 1.1, 0.5),
          noise('lowpass', 2500, 40, 1.4, 0.5),
        ],
      };
    default:
      death = [noise('lowpass', 900, 200, 0.1, 0.15)];
  }
  return { cat: 'kill', priority: 2, layers: [...confirm, ...death] };
}

// ------------------------------------------------------------------ effects

/** A gun bounce: a rubbery ping that climbs a whole tone per bounce in a run (capped at 8). */
export function bounceSound(n: number, rand: Rand): Sound {
  const k = clamp(Math.floor(Number.isFinite(n) ? n : 0), 0, 8);
  const p = 2 ** ((2 * k) / 12) * (0.98 + rand() * 0.04);
  return { cat: 'effect', priority: 0, layers: [
    osc('triangle', 650 * p, 1200 * p, 0.05, 0.12, 0, 0.002), osc('sine', 1300 * p, 1900 * p, 0.035, 0.05, 0, 0.002),
  ] };
}

/** A homing shot's whirr loop: frequency, loudness and wobble for `count` live homing shots. */
export function homingWhirr(count: number): { f: number; vol: number; lfoHz: number } {
  // One voice for every homing shot in the air, barely growing past two: a hint, not a swarm.
  const c = clamp(Number.isFinite(count) ? count : 0, 0, 12);
  return { f: 520 + 25 * Math.min(2, c), vol: c <= 0 ? 0 : 0.008 + 0.002 * Math.min(2, c), lfoHz: 7 + Math.min(2, c) };
}

export function effectSound(kind: EffectKind | 'bounce', radius: number, rand: Rand): Sound | null {
  const r = clamp01(radius / 8);
  const p = 0.95 + rand() * 0.1;
  const L: Layer[] = [];
  let priority = 1;
  switch (kind) {
    case 'explode': case 'corpseExplode': {
      priority = 2;
      L.push(noise('highpass', 3500, 1500, 0.03, 0.5, 0, 1, 0.0008)); // crack
      L.push(osc('sine', 70 * p, 24, 0.45 + 0.25 * r, 0.75, 0, 0.002)); // sub-bass
      L.push(noise('lowpass', 2400, 60, 0.45 + 0.3 * r, 0.65)); // body
      L.push(noise('lowpass', 220, 40, 0.7 + 0.4 * r, 0.3, 0.05, 0.5, 0.08)); // low rumble rolling off
      // Debris: a few bits landing over the next half second, quieter as they go.
      const bits = 2 + Math.round(r);
      for (let i = 0; i < bits; i++) {
        const at = 0.1 + 0.4 * (i / bits) + 0.05 * rand();
        L.push(noise('bandpass', 1200 + rand() * 3000, 900, 0.015, 0.12 * (1 - i / (bits + 1)), at, 5, 0.001));
      }
      break;
    }
    case 'bounce':
      return bounceSound(0, rand);
    case 'freeze':
      // Glassy: a bright inharmonic cluster that rings, with a crackle of frost.
      L.push(ping(2637 * p, 0.4, 0.07, 0, 1.41, 0.4));
      L.push(osc('sine', 3729 * p, 3700 * p, 0.3, 0.05, 0.01, 0.002));
      L.push(osc('sine', 5274 * p, 5200 * p, 0.2, 0.03, 0.02, 0.002));
      L.push(noise('highpass', 7000, 4000, 0.12, 0.12));
      for (let i = 0; i < 3; i++) L.push(noise('highpass', 6000 + rand() * 3000, 6000, 0.008, 0.08, 0.04 + rand() * 0.2, 1, 0.001));
      break;
    case 'burn':
      // Crackle: tiny bandpassed pops at random moments, over a soft roaring whoosh.
      for (let i = 0; i < 5; i++) L.push(noise('bandpass', 1200 + rand() * 2500, 900, 0.012, 0.18, rand() * 0.18, 6, 0.001));
      L.push(noise('bandpass', 500, 900, 0.25, 0.08, 0, 1, 0.04));
      L.push(noise('lowpass', 300, 200, 0.3, 0.06, 0, 0.5, 0.05));
      break;
    case 'zone':
      L.push(noise('bandpass', 700, 300, 0.4, 0.1, 0, 1.5, 0.08));
      break;
    case 'shock':
      L.push(osc('sawtooth', 120 * p, 120 * p, 0.12, 0.12));
      L.push(osc('square', 1800 * p, 300 * p, 0.06, 0.08, 0, 0.001, { fm: { ratio: 7.1, index: 0.4 } }));
      L.push(osc('square', 2400 * p, 600 * p, 0.05, 0.06, 0.06));
      L.push(noise('bandpass', 4000, 2500, 0.1, 0.18, 0, 5));
      break;
    case 'mark':
      L.push(ping(1760 * p, 0.08, 0.07, 0, 2, 0.2));
      break;
    case 'pull': case 'gravityFlip': case 'gravityWorld':
      // A black hole: two low sines beating, a swirl sweeping inward, a sub that sinks.
      priority = 2;
      L.push(osc('sine', 55 * p, 48 * p, 1.2, 0.3, 0, 0.15, { hold: 0.4 }));
      L.push(osc('sine', 58.5 * p, 50 * p, 1.2, 0.25, 0, 0.15, { hold: 0.4 }));
      L.push(noise('bandpass', 2200, 250, 0.9, 0.18, 0, 3, 0.25));
      L.push(osc('triangle', 440 * p, 110 * p, 0.8, 0.04, 0.05, 0.2));
      break;
    case 'yank': case 'grapple': case 'magnet': case 'lowGravitySelf': case 'launchEnemy':
      // Whoosh inward: noise sweeping up as it swells, under a falling sine.
      L.push(noise('bandpass', 300, 2200, 0.45, 0.25, 0, 2, 0.3));
      L.push(osc('sine', 110 * p, 40, 0.5, 0.25, 0, 0.1));
      break;
    case 'push': case 'recoilJump': case 'rocketJump': case 'jumpBoost': case 'glide': case 'jetpack': case 'fear':
      L.push(noise('bandpass', 2000, 300, 0.25, 0.25, 0, 1.5));
      L.push(osc('sine', 160 * p, 55, 0.2, 0.3));
      break;
    case 'teleport': case 'swap': case 'blink': case 'invisibility': case 'polymorph': case 'reveal':
      L.push(osc('sine', 300 * p, 2400 * p, 0.12, 0.14));
      L.push(osc('triangle', 2400 * p, 300 * p, 0.12, 0.08, 0.08));
      L.push(noise('highpass', 5000, 8000, 0.15, 0.06));
      break;
    case 'heal': case 'leech': case 'maxPipUp': case 'extraLife': case 'dropPickup': case 'luck': case 'scoreMult': case 'bounty':
      priority = 2;
      for (const [i, m] of [72, 76, 79, 84].entries()) L.push(osc('triangle', hz(m), hz(m), 0.12, 0.1, i * 0.05));
      break;
    case 'shield': case 'armor': case 'invulnerable': case 'thorns':
      priority = 2;
      L.push(osc('square', 440, 880, 0.2, 0.06), osc('sine', 660, 1320, 0.3, 0.1), noise('highpass', 6000, 6000, 0.2, 0.05, 0, 1, 0.05));
      break;
    case 'slowTime': case 'freezeTime': case 'slowEnemies':
      priority = 2;
      L.push(osc('sine', 440, 80, 0.8, 0.22), osc('triangle', 660, 120, 0.8, 0.08));
      break;
    case 'confetti': case 'stunDance':
      for (let i = 0; i < 5; i++) L.push(osc('square', 900 + rand() * 1500, 1200 + rand() * 1500, 0.04, 0.04, i * 0.035));
      break;
    case 'grow': case 'damageBoost': case 'rateBoost': case 'speedBoost': case 'dashBoost': case 'dashReset': case 'reloadBoost':
    case 'ammoRefill': case 'growSelf': case 'enlarge': case 'rampDamage':
      L.push(osc('triangle', 300 * p, 900 * p, 0.15, 0.12));
      break;
    case 'shrink': case 'charm': case 'shrinkSelf':
      L.push(osc('triangle', 900 * p, 300 * p, 0.15, 0.12));
      break;
    case 'split': case 'spawn': case 'ricochet': case 'chainOnDeath':
    case 'summonDrone': case 'summonPet': case 'summonTurret': case 'summonOrbs': case 'summonDecoy':
      L.push(osc('square', 900 * p, 1400 * p, 0.035, 0.07), osc('square', 1300 * p, 1900 * p, 0.035, 0.05, 0.03));
      break;
    default:
      // Any newer kind (keyed by name): a short lift so nothing is silent.
      return liftSound(String(kind), rand);
  }
  return { cat: 'effect', priority, layers: L };
}

/** A short rising lift for any effect without its own sound, its interval from the name. */
function liftSound(kind: string, rand: Rand): Sound {
  const h = hashString(kind);
  const step = [4, 5, 7, 9][h % 4]!;
  const root = 72 + ((h >>> 3) % 5);
  const p = 0.99 + rand() * 0.02;
  return { cat: 'effect', priority: 1, layers: [
    osc('triangle', hz(root) * p, hz(root + step) * p, 0.14, 0.09, 0, 0.004),
    osc('sine', hz(root + 12) * p, hz(root + 12 + step) * p, 0.18, 0.05, 0.06, 0.004),
  ] };
}

// ------------------------------------------------------------------ enemies

export type EnemyCue = 'spawn' | 'alert' | 'windup' | 'fire' | 'stomp' | 'roar';

/**
 * Each enemy kind's idle voice: the servo loop the nearest few hum while alive
 * (base pitch, wave, wobble rate and depth, filter, loudness). Told apart by ear.
 */
export interface EnemyIdentity { f: number; wave: Wave; lfoHz: number; lfoDepth: number; filterHz: number; vol: number }
export function enemyIdentity(real: EnemyKindName): EnemyIdentity | null {
  switch (real) {
    case 'chaser': return { f: 62, wave: 'sawtooth', lfoHz: 9, lfoDepth: 0.15, filterHz: 420, vol: 0.05 };
    case 'charger': return { f: 48, wave: 'sawtooth', lfoHz: 14, lfoDepth: 0.2, filterHz: 380, vol: 0.06 };
    case 'splitter': return { f: 88, wave: 'square', lfoHz: 4, lfoDepth: 0.3, filterHz: 500, vol: 0.04 };
    case 'shooter': return { f: 220, wave: 'triangle', lfoHz: 3, lfoDepth: 0.04, filterHz: 1600, vol: 0.03 };
    case 'sniper': return { f: 330, wave: 'sine', lfoHz: 0.7, lfoDepth: 0.02, filterHz: 2400, vol: 0.02 };
    case 'bomber': return { f: 110, wave: 'square', lfoHz: 2, lfoDepth: 0.06, filterHz: 700, vol: 0.04 };
    case 'healer': return { f: hz(64), wave: 'triangle', lfoHz: 5, lfoDepth: 0.01, filterHz: 1800, vol: 0.025 };
    case 'shield': return { f: 41, wave: 'sawtooth', lfoHz: 1.2, lfoDepth: 0.08, filterHz: 300, vol: 0.06 };
    case 'swarm': case 'splitling': return { f: 410, wave: 'square', lfoHz: 31, lfoDepth: 0.12, filterHz: 2600, vol: 0.018 };
    case 'boss': return { f: 36.7, wave: 'sawtooth', lfoHz: 0.5, lfoDepth: 0.05, filterHz: 260, vol: 0.09 };
    default: return null;
  }
}

export function enemySound(real: EnemyKindName, cue: EnemyCue, rand: Rand): Sound | null {
  const p = 0.95 + rand() * 0.1;
  const s = (layers: Layer[], priority = 1): Sound => ({ cat: 'enemy', priority, layers });
  if (real === 'dummy') return null;
  const own = variantSound(real, cue, p, rand);
  if (own !== undefined) return own;
  const kind = baseOf(real);
  if (cue === 'roar' || (kind === 'boss' && cue === 'spawn')) {
    return s([
      osc('sawtooth', 70 * p, 48, 1.1, 0.25, 0, 0.12),
      osc('sawtooth', 105 * p, 70, 1.0, 0.15, 0, 0.12, { detune: 15 }),
      noise('lowpass', 900, 200, 1.0, 0.25, 0, 1, 0.15),
      osc('sine', 46, 34, 1.2, 0.35, 0, 0.1),
    ], 3);
  }
  if (cue === 'stomp') return s([osc('sine', 75 * p, 28, 0.3, 0.55), noise('lowpass', 400, 80, 0.25, 0.35), ping(140 * p, 0.2, 0.06, 0, 2.76, 1.2)], 2);
  if (cue === 'alert') {
    // A bark: two quick chirps in the kind's own register, with a formant-ish band over them.
    const f = (enemyIdentity(real)?.f ?? 200) * 4 * p;
    return s([
      osc('square', f, f * 1.5, 0.05, 0.06, 0, 0.003), osc('square', f * 1.2, f * 0.9, 0.07, 0.06, 0.07, 0.003),
      noise('bandpass', f * 3, f * 2, 0.1, 0.05, 0, 4, 0.005),
    ]);
  }
  if (cue === 'spawn') {
    switch (kind) {
      case 'chaser': return s([osc('sawtooth', 80 * p, 240 * p, 0.25, 0.1, 0, 0.05), noise('bandpass', 400, 1600, 0.2, 0.06, 0, 2)]);
      case 'shooter': return s([osc('square', 880 * p, 880 * p, 0.05, 0.06), osc('square', 1320 * p, 1320 * p, 0.06, 0.06, 0.08)]);
      case 'shield': return s([osc('square', 220 * p, 200 * p, 0.12, 0.08), noise('bandpass', 1200, 800, 0.15, 0.15, 0, 3)]);
      case 'swarm': return s([0, 1, 2, 3].map((i) => osc('square', 1500 + rand() * 1000, 1800 + rand() * 1000, 0.03, 0.04, i * 0.04)));
      default: return null;
    }
  }
  if (cue === 'windup') {
    // Tells, readable by ear: each rises toward the moment it strikes.
    switch (kind) {
      case 'shooter': return s([osc('sine', 600 * p, 1700 * p, 0.3, 0.07, 0, 0.2), osc('square', 1700 * p, 1700 * p, 0.02, 0.04, 0.28, 0.001)], 2);
      case 'shield': return s([osc('sawtooth', 90 * p, 140 * p, 0.3, 0.1, 0, 0.1), noise('bandpass', 400, 1200, 0.3, 0.08, 0, 3, 0.2)], 2);
      case 'swarm': return s([osc('square', 900 * p, 1600 * p, 0.14, 0.04, 0, 0.05)], 2);
      case 'chaser': return s([osc('square', 170 * p, 260 * p, 0.2, 0.06, 0, 0.08), osc('square', 255 * p, 390 * p, 0.2, 0.03, 0, 0.08)], 2);
      case 'boss': return s([osc('sawtooth', 90, 180, 0.5, 0.18, 0, 0.3), noise('bandpass', 300, 1200, 0.5, 0.12, 0, 2, 0.3)], 2);
      default: return null;
    }
  }
  // Hostile orb fire.
  if (kind === 'boss') return s([osc('sine', 300, 90, 0.25, 0.3), noise('lowpass', 1500, 200, 0.2, 0.25), osc('square', 600, 200, 0.12, 0.06)], 2);
  return s([osc('sine', 750 * p, 360 * p, 0.14, 0.12), osc('triangle', 1500 * p, 720 * p, 0.1, 0.04)]);
}

/**
 * A variant's own sound for `cue`; undefined to fall back to its body's, null for none.
 *   bomber   spawn: a heavy clank; fire: a mortar thoonk and a falling whistle (the lob)
 *   sniper   spawn: a scope ping; windup: a long rising charge with ticks; fire: a hard crack
 *   charger  spawn: an engine snort; windup: an engine revving up for the dash
 *   healer   spawn: a soft chord
 *   splitter spawn: a wet double pop; splitling: none (the split has its own sound)
 */
function variantSound(kind: EnemyKindName, cue: EnemyCue, p: number, rand: Rand): Sound | null | undefined {
  const s = (layers: Layer[], priority = 1): Sound => ({ cat: 'enemy', priority, layers });
  switch (kind) {
    case 'bomber':
      if (cue === 'spawn') return s([osc('square', 140 * p, 90 * p, 0.12, 0.1), noise('bandpass', 900, 500, 0.15, 0.18, 0, 3)]);
      if (cue === 'fire') return s([
        osc('sine', 190 * p, 55, 0.22, 0.45), noise('lowpass', 1400, 150, 0.18, 0.35), // the thoonk
        osc('sine', 2200 * p, 700 * p, 1.05, 0.05, 0.12, 0.2), // the whistle as it falls
      ], 2);
      return undefined;
    case 'sniper':
      if (cue === 'spawn') return s([osc('sine', 2637 * p, 2637 * p, 0.12, 0.06, 0, 0.002), osc('sine', 3951 * p, 3951 * p, 0.1, 0.04, 0.09, 0.002)]);
      if (cue === 'windup') return s([
        osc('sine', 300 * p, 2400 * p, 1.45, 0.08, 0, 0.9),
        ...[0.5, 0.95, 1.2, 1.38].map((t) => osc('square', 1760, 1760, 0.025, 0.06, t, 0.001)),
      ], 2);
      if (cue === 'fire') return s([
        noise('highpass', 6000, 2500, 0.05, 0.6, 0, 1, 0.001), osc('square', 3200 * p, 180, 0.12, 0.25, 0, 0.001),
        noise('lowpass', 3000, 200, 0.35, 0.3),
      ], 3);
      return undefined;
    case 'charger':
      if (cue === 'spawn') return s([noise('lowpass', 700, 150, 0.3, 0.25, 0, 1, 0.02), osc('sawtooth', 70 * p, 50, 0.3, 0.12)]);
      if (cue === 'windup') return s([
        osc('sawtooth', 55 * p, 210 * p, 0.8, 0.2, 0, 0.1), osc('square', 110 * p, 420 * p, 0.8, 0.06, 0, 0.1),
        noise('bandpass', 300, 1600, 0.8, 0.15, 0, 2, 0.2),
      ], 2);
      return undefined;
    case 'healer':
      if (cue === 'spawn') return s([72, 76, 79].map((m, i) => osc('triangle', hz(m) * p, hz(m) * p, 0.25, 0.05, i * 0.04)));
      return undefined;
    case 'splitter':
      if (cue === 'spawn') return s([osc('sine', 300 * p, 120, 0.1, 0.12), osc('sine', 260 * p, 100, 0.1, 0.1, 0.09)]);
      return undefined;
    case 'splitling':
      return cue === 'spawn' ? null : undefined;
    default:
      void rand;
      return undefined;
  }
}

// ------------------------------------------------------------------ room events

export type RoomCue = 'bombBlast' | 'barrelBlast' | 'split' | 'healBeam' | 'lava' | 'spikes' | 'pickupPip' | 'pickupOvercharge'
  | 'bossPhase' | 'bossSummon' | 'stick' | 'mineBeep' | 'banner' | 'lavaBubble';

/** Sounds for the room's own events (blasts, splits, heals, hazards, pickups, the boss, sticky mines, the modifier banner). */
export function roomSound(cue: RoomCue, rand: Rand): Sound {
  const p = 0.95 + rand() * 0.1;
  switch (cue) {
    case 'bombBlast':
      return { cat: 'effect', priority: 2, layers: [
        noise('highpass', 3000, 1200, 0.03, 0.35, 0, 1, 0.001), osc('sine', 90 * p, 30, 0.45, 0.6), noise('lowpass', 1800, 80, 0.5, 0.45),
        noise('lowpass', 200, 40, 0.9, 0.25, 0.04, 0.5, 0.06),
      ] };
    case 'barrelBlast':
      return { cat: 'effect', priority: 3, layers: [
        noise('highpass', 4000, 1500, 0.04, 0.6, 0, 1, 0.001), osc('sine', 60 * p, 22, 0.8, 0.85),
        noise('lowpass', 2600, 50, 0.9, 0.75), ping(520 * p, 0.4, 0.08, 0.02, 2.76, 1.2), // a metal clang in the roar
        ...[0.2, 0.45].map((t, i) => noise('bandpass', 1500 + rand() * 2500, 900, 0.015, 0.1 - 0.03 * i, t, 5, 0.001)),
      ] };
    case 'split':
      return { cat: 'effect', priority: 2, layers: [
        noise('bandpass', 1200, 300, 0.12, 0.3, 0, 3), osc('sine', 500 * p, 160, 0.12, 0.2), osc('sine', 650 * p, 200, 0.1, 0.15, 0.06),
      ] };
    case 'healBeam':
      return { cat: 'enemy', priority: 1, layers: [osc('sine', hz(84) * p, hz(88) * p, 0.25, 0.05, 0, 0.05), osc('triangle', hz(79) * p, hz(84) * p, 0.25, 0.04, 0.05, 0.05)] };
    case 'lava':
      return { cat: 'player', priority: 3, layers: [noise('highpass', 2500, 6000, 0.45, 0.35, 0, 1, 0.01), noise('lowpass', 600, 150, 0.3, 0.25)] };
    case 'lavaBubble':
      // A thick bubble: a low sine blooping up, a wet pop at its top.
      return { cat: 'ambience', priority: 0, layers: [
        osc('sine', 90 * p, 210 * p, 0.08, 0.07, 0, 0.01), noise('bandpass', 700 * p, 400, 0.03, 0.04, 0.06, 3, 0.002),
      ] };
    case 'spikes':
      return { cat: 'player', priority: 3, layers: [osc('square', 1200 * p, 900 * p, 0.06, 0.15, 0, 0.001), noise('bandpass', 3000, 2000, 0.1, 0.3, 0, 4), osc('triangle', 2400 * p, 2300 * p, 0.2, 0.05)] };
    case 'pickupPip':
      return pickupSound('pip', rand);
    case 'pickupOvercharge':
      return pickupSound('overcharge', rand);
    case 'bossPhase':
      return bossPhaseSound(2);
    case 'bossSummon':
      return { cat: 'enemy', priority: 3, layers: [
        osc('sawtooth', 70 * p, 48, 1.1, 0.25, 0, 0.12), osc('sawtooth', 105 * p, 70, 1.0, 0.15, 0, 0.12), noise('lowpass', 900, 200, 1.0, 0.25, 0, 1, 0.15),
      ] };
    case 'stick':
      return { cat: 'effect', priority: 1, layers: [osc('square', 900 * p, 600 * p, 0.03, 0.1, 0, 0.001), noise('bandpass', 2500, 1800, 0.04, 0.2, 0, 4, 0.001)] };
    case 'mineBeep':
      return { cat: 'effect', priority: 1, layers: [osc('square', 1975, 1975, 0.05, 0.06, 0, 0.002), osc('square', 1975, 1975, 0.05, 0.06, 0.12, 0.002)] };
    case 'banner':
      return { cat: 'ui', priority: 3, layers: [
        osc('sawtooth', hz(45), hz(45), 0.5, 0.12, 0, 0.01), osc('square', hz(57), hz(57), 0.12, 0.08), osc('square', hz(64), hz(64), 0.3, 0.08, 0.12),
        noise('highpass', 3000, 8000, 0.4, 0.06, 0, 1, 0.1),
      ] };
  }
}

/** The boss enters phase `phase`: a brass-like minor-second hit that climbs with the phase, over a sub. */
export function bossPhaseSound(phase: number): Sound {
  const k = clamp(Math.floor(Number.isFinite(phase) ? phase : 2) - 2, 0, 3);
  const root = 33 + 3 * k;
  return { cat: 'enemy', priority: 3, layers: [
    osc('sawtooth', hz(root + 12), hz(root + 12), 0.8, 0.16, 0, 0.02, { hold: 0.2, detune: 8 }),
    osc('sawtooth', hz(root + 13), hz(root + 13), 0.8, 0.1, 0, 0.02, { hold: 0.2, detune: -8 }),
    osc('sine', hz(root), hz(root) * 0.75, 0.85, 0.4, 0, 0.01),
    ...(k >= 1 ? [ping(hz(root + 36), 0.5, 0.05, 0.05, 2.76, 1.5)] : []),
  ] };
}

/** Root midi note of the multi-kill sting for a chain of `n` kills: up 3 semitones a kill, from DOUBLE to RAMPAGE (×7). */
export function multiKillRoot(n: number): number {
  return 74 + 3 * Math.max(0, Math.min(5, Math.floor(n) - 2));
}

/**
 * Multi-kill sting (TRIPLE and up; the engine plays it only on real milestones): a quick
 * rising arpeggio of up to four notes on multiKillRoot(n), so a bigger chain lands
 * higher; from five a soft sub joins it. Short: under 0.45 s.
 */
export function multiKillSound(n: number): Sound {
  const k = Math.max(2, Math.floor(n));
  const root = multiKillRoot(k);
  const steps = [0, 4, 7, 12];
  const notes = Math.min(4, k);
  const layers: Layer[] = [];
  for (let i = 0; i < notes; i++) {
    const m = root + steps[i]!;
    const last = i === notes - 1;
    layers.push(osc('square', hz(m), hz(m), last ? 0.16 : 0.06, 0.055, i * 0.045));
  }
  if (k >= 5) layers.push(osc('sine', 110, 45, 0.2, 0.22));
  return { cat: 'ui', priority: 3, layers };
}

/** The kill chain ran out after `chain` kills: a short falling "womp", louder for a longer chain. */
export function comboBreakSound(chain: number): Sound {
  const k = clamp01(chain / 20);
  return { cat: 'ui', priority: 2, layers: [
    osc('sawtooth', hz(64), hz(52), 0.25, 0.04 + 0.04 * k, 0, 0.01),
    noise('lowpass', 1200, 150, 0.2, 0.05 + 0.03 * k),
  ] };
}

/** An airdrop strike starts its fall (`fallS` seconds to impact): a falling whistle with a slow beat. */
export function airdropWhistle(fallS: number): Sound {
  const d = clamp(fallS, 0.15, 2.5);
  return { cat: 'effect', priority: 2, layers: [
    osc('sine', 2600, 700, d, 0.07, 0, Math.min(0.12, d * 0.3)),
    osc('sine', 2640, 710, d, 0.04, 0, Math.min(0.12, d * 0.3)),
    noise('bandpass', 3000, 1200, d, 0.03, 0, 4, Math.min(0.1, d * 0.3)),
  ] };
}

/** An airdrop strike lands: a crack and a deep thud with a dusty tail. */
export function airdropImpact(rand: Rand): Sound {
  const p = 0.95 + rand() * 0.1;
  return { cat: 'effect', priority: 2, layers: [
    noise('highpass', 3500, 1500, 0.03, 0.4), osc('sine', 85 * p, 28, 0.45, 0.6), noise('lowpass', 2000, 60, 0.45, 0.45),
  ] };
}

/** A phasing shot slips through a wall: a quick airy shimmer. */
export function phaseShimmer(rand: Rand): Sound {
  const p = 0.95 + rand() * 0.1;
  return { cat: 'effect', priority: 0, layers: [
    osc('sine', 1800 * p, 2400 * p, 0.18, 0.05, 0, 0.02), osc('sine', 2700 * p, 3600 * p, 0.14, 0.03, 0.02, 0.02),
    noise('highpass', 6000, 8000, 0.12, 0.04, 0, 2, 0.02),
  ] };
}

/** A charge gun reaches full charge: a bright ping (pitched with the gun). */
export function chargeFullPing(v: Pick<GunVoice, 'pitch'>): Sound {
  const p = clamp(v.pitch, 0.6, 1.6);
  return { cat: 'player', priority: 2, layers: [
    osc('sine', hz(96) * p, hz(96) * p, 0.14, 0.1, 0, 0.001), osc('sine', hz(103) * p, hz(103) * p, 0.2, 0.05, 0.05, 0.001),
    noise('highpass', 7000, 7000, 0.02, 0.06, 0, 1, 0.001),
  ] };
}

/** Wind loop at horizontal speed `speed` m/s: silent at a run (≤ WIND_FROM), up to full at WIND_FULL; brighter as it rises. */
export const WIND_FROM = 7;
export const WIND_FULL = 17;
export function windParams(speed: number): { vol: number; filterHz: number; q: number } {
  const s = clamp01(((Number.isFinite(speed) ? speed : 0) - WIND_FROM) / (WIND_FULL - WIND_FROM));
  return { vol: 0.16 * s * s, filterHz: 350 + 1650 * s, q: 0.8 + 0.6 * s };
}

/** A combo milestone sting: higher and fuller the longer the chain (n = the milestone, 5, 10, …). */
export function comboSound(n: number): Sound {
  const step = Math.min(6, Math.floor(n / 5));
  const root = 72 + step * 2;
  return { cat: 'ui', priority: 3, layers: [
    osc('square', hz(root), hz(root), 0.06, 0.05), osc('square', hz(root + 7), hz(root + 7), 0.06, 0.05, 0.05),
    osc('square', hz(root + 12), hz(root + 12), 0.18, 0.06, 0.1),
  ] };
}

// ------------------------------------------------------------------ pickups

/**
 * A pickup, keyed by its kind's name (world.ts DropKind, or any newer kind): each
 * known kind has its own motif; an unknown one gets a two-note chime from its name.
 */
export function pickupSound(kind: string, rand: Rand): Sound {
  const p = 0.995 + rand() * 0.01;
  const t = (m: number, at: number, dur: number, vol: number, wave: Wave = 'triangle') => osc(wave, hz(m) * p, hz(m) * p, dur, vol, at, 0.003);
  // Pickups sit a little under the weapons: 3 dB down on every layer.
  const ui = (layers: Layer[], priority = 2): Sound => ({ cat: 'ui', priority, layers: layers.map((l) => ({ ...l, vol: l.vol * 0.7 })) });
  switch (kind) {
    case 'pip': case 'heart': case 'health':
      // Warm rising major arpeggio and a soft bell on top.
      return ui([t(72, 0, 0.1, 0.08), t(76, 0.05, 0.1, 0.08), t(84, 0.1, 0.22, 0.09), ping(hz(96) * p, 0.25, 0.04, 0.1, 2, 0.15)], 3);
    case 'shield': case 'armor':
      return ui([osc('sine', 330, 990, 0.25, 0.1, 0, 0.02, { fm: { ratio: 1.5, index: 0.3 } }), osc('square', 220, 440, 0.12, 0.04, 0, 0.005), noise('highpass', 5000, 9000, 0.3, 0.05, 0.05, 1, 0.05)]);
    case 'speed':
      return ui([noise('bandpass', 600, 5000, 0.22, 0.12, 0, 2, 0.02), t(79, 0.04, 0.06, 0.06, 'square'), t(86, 0.09, 0.06, 0.06, 'square'), t(91, 0.14, 0.14, 0.06, 'square')]);
    case 'damage':
      return ui([osc('sawtooth', hz(40), hz(40), 0.3, 0.14, 0, 0.004, { detune: 10 }), osc('sawtooth', hz(47), hz(47), 0.3, 0.1, 0, 0.004), ping(hz(76), 0.3, 0.06, 0.02, 2.76, 1.2)]);
    case 'rapid':
      return ui([0, 1, 2, 3, 4].map((i) => t(76 + 2 * i, i * 0.035, 0.03, 0.06, 'square')).concat([noise('highpass', 4000, 4000, 0.15, 0.04, 0, 1, 0.01)]));
    case 'ammo':
      return ui([noise('bandpass', 2200, 1900, 0.03, 0.2, 0, 4, 0.001), noise('bandpass', 1500, 1300, 0.03, 0.22, 0.09, 4, 0.001), t(84, 0.12, 0.12, 0.05, 'sine')]);
    case 'magnet':
      return ui([osc('sine', hz(67), hz(79), 0.35, 0.08, 0, 0.02, { fm: { ratio: 0.02, index: 0.15 } }), t(79, 0.25, 0.15, 0.05)]);
    case 'star':
      return ui([67, 71, 74, 79, 83, 86].map((m, i) => t(m + 12, i * 0.04, 0.12, 0.05, 'square')).concat([noise('highpass', 6000, 10000, 0.35, 0.05, 0, 1, 0.05)]), 3);
    case 'slow':
      return ui([osc('triangle', 880, 220, 0.4, 0.09, 0, 0.005), osc('sine', 440, 110, 0.45, 0.08, 0.02, 0.005)]);
    case 'score': case 'coin':
      return ui([t(88, 0, 0.06, 0.07, 'square'), t(93, 0.06, 0.2, 0.07, 'square')]);
    case 'nuke':
      // Anticipation: a deep rising whine, then a thump and a high flash.
      return ui([osc('sawtooth', 60, 480, 0.55, 0.1, 0, 0.3), osc('sine', 80, 30, 0.6, 0.45, 0.5, 0.004), noise('highpass', 3000, 9000, 0.4, 0.08, 0.5, 1, 0.002)], 3);
    case 'overcharge':
      return ui([
        osc('sawtooth', 220, 1760, 0.4, 0.08, 0, 0.05), osc('square', 440, 3520, 0.4, 0.04, 0, 0.05), noise('highpass', 5000, 9000, 0.3, 0.06, 0.1, 1, 0.05),
        osc('sine', hz(96), hz(96), 0.3, 0.06, 0.38),
      ], 3);
    default: {
      const h = hashString(kind);
      const penta = [0, 2, 4, 7, 9];
      const a = 74 + penta[h % 5]!;
      const b = a + 5 + ((h >>> 4) % 3);
      return ui([t(a, 0, 0.08, 0.07), t(b, 0.07, 0.22, 0.07), ping(hz(b + 12) * p, 0.2, 0.03, 0.07, 2, 0.2)]);
    }
  }
}

// ------------------------------------------------------------------ player

export type Surface = 'sand' | 'metal' | 'snow' | 'rock';

/** The floor a room theme (render/theme.ts name) is made of. */
export function surfaceOf(theme: string): Surface {
  switch (theme) {
    case 'dust': case 'dusk': return 'sand';
    case 'mint': case 'toxic': case 'neon': return 'metal';
    case 'snow': return 'snow';
    default: return 'rock';
  }
}

/** A footstep on `surface` at `speed01`: louder and brighter when running. */
export function stepSound(surface: Surface, speed01: number, rand: Rand): Sound {
  const a = clamp01(speed01);
  const p = 0.92 + rand() * 0.16;
  const v = 0.03 + 0.03 * a; // quiet: the player's own feet, never a rhythm track
  let layers: Layer[];
  switch (surface) {
    case 'sand':
      layers = [noise('bandpass', 1800 * p, 900, 0.05, v * 1.3, 0, 0.8, 0.004), osc('sine', 120 * p, 70, 0.04, v * 0.7)];
      break;
    case 'metal':
      layers = [noise('bandpass', 3000 * p, 2000, 0.02, v * 1.2, 0, 2, 0.001), ping(520 * p + 80 * rand(), 0.05, v * 0.25, 0.002, 2.31, 0.9), osc('sine', 150 * p, 80, 0.035, v * 0.6)];
      break;
    case 'snow':
      layers = [0, 1, 2].map((i) => noise('highpass', 2500 + 1500 * rand(), 2000, 0.012, v * 0.9, i * 0.012 + rand() * 0.006, 1, 0.001))
        .concat([noise('lowpass', 900, 300, 0.05, v * 0.7, 0, 0.5, 0.004)]);
      break;
    default:
      layers = [noise('lowpass', 900 * p + 600 * a, 300, 0.045, v * 1.1, 0, 1, 0.002), osc('sine', 140 * p, 70, 0.04, v * 0.8)];
  }
  return { cat: 'step', priority: 0, layers };
}

/** The slide's scrape loop at slide speed 0..1 on `surface`: noise band, resonance, loudness. */
export function slideScrape(speed01: number, surface: Surface): { filterHz: number; q: number; vol: number } {
  const s = clamp01(Number.isFinite(speed01) ? speed01 : 0);
  const base = surface === 'metal' ? 3200 : surface === 'snow' ? 4200 : surface === 'sand' ? 1800 : 2400;
  return { filterHz: base * (0.6 + 0.5 * s), q: surface === 'metal' ? 4 : 1.2, vol: 0.05 + 0.08 * s };
}

export type PlayerCue = 'step' | 'jump' | 'land' | 'dash' | 'slide' | 'hurt' | 'heal' | 'shieldBreak' | 'heartbeat' | 'empty';

/** `amount`: 0..1 — speed for steps, impact for landings, slide speed for slides. */
export function playerSound(cue: PlayerCue, amount: number, rand: Rand): Sound {
  const a = clamp01(amount);
  const p = 0.92 + rand() * 0.16;
  switch (cue) {
    case 'step':
      return stepSound('rock', a, rand);
    case 'jump':
      return { cat: 'player', priority: 1, layers: [noise('bandpass', 500, 1800, 0.12, 0.1, 0, 1.5, 0.01), osc('triangle', 260 * p, 420 * p, 0.08, 0.05)] };
    case 'land':
      // Scaled by the fall: a hard landing (past 40% impact) adds a deep thump the body feels.
      return { cat: 'player', priority: a > 0.4 ? 2 : 1, layers: [
        osc('sine', 130 * p, 45, 0.08 + 0.1 * a, 0.12 + 0.3 * a),
        noise('lowpass', 1200, 150, 0.06 + 0.08 * a, 0.08 + 0.2 * a),
        ...(a > 0.4 ? [osc('sine', 72 * p, 30, 0.16 + 0.12 * a, 0.45 * (a - 0.4) / 0.6 + 0.15)] : []),
      ] };
    case 'dash':
      // A whoosh that swells and passes: a rising band then a falling one, and a push in the chest.
      return { cat: 'player', priority: 2, layers: [
        noise('bandpass', 500, 3200, 0.1, 0.22, 0, 1.2, 0.04),
        noise('bandpass', 3200, 400, 0.18, 0.26, 0.08, 1.2, 0.01),
        osc('sine', 220, 80, 0.15, 0.12),
      ] };
    case 'slide':
      // The slide's start: a gritty "shhh" (the scrape loop carries it after).
      return { cat: 'player', priority: 1, layers: [
        noise('bandpass', 2400 * p, 900, 0.25 + 0.15 * a, 0.12 + 0.08 * a, 0, 0.9, 0.02),
        noise('lowpass', 500, 200, 0.25, 0.08, 0, 1, 0.02),
      ] };
    case 'hurt':
      return { cat: 'player', priority: 3, layers: [
        osc('sawtooth', 170, 55, 0.26, 0.3), osc('square', 95, 60, 0.22, 0.12), noise('lowpass', 2000, 200, 0.2, 0.35),
        noise('bandpass', 900, 500, 0.08, 0.15, 0, 2, 0.001),
      ] };
    case 'heal':
      return effectSound('heal', 0, rand)!;
    case 'shieldBreak':
      // The shield took it: an energy "vwomp" and glassy shards, not flesh.
      return { cat: 'player', priority: 3, layers: [
        ping(2900, 0.25, 0.1, 0, 1.41, 0.5), osc('sine', 4100, 3900, 0.2, 0.06), noise('highpass', 4000, 2000, 0.25, 0.3),
        osc('sine', 600, 150, 0.2, 0.15, 0, 0.004),
      ] };
    case 'heartbeat':
      return { cat: 'player', priority: 2, layers: [osc('sine', 62, 45, 0.1, 0.22 * (0.6 + 0.4 * a)), osc('sine', 58, 42, 0.1, 0.14 * (0.6 + 0.4 * a), 0.15)] };
    case 'empty':
      // Dry fire: a hollow trigger click and nothing behind it.
      return { cat: 'player', priority: 1, layers: [osc('square', 320, 250, 0.025, 0.08, 0, 0.001), noise('bandpass', 3000, 3000, 0.015, 0.1, 0, 4, 0.001)] };
  }
}

/** Seconds between heartbeats at this many pips, or 0 for none: only at the last pip, slow and soft. */
export function heartbeatPeriod(pips: number): number {
  return pips === 1 ? 0.9 : 0;
}

// ------------------------------------------------------------------ UI and run

export type UiCue = 'buildNote' | 'gunReady' | 'clear' | 'death' | 'type' | 'mute' | 'unmute' | 'fight'
  | 'levelUp' | 'perkPick' | 'click' | 'hover' | 'back' | 'bossIntro'
  // Arriving at a map stop (render/diorama.ts scenes): one short, quiet sting each.
  | 'nodeCache' | 'nodeRest' | 'nodeWorkshop';

/** `n`: the build note's index (the jingle climbs and loops while the gun assembles). */
export function uiSound(cue: UiCue, rand: Rand, n = 0): Sound {
  const tone = (m: number, at: number, dur: number, vol: number, wave: Wave = 'square') => osc(wave, hz(m), hz(m), dur, vol, at);
  switch (cue) {
    case 'buildNote': {
      const pattern = [0, 7, 12, 7, 3, 10, 15, 10];
      const m = 69 + pattern[n % pattern.length]! + (Math.floor(n / pattern.length) % 2) * 2;
      return { cat: 'ui', priority: 2, layers: [tone(m, 0, 0.06, 0.05), noise('bandpass', 5000, 5000, 0.01, 0.04, 0, 2, 0.001)] };
    }
    case 'gunReady':
      return gunBuiltSound(0.5);
    case 'clear':
      return { cat: 'ui', priority: 3, layers: [
        tone(72, 0, 0.08, 0.07), tone(79, 0.07, 0.08, 0.07), tone(84, 0.14, 0.4, 0.08), tone(88, 0.14, 0.36, 0.035, 'triangle'),
      ] };
    case 'death':
      return { cat: 'ui', priority: 3, layers: [
        tone(64, 0, 0.18, 0.07, 'sawtooth'), tone(60, 0.17, 0.18, 0.07, 'sawtooth'), tone(57, 0.34, 0.18, 0.07, 'sawtooth'),
        tone(52, 0.51, 0.6, 0.08, 'sawtooth'), osc('sine', 80, 30, 0.6, 0.3, 0.51),
      ] };
    case 'type':
      return typeKeySound('a', rand);
    case 'mute':
      return { cat: 'ui', priority: 3, layers: [tone(76, 0, 0.06, 0.06), tone(69, 0.06, 0.08, 0.06)] };
    case 'unmute':
      return { cat: 'ui', priority: 3, layers: [tone(69, 0, 0.06, 0.06), tone(76, 0.06, 0.08, 0.06)] };
    case 'fight':
      return { cat: 'ui', priority: 2, layers: [tone(57, 0, 0.08, 0.06), tone(69, 0.07, 0.12, 0.07), osc('sine', 120, 45, 0.18, 0.25)] };
    case 'levelUp':
      return { cat: 'ui', priority: 3, layers: [
        // Quiet: a small rising arpeggio under the screen, not a fanfare.
        tone(67, 0, 0.07, 0.035, 'triangle'), tone(71, 0.06, 0.07, 0.035, 'triangle'), tone(74, 0.12, 0.07, 0.035, 'triangle'), tone(79, 0.18, 0.3, 0.04, 'triangle'),
        ping(hz(91), 0.35, 0.02, 0.18, 2, 0.2),
      ] };
    case 'perkPick':
      return { cat: 'ui', priority: 3, layers: [tone(76, 0, 0.05, 0.06), tone(83, 0.05, 0.18, 0.07, 'triangle'), noise('bandpass', 4000, 6000, 0.12, 0.04, 0.04, 2, 0.01)] };
    case 'click':
      return { cat: 'ui', priority: 2, layers: [osc('square', 1400, 1100, 0.02, 0.05, 0, 0.001), noise('bandpass', 3500, 3000, 0.012, 0.05, 0, 3, 0.001)] };
    case 'hover':
      return { cat: 'ui', priority: 0, layers: [osc('sine', 2200 + 100 * rand(), 2300, 0.015, 0.015, 0, 0.002)] };
    case 'back':
      return { cat: 'ui', priority: 2, layers: [osc('square', 1100, 700, 0.04, 0.05, 0, 0.001)] };
    case 'bossIntro':
      return bossIntroSound();
    case 'nodeCache': // a crate latch, then a bright little shimmer
      return { cat: 'ui', priority: 2, layers: [
        noise('bandpass', 1800, 900, 0.04, 0.05, 0, 2, 0.002), tone(81, 0.05, 0.12, 0.03, 'triangle'), tone(88, 0.12, 0.3, 0.03, 'triangle'),
      ] };
    case 'nodeRest': // a low warm fifth and the fire's crackle
      return { cat: 'ui', priority: 2, layers: [
        tone(55, 0, 0.5, 0.035, 'triangle'), tone(62, 0.06, 0.45, 0.025, 'triangle'), noise('bandpass', 2500, 1800, 0.25, 0.015, 0.05, 4, 0.01),
      ] };
    case 'nodeWorkshop': // two clinks on metal
      return { cat: 'ui', priority: 2, layers: [
        ping(1760, 0.18, 0.035, 0.002, 2.76, 0.6), ping(2350, 0.16, 0.03, 0.12, 2.76, 0.6),
      ] };
  }
}

/** A key typed on the gun prompt: each key its own pitch; space a lower thock; backspace a reversed flick; enter a heavier clunk. */
export function typeKeySound(key: string, rand: Rand): Sound {
  const h = hashString(key);
  if (key === ' ') return { cat: 'ui', priority: 0, layers: [osc('square', 900, 700, 0.018, 0.025, 0, 0.001), noise('lowpass', 2000, 800, 0.02, 0.04, 0, 1, 0.001)] };
  if (key === 'Backspace') return { cat: 'ui', priority: 0, layers: [osc('square', 1300, 1900, 0.015, 0.022, 0, 0.001), noise('highpass', 3500, 3500, 0.008, 0.028, 0, 1, 0.001)] };
  if (key === 'Enter') return { cat: 'ui', priority: 1, layers: [osc('square', 700, 500, 0.025, 0.04, 0, 0.001), noise('bandpass', 1500, 900, 0.035, 0.06, 0, 2, 0.001)] };
  const f = 1700 + (h % 9) * 70 + rand() * 60;
  // Soft and short: a tick, not a typewriter.
  return { cat: 'ui', priority: 0, layers: [osc('square', f, f * 0.83, 0.012, 0.022, 0, 0.001), noise('bandpass', 4000 + ((h >>> 5) % 2000), 4000, 0.008, 0.028, 0, 2, 0.001)] };
}

/**
 * The gun is built: a brief fanfare (under 0.6 s) that grows with the gun's power
 * (0..1): more notes, a fuller chord, a sub hit and a shimmer for a strong gun.
 */
export function gunBuiltSound(power01: number): Sound {
  const k = clamp01(Number.isFinite(power01) ? power01 : 0.5);
  const tone = (m: number, at: number, dur: number, vol: number, wave: Wave = 'square', extra?: Extra) => osc(wave, hz(m), hz(m), dur, vol, at, 0.004, extra);
  const notes = [69, 76, 81, 88].slice(0, 3 + Math.round(k));
  const layers: Layer[] = notes.map((m, i) => tone(m, i * 0.05, i === notes.length - 1 ? 0.22 + 0.1 * k : 0.07, 0.06));
  const end = (notes.length - 1) * 0.05;
  layers.push(tone(notes[notes.length - 1]! + 7, end, 0.22 + 0.1 * k, 0.03, 'triangle'));
  layers.push(osc('sine', 110, 40, 0.15 + 0.1 * k, 0.15 + 0.15 * k, end, 0.003));
  if (k > 0.4) layers.push(tone(57, end, 0.26 + 0.06 * k, 0.04 * k, 'sawtooth', { detune: 10 }));
  return { cat: 'ui', priority: 3, layers };
}

/** The boss arrives: a held low cluster swelling under a metallic shriek, then a hit. */
export function bossIntroSound(): Sound {
  return { cat: 'enemy', priority: 3, layers: [
    osc('sawtooth', hz(33), hz(33), 1.2, 0.15, 0, 0.4, { hold: 0.4, detune: 6 }),
    osc('sawtooth', hz(34), hz(34), 1.2, 0.11, 0, 0.4, { hold: 0.4, detune: -6 }),
    osc('sine', hz(21), hz(21), 1.3, 0.35, 0, 0.35, { hold: 0.45 }),
    ping(hz(81), 0.8, 0.04, 0.15, 1.73, 2.5),
    osc('sine', 90, 28, 0.5, 0.5, 0.9, 0.002),
  ] };
}

// ------------------------------------------------------------------ variation

/** Round-robin pitch offsets: consecutive repeats never land on the same pitch. */
export const ROUND_ROBIN = [0, 0.018, -0.014, 0.009, -0.021, 0.013] as const;

/**
 * The `n`-th repeat of a sound, varied: a round-robin pitch step plus a little random
 * pitch, length (±3%) and level (±5%), and a jitter on later layers' timing, so a
 * stream of the same sound never machine-guns. Envelopes keep their shape.
 */
export function vary(s: Sound, n: number, rand: Rand): Sound {
  const k = ((Math.floor(n) % ROUND_ROBIN.length) + ROUND_ROBIN.length) % ROUND_ROBIN.length;
  const pr = 1 + ROUND_ROBIN[k]! + (rand() - 0.5) * 0.012;
  const tr = 1 + (rand() - 0.5) * 0.06;
  return {
    ...s,
    layers: s.layers.map((l) => ({
      ...l,
      f0: clamp(l.f0 * pr, 20, 20000),
      f1: clamp(l.f1 * pr, 20, 20000),
      dur: l.dur * tr,
      at: l.at > 0 ? Math.max(0, l.at * tr + (rand() - 0.5) * 0.004) : 0,
      vol: clamp(l.vol * (1 + (rand() - 0.5) * 0.1), 1e-4, 1),
    })),
  };
}

// ------------------------------------------------------------------ cost and voice limiting

/** WebAudio nodes a sound creates: osc + gain (FM adds 2), noise source + filter + gain, the voice gain, and 2 to place it. */
export function nodeCost(s: Sound, spatial = false): number {
  let n = 1 + (spatial ? 2 : 0);
  for (const l of s.layers) n += l.src === 'osc' ? (l.fm ? 4 : 2) + (l.lp ? 1 : 0) : 3;
  return n;
}

/** Most layers alive at once across every sound, and per category. */
export const MAX_VOICES = 20;
/** Layers kept above MAX_VOICES for priority-3 sounds only: nothing ever passes MAX_VOICES + VITAL_RESERVE (24). */
export const VITAL_RESERVE = 4;
export const CATEGORY_VOICES: Record<Category, number> = {
  fire: 10, hit: 6, kill: 7, effect: 8, enemy: 6, player: 6, step: 2, ui: 8, music: 20, ambience: 3,
};
/**
 * How many sounds of a category may start per second (sustained rate, and a short burst
 * allowance): the density ceiling. A storm of 60 enemies is a few clear sounds a second,
 * not a wall. Priority-3 sounds (hurt, kill confirms on the boss, fanfares) are exempt.
 */
export const CATEGORY_RATE: Record<Category, { perS: number; burst: number }> = {
  fire: { perS: 20, burst: 3 }, hit: { perS: 8, burst: 3 }, kill: { perS: 4, burst: 2 }, effect: { perS: 4, burst: 2 },
  enemy: { perS: 3, burst: 2 }, player: { perS: 5, burst: 2 }, step: { perS: 4, burst: 1 }, ui: { perS: 8, burst: 3 },
  music: { perS: Infinity, burst: Infinity }, ambience: { perS: 0.4, burst: 1 },
};
/** Shortest gap between two sounds of one category key, seconds. */
export const MIN_GAP_S: Record<Category, number> = {
  fire: 0.025, hit: 0.025, kill: 0.04, effect: 0.05, enemy: 0.06, player: 0.03, step: 0.08, ui: 0.02, music: 0, ambience: 0.1,
};
/** Most sounds of one key alive at once: one more steals the oldest. */
export const PER_KEY_MAX = 6;

interface Live { id: number; t: number; n: number; cat: Category; priority: number; key: string; start: number }

/**
 * Decides which sounds may start so a storm of events (400 shots hitting at once,
 * 60 enemies firing) never piles up voices: a minimum gap per key, at most
 * PER_KEY_MAX of one key, a per-category layer budget and a global one. When the
 * global budget is full, a sound of priority 2 or more steals the oldest voices of
 * lower priority (the engine fades them out); priority-3 sounds skip the gaps and rates and
 * may use VITAL_RESERVE layers above the budget. Times are the caller's clock.
 */
export class VoiceLimiter {
  private readonly lives: Live[] = [];
  private readonly last = new Map<string, number>();
  private live = 0;
  private readonly liveBy = new Map<Category, number>();
  private nextId = 1;
  private stolen: number[] = [];
  /** The id of the voice the last successful admit started. */
  lastId = 0;
  /** Counters for the debug panel. */
  readonly stats = { admitted: 0, dropped: 0, stolen: 0 };

  private readonly tokens = new Map<Category, { n: number; t: number }>();

  constructor(
    private readonly max = MAX_VOICES,
    private readonly perCat: Record<Category, number> = CATEGORY_VOICES,
    private readonly rate: Record<Category, { perS: number; burst: number }> = CATEGORY_RATE,
  ) {}

  /** Layers still sounding at `now`. */
  active(now: number): number {
    this.expire(now);
    return this.live;
  }

  /** Voices to fade out now (stolen by the admits since the last call). */
  takeStolen(): number[] {
    const s = this.stolen;
    this.stolen = [];
    return s;
  }

  /** True if `s` may play now (and counts its layers until they end). `key` refines the gap (default: the category). */
  admit(s: Sound, now: number, key: string = s.cat): boolean {
    this.expire(now);
    const n = s.layers.length;
    const vital = s.priority >= 3;
    if (!vital) {
      const gap = MIN_GAP_S[s.cat];
      const prev = this.last.get(key);
      if (prev !== undefined && now - prev < gap) return this.drop();
      if (!this.hasToken(s.cat, now)) return this.drop();
      // Category full: the oldest voices of this same key (a fast gun's own ringing
      // tails) give way to the new one; anything else in the category stays.
      const over = (this.liveBy.get(s.cat) ?? 0) + n - this.perCat[s.cat];
      if (over > 0 && !this.stealFor(over, s.priority + 1, key)) return this.drop();
      // The last quarter of the budget is kept for priority 2 and up.
      const limit = s.priority >= 2 ? this.max : Math.floor(this.max * 0.75);
      if (this.live + n > limit && (s.priority < 2 || !this.stealFor(this.live + n - limit, s.priority))) return this.drop();
    } else if (this.live + n > this.max + VITAL_RESERVE && !this.stealFor(this.live + n - this.max - VITAL_RESERVE, s.priority)) {
      return this.drop();
    }
    if (!vital) this.spendToken(s.cat);
    // Too many of the same key alive: the oldest of them gives way.
    let oldest: Live | null = null;
    let same = 0;
    for (const l of this.lives) if (l.key === key) { same++; if (!oldest || l.start < oldest.start) oldest = l; }
    if (same >= PER_KEY_MAX && oldest) this.remove(oldest, true);
    this.last.set(key, now);
    let end = now;
    for (const l of s.layers) end = Math.max(end, now + l.at + l.dur);
    const id = this.nextId++;
    this.lives.push({ id, t: end, n, cat: s.cat, priority: s.priority, key, start: now });
    this.live += n;
    this.liveBy.set(s.cat, (this.liveBy.get(s.cat) ?? 0) + n);
    this.lastId = id;
    this.stats.admitted++;
    return true;
  }

  /** The category's rate bucket refilled to `now`: true if a sound may start. */
  private hasToken(cat: Category, now: number): boolean {
    const r = this.rate[cat];
    if (!Number.isFinite(r.perS)) return true;
    const b = this.tokens.get(cat) ?? { n: r.burst, t: now };
    b.n = Math.min(r.burst, b.n + Math.max(0, now - b.t) * r.perS);
    b.t = now;
    this.tokens.set(cat, b);
    return b.n >= 1;
  }

  private spendToken(cat: Category): void {
    const b = this.tokens.get(cat);
    if (b) b.n -= 1;
  }

  private drop(): false {
    this.stats.dropped++;
    return false;
  }

  /** Frees `need` layers by stealing the oldest voices below `priority` (of `key` only, if given); false (nothing stolen) if it cannot. */
  private stealFor(need: number, priority: number, key?: string): boolean {
    const cands = this.lives.filter((l) => l.priority < priority && (key === undefined || l.key === key)).sort((a, b) => a.priority - b.priority || a.start - b.start);
    let freed = 0;
    const take: Live[] = [];
    for (const c of cands) {
      if (freed >= need) break;
      take.push(c);
      freed += c.n;
    }
    if (freed < need) return false;
    for (const c of take) this.remove(c, true);
    return true;
  }

  private remove(l: Live, steal: boolean): void {
    const i = this.lives.indexOf(l);
    if (i < 0) return;
    this.lives.splice(i, 1);
    this.live -= l.n;
    this.liveBy.set(l.cat, (this.liveBy.get(l.cat) ?? 0) - l.n);
    if (steal) { this.stolen.push(l.id); this.stats.stolen++; }
  }

  private expire(now: number): void {
    for (let i = this.lives.length - 1; i >= 0; i--) {
      const e = this.lives[i]!;
      if (e.t <= now) this.remove(e, false);
    }
  }
}

// ------------------------------------------------------------------ mute

export const MUTE_KEY = 'typeanygun.muted';

/** Reads the saved mute flag; any storage error reads as not muted. */
export function loadMuted(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  try {
    return storage?.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Saves the mute flag; storage errors are ignored. */
export function saveMuted(storage: Pick<Storage, 'setItem'> | null | undefined, muted: boolean): void {
  try {
    storage?.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Private mode or full storage: the flag lasts for this visit only.
  }
}
