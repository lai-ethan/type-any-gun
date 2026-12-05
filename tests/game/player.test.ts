import { describe, expect, it } from 'vitest';
import { PLAYER, stepPlayer, type MoveInput } from '../../src/game/player';
import { DT } from '../../src/sim/sim';
import type { AABB, PlayerState, Vec3 } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-15, 0, -15], max: [15, 20, 15] };
const STILL: MoveInput = { fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0 };

function player(pos: Vec3 = [0, 0, 0]): PlayerState {
  return { pos: [...pos], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 };
}

/** Steps `n` times with the same input. */
function run(p: PlayerState, m: Partial<MoveInput>, n: number, solids: AABB[] = []): void {
  for (let i = 0; i < n; i++) stepPlayer(p, { ...STILL, ...m }, solids, BOUNDS, DT);
}

const horiz = (p: PlayerState, from: Vec3) => Math.hypot(p.pos[0] - from[0], p.pos[2] - from[2]);

describe('stepPlayer', () => {
  it('walks at 7 m/s, yaw 0 facing -z', () => {
    const p = player();
    run(p, { fwd: 1 }, 60);
    expect(p.pos[2]).toBeCloseTo(-7, 1);
    expect(p.pos[0]).toBeCloseTo(0, 6);
    expect(p.pos[1]).toBe(0);
  });

  it('walks at 7 m/s diagonally too, and strafes right at yaw 0 along +x', () => {
    const p = player();
    run(p, { fwd: 1, right: 1 }, 60);
    expect(horiz(p, [0, 0, 0])).toBeCloseTo(7, 1);
    const q = player();
    run(q, { right: 1 }, 30);
    expect(q.pos[0]).toBeCloseTo(3.5, 1);
  });

  it('turns with yaw: yaw +90 degrees faces -x', () => {
    const p = player();
    run(p, { fwd: 1, yaw: Math.PI / 2 }, 60);
    expect(p.pos[0]).toBeCloseTo(-7, 1);
    expect(p.pos[2]).toBeCloseTo(0, 6);
  });

  it('sets aim from yaw and pitch as a unit vector', () => {
    const p = player();
    stepPlayer(p, { ...STILL, yaw: Math.PI / 2, pitch: Math.PI / 4 }, [], BOUNDS, DT);
    expect(p.aim[0]).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(p.aim[1]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(p.aim[2]).toBeCloseTo(0, 6);
    expect(Math.hypot(...p.aim)).toBeCloseTo(1, 9);
  });

  it('cannot pass a solid', () => {
    const wall: AABB = { min: [-5, 0, -3], max: [5, 3, -2] };
    const p = player();
    for (let i = 0; i < 120; i++) {
      stepPlayer(p, { ...STILL, fwd: 1 }, [wall], BOUNDS, DT);
      expect(p.pos[2]).toBeGreaterThanOrEqual(-2 + PLAYER.radius - 1e-9);
    }
    expect(p.pos[2]).toBeCloseTo(-2 + PLAYER.radius, 6);
  });

  it('cannot dash through a thin solid', () => {
    const wall: AABB = { min: [-5, 0, -1.3], max: [5, 3, -1.2] };
    const p = player();
    run(p, { dash: true }, 1, [wall]);
    run(p, {}, 60, [wall]);
    // The dash happened (a walk would not move) and stopped flush against the wall.
    expect(p.pos[2]).toBeCloseTo(-1.2 + PLAYER.radius, 6);
  });

  it('jumps to an apex of about 0.84 m and lands', () => {
    const p = player();
    let apex = 0;
    let wasAirborne = false;
    stepPlayer(p, { ...STILL, jump: true }, [], BOUNDS, DT);
    for (let i = 0; i < 120; i++) {
      stepPlayer(p, STILL, [], BOUNDS, DT);
      apex = Math.max(apex, p.pos[1]);
      if (p.airborne) wasAirborne = true;
    }
    expect(apex).toBeCloseTo(PLAYER.jumpSpeed ** 2 / (2 * PLAYER.gravity), 1);
    expect(apex).toBeGreaterThan(0.8);
    expect(apex).toBeLessThan(0.88);
    expect(wasAirborne).toBe(true);
    expect(p.pos[1]).toBe(0);
    expect(p.airborne).toBe(false);
  });

  it('cannot jump while airborne', () => {
    const p = player();
    run(p, { jump: true }, 1);
    run(p, {}, 10);
    const vy = p.vel[1];
    run(p, { jump: true }, 1);
    expect(p.vel[1]).toBeLessThan(vy);
  });

  it('dashes about 2.5 m and respects the cooldown', () => {
    const p = player();
    run(p, { dash: true }, 1);
    run(p, {}, 59);
    expect(horiz(p, [0, 0, 0])).toBeCloseTo(PLAYER.dashSpeed * PLAYER.dashS, 1);
    expect(horiz(p, [0, 0, 0])).toBeGreaterThan(2.4);
    expect(horiz(p, [0, 0, 0])).toBeLessThan(2.6);

    // 1.0 s after the first dash: still cooling down, so nothing happens.
    const at1: Vec3 = [p.pos[0], p.pos[1], p.pos[2]];
    run(p, { dash: true }, 1);
    run(p, {}, 30);
    expect(horiz(p, at1)).toBeCloseTo(0, 6);

    // 1.5 s after: ready again.
    run(p, { dash: true }, 1);
    run(p, {}, 30);
    expect(horiz(p, at1)).toBeGreaterThan(2.4);
  });

  it('dashes in the direction of movement', () => {
    const p = player();
    run(p, { right: 1, dash: true }, 1);
    run(p, { right: 1 }, 11);
    // 2.52 m of dash plus walking for the rest of the 0.2 s.
    expect(p.pos[0]).toBeGreaterThan(2.5);
    expect(Math.abs(p.pos[2])).toBeLessThan(1e-6);
  });

  it('stays inside the bounds', () => {
    const p = player();
    run(p, { fwd: 1, right: 1 }, 600);
    expect(p.pos[0]).toBeCloseTo(BOUNDS.max[0] - PLAYER.radius, 6);
    expect(p.pos[2]).toBeCloseTo(BOUNDS.min[2] + PLAYER.radius, 6);
    const q = player([0, 0, 14]);
    run(q, { fwd: -1, dash: true }, 1);
    run(q, { fwd: -1 }, 60);
    expect(q.pos[2]).toBeCloseTo(BOUNDS.max[2] - PLAYER.radius, 6);
    const r = player();
    r.vel[1] = 100;
    r.airborne = true;
    run(r, {}, 30);
    expect(r.pos[1] + PLAYER.height).toBeLessThanOrEqual(BOUNDS.max[1] + 1e-9);
  });

  it('keeps airborne correct: ground, air, on top of a solid, walking off it', () => {
    const crate: AABB = { min: [-1, 0, -1], max: [1, 0.5, 1] };
    const p = player([0, 2, 0]);
    run(p, {}, 1, [crate]);
    expect(p.airborne).toBe(true);
    run(p, {}, 60, [crate]);
    expect(p.pos[1]).toBeCloseTo(0.5, 9);
    expect(p.airborne).toBe(false);
    // Standing still on the crate stays grounded.
    run(p, {}, 30, [crate]);
    expect(p.airborne).toBe(false);
    expect(p.pos[1]).toBeCloseTo(0.5, 9);
    // Walk off the edge: airborne, then lands on the floor.
    let fell = false;
    for (let i = 0; i < 60; i++) {
      stepPlayer(p, { ...STILL, right: 1 }, [crate], BOUNDS, DT);
      if (p.airborne) fell = true;
    }
    expect(fell).toBe(true);
    expect(p.pos[1]).toBe(0);
    expect(p.airborne).toBe(false);
  });

  it('applies gravity at 18 m/s^2 in the air', () => {
    const p = player([0, 5, 0]);
    run(p, {}, 1);
    expect(p.vel[1]).toBeCloseTo(-PLAYER.gravity * DT, 9);
    expect(PLAYER.gravity).toBe(18);
  });

  it('keeps momentum from a recoil jump for a moment in the air', () => {
    const p = player([0, 1, 0]);
    p.vel[0] = 10;
    p.vel[1] = 6;
    run(p, {}, 1);
    expect(p.vel[0]).toBeGreaterThan(8);
  });
});
