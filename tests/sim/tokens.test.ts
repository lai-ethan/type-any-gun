// Attack tokens (RunTune.attackTokens): only so many rushers make their run at once; the rest hold off.
// Volley gap (RunTune.volleyGapS): ranged enemies take turns instead of firing together.
import { describe, expect, it } from 'vitest';
import { DT, Sim } from '../../src/sim/sim';
import { TOKEN_HOLD_M, kindOf, spawnEnemy, tokenCost } from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

function sim(): Sim {
  const s = new Sim({ seed: 3, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
  s.player.pos = [0, 0, 0];
  s.player.invulnS = 1e9;
  return s;
}

const rushers = (s: Sim) => s.targets.filter((t) => t.alive && t.ai && tokenCost(kindOf(t)) > 0);

describe('attack tokens', () => {
  it('with a cap of two, at most two chasers make their run; the rest hold off', () => {
    const s = sim();
    worldOf(s).tune = { ...worldOf(s).tune, attackTokens: 2 };
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spawnEnemy(s, 'chaser', [Math.cos(a) * 14, 0, Math.sin(a) * 14], 1);
    }
    let closeMost = 0;
    for (let i = 0; i < Math.round(6 / DT); i++) {
      s.step(IDLE);
      const rs = rushers(s);
      const held = rs.filter((t) => t.ai!.token === true);
      expect(held.length).toBeLessThanOrEqual(2);
      // Ones without a token stay out near the hold band.
      const close = rs.filter((t) => t.ai!.token === false && Math.hypot(t.pos[0], t.pos[2]) < TOKEN_HOLD_M - 2.5).length;
      closeMost = Math.max(closeMost, close);
    }
    expect(closeMost).toBe(0);
  });

  it('with no cap (NEUTRAL_TUNE) every chaser comes in', () => {
    const s = sim();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spawnEnemy(s, 'chaser', [Math.cos(a) * 14, 0, Math.sin(a) * 14], 1);
    }
    for (let i = 0; i < Math.round(4 / DT); i++) s.step(IDLE);
    const near = rushers(s).filter((t) => Math.hypot(t.pos[0], t.pos[2]) < 4).length;
    expect(near).toBeGreaterThan(2);
  });
});

describe('volley gap', () => {
  it('four shooters never fire closer together than the gap', () => {
    const s = sim();
    worldOf(s).tune = { ...worldOf(s).tune, volleyGapS: 0.6 };
    for (let i = 0; i < 4; i++) spawnEnemy(s, 'shooter', [-6 + i * 4, 0, -15], 1);
    const times: number[] = [];
    for (let i = 0; i < Math.round(12 / DT); i++) {
      const ev: SimEvent[] = s.step(IDLE);
      if (ev.some((e) => e.t === 'enemyFire')) times.push(s.time);
    }
    expect(times.length).toBeGreaterThan(4);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(0.6 - 1e-6);
  });
});
