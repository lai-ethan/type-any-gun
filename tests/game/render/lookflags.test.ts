// look.scale, look.glow and look.silent drawn: a huge gun is bigger in view but stays in frame,
// a huge shot is drawn bigger, glow and scale rebuild the hand, a silenced gun barely flashes.
import { describe, expect, it } from 'vitest';
import { gunViewScale, viewKey } from '../../../src/game/render/gunview';
import { shotDrawScale } from '../../../src/game/render/shots';
import { SILENT_FLASH } from '../../../src/game/render/fx';
import { STARTER } from '../../../src/recipe/schema';

describe('look flags', () => {
  it('scale grows the gun in view by its square root, held inside the frame', () => {
    expect(gunViewScale(undefined)).toBe(1);
    expect(gunViewScale(3)).toBe(1.45);
    expect(gunViewScale(2)).toBeCloseTo(Math.SQRT2);
    expect(gunViewScale(0.4)).toBe(0.75);
  });
  it('scale grows the shot model by the scale itself', () => {
    expect(shotDrawScale(undefined)).toBe(1);
    expect(shotDrawScale(2.5)).toBe(2.5);
    expect(shotDrawScale(9)).toBe(3);
    expect(shotDrawScale(0.1)).toBe(0.4);
  });
  it('glow and scale are part of the view key, so the edit rebuilds the hand', () => {
    const a = viewKey(STARTER);
    expect(viewKey({ ...STARTER, look: { ...STARTER.look, glow: 1 } })).not.toBe(a);
    expect(viewKey({ ...STARTER, look: { ...STARTER.look, scale: 2 } })).not.toBe(a);
  });
  it('a silenced gun flashes at a third', () => {
    expect(SILENT_FLASH).toBeLessThan(0.5);
  });
});
