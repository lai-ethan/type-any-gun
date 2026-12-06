// The game's sound, synthesised with WebAudio (no audio files). The sounds
// themselves are described in audio/sounds.ts (pure, tested) and the music in
// audio/music.ts; this file plays them.
//
// Inputs:
//   onEvent(e, sim)   sim events: shots, hits, kills, effects, reloads, hurts, enemy fire
//                     (bomber lob, sniper crack), enemy spawns, wind-ups (chaser lunge,
//                     charger dash, sniper charge), the boss's summons and phase changes
//   onFeed(f)         the room's notices after each step (worldOf(sim).feed): bomb and
//                     barrel blasts, splits, heal beams, lava and spikes, pickups
//   onMove(events)    the player's movement events (steps, jumps, landings, dash, slide)
//   frame(dt, f)      once per rendered frame: polls what has no event (the shooter's and
//                     boss's pre-fire tells, contact buzz, boss stomps, sticky shots landing
//                     and their fuse beep, the beam hum, the charge whine, the heartbeat,
//                     phase changes for the stings and the build jingle) and runs the music
//   comboMilestone(n), multiKill(n), comboBreak(chain), banner(), typeTick(), toggleMute()
//   airdropFall(s), airdropLand(), phaseThrough()   from the shot layer (shots.ts cues)
// Hits tick by damage (a crit adds a metallic tink); a headshot kill adds a ding over the
// kill crunch; a charge gun pings when it is full; a wind loop rises with the player's
// speed (frame's `speed`).
//
// The graph: sounds → sfx bus, music → music bus, both → master (0 when muted) →
// compressor → limiter → speakers. A VoiceLimiter caps how many layers sound at
// once, so 400 shots hitting together never clip or stall. The context is made on
// the first user gesture (`unlock`); before that, or without WebAudio (tests),
// every call does nothing. Never throws.

import type { Recipe } from '../../recipe/schema';
import type { Sim } from '../../sim/sim';
import { kindOf as realKind } from '../../sim/enemies';
import type { SimEvent, Target } from '../../sim/types';
import type { FeedItem } from '../../sim/world';
import type { MoveEvent } from '../player';
import { PLAYER } from '../player';
import { musicIntensity, musicStep, musicTempo, stepSeconds, type MusicNote } from '../audio/music';
import {
  airdropImpact, airdropWhistle, beamHum, blockedSound, chargeFullPing, chargeWhine, comboBreakSound, comboSound, critSound, effectSound,
  enemySound, fireSound, gunVoice, headshotSound, heartbeatPeriod, hitSound, killSound, loadMuted, multiKillSound, phaseShimmer, playerSound,
  reloadSound, roomSound, saveMuted, uiSound, VoiceLimiter, windParams,
  type EnemyKindName, type GunVoice, type Layer, type Sound, type UiCue,
} from '../audio/sounds';

const MASTER_GAIN = 0.7;
const SFX_GAIN = 0.9;
const MUSIC_GAIN = 0.3;
/** Seconds of music scheduled ahead of the clock. */
const LOOKAHEAD_S = 0.15;
/** The beam hums while a fire event came this recently. */
const BEAM_HOLD_S = 0.15;
/** Metres a boss walks between stomps. */
const STOMP_M = 2.4;
const BUILD_NOTE_S = 0.09;

/** What the game tells the sound once per frame. */
export interface AudioFrame {
  sim: Sim;
  /** Run phase ('typing', 'building', 'fighting', 'cleared', 'dead', 'paused') or range phase. */
  phase: string;
  /** Run room (0 in the range). */
  room: number;
  /** Enemies left in the room. */
  enemies: number;
  /** Charge gun held: 0..1 of the way to full. */
  charge01: number;
  /** The player's horizontal speed, m/s (the wind loop); 0 when absent. */
  speed?: number;
}

interface EnemySeen { kind: EnemyKindName; fireS: number; contactS: number; x: number; z: number; walked: number }
/** A sticky shot this far from the end of its life beeps (its fuse is about to run out). */
const MINE_BEEP_S = 0.45;
/** Blasts at least this wide are barrels (BARREL_BLAST 4.5); smaller ones are bomber shells. */
const BARREL_RADIUS = 4;

const rand = () => Math.random();

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: AudioNode | null = null;
  private musicBus: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly limiter = new VoiceLimiter();
  private mutedFlag: boolean;

  private voiceRecipe: Recipe | null = null;
  private voice: GunVoice | null = null;
  private lastFireT = -1;
  private lastGunT = -1;
  private lastCharge = 0;

  // Continuous voices.
  private hum: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; key: string } | null = null;
  private whine: { osc: OscillatorNode; gain: GainNode } | null = null;
  private wind: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;

  // Polled state.
  private sim: Sim | null = null;
  private readonly enemies = new Map<number, EnemySeen>();
  /** Sticky shots heard landing, and heard beeping (by shot id; pruned as the shots go). */
  private readonly stuck = new Set<number>();
  private readonly beeped = new Set<number>();
  private pruneN = 0;
  private phase = '';
  private pips = -1;
  private heartT = 0;
  private buildT = 0;
  private buildN = 0;

  // Music.
  private musicStepN = 0;
  private nextStepT = 0;

  constructor() {
    this.mutedFlag = loadMuted(storage());
  }

  get muted(): boolean {
    return this.mutedFlag;
  }

  /** Creates or resumes the audio context. Call from a user gesture (click, key). */
  unlock(): void {
    try {
      if (!this.ctx) {
        const w = typeof window === 'undefined' ? undefined : window;
        const Ctor = w?.AudioContext ?? (w as unknown as { webkitAudioContext?: typeof AudioContext } | undefined)?.webkitAudioContext;
        if (!Ctor) return;
        const ctx = new Ctor();
        const master = ctx.createGain();
        master.gain.value = this.mutedFlag ? 0 : MASTER_GAIN;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 8;
        comp.ratio.value = 4;
        comp.attack.value = 0.003;
        comp.release.value = 0.2;
        const limit = ctx.createDynamicsCompressor();
        limit.threshold.value = -2;
        limit.knee.value = 0;
        limit.ratio.value = 20;
        limit.attack.value = 0.001;
        limit.release.value = 0.08;
        master.connect(comp);
        comp.connect(limit);
        limit.connect(ctx.destination);
        const sfx = ctx.createGain();
        sfx.gain.value = SFX_GAIN;
        sfx.connect(master);
        const music = ctx.createGain();
        music.gain.value = MUSIC_GAIN;
        music.connect(master);
        const len = Math.floor(ctx.sampleRate);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.master = master;
        this.sfx = sfx;
        this.musicBus = music;
        this.noise = buf;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  /** Mutes or unmutes everything (saved for the next visit). Returns the new state. */
  toggleMute(): boolean {
    this.mutedFlag = !this.mutedFlag;
    saveMuted(storage(), this.mutedFlag);
    const ctx = this.live();
    if (ctx && this.master) {
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setTargetAtTime(this.mutedFlag ? 0 : MASTER_GAIN, ctx.currentTime, 0.02);
      if (!this.mutedFlag) this.play(uiSound('unmute', rand));
    }
    return this.mutedFlag;
  }

  /** A key typed in the gun text box. */
  typeTick(): void {
    if (this.live()) this.play(uiSound('type', rand), 'type');
  }

  /** A one-off UI sound. */
  ui(cue: UiCue): void {
    if (this.live()) this.play(uiSound(cue, rand), cue);
  }

  onEvent(e: SimEvent, sim: Sim): void {
    const ctx = this.live();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      switch (e.t) {
        case 'fire': {
          const v = this.voiceOf(sim.recipe);
          this.lastFireT = t;
          const charge = v.kind === 'charge' ? Math.max(this.lastCharge, 0.35) : 0;
          if (t - this.lastGunT >= v.gapS) {
            this.lastGunT = t;
            this.play(fireSound(v, rand, charge), 'fire');
          }
          break;
        }
        case 'hit':
          if (e.crit) this.play(critSound(e.damage, rand), 'crit');
          else this.play(hitSound(e.damage, rand), 'hit');
          break;
        case 'kill': {
          const k = kindOf(sim, e.target);
          this.play(killSound(k, rand), `kill:${k}`);
          if (e.crit && k !== 'dummy') this.play(headshotSound(rand), 'headshot');
          break;
        }
        case 'blocked':
          this.play(blockedSound(rand), 'blocked');
          break;
        case 'bounce': {
          const s = effectSound('bounce', 0, rand);
          if (s) this.play(s, 'bounce');
          break;
        }
        case 'effect': {
          const s = effectSound(e.kind, e.radius, rand);
          if (s) this.play(s, `effect:${e.kind}`);
          break;
        }
        case 'reload':
          this.play(reloadSound(e.s), 'reload');
          break;
        case 'empty':
          this.play(playerSound('empty', 0, rand), 'empty');
          break;
        case 'playerHurt':
          this.play(playerSound(e.absorbed ? 'shieldBreak' : 'hurt', 0, rand), 'hurt');
          if (!e.absorbed) this.pips = e.pips;
          break;
        case 'enemyFire': {
          const s = enemySound(kindOf(sim, e.target), 'fire', rand);
          if (s) this.play(s, `enemyFire:${kindOf(sim, e.target)}`);
          break;
        }
        case 'enemySpawn': {
          const k = e.kind as EnemyKindName;
          const s = enemySound(k, 'spawn', rand);
          if (s) this.play(s, `spawn:${k}`);
          break;
        }
        case 'enemyWindup': {
          const k = e.kind as EnemyKindName;
          const s = enemySound(k, 'windup', rand);
          if (s) this.play(s, `windup:${k}`);
          break;
        }
        case 'bossSummon':
          this.play(roomSound('bossSummon', rand), 'bossSummon');
          break;
        case 'bossPhase':
          this.play(roomSound('bossPhase', rand), 'bossPhase');
          break;
        default:
          break;
      }
    } catch {
      // A failed sound is not worth a broken frame.
    }
  }

  /** One of the room's notices from the last step (worldOf(sim).feed). */
  onFeed(f: FeedItem): void {
    if (!this.live()) return;
    try {
      switch (f.t) {
        case 'blast': this.play(roomSound((f.value ?? 0) >= BARREL_RADIUS ? 'barrelBlast' : 'bombBlast', rand), 'blast'); break;
        case 'split': this.play(roomSound('split', rand), 'split'); break;
        case 'heal': this.play(roomSound('healBeam', rand), 'healBeam'); break;
        case 'hazard': this.play(roomSound(f.kind === 'lava' ? 'lava' : 'spikes', rand), 'hazard'); break;
        case 'pickup': this.play(roomSound(f.kind === 'pip' ? 'pickupPip' : 'pickupOvercharge', rand), 'pickup'); break;
        default: break; // phase: the bossPhase event plays it
      }
    } catch {
      // ignore
    }
  }

  /** The kill chain reached `n` (5, 10, …). */
  comboMilestone(n: number): void {
    if (this.live()) this.play(comboSound(n), 'combo');
  }

  /** A chain of `n` kills close together (DOUBLE … RAMPAGE): a sting that climbs with n. */
  multiKill(n: number): void {
    if (this.live() && n >= 2) this.play(multiKillSound(n), 'multi');
  }

  /** The kill chain ran out after `chain` kills. */
  comboBreak(chain: number): void {
    if (this.live()) this.play(comboBreakSound(chain), 'comboBreak');
  }

  /** An airdrop strike started falling; it lands in `fallS` seconds. */
  airdropFall(fallS: number): void {
    if (this.live()) this.play(airdropWhistle(fallS), 'airdropFall');
  }

  /** An airdrop strike landed. */
  airdropLand(): void {
    if (this.live()) this.play(airdropImpact(rand), 'airdropLand');
  }

  /** A phasing shot slipped into a solid. */
  phaseThrough(): void {
    if (this.live()) this.play(phaseShimmer(rand), 'phase');
  }

  /** The room's modifier banner came up. */
  banner(): void {
    if (this.live()) this.play(roomSound('banner', rand), 'banner');
  }

  /** The player's movement events from one step. */
  onMove(events: readonly MoveEvent[]): void {
    if (events.length === 0 || !this.live()) return;
    try {
      for (const e of events) {
        switch (e.t) {
          case 'step': this.play(playerSound('step', e.speed01, rand), 'step'); break;
          case 'jump': this.play(playerSound('jump', 0, rand), 'jump'); break;
          case 'land': if (e.impact > 2) this.play(playerSound('land', e.impact / 14, rand), 'land'); break;
          case 'dash': this.play(playerSound('dash', 0, rand), 'dash'); break;
          case 'slide': this.play(playerSound('slide', (e.speed - PLAYER.slideMinSpeed) / (PLAYER.maxSpeed - PLAYER.slideMinSpeed), rand), 'slide'); break;
          default: break;
        }
      }
    } catch {
      // ignore
    }
  }

  /** Once per rendered frame. */
  frame(dt: number, f: AudioFrame): void {
    const ctx = this.live();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const fighting = f.phase === 'fighting' || f.phase === 'playing';
      // Full charge: one ping as it gets there.
      if (fighting && f.charge01 >= 0.999 && this.lastCharge < 0.999) this.play(chargeFullPing(this.voiceOf(f.sim.recipe)), 'chargeFull');
      this.lastCharge = f.charge01;
      this.setWind(fighting ? f.speed ?? 0 : 0);
      this.pollPhase(f, dt);
      this.pollEnemies(f.sim, fighting);
      this.pollSticky(f.sim);
      this.pollPips(f.sim.player.pips, fighting, dt);

      const v = this.voiceOf(f.sim.recipe);
      const humOn = fighting && v.kind === 'beam' && t - this.lastFireT < BEAM_HOLD_S;
      this.setHum(v, humOn);
      this.setWhine(v, fighting ? f.charge01 : 0);
      const calm = !(f.phase === 'fighting');
      this.music(f.room, f.enemies, calm, f.phase === 'playing');
    } catch {
      // ignore
    }
  }

  // ---------------------------------------------------------------- polling

  private pollPhase(f: AudioFrame, dt: number): void {
    const prev = this.phase;
    const now = f.phase;
    if (now !== prev) {
      this.phase = now;
      if (now === 'cleared') this.play(uiSound('clear', rand), 'clear');
      else if (now === 'dead') this.play(uiSound('death', rand), 'death');
      else if (now === 'fighting' && (prev === 'building' || prev === 'cleared' || prev === 'typing')) this.play(uiSound('gunReady', rand), 'ready');
      if (now === 'building') { this.buildT = 0; this.buildN = 0; }
    }
    if (now === 'building') {
      this.buildT -= dt;
      if (this.buildT <= 0) {
        this.buildT += BUILD_NOTE_S;
        this.play(uiSound('buildNote', rand, this.buildN++), 'build');
      }
    }
  }

  private pollEnemies(sim: Sim, fighting: boolean): void {
    if (sim !== this.sim) {
      this.sim = sim;
      this.enemies.clear();
    }
    const alive = new Set<number>();
    for (const tg of sim.targets) {
      if (!tg.alive || tg.kind === 'dummy') continue;
      alive.add(tg.id);
      const ai = tg.ai;
      let seen = this.enemies.get(tg.id);
      // Spawns, lunges, dashes, sniper charges and boss summons come as sim events (onEvent).
      if (!seen) {
        seen = { kind: realKind(tg), fireS: ai?.fireS ?? 0, contactS: ai?.contactS ?? 0, x: tg.pos[0], z: tg.pos[2], walked: 0 };
        this.enemies.set(tg.id, seen);
        continue;
      }
      if (ai && fighting) {
        // A plain shooter about to fire, the boss about to burst: a rising tell (no event for these).
        const tell = seen.kind === 'shooter' ? 0.4 : seen.kind === 'boss' ? 0.6 : -1;
        if (tell > 0 && seen.fireS > tell && ai.fireS <= tell) this.cue(tg, 'windup');
        // Contact wind-up (shield, swarm): a buzz as it starts.
        if ((seen.kind === 'shield' || seen.kind === 'swarm') && seen.contactS <= 0 && ai.contactS > 0) this.cue(tg, 'windup');
        if (tg.kind === 'boss') {
          seen.walked += Math.hypot(tg.pos[0] - seen.x, tg.pos[2] - seen.z);
          if (seen.walked >= STOMP_M) { seen.walked = 0; this.cue(tg, 'stomp'); }
        }
      }
      seen.fireS = ai?.fireS ?? 0;
      seen.contactS = ai?.contactS ?? 0;
      seen.x = tg.pos[0];
      seen.z = tg.pos[2];
    }
    for (const id of this.enemies.keys()) if (!alive.has(id)) this.enemies.delete(id);
  }

  private cue(tg: Target, cue: 'windup' | 'stomp'): void {
    const s = enemySound(tg.kind, cue, rand);
    if (s) this.play(s, `${cue}:${tg.kind}`);
  }

  /** Sticky shots: a click as each lands, a double beep just before its fuse runs out. */
  private pollSticky(sim: Sim): void {
    for (const sh of sim.shots) {
      if (!sh.stuck || sh.dead) continue;
      if (!this.stuck.has(sh.id)) { this.stuck.add(sh.id); this.play(roomSound('stick', rand), 'stick'); }
      if (sh.recipe.projectile.lifeS - sh.age <= MINE_BEEP_S && !this.beeped.has(sh.id)) {
        this.beeped.add(sh.id);
        this.play(roomSound('mineBeep', rand), 'mineBeep');
      }
    }
    // Every second or so, forget shots that are gone.
    if (++this.pruneN >= 60 && (this.stuck.size > 0 || this.beeped.size > 0)) {
      this.pruneN = 0;
      for (const id of this.stuck) if (!sim.shots.some((x) => x.id === id)) { this.stuck.delete(id); this.beeped.delete(id); }
    }
  }

  private pollPips(pips: number, fighting: boolean, dt: number): void {
    if (this.pips >= 0 && pips > this.pips) this.play(playerSound('heal', 0, rand), 'heal');
    this.pips = pips;
    const period = fighting ? heartbeatPeriod(pips) : 0;
    if (period <= 0) { this.heartT = 0; return; }
    this.heartT -= dt;
    if (this.heartT <= 0) {
      this.heartT = period;
      this.play(playerSound('heartbeat', pips === 1 ? 1 : 0.5, rand), 'heart');
    }
  }

  // ---------------------------------------------------------------- continuous voices

  private setHum(v: GunVoice, on: boolean): void {
    const ctx = this.ctx!;
    const h = beamHum(v);
    const key = `${h.f}|${h.wave}`;
    if (!this.hum && !on) return;
    if (!this.hum || this.hum.key !== key) {
      if (this.hum) { this.stopNodes(this.hum.gain, [this.hum.a, this.hum.b]); this.hum = null; }
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      a.type = h.wave; b.type = h.wave;
      a.frequency.value = h.f;
      b.frequency.value = h.f * 2;
      b.detune.value = h.detune;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = h.filterHz;
      filter.Q.value = 4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      a.connect(filter); b.connect(filter); filter.connect(gain); gain.connect(this.sfx!);
      a.start(); b.start();
      this.hum = { a, b, filter, gain, key };
    }
    const t = ctx.currentTime;
    this.hum.gain.gain.setTargetAtTime(on ? h.vol : 0, t, on ? 0.02 : 0.05);
    // A slow wobble in the filter keeps it alive.
    this.hum.filter.frequency.setTargetAtTime(h.filterHz * (1 + 0.25 * Math.sin(t * 9)), t, 0.03);
  }

  private setWhine(v: GunVoice, c01: number): void {
    const ctx = this.ctx!;
    if (!this.whine && c01 <= 0) return;
    if (!this.whine) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain); gain.connect(this.sfx!);
      osc.start();
      this.whine = { osc, gain };
    }
    const w = chargeWhine(v, c01);
    const t = ctx.currentTime;
    this.whine.osc.frequency.setTargetAtTime(w.f, t, 0.03);
    this.whine.gain.gain.setTargetAtTime(c01 > 0 ? w.vol : 0, t, c01 > 0 ? 0.03 : 0.02);
  }

  /** The wind loop: looping noise through a bandpass, louder and brighter with speed (sounds.ts windParams). */
  private setWind(speed: number): void {
    const ctx = this.ctx!;
    const w = windParams(speed);
    if (!this.wind && w.vol <= 0) return;
    if (!this.wind) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter); filter.connect(gain); gain.connect(this.sfx!);
      src.start();
      this.wind = { src, filter, gain };
    }
    const t = ctx.currentTime;
    this.wind.gain.gain.setTargetAtTime(w.vol, t, 0.12);
    this.wind.filter.frequency.setTargetAtTime(w.filterHz, t, 0.12);
    this.wind.filter.Q.setTargetAtTime(w.q, t, 0.12);
  }

  private stopNodes(gain: GainNode, oscs: OscillatorNode[]): void {
    const t = this.ctx!.currentTime;
    gain.gain.setTargetAtTime(0, t, 0.02);
    for (const o of oscs) o.stop(t + 0.15);
  }

  // ---------------------------------------------------------------- music

  private music(room: number, enemies: number, calm: boolean, range: boolean): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    // The range gets the calm loop; so do typing, building, paused and dead.
    const k = musicIntensity(room, enemies, calm || range);
    const bpm = musicTempo(room, enemies, calm || range);
    if (this.nextStepT < now - 0.25) this.nextStepT = now + 0.05; // after a stall or hidden tab
    let guard = 0;
    while (this.nextStepT < now + LOOKAHEAD_S && guard++ < 16) {
      const stepS = stepSeconds(bpm);
      for (const n of musicStep(this.musicStepN, k)) this.note(n, this.nextStepT, stepS, k);
      this.musicStepN++;
      this.nextStepT += stepS;
    }
  }

  private note(n: MusicNote, t: number, stepS: number, k: number): void {
    const ctx = this.ctx!;
    const out = this.musicBus!;
    const env = (g: GainNode, vol: number, dur: number, attack = 0.005) => {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    };
    switch (n.voice) {
      case 'bass': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiHz(n.midi);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 250 + 900 * k;
        const g = ctx.createGain();
        const dur = Math.max(0.08, n.steps * stepS * 0.9);
        env(g, 0.35 * n.vel, dur, 0.01);
        o.connect(f); f.connect(g); g.connect(out);
        o.start(t); o.stop(t + dur + 0.05);
        break;
      }
      case 'arp': {
        const o = ctx.createOscillator();
        o.type = k > 0.5 ? 'square' : 'triangle';
        o.frequency.value = midiHz(n.midi);
        const g = ctx.createGain();
        const dur = Math.min(0.25, n.steps * stepS * 1.5);
        env(g, 0.12 * n.vel, dur);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + dur + 0.05);
        break;
      }
      case 'kick': {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        const g = ctx.createGain();
        env(g, 0.7 * n.vel, 0.16, 0.002);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + 0.2);
        break;
      }
      case 'snare':
        this.noiseNode(out, 'highpass', 1500, 1500, t, 0.12, 0.35 * n.vel, 1, 0.002);
        break;
      case 'hat':
        this.noiseNode(out, 'highpass', 7500, 7500, t, 0.03, 0.12 * n.vel, 1, 0.001);
        break;
    }
  }

  // ---------------------------------------------------------------- playing sounds

  /** The context if it is running and sound can play. */
  private live(): AudioContext | null {
    const ctx = this.ctx;
    return ctx && ctx.state === 'running' ? ctx : null;
  }

  private voiceOf(r: Recipe): GunVoice {
    if (r !== this.voiceRecipe || !this.voice) {
      this.voiceRecipe = r;
      this.voice = gunVoice(r);
    }
    return this.voice;
  }

  /** Plays `s` now if the voice limiter lets it. */
  private play(s: Sound, key?: string): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const t = ctx.currentTime;
    if (!this.limiter.admit(s, t, key)) return;
    for (const l of s.layers) this.layer(l, t + l.at);
  }

  private layer(l: Layer, t: number): void {
    if (l.src === 'noise') {
      this.noiseNode(this.sfx!, l.filter ?? 'lowpass', l.f0, l.f1, t, l.dur, l.vol, l.q ?? 1, l.attack ?? 0.003);
      return;
    }
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = l.wave ?? 'sine';
    o.frequency.setValueAtTime(l.f0, t);
    if (l.f1 !== l.f0) o.frequency.exponentialRampToValueAtTime(l.f1, t + l.dur);
    const g = ctx.createGain();
    const attack = Math.min(l.attack ?? 0.003, l.dur * 0.5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(l.vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
    o.connect(g);
    g.connect(this.sfx!);
    o.start(t);
    o.stop(t + l.dur + 0.02);
  }

  private noiseNode(out: AudioNode, type: BiquadFilterType, f0: number, f1: number, t: number, dur: number, vol: number, q: number, attack: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    const a = Math.min(attack, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** The real kind (variant or base) of target `id`; barrels and range posts are dummies. */
function kindOf(sim: Sim, id: number): EnemyKindName {
  for (const tg of sim.targets) if (tg.id === id) return tg.kind === 'dummy' ? 'dummy' : realKind(tg);
  return 'dummy';
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
