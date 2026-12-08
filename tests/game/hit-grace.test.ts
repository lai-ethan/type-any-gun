// The per-hit grace as the browser build has it: the real Run (its room tune: burst grace, the boss window) and the
// real Sim, stepped the way main.ts steps them (sim.step, then run.onSimEvents and run.update), while everything that
// can hurt lands on the player at once and every step: an orb on them, a blast on them, a touching charger, lava under
// their feet. In an ordinary room a health never follows another within a second; in a boss room one health goes at
// most every BOSS_MIN_GAP_S; every health lost says what took it (the HUD's "HIT · …").

import { describe, expect, it } from 'vitest';
import { Run, BOSS_BURST_WINDOW_S, CORE_BURST_WINDOW_S, MERCY_AFTER, MERCY_WINDOW_S, WARDEN_BURST_WINDOW_S } from '../../src/game/run';
import { DT } from '../../src/sim/sim';
import { spawnEnemy, spawnOrb } from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { fakeHud, makeSim } from './fakes';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
/**
 * The least time between two health lost in a boss room (the earlier builders' 2.5-3 s; 2.1 since the late bosses'
 * shells and snipers wait their turn and the grace after a hit: three hits still take 4.2 s or more).
 */
const BOSS_MIN_GAP_S = 2.1;

type Pressure = 'orbs' | 'blasts' | 'contact' | 'lava' | 'all';

async function pummel(act: 1 | 2 | 3, type: 'fight' | 'boss', pressure: Pressure, seconds = 40, keepAlive = false): Promise<{ t: number; cause?: string }[]> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(7, 0);
  await run.answer('pistol');
  run.debugJump(act, type, 2);
  const sim = run.sim;
  const w = worldOf(sim);
  const lost: { t: number; cause?: string }[] = [];
  // Everything stays alive and close: a charger glued to the player, lava under them.
  if (pressure === 'contact' || pressure === 'all') for (let i = 0; i < 4; i++) spawnEnemy(sim, 'charger', [Math.cos(i) * 0.9, 0, Math.sin(i) * 0.9], 1);
  for (let i = 0; i < Math.round(seconds / DT) && sim.player.pips > 0 && run.state.phase !== 'dead'; i++) {
    const p = sim.player.pos;
    // Topped up before it can fall (the act's own enemies come too): only the spacing of the hits is measured.
    if (keepAlive && sim.player.pips <= 2) sim.player.pips = 5;
    if (pressure === 'lava' || pressure === 'all') w.hazards = [{ kind: 'lava', min: [p[0] - 2, p[2] - 2], max: [p[0] + 2, p[2] + 2] }];
    if (pressure === 'orbs' || pressure === 'all') spawnOrb(sim, p[0] + 0.6, p[1] + 1, p[2], -3, 0, 0);
    if (pressure === 'blasts' || pressure === 'all') w.blasts.push({ pos: [p[0], p[1] + 0.5, p[2]], radius: 2, leftS: 0, damage: 0, src: 'BOMB' });
    if (pressure === 'contact' || pressure === 'all') for (const t of sim.targets) if (t.alive && t.kind !== 'boss' && t.kind !== 'dummy') { t.pos[0] = p[0] + 0.8; t.pos[2] = p[2]; }
    const events: SimEvent[] = sim.step(IDLE);
    for (const e of events) if (e.t === 'playerHurt' && !e.absorbed) lost.push({ t: sim.time, cause: e.cause });
    run.onSimEvents(events);
    run.update();
  }
  return lost;
}

const gaps = (xs: { t: number }[]) => xs.slice(1).map((x, i) => x.t - xs[i]!.t);
const show = (xs: { t: number; cause?: string }[]) => xs.map((x) => `${x.t.toFixed(2)} ${x.cause ?? '?'}`).join(', ');

describe('hit grace in the browser build (overlapping hits through the real Run)', () => {
  it(`the boss rooms' windows are ${BOSS_MIN_GAP_S} s or more (a boss takes at most a health every ${BOSS_MIN_GAP_S}-3 s)`, () => {
    for (const s of [BOSS_BURST_WINDOW_S, CORE_BURST_WINDOW_S, WARDEN_BURST_WINDOW_S]) expect(s).toBeGreaterThanOrEqual(BOSS_MIN_GAP_S);
  });

  for (const act of [1, 2, 3] as const) {
    it(`act ${act} ordinary room: never two health within a second, whatever lands at once; each loss names its cause`, async () => {
      for (const pr of ['all', 'orbs', 'blasts', 'contact', 'lava'] as const) {
        const lost = await pummel(act, 'fight', pr, 30);
        expect(lost.length, `${pr}: ${show(lost)}`).toBeGreaterThanOrEqual(3);
        for (const g of gaps(lost)) expect(g, `act ${act} ${pr}: ${show(lost)}`).toBeGreaterThanOrEqual(1 - 1e-6);
        for (const x of lost) expect(x.cause, `act ${act} ${pr}: ${show(lost)}`).toMatch(/^[A-Z]+$/);
        // Past MERCY_AFTER health lost in the room, one health in MERCY_WINDOW_S at most (no room takes four quickly).
        for (const g of gaps(lost).slice(MERCY_AFTER - 1)) expect(g, `act ${act} ${pr} after ${MERCY_AFTER}: ${show(lost)}`).toBeGreaterThanOrEqual(MERCY_WINDOW_S - 1e-6);
      }
    }, 60_000);

    it(`act ${act} boss room: at most a health every ${BOSS_MIN_GAP_S} s under everything at once`, async () => {
      const lost = await pummel(act, 'boss', 'all', 30);
      expect(lost.length, show(lost)).toBeGreaterThanOrEqual(3);
      for (const g of gaps(lost)) expect(g, `act ${act} boss: ${show(lost)}`).toBeGreaterThanOrEqual(BOSS_MIN_GAP_S - 1e-6);
    }, 60_000);
  }

  it('lava burns at most a health every 2 s', async () => {
    for (const act of [1, 3] as const) {
      // The room's own enemies come too (act III's denser rooms would end the run first: the player is kept alive):
      // only the lava's burns are spaced 2 s.
      const lost = await pummel(act, 'fight', 'lava', 30, true);
      const lava = lost.filter((x) => x.cause === 'LAVA');
      // Act III's rushers (four at once since the pacing round) take most of the room's grace slots once the mercy rule
      // is on, so the lava lands at least twice there (it was three times in both acts).
      expect(lava.length, show(lost)).toBeGreaterThanOrEqual(act === 1 ? 3 : 2);
      expect(lost.length, show(lost)).toBeGreaterThanOrEqual(3);
      for (const g of gaps(lava)) expect(g, show(lost)).toBeGreaterThanOrEqual(2 - 1e-6);
    }
  }, 60_000);
});
