// Feedback sounds (hit ticks, crits, multi-kills, combo break, airdrop, phasing, charge ping, wind):
// pure parameter mapping in sounds.ts. Nothing here makes a sound; it checks the numbers.
import { describe, expect, it } from 'vitest';
import {
  airdropImpact, airdropWhistle, chargeFullPing, comboBreakSound, critSound, headshotSound, HIT_TICK_FULL, hitSound,
  hitTick, multiKillRoot, multiKillSound, phaseShimmer, VoiceLimiter, WIND_FROM, WIND_FULL, windParams, type Sound,
} from '../../src/game/audio/sounds';

const half = () => 0.5;

function expectSane(s: Sound): void {
  expect(s.layers.length).toBeGreaterThan(0);
  for (const l of s.layers) {
    expect(l.f0).toBeGreaterThanOrEqual(20);
    expect(l.f1).toBeGreaterThanOrEqual(20);
    expect(l.vol).toBeGreaterThan(0);
    expect(l.vol).toBeLessThanOrEqual(1);
    expect(l.dur).toBeGreaterThan(0);
    expect(l.at).toBeGreaterThanOrEqual(0);
    expect(l.at + l.dur).toBeLessThanOrEqual(2.7);
  }
}
/** Highest oscillator pitch (noise filter cutoffs left out). */
const highest = (s: Sound) => Math.max(...s.layers.filter((l) => l.src === 'osc').map((l) => Math.max(l.f0, l.f1)));
const longest = (s: Sound) => Math.max(...s.layers.map((l) => l.at + l.dur));
const loudest = (s: Sound) => Math.max(...s.layers.map((l) => l.vol));

describe('hit tick scales with damage', () => {
  it('is monotonic: more damage is lower, louder, longer and fuller', () => {
    let prev = hitTick(1);
    for (const d of [2, 5, 10, 25, 50, 100, HIT_TICK_FULL]) {
      const k = hitTick(d);
      expect(k.f).toBeLessThan(prev.f);
      expect(k.vol).toBeGreaterThan(prev.vol);
      expect(k.dur).toBeGreaterThan(prev.dur);
      expect(k.body).toBeGreaterThanOrEqual(prev.body);
      prev = k;
    }
    expect(hitTick(1).body).toBe(0);
    expect(hitTick(HIT_TICK_FULL).body).toBeCloseTo(1);
  });
  it('clamps beyond the scale and survives junk', () => {
    expect(hitTick(1e6)).toEqual(hitTick(HIT_TICK_FULL));
    expect(hitTick(0)).toEqual(hitTick(1));
    expect(hitTick(Number.NaN)).toEqual(hitTick(1));
    expect(hitTick(-5)).toEqual(hitTick(1));
  });
  it('heavy hits get more layers than scratches; all playable', () => {
    const light = hitSound(2, half), heavy = hitSound(100, half);
    expectSane(light); expectSane(heavy);
    expect(heavy.layers.length).toBeGreaterThan(light.layers.length);
    expect(heavy.priority).toBeGreaterThanOrEqual(light.priority);
  });
});

describe('crit and headshot', () => {
  it('a crit is distinct from a body hit of the same damage: a bright extra tone, higher priority', () => {
    const body = hitSound(20, half), crit = critSound(20, half);
    expectSane(crit);
    expect(highest(crit)).toBeGreaterThan(highest(body));
    expect(crit.layers.length).toBeGreaterThan(body.layers.length);
    expect(crit.priority).toBeGreaterThan(body.priority);
    expect(crit.cat).toBe('hit');
  });
  it('a headshot kill sting is vital (always admitted) and rings longer than a crit tick', () => {
    const h = headshotSound(half);
    expectSane(h);
    expect(h.priority).toBeGreaterThanOrEqual(3);
    expect(longest(h)).toBeGreaterThan(longest(critSound(20, half)));
  });
});

describe('multi-kill stings rise', () => {
  it('root climbs with the chain and caps at RAMPAGE', () => {
    for (let n = 3; n <= 7; n++) expect(multiKillRoot(n)).toBeGreaterThan(multiKillRoot(n - 1));
    expect(multiKillRoot(8)).toBe(multiKillRoot(7));
    expect(multiKillRoot(99)).toBe(multiKillRoot(7));
    expect(multiKillRoot(0)).toBe(multiKillRoot(2));
  });
  it('longer chains are higher and fuller; all vital and playable', () => {
    let prev = multiKillSound(2);
    for (let n = 3; n <= 7; n++) {
      const s = multiKillSound(n);
      expectSane(s);
      expect(s.priority).toBeGreaterThanOrEqual(3);
      expect(highest(s)).toBeGreaterThan(highest(prev));
      expect(s.layers.length).toBeGreaterThanOrEqual(prev.layers.length);
      prev = s;
    }
  });
});

describe('combo break', () => {
  it('falls in pitch and is louder for a longer chain (capped)', () => {
    const short = comboBreakSound(3), long = comboBreakSound(20);
    expectSane(short); expectSane(long);
    for (const l of short.layers) expect(l.f1).toBeLessThanOrEqual(l.f0);
    expect(loudest(long)).toBeGreaterThan(loudest(short));
    expect(comboBreakSound(500)).toEqual(comboBreakSound(20));
  });
});

describe('airdrop, phasing, charge ping', () => {
  it('the whistle lasts the fall (clamped) and falls in pitch', () => {
    expect(longest(airdropWhistle(1))).toBeCloseTo(1);
    expect(longest(airdropWhistle(0.01))).toBeCloseTo(0.15);
    expect(longest(airdropWhistle(10))).toBeCloseTo(2.5);
    const w = airdropWhistle(1);
    expectSane(w);
    expect(w.layers[0]!.f1).toBeLessThan(w.layers[0]!.f0);
  });
  it('impact, shimmer and ping are playable', () => {
    expectSane(airdropImpact(half));
    expectSane(phaseShimmer(half));
    expectSane(chargeFullPing({ pitch: 1 }));
    expect(chargeFullPing({ pitch: 1.4 }).layers[0]!.f0).toBeGreaterThan(chargeFullPing({ pitch: 0.8 }).layers[0]!.f0);
  });
});

describe('wind loop', () => {
  it('is silent at running speed and rises to full at slide-hop speed', () => {
    expect(windParams(0).vol).toBe(0);
    expect(windParams(WIND_FROM).vol).toBe(0);
    let prev = windParams(WIND_FROM);
    for (let s = WIND_FROM + 1; s <= WIND_FULL; s++) {
      const w = windParams(s);
      expect(w.vol).toBeGreaterThan(prev.vol);
      expect(w.filterHz).toBeGreaterThan(prev.filterHz);
      prev = w;
    }
    expect(windParams(40)).toEqual(windParams(WIND_FULL));
    expect(windParams(Number.NaN).vol).toBe(0);
    expect(windParams(WIND_FULL).vol).toBeLessThanOrEqual(0.2);
  });
});

describe('voice limiter', () => {
  it('admits every new sound shape, and vital stings even when the budget is full', () => {
    const lim = new VoiceLimiter(8);
    const all: Sound[] = [hitSound(10, half), critSound(10, half), multiKillSound(4), comboBreakSound(8),
      airdropWhistle(1), airdropImpact(half), phaseShimmer(half), chargeFullPing({ pitch: 1 })];
    for (const s of all) expect(s.layers.length).toBeLessThanOrEqual(16);
    // Fill the budget, then a vital multi-kill sting still gets through.
    expect(lim.admit(hitSound(100, half), 0, 'a')).toBe(true);
    expect(lim.admit(multiKillSound(7), 0.001, 'mk')).toBe(true);
    expect(lim.admit(headshotSound(half), 0.002, 'hs')).toBe(true);
  });
});
