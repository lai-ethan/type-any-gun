import { describe, expect, it } from 'vitest';
import { HOLD_FAMILIES, familyForHold } from '../../../src/game/render/holdfamilies';
import { armLayout, familyNames, gunLayout, placed } from '../../../src/game/render/gunparts';
import { gunFamily } from '../../../src/game/render/gunfamily';
import { layoutExtent, viewExtent, type RigPose } from '../../../src/game/render/viewbounds';
import { EQUIP, EMPTY_CLICK, INSPECT, familyStyle, fireClip, reloadClip, type Channel } from '../../../src/game/render/viewanim';
import { sample, type Clip } from '../../../src/game/render/curve';
import { EMITTER_KINDS, STARTER, type Emitter } from '../../../src/recipe/schema';

const unnamed = { ...STARTER.look, name: '' };
function emitters(): Emitter[] {
  return EMITTER_KINDS.flatMap((kind) => [{ ...STARTER.emitter, kind }, { ...STARTER.emitter, kind, count: 6, magazine: 80, rate: 14, kick: 1, spreadDeg: 60 }]);
}
function poseAt(c: Clip<Channel>, t: number): RigPose {
  const v = (ch: Channel) => { const tr = c.tracks[ch]; return tr ? sample(tr, t) : 0; };
  const lower = Math.min(1, v('lower'));
  return { pos: [v('x'), v('y') - 0.26 * lower, v('z')], rot: [v('pitch') - 0.6 * lower, v('yaw'), v('roll')] };
}

describe('hold families beyond guns', () => {
  it('are registered by name and picked by their words, over gun words and emitters', () => {
    for (const f of Object.keys(HOLD_FAMILIES)) expect(familyNames()).toContain(f);
    const pick = (name: string, kind: Emitter['kind'] = 'single') => gunFamily({ body: 'pistol', name }, { ...STARTER.emitter, kind });
    expect(pick('fart spray', 'spread')).toBe('spray');
    expect(pick('bite with my mouth')).toBe('mouth');
    expect(pick('garden hose', 'beam')).toBe('hose');
    expect(pick('boxing glove punch')).toBe('fist');
    expect(pick('a big kick')).toBe('foot');
    expect(pick('poop launcher')).toBe('launcher');
    expect(familyForHold('teeth')).toBe('mouth');
    expect(familyForHold('sprayer')).toBe('spray');
    expect(familyForHold('launcher')).toBe('launcher');
    expect(familyForHold('gun')).toBeUndefined();
  });

  for (const family of [...Object.keys(HOLD_FAMILIES), 'fist', 'hammer', 'saw']) {
    it(`${family}: stays low, under 30% wide with its arms, and never reaches the camera through any clip`, () => {
      for (const e of emitters()) {
        const l = gunLayout(unnamed, e, undefined, family);
        expect(l.parts.length).toBeGreaterThanOrEqual(3);
        const x = layoutExtent(l);
        if (family === 'head') {
          // A helmet rim across the top edge, centred on the crosshair.
          expect(x.minY, 'head at the top').toBeGreaterThan(0.6);
          expect(Math.abs(x.minX + x.maxX), 'head centred').toBeLessThan(0.12);
        } else expect(x.maxY, `${family} ${e.kind}`).toBeLessThan(-0.1);
        if (family === 'head') { /* checked above */ } else if (family === 'mouth') {
          // Centred on the crosshair along the bottom edge.
          expect(Math.abs(x.minX + x.maxX), 'mouth centred').toBeLessThan(0.12);
          expect(x.maxY).toBeLessThan(-0.45);
        } else {
          expect(x.minX, `${family} ${e.kind}`).toBeGreaterThan(0.0);
        }
        const a = armLayout(unnamed, e, undefined, family);
        const arms = [...placed(a.gripParts, a.grip), ...(a.offHidden ? [] : placed(a.offParts, a.off))];
        expect(viewExtent([...l.parts, ...arms], l.scale).width01, `${family} ${e.kind} arms`).toBeLessThanOrEqual(0.3);
        const style = familyStyle(family, e, unnamed);
        // A head plays none of the frame's clips (GunView.headFixed): only its own butt.
        for (const c of family === 'head' ? [] : [reloadClip(style), fireClip(style), EQUIP, INSPECT, EMPTY_CLICK]) {
          if (!c) continue;
          for (let t = 0; t <= 1.0001; t += 0.05) {
            const v = viewExtent(l.parts, l.scale, 16 / 9, undefined, poseAt(c, t));
            expect(v.width01, `${family} ${e.kind} t=${t.toFixed(2)}`).toBeLessThanOrEqual(0.3);
            expect(v.minDepth, `${family} ${e.kind} t=${t.toFixed(2)}`).toBeGreaterThan(0.15);
          }
        }
      }
    });
  }

  it('the glove, the boot and the mouth hide the gun hand', () => {
    for (const f of ['fist', 'foot', 'mouth', 'head']) expect(armLayout(unnamed, STARTER.emitter, undefined, f).gripParts).toHaveLength(0);
    expect(armLayout(unnamed, STARTER.emitter, undefined, 'spray').gripParts.length).toBeGreaterThan(0);
  });
});
