// The boss-fight clarity pass: floor tells say themselves ("STOMP · MOVE"), fill as they wind up and are never the
// bullets' colour; the gun's own shots keep off the enemies' danger hue and dim by the eye; a rubber chicken is one.

import { describe, expect, it } from 'vitest';
import { FLOOR_TELL_MARGIN_M, floorTellTag } from '../../../src/game/hudmodel';
import { DANGER_HUE, ownNearGlow, ownShotRgb, OWN_GLOW_MIN } from '../../../src/game/render/muzzleblend';
import { FLOOR_TELL_COLOR, WARN_COLOR, floorTellFill } from '../../../src/game/render/marks';
import { OBJECT_GUNS, gunObjectNoun, objectGunModel, rubberChickenGun } from '../../../src/game/render/gunframes';
import { setPlayerTyped } from '../../../src/game/render/gunfamily';
import type { Telegraph } from '../../../src/sim/world';

const bomb = (x: number, z: number, radius: number, leftS = 0.5): Pick<Telegraph, 'kind' | 'pos' | 'radius' | 'leftS'> => ({ kind: 'bomb', pos: [x, 0, z], radius, leftS });

function hue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 1e-6) return 0;
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h / 6;
}
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d); };

describe('floor tells', () => {
  it('names the boss pattern while the player stands in its landing zone, in the LAVA · MOVE style', () => {
    expect(floorTellTag([bomb(0, 0, 2.4)], 1, 1, 'STOMP')).toBe('STOMP · MOVE');
    expect(floorTellTag([bomb(0, 0, 2.4)], 0, 2.4 + FLOOR_TELL_MARGIN_M - 0.01, 'stomp')).toBe('STOMP · MOVE');
    expect(floorTellTag([bomb(0, 0, 2.4)], 1, 1)).toBe('BLAST · MOVE');
  });

  it('says nothing outside every zone, for other tells, or once the zone has gone off', () => {
    expect(floorTellTag([bomb(0, 0, 2.4)], 4, 0, 'STOMP')).toBeNull();
    expect(floorTellTag([{ kind: 'aim', pos: [0, 0, 0], radius: 3, leftS: 1 }], 0, 0, 'STOMP')).toBeNull();
    expect(floorTellTag([bomb(0, 0, 2.4, 0)], 0, 0, 'STOMP')).toBeNull();
    expect(floorTellTag([], 0, 0)).toBeNull();
  });

  it('fills from empty to full as the wind-up runs out', () => {
    expect(floorTellFill(1.2)).toBe(0);
    expect(floorTellFill(0.6)).toBeCloseTo(0.5);
    expect(floorTellFill(0)).toBe(1);
    expect(floorTellFill(5)).toBe(0);
  });

  it('is drawn in a colour far from the bullets\' magenta', () => {
    const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => v / 255) as [number, number, number];
    expect(hueGap(hue(...rgb(FLOOR_TELL_COLOR)), hue(...rgb(WARN_COLOR)))).toBeGreaterThan(0.15);
  });
});

describe('the gun\'s own shots', () => {
  it('a hot pink or magenta shot is moved off the danger hue and paled', () => {
    for (const c of [[1, 0.1, 0.45], [1, 0.05, 0.6], [0.9, 0.1, 0.3]] as const) {
      const [r, g, b] = ownShotRgb(c[0], c[1], c[2]);
      expect(hueGap(hue(r, g, b), DANGER_HUE)).toBeGreaterThan(0.12);
      expect(Math.min(r, g, b)).toBeGreaterThan(Math.min(...c));
    }
  });

  it('every other colour is left as it is', () => {
    for (const c of [[1, 0.8, 0.1], [0.2, 0.6, 1], [0.3, 0.9, 0.3], [0.5, 0.5, 0.5], [0.6, 0.45, 0.5]] as const) expect(ownShotRgb(c[0], c[1], c[2])).toEqual([...c]);
  });

  it('their glow dims by the eye, never below OWN_GLOW_MIN, full farther out', () => {
    expect(ownNearGlow(0.2)).toBe(OWN_GLOW_MIN);
    expect(ownNearGlow(2)).toBeGreaterThan(OWN_GLOW_MIN);
    expect(ownNearGlow(2)).toBeLessThan(1);
    expect(ownNearGlow(12)).toBe(1);
  });
});

describe('a rubber chicken', () => {
  it('has a hand-made model of its own: a yellow body, a red comb, an open beak', () => {
    const m = objectGunModel('rubber chicken');
    expect(m).toBe(OBJECT_GUNS['rubber chicken']);
    const colours = new Set(m!.parts.map((p) => p.c));
    expect(colours.has('#f2d64b')).toBe(true);
    expect(colours.has('#e0281e')).toBe(true);
    expect(m!.parts.filter((p) => p.s === 'cone' && p.c === '#f39a1c')).toHaveLength(2);
  });

  it('is the gun when it is typed as the gun, not as what it shoots', () => {
    const gun = { kind: 'single' as const };
    for (const t of ['rubber chicken', 'red rubber chicken', 'a rubber chicken that squeaks']) {
      setPlayerTyped('Chicken Gun', t);
      expect(rubberChickenGun({ name: 'Chicken Gun' }, gun, t)).toBe(true);
      expect(gunObjectNoun({ name: 'Chicken Gun' }, gun, t)).toBe('rubber chicken');
    }
    expect(rubberChickenGun({ name: 'Rubber Chicken Launcher' }, gun, 'rubber chicken launcher')).toBe(false);
    expect(rubberChickenGun({ name: 'Chicken Gun' }, gun, 'a gun that shoots rubber chickens')).toBe(false);
    expect(rubberChickenGun({ name: 'Crossbow', frame: 'crossbow' }, gun, 'rubber chicken crossbow')).toBe(false);
  });
});
