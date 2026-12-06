// The aim-down-sights overlay: a sniper's full scope, a light lens ring for a bolt-action or a typed scope.

import { describe, expect, it } from 'vitest';
import { scopeOverlay } from '../../src/game/hudmodel';
import { interpret } from '../../src/interpret/index';

describe('scopeOverlay', () => {
  it('reads the look: bolt frame or a typed scope is a ring; a sniper its full scope; else none', () => {
    expect(scopeOverlay({ look: { name: '', primary: '', secondary: '', frame: 'bolt' } as never }, 'rifle')).toBe('ring');
    expect(scopeOverlay({ look: { name: '', primary: '', secondary: '', attach: ['scope'] } as never }, 'pistol')).toBe('ring');
    expect(scopeOverlay({ look: { name: '', primary: '', secondary: '' } as never }, 'sniper')).toBe('sniper');
    expect(scopeOverlay({ look: { name: '', primary: '', secondary: '' } as never }, 'pistol')).toBe('none');
  });

  it('typed guns: a bolt-action rifle and a pistol with a scope show the ring; a plain pistol nothing', async () => {
    for (const [t, want] of [['bolt action rifle', 'ring'], ['pistol with a scope', 'ring'], ['pistol', 'none']] as const) {
      const r = (await interpret(t, undefined, {})).recipe;
      expect(scopeOverlay(r, 'rifle'), t).toBe(want);
    }
  }, 30_000);
});
