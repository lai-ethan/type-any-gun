// The sound measured, not listened to: every sound and the whole mix rendered in
// plain JS (audio/dsp.ts, audio/offline.ts mirror the WebAudio graph node for
// node), then checked for clipping, loudness by category, ducking, spectra,
// clicks, repeat variation, music loop seams, reverb decay, panning and CPU cost.
// Loudness is an approximate momentary LUFS (K-weighted, loudest 400 ms window).
import { describe, expect, it } from 'vitest';
import { normalize, STARTER, type Recipe } from '../../src/recipe/schema';
import {
  bandEnergy, centroid, correlation, edgeLevels, maxStep, momentaryLufs, peakDb, renderSound, rmsDb, rt60, seededRand,
  soundLength, stepPercentile,
} from '../../src/game/audio/dsp';
import { renderMix, type MixEvent } from '../../src/game/audio/offline';
import {
  bossHitSound, critSound, effectSound, enemySound, fireSound, gunBuiltSound, gunVoice, hitSound, killSound, MAX_VOICES,
  nodeCost, pickupSound, playerSound, reloadSound, roomSound, stepSound, typeKeySound, uiSound, vary, VoiceLimiter,
  beamStart, beamStop, bossIntroSound, bossPhaseSound, bounceSound, enemyIdentity, type EnemyKindName, type Sound,
} from '../../src/game/audio/sounds';
import { ACTS, Conductor, musicStep, scheduleMusic, stemLevels } from '../../src/game/audio/music';
import {
  BUS_SPECS, busOf, DEFAULT_SETTINGS, DUCK, Ducker, loadSettings, lowHealthCutoff, MASTER, saveSettings, segmentBlocked,
  SETTINGS_KEY, sliderGain, spatial,
} from '../../src/game/audio/mix';
import { ACOUSTICS, acousticOf, impulse } from '../../src/game/audio/reverb';
import { ambienceLayers, ambienceSpec, lavaBubbleRate } from '../../src/game/audio/ambience';

const SR = 24000;
const half = () => 0.5;

function gun(over: { emitter?: Partial<Recipe['emitter']>; projectile?: Partial<Recipe['projectile']>; look?: Partial<Recipe['look']>; name?: string } = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, ...over.emitter },
    projectile: { ...STARTER.projectile, ...over.projectile },
    look: { ...STARTER.look, ...over.look, ...(over.name ? { name: over.name } : {}) },
  });
}
const PISTOL = gunVoice(gun());
const HEAVY = gunVoice(gun({ emitter: { kick: 1, rate: 1 }, projectile: { damage: 80, size: 1 }, look: { sound: 'boom' } }));

/** Loudness of one sound played alone through the full mix. */
function lufs(s: Sound, ev: Partial<MixEvent> = {}): number {
  const r = renderMix([{ sound: s, at: 0.01, ...ev }], { sr: SR, seconds: soundLength(s) + 0.1 });
  return momentaryLufs(r.out[0], SR);
}

describe('mix: no clipping under a storm', () => {
  it('64 loud voices at once (heavy guns, blasts, boss death, hurts) stay under −1 dBFS and barely touch the clipper', () => {
    const rnd = seededRand(5);
    const ev: MixEvent[] = [];
    for (let i = 0; i < 64; i++) {
      const k = i % 8;
      const s = k === 0 ? fireSound(HEAVY, rnd) : k === 1 ? effectSound('explode', 6, rnd)! : k === 2 ? killSound('boss', rnd)
        : k === 3 ? fireSound(PISTOL, rnd) : k === 4 ? enemySound('sniper', 'fire', rnd)! : k === 5 ? roomSound('barrelBlast', rnd)
        : k === 6 ? critSound(100, rnd) : playerSound('hurt', 1, rnd);
      ev.push({ sound: vary(s, i, rnd), at: rnd() * 0.05, pan: rnd() * 2 - 1 });
    }
    const r = renderMix(ev, { sr: SR, seconds: 2.6, acoustic: 'cavern' });
    const out = Math.max(peakDb(r.out[0]), peakDb(r.out[1]));
    const pre = Math.max(peakDb(r.preClip[0]), peakDb(r.preClip[1]));
    expect(out).toBeLessThan(-1);
    // The limiter does the work: the soft clipper sees at most a fraction of a dB over its ceiling.
    expect(pre).toBeLessThan(0);
    console.info(`[audio] 64-voice storm: out peak ${out.toFixed(2)} dBFS, pre-clipper ${pre.toFixed(2)} dBFS`);
  });

  it('the soft clipper never passes −1 dBFS whatever comes in', () => {
    const ev: MixEvent[] = Array.from({ length: 40 }, (_, i) => ({ sound: roomSound('barrelBlast', seededRand(i)), at: 0 }));
    const r = renderMix(ev, { sr: SR, seconds: 1.5, settings: { ...DEFAULT_SETTINGS, master: 1, sfx: 1 } });
    expect(Math.max(peakDb(r.out[0]), peakDb(r.out[1]))).toBeLessThan(-1);
  });
});

describe('mix: loudness by category (momentary LUFS, approximate)', () => {
  const L = {
    heavy: lufs(fireSound(HEAVY, half)),
    pistol: lufs(fireSound(PISTOL, half)),
    explosion: lufs(effectSound('explode', 4, half)!),
    hit: lufs(hitSound(12, half)),
    crit: lufs(critSound(12, half)),
    kill: lufs(killSound('chaser', half)),
    click: lufs(uiSound('click', half)),
    type: lufs(typeKeySound('a', half)),
    step: lufs(stepSound('rock', 0.7, half)),
    enemyFire: lufs(enemySound('shooter', 'fire', half)!),
    pickup: lufs(pickupSound('pip', half)),
  };
  it('lands each category in its band and in the right order', () => {
    console.info('[audio] LUFS', Object.fromEntries(Object.entries(L).map(([k, v]) => [k, Number(v.toFixed(1))])));
    expect(L.heavy).toBeGreaterThan(-26); expect(L.heavy).toBeLessThan(-14);
    expect(L.pistol).toBeGreaterThan(-30); expect(L.pistol).toBeLessThan(-18);
    expect(L.heavy - L.pistol).toBeGreaterThan(2);
    expect(L.explosion).toBeGreaterThan(L.hit + 3);
    expect(L.crit).toBeGreaterThan(L.hit + 1.5);
    expect(L.kill).toBeGreaterThan(L.hit);
    expect(L.pistol).toBeGreaterThan(L.click + 5); // weapons over UI
    expect(L.click).toBeGreaterThan(-38); expect(L.click).toBeLessThan(-26);
    expect(L.type).toBeLessThanOrEqual(L.click + 1);
    expect(L.step).toBeLessThan(L.pistol - 5);
    expect(L.pickup).toBeLessThan(L.heavy);
  });

  it('music sits as a bed under the weapons; calm is quieter than a fight; ambience under music', () => {
    const bed = (mode: 'calm' | 'combat', k: number) => {
      const c = new Conductor();
      c.request({ mode, act: 0, intensity: k, phase: 1 });
      for (let i = 0; i < 16 * 12; i++) c.next(); // intensity moves 0.1 a bar: let it arrive
      const notes = scheduleMusic(c, 6);
      const r = renderMix(notes.map((n) => ({ sound: n.sound, at: n.at })), { sr: 16000, seconds: 6 });
      return momentaryLufs(r.out[0], 16000);
    };
    const calm = bed('calm', 0.12), fight = bed('combat', 0.8);
    const ambS = ambienceLayers(ambienceSpec('mint'), 3);
    const amb = momentaryLufs(renderMix([{ sound: { cat: 'ambience', priority: 0, layers: ambS }, at: 0 }], { sr: 16000, seconds: 3 }).out[0], 16000);
    console.info(`[audio] music calm ${calm.toFixed(1)}, fight ${fight.toFixed(1)}, ambience ${amb.toFixed(1)} LUFS`);
    // A bed well under the weapons (restraint: the pistol is around -26 LUFS).
    expect(fight).toBeGreaterThan(-46); expect(fight).toBeLessThan(-32);
    expect(calm).toBeLessThan(fight);
    expect(amb).toBeLessThan(calm);
    expect(amb).toBeGreaterThan(-48);
  });
});

describe('mix: ducking', () => {
  it('music dips gently (3-5 dB, no pumping) under sustained fire and comes back within a second after it stops', () => {
    const sr = 16000;
    const c = new Conductor();
    c.request({ mode: 'combat', act: 0, intensity: 0.7, phase: 1 });
    const notes = scheduleMusic(c, 6).map((n) => ({ sound: n.sound, at: n.at }));
    const duck = new Ducker();
    const shots: number[] = [];
    for (let t = 2; t < 4; t += 0.125) shots.push(t); // 8 shots a second for 2 s
    const N = 6 * sr;
    const curve = new Float32Array(N);
    let si = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      while (si < shots.length && shots[si]! <= t) { const d = DUCK.fire(PISTOL.weight); duck.trigger(d.depthDb, d.holdS, shots[si]!); si++; }
      curve[i] = duck.gainDbAt(t);
    }
    const dry = renderMix(notes, { sr, seconds: 6 });
    const wet = renderMix(notes, { sr, seconds: 6, duckDb: (t) => curve[Math.min(N - 1, Math.floor(t * sr))]! });
    const under = rmsDb(dry.buses.music[0], 2.2 * sr, 3.9 * sr) - rmsDb(wet.buses.music[0], 2.2 * sr, 3.9 * sr);
    const after = rmsDb(dry.buses.music[0], 5 * sr, 6 * sr) - rmsDb(wet.buses.music[0], 5 * sr, 6 * sr);
    console.info(`[audio] music ducked ${under.toFixed(1)} dB under fire, ${after.toFixed(2)} dB a second after`);
    expect(under).toBeGreaterThanOrEqual(2.5);
    expect(under).toBeLessThanOrEqual(5);
    expect(Math.abs(after)).toBeLessThan(0.5);
  });

  it('the ducker holds the deepest trigger, then releases smoothly to 0 dB', () => {
    const d = new Ducker(0.01, 0.4);
    d.trigger(DUCK.explosion.depthDb, DUCK.explosion.holdS, 0);
    d.trigger(3, 0.05, 0.1);
    expect(d.gainDbAt(0.2)).toBeCloseTo(-DUCK.explosion.depthDb);
    let prev = d.gainDbAt(0.35);
    for (let t = 0.4; t < 0.8; t += 0.05) { const g = d.gainDbAt(t); expect(g).toBeGreaterThanOrEqual(prev); prev = g; }
    expect(d.gainDbAt(1)).toBe(0);
    expect(BUS_SPECS.music.ducked && BUS_SPECS.ambience.ducked && !BUS_SPECS.weapons.ducked).toBe(true);
  });
});

describe('spectra', () => {
  it('heavy guns carry energy below 120 Hz; light guns barely do', () => {
    const heavy = bandEnergy(renderSound(fireSound(HEAVY, half), SR, seededRand(1)), SR, 20, 120);
    const light = bandEnergy(renderSound(fireSound(PISTOL, half), SR, seededRand(1)), SR, 20, 120);
    console.info(`[audio] energy < 120 Hz: heavy ${(heavy * 100).toFixed(1)}%, pistol ${(light * 100).toFixed(1)}%`);
    expect(heavy).toBeGreaterThan(0.3);
    expect(heavy).toBeGreaterThan(light * 5);
  });

  it('a crit tick is brighter than a body tick (centroid), and the boss hit is darker than both', () => {
    const c = (s: Sound) => centroid(renderSound(s, SR, seededRand(1)), SR);
    const tick = c(hitSound(20, half)), crit = c(critSound(20, half)), boss = c(bossHitSound(20, half));
    console.info(`[audio] centroid: tick ${tick.toFixed(0)} Hz, crit ${crit.toFixed(0)} Hz, boss hit ${boss.toFixed(0)} Hz`);
    expect(crit).toBeGreaterThan(tick * 1.2);
    expect(boss).toBeLessThan(tick);
  });

  it('reverbs: cavern rings longest, metal shortest; each near its RT60; ears decorrelated; no click at the end', () => {
    const t: Record<string, number> = {};
    for (const a of ['metal', 'open', 'cavern', 'range'] as const) {
      const [l, r] = impulse(a, SR);
      t[a] = rt60(l, SR);
      expect(t[a]).toBeGreaterThan(ACOUSTICS[a].rt60 * 0.7);
      expect(t[a]).toBeLessThan(ACOUSTICS[a].rt60 * 1.3);
      expect(Math.abs(correlation(l, r))).toBeLessThan(0.2);
      expect(l[l.length - 1]).toBe(0);
      expect(edgeLevels(l, SR, 5).end).toBeLessThan(0.01);
    }
    console.info('[audio] RT60', t);
    expect(t.cavern!).toBeGreaterThan(t.open!);
    expect(t.open!).toBeGreaterThan(t.metal!);
    // The cavern is darker than the metal room (late tail).
    const late = (a: 'metal' | 'cavern') => { const [l] = impulse(a, SR); return centroid(l.slice(Math.round(0.15 * SR)), SR); };
    expect(late('cavern')).toBeLessThan(late('metal'));
    expect(acousticOf('mint')).toBe('metal');
    expect(acousticOf('dust')).toBe('open');
    expect(acousticOf('lava')).toBe('cavern');
  });
});

/** Every sound the game can make, for the shape checks. */
function catalogue(): [string, Sound][] {
  const out: [string, Sound][] = [];
  const guns: [string, Recipe][] = [
    ['pistol', gun()], ['heavy', gun({ emitter: { kick: 1, rate: 1 }, projectile: { damage: 80, size: 1 }, look: { sound: 'boom' } })],
    ['spread', gun({ emitter: { kind: 'spread', count: 9 }, look: { sound: 'thump' } })], ['burst', gun({ emitter: { kind: 'burst', rate: 9 } })],
    ['zap', gun({ look: { sound: 'zap' } })], ['chime', gun({ look: { sound: 'chime' } })], ['whir', gun({ emitter: { rate: 16 }, look: { sound: 'whir' } })],
    ['thrown', gun({ emitter: { kind: 'thrown' } })], ['charge', gun({ emitter: { kind: 'charge', chargeS: 1.5 } })],
  ];
  for (const [n, r] of guns) {
    const v = gunVoice(r);
    out.push([`fire:${n}`, fireSound(v, half, v.kind === 'charge' ? 1 : 0)], [`reload:${n}`, reloadSound(1.4, v)]);
  }
  const beam = gunVoice(gun({ emitter: { kind: 'beam', rate: 15 } }));
  out.push(['beamStart', beamStart(beam)], ['beamStop', beamStop(beam)]);
  out.push(['hit', hitSound(30, half)], ['crit', critSound(30, half)], ['bossHit', bossHitSound(30, half)], ['bounce', bounceSound(3, half)]);
  for (const k of ['chaser', 'shooter', 'shield', 'swarm', 'boss'] as EnemyKindName[]) out.push([`kill:${k}`, killSound(k, half)]);
  for (const k of ['explode', 'freeze', 'burn', 'shock', 'pull'] as const) out.push([`effect:${k}`, effectSound(k, 4, half)!]);
  for (const k of ['chaser', 'sniper', 'charger', 'boss'] as EnemyKindName[]) {
    for (const cue of ['alert', 'windup', 'fire'] as const) { const s = enemySound(k, cue, half); if (s) out.push([`${k}:${cue}`, s]); }
  }
  for (const c of ['jump', 'land', 'dash', 'hurt', 'shieldBreak', 'heartbeat', 'empty'] as const) out.push([c, playerSound(c, 0.8, half)]);
  for (const s of ['sand', 'metal', 'snow', 'rock'] as const) out.push([`step:${s}`, stepSound(s, 0.8, half)]);
  for (const k of ['pip', 'shield', 'speed', 'damage', 'nuke', 'star', 'mystery']) out.push([`pickup:${k}`, pickupSound(k, half)]);
  for (const c of ['clear', 'death', 'levelUp', 'perkPick', 'click'] as const) out.push([c, uiSound(c, half)]);
  out.push(['gunBuilt', gunBuiltSound(1)], ['bossIntro', bossIntroSound()], ['bossPhase3', bossPhaseSound(3)]);
  return out;
}

describe('shapes', () => {
  it('every sound starts and ends at silence (no clicks at either edge)', () => {
    for (const [name, s] of catalogue()) {
      const buf = renderSound(s, SR, seededRand(3));
      // The first sample is silent (every layer ramps up from 0.0001, the fastest in 0.8 ms).
      expect(Math.abs(buf[0]!), `${name} start`).toBeLessThan(1e-3);
      expect(edgeLevels(buf, SR, 2).end, `${name} end`).toBeLessThan(0.01);
    }
  });

  it('two repeats of a sound are never sample-identical, and round-robin moves the pitch every time', () => {
    const rnd = seededRand(9);
    const base = fireSound(PISTOL, half);
    const a = renderSound(vary(base, 0, rnd), SR, seededRand(1));
    const b = renderSound(vary(base, 1, rnd), SR, seededRand(1));
    let diff = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff = Math.max(diff, Math.abs(a[i]! - b[i]!));
    expect(diff).toBeGreaterThan(0.01);
    const pitches = [0, 1, 2, 3, 4, 5].map((n) => vary(base, n, half).layers[1]!.f0);
    for (let i = 1; i < pitches.length; i++) expect(pitches[i]).not.toBeCloseTo(pitches[i - 1]!, 3);
  });

  it('every typed gun has its own voice: same recipe, same voice; another name, another voice', () => {
    const a = gunVoice(gun({ name: 'Sunbeam' })), a2 = gunVoice(gun({ name: 'Sunbeam' })), b = gunVoice(gun({ name: 'Grudge' }));
    expect(a).toEqual(a2);
    expect(a.seed).not.toBe(b.seed);
    expect(a.pitch === b.pitch && a.color === b.color).toBe(false);
    const fx = gunVoice({ ...gun(), rules: [{ trigger: 'onHit', effect: { kind: 'burn', power: 1, radius: 2, durationS: 2, count: 1 }, everyS: 0 }] });
    expect(fx.elements).toContain('fire');
    // The element tints the shot inside the same layer budget.
    expect(fireSound(fx, half).layers).not.toEqual(fireSound(gunVoice(gun()), half).layers);
  });

  it('the reload is in parts timed to its length; a charge release grows with the charge', () => {
    const short = reloadSound(0.6, PISTOL), long = reloadSound(2, PISTOL);
    const last = (s: Sound) => Math.max(...s.layers.map((l) => l.at));
    expect(last(long)).toBeGreaterThan(last(short) * 2.5);
    expect(short.layers.length).toBeGreaterThanOrEqual(4);
    const charge = gunVoice(gun({ emitter: { kind: 'charge', chargeS: 1.5 } }));
    expect(lufs(fireSound(charge, half, 1))).toBeGreaterThan(lufs(fireSound(charge, half, 0)));
  });

  it('pickups: each known kind has its own motif; any new kind still sounds, the same every time', () => {
    const kinds = ['pip', 'shield', 'speed', 'damage', 'rapid', 'ammo', 'magnet', 'star', 'slow', 'score', 'nuke', 'overcharge'];
    const sigs = kinds.map((k) => JSON.stringify(pickupSound(k, half).layers.map((l) => [l.wave, Math.round(l.f0)])));
    expect(new Set(sigs).size).toBe(kinds.length);
    expect(pickupSound('timeWarp', half)).toEqual(pickupSound('timeWarp', half));
    expect(pickupSound('timeWarp', half).layers.length).toBeGreaterThan(1);
  });

  it('enemies have distinct idle voices; the bounce ping climbs with the bounce count', () => {
    const ids = (['chaser', 'shooter', 'shield', 'swarm', 'boss', 'sniper', 'bomber', 'charger', 'healer', 'splitter'] as EnemyKindName[]).map((k) => enemyIdentity(k)!);
    expect(new Set(ids.map((i) => `${i.f}|${i.wave}|${i.lfoHz}`)).size).toBe(ids.length);
    expect(bounceSound(4, half).layers[0]!.f0).toBeGreaterThan(bounceSound(1, half).layers[0]!.f0);
    expect(gunBuiltSound(1).layers.length).toBeGreaterThan(gunBuiltSound(0).layers.length);
  });
});

describe('music', () => {
  it('loops without a click at the seam and repeats its loop exactly', () => {
    const sr = 16000;
    const c = new Conductor();
    c.request({ mode: 'combat', act: 0, intensity: 0.7, phase: 1 });
    const notes = scheduleMusic(c, 10);
    const r = renderMix(notes.map((n) => ({ sound: n.sound, at: n.at })), { sr, seconds: 10 });
    const bus = r.buses.music[0];
    const barS = 16 * (60 / c.bpm() / 4);
    const typical = stepPercentile(bus, 0.999);
    for (const seam of [4 * barS, 8 * barS]) {
      const i = Math.round(seam * sr);
      expect(maxStep(bus, i - 48, i + 48)).toBeLessThan(typical * 2);
    }
    const bar = (b: number) => Array.from({ length: 16 }, (_, i) => musicStep(b * 16 + i, 0.7, ACTS[0]!, 'combat')).flat();
    expect(bar(9)).toEqual(bar(1)); // an exact 8-bar loop (4 chords, twice with variation)
    expect(bar(5)).not.toEqual(bar(1));
  });

  it('stems come in with intensity; the boss has every stem; calm has no drums; silence is silent', () => {
    expect(stemLevels('combat', 0.1)).toMatchObject({ drums: 0, lead: 0 });
    expect(stemLevels('combat', 0.75).drums).toBeGreaterThan(0);
    expect(stemLevels('combat', 0.75).lead).toBe(0);
    expect(stemLevels('combat', 0.95).lead).toBeGreaterThan(0);
    expect(Object.values(stemLevels('boss', 0.5)).every((v) => v > 0)).toBe(true);
    expect(stemLevels('calm', 1).drums).toBe(0);
    expect(Object.values(stemLevels('silent', 1)).every((v) => v === 0)).toBe(true);
  });

  it('changes wait for the bar line; rests are whole silent bars; a new act starts its loop', () => {
    const c = new Conductor();
    c.request({ mode: 'combat', act: 1, intensity: 0.7, phase: 1 });
    for (let i = 0; i < 5; i++) c.next();
    c.request({ mode: 'boss', act: 1, intensity: 0.9, phase: 1 });
    for (let i = 5; i < 16; i++) expect(c.next().target.mode).toBe('combat');
    c.rest(1);
    const bar = Array.from({ length: 16 }, () => c.next());
    expect(bar[0]!.barLine).toBe(true);
    expect(bar.every((s) => s.target.mode === 'silent' && s.notes.length === 0)).toBe(true);
    const nxt = c.next();
    expect(nxt.barLine && nxt.target.mode === 'boss').toBe(true);
    expect(c.palette().name).toBe('warden');
    // Acts differ in key and tempo.
    expect(new Set(ACTS.map((a) => a.progression[0]!.root)).size).toBe(ACTS.length);
    expect(ACTS[2]!.bpm).toBeGreaterThan(ACTS[0]!.bpm);
  });

  it('stays in a CPU budget: under 40 music layers alive at once at full boss intensity', () => {
    const c = new Conductor();
    c.request({ mode: 'boss', act: 2, intensity: 1, phase: 3 });
    const notes = scheduleMusic(c, 8);
    let worst = 0;
    for (let t = 0; t < 8; t += 0.01) {
      let live = 0;
      for (const n of notes) for (const l of n.sound.layers) if (n.at + l.at <= t && t < n.at + l.at + l.dur + 0.02) live++;
      worst = Math.max(worst, live);
    }
    console.info(`[audio] boss music: ${worst} layers alive at most`);
    expect(worst).toBeLessThan(40);
  });
});

describe('space', () => {
  it('quieter and darker with distance, panned to the right side, darker behind, cut by a wall', () => {
    const ear = [0, 1.6, 0] as const, fwd = [0, 0, -1] as const;
    const near = spatial(ear, fwd, [0, 1.6, -2]), far = spatial(ear, fwd, [0, 1.6, -30]);
    expect(far.gain).toBeLessThan(near.gain * 0.25);
    expect(far.lpHz).toBeLessThan(near.lpHz);
    expect(spatial(ear, fwd, [5, 1.6, 0]).pan).toBeGreaterThan(0.9);
    expect(spatial(ear, fwd, [-5, 1.6, 0]).pan).toBeLessThan(-0.9);
    expect(spatial(ear, fwd, [0, 1.6, 6]).lpHz).toBeLessThan(spatial(ear, fwd, [0, 1.6, -6]).lpHz);
    const open = spatial(ear, fwd, [0, 1.6, -10]), walled = spatial(ear, fwd, [0, 1.6, -10], true);
    expect(walled.gain).toBeLessThan(open.gain * 0.5);
    expect(walled.lpHz).toBeLessThanOrEqual(1100);
    expect(spatial(ear, fwd, [0, 1.6, -200]).gain).toBe(0);
    expect(segmentBlocked([0, 1, 0], [0, 1, -10], [{ min: [-1, 0, -6], max: [1, 3, -5] }])).toBe(true);
    expect(segmentBlocked([0, 1, 0], [0, 1, -10], [{ min: [3, 0, -6], max: [4, 3, -5] }])).toBe(false);
  });

  it('low health closes a filter over the world at two pips and more at one', () => {
    expect(lowHealthCutoff(5, true)).toBe(MASTER.lowHealthOpenHz);
    expect(lowHealthCutoff(2, true)).toBeLessThan(MASTER.lowHealthOpenHz);
    expect(lowHealthCutoff(1, true)).toBeLessThan(lowHealthCutoff(2, true));
    expect(lowHealthCutoff(1, false)).toBe(MASTER.lowHealthOpenHz);
    expect(lavaBubbleRate(2)).toBeGreaterThan(lavaBubbleRate(10));
    expect(lavaBubbleRate(100)).toBe(0);
  });
});

describe('voices and CPU', () => {
  it('no voice costs more than 40 WebAudio nodes; a storm never passes the budget plus the vital reserve', () => {
    for (const [name, s] of catalogue()) expect(nodeCost(s, true), name).toBeLessThanOrEqual(40);
    const lim = new VoiceLimiter();
    const rnd = seededRand(2);
    let peak = 0;
    // 60 enemies firing and dying over two seconds, with the player shooting.
    for (let i = 0; i < 2000; i++) {
      const t = i * 0.001;
      const kind = (['chaser', 'shooter', 'shield', 'swarm', 'sniper'] as EnemyKindName[])[i % 5]!;
      lim.admit(enemySound(kind, 'fire', rnd) ?? hitSound(5, rnd), t, `enemyFire:${kind}`);
      if (i % 30 === 0) lim.admit(killSound(kind, rnd), t, `kill:${kind}`);
      if (i % 60 === 0) lim.admit(fireSound(HEAVY, rnd), t, 'fire');
      peak = Math.max(peak, lim.active(t));
    }
    expect(peak).toBeLessThanOrEqual(MAX_VOICES + 16);
    expect(lim.stats.dropped).toBeGreaterThan(0);
    console.info(`[audio] storm: peak ${peak} layers, admitted ${lim.stats.admitted}, dropped ${lim.stats.dropped}, stolen ${lim.stats.stolen}`);
  });

  it('one key never stacks more than six at once (the oldest gives way)', () => {
    const lim = new VoiceLimiter();
    const s: Sound = { cat: 'enemy', priority: 3, layers: [{ src: 'osc', wave: 'sine', f0: 100, f1: 100, at: 0, dur: 5, vol: 0.1 }] };
    for (let i = 0; i < 10; i++) lim.admit(s, i * 0.01, 'same');
    expect(lim.active(0.2)).toBe(6);
    expect(lim.takeStolen()).toHaveLength(4);
  });
});

describe('settings', () => {
  it('round-trips master, music and sfx through injected storage; junk and errors read as defaults; the old mute key still counts', () => {
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    saveSettings(store, { master: 0.5, music: 0.2, sfx: 1, muted: true });
    expect(loadSettings(store)).toEqual({ master: 0.5, music: 0.2, sfx: 1, muted: true });
    map.set(SETTINGS_KEY, '{"master": 7, "music": "loud"}');
    expect(loadSettings(store)).toMatchObject({ master: 1, music: DEFAULT_SETTINGS.music });
    map.set(SETTINGS_KEY, 'not json');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    const old = new Map([['typeanygun.muted', '1']]);
    expect(loadSettings({ getItem: (k) => old.get(k) ?? null, setItem: () => {} }).muted).toBe(true);
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(broken, DEFAULT_SETTINGS)).not.toThrow();
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(1)).toBe(1);
    expect(sliderGain(0.5)).toBeLessThan(0.5);
    expect(busOf('fire')).toBe('weapons');
    expect(busOf('step')).toBe('player');
  });
});
