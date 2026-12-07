// The game's sound engine: builds the WebAudio graph that audio/mix.ts describes
// and plays what audio/sounds.ts, audio/music.ts and audio/ambience.ts design.
// No audio files: everything is synthesised. audio/offline.ts renders the same
// graph in plain JS for the tests.
//
//   voice (layers → voice gain → [distance low-pass → HRTF or stereo panner])
//     → bus: trim → high-pass → bell → air → compressor → fader (→ duck: music, ambience)
//         ├→ world sum (weapons, impacts, enemies, ambience, music) → low-health low-pass ─┐
//         ├→ dry sum (player, ui) ──────────────────────────────────────────────────────────┤
//         └→ reverb send → convolver (impulse per room acoustic) → world sum                │
//   master (slider, mute) → headroom −3 dB → limiter → make-up cancel → soft clipper (−1 dBFS) → out
//
// Inputs (main.ts):
//   onEvent(e, sim)  sim events: shots, hits, kills, effects, reloads, hurts, enemy fire, spawns,
//                    wind-ups, the boss's summons and phases, pickups (by kind), revives, companions
//   onFeed(f)        the room's notices: blasts, splits, heal beams, hazards, pickups
//   onMove(events)   steps (surface by room theme), jumps, landings, dash, slide (scrape loop)
//   frame(dt, f)     per frame: listener, music conductor, ducking, loops (beam, charge, wind,
//                    slide, homing whirr, enemy servos, ambience), lava bubbles, heartbeat and
//                    the low-health filter, polled tells and stomps
//   comboMilestone, multiKill, comboBreak, banner, typeTick, ui, toggleMute, setVolume,
//   airdropFall, airdropLand, phaseThrough, pickup, levelUp, perkPick
// The context is made on the first user gesture (`unlock`) and resumed on later ones if the
// browser suspends it. Without WebAudio (tests, old browsers) every call does nothing. Never throws.

import type { Recipe } from '../../recipe/schema';
import type { Sim } from '../../sim/sim';
import type { SimEvent, Target } from '../../sim/types';
import { worldOf, type FeedItem } from '../../sim/world';
import type { MoveEvent } from '../player';
import { PLAYER } from '../player';
import { isBossRoom } from '../rooms';
import { roomTheme } from './theme';
import { ambienceLevel, ambienceSpec, creakSound, dripSound, lavaBubbleRate, type AmbienceSpec } from '../audio/ambience';
import { actOf, Conductor, fightIntensity, noteSound, STEMS, stemLevels, stemOf, type MusicMode, type Stem } from '../audio/music';
import {
  BUSES, BUS_SPECS, busGain, busOf, busTrim, DUCK, Ducker, loadSettings, lowHealthCutoff, MASTER, saveSettings, segmentBlocked,
  sliderGain, spatial, type AudioSettings, type Bus, type Vec3,
} from '../audio/mix';
import { ACOUSTICS, acousticOf, impulse, type Acoustic } from '../audio/reverb';
import { softClip } from '../audio/dsp';
import {
  airdropImpact, airdropWhistle, beamHum, beamStart, beamStop, blockedSound, bossHitSound, bossIntroSound, bossPhaseSound, bounceSound,
  chargeFullPing, chargeWhine, comboBreakSound, comboSound, critSound, effectSound, enemyIdentity, enemySound, fireSound, gunBuiltSound,
  gunVoice, headshotSound, heartbeatPeriod, hitSound, homingWhirr, killSound, multiKillSound, phaseShimmer, pickupSound, playerSound,
  reloadSound, roomSound, slideScrape, stepSound, surfaceOf, typeKeySound, uiSound, vary, VoiceLimiter, windParams,
  type EnemyKindName, type GunVoice, type Layer, type Sound, type Surface, type UiCue,
} from '../audio/sounds';

/** Seconds of music scheduled ahead of the clock. */
const LOOKAHEAD_S = 0.2;
/** The beam hums while a fire event came this recently. */
const BEAM_HOLD_S = 0.15;
/** Metres a boss walks between stomps. */
const STOMP_M = 2.4;
/** The build jingle: a note this often, and at most this many (then quiet until the gun is ready). */
const BUILD_NOTE_S = 0.16;
const BUILD_NOTES = 6;
/** Eye height for the listener, metres. */
const EAR_Y = 1.6;
/** HRTF panners alive at once (each costs real CPU); the rest use a stereo panner. */
const MAX_HRTF = 6;
/** Enemy servo loops: only the nearest enemy hums, very quietly, and only when close. */
const SERVO_SLOTS = 1;
const SERVO_GAIN = 0.35;
const SERVO_RANGE_M = 10;
/** Alert barks: at most one every this many seconds across all enemies. */
const ALERT_GAP_S = 1.5;
/** Multi-kill chains worth a sting, and combo milestones (every COMBO_EVERY kills). */
const MULTI_KILL_STINGS = new Set([3, 5, 8, 12]);
const COMBO_EVERY = 10;
/** A sticky shot this far from the end of its life beeps (its fuse is about to run out). */
const MINE_BEEP_S = 0.45;
/** Blasts at least this wide are barrels (BARREL_BLAST 4.5); smaller ones are bomber shells. */
const BARREL_RADIUS = 4;

/** What the game tells the sound once per frame. */
export interface AudioFrame {
  sim: Sim;
  /** Run phase ('typing', 'building', 'fighting', 'between', 'dead', 'paused') or range phase. */
  phase: string;
  /** Run room (0 in the range). */
  room: number;
  /** Enemies left in the room. */
  enemies: number;
  /** Charge gun held: 0..1 of the way to full. */
  charge01: number;
  /** The player's horizontal speed, m/s (the wind loop); 0 when absent. */
  speed?: number;
  /** The kill chain (optional; estimated from kills when absent). */
  combo?: number;
}

/** Where a sound sits: in the room (spatial), or feedback panned toward its source but never faded by distance. */
interface PlayOpts { key?: string; pos?: Vec3; feedback?: boolean; at?: number; vary?: boolean }

interface Voice { id: number; gain: GainNode; srcs: AudioScheduledSourceNode[]; end: number; hrtf: boolean }

interface BusNodes { input: GainNode; fader: GainNode; duck: GainNode | null; comp: DynamicsCompressorNode }

interface Loop { gain: GainNode; stop: (t: number) => void }

interface EnemySeen { kind: EnemyKindName; fireS: number; contactS: number; x: number; z: number; walked: number }

interface ServoSlot { osc: OscillatorNode; lfo: OscillatorNode; lfoGain: GainNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; kind: EnemyKindName | null }

const rand = () => Math.random();
const dbToGain = (d: number) => 10 ** (d / 20);

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lowHealth: BiquadFilterNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbWet: GainNode | null = null;
  private acoustic: Acoustic | null = null;
  private readonly irCache = new Map<Acoustic, AudioBuffer>();
  private readonly buses = new Map<Bus, BusNodes>();
  private readonly stems = new Map<Stem, GainNode>();
  private noise: AudioBuffer[] = [];
  private noiseN = 0;
  private readonly limiter = new VoiceLimiter();
  private readonly voices = new Map<number, Voice>();
  private hrtfLive = 0;
  private settingsV: AudioSettings;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly duck = new Ducker();
  private readonly repeats = new Map<string, number>();
  private readonly counters = { started: 0, nodes: 0, musicNotes: 0, resumes: 0, alerts: 0 };
  private readonly byCat: Record<string, number> = {};
  private lastAlertT = -Infinity;

  // Gun.
  private voiceRecipe: Recipe | null = null;
  private voice: GunVoice | null = null;
  private lastFireT = -1;
  private lastGunT = -1;
  private lastCharge = 0;
  private shotN = 0;
  private humOn = false;

  // Loops.
  private hum: { a: OscillatorNode; b: OscillatorNode; lfo: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; key: string } | null = null;
  private whine: { osc: OscillatorNode; shim: OscillatorNode; shimGain: GainNode; gain: GainNode } | null = null;
  private wind: Loop & { filter: BiquadFilterNode } | null = null;
  private slide: Loop & { filter: BiquadFilterNode; untilT: number } | null = null;
  private whirr: { osc: OscillatorNode; gain: GainNode } | null = null;
  private servos: ServoSlot[] = [];
  private amb: { theme: string; spec: AmbienceSpec; loops: Loop[]; level: GainNode } | null = null;

  // Listener and room.
  private ear: Vec3 = [0, EAR_Y, 0];
  private fwd: Vec3 = [0, 0, -1];
  private theme = 'range';
  private surface: Surface = 'rock';
  private solids: readonly { min: readonly number[]; max: readonly number[] }[] = [];

  // Polled state.
  private sim: Sim | null = null;
  private readonly enemies = new Map<number, EnemySeen>();
  private readonly stuck = new Set<number>();
  private readonly beeped = new Set<number>();
  private pruneN = 0;
  private phase = '';
  private pips = -1;
  private heartT = 0;
  private buildT = 0;
  private buildN = 0;
  private bossSeen = false;
  private bossIntroUntil = 0;
  private bossPhase = 1;
  private killTimes: number[] = [];
  private bounceRun = { n: 0, t: -1 };
  private lastPickup = new Map<string, number>();
  private oneShotT = 0;

  // Music.
  private readonly conductor = new Conductor();
  private nextStepT = 0;

  constructor(deps: { storage?: Pick<Storage, 'getItem' | 'setItem'> | null } = {}) {
    this.storage = deps.storage !== undefined ? deps.storage : defaultStorage();
    this.settingsV = loadSettings(this.storage);
    if (typeof window !== 'undefined') (window as unknown as { __tagAudio?: Audio }).__tagAudio = this;
  }

  get muted(): boolean {
    return this.settingsV.muted;
  }

  /** The player's volume settings (0..1 each, and mute). */
  get settings(): Readonly<AudioSettings> {
    return this.settingsV;
  }

  /** Creates or resumes the audio context. Call from a user gesture (click, key). */
  unlock(): void {
    try {
      if (!this.ctx) this.build();
      const ctx = this.ctx;
      if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') {
        this.counters.resumes++;
        void ctx.resume().catch(() => {});
      }
    } catch {
      this.ctx = null;
    }
  }

  /** Mutes or unmutes everything (saved for the next visit). Returns the new state. */
  toggleMute(): boolean {
    this.settingsV = { ...this.settingsV, muted: !this.settingsV.muted };
    saveSettings(this.storage, this.settingsV);
    this.applySettings();
    if (!this.settingsV.muted && this.live()) this.play(uiSound('unmute', rand), { key: 'unmute' });
    return this.settingsV.muted;
  }

  /** Sets a volume slider (0..1) and saves it. */
  setVolume(channel: 'master' | 'music' | 'sfx', v: number): void {
    const x = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : this.settingsV[channel];
    this.settingsV = { ...this.settingsV, [channel]: x };
    saveSettings(this.storage, this.settingsV);
    this.applySettings();
  }

  /** A key typed in the gun text box (`key` as KeyboardEvent.key, when given). */
  typeTick(key = 'a'): void {
    if (this.live()) this.play(typeKeySound(key, rand), { key: 'type' });
  }

  /** A one-off UI sound. Hover is silent on purpose (menus stay quiet until you commit). */
  ui(cue: UiCue): void {
    if (cue === 'hover') return;
    if (this.live()) this.play(uiSound(cue, rand), { key: `ui:${cue}` });
  }

  /** Level-up and perk-pick stings (for the run's progression screens). */
  levelUp(): void { this.ui('levelUp'); }
  perkPick(): void { this.ui('perkPick'); }

  /** A pickup of `kind` (any string; known kinds have their own motif), at `pos` if given. */
  pickup(kind: string, pos?: Vec3): void {
    const ctx = this.live();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (t - (this.lastPickup.get(kind) ?? -1) < 0.12) return; // the feed and the sim event both report it
    this.lastPickup.set(kind, t);
    this.play(pickupSound(kind, rand), { key: `pickup:${kind}`, ...(pos ? { pos, feedback: true } : {}) });
  }

  onEvent(e: SimEvent, sim: Sim): void {
    const ctx = this.live();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      // Read by string kind: newer events (pickup, revive, companion) are handled when they arrive.
      const ev = e as { t: string; pos?: Vec3; kind?: string; target?: number; phase?: number };
      switch (e.t) {
        case 'fire': {
          const v = this.voiceOf(sim.recipe);
          this.lastFireT = t;
          if (v.kind === 'beam') break; // the beam loop carries it (frame)
          const charge = v.kind === 'charge' ? Math.max(this.lastCharge, 0.35) : 0;
          if (t - this.lastGunT >= v.gapS) {
            this.lastGunT = t;
            this.play(fireSound(v, rand, charge, this.shotN++), { key: 'fire' });
            const d = DUCK.fire(v.weight);
            this.duck.trigger(d.depthDb, d.holdS, t);
          }
          break;
        }
        case 'hit': {
          const tg = targetOf(sim, e.target);
          const s = e.crit ? critSound(e.damage, rand) : tg?.kind === 'boss' ? bossHitSound(e.damage, rand) : hitSound(e.damage, rand);
          this.play(s, { key: e.crit ? 'crit' : 'hit', pos: e.pos, feedback: true });
          break;
        }
        case 'kill': {
          const k = kindOf(sim, e.target);
          this.play(killSound(k, rand), { key: `kill:${k}`, pos: e.pos, feedback: true });
          if (e.crit && k !== 'dummy') this.play(headshotSound(rand), { key: 'headshot' });
          this.killTimes.push(t);
          break;
        }
        case 'blocked':
        case 'plateBreak':
          this.play(blockedSound(rand), { key: e.t, pos: e.pos, feedback: true });
          break;
        case 'bounce': {
          // Bounces close together climb: a run of ricochets rises in pitch.
          this.bounceRun = t - this.bounceRun.t < 0.35 ? { n: this.bounceRun.n + 1, t } : { n: 0, t };
          this.play(bounceSound(this.bounceRun.n, rand), { key: 'bounce', pos: e.pos });
          break;
        }
        case 'effect': {
          const s = effectSound(e.kind, e.radius, rand);
          if (s) this.play(s, { key: `effect:${e.kind}`, pos: e.pos });
          if (e.kind === 'explode' || (e.kind as string) === 'corpseExplode') this.duckFor(DUCK.explosion, e.pos);
          break;
        }
        case 'reload':
          this.play(reloadSound(e.s, this.voiceOf(sim.recipe)), { key: 'reload', vary: false });
          break;
        case 'empty':
          this.play(playerSound('empty', 0, rand), { key: 'empty' });
          break;
        case 'playerHurt':
          this.play(playerSound(e.absorbed ? 'shieldBreak' : 'hurt', 0, rand), { key: 'hurt' });
          this.duck.trigger(DUCK.hurt.depthDb, DUCK.hurt.holdS, t);
          if (!e.absorbed) this.pips = e.pips;
          break;
        case 'enemyFire': {
          const k = kindOf(sim, e.target);
          const s = enemySound(k, 'fire', rand);
          if (s) this.play(s, { key: `enemyFire:${k}`, pos: e.pos });
          break;
        }
        case 'enemySpawn': {
          const k = e.kind as EnemyKindName;
          if (k === 'boss') break; // the boss intro (frame) carries its arrival
          const s = enemySound(k, 'spawn', rand);
          if (s) this.play(s, { key: `spawn:${k}`, pos: e.pos });
          const bark = enemySound(k, 'alert', rand);
          if (bark && k !== 'swarm' && k !== 'splitling' && t - this.lastAlertT >= ALERT_GAP_S) {
            this.lastAlertT = t;
            this.counters.alerts++;
            this.play(bark, { key: 'alert', pos: e.pos, at: t + 0.35 });
          }
          break;
        }
        case 'enemyWindup': {
          const k = e.kind as EnemyKindName;
          const s = enemySound(k, 'windup', rand);
          const tg = targetOf(sim, e.target);
          if (s) this.play(s, { key: `windup:${k}`, ...(tg ? { pos: tg.pos } : {}) });
          break;
        }
        case 'bossSummon':
          this.play(roomSound('bossSummon', rand), { key: 'bossSummon' });
          break;
        case 'bossPhase':
          this.bossPhase = e.phase;
          this.play(bossPhaseSound(e.phase), { key: 'bossPhase' });
          this.duck.trigger(DUCK.bossRoar.depthDb, DUCK.bossRoar.holdS, t);
          break;
        default:
          if (ev.t === 'pickup' && typeof ev.kind === 'string') this.pickup(ev.kind, ev.pos);
          else if (ev.t === 'revive') this.play(uiSound('levelUp', rand), { key: 'revive' });
          else if (ev.t === 'companion' && typeof ev.kind === 'string') {
            const s = effectSound('summonDrone', 0, rand);
            if (s) this.play(s, { key: 'companion', ...(ev.pos ? { pos: ev.pos } : {}) });
          }
          break;
      }
      this.applyDuck(0.03);
    } catch {
      // A failed sound is not worth a broken frame.
    }
  }

  /** One of the room's notices from the last step (worldOf(sim).feed). */
  onFeed(f: FeedItem): void {
    const ctx = this.live();
    if (!ctx) return;
    try {
      switch (f.t) {
        case 'blast': {
          const barrel = (f.value ?? 0) >= BARREL_RADIUS;
          this.play(roomSound(barrel ? 'barrelBlast' : 'bombBlast', rand), { key: 'blast', pos: f.pos });
          this.duckFor(DUCK.explosion, f.pos);
          break;
        }
        case 'split': this.play(roomSound('split', rand), { key: 'split', pos: f.pos }); break;
        case 'heal': this.play(roomSound('healBeam', rand), { key: 'healBeam', pos: f.pos }); break;
        case 'hazard': this.play(roomSound(f.kind === 'lava' ? 'lava' : 'spikes', rand), { key: 'hazard' }); break;
        case 'pickup': this.pickup(f.kind ?? 'pip', f.pos); break;
        default: break; // phase: the bossPhase event plays it
      }
      this.applyDuck(0.03);
    } catch {
      // ignore
    }
  }

  /** The kill chain reached `n`: a short sting only on real milestones (every COMBO_EVERY kills). */
  comboMilestone(n: number): void {
    if (this.live() && n >= COMBO_EVERY && n % COMBO_EVERY === 0) this.play(comboSound(n), { key: 'combo' });
  }

  /** A chain of `n` kills close together: a short sting only at 3, 5, 8 and 12 (not every kill). */
  multiKill(n: number): void {
    if (this.live() && MULTI_KILL_STINGS.has(Math.floor(n))) this.play(multiKillSound(n), { key: 'multi', vary: false });
  }

  /** The kill chain ran out after `chain` kills. */
  comboBreak(chain: number): void {
    if (this.live()) this.play(comboBreakSound(chain), { key: 'comboBreak' });
  }

  /** An airdrop strike started falling; it lands in `fallS` seconds. */
  airdropFall(fallS: number): void {
    if (this.live()) this.play(airdropWhistle(fallS), { key: 'airdropFall', vary: false });
  }

  /** An airdrop strike landed. */
  airdropLand(): void {
    if (this.live()) this.play(airdropImpact(rand), { key: 'airdropLand' });
  }

  /** A phasing shot slipped into a solid. */
  phaseThrough(): void {
    if (this.live()) this.play(phaseShimmer(rand), { key: 'phase' });
  }

  /** The room's modifier banner came up. */
  banner(): void {
    if (this.live()) this.play(roomSound('banner', rand), { key: 'banner' });
  }

  /** The player's movement events from one step. */
  onMove(events: readonly MoveEvent[]): void {
    const ctx = this.live();
    if (events.length === 0 || !ctx) return;
    try {
      for (const e of events) {
        switch (e.t) {
          case 'step': this.play(stepSound(this.surface, e.speed01, rand), { key: 'step' }); break;
          case 'jump': this.play(playerSound('jump', 0, rand), { key: 'jump' }); break;
          case 'land': if (e.impact > 2) this.play(playerSound('land', e.impact / 14, rand), { key: 'land' }); break;
          case 'dash': this.play(playerSound('dash', 0, rand), { key: 'dash' }); break;
          case 'slide': {
            const s01 = (e.speed - PLAYER.slideMinSpeed) / Math.max(1e-6, PLAYER.maxSpeed - PLAYER.slideMinSpeed);
            this.play(playerSound('slide', s01, rand), { key: 'slide' });
            this.setSlide(s01, ctx.currentTime + 1.5);
            break;
          }
          case 'slideEnd': this.setSlide(0, 0); break;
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
      this.listen(f);
      // Full charge: one ping as it gets there.
      if (fighting && f.charge01 >= 0.999 && this.lastCharge < 0.999) this.play(chargeFullPing(this.voiceOf(f.sim.recipe)), { key: 'chargeFull' });
      this.lastCharge = f.charge01;
      this.setWind(fighting ? f.speed ?? 0 : 0);
      this.pollPhase(f, dt);
      this.pollEnemies(f.sim, fighting);
      this.pollSticky(f.sim);
      this.pollPips(f.sim.player.pips, fighting, dt);
      const v = this.voiceOf(f.sim.recipe);
      const humOn = fighting && v.kind === 'beam' && t - this.lastFireT < BEAM_HOLD_S;
      if (humOn !== this.humOn) {
        this.humOn = humOn;
        this.play(humOn ? beamStart(v) : beamStop(v), { key: humOn ? 'beamStart' : 'beamStop' });
        if (humOn) { const d = DUCK.fire(v.weight); this.duck.trigger(d.depthDb, 0.3, t); }
      }
      if (humOn) { const d = DUCK.fire(v.weight); this.duck.trigger(d.depthDb * 0.8, 0.2, t); }
      this.setHum(v, humOn);
      this.setWhine(v, fighting ? f.charge01 : 0);
      this.setWhirr(fighting ? homingCount(f.sim) : 0);
      this.setServos(f.sim, fighting);
      if (this.slide && t > this.slide.untilT) this.setSlide(0, 0);
      this.ambience(f, dt);
      this.music(f);
      this.applyDuck(0.03);
      if (this.lowHealth) this.lowHealth.frequency.setTargetAtTime(lowHealthCutoff(f.sim.player.pips, fighting), t, 0.25);
      this.reap(t);
    } catch {
      // ignore
    }
  }

  /** Counters for the debug panel (window.__tagAudio.debug()). */
  debug(): Record<string, unknown> {
    const ctx = this.ctx;
    const now = ctx?.currentTime ?? 0;
    return {
      state: ctx?.state ?? 'none',
      voices: this.voices.size,
      layers: this.limiter.active(now),
      hrtf: this.hrtfLive,
      started: this.counters.started,
      nodes: this.counters.nodes,
      musicNotes: this.counters.musicNotes,
      resumes: this.counters.resumes,
      alerts: this.counters.alerts,
      byCat: { ...this.byCat },
      limiter: { ...this.limiter.stats },
      music: { ...this.conductor.cur, bars: this.conductor.bars, bpm: Math.round(this.conductor.bpm()) },
      duckDb: Number(this.duck.gainDbAt(now).toFixed(1)),
      theme: this.theme,
      acoustic: this.acoustic,
      loops: { beam: this.humOn, whine: !!this.whine, wind: !!this.wind, slide: !!this.slide, whirr: !!this.whirr, servos: this.servos.filter((s) => s.kind).length, ambience: this.amb?.theme ?? null },
      settings: { ...this.settingsV },
    };
  }

  // ---------------------------------------------------------------- graph

  private build(): void {
    const w = typeof window === 'undefined' ? undefined : window;
    const Ctor = w?.AudioContext ?? (w as unknown as { webkitAudioContext?: typeof AudioContext } | undefined)?.webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    // Master chain.
    const master = ctx.createGain();
    const headroom = ctx.createGain();
    headroom.gain.value = dbToGain(MASTER.headroomDb);
    const lim = ctx.createDynamicsCompressor();
    setComp(lim, MASTER.limiter);
    const post = ctx.createGain();
    post.gain.value = MASTER.postTrim;
    const clip = ctx.createWaveShaper();
    // The curve spans ±2 (a 0.5 pre-gain maps ±2 onto the shaper's ±1 input): soft above 60% of the ceiling, never past it.
    const pre = ctx.createGain();
    pre.gain.value = 0.5;
    const N = 4096;
    const curve = new Float32Array(N);
    for (let i = 0; i < N; i++) curve[i] = softClip(((i / (N - 1)) * 2 - 1) * 2, MASTER.ceiling);
    clip.curve = curve;
    clip.oversample = 'none';
    master.connect(headroom); headroom.connect(lim); lim.connect(post); post.connect(pre); pre.connect(clip); clip.connect(ctx.destination);
    // Sums, low-health filter, reverb.
    const worldSum = ctx.createGain();
    const lowHealth = ctx.createBiquadFilter();
    lowHealth.type = 'lowpass';
    lowHealth.frequency.value = MASTER.lowHealthOpenHz;
    lowHealth.Q.value = 0;
    worldSum.connect(lowHealth); lowHealth.connect(master);
    const drySum = ctx.createGain();
    drySum.connect(master);
    const reverbSend = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.normalize = false;
    const reverbWet = ctx.createGain();
    reverbSend.connect(convolver); convolver.connect(reverbWet); reverbWet.connect(worldSum);
    // Buses.
    for (const b of BUSES) {
      const spec = BUS_SPECS[b];
      const input = ctx.createGain();
      input.gain.value = busTrim(b);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = Math.max(10, spec.hpHz); hp.Q.value = 0;
      const bell = ctx.createBiquadFilter();
      bell.type = 'peaking'; bell.frequency.value = spec.bell[0]; bell.gain.value = spec.bell[1]; bell.Q.value = spec.bell[2];
      const air = ctx.createBiquadFilter();
      air.type = 'highshelf'; air.frequency.value = 6000; air.gain.value = spec.airDb;
      const comp = ctx.createDynamicsCompressor();
      setComp(comp, spec.comp);
      const fader = ctx.createGain();
      input.connect(hp); hp.connect(bell); bell.connect(air); air.connect(comp); comp.connect(fader);
      let out: AudioNode = fader;
      let duck: GainNode | null = null;
      if (spec.ducked) { duck = ctx.createGain(); fader.connect(duck); out = duck; }
      out.connect(spec.world ? worldSum : drySum);
      if (spec.reverb > 0) {
        const send = ctx.createGain();
        send.gain.value = spec.reverb;
        out.connect(send); send.connect(reverbSend);
      }
      this.buses.set(b, { input, fader, duck, comp });
    }
    // Music stems into the music bus.
    for (const s of STEMS) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.buses.get('music')!.input);
      this.stems.set(s, g);
    }
    // Round-robin noise: four different one-second buffers.
    this.noise = [0, 1, 2, 3].map(() => {
      const len = Math.floor(ctx.sampleRate);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    });
    this.ctx = ctx;
    this.master = master;
    this.lowHealth = lowHealth;
    this.convolver = convolver;
    this.reverbWet = reverbWet;
    this.applySettings();
    this.setAcoustic('range');
    ctx.onstatechange = () => {
      if (ctx.state === 'running') this.nextStepT = ctx.currentTime + 0.05;
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
      });
    }
  }

  private applySettings(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const s = this.settingsV;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(s.muted ? 0 : sliderGain(s.master), t, 0.02);
    for (const [b, n] of this.buses) n.fader.gain.setTargetAtTime(busGain(b, s), t, 0.02);
  }

  /** Swaps the room reverb (generated impulses are cached per acoustic). */
  private setAcoustic(a: Acoustic): void {
    const ctx = this.ctx;
    if (!ctx || !this.convolver || !this.reverbWet || a === this.acoustic) return;
    let buf = this.irCache.get(a);
    if (!buf) {
      const [l, r] = impulse(a, ctx.sampleRate);
      buf = ctx.createBuffer(2, l.length, ctx.sampleRate);
      buf.getChannelData(0).set(l);
      buf.getChannelData(1).set(r);
      this.irCache.set(a, buf);
    }
    // Dip the wet return while the buffer swaps, so the change never clicks.
    const t = ctx.currentTime;
    const wet = ACOUSTICS[a].wet;
    this.reverbWet.gain.cancelScheduledValues(t);
    this.reverbWet.gain.setValueAtTime(0, t);
    this.convolver.buffer = buf;
    this.reverbWet.gain.setTargetAtTime(wet, t + 0.02, 0.1);
    this.acoustic = a;
  }

  private applyDuck(tc: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const g = dbToGain(this.duck.gainDbAt(t));
    for (const b of ['music', 'ambience'] as const) this.buses.get(b)?.duck?.gain.setTargetAtTime(g, t, tc);
  }

  /** Ducks for a blast, scaled by how close it is. */
  private duckFor(d: { depthDb: number; holdS: number }, pos: Vec3 | undefined): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const near = pos ? spatial(this.ear, this.fwd, pos).gain : 1;
    if (near > 0.15) this.duck.trigger(d.depthDb * Math.min(1, near * 1.5), d.holdS, ctx.currentTime);
  }

  // ---------------------------------------------------------------- listener and room

  private listen(f: AudioFrame): void {
    const p = f.sim.player;
    this.ear = [p.pos[0], p.pos[1] + EAR_Y, p.pos[2]];
    const a = p.aim;
    if (Math.hypot(a[0], a[2]) > 1e-3) this.fwd = [a[0], 0, a[2]];
    this.solids = f.sim.cfg?.solids ?? [];
    const boss = f.room > 0 && isBossRoom(f.room);
    const theme = roomTheme(f.room, boss).name;
    if (theme !== this.theme) {
      this.theme = theme;
      this.surface = surfaceOf(theme);
    }
    this.setAcoustic(acousticOf(theme));
  }

  // ---------------------------------------------------------------- polling

  private pollPhase(f: AudioFrame, dt: number): void {
    const prev = this.phase;
    const now = f.phase;
    if (now !== prev) {
      this.phase = now;
      // A room cleared: the fight gives way to the PICK A CHANGE screen.
      if (now === 'between' && prev === 'fighting') {
        this.stingAtBeat(uiSound('clear', rand), 'clear');
        this.conductor.rest(2); // two bars of nothing, then a quiet pad
      } else if (now === 'dead') {
        this.play(uiSound('death', rand), { key: 'death' });
      } else if (now === 'fighting' && (prev === 'building' || prev === 'typing')) {
        this.play(gunBuiltSound(this.voiceOf(f.sim.recipe).power), { key: 'ready' });
      } else if (now === 'playing' && prev === 'building') {
        this.play(gunBuiltSound(this.voiceOf(f.sim.recipe).power), { key: 'ready' });
      }
      if (now === 'building') { this.buildT = 0; this.buildN = 0; }
    }
    if (now === 'building' && this.buildN < BUILD_NOTES) {
      this.buildT -= dt;
      if (this.buildT <= 0) {
        this.buildT += BUILD_NOTE_S;
        this.play(uiSound('buildNote', rand, this.buildN++), { key: 'build', vary: false });
      }
    }
  }

  private pollEnemies(sim: Sim, fighting: boolean): void {
    if (sim !== this.sim) {
      this.sim = sim;
      this.enemies.clear();
      this.bossSeen = false;
      this.bossPhase = 1;
    }
    const alive = new Set<number>();
    let boss = false;
    for (const tg of sim.targets) {
      if (!tg.alive || tg.kind === 'dummy') continue;
      alive.add(tg.id);
      if (tg.kind === 'boss') boss = true;
      const ai = tg.ai;
      let seen = this.enemies.get(tg.id);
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
    // The boss arrives: an intro, two bars of musical silence, then its theme.
    if (boss && !this.bossSeen && fighting) {
      this.bossSeen = true;
      const ctx = this.ctx!;
      this.play(bossIntroSound(), { key: 'bossIntro' });
      this.duck.trigger(DUCK.bossRoar.depthDb, 1.6, ctx.currentTime);
      this.bossIntroUntil = ctx.currentTime + 2;
      this.conductor.rest(2);
    }
  }

  private cue(tg: Target, cue: 'windup' | 'stomp'): void {
    const s = enemySound(realKind(tg), cue, rand);
    if (s) this.play(s, { key: `${cue}:${tg.kind}`, pos: tg.pos });
  }

  /** Sticky shots: a click as each lands, a double beep just before its fuse runs out. */
  private pollSticky(sim: Sim): void {
    for (const sh of sim.shots) {
      if (!sh.stuck || sh.dead) continue;
      if (!this.stuck.has(sh.id)) { this.stuck.add(sh.id); this.play(roomSound('stick', rand), { key: 'stick', pos: sh.pos }); }
      if (sh.recipe.projectile.lifeS - sh.age <= MINE_BEEP_S && !this.beeped.has(sh.id)) {
        this.beeped.add(sh.id);
        this.play(roomSound('mineBeep', rand), { key: 'mineBeep', pos: sh.pos, feedback: true });
      }
    }
    if (++this.pruneN >= 60 && (this.stuck.size > 0 || this.beeped.size > 0)) {
      this.pruneN = 0;
      for (const id of this.stuck) if (!sim.shots.some((x) => x.id === id)) { this.stuck.delete(id); this.beeped.delete(id); }
    }
  }

  private pollPips(pips: number, fighting: boolean, dt: number): void {
    if (this.pips >= 0 && pips > this.pips) this.play(playerSound('heal', 0, rand), { key: 'heal' });
    this.pips = pips;
    const period = fighting ? heartbeatPeriod(pips) : 0;
    if (period <= 0) { this.heartT = 0; return; }
    this.heartT -= dt;
    if (this.heartT <= 0) {
      this.heartT = period;
      this.play(playerSound('heartbeat', pips === 1 ? 1 : 0.5, rand), { key: 'heart', vary: false });
    }
  }

  // ---------------------------------------------------------------- loops

  private setHum(v: GunVoice, on: boolean): void {
    const ctx = this.ctx!;
    const h = beamHum(v);
    const key = `${h.f}|${h.wave}`;
    if (!this.hum && !on) return;
    if (!this.hum || this.hum.key !== key) {
      if (this.hum) { const o = this.hum; fadeStop(ctx, o.gain, [o.a, o.b, o.lfo]); this.hum = null; }
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      a.type = h.wave; b.type = h.wave;
      a.frequency.value = h.f;
      b.frequency.value = h.f * 2;
      b.detune.value = h.detune;
      lfo.frequency.value = h.lfoHz;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = h.filterHz * h.lfoDepth;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = h.filterHz;
      filter.Q.value = 4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      a.connect(filter); b.connect(filter); lfo.connect(lfoGain); lfoGain.connect(filter.frequency); filter.connect(gain);
      gain.connect(this.buses.get('weapons')!.input);
      a.start(); b.start(); lfo.start();
      this.counters.nodes += 7;
      this.hum = { a, b, lfo, filter, gain, key };
    }
    const t = ctx.currentTime;
    this.hum.gain.gain.setTargetAtTime(on ? h.vol : 0, t, on ? 0.02 : 0.05);
  }

  private setWhine(v: GunVoice, c01: number): void {
    const ctx = this.ctx!;
    if (!this.whine && c01 <= 0) return;
    if (!this.whine) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const shim = ctx.createOscillator();
      shim.type = 'sine';
      const shimGain = ctx.createGain();
      shimGain.gain.value = 0;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain); shim.connect(shimGain); shimGain.connect(gain);
      gain.connect(this.buses.get('weapons')!.input);
      osc.start(); shim.start();
      this.counters.nodes += 4;
      this.whine = { osc, shim, shimGain, gain };
    }
    const w = chargeWhine(v, c01);
    const t = ctx.currentTime;
    this.whine.osc.frequency.setTargetAtTime(w.f, t, 0.03);
    this.whine.shim.frequency.setTargetAtTime(w.f * 2.01, t, 0.03);
    this.whine.shimGain.gain.setTargetAtTime(0.6 * w.shimmer, t, 0.05);
    this.whine.gain.gain.setTargetAtTime(c01 > 0 ? w.vol : 0, t, c01 > 0 ? 0.03 : 0.02);
  }

  /** A looping noise through a filter into a bus; returns its nodes (gain starts at 0). */
  private noiseLoop(bus: Bus, type: BiquadFilterType, f: number, q: number): Loop & { filter: BiquadFilterNode; src: AudioBufferSourceNode } {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.nextNoise();
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = f;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(this.buses.get(bus)!.input);
    src.start(0, Math.random() * 0.9);
    this.counters.nodes += 3;
    return { gain, filter, src, stop: (t) => { try { src.stop(t); } catch { /* already stopped */ } } };
  }

  /** The wind loop: louder and brighter with speed (sounds.ts windParams). */
  private setWind(speed: number): void {
    const ctx = this.ctx!;
    const w = windParams(speed);
    if (!this.wind && w.vol <= 0) return;
    if (!this.wind) this.wind = this.noiseLoop('player', 'bandpass', w.filterHz, w.q);
    const t = ctx.currentTime;
    this.wind.gain.gain.setTargetAtTime(w.vol, t, 0.12);
    this.wind.filter.frequency.setTargetAtTime(w.filterHz, t, 0.12);
    this.wind.filter.Q.setTargetAtTime(w.q, t, 0.12);
  }

  /** The slide's scrape loop: on while sliding (`s01` its speed), off at 0. */
  private setSlide(s01: number, untilT: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    if (s01 <= 0) {
      if (this.slide) { const sl = this.slide; sl.gain.gain.setTargetAtTime(0, t, 0.06); sl.stop(t + 0.5); this.slide = null; }
      return;
    }
    const p = slideScrape(s01, this.surface);
    if (!this.slide) this.slide = { ...this.noiseLoop('player', 'bandpass', p.filterHz, p.q), untilT };
    this.slide.untilT = untilT;
    this.slide.gain.gain.setTargetAtTime(p.vol, t, 0.04);
    this.slide.filter.frequency.setTargetAtTime(p.filterHz, t, 0.08);
  }

  /** Homing shots in the air: a soft wobbling whirr, fuller with more of them. */
  private setWhirr(count: number): void {
    const ctx = this.ctx!;
    const w = homingWhirr(count);
    if (!this.whirr && w.vol <= 0) return;
    if (!this.whirr) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const lfo = ctx.createOscillator();
      lfo.frequency.value = w.lfoHz || 7;
      const depth = ctx.createGain();
      depth.gain.value = 40;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      lfo.connect(depth); depth.connect(osc.frequency); osc.connect(gain); gain.connect(this.buses.get('weapons')!.input);
      osc.start(); lfo.start();
      this.counters.nodes += 4;
      this.whirr = { osc, gain };
    }
    const t = ctx.currentTime;
    this.whirr.osc.frequency.setTargetAtTime(w.f, t, 0.1);
    this.whirr.gain.gain.setTargetAtTime(w.vol, t, 0.08);
  }

  /** The nearest few enemies hum their kind's servo voice, placed and faded by distance. */
  private setServos(sim: Sim, fighting: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const near: { tg: Target; d: number }[] = [];
    if (fighting) {
      for (const tg of sim.targets) {
        if (!tg.alive || tg.kind === 'dummy') continue;
        near.push({ tg, d: Math.hypot(tg.pos[0] - this.ear[0], tg.pos[2] - this.ear[2]) });
      }
      near.sort((a, b) => a.d - b.d);
    }
    if (near.length === 0 && this.servos.every((s) => !s.kind)) return;
    while (this.servos.length < SERVO_SLOTS) {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
      osc.connect(filter); filter.connect(gain); gain.connect(pan); pan.connect(this.buses.get('enemies')!.input);
      osc.start(); lfo.start();
      this.counters.nodes += 6;
      this.servos.push({ osc, lfo, lfoGain, filter, gain, pan, kind: null });
    }
    for (let i = 0; i < this.servos.length; i++) {
      const slot = this.servos[i]!;
      const n = near[i];
      const id = n ? enemyIdentity(realKind(n.tg)) : null;
      if (!n || !id) {
        slot.gain.gain.setTargetAtTime(0, t, 0.1);
        slot.kind = null;
        continue;
      }
      const k = realKind(n.tg);
      if (slot.kind !== k) {
        slot.osc.type = id.wave;
        slot.kind = k;
      }
      const sp = spatial(this.ear, this.fwd, n.tg.pos, segmentBlocked(this.ear, n.tg.pos, this.solids));
      slot.osc.frequency.setTargetAtTime(id.f, t, 0.05);
      slot.lfo.frequency.setTargetAtTime(id.lfoHz, t, 0.1);
      slot.lfoGain.gain.setTargetAtTime(id.f * id.lfoDepth, t, 0.1);
      slot.filter.frequency.setTargetAtTime(Math.min(id.filterHz, sp.lpHz), t, 0.05);
      slot.gain.gain.setTargetAtTime(n.d <= SERVO_RANGE_M ? id.vol * SERVO_GAIN * sp.gain : 0, t, 0.15);
      slot.pan.pan.setTargetAtTime(sp.pan, t, 0.05);
    }
  }

  /** The room's bed and one-shots; crossfades on a theme change. */
  private ambience(f: AudioFrame, dt: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    if (!this.amb || this.amb.theme !== this.theme) {
      if (this.amb) { const old = this.amb; old.level.gain.setTargetAtTime(0, t, 0.5); for (const l of old.loops) l.stop(t + 3); }
      const spec = ambienceSpec(this.theme);
      const level = ctx.createGain();
      level.gain.value = 0;
      level.connect(this.buses.get('ambience')!.input);
      const loops: Loop[] = [];
      const tone = this.noiseLoop('ambience', spec.tone.filter, spec.tone.f, spec.tone.q);
      tone.gain.disconnect(); tone.gain.connect(level); tone.gain.gain.value = spec.tone.vol;
      loops.push(tone);
      if (spec.hum) {
        const o = ctx.createOscillator();
        o.type = spec.hum.wave;
        o.frequency.value = spec.hum.f;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = spec.hum.lp;
        const g = ctx.createGain();
        g.gain.value = spec.hum.vol;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = spec.hum.lfoHz;
        const lg = ctx.createGain();
        lg.gain.value = spec.hum.vol * 0.4;
        lfo.connect(lg); lg.connect(g.gain);
        o.connect(lp); lp.connect(g); g.connect(level);
        o.start(); lfo.start();
        this.counters.nodes += 5;
        loops.push({ gain: g, stop: (s) => { o.stop(s); lfo.stop(s); } });
      }
      if (spec.wind) {
        const wl = this.noiseLoop('ambience', 'bandpass', spec.wind.f, spec.wind.q);
        wl.gain.disconnect(); wl.gain.connect(level); wl.gain.gain.value = spec.wind.vol;
        // Gusts: a slow wobble on the band and the level.
        const lfo = ctx.createOscillator();
        lfo.frequency.value = spec.wind.lfoHz;
        const lf = ctx.createGain();
        lf.gain.value = spec.wind.f * spec.wind.depth;
        const lv = ctx.createGain();
        lv.gain.value = spec.wind.vol * spec.wind.depth;
        lfo.connect(lf); lf.connect(wl.filter.frequency); lfo.connect(lv); lv.connect(wl.gain.gain);
        lfo.start();
        this.counters.nodes += 3;
        loops.push({ gain: wl.gain, stop: (s) => { wl.stop(s); lfo.stop(s); } });
      }
      this.amb = { theme: this.theme, spec, loops, level };
    }
    const intro = t < this.bossIntroUntil;
    this.amb.level.gain.setTargetAtTime(ambienceLevel(f.phase, intro), t, intro ? 0.15 : 0.8);
    // One-shots: drips, creaks, lava bubbling near lava tiles.
    this.oneShotT += dt;
    if (this.oneShotT < 0.1) return;
    const step = this.oneShotT;
    this.oneShotT = 0;
    const around = (): Vec3 => {
      const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 14;
      return [this.ear[0] + Math.cos(a) * r, 2 + Math.random() * 3, this.ear[2] + Math.sin(a) * r];
    };
    if (Math.random() < this.amb.spec.drips * step) this.play(dripSound(rand), { key: 'drip', pos: around() });
    if (Math.random() < this.amb.spec.creaks * step) this.play(creakSound(rand), { key: 'creak', pos: around() });
    const lava = nearestLava(f.sim, this.ear);
    if (lava && Math.random() < lavaBubbleRate(lava.d) * step) this.play(roomSound('lavaBubble', rand), { key: 'lavaBubble', pos: lava.pos });
  }

  // ---------------------------------------------------------------- music

  private music(f: AudioFrame): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const boss = this.bossSeen && f.sim.targets.some((x) => x.alive && x.kind === 'boss');
    let mode: MusicMode;
    // Real quiet off the fight: a soft pad while typing, building, between rooms and paused.
    switch (f.phase) {
      case 'fighting': mode = boss ? 'boss' : 'combat'; break;
      case 'dead': mode = 'silent'; break;
      case 'typing': case 'building': case 'paused': mode = 'hush'; break;
      default: mode = 'calm';
    }
    this.killTimes = this.killTimes.filter((k) => now - k < 4);
    const combo = f.combo ?? this.killTimes.length * 2;
    const intensity = mode === 'calm' || mode === 'hush' ? 0.12 : fightIntensity({ room: f.room, enemies: f.enemies, combo, pips: f.sim.player.pips, boss });
    this.conductor.request({ mode, act: actOf(f.room), intensity, phase: this.bossPhase });
    if (this.nextStepT < now - 0.25) this.nextStepT = now + 0.05; // after a stall or a hidden tab
    let guard = 0;
    while (this.nextStepT < now + LOOKAHEAD_S && guard++ < 32) {
      const r = this.conductor.next();
      const at = this.nextStepT;
      if (r.barLine) {
        // Stem levels change only on the bar line, scheduled exactly there.
        const lv = stemLevels(r.target.mode, r.target.intensity);
        for (const s of STEMS) this.stems.get(s)?.gain.setTargetAtTime(lv[s], at, 0.05);
      }
      const lv = stemLevels(r.target.mode, r.target.intensity);
      for (const n of r.notes) {
        const stem = stemOf(n.voice);
        if (lv[stem] <= 0) continue;
        this.playMusic(noteSound(n, r.stepS, this.conductor.palette(), r.target.intensity), at, stem);
      }
      this.nextStepT += r.stepS;
    }
  }

  /** A stinger on the next beat (if one is near), else now. */
  private stingAtBeat(s: Sound, key: string): void {
    const ctx = this.ctx!;
    const beatS = 60 / this.conductor.bpm();
    const toBeat = this.conductor.toBeat() * (beatS / 4);
    const at = this.nextStepT - ctx.currentTime + toBeat < 0.3 ? Math.max(ctx.currentTime, this.nextStepT + toBeat) : ctx.currentTime;
    this.play(s, { key, at, vary: false });
  }

  private playMusic(s: Sound, at: number, stem: Stem): void {
    const ctx = this.ctx!;
    const out = this.stems.get(stem);
    if (!out) return;
    const v = ctx.createGain();
    v.gain.value = 1;
    v.connect(out);
    this.counters.musicNotes++;
    this.counters.nodes++;
    for (const l of s.layers) this.layer(l, at + l.at, v);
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
      this.shotN = 0;
    }
    return this.voice;
  }

  private nextNoise(): AudioBuffer {
    const b = this.noise[this.noiseN % this.noise.length]!;
    this.noiseN++;
    return b;
  }

  /** Plays `s` (if the voice limiter lets it), varied per repeat, placed in the room when `pos` is given. */
  private play(s0: Sound, o: PlayOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const key = o.key ?? s0.cat;
    let gain = 1;
    let pan = 0;
    let lpHz = 0;
    let local: [number, number, number] | null = null;
    if (o.pos) {
      const sp = spatial(this.ear, this.fwd, o.pos, segmentBlocked(this.ear, o.pos, this.solids));
      if (o.feedback) {
        // Feedback stays readable at any range: panned toward its source, barely faded.
        gain = 0.75 + 0.25 * Math.min(1, sp.gain * 2);
        pan = sp.pan * 0.6;
      } else {
        if (sp.gain < 0.02) return;
        gain = sp.gain;
        pan = sp.pan;
        lpHz = sp.lpHz < 18000 ? sp.lpHz : 0;
        local = sp.local;
      }
    }
    if (!this.limiter.admit(s0, now, key)) return;
    const id = this.limiter.lastId;
    for (const sid of this.limiter.takeStolen()) this.release(sid);
    const n = this.repeats.get(key) ?? 0;
    this.repeats.set(key, n + 1);
    const s = o.vary === false ? s0 : vary(s0, n, rand);
    const at = Math.max(now, o.at ?? now);
    const bus = this.buses.get(busOf(s.cat));
    if (!bus) return;
    const vg = ctx.createGain();
    vg.gain.value = gain;
    let head: AudioNode = vg;
    let hrtf = false;
    if (lpHz > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lpHz;
      lp.Q.value = 0;
      head.connect(lp);
      head = lp;
      this.counters.nodes++;
    }
    if (local && this.hrtfLive < MAX_HRTF && (s.priority >= 2 || s.cat === 'enemy')) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'linear';
      p.rolloffFactor = 0; // distance is ours (mix.ts spatial)
      const d = Math.max(1e-3, Math.hypot(...local));
      p.positionX.value = local[0] / d; p.positionY.value = local[1] / d; p.positionZ.value = local[2] / d;
      head.connect(p);
      head = p;
      hrtf = true;
      this.hrtfLive++;
      this.counters.nodes++;
    } else if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      head.connect(p);
      head = p;
      this.counters.nodes++;
    }
    head.connect(bus.input);
    const srcs: AudioScheduledSourceNode[] = [];
    let end = at;
    for (const l of s.layers) {
      const src = this.layer(l, at + l.at, vg);
      if (src) srcs.push(src);
      end = Math.max(end, at + l.at + l.dur + 0.03);
    }
    this.voices.set(id, { id, gain: vg, srcs, end, hrtf });
    this.counters.started++;
    this.byCat[s.cat] = (this.byCat[s.cat] ?? 0) + 1;
    this.counters.nodes++;
  }

  /** A stolen voice fades out in 15 ms and stops (no click). */
  private release(id: number): void {
    const v = this.voices.get(id);
    const ctx = this.ctx;
    if (!v || !ctx) return;
    const t = ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.linearRampToValueAtTime(0, t + 0.015);
    for (const s of v.srcs) { try { s.stop(t + 0.03); } catch { /* already stopped */ } }
    v.end = t + 0.03;
  }

  /** Forgets voices that have ended. */
  private reap(now: number): void {
    for (const [id, v] of this.voices) {
      if (v.end > now) continue;
      if (v.hrtf) this.hrtfLive = Math.max(0, this.hrtfLive - 1);
      try { v.gain.disconnect(); } catch { /* gone */ }
      this.voices.delete(id);
    }
  }

  /** One layer: an oscillator (optionally FM'd and low-passed) or filtered noise, with its envelope. Returns its source. */
  private layer(l: Layer, t: number, out: AudioNode): AudioScheduledSourceNode | null {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const attack = Math.min(l.attack ?? 0.003, l.dur * 0.5);
    const hold = Math.min(l.hold ?? 0, Math.max(0, l.dur - attack - 0.005));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(l.vol, t + attack);
    if (hold > 0) g.gain.setValueAtTime(l.vol, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
    g.connect(out);
    if (l.src === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = this.nextNoise();
      const filter = ctx.createBiquadFilter();
      filter.type = l.filter ?? 'lowpass';
      filter.Q.value = l.q ?? 1;
      filter.frequency.setValueAtTime(l.f0, t);
      if (l.f1 !== l.f0) filter.frequency.exponentialRampToValueAtTime(Math.max(20, l.f1), t + l.dur);
      src.connect(filter);
      filter.connect(g);
      src.start(t, Math.random() * 0.5);
      src.stop(t + l.dur + 0.02);
      this.counters.nodes += 3;
      return src;
    }
    const o = ctx.createOscillator();
    o.type = l.wave ?? 'sine';
    o.frequency.setValueAtTime(l.f0, t);
    if (l.f1 !== l.f0) o.frequency.exponentialRampToValueAtTime(l.f1, t + l.dur);
    if (l.detune) o.detune.value = l.detune;
    let last: AudioNode = o;
    if (l.lp) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = l.lp;
      lp.Q.value = 0;
      o.connect(lp);
      last = lp;
      this.counters.nodes++;
    }
    last.connect(g);
    if (l.fm) {
      const m = ctx.createOscillator();
      m.frequency.setValueAtTime(l.f0 * l.fm.ratio, t);
      if (l.f1 !== l.f0) m.frequency.exponentialRampToValueAtTime(l.f1 * l.fm.ratio, t + l.dur);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(l.fm.index * l.f0, t);
      if (l.f1 !== l.f0) mg.gain.exponentialRampToValueAtTime(Math.max(1e-3, l.fm.index * l.f1), t + l.dur);
      m.connect(mg);
      mg.connect(o.frequency);
      m.start(t);
      m.stop(t + l.dur + 0.02);
      this.counters.nodes += 2;
    }
    o.start(t);
    o.stop(t + l.dur + 0.02);
    this.counters.nodes += 2;
    return o;
  }
}

function setComp(c: DynamicsCompressorNode, p: { threshold: number; knee: number; ratio: number; attack: number; release: number }): void {
  c.threshold.value = p.threshold;
  c.knee.value = p.knee;
  c.ratio.value = p.ratio;
  c.attack.value = p.attack;
  c.release.value = p.release;
}

function fadeStop(ctx: AudioContext, gain: GainNode, srcs: AudioScheduledSourceNode[]): void {
  const t = ctx.currentTime;
  gain.gain.setTargetAtTime(0, t, 0.02);
  for (const s of srcs) { try { s.stop(t + 0.15); } catch { /* already stopped */ } }
}

/** An enemy's real kind (variant or base); barrels and range posts are dummies. */
function realKind(t: Target): EnemyKindName {
  if (t.kind === 'dummy') return 'dummy';
  return (t.variant && t.variant !== 'barrel' ? t.variant : t.kind) as EnemyKindName;
}

function targetOf(sim: Sim, id: number): Target | undefined {
  for (const tg of sim.targets) if (tg.id === id) return tg;
  return undefined;
}

/** The real kind of target `id`; barrels, range posts and unknown ids are dummies. */
function kindOf(sim: Sim, id: number): EnemyKindName {
  const tg = targetOf(sim, id);
  return tg ? realKind(tg) : 'dummy';
}

/** The player's homing shots in flight. */
function homingCount(sim: Sim): number {
  let n = 0;
  for (const sh of sim.shots) if (!sh.dead && !sh.hostile && sh.recipe.projectile.flight.includes('homing')) n++;
  return n;
}

/** The nearest lava tile's centre and distance (horizontal), if any. */
function nearestLava(sim: Sim, ear: Vec3): { pos: Vec3; d: number } | null {
  let best: { pos: Vec3; d: number } | null = null;
  let hz: readonly { kind: string; min: [number, number]; max: [number, number] }[] = [];
  try { hz = worldOf(sim).hazards; } catch { return null; }
  for (const h of hz) {
    if (h.kind !== 'lava') continue;
    const cx = Math.max(h.min[0], Math.min(h.max[0], ear[0]));
    const cz = Math.max(h.min[1], Math.min(h.max[1], ear[2]));
    const d = Math.hypot(cx - ear[0], cz - ear[2]);
    if (!best || d < best.d) best = { pos: [cx, 0.2, cz], d };
  }
  return best;
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
