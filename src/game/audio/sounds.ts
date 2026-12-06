// The pure half of the game's sound: every sound is described as a list of
// layers (an oscillator sweep or a filtered noise burst, each with a start
// offset, length and volume), built here from the recipe or the event, and
// played by render/audio.ts with WebAudio. Nothing here touches WebAudio, the
// DOM or the clock, and randomness comes in as a function, so it is all
// testable.
//
// Character: short, punchy, arcade. Every gun shot is a transient click, a
// body in the recipe's sound character and a filtered-noise tail, pitched down
// and lengthened for heavy guns (kick, damage, size) and shortened and
// brightened for fast ones, with a sub thump under heavy guns and a few
// percent of random pitch per shot. Original sounds only.

import type { EffectKind, EmitterKind, Look, Recipe } from '../../recipe/schema';

export type Rand = () => number;
export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export type Filter = 'lowpass' | 'highpass' | 'bandpass';

/** One voice of a sound: an oscillator sweep (f0 → f1) or filtered noise (filter sweeps f0 → f1). */
export interface Layer {
  src: 'osc' | 'noise';
  wave?: Wave;
  filter?: Filter;
  /** Filter Q for noise (default 1). */
  q?: number;
  f0: number;
  f1: number;
  /** Seconds after the sound starts. */
  at: number;
  dur: number;
  /** Peak gain, 0..1. */
  vol: number;
  /** Attack seconds (default 0.003: a click). */
  attack?: number;
}

/**
 * A sound to play. `cat` groups sounds for the voice limiter; `priority` decides
 * what still plays when voices run short (0 = first to drop, 3 = always).
 */
export interface Sound { cat: Category; priority: number; layers: Layer[] }

export type Category = 'fire' | 'hit' | 'kill' | 'effect' | 'enemy' | 'player' | 'step' | 'ui' | 'music';

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const clamp01 = (x: number) => clamp(x, 0, 1);

function osc(wave: Wave, f0: number, f1: number, dur: number, vol: number, at = 0, attack?: number): Layer {
  return { src: 'osc', wave, f0: Math.max(20, f0), f1: Math.max(20, f1), at, dur, vol, ...(attack !== undefined ? { attack } : {}) };
}
function noise(filter: Filter, f0: number, f1: number, dur: number, vol: number, at = 0, q?: number, attack?: number): Layer {
  return {
    src: 'noise', filter, f0: Math.max(20, f0), f1: Math.max(20, f1), at, dur, vol,
    ...(q !== undefined ? { q } : {}), ...(attack !== undefined ? { attack } : {}),
  };
}
/** Midi note to Hz. */
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// ------------------------------------------------------------------ guns

/** What a recipe sounds like, worked out once per gun. */
export interface GunVoice {
  sound: Look['sound'];
  kind: EmitterKind;
  /** 0..1: kick, damage and projectile size together. */
  weight: number;
  /** 0..1: fire rate from slow (≤ 1/s) to very fast (≥ 16/s). */
  fast: number;
  /** Pitch multiplier: heavy guns are lower, fast ones a little higher. */
  pitch: number;
  /** Length multiplier for the body and tail. */
  len: number;
  /** Loudness of one shot, 0..1 (fast guns are quieter per shot). */
  vol: number;
  /** Heavy enough for a sub thump. */
  thump: boolean;
  /** Pellets per shot (a spread adds a wider noise burst). */
  pellets: number;
  /** Shortest gap between two fire sounds, seconds. */
  gapS: number;
}

export function gunVoice(r: Recipe): GunVoice {
  const e = r.emitter;
  const p = r.projectile;
  const weight = clamp01(0.45 * e.kick + 0.3 * clamp01(p.damage / 50) + 0.25 * clamp01((p.size - 0.1) / 0.9));
  const fast = clamp01((e.rate - 1) / 15);
  const sound = r.look.sound;
  return {
    sound,
    kind: e.kind,
    weight,
    fast,
    pitch: (1.25 - 0.55 * weight) * (1 + 0.25 * fast),
    len: (0.7 + 0.8 * weight) * (1 - 0.45 * fast),
    vol: (0.3 + 0.35 * weight) * (1 - 0.4 * fast),
    thump: weight > 0.5 || sound === 'boom' || (sound === 'thump' && weight > 0.3),
    pellets: e.kind === 'spread' ? e.count : 1,
    gapS: e.kind === 'beam' ? 0.09 : clamp(0.5 / Math.max(0.2, e.rate), 0.025, 0.06),
  };
}

/** Random pitch for one shot: ±4%. */
const jitter = (rand: Rand) => 0.96 + rand() * 0.08;

/**
 * One shot: transient click, body in the gun's character, noise tail, and a sub
 * thump under heavy guns. `charge01` (charge guns) makes the release bigger.
 */
export function fireSound(v: GunVoice, rand: Rand, charge01 = 0): Sound {
  const c = clamp01(charge01);
  const p = v.pitch * jitter(rand) * (1 - 0.15 * c);
  const L = v.len * (1 + 0.6 * c);
  const V = clamp01(v.vol * (1 + 0.5 * c));
  const layers: Layer[] = [];
  // Transient: a bright noise click (shorter and brighter on fast guns).
  layers.push(noise('highpass', 4200 * p, 2500 * p, 0.018 + 0.012 * v.weight, V * 0.7));
  if (v.kind === 'beam') {
    // The beam's hum carries it; each pulse is only a soft tick.
    layers.push(osc('square', 1600 * p, 1200 * p, 0.02, V * 0.12));
    return { cat: 'fire', priority: 1, layers };
  }
  switch (v.sound) {
    case 'pew':
      layers.push(osc('square', 1250 * p, 240 * p, 0.09 * L, V * 0.32));
      layers.push(osc('triangle', 2500 * p, 480 * p, 0.06 * L, V * 0.18));
      break;
    case 'zap':
      layers.push(osc('sawtooth', 2000 * p, 150 * p, 0.11 * L, V * 0.28));
      layers.push(osc('square', 1000 * p, 90 * p, 0.08 * L, V * 0.15));
      layers.push(noise('bandpass', 3300 * p, 1500 * p, 0.05 * L, V * 0.3, 0, 3));
      break;
    case 'thump':
      layers.push(osc('sine', 190 * p, 48 * p, 0.16 * L, V * 0.85));
      layers.push(osc('square', 420 * p, 110 * p, 0.05 * L, V * 0.18));
      break;
    case 'boom':
      layers.push(osc('sine', 110 * p, 32 * p, 0.35 * L, V * 0.9));
      layers.push(noise('lowpass', 2200 * p, 120, 0.3 * L, V * 0.8));
      break;
    case 'whir':
      layers.push(osc('triangle', 320 * p, 950 * p, 0.1 * L, V * 0.32));
      layers.push(osc('sawtooth', 334 * p, 990 * p, 0.1 * L, V * 0.1));
      break;
    case 'chime':
      layers.push(osc('sine', 1046 * p, 1046 * p, 0.3 * L, V * 0.3, 0, 0.002));
      layers.push(osc('sine', 1568 * p, 1568 * p, 0.22 * L, V * 0.2, 0, 0.002));
      layers.push(osc('triangle', 2093 * p, 2093 * p, 0.12 * L, V * 0.1, 0, 0.002));
      break;
  }
  // Tail: filtered noise that rings off, longer and darker for heavy guns.
  const tailDur = (0.05 + 0.18 * v.weight) * L;
  layers.push(noise('lowpass', (3200 - 2200 * v.weight) * p, 200, tailDur, V * (0.25 + 0.3 * v.weight)));
  if (v.pellets > 1) layers.push(noise('bandpass', 1800 * p, 700 * p, 0.07 * L, V * Math.min(0.5, 0.12 + v.pellets * 0.03), 0, 0.8));
  if (v.thump) layers.push(osc('sine', 95 * p, 34, 0.14 + 0.18 * v.weight + 0.2 * c, V * (0.6 + 0.3 * v.weight)));
  if (v.kind === 'thrown') layers.push(noise('bandpass', 600, 1800, 0.12, V * 0.25, 0, 2));
  if (c > 0.05) layers.push(osc('sawtooth', 1800 * p, 120 * p, 0.25 * c + 0.05, V * 0.25 * c));
  return { cat: 'fire', priority: v.weight > 0.5 || c > 0.5 ? 2 : 1, layers };
}

/** Sustained beam hum while a beam fires: base frequency, wave, filter cutoff, loudness. */
export function beamHum(v: GunVoice): { f: number; wave: Wave; filterHz: number; vol: number; detune: number } {
  const base: Record<Look['sound'], [number, Wave]> = {
    pew: [220, 'square'], zap: [165, 'sawtooth'], thump: [82, 'sawtooth'], boom: [55, 'sawtooth'],
    whir: [196, 'triangle'], chime: [330, 'triangle'],
  };
  const [f, wave] = base[v.sound];
  return { f: f * v.pitch, wave, filterHz: 900 + 2400 * (1 - v.weight), vol: 0.1 + 0.08 * v.weight, detune: 7 };
}

/** Charge-up whine for a charge held to `c01`: rising pitch and loudness. */
export function chargeWhine(v: GunVoice, c01: number): { f: number; vol: number } {
  const c = clamp01(c01);
  return { f: (260 + 1400 * c * c) * v.pitch, vol: 0.02 + 0.1 * c };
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

/** Hit marker: a crisp tick on every hit, scaled by its damage (hitTick). */
export function hitSound(damage: number, rand: Rand): Sound {
  const k = hitTick(damage);
  const p = 1 + (rand() - 0.5) * 0.06;
  const layers: Layer[] = [
    osc('square', k.f * p, k.f * 0.85 * p, k.dur, k.vol, 0, 0.001),
    noise('highpass', 6000, 6000, 0.015, 0.12 + 0.08 * k.body, 0, 1, 0.001),
  ];
  if (k.body > 0) layers.push(osc('triangle', 760 * p, 380 * p, 0.06, 0.12 * k.body), osc('sine', 190 * p, 90, 0.08, 0.22 * k.body));
  return { cat: 'hit', priority: k.body > 0.5 ? 2 : 1, layers };
}

/**
 * A weak-point hit (crit): the hit tick plus a bright metallic "tink" a fifth above
 * and a short ring, so it is told apart from a body hit without looking.
 */
export function critSound(damage: number, rand: Rand): Sound {
  const k = hitTick(damage);
  const p = 1 + (rand() - 0.5) * 0.04;
  return {
    cat: 'hit', priority: 2, layers: [
      osc('square', k.f * p, k.f * 0.9 * p, k.dur, k.vol * 0.8, 0, 0.001),
      osc('square', 3520 * p, 3400 * p, 0.05, 0.13, 0, 0.001),
      osc('sine', 5274 * p, 5200 * p, 0.14, 0.07, 0.01, 0.001),
      noise('bandpass', 7000, 6000, 0.04, 0.2, 0, 6, 0.001),
      ...(k.body > 0 ? [osc('sine', 200 * p, 90, 0.08, 0.2 * k.body)] : []),
    ],
  };
}

/** A headshot kill: a high ding with a glassy crack over a sub drop (plays on top of the kill sound). */
export function headshotSound(rand: Rand): Sound {
  const p = 1 + (rand() - 0.5) * 0.03;
  return {
    cat: 'kill', priority: 3, layers: [
      osc('sine', hz(96) * p, hz(96) * p, 0.35, 0.12, 0, 0.001),
      osc('triangle', hz(103) * p, hz(103) * p, 0.25, 0.06, 0.03, 0.001),
      osc('square', 1760 * p, 880 * p, 0.08, 0.08, 0, 0.001),
      osc('sine', 95, 38, 0.25, 0.4),
      noise('highpass', 4000, 9000, 0.2, 0.15, 0, 1, 0.001),
    ],
  };
}

/** A shield enemy's plate stopped the shot: a dull clank. */
export function blockedSound(rand: Rand): Sound {
  const p = 1 + (rand() - 0.5) * 0.1;
  return { cat: 'hit', priority: 0, layers: [osc('square', 330 * p, 300 * p, 0.05, 0.08), noise('bandpass', 1400 * p, 900, 0.06, 0.15, 0, 4)] };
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

/** Kill confirm (the same for every kill, so it reads at once) plus a death layer per kind. */
export function killSound(real: EnemyKindName, rand: Rand): Sound {
  const kind = baseOf(real);
  const p = 0.95 + rand() * 0.1;
  const confirm: Layer[] = [
    osc('square', 1318, 1318, 0.05, 0.12, 0, 0.001),
    osc('square', 1975, 1975, 0.09, 0.11, 0.045, 0.001),
    osc('sine', 3950, 3950, 0.08, 0.05, 0.045, 0.001),
    // The crunch: a mid noise bite and a falling buzz under the confirm.
    noise('bandpass', 1100 * p, 320, 0.12, 0.32, 0, 1.6, 0.002),
    osc('square', 190 * p, 60, 0.09, 0.12, 0, 0.002),
  ];
  let death: Layer[];
  switch (kind) {
    case 'chaser':
      death = [osc('square', 320 * p, 55, 0.18, 0.16), noise('lowpass', 1600, 120, 0.2, 0.3)];
      break;
    case 'shooter':
      death = [osc('triangle', 1400 * p, 180, 0.2, 0.18), noise('highpass', 2500, 1200, 0.06, 0.2)];
      break;
    case 'shield':
      death = [osc('sine', 523 * p, 510 * p, 0.35, 0.12), osc('sine', 1247 * p, 1230 * p, 0.25, 0.08), noise('bandpass', 1800, 600, 0.25, 0.3, 0, 2)];
      break;
    case 'swarm':
      return { cat: 'kill', priority: 1, layers: [
        osc('square', 1900 * p, 700, 0.04, 0.1, 0, 0.001), noise('highpass', 3000, 3000, 0.03, 0.12), noise('bandpass', 1400 * p, 500, 0.06, 0.18, 0, 2, 0.002),
      ] };
    case 'boss':
      return {
        cat: 'kill', priority: 3, layers: [
          ...confirm,
          osc('sawtooth', 160, 30, 1.8, 0.35, 0, 0.01),
          osc('sine', 60, 22, 1.6, 0.6),
          noise('lowpass', 2500, 40, 2.2, 0.6),
          noise('highpass', 5000, 2000, 0.08, 0.3),
        ],
      };
    default:
      death = [noise('lowpass', 900, 200, 0.1, 0.15)];
  }
  return { cat: 'kill', priority: 2, layers: [...confirm, ...death] };
}

// ------------------------------------------------------------------ effects

export function effectSound(kind: EffectKind | 'bounce', radius: number, rand: Rand): Sound | null {
  const r = clamp01(radius / 8);
  const p = 0.95 + rand() * 0.1;
  const L: Layer[] = [];
  let priority = 1;
  switch (kind) {
    case 'explode':
      priority = 2;
      L.push(noise('highpass', 3500, 1500, 0.03, 0.5)); // crack
      L.push(osc('sine', 70 * p, 24, 0.55 + 0.35 * r, 0.75)); // sub-bass
      L.push(osc('triangle', 150 * p, 45, 0.25, 0.3));
      L.push(noise('lowpass', 2400, 60, 0.6 + 0.5 * r, 0.65)); // rumble tail
      break;
    case 'bounce':
      L.push(osc('triangle', 700 * p, 1300 * p, 0.05, 0.12), osc('sine', 1400 * p, 2000 * p, 0.03, 0.05));
      break;
    case 'freeze':
      // Glassy: a bright inharmonic cluster that rings, with a crackle of frost.
      L.push(osc('sine', 2637 * p, 2600 * p, 0.4, 0.07, 0, 0.002));
      L.push(osc('sine', 3729 * p, 3700 * p, 0.3, 0.05, 0.01, 0.002));
      L.push(osc('sine', 5274 * p, 5200 * p, 0.2, 0.03, 0.02, 0.002));
      L.push(noise('highpass', 7000, 4000, 0.12, 0.12));
      break;
    case 'burn':
      // Crackle: a few tiny bandpassed pops at random moments, over a soft whoosh.
      for (let i = 0; i < 5; i++) L.push(noise('bandpass', 1200 + rand() * 2500, 900, 0.012, 0.18, rand() * 0.18, 6, 0.001));
      L.push(noise('bandpass', 500, 900, 0.25, 0.08, 0, 1, 0.04));
      break;
    case 'zone':
      L.push(noise('bandpass', 700, 300, 0.4, 0.1, 0, 1.5, 0.08));
      break;
    case 'shock':
      L.push(osc('sawtooth', 120 * p, 120 * p, 0.12, 0.12));
      L.push(osc('square', 1800 * p, 300 * p, 0.06, 0.08));
      L.push(osc('square', 2400 * p, 600 * p, 0.05, 0.06, 0.06));
      L.push(noise('bandpass', 4000, 2500, 0.1, 0.18, 0, 5));
      break;
    case 'mark':
      L.push(osc('sine', 1760 * p, 1760 * p, 0.08, 0.07, 0, 0.001));
      break;
    case 'pull': case 'gravityFlip':
      // Whoosh inward: noise sweeping up as it swells, under a falling sine.
      L.push(noise('bandpass', 300, 2200, 0.45, 0.25, 0, 2, 0.3));
      L.push(osc('sine', 110 * p, 40, 0.5, 0.25, 0, 0.1));
      break;
    case 'push': case 'recoilJump':
      L.push(noise('bandpass', 2000, 300, 0.25, 0.25, 0, 1.5));
      L.push(osc('sine', 160 * p, 55, 0.2, 0.3));
      break;
    case 'teleport': case 'swap':
      L.push(osc('sine', 300 * p, 2400 * p, 0.12, 0.14));
      L.push(osc('triangle', 2400 * p, 300 * p, 0.12, 0.08, 0.08));
      L.push(noise('highpass', 5000, 8000, 0.15, 0.06));
      break;
    case 'heal': case 'leech':
      priority = 2;
      for (const [i, m] of [72, 76, 79, 84].entries()) L.push(osc('triangle', hz(m), hz(m), 0.12, 0.1, i * 0.05));
      break;
    case 'shield':
      priority = 2;
      L.push(osc('square', 440, 880, 0.2, 0.06), osc('sine', 660, 1320, 0.3, 0.1), noise('highpass', 6000, 6000, 0.2, 0.05, 0, 1, 0.05));
      break;
    case 'slowTime':
      priority = 2;
      L.push(osc('sine', 440, 80, 0.8, 0.22), osc('triangle', 660, 120, 0.8, 0.08));
      break;
    case 'confetti':
      for (let i = 0; i < 5; i++) L.push(osc('square', 900 + rand() * 1500, 1200 + rand() * 1500, 0.04, 0.04, i * 0.035));
      break;
    case 'grow': case 'damageBoost': case 'rateBoost':
      L.push(osc('triangle', 300 * p, 900 * p, 0.15, 0.12));
      break;
    case 'shrink': case 'charm':
      L.push(osc('triangle', 900 * p, 300 * p, 0.15, 0.12));
      break;
    case 'split': case 'spawn': case 'ricochet':
      L.push(osc('square', 900 * p, 1400 * p, 0.035, 0.07), osc('square', 1300 * p, 1900 * p, 0.035, 0.05, 0.03));
      break;
    default:
      return null;
  }
  return { cat: 'effect', priority, layers: L };
}

// ------------------------------------------------------------------ enemies

export type EnemyCue = 'spawn' | 'windup' | 'fire' | 'stomp' | 'roar';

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
      osc('sawtooth', 105 * p, 70, 1.0, 0.15, 0, 0.12),
      noise('lowpass', 900, 200, 1.0, 0.25, 0, 1, 0.15),
    ], 3);
  }
  if (cue === 'stomp') return s([osc('sine', 75 * p, 28, 0.3, 0.55), noise('lowpass', 400, 80, 0.25, 0.35)], 2);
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
    switch (kind) {
      case 'shooter': return s([osc('sine', 600 * p, 1700 * p, 0.3, 0.07, 0, 0.2)], 2);
      case 'shield': case 'swarm': case 'chaser': return s([osc('square', 170 * p, 190 * p, 0.14, 0.06), osc('square', 255 * p, 285 * p, 0.14, 0.03)], 2);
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
        ...[0, 0.5, 0.9, 1.15, 1.3, 1.4].map((t) => osc('square', 1760, 1760, 0.025, 0.06, t, 0.001)),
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
  | 'bossPhase' | 'bossSummon' | 'stick' | 'mineBeep' | 'banner';

/** Sounds for the room's own events (blasts, splits, heals, hazards, pickups, the boss, sticky mines, the modifier banner). */
export function roomSound(cue: RoomCue, rand: Rand): Sound {
  const p = 0.95 + rand() * 0.1;
  switch (cue) {
    case 'bombBlast':
      return { cat: 'effect', priority: 2, layers: [
        noise('highpass', 3000, 1200, 0.03, 0.35), osc('sine', 90 * p, 30, 0.45, 0.6), noise('lowpass', 1800, 80, 0.5, 0.45),
      ] };
    case 'barrelBlast':
      return { cat: 'effect', priority: 3, layers: [
        noise('highpass', 4000, 1500, 0.04, 0.6), osc('sine', 60 * p, 22, 1.0, 0.85), osc('square', 120 * p, 40, 0.3, 0.2),
        noise('lowpass', 2600, 50, 1.2, 0.75), noise('bandpass', 900, 300, 0.4, 0.3, 0.05, 2), // a metal clang in the roar
        osc('triangle', 520 * p, 480 * p, 0.35, 0.08, 0.02),
      ] };
    case 'split':
      return { cat: 'effect', priority: 2, layers: [
        noise('bandpass', 1200, 300, 0.12, 0.3, 0, 3), osc('sine', 500 * p, 160, 0.12, 0.2), osc('sine', 650 * p, 200, 0.1, 0.15, 0.06),
      ] };
    case 'healBeam':
      return { cat: 'enemy', priority: 1, layers: [osc('sine', hz(84) * p, hz(88) * p, 0.25, 0.05, 0, 0.05), osc('triangle', hz(79) * p, hz(84) * p, 0.25, 0.04, 0.05, 0.05)] };
    case 'lava':
      return { cat: 'player', priority: 3, layers: [noise('highpass', 2500, 6000, 0.45, 0.35, 0, 1, 0.01), noise('lowpass', 600, 150, 0.3, 0.25)] };
    case 'spikes':
      return { cat: 'player', priority: 3, layers: [osc('square', 1200 * p, 900 * p, 0.06, 0.15, 0, 0.001), noise('bandpass', 3000, 2000, 0.1, 0.3, 0, 4), osc('triangle', 2400 * p, 2300 * p, 0.2, 0.05)] };
    case 'pickupPip':
      return { cat: 'ui', priority: 3, layers: [72, 79, 84, 91].map((m, i) => osc('square', hz(m), hz(m), 0.09, 0.06, i * 0.05)) };
    case 'pickupOvercharge':
      return { cat: 'ui', priority: 3, layers: [
        osc('sawtooth', 220, 1760, 0.4, 0.08, 0, 0.05), osc('square', 440, 3520, 0.4, 0.04, 0, 0.05), noise('highpass', 5000, 9000, 0.3, 0.06, 0.1, 1, 0.05),
        osc('sine', hz(96), hz(96), 0.3, 0.06, 0.38),
      ] };
    case 'bossPhase':
      return { cat: 'enemy', priority: 3, layers: [
        osc('sawtooth', 55, 110, 1.4, 0.3, 0, 0.2), osc('sawtooth', 82, 165, 1.4, 0.2, 0, 0.2), osc('sine', 40, 30, 1.6, 0.5),
        noise('lowpass', 1200, 100, 1.5, 0.35, 0, 1, 0.3), noise('highpass', 5000, 2000, 0.1, 0.3),
      ] };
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

/** Root midi note of the multi-kill sting for a chain of `n` kills: up 3 semitones a kill, from DOUBLE to RAMPAGE (×7). */
export function multiKillRoot(n: number): number {
  return 74 + 3 * Math.max(0, Math.min(5, Math.floor(n) - 2));
}

/**
 * Multi-kill sting (DOUBLE, TRIPLE, … RAMPAGE): a rising arpeggio of min(n, 6) notes on
 * multiKillRoot(n), so each kill in a chain lands higher; from QUAD a shimmer and a sub
 * hit join it, and RAMPAGE holds an octave on top.
 */
export function multiKillSound(n: number): Sound {
  const k = Math.max(2, Math.floor(n));
  const root = multiKillRoot(k);
  const steps = [0, 4, 7, 12, 16, 19];
  const notes = Math.min(6, k);
  const layers: Layer[] = [];
  for (let i = 0; i < notes; i++) {
    const m = root + steps[i]!;
    const last = i === notes - 1;
    layers.push(osc('square', hz(m), hz(m), last ? 0.2 : 0.07, 0.065, i * 0.055));
    if (last) layers.push(osc('triangle', hz(m + 12), hz(m + 12), 0.24, 0.035, i * 0.055));
  }
  if (k >= 4) layers.push(noise('highpass', 4000, 9000, 0.3, 0.06, 0, 1, 0.05), osc('sine', 110, 45, 0.25, 0.3));
  if (k >= 6) layers.push(osc('sawtooth', hz(root + 24), hz(root + 24), 0.35, 0.03, notes * 0.055, 0.02));
  return { cat: 'ui', priority: 3, layers };
}

/** The kill chain ran out after `chain` kills: a short falling "womp", louder for a longer chain. */
export function comboBreakSound(chain: number): Sound {
  const k = clamp01(chain / 20);
  return { cat: 'ui', priority: 2, layers: [
    osc('sawtooth', hz(64), hz(52), 0.35, 0.05 + 0.05 * k, 0, 0.01),
    osc('square', hz(59), hz(47), 0.3, 0.03 + 0.03 * k, 0.06, 0.01),
    noise('lowpass', 1200, 150, 0.25, 0.06 + 0.04 * k),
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
    osc('square', hz(root), hz(root), 0.07, 0.06), osc('square', hz(root + 4), hz(root + 4), 0.07, 0.06, 0.06),
    osc('square', hz(root + 7), hz(root + 7), 0.07, 0.06, 0.12), osc('square', hz(root + 12), hz(root + 12), 0.22, 0.07, 0.18),
    ...(step >= 2 ? [osc('triangle', hz(root + 19), hz(root + 19), 0.22, 0.04, 0.18)] : []),
  ] };
}

// ------------------------------------------------------------------ player

export type PlayerCue = 'step' | 'jump' | 'land' | 'dash' | 'slide' | 'hurt' | 'heal' | 'shieldBreak' | 'heartbeat' | 'empty';

/** `amount`: 0..1 — speed for steps, impact for landings, slide speed for slides. */
export function playerSound(cue: PlayerCue, amount: number, rand: Rand): Sound {
  const a = clamp01(amount);
  const p = 0.92 + rand() * 0.16;
  switch (cue) {
    case 'step':
      return { cat: 'step', priority: 0, layers: [
        noise('lowpass', 900 * p, 300, 0.045, 0.06 + 0.06 * a, 0, 1, 0.002),
        osc('sine', 140 * p, 70, 0.04, 0.05 + 0.04 * a),
      ] };
    case 'jump':
      return { cat: 'player', priority: 1, layers: [noise('bandpass', 500, 1800, 0.12, 0.1, 0, 1.5, 0.01), osc('triangle', 260 * p, 420 * p, 0.08, 0.05)] };
    case 'land':
      // A hard landing (past 40% impact) adds a deep thump the body feels.
      return { cat: 'player', priority: a > 0.4 ? 2 : 1, layers: [
        osc('sine', 130 * p, 45, 0.08 + 0.1 * a, 0.12 + 0.3 * a),
        noise('lowpass', 1200, 150, 0.06 + 0.08 * a, 0.08 + 0.2 * a),
        ...(a > 0.4 ? [osc('sine', 72 * p, 30, 0.16 + 0.12 * a, 0.45 * (a - 0.4) / 0.6 + 0.15)] : []),
      ] };
    case 'dash':
      return { cat: 'player', priority: 2, layers: [noise('bandpass', 3000, 400, 0.22, 0.3, 0, 1.2, 0.01), osc('sine', 220, 80, 0.15, 0.12)] };
    case 'slide':
      // A gritty "shhh" that tails off over the slide.
      return { cat: 'player', priority: 1, layers: [
        noise('bandpass', 2400 * p, 900, 0.45 + 0.25 * a, 0.12 + 0.08 * a, 0, 0.9, 0.02),
        noise('lowpass', 500, 200, 0.4, 0.08, 0, 1, 0.02),
      ] };
    case 'hurt':
      return { cat: 'player', priority: 3, layers: [
        osc('sawtooth', 170, 55, 0.3, 0.3), osc('square', 95, 60, 0.25, 0.12), noise('lowpass', 2000, 200, 0.2, 0.35),
      ] };
    case 'heal':
      return effectSound('heal', 0, rand)!;
    case 'shieldBreak':
      return { cat: 'player', priority: 3, layers: [
        osc('sine', 2900, 2700, 0.25, 0.1), osc('sine', 4100, 3900, 0.2, 0.06), noise('highpass', 4000, 2000, 0.25, 0.3), osc('square', 400, 200, 0.12, 0.1),
      ] };
    case 'heartbeat':
      return { cat: 'player', priority: 2, layers: [osc('sine', 62, 45, 0.12, 0.45 * (0.5 + 0.5 * a)), osc('sine', 58, 42, 0.12, 0.32 * (0.5 + 0.5 * a), 0.16)] };
    case 'empty':
      return { cat: 'player', priority: 1, layers: [osc('square', 320, 250, 0.025, 0.08), noise('highpass', 3000, 3000, 0.015, 0.08)] };
  }
}

/** Reload: a click out at once and a slap in near the end. */
export function reloadSound(seconds: number): Sound {
  const click = (at: number, v: number): Layer[] => [noise('highpass', 2500, 2500, 0.025, v, at), osc('square', 1800, 900, 0.02, v * 0.3, at)];
  return { cat: 'player', priority: 1, layers: [...click(0, 0.12), ...click(seconds * 0.7, 0.16), ...click(seconds, 0.1)] };
}

/** Seconds between heartbeats at this many pips, or 0 for none (only at 2 pips or fewer). */
export function heartbeatPeriod(pips: number): number {
  if (pips <= 0 || pips > 2) return 0;
  return pips === 1 ? 0.6 : 0.95;
}

// ------------------------------------------------------------------ UI and run

export type UiCue = 'buildNote' | 'gunReady' | 'clear' | 'death' | 'type' | 'mute' | 'unmute' | 'fight';

/** `n`: the build note's index (the jingle climbs and loops while the gun assembles). */
export function uiSound(cue: UiCue, rand: Rand, n = 0): Sound {
  const tone = (m: number, at: number, dur: number, vol: number, wave: Wave = 'square') => osc(wave, hz(m), hz(m), dur, vol, at);
  switch (cue) {
    case 'buildNote': {
      const pattern = [0, 7, 12, 7, 3, 10, 15, 10];
      const m = 69 + pattern[n % pattern.length]! + (Math.floor(n / pattern.length) % 2) * 2;
      return { cat: 'ui', priority: 2, layers: [tone(m, 0, 0.06, 0.05), noise('highpass', 5000, 5000, 0.01, 0.04)] };
    }
    case 'gunReady':
      return { cat: 'ui', priority: 3, layers: [
        tone(69, 0, 0.08, 0.07), tone(76, 0.06, 0.08, 0.07), tone(81, 0.12, 0.25, 0.08),
        tone(88, 0.12, 0.25, 0.04, 'triangle'), osc('sine', 110, 40, 0.2, 0.3, 0.12),
      ] };
    case 'clear':
      return { cat: 'ui', priority: 3, layers: [
        tone(72, 0, 0.1, 0.08), tone(76, 0.09, 0.1, 0.08), tone(79, 0.18, 0.1, 0.08), tone(84, 0.27, 0.45, 0.09),
        tone(88, 0.27, 0.45, 0.04, 'triangle'), noise('highpass', 6000, 9000, 0.4, 0.05, 0.27, 1, 0.05),
      ] };
    case 'death':
      return { cat: 'ui', priority: 3, layers: [
        tone(64, 0, 0.22, 0.08, 'sawtooth'), tone(60, 0.2, 0.22, 0.08, 'sawtooth'), tone(57, 0.4, 0.22, 0.08, 'sawtooth'),
        tone(52, 0.6, 0.9, 0.09, 'sawtooth'), osc('sine', 80, 30, 1.2, 0.4, 0.6), noise('lowpass', 800, 60, 1.2, 0.2, 0.6),
      ] };
    case 'type':
      return { cat: 'ui', priority: 0, layers: [osc('square', 1800 + rand() * 600, 1500, 0.015, 0.035, 0, 0.001), noise('highpass', 4000, 4000, 0.01, 0.04)] };
    case 'mute':
      return { cat: 'ui', priority: 3, layers: [tone(76, 0, 0.06, 0.06), tone(69, 0.06, 0.08, 0.06)] };
    case 'unmute':
      return { cat: 'ui', priority: 3, layers: [tone(69, 0, 0.06, 0.06), tone(76, 0.06, 0.08, 0.06)] };
    case 'fight':
      return { cat: 'ui', priority: 2, layers: [tone(57, 0, 0.08, 0.06), tone(69, 0.07, 0.12, 0.07), osc('sine', 120, 45, 0.18, 0.25)] };
  }
}

// ------------------------------------------------------------------ voice limiting

/** Most layers alive at once across every sound, and per category. */
export const MAX_VOICES = 64;
export const CATEGORY_VOICES: Record<Category, number> = {
  fire: 16, hit: 10, kill: 12, effect: 14, enemy: 12, player: 10, step: 3, ui: 12, music: 24,
};
/** Shortest gap between two sounds of one category key, seconds. */
export const MIN_GAP_S: Record<Category, number> = {
  fire: 0.025, hit: 0.025, kill: 0.04, effect: 0.05, enemy: 0.06, player: 0.03, step: 0.08, ui: 0.02, music: 0,
};

/**
 * Decides which sounds may start so a storm of events (400 shots hitting at
 * once) never piles up hundreds of voices: a minimum gap per key, a per-category
 * layer budget and a global one. Priority-3 sounds skip the gaps and may use a
 * reserve of 16 voices above the global budget. Times are the caller's clock.
 */
export class VoiceLimiter {
  private readonly ends: { t: number; n: number; cat: Category }[] = [];
  private readonly last = new Map<string, number>();
  private live = 0;
  private readonly liveBy = new Map<Category, number>();

  constructor(private readonly max = MAX_VOICES, private readonly perCat: Record<Category, number> = CATEGORY_VOICES) {}

  /** Layers still sounding at `now`. */
  active(now: number): number {
    this.expire(now);
    return this.live;
  }

  /** True if `s` may play now (and counts its layers until they end). `key` refines the gap (default: the category). */
  admit(s: Sound, now: number, key: string = s.cat): boolean {
    this.expire(now);
    const n = s.layers.length;
    const vital = s.priority >= 3;
    if (!vital) {
      const gap = MIN_GAP_S[s.cat];
      const prev = this.last.get(key);
      if (prev !== undefined && now - prev < gap) return false;
      if ((this.liveBy.get(s.cat) ?? 0) + n > this.perCat[s.cat]) return false;
      // The last quarter of the budget is kept for priority 2 and up.
      const limit = s.priority >= 2 ? this.max : Math.floor(this.max * 0.75);
      if (this.live + n > limit) return false;
    } else if (this.live + n > this.max + 16) {
      return false;
    }
    this.last.set(key, now);
    let end = now;
    for (const l of s.layers) end = Math.max(end, now + l.at + l.dur);
    this.ends.push({ t: end, n, cat: s.cat });
    this.live += n;
    this.liveBy.set(s.cat, (this.liveBy.get(s.cat) ?? 0) + n);
    return true;
  }

  private expire(now: number): void {
    for (let i = this.ends.length - 1; i >= 0; i--) {
      const e = this.ends[i]!;
      if (e.t > now) continue;
      this.live -= e.n;
      this.liveBy.set(e.cat, (this.liveBy.get(e.cat) ?? 0) - e.n);
      this.ends.splice(i, 1);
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
