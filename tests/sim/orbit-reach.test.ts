// An orbit ring guards the player: whatever stands close enough to strike them
// (enemies.ts minDist, plus contact slack) is cut by the ring as it passes.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize } from '../../src/recipe/schema';
import { Sim } from '../../src/sim/sim';
import { spawnEnemy } from '../../src/sim/enemies';
import type { FireInput } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

describe('orbit ring reach', () => {
  for (const kind of ['chaser', 'swarm', 'shield', 'splitter', 'charger'] as const) {
    it(`${kind}: one that comes in to strike is hit by a three-shot ring`, () => {
      const s = new Sim({ seed: 2, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
      s.setRecipe(normalize({
        ...STARTER,
        emitter: { ...STARTER.emitter, count: 3, rate: 0.2 },
        projectile: { ...STARTER.projectile, flight: ['orbiting', 'piercing'], speed: 6, lifeS: 20, damage: 1 },
      }));
      s.player.invulnS = 1e9;
      s.step(PRESS);
      const id = spawnEnemy(s, kind, [0, 0, -10], 1);
      const t = s.targets.find((x) => x.id === id)!;
      t.hp = t.maxHp = 1e6;
      let hits = 0;
      for (let i = 0; i < 60 * 8; i++) for (const e of s.step(IDLE)) if (e.t === 'hit' && e.target === id) hits++;
      expect(hits, kind).toBeGreaterThan(2);
    });
  }
});
