// A struggling player's lifeline (run.ts PITY_*): once a room, a hit that leaves one health drops a health pickup at
// the player's feet, but only for a player whose last rooms cost them PITY_LOST or more. A player who dodges well
// (about a health a room) never gets it, so it lifts the first-time player without lifting the skilled one.

import { describe, expect, it } from 'vitest';
import { PITY_LOST, PITY_ROOMS, Run } from '../../src/game/run';
import { hitPlayer } from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { SimEvent } from '../../src/sim/types';
import { fakeHud, makeSim } from './fakes';

async function hurtTo1(lostBefore: number[], boss = false): Promise<{ pips: number; again: number }> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(5, 0);
  await run.answer('pistol');
  run.debugJump(2, boss ? 'boss' : 'fight', 2);
  (run as unknown as { lostByRoom: number[] }).lostByRoom = lostBefore;
  const s = run.sim;
  const w = worldOf(s);
  const pips = () => w.drops.filter((d) => d.kind === 'pip' && Math.hypot(d.pos[0] - s.player.pos[0], d.pos[2] - s.player.pos[2]) < 1.3).length;
  const hit = () => {
    const ev: SimEvent[] = [];
    s.player.invulnS = 0;
    hitPlayer(s, ev);
    run.onSimEvents(ev);
  };
  s.player.pips = 2;
  run.progress = { ...run.progress, health: { ...run.progress.health, pips: 2 } };
  const before = pips();
  hit();
  expect(s.player.pips).toBe(1);
  const first = pips() - before;
  // A second time down to one in the same room: no second lifeline.
  w.drops.length = 0;
  s.player.pips = 2;
  run.progress = { ...run.progress, health: { ...run.progress.health, pips: 2 } };
  hit();
  return { pips: first, again: pips() };
}

describe('the lifeline', () => {
  it(`drops once a room for a player who lost ${PITY_LOST}+ health over the last ${PITY_ROOMS} rooms, boss rooms included`, async () => {
    expect(await hurtTo1([2, 2])).toEqual({ pips: 1, again: 0 });
    expect((await hurtTo1([0, 1, 3], true)).pips).toBe(1);
  });

  it('never for a player who has been losing about a health a room', async () => {
    expect((await hurtTo1([1, 1])).pips).toBe(0);
    expect((await hurtTo1([5, 0, 1])).pips).toBe(0);
    expect((await hurtTo1([])).pips).toBe(0);
  });
});
