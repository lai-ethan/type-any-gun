import { describe, expect, it } from 'vitest';
import { overrideInput } from '../../src/game/tag';
import type { MoveInput } from '../../src/game/player';
import type { FireInput } from '../../src/sim/types';

const move = (): MoveInput => ({ fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0 });
const fire = (): FireInput => ({ held: false, pressed: false, reload: false });

describe('overrideInput', () => {
  it('writes only the given fields, and presses the trigger on its first held step', () => {
    const m = move();
    const f = fire();
    expect(overrideInput({ fwd: 1, reload: true }, m, f, false)).toBe(false);
    expect(m).toMatchObject({ fwd: 1, right: 0, jump: false });
    expect(f).toEqual({ held: false, pressed: false, reload: true });
    const f1 = fire();
    expect(overrideInput({ fire: true }, move(), f1, false)).toBe(true);
    expect(f1).toMatchObject({ held: true, pressed: true });
    const f2 = fire();
    expect(overrideInput({ fire: true }, move(), f2, true)).toBe(true);
    expect(f2).toMatchObject({ held: true, pressed: false });
    expect(overrideInput({ fire: false }, move(), fire(), true)).toBe(false);
  });
});
