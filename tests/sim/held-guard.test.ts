// A held shield (Emitter.guard): raised by holding aim (or crouching), it stops enemy orbs and bites
// from the front, takes GUARD_HITS blocks and breaks, re-arms after GUARD_REARM_S, and a gun that has
// one keeps shooting. A reflecting shield sends the orbs it stops back at the enemies.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, Sim } from '../../src/sim/sim';
import { hitPlayer } from '../../src/sim/enemies';
import { GUARD_HITS, GUARD_REARM_S } from '../../src/sim/guard';
import type { FireInput, SimEvent } from '../../src/sim/types';

const AIM: FireInput = { held: false, pressed: false, reload: false, ads: true };
const AIM_FIRE: FireInput = { held: true, pressed: false, reload: false, ads: true };
const IDLE: FireInput = { held: false, pressed: false, reload: false };

function gun(guard: number): Recipe {
  return normalize({ ...STARTER, emitter: { ...STARTER.emitter, guard } });
}

function sim(r: Recipe): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
  s.setRecipe(r);
  s.player.pos = [0, 0, 0];
  s.player.aim = [0, 0, -1];
  return s;
}

/** An enemy orb flying at the player's chest from `dir` (unit, from the player out), `d` m away. */
function orbFrom(s: Sim, dir: [number, number], d = 3): void {
  s.orbs.push({ id: s.nextOrbId++, pos: [dir[0] * d, 1.2, dir[1] * d], vel: [-dir[0] * 14, 0, -dir[1] * 14], radius: 0.2, age: 0 });
}

function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...s.step(input));
  return out;
}

describe('a held shield', () => {
  it('raised with aim, stops an orb from the front: no pip lost, a guard event', () => {
    const s = sim(gun(1));
    run(s, AIM, 1);
    expect(s.guardUp).toBe(true);
    orbFrom(s, [0, -1]);
    const ev = run(s, AIM, 30);
    expect(s.player.pips).toBe(5);
    expect(ev.some((e) => e.t === 'guard' && e.left === GUARD_HITS - 1)).toBe(true);
    expect(s.orbs.length).toBe(0);
  });

  it('lowered it does nothing, and raised it does not cover the back', () => {
    const s = sim(gun(1));
    orbFrom(s, [0, -1]);
    run(s, IDLE, 30);
    expect(s.player.pips).toBe(4);
    const b = sim(gun(1));
    orbFrom(b, [0, 1]);
    run(b, AIM, 30);
    expect(b.player.pips).toBe(4);
  });

  it('crouching raises it too', () => {
    const s = sim(gun(1));
    s.player.motion = { dashed: false, jumped: false, landed: false, slid: false, sliding: false, speed: 0, crouching: true };
    run(s, IDLE, 1);
    expect(s.guardUp).toBe(true);
  });

  it('breaks after GUARD_HITS blocks, stays down for the re-arm, then comes back whole', () => {
    const s = sim(gun(1));
    let broke = false;
    for (let i = 0; i < GUARD_HITS; i++) {
      orbFrom(s, [0, -1]);
      for (const e of run(s, AIM, 30)) if (e.t === 'guard' && e.broke) broke = true;
    }
    expect(broke).toBe(true);
    expect(s.player.pips).toBe(5);
    expect(s.guardUp).toBe(false);
    expect(s.shieldRearmS).toBeGreaterThan(0);
    // Broken: the next one lands.
    orbFrom(s, [0, -1]);
    run(s, AIM, 30);
    expect(s.player.pips).toBe(4);
    expect(s.shieldRearmS).toBeLessThanOrEqual(GUARD_REARM_S);
    expect(s.shieldRearmS).toBeGreaterThan(GUARD_REARM_S - 1.5);
    run(s, AIM, Math.floor((s.shieldRearmS - 0.2) / DT));
    expect(s.guardUp).toBe(false);
    run(s, AIM, Math.ceil(0.2 / DT) + 2);
    expect(s.guardUp).toBe(true);
    expect(s.guardHits).toBe(GUARD_HITS);
  });

  it('a chaser biting from the front is stopped by it', () => {
    const s = sim(gun(1));
    run(s, AIM, 1);
    const ev: SimEvent[] = [];
    expect(hitPlayer(s, ev, [0, 1, -1])).toBe(true);
    expect(s.player.pips).toBe(5);
    expect(ev.some((e) => e.t === 'guard')).toBe(true);
  });

  it('a gun with a shield keeps shooting while it is raised', () => {
    const s = sim(gun(1));
    const ev = run(s, AIM_FIRE, 30);
    expect(s.guardUp).toBe(true);
    expect(ev.filter((e) => e.t === 'fire').length).toBeGreaterThan(1);
  });

  it('crouched with the shield up, the gun still fires (X with a shield)', () => {
    const s = sim(gun(1));
    s.player.motion = { dashed: false, jumped: false, landed: false, slid: false, sliding: false, speed: 0, crouching: true };
    const ev = run(s, { held: true, pressed: false, reload: false }, 30);
    expect(s.guardUp).toBe(true);
    expect(ev.filter((e) => e.t === 'fire').length).toBeGreaterThan(1);
  });

  it('a reflecting shield sends the orb back into the enemy that is in front', () => {
    const s = sim(gun(2));
    const id = s.addTarget({ kind: 'chaser', pos: [0, 1.2, -10], hp: 200 });
    const t = s.targets.find((x) => x.id === id)!;
    orbFrom(s, [0, -1]);
    const ev = run(s, AIM, 60);
    expect(ev.some((e) => e.t === 'guard' && e.reflected)).toBe(true);
    expect(t.hp).toBeLessThan(200);
    expect(s.player.pips).toBe(5);
    void EYE_HEIGHT;
  });
});
