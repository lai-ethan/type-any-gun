// The new parts at their extremes, as typed and calibrated at the last room's budget:
// phasing shots stay inside the arena and expire, accelerating shots stop at their cap,
// airstrikes never pass the live-shot cap and a strike never calls another strike,
// and desperation stays finite at zero pips. Read-only checks on the sim.
import { describe, expect, it } from 'vitest';
import { budgetForRoom } from '../../src/balance/budget';
import { calibrate } from '../../src/balance/range';
import { matchRecipe } from '../../src/interpret/matcher';
import { LIMITS, STARTER, type Recipe } from '../../src/recipe/schema';
import { ACCEL_MAX, ACCEL_MAX_SPEED, FLIGHT_AIRDROP } from '../../src/sim/flight';
import { DT, Sim } from '../../src/sim/sim';
import type { Vec3 } from '../../src/sim/types';

const BOUNDS = { min: [-20, 0, -20] as Vec3, max: [20, 8, 20] as Vec3 };
const WALL = { min: [-2, 0, -8] as Vec3, max: [2, 4, -6] as Vec3 };
const HELD = { held: true, pressed: true, reload: false };
const EPS = 1e-6;

async function armed(text: string): Promise<Recipe> {
  return calibrate(await matchRecipe(text), budgetForRoom(8));
}

/** A sim with one wall and a few targets behind and beside it. */
function arena(r: Recipe): Sim {
  const sim = new Sim({ seed: 7, bounds: BOUNDS, solids: [WALL] });
  sim.setRecipe(r);
  for (const pos of [[0, 1.3, -12], [6, 1.3, -10], [-6, 1.3, -10], [0, 1.3, 12]] as Vec3[]) {
    sim.addTarget({ kind: 'dummy', pos, hp: 1e6, radius: 0.5 });
  }
  return sim;
}

const inside = (p: Vec3): boolean =>
  p[0] >= BOUNDS.min[0] - EPS && p[0] <= BOUNDS.max[0] + EPS && p[1] >= BOUNDS.min[1] - EPS
  && p[1] <= BOUNDS.max[1] + EPS && p[2] >= BOUNDS.min[2] - EPS && p[2] <= BOUNDS.max[2] + EPS;

describe('gun extremes in the sim', () => {
  it('phasing shots pass the wall but stay inside the arena, and expire', async () => {
    for (const text of ['phasing bouncy minigun', 'charged railgun that pierces walls']) {
      const r = await armed(text);
      expect(r.projectile.flight).toContain('phasing');
      const sim = arena(r);
      let maxAge = 0;
      for (let i = 0; i < Math.round(20 / DT); i++) {
        sim.step(HELD);
        for (const s of sim.shots) {
          expect(inside(s.pos)).toBe(true);
          maxAge = Math.max(maxAge, s.age);
        }
        expect(sim.liveShots).toBeLessThanOrEqual(LIMITS.maxLive);
      }
      // Nothing lives past its own lifetime (a small step of slack).
      expect(maxAge).toBeLessThanOrEqual(LIMITS.lifeS[1] + DT);
      // Let go: every shot is gone within the longest lifetime.
      const release = { held: false, pressed: false, reload: false };
      for (let i = 0; i < Math.round((LIMITS.lifeS[1] + 1) / DT); i++) sim.step(release);
      expect(sim.liveShots).toBe(0);
    }
  });

  it('accelerating shots stop at three times their launch speed, and never pass the speed cap', async () => {
    const r = await armed('accelerating fast sniper');
    expect(r.projectile.flight).toContain('accelerating');
    const sim = arena(r);
    const cap = Math.min(ACCEL_MAX * r.projectile.speed, ACCEL_MAX_SPEED);
    let fastest = 0;
    for (let i = 0; i < Math.round(10 / DT); i++) {
      sim.step(HELD);
      for (const s of sim.shots) fastest = Math.max(fastest, Math.hypot(...s.vel));
    }
    expect(fastest).toBeGreaterThan(r.projectile.speed);
    expect(fastest).toBeLessThanOrEqual(cap + 1e-6);
  });

  it('airstrike volleys stay under the live-shot cap, and a strike never calls another strike', async () => {
    let strikes = 0;
    for (const text of ['triple double shotgun that calls airstrikes', 'shotgun that fires smaller shotguns that call airstrikes',
      'piercing minigun with airstrikes', 'airstrike flamethrower']) {
      const r = await armed(text);
      const sim = arena(r);
      for (let i = 0; i < Math.round(10 / DT); i++) {
        sim.step(HELD);
        expect(sim.liveShots).toBeLessThanOrEqual(LIMITS.maxLive);
        for (const s of sim.shots) {
          expect(s.depth).toBeLessThanOrEqual(LIMITS.maxDepth);
          if (!(s.flightFlags & FLIGHT_AIRDROP) || s.depth === 1) continue;
          strikes++;
          // A strike's own rules spawn no strikes of their own.
          const nested = s.recipe.rules.some((x) => x.effect.child?.projectile.flight.includes('airdrop'));
          expect(nested).toBe(false);
        }
      }
    }
    expect(strikes).toBeGreaterThan(0);
  });

  it('desperation is finite and at most (1 + desperation)× at zero or fewer pips', () => {
    const r: Recipe = { ...STARTER, emitter: { ...STARTER.emitter, desperation: 1 } };
    const sim = arena(r);
    for (const pips of [0, -3, 1]) {
      sim.player.pips = pips;
      const f = sim.desperationFactor();
      expect(Number.isFinite(f)).toBe(true);
      expect(f).toBeCloseTo(2, 12);
    }
    sim.player.pips = 0;
    for (let i = 0; i < Math.round(2 / DT); i++) sim.step(HELD);
    for (const s of sim.shots) expect(Number.isFinite(s.damage)).toBe(true);
  });
});
