import { describe, expect, it } from 'vitest';
import { rangeToggleAllowed } from '../../src/game/rangekey';

describe('the Range key', () => {
  it('never toggles on the Hangar (its F1 is the Loadout tab)', () => {
    expect(rangeToggleAllowed({ atHangar: true, screen: 'hangar', mode: 'run' })).toBe(false);
    expect(rangeToggleAllowed({ atHangar: true, screen: '', mode: 'run' })).toBe(false);
    expect(rangeToggleAllowed({ atHangar: false, screen: 'hangar', mode: 'run' })).toBe(false);
  });

  it('toggles in a run (fighting, paused, between rooms, the end card) and in the range', () => {
    for (const screen of ['', 'pause', 'map', 'draft', 'workshop', 'event', 'runend']) {
      expect(rangeToggleAllowed({ atHangar: false, screen, mode: 'run' }), screen).toBe(true);
    }
    expect(rangeToggleAllowed({ atHangar: false, screen: '', mode: 'range' })).toBe(true);
  });
});
