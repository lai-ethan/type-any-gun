import { describe, expect, it } from 'vitest';
import { CHIPS, CHIP_BY_ID, MAX_SLOTS, OVERCLOCK_SLOTS, repairLoadout, toggleChip, validateLoadout } from '../../../src/game/progress/chips';
import { foldMods } from '../../../src/game/progress/mods';

const ALL = new Set(CHIPS.map((c) => c.id));

describe('chips', () => {
  it('a catalogue of trade-offs: unique ids, costs 1–4, strong chips cost more', () => {
    expect(CHIPS.length).toBeGreaterThanOrEqual(16);
    expect(new Set(CHIPS.map((c) => c.id)).size).toBe(CHIPS.length);
    for (const c of CHIPS) { expect(c.cost).toBeGreaterThanOrEqual(1); expect(c.cost).toBeLessThanOrEqual(4); }
    for (const cost of [1, 2, 3, 4]) expect(CHIPS.filter((c) => c.cost === cost).length, `cost ${cost}`).toBeGreaterThanOrEqual(2);
    // The big ones are expensive.
    expect(CHIP_BY_ID.get('editor')!.cost).toBe(4);
    expect(CHIP_BY_ID.get('twin-thrust')!.cost).toBeGreaterThan(CHIP_BY_ID.get('sprinter')!.cost);
    // Everything equipped at once costs far more than the most slots: choices are forced.
    expect(CHIPS.reduce((s, c) => s + c.cost, 0)).toBeGreaterThan(3 * MAX_SLOTS);
  });

  it('validates cost, locks, duplicates and unknown ids', () => {
    expect(validateLoadout(['sprinter', 'spare-cell'], ALL, 3)).toMatchObject({ ok: true, used: 3, overclocked: false });
    expect(validateLoadout(['sprinter', 'spare-cell'], ALL, 2).ok).toBe(false);
    expect(validateLoadout(['sprinter'], new Set(), 5).errors).toEqual(['Sprinter is locked']);
    expect(validateLoadout(['sprinter', 'sprinter'], ALL, 5).errors[0]).toMatch(/twice/);
    expect(validateLoadout(['ghost'], ALL, 5).errors[0]).toMatch(/unknown/);
    expect(validateLoadout([], ALL, 0).ok).toBe(true);
  });

  it('overclock allows one slot over, flagged, and costs a pip', () => {
    const r = validateLoadout(['sprinter', 'spare-cell'], ALL, 2, true);
    expect(r).toMatchObject({ ok: true, used: 3, overclocked: true });
    expect(validateLoadout(['sprinter', 'spare-cell', 'feather'], ALL, 2, true).ok).toBe(false);
    expect(OVERCLOCK_SLOTS).toBe(1);
    expect(foldMods({ chips: ['spare-cell'], overclocked: true }).maxPips).toBe(5);
  });

  it('toggle adds when it fits, removes when equipped, explains when not', () => {
    let eq: string[] = [];
    ({ equipped: eq } = toggleChip(eq, 'sprinter', ALL, 3));
    ({ equipped: eq } = toggleChip(eq, 'spare-cell', ALL, 3));
    expect(eq).toEqual(['sprinter', 'spare-cell']);
    const r = toggleChip(eq, 'feather', ALL, 3);
    expect(r.equipped).toEqual(eq);
    expect(r.error).toBe('CHIPS · 3 SLOTS · PICK FEWER');
    expect(toggleChip(eq, 'sprinter', ALL, 3).equipped).toEqual(['spare-cell']);
  });

  it('repair drops unknown, locked and duplicate chips, then trims to fit', () => {
    const unlocked = new Set(['sprinter', 'spare-cell', 'editor']);
    expect(repairLoadout(['ghost', 'sprinter', 'feather', 'sprinter', 'spare-cell', 'editor'], unlocked, 3)).toEqual(['sprinter', 'spare-cell']);
  });
});
