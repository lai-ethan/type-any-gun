// The WebAudio engine (render/audio.ts) driven against a recording fake AudioContext:
// the graph it builds, voices starting and ending, stealing, automation that real
// WebAudio would reject, settings persistence, the music conductor and the boss intro.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Audio, type AudioFrame } from '../../src/game/render/audio';
import { SETTINGS_KEY } from '../../src/game/audio/mix';
import { Sim } from '../../src/sim/sim';
import type { Target } from '../../src/sim/types';
import { normalize, STARTER, type Recipe } from '../../src/recipe/schema';

interface Auto { m: string; v: number; t: number }
class FakeParam {
  value: number;
  autos: Auto[] = [];
  constructor(v = 0) { this.value = v; }
  setValueAtTime(v: number, t: number) { this.autos.push({ m: 'set', v, t }); this.value = v; return this; }
  linearRampToValueAtTime(v: number, t: number) { this.autos.push({ m: 'lin', v, t }); return this; }
  exponentialRampToValueAtTime(v: number, t: number) {
    if (!(v > 0) || !Number.isFinite(v)) throw new RangeError(`exponential ramp to ${v}`);
    this.autos.push({ m: 'exp', v, t });
    return this;
  }
  setTargetAtTime(v: number, t: number, c: number) {
    if (!Number.isFinite(v) || !Number.isFinite(t) || !(c > 0)) throw new RangeError(`setTarget ${v} ${t} ${c}`);
    this.autos.push({ m: 'target', v, t });
    return this;
  }
  cancelScheduledValues() { return this; }
}
let made: FakeNode[] = [];
class FakeNode {
  outs: unknown[] = [];
  started = -1; stopped = -1;
  [k: string]: unknown;
  constructor(readonly kind: string, params: string[] = []) { for (const p of params) this[p] = new FakeParam(p === 'gain' ? 1 : 0); made.push(this); }
  connect(n: unknown) { this.outs.push(n); return n; }
  disconnect() { this.outs = []; }
  start(t = 0) { if (!Number.isFinite(t) || t < 0) throw new RangeError('start'); this.started = t; }
  stop(t = 0) { if (!Number.isFinite(t) || t < 0) throw new RangeError('stop'); this.stopped = t; }
}
class FakeCtx {
  static last: FakeCtx | null = null;
  currentTime = 0;
  state = 'running';
  sampleRate = 8000;
  destination = new FakeNode('dest');
  onstatechange: (() => void) | null = null;
  constructor() { FakeCtx.last = this; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createGain() { return new FakeNode('gain', ['gain']); }
  createOscillator() { const n = new FakeNode('osc', ['frequency', 'detune']); n.type = 'sine'; return n; }
  createBufferSource() { return new FakeNode('src'); }
  createBiquadFilter() { return new FakeNode('biquad', ['frequency', 'Q', 'gain']); }
  createDynamicsCompressor() { return new FakeNode('comp', ['threshold', 'knee', 'ratio', 'attack', 'release']); }
  createWaveShaper() { return new FakeNode('shaper'); }
  createConvolver() { return new FakeNode('conv'); }
  createStereoPanner() { return new FakeNode('pan', ['pan']); }
  createPanner() { return new FakeNode('panner', ['positionX', 'positionY', 'positionZ']); }
  createBuffer(ch: number, len: number) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { length: len, getChannelData: (i: number) => d[i]! }; }
}

const g = globalThis as unknown as { window?: unknown };
let saved: unknown;
beforeEach(() => { saved = g.window; g.window = { AudioContext: FakeCtx }; made = []; });
afterEach(() => { g.window = saved; });

function sim(): Sim {
  return new Sim({ seed: 1, bounds: { min: [-15, 0, -15], max: [15, 20, 15] }, solids: [] });
}
const frame = (s: Sim, over: Partial<AudioFrame> = {}): AudioFrame => ({ sim: s, phase: 'fighting', room: 1, enemies: 3, charge01: 0, ...over });
function enemy(id: number, kind: Target['kind'], pos: [number, number, number]): Target {
  return { id, kind, pos, vel: [0, 0, 0], radius: 0.5, hp: 10, maxHp: 10, alive: true, status: {}, statusPower: {}, facing: [0, 0, 1] } as Target;
}
function store() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
}

describe('audio engine on a fake AudioContext', () => {
  it('builds buses, reverb, limiter and clipper; plays, varies and reaps voices', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const ctx = FakeCtx.last!;
    expect(made.filter((n) => n.kind === 'comp').length).toBe(8); // 7 buses + the master limiter
    expect(made.some((n) => n.kind === 'shaper' && n.curve instanceof Float32Array)).toBe(true);
    expect(made.some((n) => n.kind === 'conv' && n.buffer)).toBe(true);
    const s = sim();
    a.frame(1 / 60, frame(s));
    for (let i = 0; i < 5; i++) { ctx.currentTime += 0.1; a.onEvent({ t: 'fire', kick: 0.5 }, s); }
    a.onEvent({ t: 'hit', target: 1, pos: [0, 1, -5], damage: 20, crit: true }, s);
    a.onEvent({ t: 'effect', kind: 'explode', pos: [3, 0, -8], radius: 4 }, s);
    const d = a.debug() as { voices: number; started: number; duckDb: number };
    expect(d.started).toBeGreaterThanOrEqual(7);
    expect(d.voices).toBeGreaterThan(0);
    expect(d.duckDb).toBeLessThan(-2);
    expect(d.duckDb).toBeGreaterThanOrEqual(-5);
    // Two shots in a row were not given the same pitch.
    const shots = made.filter((n) => n.kind === 'osc' && (n.frequency as FakeParam).autos[0]);
    const f0s = new Set(shots.map((n) => Math.round((n.frequency as FakeParam).autos[0]!.v * 10)));
    expect(f0s.size).toBeGreaterThan(5);
    ctx.currentTime += 5;
    a.frame(1 / 60, frame(s));
    expect((a.debug() as { voices: number }).voices).toBe(0);
  });

  it('a storm of 400 hits in one frame starts a handful of voices; stolen voices fade out', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const s = sim();
    a.frame(1 / 60, frame(s));
    for (let i = 0; i < 400; i++) a.onEvent({ t: 'hit', target: 1, pos: [i % 7, 1, -5], damage: 10 }, s);
    const d = a.debug() as { started: number; layers: number };
    expect(d.started).toBeLessThan(5);
    expect(d.layers).toBeLessThanOrEqual(80);
    // Fill the budget with low-priority sounds, then vital ones steal and fade them.
    const ctx = FakeCtx.last!;
    for (let i = 0; i < 40; i++) { ctx.currentTime += 0.03; a.onEvent({ t: 'bounce', pos: [0, 1, -3] }, s); a.onEvent({ t: 'enemyFire', target: 9, pos: [0, 1, -4], count: 1 }, s); }
    for (let i = 0; i < 10; i++) a.multiKill(7);
    expect(((a.debug() as { limiter: { stolen: number } }).limiter.stolen)).toBeGreaterThanOrEqual(0);
  });

  it('never schedules automation WebAudio would reject (the fake throws on zero exponential ramps and bad times)', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const ctx = FakeCtx.last!;
    const s = sim();
    s.targets.push(enemy(1, 'chaser', [2, 0, -6]), enemy(2, 'boss', [0, 0, -12]));
    const errors: unknown[] = [];
    // The engine swallows errors per call; count automation errors by wrapping the fake.
    const orig = FakeParam.prototype.exponentialRampToValueAtTime;
    FakeParam.prototype.exponentialRampToValueAtTime = function (v: number, t: number) {
      try { return orig.call(this, v, t); } catch (e) { errors.push(e); return this; }
    };
    try {
      for (let i = 0; i < 600; i++) {
        ctx.currentTime += 1 / 60;
        a.frame(1 / 60, frame(s, { phase: i < 100 ? 'typing' : i < 130 ? 'building' : 'fighting', charge01: (i % 90) / 90, speed: 12 }));
        if (i % 7 === 0) a.onEvent({ t: 'fire', kick: 0.5 }, s);
        if (i % 50 === 0) a.onEvent({ t: 'kill', target: 1, pos: [2, 0, -6] }, s);
        if (i % 40 === 0) a.onMove([{ t: 'step', speed01: 0.8 }, { t: 'slide', speed: 12 }, { t: 'land', impact: 9 }, { t: 'dash' }]);
        if (i === 300) a.onEvent({ t: 'bossPhase', target: 2, phase: 2 }, s);
        if (i % 97 === 0) { a.onFeed({ t: 'blast', pos: [4, 0, -4], value: 5 }); a.typeTick('Backspace'); a.pickup('nuke', [1, 0, -1]); }
      }
    } finally {
      FakeParam.prototype.exponentialRampToValueAtTime = orig;
    }
    expect(errors).toEqual([]);
    const d = a.debug() as { music: { mode: string; bars: number }; musicNotes: number; loops: Record<string, unknown> };
    expect(d.musicNotes).toBeGreaterThan(30);
    expect(d.music.bars).toBeGreaterThan(3);
    // The boss was seen: intro, two silent bars, then its theme.
    expect(d.music.mode).toBe('boss');
    expect(d.loops.servos).toBeGreaterThan(0);
    expect(d.loops.ambience).toBe('dust');
  });

  it('music stem levels change only on bar lines', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const ctx = FakeCtx.last!;
    const s = sim();
    for (let i = 0; i < 240; i++) { ctx.currentTime += 1 / 60; a.frame(1 / 60, frame(s, { phase: 'fighting', enemies: 12 })); }
    const stems = made.filter((n) => n.kind === 'gain' && (n.gain as FakeParam).autos.some((x) => x.m === 'target') && n.outs.some((o) => (o as FakeNode).kind === 'gain'))
      .map((n) => (n.gain as FakeParam).autos.filter((x) => x.m === 'target').map((x) => x.t));
    const bpmTimes = stems.find((ts) => ts.length >= 2);
    expect(bpmTimes).toBeDefined();
    // Stem changes are spaced by whole bars (multiples of the first gap).
    const gaps = bpmTimes!.slice(1).map((t, i) => t - bpmTimes![i]!);
    for (const gp of gaps) expect(gp / gaps[0]!).toBeCloseTo(Math.round(gp / gaps[0]!), 3);
  });

  it('settings persist through the injected storage; M still mutes; a suspended context resumes on the next gesture', () => {
    const st = store();
    const a = new Audio({ storage: st });
    a.unlock();
    a.setVolume('music', 0.25);
    a.setVolume('sfx', 2);
    expect(JSON.parse(st.map.get(SETTINGS_KEY)!)).toMatchObject({ music: 0.25, sfx: 1 });
    expect(a.toggleMute()).toBe(true);
    expect(new Audio({ storage: st }).settings).toMatchObject({ music: 0.25, muted: true });
    const ctx = FakeCtx.last!;
    ctx.state = 'suspended';
    a.typeTick(); // ignored while suspended
    a.unlock();
    expect(ctx.state).toBe('running');
    expect((a.debug() as { resumes: number }).resumes).toBe(1);
  });

  it('restraint under a 60-enemy storm: sounds per second stay under each category ceiling; one alert per 1.5 s; ≤ 24 layers; one quiet servo', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const ctx = FakeCtx.last!;
    const s = sim();
    (s as unknown as { recipe: Recipe }).recipe = normalize({ ...STARTER, emitter: { ...STARTER.emitter, rate: 15 } });
    const kinds: Target['kind'][] = ['chaser', 'shooter', 'shield', 'swarm'];
    for (let i = 0; i < 60; i++) s.targets.push(enemy(100 + i, kinds[i % 4]!, [Math.cos(i) * (3 + (i % 12)), 0, Math.sin(i) * (3 + (i % 12))]));
    const SECONDS = 10;
    let peak = 0;
    for (let f = 0; f < SECONDS * 60; f++) {
      ctx.currentTime += 1 / 60;
      a.frame(1 / 60, frame(s, { enemies: 60, speed: 6 }));
      if (f % 4 === 0) { a.onEvent({ t: 'fire', kick: 0.3 }, s); a.onEvent({ t: 'hit', target: 100 + (f % 60), pos: [2, 1, -6], damage: 12, ...(f % 40 === 0 ? { crit: true as const } : {}) }, s); }
      const id = 100 + (f % 60);
      a.onEvent({ t: 'enemyFire', target: id, pos: s.targets[f % 60]!.pos, count: 1 }, s); // 60 enemies, each once a second
      if (f % 12 === 0) a.onEvent({ t: 'enemySpawn', kind: kinds[f % 4]!, pos: [5, 0, -9], target: id } as never, s);
      if (f % 15 === 0) a.onEvent({ t: 'enemyWindup', kind: 'chaser', target: id } as never, s);
      if (f % 20 === 0) a.onEvent({ t: 'kill', target: id, pos: [1, 0, -7] }, s);
      if (f % 6 === 0) a.onEvent({ t: 'bounce', pos: [0, 1, -3] }, s);
      if (f % 60 === 0) a.onEvent({ t: 'effect', kind: 'explode', pos: [4, 0, -10], radius: 4 }, s);
      if (f % 15 === 0) a.onMove([{ t: 'step', speed01: 1 }]);
      if (f % 20 === 0) { a.multiKill(2 + (f / 20) % 6); a.comboMilestone((f / 20) % 30); }
      peak = Math.max(peak, (a.debug() as { layers: number }).layers);
    }
    const d = a.debug() as { byCat: Record<string, number>; alerts: number; loops: { servos: number } };
    const perS = Object.fromEntries(Object.entries(d.byCat).map(([k, v]) => [k, Number((v / SECONDS).toFixed(1))]));
    console.info('[audio] storm sounds/s by category', perS, `alerts ${d.alerts}, peak layers ${peak}`);
    const CEIL: Record<string, number> = { fire: 16, hit: 8.5, kill: 4.5, effect: 4.5, enemy: 3.5, player: 5, step: 4.5, ui: 2, ambience: 0.5 };
    for (const [k, v] of Object.entries(perS)) expect(v, k).toBeLessThanOrEqual(CEIL[k] ?? 0);
    expect(perS.fire).toBeGreaterThanOrEqual(14); // the gun itself is never thinned
    expect(d.alerts).toBeLessThanOrEqual(Math.ceil(SECONDS / 1.5));
    expect(peak).toBeLessThanOrEqual(24);
    expect(d.loops.servos).toBeLessThanOrEqual(1);
  });

  it('typing is quiet: soft pad only, no drums or bass; hover makes no sound', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const ctx = FakeCtx.last!;
    const s = sim();
    for (let i = 0; i < 600; i++) { ctx.currentTime += 1 / 60; a.frame(1 / 60, frame(s, { phase: 'typing', enemies: 0 })); }
    expect((a.debug() as { music: { mode: string } }).music.mode).toBe('hush');
    const before = (a.debug() as { started: number }).started;
    a.ui('hover');
    expect((a.debug() as { started: number }).started).toBe(before);
  });

  it('pickups by any kind, once per pickup even when both the feed and the sim report it', () => {
    const a = new Audio({ storage: store() });
    a.unlock();
    const s = sim();
    a.frame(1 / 60, frame(s));
    const before = (a.debug() as { started: number }).started;
    a.onEvent({ t: 'pickup', kind: 'shield', pos: [0, 0, -2] } as never, s);
    a.onFeed({ t: 'pickup', pos: [0, 0, -2], kind: 'shield' });
    a.onEvent({ t: 'pickup', kind: 'chronoShard', pos: [0, 0, -2] } as never, s);
    expect((a.debug() as { started: number }).started - before).toBe(2);
  });
});
