// A boss attack is never a surprise from off-screen: every told attack draws an 'incoming' floor
// line from the boss to the player's feet (the player sees it at their feet, whichever way they
// look), for as long as the tell lasts.

import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../src/game/progress/acts';
import { spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';
import type { FireInput } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

describe('boss tells reach the player', () => {
  for (const spec of BOSSES) {
    it(`${spec.name}: every tell draws a line from the boss to the player's feet`, () => {
      const s = new Sim({ seed: 2, bounds: { min: [-45, 0, -45], max: [45, 20, 45] }, solids: [] });
      worldOf(s).bossProgram = spec;
      s.player.pos = [9, 0, 14];
      s.player.invulnS = 1e9;
      const id = spawnEnemy(s, 'boss', [0, 0, 0], 1);
      const boss = s.targets.find((t) => t.id === id)!;
      let tells = 0, missing = 0;
      for (let i = 0; i < 60 * 60; i++) {
        if (i % 60 === 0 && i > 0) boss.hp = Math.max(1, boss.hp - boss.maxHp * 0.015);
        s.step(IDLE);
        const telling = [...worldOf(s).bosses.values()].some((b) => b.state === 'tell');
        if (!telling) continue;
        tells++;
        const p = s.player.pos;
        const line = worldOf(s).telegraphs.some((t) => t.kind === 'aim' && t.to && Math.hypot(t.to[0] - p[0], t.to[2] - p[2]) < 1.5
          && Math.hypot(t.pos[0] - boss.pos[0], t.pos[2] - boss.pos[2]) < 3);
        if (!line) missing++;
      }
      expect(tells).toBeGreaterThan(60);
      expect(missing).toBe(0);
    });
  }
});
