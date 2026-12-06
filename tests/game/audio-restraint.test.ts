// Restraint: a clean, sparse mix where a few sounds matter. Caps on every cue's
// length, on layers per gunshot, on the loudness of fast guns, on music under the
// weapons, on reverb tails and ducking depth, and on the voice budget.
// (The engine's events-per-second ceilings under a 60-enemy storm are in audio-engine.test.ts.)
import { describe, expect, it } from 'vitest';
import { EFFECT_KINDS, normalize, STARTER, type Recipe } from '../../src/recipe/schema';
import { momentaryLufs, soundLength } from '../../src/game/audio/dsp';
import { renderMix } from '../../src/game/audio/offline';
import {
  bossIntroSound, bossPhaseSound, CATEGORY_VOICES, comboBreakSound, comboSound, critSound, fireSound, gunBuiltSound, gunVoice,
  headshotSound, heartbeatPeriod, hitSound, killSound, MAX_VOICES, multiKillSound, pickupSound, playerSound, roomSound, stepSound,
  typeKeySound, uiSound, VITAL_RESERVE, VoiceLimiter, effectSound, enemySound, reloadSound, type Sound, type EnemyKindName, type EnemyCue,
  type RoomCue, type UiCue, type PlayerCue,
} from '../../src/game/audio/sounds';
import { Conductor, musicStep, scheduleMusic, stemLevels } from '../../src/game/audio/music';
import { DEFAULT_SETTINGS, DUCK, lowHealthCutoff } from '../../src/game/audio/mix';
import { ACOUSTICS } from '../../src/game/audio/reverb';
import { ambienceSpec, lavaBubbleRate } from '../../src/game/audio/ambience';
import { BUS_SPECS } from '../../src/game/audio/mix';

const half = () => 0.5;
function gun(e: Partial<Recipe['emitter']> = {}, p: Partial<Recipe['projectile']> = {}, look: Partial<Recipe['look']> = {}): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, ...e }, projectile: { ...STARTER.projectile, ...p }, look: { ...STARTER.look, ...look } });
}
const SOUNDS = ['pew', 'zap', 'thump', 'boom', 'whir', 'chime'] as const;

describe('restraint: cue lengths', () => {
  it('no cue runs past its cap (fanfares ≤ 0.6 s, stingers short, ticks tiny)', () => {
    const caps: [string, Sound, number][] = [
      ['type', typeKeySound('a', half), 0.05],
      ['ui click', uiSound('click', half), 0.05],
      ['ui hover (silent in the engine)', uiSound('hover', half), 0.05],
      ['step', stepSound('rock', 0.7, half), 0.08],
      ['hit', hitSound(20, half), 0.12],
      ['crit', critSound(20, half), 0.16],
      ['headshot', headshotSound(half), 0.2],
      ['kill', killSound('chaser', half), 0.3],
      ['hurt', playerSound('hurt', 1, half), 0.3],
      ['heartbeat', playerSound('heartbeat', 1, half), 0.3],
      ['gun built (strongest)', gunBuiltSound(1), 0.6],
      ['gun built (weakest)', gunBuiltSound(0), 0.6],
      ['gun ready', uiSound('gunReady', half), 0.6],
      ['room cleared', uiSound('clear', half), 0.6],
      ['level up', uiSound('levelUp', half), 0.6],
      ['perk pick', uiSound('perkPick', half), 0.6],
      ['death', uiSound('death', half), 1.2],
      ['boss intro', bossIntroSound(), 1.5],
      ['boss phase', bossPhaseSound(2), 0.9],
      ['pickup (known)', pickupSound('health', half), 0.4],
      ['pickup (any)', pickupSound('mysteryThing', half), 0.4],
      ['combo break', comboBreakSound(10), 0.3],
      ['lava bubble', roomSound('lavaBubble', half), 0.12],
    ];
    for (const n of [2, 3, 5, 8, 12]) caps.push([`multi-kill ${n}`, multiKillSound(n), 0.45]);
    for (const n of [5, 10, 25, 50]) caps.push([`combo ${n}`, comboSound(n), 0.45]);
    const over = caps.filter(([, s, cap]) => soundLength(s) > cap).map(([k, s, cap]) => `${k}: ${soundLength(s).toFixed(2)} s > ${cap}`);
    expect(over).toEqual([]);
  });
});

describe('restraint: gunshots', () => {
  it('fast guns use 2–3 layers, medium ones at most 4, only slow heavy guns the full voice (≤ 6); tails stay short', () => {
    for (const sound of SOUNDS) {
      const fast = fireSound(gunVoice(gun({ rate: 15 }, {}, { sound })), half, 0, 1);
      const mid = fireSound(gunVoice(gun({ rate: 4 }, {}, { sound })), half, 0, 1);
      const heavy = fireSound(gunVoice(gun({ rate: 1, kick: 1 }, { damage: 80, size: 1 }, { sound })), half, 0, 1);
      expect(fast.layers.length, `${sound} fast`).toBeLessThanOrEqual(3);
      expect(fast.layers.length, `${sound} fast`).toBeGreaterThanOrEqual(2);
      expect(mid.layers.length, `${sound} mid`).toBeLessThanOrEqual(4);
      expect(heavy.layers.length, `${sound} heavy`).toBeLessThanOrEqual(6);
      expect(heavy.layers.length, `${sound} heavy`).toBeGreaterThan(fast.layers.length);
      expect(soundLength(fast), `${sound} fast`).toBeLessThanOrEqual(0.16);
      expect(soundLength(heavy), `${sound} heavy`).toBeLessThanOrEqual(0.6);
    }
    // Shotguns keep their smear, inside the medium budget.
    expect(fireSound(gunVoice(gun({ kind: 'spread', count: 8, rate: 1.5 })), half).layers.length).toBeLessThanOrEqual(5);
  });

  it('a second of a 15-shot/s gun is no more than 3 dB louder than a second of a 3-shot/s gun (rate-aware gain)', () => {
    const second = (rate: number) => {
      const v = gunVoice(gun({ rate }));
      const ev = Array.from({ length: rate }, (_, i) => ({ sound: fireSound(v, half, 0, i), at: 0.02 + i / rate }));
      return momentaryLufs(renderMix(ev, { sr: 16000, seconds: 1.2 }).out[0], 16000);
    };
    const slow = second(3), fast = second(15);
    console.info(`[audio] one second of fire: 3/s ${slow.toFixed(1)} LUFS, 15/s ${fast.toFixed(1)} LUFS`);
    expect(fast - slow).toBeLessThanOrEqual(3);
  });
});

describe('restraint: music', () => {
  const bed = (mode: 'calm' | 'combat' | 'boss', k: number) => {
    const c = new Conductor();
    c.request({ mode, act: 0, intensity: k, phase: 1 });
    for (let i = 0; i < 16 * 12; i++) c.next(); // let the intensity settle (0.1 a bar)
    const notes = scheduleMusic(c, 6);
    const r = renderMix(notes.map((n) => ({ sound: n.sound, at: n.at })), { sr: 16000, seconds: 6 });
    return momentaryLufs(r.out[0], 16000);
  };

  it('defaults to a quieter music slider', () => {
    expect(DEFAULT_SETTINGS.music).toBeCloseTo(0.45, 2);
  });

  it('sits at least 6 dB under a typical gunshot, even in the boss fight', () => {
    const pistol = momentaryLufs(renderMix([{ sound: fireSound(gunVoice(gun()), half), at: 0.01 }], { sr: 16000, seconds: 0.6 }).out[0], 16000);
    const fight = bed('combat', 0.9), boss = bed('boss', 1), calm = bed('calm', 0.12);
    console.info(`[audio] pistol ${pistol.toFixed(1)}; music calm ${calm.toFixed(1)}, fight ${fight.toFixed(1)}, boss ${boss.toFixed(1)} LUFS`);
    expect(pistol - fight).toBeGreaterThanOrEqual(6);
    expect(pistol - boss).toBeGreaterThanOrEqual(6);
    expect(calm).toBeLessThan(fight);
  });

  it('a simple arrangement: pad and bass by default; drums and lead only at high intensity or the boss; no constant arp', () => {
    const on = (l: Record<string, number>) => Object.entries(l).filter(([, v]) => v > 0).map(([k]) => k).sort();
    expect(on(stemLevels('calm', 0.12))).toEqual(['bass', 'pad']);
    expect(on(stemLevels('combat', 0.5))).toEqual(['bass', 'pad']);
    expect(stemLevels('combat', 0.75).drums).toBeGreaterThan(0);
    expect(stemLevels('combat', 0.75).lead).toBe(0);
    expect(stemLevels('combat', 0.95).lead).toBeGreaterThan(0);
    expect(stemLevels('boss', 0.8).drums).toBeGreaterThan(0);
    // The arp is gone from the bed: no arp notes in a combat or calm bar.
    for (const k of [0.12, 0.5, 0.9]) for (let s = 0; s < 64; s++) expect(musicStep(s, k).some((n) => n.voice === 'arp')).toBe(false);
  });

  it('intensity moves slowly: one bar line moves it at most 0.1', () => {
    const c = new Conductor();
    c.request({ mode: 'combat', act: 0, intensity: 0.1, phase: 1 });
    for (let i = 0; i < 32; i++) c.next();
    c.request({ mode: 'combat', act: 0, intensity: 1, phase: 1 });
    for (let i = 0; i < 16; i++) c.next();
    expect(c.cur.intensity).toBeLessThanOrEqual(0.2 + 1e-9);
    for (let i = 0; i < 16 * 12; i++) c.next();
    expect(c.cur.intensity).toBeCloseTo(1, 5);
  });
});

describe('restraint: space, ducking, low health', () => {
  it('shorter reverbs (cavern ≤ 1.4 s) and lower sends; ducking at most 5 dB', () => {
    expect(ACOUSTICS.cavern.rt60).toBeLessThanOrEqual(1.4);
    for (const a of Object.values(ACOUSTICS)) expect(a.rt60).toBeLessThanOrEqual(1.4);
    for (const b of Object.values(BUS_SPECS)) expect(b.reverb).toBeLessThanOrEqual(0.2);
    expect(DUCK.fire(1).depthDb).toBeLessThanOrEqual(5);
    expect(DUCK.explosion.depthDb).toBeLessThanOrEqual(5);
    expect(DUCK.bossRoar.depthDb).toBeLessThanOrEqual(5);
    expect(DUCK.hurt.depthDb).toBeLessThanOrEqual(5);
  });

  it('low health is subtle: the filter never closes below 2 kHz; the heartbeat is slow and soft, only at one pip', () => {
    expect(lowHealthCutoff(1, true)).toBeGreaterThanOrEqual(2000);
    expect(lowHealthCutoff(2, true)).toBeGreaterThanOrEqual(6000);
    expect(heartbeatPeriod(2)).toBe(0);
    expect(heartbeatPeriod(1)).toBeGreaterThanOrEqual(0.8);
    const beat = playerSound('heartbeat', 1, half);
    expect(Math.max(...beat.layers.map((l) => l.vol))).toBeLessThanOrEqual(0.25);
  });

  it('ambience one-shots are rare and lava bubbling subtle', () => {
    for (const th of ['dust', 'dusk', 'snow', 'mint', 'toxic', 'neon', 'lava', 'boss', 'range']) {
      const s = ambienceSpec(th);
      expect(s.drips, th).toBeLessThanOrEqual(0.1);
      expect(s.creaks, th).toBeLessThanOrEqual(0.05);
      if (s.wind) expect(s.wind.depth, th).toBeLessThanOrEqual(0.35);
    }
    expect(lavaBubbleRate(0)).toBeLessThanOrEqual(1);
    expect(Math.max(...roomSound('lavaBubble', half).layers.map((l) => l.vol))).toBeLessThanOrEqual(0.08);
  });
});

describe('restraint: voice budget', () => {
  it('every cue fits its category budget (a cue wider than its budget could never play)', () => {
    const all: [string, Sound][] = [];
    for (const k of EFFECT_KINDS) { const x = effectSound(k, 4, half); if (x) all.push([`effect:${k}`, x]); }
    const kinds: EnemyKindName[] = ['chaser', 'shooter', 'shield', 'swarm', 'boss', 'bomber', 'sniper', 'splitter', 'splitling', 'charger', 'healer'];
    for (const k of kinds) for (const c of ['spawn', 'alert', 'windup', 'fire', 'stomp', 'roar'] as EnemyCue[]) { const x = enemySound(k, c, half); if (x) all.push([`${k}:${c}`, x]); }
    for (const k of kinds) all.push([`kill:${k}`, killSound(k, half)]);
    const rooms: RoomCue[] = ['bombBlast', 'barrelBlast', 'split', 'healBeam', 'lava', 'spikes', 'pickupPip', 'pickupOvercharge', 'bossPhase', 'bossSummon', 'stick', 'mineBeep', 'banner', 'lavaBubble'];
    for (const c of rooms) all.push([`room:${c}`, roomSound(c, half)]);
    for (const c of ['buildNote', 'gunReady', 'clear', 'death', 'type', 'mute', 'unmute', 'fight', 'levelUp', 'perkPick', 'click', 'back', 'bossIntro', 'nodeCache', 'nodeRest', 'nodeWorkshop'] as UiCue[]) all.push([`ui:${c}`, uiSound(c, half)]);
    for (const c of ['jump', 'land', 'dash', 'slide', 'hurt', 'heal', 'shieldBreak', 'heartbeat', 'empty'] as PlayerCue[]) all.push([`player:${c}`, playerSound(c, 1, half)]);
    for (const k of ['pip', 'shield', 'speed', 'damage', 'rapid', 'ammo', 'magnet', 'star', 'slow', 'coin', 'nuke', 'overcharge', 'anything']) all.push([`pickup:${k}`, pickupSound(k, half)]);
    for (const sound of SOUNDS) for (const r of [1, 4, 15]) {
      const v = gunVoice(gun({ rate: r, kick: r === 1 ? 1 : 0.3 }, r === 1 ? { damage: 80, size: 1 } : {}, { sound }));
      all.push([`fire:${sound}:${r}`, fireSound(v, half, 0, 0)], [`reload:${sound}:${r}`, reloadSound(1.5, v)]);
    }
    all.push(['gunBuilt', gunBuiltSound(1)], ['bossIntro', bossIntroSound()], ['bossPhase', bossPhaseSound(4)], ['multi12', multiKillSound(12)], ['combo50', comboSound(50)]);
    const wide = all.filter(([, x]) => x.layers.length > (x.priority >= 3 ? MAX_VOICES + VITAL_RESERVE : CATEGORY_VOICES[x.cat])).map(([k, x]) => `${k} ${x.layers.length} > ${x.cat}`);
    expect(wide).toEqual([]);
    // Nothing big for no reason: no cue over 7 layers.
    expect(all.filter(([, x]) => x.layers.length > 7).map(([k, x]) => `${k}: ${x.layers.length}`)).toEqual([]);
  });

  it('at most 24 audible layers, even when everything is vital', () => {
    expect(MAX_VOICES + VITAL_RESERVE).toBeLessThanOrEqual(24);
    for (const v of Object.values(CATEGORY_VOICES)) expect(v).toBeLessThanOrEqual(MAX_VOICES);
    const lim = new VoiceLimiter();
    let peak = 0;
    const vital: Sound = { cat: 'ui', priority: 3, layers: Array.from({ length: 3 }, () => ({ src: 'osc' as const, wave: 'sine' as const, f0: 440, f1: 440, at: 0, dur: 2, vol: 0.1 })) };
    const v = gunVoice(gun({ rate: 1, kick: 1 }, { damage: 80, size: 1 }, { sound: 'boom' }));
    for (let i = 0; i < 400; i++) {
      const t = i * 0.005;
      lim.admit(fireSound(v, half, 0, i), t, 'fire');
      lim.admit(hitSound(30, half), t, 'hit');
      lim.admit(killSound('chaser', half), t, 'kill');
      lim.admit(vital, t, `vital:${i % 9}`);
      peak = Math.max(peak, lim.active(t));
    }
    expect(peak).toBeLessThanOrEqual(24);
  });
});

describe('restraint: a silenced gun', () => {
  it('fires a soft, muffled shot: quieter, with nothing bright', async () => {
    const { SILENT_SHOT_LP } = await import('../../src/game/audio/sounds');
    for (const sound of SOUNDS) {
      const loud = fireSound(gunVoice(gun({}, {}, { sound })), half);
      const soft = fireSound(gunVoice(gun({}, {}, { sound, silent: 1 })), half);
      const peakOf = (s: Sound) => Math.max(...s.layers.map((l) => l.vol));
      expect(peakOf(soft)).toBeLessThan(peakOf(loud) * 0.6);
      for (const l of soft.layers) {
        expect(l.filter).not.toBe('highpass');
        expect(Math.max(l.f0, l.f1)).toBeLessThanOrEqual(SILENT_SHOT_LP);
      }
    }
  });
});

describe('restraint: the level-up sting', () => {
  it('is quieter than the room-clear cue', () => {
    const peakOf = (s: Sound) => Math.max(...s.layers.map((l) => l.vol));
    expect(peakOf(uiSound('levelUp', half))).toBeLessThan(peakOf(uiSound('clear', half)));
  });
});

describe('restraint: the map-stop stings', () => {
  it('are short and quieter than the room-clear cue', () => {
    const peakOf = (s: Sound) => Math.max(...s.layers.map((l) => l.vol));
    for (const c of ['nodeCache', 'nodeRest', 'nodeWorkshop'] as UiCue[]) {
      const s = uiSound(c, half);
      expect(soundLength(s)).toBeLessThanOrEqual(0.6);
      expect(peakOf(s)).toBeLessThan(peakOf(uiSound('clear', half)));
    }
  });
});
