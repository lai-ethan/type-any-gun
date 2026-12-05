// Gun sounds from WebAudio oscillators and filtered noise; no audio files.
// Each `look.sound` has its own fire voice (thump, zap, pew, boom, whir, chime),
// pitched down and made louder by the emitter's kick; hits tick, kills ding,
// effects have a voice per family, reloads click out and slap in, an empty gun
// dry-clicks. The context is created on the first user gesture (`unlock`);
// before that, or without WebAudio, every call does nothing. Never throws.

import type { EffectKind, Look } from '../../recipe/schema';
import type { SimEvent } from '../../sim/types';

const MASTER_GAIN = 0.45;
/** Shortest gap between two sounds of one kind, seconds (fast guns and shotgun hits). */
const MIN_GAP_S: Record<string, number> = { fire: 0.03, hit: 0.03, kill: 0.05, bounce: 0.05, effect: 0.05, hurt: 0.15 };

type Wave = OscillatorType;

function jitter(): number {
  return 0.94 + Math.random() * 0.12;
}

export class Audio {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly last = new Map<string, number>();

  /** Creates or resumes the audio context. Call from a user gesture (click, key). */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext
          ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        const ctx = new Ctor();
        const master = ctx.createGain();
        master.gain.value = MASTER_GAIN;
        const comp = ctx.createDynamicsCompressor();
        master.connect(comp);
        comp.connect(ctx.destination);
        const len = Math.floor(ctx.sampleRate);
        const noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.out = master;
        this.noise = noise;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  onEvent(e: SimEvent, look: Look): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const t = ctx.currentTime;
      switch (e.t) {
        case 'fire':
          if (this.gate('fire', t)) this.fire(look.sound, t, e.kick);
          break;
        case 'hit':
          if (this.gate('hit', t)) {
            const p = 1 + Math.min(1, e.damage / 60);
            this.tone('square', 1500 * p, 700 * p, 0.045, 0.07, t);
            this.noiseHit(0.03, 0.08, 'highpass', 3000, 3000, t);
          }
          break;
        case 'kill':
          if (this.gate('kill', t)) {
            this.tone('triangle', 660, 660, 0.25, 0.16, t);
            this.tone('triangle', 990, 990, 0.3, 0.12, t + 0.06);
            this.noiseHit(0.22, 0.25, 'lowpass', 700, 90, t);
          }
          break;
        case 'bounce':
          if (this.gate('bounce', t)) this.tone('sine', 2400, 1700, 0.035, 0.05, t);
          break;
        case 'effect':
          if (this.gate(`effect:${e.kind}`, t)) this.effect(e.kind, e.radius, t);
          break;
        case 'reload':
          this.click(t, 0.12);
          this.click(t + e.s * 0.7, 0.16);
          this.click(t + e.s, 0.1);
          break;
        case 'empty':
          this.tone('square', 320, 250, 0.025, 0.08, t);
          break;
        case 'playerHurt':
          if (this.gate('hurt', t)) this.tone('sawtooth', 140, 55, 0.3, 0.25, t);
          break;
        default:
          break;
      }
    } catch {
      // A failed sound is not worth a broken frame.
    }
  }

  /** True (and records the time) when enough time has passed since the last sound of `key`. */
  private gate(key: string, t: number): boolean {
    const gap = MIN_GAP_S[key.split(':')[0]!] ?? 0.03;
    const prev = this.last.get(key);
    if (prev !== undefined && t - prev < gap) return false;
    this.last.set(key, t);
    return true;
  }

  private fire(sound: Look['sound'], t: number, kick: number): void {
    // Heavier kick: lower and louder.
    const k = Math.max(0, Math.min(1, kick));
    const p = jitter() * (1.15 - 0.4 * k);
    const v = 0.25 + 0.3 * k;
    switch (sound) {
      case 'thump':
        this.tone('sine', 170 * p, 42 * p, 0.2, v, t);
        this.noiseHit(0.09, v * 0.6, 'lowpass', 900, 200, t);
        break;
      case 'zap':
        this.tone('sawtooth', 1900 * p, 160 * p, 0.13, v * 0.45, t);
        this.tone('square', 950 * p, 95 * p, 0.1, v * 0.2, t);
        this.noiseHit(0.05, v * 0.3, 'bandpass', 3200, 1600, t);
        break;
      case 'pew':
        this.tone('square', 1150 * p, 270 * p, 0.11, v * 0.35, t);
        this.tone('triangle', 2300 * p, 540 * p, 0.08, v * 0.15, t);
        break;
      case 'boom':
        this.noiseHit(0.6, v * 1.3, 'lowpass', 1400, 70, t);
        this.tone('sine', 95 * p, 28 * p, 0.55, v * 1.1, t);
        break;
      case 'whir':
        this.tone('triangle', 280 * p, 900 * p, 0.17, v * 0.4, t);
        this.tone('sawtooth', 292 * p, 930 * p, 0.17, v * 0.12, t);
        this.noiseHit(0.12, v * 0.12, 'highpass', 4000, 6000, t);
        break;
      case 'chime':
        this.tone('sine', 880 * p, 880 * p, 0.6, v * 0.3, t);
        this.tone('sine', 1320 * p, 1320 * p, 0.45, v * 0.2, t);
        this.tone('sine', 2640 * p, 2640 * p, 0.25, v * 0.1, t);
        break;
    }
  }

  private effect(kind: EffectKind, radius: number, t: number): void {
    switch (kind) {
      case 'explode':
        this.noiseHit(0.5 + radius * 0.04, 0.5, 'lowpass', 1600, 60, t);
        this.tone('sine', 80, 26, 0.45, 0.45, t);
        break;
      case 'freeze':
        this.tone('sine', 2600, 2400, 0.25, 0.08, t);
        this.tone('sine', 3900, 3700, 0.2, 0.05, t + 0.03);
        break;
      case 'burn': case 'zone':
        this.noiseHit(0.3, 0.12, 'bandpass', 1400, 700, t);
        break;
      case 'shock': case 'mark':
        this.tone('sawtooth', 220, 1800, 0.08, 0.12, t);
        this.tone('sawtooth', 1800, 200, 0.08, 0.1, t + 0.08);
        break;
      case 'pull': case 'gravityFlip':
        this.tone('sine', 180, 700, 0.3, 0.18, t);
        break;
      case 'push': case 'recoilJump':
        this.tone('sine', 700, 140, 0.25, 0.2, t);
        this.noiseHit(0.12, 0.12, 'lowpass', 1200, 300, t);
        break;
      case 'teleport': case 'swap':
        this.tone('sine', 400, 1700, 0.16, 0.15, t);
        this.tone('triangle', 1700, 400, 0.16, 0.08, t + 0.05);
        break;
      case 'heal': case 'shield': case 'leech':
        this.tone('sine', 660, 660, 0.25, 0.12, t);
        this.tone('sine', 990, 990, 0.3, 0.1, t + 0.08);
        break;
      case 'slowTime':
        this.tone('sine', 420, 90, 0.7, 0.2, t);
        break;
      case 'confetti':
        for (let i = 0; i < 5; i++) this.tone('square', 900 + Math.random() * 1500, 1200 + Math.random() * 1500, 0.05, 0.05, t + i * 0.04);
        break;
      case 'grow': case 'damageBoost': case 'rateBoost':
        this.tone('triangle', 300, 900, 0.18, 0.12, t);
        break;
      case 'shrink': case 'charm':
        this.tone('triangle', 900, 300, 0.18, 0.12, t);
        break;
      case 'spawn': case 'split': case 'ricochet':
        this.tone('square', 600, 950, 0.04, 0.06, t);
        break;
    }
  }

  private click(t: number, v: number): void {
    this.noiseHit(0.025, v, 'highpass', 2500, 2500, t);
    this.tone('square', 1800, 900, 0.02, v * 0.3, t);
  }

  private tone(wave: Wave, f0: number, f1: number, dur: number, vol: number, t: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.out!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseHit(dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, t: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.out!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}
