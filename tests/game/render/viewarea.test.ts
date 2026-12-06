// The viewmodel's screen budget: the gun in hand (themed parts, as main.showGun builds it) never
// covers more than MAX_VIEW_AREA of a 16:9 screen (its on-screen box), over 200 typed nouns and
// every built-in family with the bulkiest emitters, at rest and through the fire clip.

import { describe, expect, it } from 'vitest';
import { matchRecipe } from '../../../src/interpret/matcher';
import { BUILTIN_FAMILIES, gunFamily } from '../../../src/game/render/gunfamily';
import { familyDef, gunLayout, type GunLayout } from '../../../src/game/render/gunparts';
import { FRAME_FAMILIES } from '../../../src/game/render/gunframes';
import { gunTheme, themeLayout } from '../../../src/game/render/guntheme';
import { MAX_VIEW_AREA, viewArea, viewExtent, type RigPose } from '../../../src/game/render/viewbounds';
import { fireClip, familyStyle, type Channel } from '../../../src/game/render/viewanim';
import { sample, type Clip } from '../../../src/game/render/curve';
import { EMITTER_KINDS, STARTER, type Emitter, type Recipe } from '../../../src/recipe/schema';
import { NOUNS } from './nouns';

/** The gun classes a player types (the judge saw these oversized: shotgun, rocket launcher). */
const CLASSES = ['pistol', 'revolver', 'shotgun', 'double barrel shotgun', 'rocket launcher', 'bazooka', 'grenade launcher', 'sniper rifle',
  'assault rifle', 'smg', 'minigun', 'gatling gun', 'flamethrower', 'railgun', 'laser rifle', 'crossbow', 'bow', 'blunderbuss', 'cannon',
  'nail gun', 'water gun', 'harpoon gun', 'plasma cannon', 'lightning gun', 'boomerang', 'sword', 'hammer'];

function themed(r: Recipe, typed: string): GunLayout {
  const x = { ...r, typed };
  const family = gunFamily(x.look, x.emitter, x);
  return themeLayout(gunLayout(x.look, x.emitter, x, family), family, familyDef(family).hold.grip, gunTheme(x));
}
function poseAt(c: Clip<Channel>, t: number): RigPose {
  const v = (ch: Channel) => { const tr = c.tracks[ch]; return tr ? sample(tr, t) : 0; };
  return { pos: [v('x'), v('y'), v('z')], rot: [v('pitch'), v('yaw'), v('roll')] };
}

describe('viewmodel screen budget', () => {
  it(`no typed noun's gun covers more than ${MAX_VIEW_AREA * 100}% of the screen`, async () => {
    const over: string[] = [];
    for (const noun of [...NOUNS, ...CLASSES]) {
      const l = themed(await matchRecipe(noun), noun);
      const a = viewArea(viewExtent(l.parts, l.scale));
      if (a > MAX_VIEW_AREA) over.push(`${noun} ${(a * 100).toFixed(1)}%`);
    }
    expect(over).toEqual([]);
  }, 120_000);

  it(`every family with the bulkiest emitters stays within ${MAX_VIEW_AREA * 100}%, at rest and through its fire kick`, () => {
    const over: string[] = [];
    const loaded = { ...STARTER.look, barrels: 8, attach: ['scope', 'drum', 'bayonet', 'silencer', 'laser'] } as Recipe['look'];
    for (const family of [...BUILTIN_FAMILIES, ...FRAME_FAMILIES]) for (const look of [STARTER.look, loaded]) {
      for (const kind of EMITTER_KINDS) {
        for (const e of [{ ...STARTER.emitter, kind }, { ...STARTER.emitter, kind, count: 6, magazine: 80, rate: 14, kick: 1, spreadDeg: 60 }] as Emitter[]) {
          const l = gunLayout(look, e, undefined, family);
          let a = viewArea(viewExtent(l.parts, l.scale));
          const c = fireClip(familyStyle(family, e, STARTER.look));
          if (c) for (let t = 0; t <= 1; t += 0.05) a = Math.max(a, viewArea(viewExtent(l.parts, l.scale, 16 / 9, undefined, poseAt(c, t))));
          if (a > MAX_VIEW_AREA) over.push(`${family}${look === loaded ? '+all' : ''}/${kind}/${e.count} ${(a * 100).toFixed(1)}%`);
        }
      }
    }
    expect(over).toEqual([]);
  });
});
