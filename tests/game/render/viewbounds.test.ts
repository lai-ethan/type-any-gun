import { describe, expect, it } from 'vitest';
import { armLayout, eulerToward, gunLayout, placed, GRIP_ARM_DIR, OFF_ARM_DIR } from '../../../src/game/render/gunparts';
import { layoutExtent, MAX_VIEW_WIDTH, viewExtent } from '../../../src/game/render/viewbounds';
import { EMITTER_KINDS, STARTER, type Emitter, type Look } from '../../../src/recipe/schema';
import * as THREE from 'three';

const BODIES: Look['body'][] = ['pistol', 'long', 'wide', 'orb', 'blocky'];
/** The bulkiest emitters of each kind: six barrels, a drum, cooling fins, a muzzle brake, the widest choke. */
function emitters(): Emitter[] {
  const out: Emitter[] = [];
  for (const kind of EMITTER_KINDS) {
    out.push({ ...STARTER.emitter, kind });
    out.push({ ...STARTER.emitter, kind, count: 6, magazine: 80, rate: 14, kick: 1, spreadDeg: 60 });
  }
  return out;
}

describe('the gun in view stays in its corner', () => {
  for (const body of BODIES) {
    it(`${body}: at most ${MAX_VIEW_WIDTH * 100}% of a 16:9 screen wide (a third more on 4:3), right of the crosshair, below it`, () => {
      for (const e of emitters()) {
        for (const aspect of [16 / 9, 4 / 3]) {
          const x = layoutExtent(gunLayout({ ...STARTER.look, body }, e), aspect);
          // The vertical FOV is fixed, so a narrower screen shows the same gun wider.
          expect(x.width01, `${body} ${e.kind} ${aspect}`).toBeLessThanOrEqual(MAX_VIEW_WIDTH * (16 / 9) / aspect + 1e-9);
          expect(x.minX, `${body} ${e.kind}`).toBeGreaterThan(0);
          expect(x.maxY, `${body} ${e.kind}`).toBeLessThan(0);
        }
      }
    });
  }

  it('the arms stay right of the crosshair and below it, leave by the bottom edge, and keep the whole viewmodel under a third of the width', () => {
    for (const body of BODIES) {
      for (const e of emitters()) {
        const look = { ...STARTER.look, body };
        const l = gunLayout(look, e);
        const a = armLayout(look, e);
        const arms = [...placed(a.gripParts, a.grip), ...placed(a.offParts, a.off)];
        const x = viewExtent(arms, l.scale);
        expect(x.minX, body).toBeGreaterThan(0);
        expect(x.maxY, body).toBeLessThan(0);
        expect(x.minY, body).toBe(-1);
        expect(viewExtent([...l.parts, ...arms], l.scale).width01, body).toBeLessThanOrEqual(0.32);
        // The hands sit on the gun: inside its screen box, give or take a hand.
        const g = layoutExtent(l);
        const hands = viewExtent([...placed(a.gripParts.slice(0, 3), a.grip), ...placed(a.offParts.slice(0, 3), a.off)], l.scale);
        expect(hands.minX, body).toBeGreaterThan(g.minX - 0.05);
        expect(hands.maxX, body).toBeLessThan(g.maxX + 0.05);
      }
    }
  });

  it('eulerToward turns +z onto the direction', () => {
    for (const d of [GRIP_ARM_DIR, OFF_ARM_DIR, [0, 0, 1] as [number, number, number], [0.6, -0.8, 0] as [number, number, number]]) {
      const v = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(...eulerToward(d)));
      expect(v.x).toBeCloseTo(d[0], 5);
      expect(v.y).toBeCloseTo(d[1], 5);
      expect(v.z).toBeCloseTo(d[2], 5);
    }
  });
});
