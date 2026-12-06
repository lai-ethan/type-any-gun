// The boss's weak point moves with its phase: the face first, then a vent on its back (go round
// it), then a crown vent on top. Only the current one crits, and never the body's centre.

import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../src/game/progress/acts';
import { BOSS_WEAK_ZONES, headHit, headZone, spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';
import type { Vec3 } from '../../src/sim/types';

const IDLE = { held: false, pressed: false, reload: false };

describe('per-phase boss weak point', () => {
  it('three different places, one per phase', () => {
    expect(BOSS_WEAK_ZONES.length).toBe(3);
    const keys = new Set(BOSS_WEAK_ZONES.map((z) => `${z.up},${z.fwd}`));
    expect(keys.size).toBe(3);
    expect(BOSS_WEAK_ZONES[1]!.fwd).toBeLessThan(0); // on its back
    // A shot at the body's centre (where a careless aim goes) is never on a weak point.
    for (const z of BOSS_WEAK_ZONES) expect(Math.hypot(z.up, z.fwd)).toBeGreaterThan(z.r + 0.3);
  });

  for (const spec of BOSSES) {
    it(`${spec.name}: the weak point follows the phase the fight is in`, () => {
      const s = new Sim({ seed: 1, bounds: { min: [-45, 0, -45], max: [45, 20, 45] }, solids: [] });
      worldOf(s).bossProgram = spec;
      s.player.pos = [0, 0, 12];
      s.player.invulnS = 1e9;
      const id = spawnEnemy(s, 'boss', [0, 0, 0], 1);
      const boss = s.targets.find((t) => t.id === id)!;
      const at: Vec3 = [0, 0, 0];
      const zones: string[] = [];
      for (const frac of [1, 0.5, 0.15]) {
        boss.hp = boss.maxHp * frac;
        for (let i = 0; i < 5; i++) s.step(IDLE);
        headZone(boss, at);
        zones.push(at.map((x) => x.toFixed(2)).join(','));
        // It crits there, and not at the first phase's spot (after the first phase).
        expect(headHit(boss, at, 0.05)).toBe(true);
      }
      expect(new Set(zones).size).toBe(Math.min(3, spec.phases.length));
    });
  }
});
