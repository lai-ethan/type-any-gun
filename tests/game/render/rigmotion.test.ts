import { describe, expect, it } from 'vitest';
import {
  deathStyle, easeWeight, ENEMY_STATES, gaitAdvance, gaitAmplitude, hipAngle, hitShove, kneeAngle, leanFor, LEAN_MAX, planted,
  registerEnemyState, shoveStrength, strideM, zeroPose, type Gait, type StatePose,
} from '../../../src/game/render/rigmotion';

const G: Gait = { legM: 0.55, ampWalk: 0.35, ampRun: 0.6, runSpeed: 6, knee: 0.9, bob: 0.05 };

/** Walks the body at `speed` for `s` seconds at `hz`; returns the worst slip (m) of a planted sole. */
function slip(speed: number, hz: number, s = 3, offset = 0): number {
  const dt = 1 / hz;
  let x = 0, phase = 0.3, worst = 0, anchor: number | null = null;
  const amp = gaitAmplitude(G, speed);
  for (let i = 0; i < s * hz; i++) {
    const d = speed * dt;
    x += d;
    phase = gaitAdvance(G, phase, d, amp, dt);
    const sole = x + G.legM * Math.sin(hipAngle(phase, amp, offset));
    if (planted(phase, offset)) {
      if (anchor === null) anchor = sole;
      worst = Math.max(worst, Math.abs(sole - anchor));
    } else anchor = null;
  }
  return worst;
}

describe('gait', () => {
  it('planted feet do not slide, at a walk and a run, at 30, 60 and 144 Hz, for both legs', () => {
    for (const speed of [0.8, 2.5, 6, 9]) {
      for (const hz of [30, 60, 144]) {
        for (const off of [0, Math.PI]) {
          // A frame's worth of travel is the most a sole can be off (it plants mid-frame).
          expect(slip(speed, hz, 3, off), `${speed} m/s @${hz}Hz`).toBeLessThan(speed / hz + 1e-3);
        }
      }
    }
  });

  it('steps get longer and quicker with speed, and the feet come together standing still', () => {
    const a1 = gaitAmplitude(G, 1), a2 = gaitAmplitude(G, 6);
    expect(strideM(G, a2)).toBeGreaterThan(strideM(G, a1));
    expect(gaitAmplitude(G, 0)).toBe(0);
    let p = 1.2;
    for (let i = 0; i < 120; i++) p = gaitAdvance(G, p, 0, 0, 1 / 60);
    expect(Math.abs(p - Math.round(p / Math.PI) * Math.PI)).toBeLessThan(0.01);
  });

  it('the hip angle is continuous through the cycle and the knee bends only in the swing', () => {
    const amp = 0.5;
    let prev = hipAngle(0, amp);
    for (let ph = 0.001; ph < 4 * Math.PI; ph += 0.001) {
      const h = hipAngle(ph, amp);
      expect(Math.abs(h - prev)).toBeLessThan(0.01);
      prev = h;
      if (planted(ph)) expect(kneeAngle(G, ph, amp)).toBe(0);
      else expect(kneeAngle(G, ph, amp)).toBeLessThanOrEqual(0);
    }
  });
});

describe('lean and hit reactions', () => {
  it('leans into acceleration and into a turn, never past LEAN_MAX', () => {
    const o = { pitch: 0, roll: 0 };
    expect(leanFor(10, 0, 0, o).pitch).toBeGreaterThan(0);
    expect(leanFor(-10, 0, 0, o).pitch).toBeLessThan(0);
    expect(Math.abs(leanFor(1e6, 50, 50, o).pitch)).toBeLessThanOrEqual(LEAN_MAX);
    expect(Math.abs(o.roll)).toBeLessThanOrEqual(LEAN_MAX);
    expect(leanFor(0, NaN, 1, o).roll).toBe(0);
  });

  it('a hit on the front leans it back, from its left leans it right', () => {
    const o = { pitch: 0, roll: 0, twist: 0 };
    // Facing +z (0 rad); hit from in front (z = +1).
    hitShove(0, 1, 0, 0, 0, 1, o);
    expect(o.pitch).toBeLessThan(-0.9);
    // Its left is +x when facing +z; hit from there shoves it toward -x (right): roll < 0.
    hitShove(1, 0, 0, 0, 0, 1, o);
    expect(o.roll).toBeLessThan(-0.9);
    expect(shoveStrength(100, 100, true)).toBeGreaterThan(shoveStrength(5, 100, false));
  });
});

describe('deaths and states', () => {
  it('picks a death by cause', () => {
    const plain = { crit: false, blast: false, energy: false };
    expect(deathStyle(true, false, plain, 0.9)).toBe('boss');
    expect(deathStyle(false, true, { ...plain, blast: true }, 0.9)).toBe('blast');
    expect(deathStyle(false, true, { ...plain, crit: true }, 0.9)).toBe('headpop');
    expect(deathStyle(false, true, { ...plain, energy: true }, 0.9)).toBe('dissolve');
    expect(deathStyle(false, true, plain, 0.9)).toBe('collapse');
    expect(deathStyle(false, false, plain, 0.9)).toBe('crash');
  });

  it('has a pose for every new state, keyed by name, and new ones register in one line', () => {
    for (const k of ['dance', 'polymorph', 'fear', 'launched', 'frozen', 'burning', 'shocked', 'charmed', 'marked', 'shrunk', 'grown', 'floating']) {
      expect(ENEMY_STATES.has(k), k).toBe(true);
    }
    registerEnemyState('test-wobble', { status: 'wobble', tint: null, priority: 0, pose: (_t, w, o) => { o.roll += w; } });
    const o: StatePose = zeroPose({} as StatePose);
    ENEMY_STATES.get('test-wobble')!.pose(0, 0.5, o);
    expect(o.roll).toBe(0.5);
  });

  it('state weights ease in and out without a pop, at any frame rate', () => {
    for (const hz of [30, 60, 144]) {
      let w = 0, prev = 0;
      for (let i = 0; i < hz; i++) { w = easeWeight(w, true, 1 / hz); expect(w - prev).toBeLessThan(0.3); prev = w; }
      expect(w).toBeGreaterThan(0.99);
    }
  });
});
