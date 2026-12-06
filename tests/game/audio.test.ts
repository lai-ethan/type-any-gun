import { describe, expect, it } from 'vitest';
import { EFFECT_KINDS, normalize, STARTER, type Recipe } from '../../src/recipe/schema';
import {
  beamHum, CATEGORY_VOICES, chargeWhine, effectSound, enemySound, fireSound, gunVoice, heartbeatPeriod, hitSound, killSound,
  loadMuted, MAX_VOICES, MUTE_KEY, playerSound, reloadSound, saveMuted, uiSound, VoiceLimiter,
  type EnemyKindName, type PlayerCue, type Sound, type UiCue,
} from '../../src/game/audio/sounds';
import { musicIntensity, musicStep, musicTempo, stepSeconds } from '../../src/game/audio/music';
import { Audio } from '../../src/game/render/audio';
import { Sim } from '../../src/sim/sim';

/** A seeded random in [0, 1). */
function seeded(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const half = () => 0.5;

function gun(over: { emitter?: Partial<Recipe['emitter']>; projectile?: Partial<Recipe['projectile']>; look?: Partial<Recipe['look']> } = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, ...over.emitter },
    projectile: { ...STARTER.projectile, ...over.projectile },
    look: { ...STARTER.look, ...over.look },
  });
}

/** Every layer is playable: frequencies ≥ 20 Hz, volume in (0, 1], positive length, nothing very long. */
function expectSane(s: Sound | null): void {
  expect(s).not.toBeNull();
  expect(s!.layers.length).toBeGreaterThan(0);
  for (const l of s!.layers) {
    expect(l.f0).toBeGreaterThanOrEqual(20);
    expect(l.f1).toBeGreaterThanOrEqual(20);
    expect(l.vol).toBeGreaterThan(0);
    expect(l.vol).toBeLessThanOrEqual(1);
    expect(l.dur).toBeGreaterThan(0);
    expect(l.at).toBeGreaterThanOrEqual(0);
    expect(l.at + l.dur).toBeLessThanOrEqual(2.5);
    if (l.src === 'osc') expect(l.wave).toBeDefined();
    else expect(l.filter).toBeDefined();
  }
}
const lowest = (s: Sound) => Math.min(...s.layers.map((l) => Math.min(l.f0, l.f1)));
const longest = (s: Sound) => Math.max(...s.layers.map((l) => l.at + l.dur));
const loudest = (s: Sound) => Math.max(...s.layers.map((l) => l.vol));

describe('gun voices', () => {
  it('heavy guns are lower, longer, louder and thump; fast guns are shorter and quieter per shot', () => {
    const light = gunVoice(gun({ emitter: { kick: 0, rate: 4 }, projectile: { damage: 5, size: 0.1 } }));
    const heavy = gunVoice(gun({ emitter: { kick: 1, rate: 1 }, projectile: { damage: 80, size: 1 } }));
    const fast = gunVoice(gun({ emitter: { kick: 0.1, rate: 18 }, projectile: { damage: 5, size: 0.1 } }));
    expect(heavy.pitch).toBeLessThan(light.pitch);
    expect(heavy.len).toBeGreaterThan(light.len);
    expect(heavy.vol).toBeGreaterThan(light.vol);
    expect(heavy.thump).toBe(true);
    expect(light.thump).toBe(false);
    expect(fast.len).toBeLessThan(light.len);
    expect(fast.vol).toBeLessThan(light.vol);
    expect(fast.gapS).toBeLessThanOrEqual(0.03);
    const hs = fireSound(heavy, half);
    expect(lowest(hs)).toBeLessThan(60);
    // Body and tail (the layers that start with the shot; a shell casing lands later on light guns).
    const ring = (s: Sound) => Math.max(...s.layers.filter((l) => l.at === 0).map((l) => l.dur));
    expect(ring(hs)).toBeGreaterThan(ring(fireSound(light, half)));
  });

  it('every sound character makes a short layered shot (click + body + tail) with a little random pitch', () => {
    for (const sound of ['pew', 'zap', 'thump', 'boom', 'whir', 'chime'] as const) {
      const v = gunVoice(gun({ look: { sound } }));
      const s = fireSound(v, seeded(3));
      expectSane(s);
      expect(s.layers.length).toBeGreaterThanOrEqual(3);
      expect(s.layers[0]!.src).toBe('noise'); // the transient
      expect(s.layers[0]!.dur).toBeLessThan(0.04);
      expect(longest(s)).toBeLessThan(sound === 'boom' ? 0.8 : 0.5);
    }
    const v = gunVoice(gun());
    const a = fireSound(v, () => 0);
    const b = fireSound(v, () => 0.999);
    const ratio = b.layers[1]!.f0 / a.layers[1]!.f0;
    expect(ratio).toBeGreaterThan(1.05);
    expect(ratio).toBeLessThan(1.1);
  });

  it('a spread adds a pellet burst; a beam is only a soft tick (its hum carries it); a full charge releases bigger', () => {
    const one = fireSound(gunVoice(gun()), half);
    const spread = fireSound(gunVoice(gun({ emitter: { kind: 'spread', count: 8 } })), half);
    expect(spread.layers.length).toBeGreaterThan(one.layers.length);
    const beam = gunVoice(gun({ emitter: { kind: 'beam', rate: 15 } }));
    const tick = fireSound(beam, half);
    expect(tick.layers.length).toBe(2);
    expect(loudest(tick)).toBeLessThan(loudest(one));
    const hum = beamHum(beam);
    expect(hum.f).toBeGreaterThan(40);
    expect(hum.vol).toBeLessThan(0.25);
    const charge = gunVoice(gun({ emitter: { kind: 'charge', chargeS: 1.5 } }));
    expect(longest(fireSound(charge, half, 1))).toBeGreaterThan(longest(fireSound(charge, half, 0)));
    expect(chargeWhine(charge, 1).f).toBeGreaterThan(chargeWhine(charge, 0.2).f);
    expect(chargeWhine(charge, 1).vol).toBeGreaterThan(chargeWhine(charge, 0.2).vol);
  });
});

describe('event sounds', () => {
  it('hit marker is a crisp tick; the kill sound is longer and different', () => {
    const hit = hitSound(12, half);
    expectSane(hit);
    expect(longest(hit)).toBeLessThan(0.06);
    expect(hit.cat).toBe('hit');
    for (const k of ['chaser', 'shooter', 'shield', 'swarm', 'boss', 'dummy'] as EnemyKindName[]) {
      const s = killSound(k, half);
      expectSane(s);
      expect(s.cat).toBe('kill');
    }
    expect(longest(killSound('chaser', half))).toBeGreaterThan(longest(hit));
    expect(longest(killSound('boss', half))).toBeGreaterThan(1);
    expect(killSound('boss', half).priority).toBe(3);
  });

  it('every effect kind has a playable sound; explosions have sub-bass and a long tail, freeze is high and glassy', () => {
    for (const k of EFFECT_KINDS) expectSane(effectSound(k, 3, seeded(2)));
    expectSane(effectSound('bounce', 0, half));
    const boom = effectSound('explode', 6, half)!;
    expect(lowest(boom)).toBeLessThan(40);
    expect(longest(boom)).toBeGreaterThan(0.8);
    expect(longest(effectSound('explode', 10, half)!)).toBeGreaterThan(longest(effectSound('explode', 1, half)!));
    const ice = effectSound('freeze', 2, half)!;
    expect(Math.min(...ice.layers.filter((l) => l.src === 'osc').map((l) => l.f1))).toBeGreaterThan(2000);
  });

  it('enemy cues: spawn per kind, wind-up tells, boss stomp and roar, orb fire', () => {
    for (const k of ['chaser', 'shooter', 'shield', 'swarm', 'boss'] as EnemyKindName[]) {
      for (const cue of ['spawn', 'windup', 'fire'] as const) expectSane(enemySound(k, cue, half));
    }
    expectSane(enemySound('boss', 'stomp', half));
    expectSane(enemySound('boss', 'roar', half));
    expect(enemySound('dummy', 'spawn', half)).toBeNull();
    expect(lowest(enemySound('boss', 'stomp', half)!)).toBeLessThan(40);
  });

  it('player and UI cues are playable; footsteps get louder with speed; landings with impact', () => {
    for (const c of ['step', 'jump', 'land', 'dash', 'slide', 'hurt', 'heal', 'shieldBreak', 'heartbeat', 'empty'] as PlayerCue[]) {
      expectSane(playerSound(c, 0.5, half));
    }
    for (const c of ['buildNote', 'gunReady', 'clear', 'death', 'type', 'mute', 'unmute', 'fight'] as UiCue[]) expectSane(uiSound(c, half, 3));
    expectSane(reloadSound(1.2));
    expect(loudest(playerSound('step', 1, half))).toBeGreaterThan(loudest(playerSound('step', 0, half)));
    expect(loudest(playerSound('land', 1, half))).toBeGreaterThan(loudest(playerSound('land', 0.1, half)));
    expect(longest(playerSound('step', 1, half))).toBeLessThan(0.06);
    expect(uiSound('buildNote', half, 0).layers[0]!.f0).not.toBe(uiSound('buildNote', half, 1).layers[0]!.f0);
  });

  it('heartbeat only at the last pip, and slow', () => {
    expect(heartbeatPeriod(5)).toBe(0);
    expect(heartbeatPeriod(3)).toBe(0);
    expect(heartbeatPeriod(2)).toBe(0);
    expect(heartbeatPeriod(1)).toBeGreaterThan(0.8);
    expect(heartbeatPeriod(0)).toBe(0);
  });
});

describe('VoiceLimiter', () => {
  it('400 shots and 400 hits in the same instant start only a handful of voices', () => {
    const lim = new VoiceLimiter();
    const v = gunVoice(gun({ emitter: { rate: 20 } }));
    let started = 0;
    for (let i = 0; i < 400; i++) {
      if (lim.admit(fireSound(v, half), 1.0)) started++;
      if (lim.admit(hitSound(10, half), 1.0)) started++;
    }
    expect(started).toBeLessThanOrEqual(2);
    expect(lim.active(1.0)).toBeLessThanOrEqual(MAX_VOICES);
  });

  it('a stream of 400 shots over 2 s never passes the budget, and voices free up as they end', () => {
    const lim = new VoiceLimiter();
    const v = gunVoice(gun({ emitter: { rate: 20 }, look: { sound: 'boom' } }));
    let peak = 0;
    let started = 0;
    for (let i = 0; i < 400; i++) {
      const t = i * 0.005;
      if (lim.admit(fireSound(v, half), t)) started++;
      for (let j = 0; j < 3; j++) lim.admit(effectSound('explode', 4, half)!, t, `effect:${j}`);
      peak = Math.max(peak, lim.active(t));
    }
    expect(peak).toBeLessThanOrEqual(MAX_VOICES);
    expect(started).toBeGreaterThan(5);
    expect(lim.active(100)).toBe(0);
  });

  it('a fast gun never loses a shot to its own ringing tails: the newest shot steals the oldest', () => {
    for (const sound of ['pew', 'boom', 'zap'] as const) {
      const lim = new VoiceLimiter();
      const v = gunVoice(gun({ emitter: { rate: 15 }, look: { sound } }));
      let started = 0;
      for (let i = 0; i < 60; i++) if (lim.admit(fireSound(v, half, 0, i), i / 15, 'fire')) started++;
      expect(started).toBe(60);
      expect(lim.active(4)).toBeLessThanOrEqual(CATEGORY_VOICES.fire);
    }
  });

  it('keeps the last quarter for important sounds and always lets priority 3 through', () => {
    const free = { perS: Infinity, burst: Infinity };
    const lim = new VoiceLimiter(8, { fire: 100, hit: 100, kill: 100, effect: 100, enemy: 100, player: 100, step: 100, ui: 100, music: 100, ambience: 100 },
      { fire: free, hit: free, kill: free, effect: free, enemy: free, player: free, step: free, ui: free, music: free, ambience: free });
    const low: Sound = { cat: 'effect', priority: 1, layers: [{ src: 'osc', wave: 'sine', f0: 100, f1: 100, at: 0, dur: 1, vol: 0.1 }, { src: 'osc', wave: 'sine', f0: 100, f1: 100, at: 0, dur: 1, vol: 0.1 }] };
    expect(lim.admit(low, 0, 'a')).toBe(true);
    expect(lim.admit(low, 0, 'b')).toBe(true);
    expect(lim.admit(low, 0, 'c')).toBe(true);
    expect(lim.admit(low, 0, 'd')).toBe(false); // 6 + 2 > 6 (three quarters of 8)
    expect(lim.admit({ ...low, priority: 2 }, 0, 'e')).toBe(true);
    // Full: a priority-2 sound steals the oldest priority-1 voice (the engine fades it out).
    expect(lim.admit({ ...low, priority: 2 }, 0, 'f')).toBe(true);
    expect(lim.takeStolen()).toHaveLength(1);
    expect(lim.active(0)).toBeLessThanOrEqual(8);
    // Two more steal the other two priority-1 voices; then nothing lower is left and the next is dropped.
    expect(lim.admit({ ...low, priority: 2 }, 0, 'f2')).toBe(true);
    expect(lim.admit({ ...low, priority: 2 }, 0, 'f3')).toBe(true);
    expect(lim.takeStolen()).toHaveLength(2);
    expect(lim.admit({ ...low, priority: 2 }, 0, 'f4')).toBe(false);
    expect(lim.admit({ ...low, priority: 3 }, 0, 'g')).toBe(true);
    // Same key within its gap: dropped (unless vital).
    const fresh = new VoiceLimiter();
    expect(fresh.admit(hitSound(5, half), 0)).toBe(true);
    expect(fresh.admit(hitSound(5, half), 0.01)).toBe(false);
    expect(fresh.admit(hitSound(5, half), 0.05)).toBe(true);
  });
});

describe('mute', () => {
  it('round-trips through storage and survives storage errors', () => {
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
    expect(loadMuted(store)).toBe(false);
    saveMuted(store, true);
    expect(map.get(MUTE_KEY)).toBe('1');
    expect(loadMuted(store)).toBe(true);
    saveMuted(store, false);
    expect(loadMuted(store)).toBe(false);
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(loadMuted(broken)).toBe(false);
    expect(() => saveMuted(broken, true)).not.toThrow();
    expect(loadMuted(null)).toBe(false);
  });
});

describe('music', () => {
  it('speeds up and intensifies with room and enemies, and is calm between rooms', () => {
    expect(musicTempo(1, 4, false)).toBeGreaterThan(musicTempo(1, 4, true));
    expect(musicTempo(6, 4, false)).toBeGreaterThan(musicTempo(1, 4, false));
    expect(musicTempo(1, 12, false)).toBeGreaterThan(musicTempo(1, 0, false));
    expect(musicTempo(50, 99, false)).toBeLessThanOrEqual(160);
    expect(musicIntensity(8, 16, false)).toBeGreaterThan(musicIntensity(1, 2, false));
    expect(musicIntensity(99, 99, false)).toBeLessThanOrEqual(1);
    expect(musicIntensity(8, 16, true)).toBeLessThan(0.2);
    expect(stepSeconds(120)).toBeCloseTo(0.125, 9);
  });

  it('is deterministic; calm has no drums; a full fight has kick, snare and hats, and the lead (no arp)', () => {
    const bar = (k: number, from = 0) => Array.from({ length: 16 }, (_, i) => musicStep(from + i, k)).flat();
    expect(bar(0.7, 32)).toEqual(bar(0.7, 32));
    const calm = bar(0.12);
    expect(calm.some((n) => n.voice === 'kick' || n.voice === 'snare' || n.voice === 'hat')).toBe(false);
    expect(calm.some((n) => n.voice === 'bass')).toBe(true);
    const hot = bar(0.95);
    for (const v of ['kick', 'snare', 'hat', 'bass', 'lead'] as const) expect(hot.some((n) => n.voice === v)).toBe(true);
    expect(hot.some((n) => n.voice === 'arp')).toBe(false);
    expect(hot.length).toBeGreaterThan(calm.length * 2);
    for (const n of [...hot, ...calm]) {
      expect(n.vel).toBeGreaterThan(0);
      expect(n.vel).toBeLessThanOrEqual(1);
      if (n.voice === 'bass' || n.voice === 'arp') { expect(n.midi).toBeGreaterThanOrEqual(36); expect(n.midi).toBeLessThanOrEqual(96); }
    }
    // The chord changes every bar over a four-bar loop.
    const roots = [0, 1, 2, 3, 4].map((b) => musicStep(b * 16, 0.12).find((n) => n.voice === 'bass')!.midi);
    expect(new Set(roots.slice(0, 4)).size).toBe(4);
    expect(roots[4]).toBe(roots[0]);
  });
});

describe('Audio without WebAudio (tests, old browsers)', () => {
  it('does nothing and never throws', () => {
    const a = new Audio();
    const sim = new Sim({ seed: 1, bounds: { min: [-15, 0, -15], max: [15, 20, 15] }, solids: [] });
    expect(() => {
      a.unlock();
      a.onEvent({ t: 'fire', kick: 0.5 }, sim);
      a.onEvent({ t: 'kill', target: 1, pos: [0, 0, 0] }, sim);
      a.onMove([{ t: 'step', speed01: 1 }, { t: 'slide', speed: 12 }]);
      a.frame(1 / 60, { sim, phase: 'fighting', room: 1, enemies: 3, charge01: 0 });
      a.typeTick();
      a.ui('clear');
    }).not.toThrow();
    const was = a.muted;
    expect(a.toggleMute()).toBe(!was);
    expect(a.toggleMute()).toBe(was);
  });
});
