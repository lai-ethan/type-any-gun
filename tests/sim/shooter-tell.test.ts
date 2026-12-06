// A shooter's orb is telegraphed: a wind-up ring under it for SHOOTER_TELL_S before each shot.

import { describe, expect, it } from 'vitest';
import { Sim } from '../../src/sim/sim';
import { SHOOTER_TELL_S, spawnEnemy } from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { FireInput } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

describe('shooter wind-up', () => {
  it('every orb a shooter fires was preceded by a lunge-ring telegraph on it within SHOOTER_TELL_S', () => {
    const s = new Sim({ seed: 3, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
    s.player.pos = [0, 0, 0];
    s.player.invulnS = 1e9;
    const id = spawnEnemy(s, 'shooter', [0, 0, -16], 1);
    let tellAt = -1;
    let shots = 0;
    for (let i = 0; i < 60 * 10; i++) {
      const ev = s.step(IDLE);
      for (const e of ev) {
        if (e.t === 'enemyFire' && e.target === id) {
          shots++;
          expect(tellAt, `shot ${shots} had a wind-up`).toBeGreaterThanOrEqual(0);
          expect(s.time - tellAt).toBeLessThanOrEqual(SHOOTER_TELL_S + 0.05);
          expect(s.time - tellAt).toBeGreaterThanOrEqual(SHOOTER_TELL_S - 0.1);
          tellAt = -1;
        }
      }
      const t = worldOf(s).telegraphs.find((g) => g.kind === 'lunge' && g.source === id);
      if (t && tellAt < 0) tellAt = s.time;
    }
    expect(shots).toBeGreaterThanOrEqual(3);
  });
});
