import { describe, expect, it } from 'vitest';
import { Spring } from '../../src/game/render/spring';

/** Steps `s` seconds at `dt`; returns the largest |x - target| seen after `after` seconds. */
function run(sp: Spring, s: number, dt: number, after = Infinity): number {
  let worst = 0;
  const n = Math.round(s / dt);
  for (let i = 1; i <= n; i++) {
    sp.step(dt);
    if (i * dt >= after - 1e-9) worst = Math.max(worst, Math.abs(sp.x - sp.target));
  }
  return worst;
}

describe('Spring', () => {
  it('starts at rest at 0', () => {
    const sp = new Spring(320, 22);
    expect(sp.x).toBe(0);
    expect(sp.v).toBe(0);
    expect(sp.target).toBe(0);
  });

  it('settles to its target within 1% in under 1 s at 320/22', () => {
    const sp = new Spring(320, 22);
    sp.target = 1;
    // From 0.9 s on (and through 2 s) it stays within 1% of the target.
    expect(run(sp, 2, 1 / 60, 0.9)).toBeLessThan(0.01);
  });

  it('kick displaces, then returns to the target', () => {
    const sp = new Spring(320, 22);
    sp.kick(5);
    expect(sp.v).toBe(5);
    let peak = 0;
    for (let i = 0; i < 6; i++) { sp.step(1 / 60); peak = Math.max(peak, sp.x); }
    expect(peak).toBeGreaterThan(0.05);
    expect(run(sp, 1, 1 / 60, 0.9)).toBeLessThan(0.01 * peak);
  });

  it('is stable at dt 1/30', () => {
    const sp = new Spring(320, 22);
    sp.target = 1;
    expect(run(sp, 2, 1 / 30, 1)).toBeLessThan(0.01);
    sp.kick(10);
    run(sp, 2, 1 / 30);
    expect(Number.isFinite(sp.x)).toBe(true);
    expect(Math.abs(sp.x - 1)).toBeLessThan(0.01);
  });

  it('stays stable for every recoil feel, even across a long frame', () => {
    for (const [k, d] of [[320, 22], [140, 14], [60, 6]] as const) {
      const sp = new Spring(k, d);
      sp.target = -0.5;
      sp.kick(3);
      sp.step(0.25);
      run(sp, 4, 1 / 30);
      expect(Math.abs(sp.x + 0.5)).toBeLessThan(0.01);
    }
  });

  it('ignores a zero, negative or non-finite dt', () => {
    const sp = new Spring(320, 22);
    sp.kick(1);
    sp.step(0); sp.step(-1); sp.step(Number.NaN);
    expect(sp.x).toBe(0);
    expect(sp.v).toBe(1);
  });
});
