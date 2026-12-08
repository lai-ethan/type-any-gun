// The round's judge found creatures and tools unreadable in first person: a spider a black blob, a cat a fish, a
// chainsaw a rifle. A creature typed as the gun is held as that creature (legs, ears, whiskers, tail); a chainsaw
// has an engine, a guide bar and teeth; "X made of Y" shows Y; "pizza cannon" wears a pizza.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../../src/interpret/index';
import '../../../src/game/render/holdfamilies';
import {
  CREATURE_GUNS, OBJECT_GUNS, creatureGunNoun, gunObjectNoun, madeOf, madeOfModel, madeOfParts, mixHex, objectGunModel, thingMark, turnLayout,
} from '../../../src/game/render/gunframes';
import { gunFamily, setPlayerTyped } from '../../../src/game/render/gunfamily';
import { familyDef, gunLayout } from '../../../src/game/render/gunparts';
import { findShotModel } from '../../../src/game/render/shotmodels';
import { STARTER, type Look } from '../../../src/recipe/schema';

const look = (x: Partial<Look>): Look => ({ ...STARTER.look, name: 'Gun', ...x });

async function drawn(t: string) {
  const r = (await interpret(t, undefined, {})).recipe;
  setPlayerTyped(r.look.name ?? '', t);
  const family = gunFamily(r.look, r.emitter, r);
  return { r, family, parts: gunLayout(r.look, r.emitter, undefined, family).parts };
}

describe('a creature typed as the gun is held as that creature', () => {
  it('the creature named is what is typed, with only describing words and a plain role noun round it', () => {
    const single = { kind: 'single' } as const;
    expect(creatureGunNoun({ name: 'Spider Launcher' }, single, 'spider')).toBe('spider');
    expect(creatureGunNoun({ name: 'Cat Launcher' }, single, 'an angry cat')).toBe('cat');
    expect(creatureGunNoun({ name: 'Frog Gun' }, single, 'frog gun')).toBe('frog');
    expect(creatureGunNoun({ name: 'Bee Launcher' }, single, 'bees')).toBe('bee');
    for (const t of ['a gun that shoots spiders', 'hot dog', 'robot spider', 'spider tank', 'a swarm of bees', 'cat and dog']) {
      expect(creatureGunNoun({ name: 'Gun' }, single, t), t).toBeUndefined();
    }
    // A named weapon class, a held thing, a swing or a stream is not a creature held out.
    expect(creatureGunNoun({ name: 'Spider Rifle', frame: 'rifle' }, single, 'spider rifle')).toBeUndefined();
    expect(creatureGunNoun({ name: 'Cat' }, { kind: 'melee' }, 'cat')).toBeUndefined();
    expect(creatureGunNoun({ name: 'Snake' }, { kind: 'stream' }, 'snake')).toBeUndefined();
    expect(gunObjectNoun({ name: 'Cactus Gun', object: 'cactus' }, single, 'cactus')).toBe('cactus');
  });

  it.each([['spider', 'spider'], ['angry cat', 'cat'], ['dog', 'dog'], ['bird', 'bird'], ['snake', 'snake'], ['bee', 'bee'], ['fish', 'fish'], ['frog', 'frog']])(
    '"%s" is held as the %s, a barrel under it', async (t, noun) => {
      const { r, family, parts } = await drawn(t);
      expect(family, t).toBe('objectgun');
      expect(gunObjectNoun(r.look, r.emitter, t)).toBe(noun);
      expect(objectGunModel(noun)).toBe(CREATURE_GUNS[noun]);
      // Held bigger than a thing gun's box, so its face and legs read past the hand.
      const obj = parts.find((p) => p.role === 'object')!;
      expect(obj.size[0]).toBeGreaterThanOrEqual(0.25);
    }, 30_000);

  it('each creature shows what it is known by', () => {
    const legs = CREATURE_GUNS.spider!.parts.filter((p) => p.s === 'cyl' && p.c === 'p');
    expect(legs.length).toBe(16); // eight legs, each bent at the knee
    // A spider's legs reach well past its body on each side.
    const feet = CREATURE_GUNS.spider!.parts.filter((p) => p.c === '#e0701c');
    expect(Math.max(...feet.map((p) => Math.abs(p.x ?? 0)))).toBeGreaterThan(CREATURE_GUNS.spider!.parts[0]!.w);
    // A cat: two pointed ears, whiskers out past its head, a tail up.
    const cat = CREATURE_GUNS.cat!.parts;
    expect(cat.filter((p) => p.s === 'cone' && p.c === 'p').length).toBe(2);
    expect(cat.filter((p) => p.c === '#ffffff' && p.s === 'cyl').length).toBe(4);
    expect(Math.max(...cat.map((p) => (p.y ?? 0) + p.h / 2))).toBeGreaterThan(0.6);
    // A bird's wings spread wider than its body; a frog's eyes sit on top.
    const bird = CREATURE_GUNS.bird!.parts;
    expect(Math.max(...bird.map((p) => Math.abs(p.x ?? 0) + p.w / 2))).toBeGreaterThan(3 * bird[0]!.w / 2);
    for (const k of Object.keys(CREATURE_GUNS)) expect(OBJECT_GUNS[k], k).toBe(CREATURE_GUNS[k]);
  });

  it('a spider flies as a spider too, legs and all (no longer a plain blob)', () => {
    const m = findShotModel('spider')!;
    expect(m).toBeDefined();
    expect(m.parts.filter((p) => p.s === 'cyl').length).toBe(16);
  });
});

describe('tools read as tools', () => {
  it('a chainsaw: an engine, a long guide bar with teeth along both edges and round its nose, a front handle', async () => {
    const { family, parts } = await drawn('chainsaw');
    expect(family).toBe('saw');
    const teeth = parts.filter((p) => p.role === 'slide' && p.paint === 'metal');
    expect(teeth.length).toBeGreaterThanOrEqual(24);
    const bar = parts.find((p) => p.paint === 'metal' && p.shape === 'box' && p.size[2] >= 0.3);
    expect(bar).toBeDefined();
    // Held turned a little across, so the bar runs forward and to the left.
    expect(gunLayout(look({}), { ...STARTER.emitter, kind: 'melee' }, undefined, 'saw').muzzle[0]).toBeLessThan(-0.1);
    expect(familyDef('saw').hold.grip).toEqual([0, -0.07, 0.05]);
  }, 30_000);

  it('a wrench swung is a wrench, a drill a drill, an axe a broad blade on its haft', async () => {
    expect((await drawn('wrench')).family).toBe('held-wrench');
    const drill = await drawn('drill');
    expect(drill.family).toBe('held-drill');
    expect(drill.parts.filter((p) => p.paint === 'white' && p.role === 'slide').length).toBeGreaterThanOrEqual(6); // the bit's flutes
    const axe = await drawn('a battle axe');
    const blade = axe.parts.filter((p) => p.paint === 'metal' && p.shape === 'box');
    expect(Math.max(...blade.map((p) => p.size[0]))).toBeGreaterThanOrEqual(0.08);
  }, 30_000);

  it('turning a layout keeps its pivot and turns its muzzle', () => {
    const l = { parts: [], muzzle: [0, 0, -1] as [number, number, number], scale: 1 };
    const t = turnLayout(l, [0, Math.PI / 2, 0], [0, 0, 0]);
    expect(t.muzzle[0]).toBeCloseTo(-1);
    expect(t.muzzle[2]).toBeCloseTo(0);
  });
});

describe('what it is made of shows', () => {
  it('reads the material after "made of"', () => {
    expect(madeOf('a cactus made of knives')?.detail).toBe('blades');
    expect(madeOf('sword made of lightning')?.detail).toBe('bolt');
    expect(madeOf('a gun made out of pure gold')?.color).toBe('#e8b830');
    expect(madeOf('a pistol made of ice')?.detail).toBe('crystals');
    expect(madeOf('a gun made of cheese')).toBeUndefined();
    expect(madeOf('lightning sword')).toBeUndefined();
  });

  it('a sword made of lightning has a jagged glowing bolt down its blade', async () => {
    const { parts } = await drawn('sword made of lightning');
    const bolt = madeOfParts(parts, madeOf('sword made of lightning')!);
    expect(bolt.length).toBeGreaterThanOrEqual(7);
    expect(bolt.every((p) => p.paint === 'fx-shock')).toBe(true);
    // It zigzags: the segments do not all lie the same way.
    expect(new Set(bolt.map((p) => p.rot[0].toFixed(2))).size).toBeGreaterThan(2);
  }, 30_000);

  it('a cactus made of knives bristles with knives (and is held big enough to see them)', async () => {
    const { r, family, parts } = await drawn('a cactus made of knives');
    expect(family).toBe('objectgun');
    expect(parts.find((p) => p.role === 'object')!.size[0]).toBeGreaterThanOrEqual(0.25);
    const cactus = objectGunModel(r.look.object)!;
    const dressed = madeOfModel(cactus, madeOf('a cactus made of knives')!);
    expect(dressed.parts.length - cactus.parts.length).toBeGreaterThanOrEqual(20); // a handle and a blade each
    expect(madeOfModel(cactus, madeOf('a cactus made of knives')!)).toBe(dressed); // one model per thing and material
  }, 30_000);

  it('mixes colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});

describe('a named gun firing a thing wears it', () => {
  it('"pizza cannon": a pizza on top of the tube, near the hand', async () => {
    const { r, family, parts } = await drawn('pizza cannon');
    const mark = thingMark(parts, family, true, 'pizza cannon', r.projectile.thing);
    expect(mark).toBeDefined();
    expect(mark!.model).toBe(findShotModel('pizza'));
    // Only on a named gun that fires the thing typed.
    expect(thingMark(parts, family, false, 'pizza cannon', r.projectile.thing)).toBeUndefined();
    expect(thingMark(parts, family, true, 'cannon', r.projectile.thing)).toBeUndefined();
  }, 30_000);
});
