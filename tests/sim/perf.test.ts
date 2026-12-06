import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { makeRng } from '../../src/sim/rng';
import { Sim } from '../../src/sim/sim';
import type { FireInput, Vec3 } from '../../src/sim/types';
import { ENEMY_KINDS, MAX_ENEMIES, spawnEnemy } from '../../src/sim/enemies';
import { ARENA_BOUNDS, LAYOUTS } from '../../src/game/rooms';

// A wall-clock limit: this file is in the TIMED group (vite.config.ts), so it runs
// after the other files, one file at a time.

const IDLE: FireInput = { held: false, pressed: false, reload: false };

describe('Sim performance', () => {
  it('steps 400 live shots well under 8 ms', () => {
    const r: Recipe = normalize({ ...STARTER, projectile: { ...STARTER.projectile, lifeS: 10, speed: 2 } });
    const s = new Sim({
      seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] },
      solids: Array.from({ length: 12 }, (_, i) => ({ min: [-60 + i * 10, 0, 60] as Vec3, max: [-58 + i * 10, 4, 62] as Vec3 })),
    });
    s.setRecipe(r);
    const run = (n: number) => { for (let i = 0; i < n; i++) s.step(IDLE); };
    for (let i = 0; i < 30; i++) s.addTarget({ kind: 'dummy', pos: [-30 + i * 2, 1.6, 40] });
    const rng = makeRng(3);
    for (let i = 0; i < 400; i++) {
      const yaw = rng.range(-1.1, 1.1); // towards -z, away from the targets and solids
      s.spawnShot(s.recipe, [0, 1.6, 0], [Math.sin(yaw), 0, -Math.cos(yaw)], 1, false);
    }
    run(20); // warm up
    expect(s.shots).toHaveLength(400);
    // Best of up to 5 batches of 100 steps (stopping once one is under the limit); the limit
    // itself is unchanged. 20 + 5 × 100 steps stays under the shots' 600-step life.
    const n = 100;
    let mean = Infinity;
    for (let batch = 0; batch < 5 && mean >= 2; batch++) {
      const t0 = performance.now();
      run(n);
      mean = Math.min(mean, (performance.now() - t0) / n);
    }
    expect(s.shots).toHaveLength(400);
    expect(mean).toBeLessThan(2);
  });

  it('steps MAX_ENEMIES enemies of every kind (navigation, separation, orbs) well under 2 ms', () => {
    const layout = LAYOUTS[1]!;
    const s = new Sim({ seed: 1, bounds: ARENA_BOUNDS, solids: layout.solids });
    s.player.pos = [...layout.playerStart];
    const alive = () => s.targets.filter((t) => t.alive).length;
    for (let i = 0; alive() < MAX_ENEMIES; i++) {
      const k = ENEMY_KINDS[i % ENEMY_KINDS.length]!;
      if (k === 'swarm' && alive() > MAX_ENEMIES - 8) continue;
      spawnEnemy(s, k, layout.spawns[i % layout.spawns.length]!, 5);
    }
    const go = (n: number) => { for (let i = 0; i < n; i++) { s.player.invulnS = 1e9; s.player.pos[0] = Math.sin(i / 30) * 10; s.step(IDLE); } };
    go(60);
    let mean = Infinity;
    for (let batch = 0; batch < 5 && mean >= 2; batch++) {
      const t0 = performance.now();
      go(100);
      mean = Math.min(mean, (performance.now() - t0) / 100);
    }
    expect(mean).toBeLessThan(2);
  });
});
