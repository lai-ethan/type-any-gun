// The shield enemy is taught, not sprung: none before act I's fourth room (an elite's included), and the run's first
// one says how to beat it in a banner, once.
import { describe, expect, it } from 'vitest';
import { composeRoom, makeRng, type ActNumber } from '../../src/game/progress/index';
import { LESSONS, Run } from '../../src/game/run';
import { spawnEnemy } from '../../src/sim/enemies';
import { fakeHud, makeSim } from './fakes';

describe('the shield enemy', () => {
  it('never comes before act I room 4, in a fight or an elite room', () => {
    for (let seed = 0; seed < 400; seed++) {
      for (const step of [0, 1, 2]) {
        for (const node of ['fight', 'elite', 'challenge'] as const) {
          const plan = composeRoom(makeRng(seed), { act: 1 as ActNumber, step, node });
          expect(plan.rows.some((r) => r.kind === 'shield'), `seed ${seed} step ${step} ${node}`).toBe(false);
        }
      }
    }
  });

  it('its first arrival in a run shows SHIELD · HIT IT FROM BEHIND OR BREAK IT, once', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(9, 0);
    await run.answer('pistol');
    run.debugJump(1, 'fight', 3);
    run.sim.player.invulnS = 1e9;
    const p = run.sim.player.pos;
    spawnEnemy(run.sim, 'shield', [p[0], 0, p[2] - 12], 4);
    run.update();
    expect(run.takeLessons()).toEqual([LESSONS.shield]);
    expect(LESSONS.shield).toEqual({ label: 'SHIELD', blurb: 'HIT IT FROM BEHIND OR BREAK IT' });
    spawnEnemy(run.sim, 'shield', [p[0] + 3, 0, p[2] - 12], 4);
    run.update();
    expect(run.takeLessons()).toEqual([]);
  }, 60_000);
});
