// Hit reactions: a real hit from the player's gun staggers an enemy (it stumbles for a moment), a
// heavy one also shoves it back along the shot. Bosses do not stagger; mini-bosses barely.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, Sim } from '../../src/sim/sim';
import { ENEMY_STATS, HEAVY_HIT_FRAC, HIT_STAGGER_S, spawnEnemy } from '../../src/sim/enemies';
import type { FireInput, Target } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const PRESS: FireInput = { held: true, pressed: true, reload: false };

function setup(damage: number, kind: 'chaser' | 'boss' = 'chaser', rank?: 'miniboss'): { s: Sim; t: Target } {
  const s = new Sim({ seed: 1, bounds: { min: [-40, 0, -40], max: [40, 20, 40] }, solids: [] });
  s.setRecipe(normalize({ ...STARTER, projectile: { ...STARTER.projectile, damage, speed: 200 }, emitter: { ...STARTER.emitter, spreadDeg: 0 } }));
  s.player.pos = [0, 0, 0];
  s.player.invulnS = 1e9;
  const id = spawnEnemy(s, kind, [0, 0, -14], 1, rank);
  const t = s.targets.find((x) => x.id === id)!;
  t.hp = t.maxHp = 1e6;
  // Let it get up to speed toward the player.
  for (let i = 0; i < 40; i++) s.step(IDLE);
  return { s, t };
}

function aimAt(s: Sim, t: Target): void {
  const dx = t.pos[0], dy = t.pos[1] - EYE_HEIGHT, dz = t.pos[2];
  const l = Math.hypot(dx, dy, dz);
  s.player.aim = [dx / l, dy / l, dz / l];
}

const hSpeed = (t: Target) => Math.hypot(t.vel[0], t.vel[2]);

describe('hit stagger', () => {
  it('a hit slows a charging chaser for HIT_STAGGER_S, then it runs again', () => {
    const { s, t } = setup(10);
    t.hp = t.maxHp = 40;
    const before = hSpeed(t);
    expect(before).toBeGreaterThan(ENEMY_STATS.chaser.speed * 0.8);
    aimAt(s, t);
    let hit = false;
    for (let i = 0; i < 10 && !hit; i++) hit = s.step(i === 0 ? PRESS : IDLE).some((e) => e.t === 'hit');
    expect(hit).toBe(true);
    let min = Infinity;
    for (let i = 0; i < Math.round(HIT_STAGGER_S / DT); i++) { s.step(IDLE); min = Math.min(min, hSpeed(t)); }
    expect(min).toBeLessThan(before * 0.6);
    for (let i = 0; i < 40; i++) s.step(IDLE);
    expect(hSpeed(t)).toBeGreaterThan(before * 0.8);
  });

  it(`a heavy hit (${HEAVY_HIT_FRAC * 100}% of its hp or more) shoves it back along the shot`, () => {
    const { s, t } = setup(30);
    t.hp = t.maxHp = 40;
    const z0 = t.pos[2];
    aimAt(s, t);
    for (let i = 0; i < 10; i++) s.step(i === 0 ? PRESS : IDLE);
    // It was running at the player (+z); the shove sends it back (-z) at first.
    expect(t.pos[2]).toBeLessThan(z0 + 0.5);
  });

  it('a boss does not stagger', () => {
    const { s, t } = setup(10, 'boss');
    const before = hSpeed(t);
    aimAt(s, t);
    for (let i = 0; i < 10; i++) s.step(i === 0 ? PRESS : IDLE);
    expect(t.staggerS ?? 0).toBe(0);
    expect(hSpeed(t)).toBeGreaterThan(before * 0.7);
  });
});
