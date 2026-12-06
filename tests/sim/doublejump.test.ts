// A double jump (an air jump the gun or a perk grants) is a sim event, and a rule on
// 'onDoubleJump' fires with it (the trigger name joins recipe/schema.ts with the interpreter's matcher).

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { ON_DOUBLE_JUMP } from '../../src/sim/effects';
import { Sim } from '../../src/sim/sim';
import type { AABB, SimEvent } from '../../src/sim/types';

const BOUNDS: AABB = { min: [-12, 0, -12], max: [12, 8, 12] };
const IDLE = { held: false, pressed: false, reload: false };
const motion = (double: boolean) => ({ dashed: false, jumped: true, landed: false, slid: false, sliding: false, speed: 0, doubleJumped: double });

describe('double jump', () => {
  it('an air jump emits one doubleJump; a ground jump none', () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    sim.player.motion = motion(false);
    expect(sim.step(IDLE).filter((e) => e.t === 'doubleJump')).toHaveLength(0);
    sim.player.motion = motion(true);
    const ev = sim.step(IDLE).filter((e) => e.t === 'doubleJump');
    expect(ev).toHaveLength(1);
    // The edge is consumed: the next step is quiet.
    expect(sim.step(IDLE).filter((e) => e.t === 'doubleJump')).toHaveLength(0);
  });

  it("a rule on 'onDoubleJump' fires on an air jump, not on a ground jump", () => {
    const sim = new Sim({ seed: 1, bounds: BOUNDS, solids: [] });
    const r = normalize(STARTER);
    // Set directly: normalize keeps only schema triggers, and the schema gains this one separately.
    (sim as unknown as { recipe: Recipe }).recipe = { ...r, rules: [{ trigger: ON_DOUBLE_JUMP, effect: { kind: 'explode', power: 1, radius: 3 } } as Recipe['rules'][number]] };
    const effects = (evs: SimEvent[]) => evs.filter((e) => e.t === 'effect' && e.kind === 'explode').length;
    sim.player.motion = motion(false);
    expect(effects(sim.step(IDLE))).toBe(0);
    sim.player.motion = motion(true);
    expect(effects(sim.step(IDLE))).toBe(1);
  });
});
