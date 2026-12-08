// A melee swing is one arc in front of the eye: everything whose body reaches into it is cut at once
// (side by side, at the edge of reach, a flier looked up at), nothing behind or outside it is. An
// enemy under the crosshair out of reach is lunged at over a few steps and cut where the lunge ends.
// A spear reaches further than a sword. A gun with a bayonet stabs what is in its reach instead of shooting.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { EYE_HEIGHT, MELEE_REACH_M, Sim } from '../../src/sim/sim';
import { BAYONET_MIN_DAMAGE, LUNGE_STEPS } from '../../src/sim/melee';
import type { FireInput, SimEvent, Target } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function blade(over: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'melee', count: 3, spreadDeg: 60, rate: 1.4, ...over },
    projectile: { ...STARTER.projectile, shape: 'shard', size: 0.35, speed: 40, lifeS: 0.3, damage: 40, flight: ['piercing'] } });
}

function sim(r: Recipe): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
  s.setRecipe(r);
  s.player.pos = [0, 0, 0];
  s.player.aim = [0, 0, -1];
  s.player.invulnS = 1e9;
  return s;
}

function dummy(s: Sim, pos: [number, number, number], radius = 0.5): Target {
  const id = s.addTarget({ kind: 'chaser', pos, hp: 1000, radius });
  return s.targets.find((x) => x.id === id)!;
}

function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...s.step(input));
  return out;
}

describe('a melee swing', () => {
  it('cuts two enemies side by side in one swing, and says so with one swing event', () => {
    const s = sim(blade());
    const a = dummy(s, [-1, 1, -2.2]);
    const b = dummy(s, [1, 1, -2.2]);
    const ev = run(s, PRESS, 1);
    expect(a.hp).toBeLessThan(1000);
    expect(b.hp).toBeLessThan(1000);
    const sw = ev.filter((e) => e.t === 'swing');
    expect(sw).toHaveLength(1);
    expect(sw[0]!.t === 'swing' && sw[0]!.hits).toBe(2);
    // Nothing is left flying.
    expect(s.shots.length).toBe(0);
  });

  it('reaches the edge of its reach, not past it', () => {
    const s = sim(blade());
    const edge = dummy(s, [0, 1, -(MELEE_REACH_M + 0.4)]);
    run(s, PRESS, 1);
    // In reach: cut on the press, no lunge.
    expect(s.player.pos[2]).toBe(0);
    expect(edge.hp).toBeLessThan(1000);
    const t = sim(blade({ lunge: 0 }));
    // Past reach and off to the side (outside the lunge cone): untouched.
    const far = dummy(t, [3, 1, -(MELEE_REACH_M + 1.5)]);
    run(t, PRESS, 12);
    expect(far.hp).toBe(1000);
  });

  it('cuts a flier the player looks up at, but nothing behind', () => {
    const s = sim(blade());
    const flier = dummy(s, [0, 4.2, -2]);
    const behind = dummy(s, [0, 1, 1.5]);
    const dy = flier.pos[1] - EYE_HEIGHT;
    const l = Math.hypot(dy, 2);
    s.player.aim = [0, dy / l, -2 / l];
    run(s, PRESS, 1);
    expect(flier.hp).toBeLessThan(1000);
    expect(behind.hp).toBe(1000);
  });

  it('a level swing reaches up over the head (a flier on a crate, a carrier above), never further out', () => {
    const s = sim(blade());
    // A shooter hovering 2.6 m over the eye, 2 m out: a level swing cuts it (the overhead arc), no looking up.
    const over = dummy(s, [0, EYE_HEIGHT + 2.6, -2], 0.45);
    // Far up (a sniper on a tower) it does not.
    const high = dummy(s, [1, EYE_HEIGHT + 6, -1.5], 0.45);
    run(s, PRESS, 1);
    expect(over.hp).toBeLessThan(1000);
    expect(high.hp).toBe(1000);
    // Below the aim the band is what it was: a level swing does not reach the floor 3 m down.
    const t = sim(blade({ lunge: 0 }));
    const low = dummy(t, [0, EYE_HEIGHT - 3.6, -2], 0.3);
    run(t, PRESS, 1);
    expect(low.hp).toBe(1000);
  });

  it('lunges at an enemy under the crosshair out of reach, over a few steps, and cuts it where it lands', () => {
    const s = sim(blade());
    const t = dummy(s, [0, 1, -6.5]);
    const first = run(s, PRESS, 1);
    expect(t.hp).toBe(1000);
    // Carried, not teleported: part way after a couple of steps.
    expect(first.some((e) => e.t === 'playerMove')).toBe(false);
    run(s, IDLE, 2);
    const mid = s.player.pos[2];
    expect(mid).toBeLessThan(-0.2);
    run(s, IDLE, LUNGE_STEPS);
    expect(s.player.pos[2]).toBeLessThan(mid);
    expect(t.hp).toBeLessThan(1000);
  });

  it('a spear reaches further than a sword', () => {
    const sword = sim(blade({ lunge: 0 }));
    const sp = sim(blade({ lunge: 0, reach: 5, spreadDeg: 8 }));
    // Off the crosshair just enough that no lunge picks it, but inside both arcs' width.
    const a = dummy(sword, [0.3, 1, -5]);
    const b = dummy(sp, [0.3, 1, -5]);
    run(sword, PRESS, 1);
    run(sp, PRESS, 1);
    // The spear cuts it from where it stands; the sword has to lunge in for it first.
    expect(b.hp).toBeLessThan(1000);
    expect(sp.player.pos[2]).toBe(0);
    expect(a.hp).toBe(1000);
    run(sword, IDLE, 12);
    expect(sword.player.pos[2]).toBeLessThan(-0.5);
    expect(a.hp).toBeLessThan(1000);
  });
});

describe('a bayonet', () => {
  const shotgun = (): Recipe => normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'spread', count: 8, spreadDeg: 25, rate: 1.2, magazine: 6, bayonet: 1 },
    projectile: { ...STARTER.projectile, damage: 8, lifeS: 0.8 } });

  it('stabs an enemy in reach instead of shooting, spending no shell', () => {
    const s = sim(shotgun());
    const t = dummy(s, [0, 1.4, -1.8]);
    const ev = run(s, PRESS, 1);
    expect(1000 - t.hp).toBeGreaterThanOrEqual(BAYONET_MIN_DAMAGE);
    expect(s.ammo).toBe(6);
    expect(ev.some((e) => e.t === 'swing')).toBe(true);
    expect(s.shots.length).toBe(0);
  });

  it('shoots as usual when nothing is in reach', () => {
    const s = sim(shotgun());
    dummy(s, [0, 1.4, -12]);
    run(s, PRESS, 1);
    expect(s.ammo).toBe(5);
    expect(s.shots.length).toBe(8);
  });
});
