// The "LAVA · MOVE" / "SPIKES · MOVE" notice comes once per stay, not once per hit: the sim's feed holds back a
// repeat of the same hazard within HAZARD_NOTICE_S (the HUD toasts each feed item).

import { describe, expect, it } from 'vitest';
import { HAZARD_NOTICE_S, LAVA_EVERY_S, LAVA_STEP_GRACE_S } from '../../src/sim/enemies';
import { DT, Sim } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';
import type { AABB } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-12, 0, -12], max: [12, 8, 12] };
const IDLE = { held: false, pressed: false, reload: false };

function notices(seconds: number): { notices: number; hurts: number } {
  const s = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
  s.player.pos = [0, 0, 0];
  s.player.pips = 99;
  const w = worldOf(s);
  w.hazards = [{ kind: 'lava', min: [-2, -2], max: [2, 2] }];
  let n = 0, hurts = 0;
  for (let i = 0; i < seconds / DT; i++) {
    for (const e of s.step(IDLE)) if (e.t === 'playerHurt') hurts++;
    n += w.feed.filter((f) => f.t === 'hazard').length;
  }
  return { notices: n, hurts };
}

describe('hazard notices', () => {
  it('standing in lava hurts again and again but says LAVA once per HAZARD_NOTICE_S', () => {
    // It glows LAVA_STEP_GRACE_S first, then burns at most every LAVA_EVERY_S (the judge's round: a health a second
    // in a lava moat was too much to read).
    const secs = HAZARD_NOTICE_S * 2.5;
    const { notices: n, hurts } = notices(secs);
    expect(hurts).toBe(Math.floor((secs - LAVA_STEP_GRACE_S) / LAVA_EVERY_S) + 1);
    expect(n).toBeLessThanOrEqual(3);
    expect(n).toBeGreaterThanOrEqual(1);
  });
});

describe('lava that is still coming in (inert) is shown but does not burn', () => {
  it('an inert strip never hurts; the same strip armed does', () => {
    for (const inert of [true, false]) {
      const s = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
      s.player.pos = [0, 0, 0];
      worldOf(s).hazards = [{ kind: 'lava', min: [-2, -2], max: [2, 2], ...(inert ? { inert: true } : {}) }];
      let hurts = 0;
      for (let i = 0; i < 60; i++) for (const e of s.step(IDLE)) if (e.t === 'playerHurt') hurts++;
      expect(hurts > 0).toBe(!inert);
    }
  });
});
