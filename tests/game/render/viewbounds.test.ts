import { describe, expect, it } from 'vitest';
import { armLayout, eulerToward, gunLayout, placed, GRIP_ARM_DIR, OFF_ARM_DIR } from '../../../src/game/render/gunparts';
import { BUILTIN_FAMILIES } from '../../../src/game/render/gunfamily';
import { FRAME_FAMILIES } from '../../../src/game/render/gunframes';
import { layoutExtent, MAX_VIEW_WIDTH, viewExtent, type RigPose } from '../../../src/game/render/viewbounds';
import { EQUIP, EMPTY_CLICK, INSPECT, familyStyle, fireClip, reloadClip, type Channel } from '../../../src/game/render/viewanim';
import { sample, type Clip } from '../../../src/game/render/curve';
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

  // Every weapon family, unnamed (so the family is forced, not picked by a name).
  const unnamedPlain: Look = { ...STARTER.look, name: '' };
  /** The rig pose a clip gives at progress `t` (as GunView sums its channels; `lower` drops and tips the gun). */
  function poseAt(c: Clip<Channel>, t: number): RigPose {
    const v = (ch: Channel) => { const tr = c.tracks[ch]; return tr ? sample(tr, t) : 0; };
    const lower = Math.min(1, v('lower'));
    return { pos: [v('x'), v('y') - 0.26 * lower, v('z')], rot: [v('pitch') - 0.6 * lower, v('yaw'), v('roll')] };
  }

  // Every family, plain and with everything that can be typed onto it (8 barrels, a scope, a drum, a bayonet, a silencer, a laser).
  const loaded = { ...unnamedPlain, barrels: 8, attach: ['scope', 'drum', 'bayonet', 'silencer', 'laser'] } as Look;
  for (const family of [...BUILTIN_FAMILIES, ...FRAME_FAMILIES]) for (const unnamed of [unnamedPlain, loaded]) {
    it(`${family}${unnamed === loaded ? ' (every attachment)' : ''}: at rest within ${MAX_VIEW_WIDTH * 100}% of the width, below and right of the crosshair; with its arms under 30%`, () => {
      for (const e of emitters()) {
        const l = gunLayout(unnamed, e, undefined, family);
        const x = layoutExtent(l);
        expect(x.width01, `${family} ${e.kind}`).toBeLessThanOrEqual(MAX_VIEW_WIDTH);
        expect(x.minX, `${family} ${e.kind}`).toBeGreaterThan(0.02);
        expect(x.maxY, `${family} ${e.kind}`).toBeLessThan(-0.1);
        const a = armLayout(unnamed, e, undefined, family);
        const arms = [...placed(a.gripParts, a.grip), ...(a.offHidden ? [] : placed(a.offParts, a.off))];
        expect(viewExtent([...l.parts, ...arms], l.scale).width01, `${family} ${e.kind} arms`).toBeLessThanOrEqual(0.3);
      }
    });

    it(`${family}${unnamed === loaded ? ' (every attachment)' : ''}: through every clip (fire, reload, equip, inspect, dry click) it stays under 30% wide and never reaches the camera`, () => {
      for (const e of emitters()) {
        const l = gunLayout(unnamed, e, undefined, family);
        const style = familyStyle(family, e, unnamed);
        for (const c of [reloadClip(style), fireClip(style), EQUIP, INSPECT, EMPTY_CLICK]) {
          if (!c) continue;
          for (let t = 0; t <= 1.0001; t += 0.025) {
            const x = viewExtent(l.parts, l.scale, 16 / 9, undefined, poseAt(c, t));
            expect(x.width01, `${family} ${e.kind} t=${t.toFixed(3)}`).toBeLessThanOrEqual(0.3);
            // Near plane 0.05 m: the nearest corner keeps three times that.
            expect(x.minDepth, `${family} ${e.kind} t=${t.toFixed(3)}`).toBeGreaterThan(0.15);
          }
        }
      }
    });
  }

  it('eulerToward turns +z onto the direction', () => {
    for (const d of [GRIP_ARM_DIR, OFF_ARM_DIR, [0, 0, 1] as [number, number, number], [0.6, -0.8, 0] as [number, number, number]]) {
      const v = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(...eulerToward(d)));
      expect(v.x).toBeCloseTo(d[0], 5);
      expect(v.y).toBeCloseTo(d[1], 5);
      expect(v.z).toBeCloseTo(d[2], 5);
    }
  });
});
