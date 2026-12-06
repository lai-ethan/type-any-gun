// Laid traps (B8, sim/traps.ts): set down ahead of the feet, armed after TRAP_ARM_S, sprung by an enemy
// within TRAP_TRIGGER_M (hitting every enemy in the radius), at most TRAP_MAX at once, with events.
import { describe, expect, it } from 'vitest';
import { normalize, STARTER, type Recipe } from '../../src/recipe/schema';
import { DT, Sim } from '../../src/sim/sim';
import { TRAP_AHEAD_M, TRAP_ARM_S, TRAP_MAX } from '../../src/sim/traps';
import type { FireInput, SimEvent } from '../../src/sim/types';

const PRESS: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function trapGun(over: Partial<Recipe['emitter']> = {}): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, kind: 'single', rate: 20, magazine: 50, reloadS: 0.2, trap: 1, ...over },
    projectile: { ...STARTER.projectile, speed: 2, damage: 30, lifeS: 10, flight: ['sticky'] },
    rules: [{ trigger: 'onHit', effect: { kind: 'explode', power: 0.5, radius: 3, durationS: 0, count: 1 }, everyS: 0 }],
  });
}
function world(r: Recipe): Sim {
  const s = new Sim({ seed: 3, bounds: { min: [-30, 0, -30], max: [30, 10, 30] }, solids: [] });
  s.setRecipe(r);
  s.player.aim = [0, 0, -1];
  return s;
}
const run = (s: Sim, input: FireInput, steps: number): SimEvent[] => { const ev: SimEvent[] = []; for (let i = 0; i < steps; i++) ev.push(...s.step(input)); return ev; };
const traps = (ev: SimEvent[], state: string) => ev.filter((e) => e.t === 'trap' && e.state === state);

describe('laid traps', () => {
  it('is set down on the floor ahead of the feet, arms, then springs on an enemy that walks up', () => {
    const s = world(trapGun());
    const laid = run(s, PRESS, 1);
    expect(traps(laid, 'laid')).toHaveLength(1);
    const shot = s.shots.find((x) => x.trap)!;
    expect(Math.abs(shot.pos[2] + TRAP_AHEAD_M)).toBeLessThan(0.3);
    expect(shot.pos[1]).toBeLessThan(0.6);
    const armed = run(s, IDLE, Math.ceil(TRAP_ARM_S / DT) + 2);
    expect(traps(armed, 'armed')).toHaveLength(1);
    // No enemy near: it waits.
    expect(traps(run(s, IDLE, 60), 'sprung')).toHaveLength(0);
    const foe = s.addTarget({ kind: 'dummy', pos: [shot.pos[0], 1, shot.pos[2] - 1], hp: 500 });
    const ev = run(s, IDLE, 5);
    expect(traps(ev, 'sprung')).toHaveLength(1);
    expect(ev.some((e) => e.t === 'hit' && e.target === foe)).toBe(true);
    expect(s.shots.some((x) => x.trap && !x.dead)).toBe(false);
  });

  it('never springs before it is armed', () => {
    const s = world(trapGun());
    run(s, PRESS, 1);
    const shot = s.shots.find((x) => x.trap)!;
    s.addTarget({ kind: 'dummy', pos: [shot.pos[0], 1, shot.pos[2]], hp: 500 });
    expect(traps(run(s, IDLE, Math.floor(TRAP_ARM_S / DT) - 2), 'sprung')).toHaveLength(0);
  });

  it(`at most ${TRAP_MAX} live: the oldest go`, () => {
    const s = world(trapGun({ rate: 4 }));
    const ev: SimEvent[] = [];
    for (let i = 0; i < TRAP_MAX + 3; i++) { ev.push(...s.step(PRESS)); ev.push(...run(s, IDLE, 20)); }
    expect(traps(ev, 'laid')).toHaveLength(TRAP_MAX + 3);
    expect(traps(ev, 'gone')).toHaveLength(3);
    expect(s.shots.filter((x) => x.trap && !x.dead)).toHaveLength(TRAP_MAX);
  });
});
