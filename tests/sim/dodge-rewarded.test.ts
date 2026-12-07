// Standing still is punished and moving is rewarded (the judge: "a bot that never dodged cleared whole acts at full
// health"). Shooters and bombers aim at where the player IS (a readable orb with travel time, a shell with a ground
// ring), so a player who keeps moving is missed and one who stands is hit; act II's chasers come in from the side of
// the view; a boss keeps its distance (a blade at its side still sees it whole) and winds its touch up a full second.

import { describe, expect, it } from 'vitest';
import { DT, Sim, type SimConfig } from '../../src/sim/sim';
import {
  BOMB_LEAD, BOSS_GAP_EXTRA, CONTACT_WINDUP_S, FLANK_FROM_ROOM, MIN_GAP, PLAYER_RADIUS, SHOOTER_LEAD, spawnEnemy,
} from '../../src/sim/enemies';
import type { FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
function sim(over: Partial<SimConfig> = {}): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [], ...over });
  s.player.pos = [0, 0, 0];
  return s;
}
const byId = (s: Sim, id: number): Target => s.targets.find((t) => t.id === id)!;
const xz = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Seconds of a shooter at 11 m firing at a player who stands, or strafes across its line at `speed`: pips lost. */
function shooterHits(speed: number, kind: 'shooter' | 'bomber', seconds = 20): number {
  const s = sim();
  spawnEnemy(s, kind, [0, 0, -11], 3);
  let lost = 0;
  let dir = 1;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    // A strafe back and forth across the line of fire (a flip every 1.5 s), like a player circling.
    if (i % Math.round(1.5 / DT) === 0) dir = -dir;
    s.player.vel = [speed * dir, 0, 0];
    s.player.pos = [s.player.pos[0] + speed * dir * DT, 0, 0];
    const before = s.player.pips;
    const ev: SimEvent[] = s.step(IDLE);
    void ev;
    lost += Math.max(0, before - s.player.pips);
    if (s.player.pips <= 1) s.player.pips = 5;
  }
  return lost;
}

describe('ranged fire is aimed at where the player is', () => {
  it('a shooter and a bomber do not lead: a strafing player is missed, a standing one is hit', () => {
    expect(SHOOTER_LEAD).toBe(0);
    expect(BOMB_LEAD).toBe(0);
    for (const kind of ['shooter', 'bomber'] as const) {
      const still = shooterHits(0, kind);
      const moving = shooterHits(7, kind);
      expect(still, kind).toBeGreaterThanOrEqual(3);
      expect(moving, kind).toBeLessThanOrEqual(Math.floor(still / 3));
    }
  });
});

describe('flankers', () => {
  it("from act II a share of chasers walk round to the side of the player's view before they close", () => {
    let flankers = 0;
    let sideways = 0;
    for (let k = 0; k < 12; k++) {
      const s = sim({ seed: 10 + k });
      s.player.aim = [0, 0, -1];
      s.player.invulnS = 1e9;
      const t = byId(s, spawnEnemy(s, 'chaser', [0, 0, -24], FLANK_FROM_ROOM));
      if (!t.ai!.flank) continue;
      flankers++;
      // Walk it in until it is within lunge range; where does it come from?
      for (let i = 0; i < Math.round(8 / DT) && xz(t.pos, s.player.pos) > 6.5; i++) { s.player.invulnS = 1e9; s.step(IDLE); }
      const bearing = Math.abs(t.pos[0]) / Math.max(1e-6, xz(t.pos, s.player.pos));
      if (bearing > 0.6) sideways++;
    }
    expect(flankers).toBeGreaterThanOrEqual(3);
    expect(sideways).toBeGreaterThanOrEqual(Math.ceil(flankers * 0.7));
  });

  it("act I's chasers come straight in", () => {
    for (let k = 0; k < 12; k++) {
      const s = sim({ seed: 10 + k });
      const t = byId(s, spawnEnemy(s, 'chaser', [0, 0, -24], FLANK_FROM_ROOM - 1));
      expect(t.ai!.flank ?? 0).toBe(0);
    }
  });
});

describe('a boss up close', () => {
  it('keeps BOSS_GAP_EXTRA more room than other enemies and winds its touch up a full second', () => {
    expect(CONTACT_WINDUP_S.boss).toBeGreaterThanOrEqual(1);
    const s = sim();
    s.player.pos = [0, 0, 0];
    const t = byId(s, spawnEnemy(s, 'boss', [0, 0, -6], 6));
    let closest = Infinity;
    for (let i = 0; i < Math.round(10 / DT); i++) {
      s.player.invulnS = 1e9;
      // The player walks into it.
      s.player.pos = [s.player.pos[0], 0, s.player.pos[2] - 4 * DT];
      s.step(IDLE);
      closest = Math.min(closest, xz(t.pos, s.player.pos));
    }
    expect(closest).toBeGreaterThanOrEqual(PLAYER_RADIUS + t.radius + MIN_GAP + BOSS_GAP_EXTRA - 0.35);
  });
});
