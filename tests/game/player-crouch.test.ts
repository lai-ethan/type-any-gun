// Crouch (hold C/V): a lower eye and a slower walk, and the motion flags the gun's onCrouch and
// whileCrouching read (syncToSim). No new movement: a crouch is a crouch.

import { describe, expect, it } from 'vitest';
import { PLAYER, motionOf, stepPlayer, syncToSim, type MoveInput } from '../../src/game/player';
import type { AABB, PlayerState } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-30, 0, -30], max: [30, 20, 30] };
const DT = 1 / 60;
const fresh = (): PlayerState => ({ pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 });
const input = (over: Partial<MoveInput> = {}): MoveInput => ({ fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0, ...over });

describe('crouch', () => {
  it('holding crouch lowers the eye and walks at crouchSpeed', () => {
    const p = fresh();
    for (let i = 0; i < 60; i++) stepPlayer(p, input({ fwd: 1, crouch: true }), [], BOUNDS, DT);
    expect(Math.hypot(p.vel[0], p.vel[2])).toBeCloseTo(PLAYER.crouchSpeed, 3);
    expect(motionOf(p).eyeOffset).toBeLessThan(-0.4);
  });

  it('the press is an edge (onCrouch once), the hold a state (whileCrouching) on the ground only', () => {
    const me = fresh();
    const sp = fresh();
    stepPlayer(me, input({ crouch: true }), [], BOUNDS, DT);
    syncToSim(me, sp);
    expect(sp.motion!.crouched).toBe(true);
    expect(sp.motion!.crouching).toBe(true);
    stepPlayer(me, input({ crouch: true }), [], BOUNDS, DT);
    syncToSim(me, sp);
    expect(sp.motion!.crouched).toBe(false);
    expect(sp.motion!.crouching).toBe(true);
    stepPlayer(me, input({ crouch: false }), [], BOUNDS, DT);
    syncToSim(me, sp);
    expect(sp.motion!.crouching).toBe(false);
    // In the air a held crouch is not "crouching".
    me.airborne = true;
    me.pos[1] = 5;
    stepPlayer(me, input({ crouch: true }), [], BOUNDS, DT);
    syncToSim(me, sp);
    expect(sp.motion!.crouched).toBe(true);
    expect(sp.motion!.crouching).toBe(false);
  });
});
