import { describe, expect, it } from 'vitest';
import { CROUCH_KEYS } from '../../src/game/input';

describe('input keys', () => {
  it('crouch is C or V: no modifier key (Ctrl+W, Alt, Meta would close the tab or open menus)', () => {
    expect([...CROUCH_KEYS].sort()).toEqual(['KeyC', 'KeyV']);
    for (const k of CROUCH_KEYS) expect(k).not.toMatch(/Control|Alt|Meta|OS|CapsLock/);
  });
});
