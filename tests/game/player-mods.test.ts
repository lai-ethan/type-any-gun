// The player controller reading the sim's PlayerMods (src/sim/buffs.ts through syncToSim):
// speed boosts, higher and extra jumps, low gravity, gliding, a jetpack, dash boosts and
// resets; and the movement edges it hands the sim for the gun's movement triggers.

import { describe, expect, it } from 'vitest';
import { PLAYER, motionOf, stepPlayer, syncToSim, type MoveInput } from '../../src/game/player';
import { STARTER, normalize } from '../../src/recipe/schema';
import { buff } from '../../src/sim/buffs';
import { DT, Sim } from '../../src/sim/sim';
import { neutralMods, type AABB, type PlayerMods, type PlayerState } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-50, 0, -50], max: [50, 40, 50] };
const STILL: MoveInput = { fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0, crouch: false };

function player(mods?: Partial<PlayerMods>): PlayerState {
  const p: PlayerState = { pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 };
  if (mods) p.mods = { ...neutralMods(), ...mods };
  return p;
}

function run(p: PlayerState, m: Partial<MoveInput>, n: number): void {
  for (let i = 0; i < n; i++) stepPlayer(p, { ...STILL, ...m }, [], BOUNDS, DT);
}

/** Highest the feet get from a standing jump held for `holdSteps`, then released. */
function apex(p: PlayerState, extra: (i: number) => Partial<MoveInput> = () => ({})): number {
  let top = 0;
  for (let i = 0; i < 240; i++) {
    stepPlayer(p, { ...STILL, jump: i < 30, ...extra(i) }, [], BOUNDS, DT);
    top = Math.max(top, p.pos[1]);
  }
  return top;
}

describe('PlayerMods in stepPlayer', () => {
  it('neutral mods change nothing', () => {
    const a = player();
    const b = player({});
    run(a, { fwd: 1, jump: true }, 40);
    run(b, { fwd: 1, jump: true }, 40);
    expect(b.pos).toEqual(a.pos);
  });

  it('speedMul raises the run speed', () => {
    const p = player({ speedMul: 1.5 });
    run(p, { fwd: 1 }, 30);
    expect(Math.hypot(p.vel[0], p.vel[2])).toBeCloseTo(PLAYER.speed * 1.5, 5);
  });

  it('jumpMul jumps higher; gravityMul below 1 jumps higher still and floats down', () => {
    const base = apex(player());
    expect(apex(player({ jumpMul: 1.3 }))).toBeGreaterThan(base * 1.5);
    expect(apex(player({ gravityMul: 0.5 }))).toBeGreaterThan(base * 1.8);
  });

  it('airJumps: a second press in the air jumps again (double jump), once per airJumps', () => {
    const p = player({ airJumps: 1 });
    const presses = (i: number) => ({ jump: i < 15 || (i >= 18 && i < 25) || (i >= 28 && i < 32) });
    let top = 0;
    let jumps = 0;
    for (let i = 0; i < 200; i++) {
      stepPlayer(p, { ...STILL, ...presses(i) }, [], BOUNDS, DT);
      jumps += motionOf(p).events.filter((e) => e.t === 'jump').length;
      top = Math.max(top, p.pos[1]);
    }
    expect(jumps).toBe(2);
    expect(top).toBeGreaterThan(apex(player()) * 1.3);
  });

  it('glide caps the fall speed while jump is held', () => {
    const p = player({ glide: true });
    p.pos[1] = 20; p.airborne = true;
    run(p, { jump: true }, 60);
    expect(p.vel[1]).toBeGreaterThanOrEqual(-PLAYER.glideFallSpeed - 1e-9);
    expect(motionOf(p).flying).toBe(true);
  });

  it('jetpack climbs while jump is held and fuel lasts, then falls', () => {
    const p = player({ jetpack: 40 });
    const top = apex(p, (i) => ({ jump: i < 120 }));
    expect(top).toBeGreaterThan(apex(player()) * 3);
    expect(motionOf(p).jetFuel).toBeLessThan(PLAYER.jetFuelS);
  });

  it('dashMul dashes farther; a dashResets bump ends the cooldown', () => {
    const a = player();
    const b = player({ dashMul: 1.5 });
    run(a, { dash: true }, 1); run(a, {}, 9);
    run(b, { dash: true }, 1); run(b, {}, 9);
    expect(Math.abs(b.pos[2])).toBeGreaterThan(Math.abs(a.pos[2]) * 1.3);
    const c = player({});
    run(c, { dash: true }, 1);
    run(c, {}, 1);
    expect(motionOf(c).dashCooldown).toBeGreaterThan(0.5);
    c.mods!.dashResets++;
    run(c, {}, 1);
    expect(motionOf(c).dashCooldown).toBe(0);
  });
});

describe('syncToSim', () => {
  it('hands the step\'s movement edges to the sim and takes the sim\'s mods back', () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    sim.setRecipe(normalize(STARTER));
    const me = player();
    stepPlayer(me, { ...STILL, jump: true }, [], BOUNDS, DT);
    syncToSim(me, sim.player);
    expect(sim.player.motion?.jumped).toBe(true);
    buff(sim, 'speed', 5, 1);
    sim.step({ held: false, pressed: false, reload: false });
    syncToSim(me, sim.player);
    expect(me.mods?.speedMul).toBeGreaterThan(1.2);
    stepPlayer(me, STILL, [], BOUNDS, DT);
    syncToSim(me, sim.player);
    expect(sim.player.motion?.jumped).toBe(false);
  });
});
