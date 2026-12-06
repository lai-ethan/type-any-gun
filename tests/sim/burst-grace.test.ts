// The burst grace: RunTune.burstPips / burstWindowS cap the pips a player can lose in a short
// window (Act I: never most of the health in a couple of seconds). Each hit still costs a pip;
// past the cap the player is invulnerable until the oldest hit in the window has aged out.

import { describe, expect, it } from 'vitest';
import { DT, Sim } from '../../src/sim/sim';
import { PLAYER_INVULN_S, hitPlayer, spawnEnemy } from '../../src/sim/enemies';
import { worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };

function sim(): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
  s.player.pos = [0, 0, 0];
  return s;
}

/** Hits the player every step it can be hit for `seconds`; returns the sim times pips were lost. */
function pummel(s: Sim, seconds: number): number[] {
  const lost: number[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const ev: SimEvent[] = [];
    const before = s.player.pips;
    hitPlayer(s, ev);
    if (s.player.pips < before) lost.push(s.time);
    s.step(IDLE);
    if (s.player.pips <= 0) break;
  }
  return lost;
}

const worstWindow = (times: number[], w: number) => Math.max(0, ...times.map((t) => times.filter((x) => x >= t - 1e-9 && x < t + w - 1e-9).length));

describe('burst grace on incoming damage', () => {
  it('neutral tune: one pip every PLAYER_INVULN_S, as before', () => {
    const s = sim();
    s.player.pips = 50;
    worldOf(s).tune.maxPips = 50;
    const lost = pummel(s, 4.5);
    expect(lost.length).toBe(Math.floor(4.5 / PLAYER_INVULN_S) + 1);
  });

  it('burstPips 2 over 4 s: never more than two pips lost in any 4 s, under constant pressure', () => {
    const s = sim();
    s.player.pips = 50;
    worldOf(s).tune.maxPips = 50;
    worldOf(s).tune.burstPips = 2;
    worldOf(s).tune.burstWindowS = 4;
    const lost = pummel(s, 20);
    expect(worstWindow(lost, 4)).toBe(2);
    // Still costly: about a pip every two seconds.
    expect(lost.length).toBeGreaterThanOrEqual(9);
  });

  it('a full health bar (5 pips) lasts at least 8 s against a crowd of chasers in Act I terms', () => {
    const s = sim();
    worldOf(s).tune.burstPips = 2;
    worldOf(s).tune.burstWindowS = 4;
    for (let i = 0; i < 5; i++) spawnEnemy(s, 'chaser', [Math.cos(i) * 1.2, 0, Math.sin(i) * 1.2], 1);
    let t = 0;
    while (s.player.pips > 0 && t < 30) { s.step(IDLE); t += DT; }
    expect(t).toBeGreaterThanOrEqual(8);
  });

  it('an elite room in Act I terms (an elite and four foes on the player) still loses at most 2 pips in any 4 s', () => {
    const s = sim();
    worldOf(s).tune.burstPips = 2;
    worldOf(s).tune.burstWindowS = 4;
    spawnEnemy(s, 'chaser', [0, 0, -1.2], 1, 'elite');
    for (let i = 0; i < 2; i++) spawnEnemy(s, 'chaser', [Math.cos(i * 2) * 1.5, 0, Math.sin(i * 2) * 1.5], 1);
    for (let i = 0; i < 2; i++) spawnEnemy(s, 'shooter', [Math.cos(i * 2 + 1) * 8, 0, Math.sin(i * 2 + 1) * 8], 1);
    const lost: number[] = [];
    let t = 0;
    while (s.player.pips > 0 && t < 30) {
      const before = s.player.pips;
      s.step(IDLE);
      t += DT;
      for (let k = 0; k < before - s.player.pips; k++) lost.push(s.time);
    }
    expect(worstWindow(lost, 4)).toBeLessThanOrEqual(2);
    // Five pips cannot go in under about 8 s however hard the room hits.
    expect(t).toBeGreaterThanOrEqual(8);
  });
});
