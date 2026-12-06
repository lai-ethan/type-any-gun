import { describe, expect, it } from 'vitest';
import { PLAYER, motionOf, resetMotion, stepPlayer, syncToSim, type MoveEvent, type MoveInput } from '../../src/game/player';
import { DT } from '../../src/sim/sim';
import type { AABB, PlayerState, Vec3 } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-15, 0, -15], max: [15, 20, 15] };
const STILL: MoveInput = { fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0, crouch: false };

function player(pos: Vec3 = [0, 0, 0]): PlayerState {
  return { pos: [...pos], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 };
}

/** Steps `n` times with the same input; returns every movement event. */
function run(p: PlayerState, m: Partial<MoveInput>, n: number, solids: AABB[] = [], bounds: AABB = BOUNDS): MoveEvent[] {
  const out: MoveEvent[] = [];
  for (let i = 0; i < n; i++) {
    stepPlayer(p, { ...STILL, ...m }, solids, bounds, DT);
    out.push(...motionOf(p).events);
  }
  return out;
}

const horiz = (p: PlayerState, from: Vec3 = [0, 0, 0]) => Math.hypot(p.pos[0] - from[0], p.pos[2] - from[2]);
const hSpeed = (p: PlayerState) => Math.hypot(p.vel[0], p.vel[2]);
const count = (ev: MoveEvent[], t: MoveEvent['t']) => ev.filter((e) => e.t === t).length;
/** Steps in the air until the player lands (at most 2 s). */
function untilLanded(p: PlayerState, m: Partial<MoveInput>): MoveEvent[] {
  const ev: MoveEvent[] = [];
  for (let i = 0; i < 120 && (i === 0 || p.airborne); i++) ev.push(...run(p, m, 1));
  return ev;
}

describe('stepPlayer: ground', () => {
  it('reaches the 8.5 m/s run in under 0.1 s, yaw 0 facing -z', () => {
    const p = player();
    run(p, { fwd: 1 }, 5);
    expect(hSpeed(p)).toBeCloseTo(PLAYER.speed, 6);
    expect(p.vel[2]).toBeLessThan(0);
    run(p, { fwd: 1 }, 55);
    expect(p.pos[2]).toBeLessThan(-8);
    expect(p.pos[2]).toBeGreaterThan(-8.5);
    expect(p.pos[0]).toBeCloseTo(0, 6);
    expect(p.pos[1]).toBe(0);
  });

  it('stops within 0.1 s of letting go and reverses within 0.15 s', () => {
    const p = player();
    run(p, { fwd: 1 }, 30);
    run(p, {}, 6);
    expect(hSpeed(p)).toBe(0);
    const q = player();
    run(q, { right: 1 }, 30);
    run(q, { right: -1 }, 9);
    expect(q.vel[0]).toBeCloseTo(-PLAYER.speed, 6);
  });

  it('runs at 8.5 m/s diagonally too, and strafes right at yaw 0 along +x', () => {
    const p = player();
    run(p, { fwd: 1, right: 1 }, 30);
    expect(hSpeed(p)).toBeCloseTo(PLAYER.speed, 6);
    const q = player();
    run(q, { right: 1 }, 30);
    expect(q.pos[0]).toBeGreaterThan(4);
    expect(q.pos[2]).toBeCloseTo(0, 9);
  });

  it('turns with yaw: yaw +90 degrees faces -x', () => {
    const p = player();
    run(p, { fwd: 1, yaw: Math.PI / 2 }, 60);
    expect(p.pos[0]).toBeLessThan(-8);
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

  it('crouch-walks at 4 m/s when slow', () => {
    const p = player();
    run(p, { fwd: 1, crouch: true }, 30);
    expect(hSpeed(p)).toBeCloseTo(PLAYER.crouchSpeed, 6);
    expect(motionOf(p).sliding).toBe(false);
  });
});

describe('stepPlayer: collisions and bounds', () => {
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
    expect(p.pos[2]).toBeCloseTo(-1.2 + PLAYER.radius, 6);
  });

  it('stays inside whatever bounds it is given (no fixed arena size)', () => {
    for (const half of [15, 40]) {
      const b: AABB = { min: [-half, 0, -half], max: [half, 20, half] };
      const p = player();
      run(p, { fwd: 1, right: 1 }, 60 * Math.ceil(half / 4), [], b);
      expect(p.pos[0]).toBeCloseTo(b.max[0] - PLAYER.radius, 6);
      expect(p.pos[2]).toBeCloseTo(b.min[2] + PLAYER.radius, 6);
    }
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
    run(p, {}, 30, [crate]);
    expect(p.airborne).toBe(false);
    let fell = false;
    for (let i = 0; i < 60; i++) {
      stepPlayer(p, { ...STILL, right: 1 }, [crate], BOUNDS, DT);
      if (p.airborne) fell = true;
    }
    expect(fell).toBe(true);
    expect(p.pos[1]).toBe(0);
    expect(p.airborne).toBe(false);
  });
});

describe('stepPlayer: steps and ledges', () => {
  // Three steps of 0.7 m, 1.4 m deep, climbing along -z, then a 2.8 m-high top.
  const stairs: AABB[] = [0, 1, 2].map((i) => ({ min: [-2, 0, -2 - (i + 1) * 1.4], max: [2, (i + 1) * 0.7, -2 - i * 1.4] }));
  stairs.push({ min: [-2, 0, -12], max: [2, 2.8, -6.2] });

  it('with jump held, runs up a stair of 0.7 m steps without stopping or losing speed', () => {
    const p = player([0, 0, 0]);
    run(p, { fwd: 1 }, 12, stairs); // up to speed, not yet at the stairs
    let slowest = Infinity;
    for (let i = 0; i < 60; i++) {
      run(p, { fwd: 1, jump: true }, 1, stairs);
      if (p.pos[2] > -7) slowest = Math.min(slowest, Math.abs(p.vel[2]));
    }
    expect(p.pos[1]).toBeCloseTo(2.8, 6);
    expect(p.pos[2]).toBeLessThan(-8);
    expect(slowest).toBeGreaterThanOrEqual(PLAYER.speed - 1e-6);
  });

  it('without jump, a step is bumped into as before (a stop, no climb)', () => {
    const p = player([0, 0, 0]);
    run(p, { fwd: 1 }, 60, stairs);
    expect(p.pos[1]).toBe(0);
    expect(p.pos[2]).toBeCloseTo(-2 + PLAYER.radius, 6);
  });

  it('eases the eye up after a step instead of popping', () => {
    const step: AABB = { min: [-2, 0, -3], max: [2, 0.7, -1] };
    const p = player([0, 0, 0]);
    run(p, { jump: true }, 1, [step]); // a hop on the spot; jump stays held
    untilLanded(p, { jump: true });
    run(p, { jump: true }, 30, [step]); // the landing dip settles
    let lowest = 0;
    for (let i = 0; i < 20; i++) {
      run(p, { fwd: 1, jump: true }, 1, [step]);
      lowest = Math.min(lowest, motionOf(p).eyeOffset);
    }
    expect(p.pos[1]).toBeCloseTo(0.7, 9);
    expect(lowest).toBeLessThan(-0.3);
    run(p, {}, 40, [step]);
    expect(Math.abs(motionOf(p).eyeOffset)).toBeLessThan(0.01);
  });

  it('does not step up a low wall (0.9 m) on foot, but climbs it from a jump', () => {
    const wall: AABB = { min: [-5, 0, -3], max: [5, 0.9, -2] };
    const p = player([0, 0, 0]);
    run(p, { fwd: 1 }, 30, [wall]);
    expect(p.pos[2]).toBeCloseTo(-2 + PLAYER.radius, 6);
    run(p, { fwd: 1, jump: true }, 1, [wall]);
    run(p, { fwd: 1 }, 1, [wall]); // a tap: a short hop, not enough
    run(p, { fwd: 1 }, 40, [wall]);
    expect(p.pos[1]).toBe(0);
    expect(p.pos[2]).toBeCloseTo(-2 + PLAYER.radius, 6);
    run(p, { fwd: 1, jump: true }, 40, [wall]);
    expect(p.pos[2]).toBeLessThan(-2);
  });

  it('never steps up into a ceiling', () => {
    const step: AABB = { min: [-2, 0, -3], max: [2, 0.7, -1] };
    const ceiling: AABB = { min: [-2, 2.2, -3], max: [2, 2.6, -1] };
    const p = player([0, 0, 0]);
    run(p, { fwd: 1 }, 10, [step, ceiling]);
    run(p, { fwd: 1, jump: true }, 60, [step, ceiling]);
    expect(p.pos[1]).toBe(0);
    expect(p.pos[2]).toBeCloseTo(-1 + PLAYER.radius, 6);
  });

  it('climbs a ledge just missed in the air, but not a tall one', () => {
    const ledge: AABB = { min: [-5, 0, -14], max: [5, 1.4, -2] };
    const p = player([0, 0, 0]);
    run(p, { fwd: 1, jump: true }, 60, [ledge]);
    expect(p.pos[1]).toBeCloseTo(1.4, 6);
    const tall: AABB = { min: [-5, 0, -14], max: [5, 2.2, -2] };
    const q = player([0, 0, 0]);
    run(q, { fwd: 1, jump: true }, 60, [tall]);
    expect(q.pos[1]).toBe(0);
  });
});

describe('stepPlayer: jumping', () => {
  it('jumps a low, quick arc: apex about 1.05 m, about 0.57 s in the air, and lands', () => {
    const p = player();
    let apex = 0;
    let air = 0;
    run(p, { jump: true }, 1);
    for (let i = 0; i < 120; i++) {
      run(p, { jump: true }, 1);
      apex = Math.max(apex, p.pos[1]);
      if (p.airborne) air++;
    }
    expect(apex).toBeCloseTo(PLAYER.jumpSpeed ** 2 / (2 * PLAYER.gravity), 1);
    expect(apex).toBeGreaterThan(1.0);
    expect(apex).toBeLessThan(1.1);
    expect((air + 1) * DT).toBeCloseTo((2 * PLAYER.jumpSpeed) / PLAYER.gravity, 1);
    expect(p.pos[1]).toBe(0);
    expect(p.airborne).toBe(false);
  });

  it('holding jump does not hop again; each press does', () => {
    const p = player();
    const ev = run(p, { jump: true }, 120);
    expect(count(ev, 'jump')).toBe(1);
    expect(count(ev, 'land')).toBe(1);
  });

  it('cannot jump in the air (no double jump)', () => {
    const p = player();
    run(p, { jump: true }, 1);
    run(p, {}, 10);
    const vy = p.vel[1];
    run(p, { jump: true }, 1);
    expect(p.vel[1]).toBeLessThan(vy);
  });

  it('a short tap jumps lower than a held jump (variable height)', () => {
    const apexOf = (holdSteps: number) => {
      const p = player();
      let apex = 0;
      for (let i = 0; i < 90; i++) {
        run(p, { jump: i < holdSteps }, 1);
        apex = Math.max(apex, p.pos[1]);
      }
      return apex;
    };
    expect(apexOf(2)).toBeLessThan(apexOf(60) * 0.5);
    expect(apexOf(2)).toBeGreaterThan(0.15);
  });

  it('coyote time: a jump just after walking off an edge still works', () => {
    const ledge: AABB = { min: [-5, 0, -5], max: [0.5, 1, 5] };
    const p = player([0, 1, 0]);
    run(p, {}, 2, [ledge]);
    expect(p.airborne).toBe(false);
    // Walk right off the ledge, then press jump a few steps after leaving it.
    let left = -1;
    for (let i = 0; i < 60 && left < 0; i++) {
      run(p, { right: 1 }, 1, [ledge]);
      if (p.airborne) left = i;
    }
    run(p, { right: 1 }, 3, [ledge]);
    const ev = run(p, { right: 1, jump: true }, 1, [ledge]);
    expect(count(ev, 'jump')).toBe(1);
    expect(p.vel[1]).toBeGreaterThan(PLAYER.jumpSpeed - PLAYER.gravity * DT - 1e-9);
    // Too late: past coyote time nothing happens.
    const q = player([0, 1, 0]);
    run(q, {}, 2, [ledge]);
    for (let i = 0; i < 60 && !q.airborne; i++) run(q, { right: 1 }, 1, [ledge]);
    run(q, { right: 1 }, 10, [ledge]);
    expect(count(run(q, { right: 1, jump: true }, 1, [ledge]), 'jump')).toBe(0);
  });

  it('jump buffering: a press just before landing jumps on landing', () => {
    const p = player([0, 1, 0]);
    p.airborne = true;
    // Fall until about 4 steps (0.067 s) from the floor, then press and hold jump.
    while (p.pos[1] > -p.vel[1] * 4 * DT) run(p, {}, 1);
    const ev: MoveEvent[] = [];
    for (let i = 0; i < 8; i++) ev.push(...run(p, { jump: true }, 1));
    expect(count(ev, 'land')).toBe(1);
    expect(count(ev, 'jump')).toBe(1);
    expect(p.vel[1]).toBeGreaterThan(0);
    // Pressed too early (0.3 s before landing): no jump.
    const q = player([0, 3, 0]);
    q.airborne = true;
    while (q.pos[1] > -q.vel[1] * 18 * DT) run(q, {}, 1);
    const late: MoveEvent[] = [];
    for (let i = 0; i < 30; i++) late.push(...run(q, { jump: true }, 1));
    expect(count(late, 'jump')).toBe(0);
  });
});

describe('stepPlayer: momentum (slide, slide-hop, bunny-hop, air)', () => {
  it('slides from a run: boosts by 2.5 m/s and carries with little friction', () => {
    const p = player();
    run(p, { fwd: 1 }, 30);
    const ev = run(p, { fwd: 1, crouch: true }, 1);
    expect(count(ev, 'slide')).toBe(1);
    expect(motionOf(p).sliding).toBe(true);
    expect(hSpeed(p)).toBeGreaterThan(PLAYER.speed + PLAYER.slideBoost - 0.2);
    run(p, { fwd: 1, crouch: true }, 30);
    // Half a second later it is still faster than a run.
    expect(hSpeed(p)).toBeGreaterThan(PLAYER.speed + 0.5);
    // Covers more ground than running the same time.
    const a = player();
    const b = player();
    run(a, { fwd: 1 }, 30); run(b, { fwd: 1 }, 30);
    run(a, { fwd: 1 }, 50); run(b, { fwd: 1, crouch: true }, 50);
    expect(horiz(b)).toBeGreaterThan(horiz(a) + 0.5);
  });

  it('a slide ends when crouch is released, then the run speed comes back quickly', () => {
    const p = player();
    run(p, { fwd: 1 }, 30);
    run(p, { fwd: 1, crouch: true }, 10);
    const ev = run(p, { fwd: 1 }, 1);
    expect(count(ev, 'slideEnd')).toBe(1);
    run(p, { fwd: 1 }, 20);
    expect(hSpeed(p)).toBeCloseTo(PLAYER.speed, 6);
  });

  it('jumping out of a slide keeps its speed, and landing with crouch held slides again (slide-hop builds speed)', () => {
    const p = player();
    run(p, { fwd: 1 }, 30);
    run(p, { fwd: 1, crouch: true }, 3);
    const before = hSpeed(p);
    run(p, { fwd: 1, crouch: true, jump: true }, 1);
    expect(hSpeed(p)).toBeCloseTo(before, 6);
    expect(p.airborne).toBe(true);
    let peak = 0;
    for (let hop = 0; hop < 8; hop++) {
      const ev = untilLanded(p, { fwd: 1, crouch: true });
      expect(count(ev, 'land')).toBe(1);
      const evs = run(p, { fwd: 1, crouch: true }, 1);
      if (hop === 0) expect(count(evs, 'slide')).toBe(1);
      peak = Math.max(peak, hSpeed(p));
      run(p, { fwd: 1, crouch: true, jump: true }, 1); // hop again (fresh press)
      run(p, { fwd: 1, crouch: true, jump: false }, 1);
    }
    expect(peak).toBeGreaterThan(PLAYER.speed + 4);
    expect(peak).toBeLessThanOrEqual(PLAYER.maxSpeed + 1e-9);
  });

  it('bunny-hop: jumping on the landing step keeps the speed (no ground friction)', () => {
    const p = player();
    p.vel[2] = -13;
    p.pos[1] = 0.5;
    p.airborne = true;
    // Jump held through the landing is a buffered press made just before it.
    for (let i = 0; i < 30 && p.airborne; i++) run(p, { fwd: 1, jump: i > 0 && i % 2 === 0 }, 1);
    expect(hSpeed(p)).toBeGreaterThan(12.5);
  });

  it('air: holding forward from a standing jump gives real control', () => {
    const p = player();
    run(p, { jump: true }, 1);
    run(p, { jump: true, fwd: 1 }, 12);
    expect(p.airborne).toBe(true);
    expect(hSpeed(p)).toBeGreaterThan(PLAYER.speed * 0.9);
  });

  it('air strafing: turning at speed keeps the speed (and gains a little), braking slows', () => {
    const p = player([0, 5, 0]);
    p.airborne = true;
    p.vel[2] = -12;
    let yaw = 0;
    for (let i = 0; i < 20; i++) { yaw += 0.04; run(p, { right: 1, yaw }, 1); }
    expect(hSpeed(p)).toBeGreaterThanOrEqual(12 - 1e-9);
    expect(hSpeed(p)).toBeLessThan(13);
    // The velocity turned with the view.
    expect(Math.abs(p.vel[0])).toBeGreaterThan(1);
    const q = player([0, 5, 0]);
    q.airborne = true;
    q.vel[2] = -12;
    run(q, { fwd: -1 }, 10);
    expect(hSpeed(q)).toBeLessThan(6);
  });

  it('never goes past maxSpeed from momentum', () => {
    const p = player([0, 5, 0]);
    p.airborne = true;
    p.vel[0] = 40;
    run(p, { right: 1 }, 1);
    expect(hSpeed(p)).toBeLessThanOrEqual(PLAYER.maxSpeed + 1e-9);
  });

  it('keeps momentum from a recoil jump for a moment in the air', () => {
    const p = player([0, 1, 0]);
    p.vel[0] = 10;
    p.vel[1] = 6;
    run(p, {}, 1);
    expect(p.vel[0]).toBeGreaterThan(9.9);
  });

  it('applies gravity at 26 m/s² in the air', () => {
    const p = player([0, 5, 0]);
    run(p, {}, 1);
    expect(p.vel[1]).toBeCloseTo(-PLAYER.gravity * DT, 9);
  });
});

describe('stepPlayer: dash', () => {
  it('dashes about 2.8 m in 0.14 s, carries into a fast run, and respects the 1 s cooldown', () => {
    const p = player();
    const ev = run(p, { dash: true }, 1);
    expect(count(ev, 'dash')).toBe(1);
    run(p, {}, Math.ceil(PLAYER.dashS / DT) - 1);
    // The dash covers dashSpeed × dashS; the rest of its last step is the carry run.
    expect(horiz(p)).toBeGreaterThan(PLAYER.dashSpeed * PLAYER.dashS - 1e-6);
    expect(horiz(p)).toBeLessThan(PLAYER.dashSpeed * PLAYER.dashS + 0.2);
    expect(hSpeed(p)).toBeCloseTo(PLAYER.speed * PLAYER.dashCarry, 6);
    run(p, {}, 30);
    expect(hSpeed(p)).toBe(0);

    const at: Vec3 = [p.pos[0], p.pos[1], p.pos[2]];
    // 0.65 s after the first dash: still cooling down.
    expect(count(run(p, { dash: true }, 1), 'dash')).toBe(0);
    run(p, {}, 20);
    expect(horiz(p, at)).toBeCloseTo(0, 6);
    // 1.05 s after: ready again.
    run(p, {}, 4);
    expect(count(run(p, { dash: true }, 1), 'dash')).toBe(1);
  });

  it('dashes in the direction of movement', () => {
    const p = player();
    run(p, { right: 1, dash: true }, 1);
    run(p, { right: 1 }, 11);
    expect(p.pos[0]).toBeGreaterThan(2.8);
    expect(Math.abs(p.pos[2])).toBeLessThan(1e-6);
  });

  it('gives PLAYER.dashGraceS (0.12 s) of invulnerability through syncToSim, never shortening the sim\'s own', () => {
    const p = player();
    const sp = player();
    run(p, { dash: true }, 1);
    syncToSim(p, sp);
    expect(sp.invulnS).toBeCloseTo(PLAYER.dashGraceS, 9);
    expect(sp.pos).toEqual(p.pos);
    expect(sp.vel).toEqual(p.vel);
    sp.invulnS = 1;
    syncToSim(p, sp);
    expect(sp.invulnS).toBe(1);
    run(p, {}, 20);
    sp.invulnS = 0;
    syncToSim(p, sp);
    expect(sp.invulnS).toBe(0);
  });
});

describe('stepPlayer: what the renderer and sound read', () => {
  it('footsteps come faster with speed and stop in the air and while sliding', () => {
    const big: AABB = { min: [-50, 0, -50], max: [50, 20, 50] };
    const walk = player();
    const crouch = player();
    const steps = count(run(walk, { fwd: 1 }, 120, [], big), 'step');
    const slow = count(run(crouch, { fwd: 1, crouch: true }, 120, [], big), 'step');
    // 2 s at 8.5 m/s over a 2.1 m stride is about 8 steps.
    expect(steps).toBeGreaterThanOrEqual(7);
    expect(steps).toBeLessThanOrEqual(9);
    expect(slow).toBeLessThan(steps);
    const air = player([0, 3, 0]);
    air.airborne = true;
    expect(count(run(air, { fwd: 1 }, 20), 'step')).toBe(0);
  });

  it('a landing sets landImpulse by how hard it was, and it decays', () => {
    const lo = player([0, 0.3, 0]);
    const hi = player([0, 4, 0]);
    lo.airborne = hi.airborne = true;
    const evLo = untilLanded(lo, {});
    const evHi = untilLanded(hi, {});
    const iLo = (evLo.find((e) => e.t === 'land') as { impact: number }).impact;
    const iHi = (evHi.find((e) => e.t === 'land') as { impact: number }).impact;
    expect(iHi).toBeGreaterThan(iLo);
    expect(motionOf(hi).landImpulse).toBeGreaterThan(motionOf(lo).landImpulse);
    expect(motionOf(hi).eyeOffset).toBeLessThan(0);
    run(hi, {}, 60);
    expect(motionOf(hi).landImpulse).toBeLessThan(0.01);
  });

  it('speed01, fovKick, strafeTilt, dashT and crouch follow the movement', () => {
    const p = player();
    run(p, { right: 1 }, 30);
    const m = motionOf(p);
    expect(m.speed01).toBeCloseTo(1, 6);
    expect(m.strafeTilt).toBeGreaterThan(0.02);
    const runFov = m.fovKick;
    run(p, { right: -1 }, 30);
    expect(m.strafeTilt).toBeLessThan(-0.02);
    run(p, { right: -1, crouch: true }, 20);
    expect(m.crouch).toBeGreaterThan(0.9);
    expect(m.eyeOffset).toBeLessThan(-0.4);
    // Faster than a run (sliding) widens the view more than running does.
    expect(m.fovKick).toBeGreaterThan(runFov);
    run(p, { dash: true }, 1);
    run(p, {}, 2);
    expect(m.dashT).toBeGreaterThan(0);
    expect(m.dashT).toBeLessThan(1);
    expect(m.dashReady01).toBeLessThan(0.1);
    run(p, {}, 60);
    expect(m.dashT).toBe(0);
    expect(m.dashReady01).toBe(1);
  });

  it('is deterministic and resetMotion forgets timers', () => {
    const script = (p: PlayerState) => {
      run(p, { fwd: 1 }, 20); run(p, { fwd: 1, crouch: true }, 10); run(p, { fwd: 1, jump: true, crouch: true }, 1);
      run(p, { right: 1, dash: true }, 1); run(p, { right: 1, yaw: 0.3 }, 40);
    };
    const a = player();
    const b = player();
    script(a); script(b);
    expect(a.pos).toEqual(b.pos);
    expect(motionOf(a).fovKick).toBe(motionOf(b).fovKick);
    run(a, { dash: true }, 1);
    resetMotion(a);
    expect(motionOf(a).dashCooldown).toBe(0);
  });
});
