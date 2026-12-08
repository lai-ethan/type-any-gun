// The round-13 judge's typing findings, each as the run reads a start gun (interpret, then the start cap) and as the
// build panel lays it out. The owner's rules: the typed element word wins (freezing is frost, never fire; a laser is a
// laser look, never a blast); the start gun keeps ONE extra, the one typed first, and its name and paint still say
// every word typed, the held words said plainly as HELD FOR LATER; "X made of Y" is Y's look; a question says it is
// one; a twin of a gun is a real second gun.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun, heldNamed } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';
import { heldLine } from '../../src/game/hud';
import { OBJECT_GUNS, objectGunModel } from '../../src/game/render/gunframes';
import type { ReadSpan } from '../../src/interpret/readback';

const read = (t: string) => interpret(t, undefined, {});
async function start(t: string) {
  const { result, held } = await capStartGun(t, await read(t), read);
  const panel = budgetPanel(result, t, null, result.recipe)!;
  const row = (w: string): ReadSpan | undefined => (result.readback ?? []).find((s) => s.text.toLowerCase() === w);
  const kinds = result.recipe.rules.map((r) => r.effect.kind);
  const shown = [...panel.items.map((i) => `${i.words} | ${i.said}`), ...panel.later, ...panel.notes.map((n) => n.said)].join(' ; ');
  return { result, held, panel, row, kinds, shown, r: result.recipe };
}

describe('1. the typed element wins, and a capped gun is still the gun typed', () => {
  it('"freezing laser shotgun": frost, a laser look, a shotgun; never fire, never a blast', async () => {
    for (const t of ['Freezing laser shotgun', 'freezing laser shotgun', 'freezing lazer shotgun']) {
      const { r, kinds, row, held } = await start(t);
      expect(kinds, t).toContain('freeze');
      expect(kinds, t).not.toContain('burn');
      expect(kinds, t).not.toContain('explode');
      expect(r.look.name, t).toBe('Freezing Laser Shotgun');
      expect(r.look.frame, t).toBe('pump');
      // The laser is drawn: thin glowing bolts with a spark trail.
      expect(r.projectile.shape, t).toBe('shard');
      expect(r.look.glow, t).toBe(1);
      expect(row(t.split(' ')[1]!.toLowerCase())!.became, t).toMatch(/LASER LOOK/);
      expect(held, t).toEqual([]);
    }
  });

  it('"poison laser rifle" and "ice shotgun": the element typed, the gun typed, nothing held', async () => {
    const p = await start('poison laser rifle');
    expect(p.kinds).toEqual(['poison']);
    expect(p.r.projectile.shape).toBe('shard');
    expect(p.r.look.name).toBe('Poison Laser Rifle');
    const i = await start('ice shotgun');
    expect(i.kinds).toEqual(['freeze']);
    expect(i.r.look.name).toBe('Ice Shotgun');
  });

  it('"electric freezing smg": the first typed is kept, the other held; the name says both; the panel says HELD FOR LATER', async () => {
    const { r, kinds, held, panel } = await start('electric freezing smg');
    expect(kinds).toEqual(['shock']);
    expect(held.map((h) => h.say)).toEqual(['FREEZE']);
    expect(r.look.name).toBe('Electric Freezing SMG');
    expect(panel.heldWords).toEqual(['FREEZING']);
    expect(heldLine(panel.heldWords!)).toBe('HELD FOR LATER · FREEZING');
    expect(panel.later).toEqual(['LATER · FREEZE']);
  });

  it('"fire and ice pistol": fire kept, ice held, both in the name', async () => {
    const { r, kinds, held, panel } = await start('fire and ice pistol');
    expect(kinds).toEqual(['burn']);
    expect(held.map((h) => h.say)).toEqual(['FREEZE']);
    expect(r.look.name).toMatch(/Fire/);
    expect(r.look.name).toMatch(/Ice/);
    expect(panel.heldWords).toEqual(['ICE']);
  });

  it('a held name word goes where it was typed; the kept words always stay; a name holds 4 words, 28 letters', () => {
    expect(heldNamed('electric freezing smg', 'Electric SMG', 'Electric Freezing SMG')).toBe('Electric Freezing SMG');
    expect(heldNamed('homing bouncing freezing rifle', 'Homing Rifle', 'Bouncing Freezing Rifle')).toBe('Homing Bouncing Rifle');
    expect(heldNamed('x', 'Gun', 'Gun')).toBe('Gun');
  });

  it('the thing\'s own effect typed again is the thing\'s, never held ("bees ... that poison")', async () => {
    const { r, held } = await start('minigun that shoots exploding homing bees that freeze and poison');
    expect(r.projectile.thing).toBe('bee');
    expect(held.map((h) => h.say)).not.toContain('POISON');
    expect(r.rules.some((x) => x.effect.kind === 'poison')).toBe(true);
  });

  it('a describing word between "shoots" and the thing keeps the thing ("shoots homing bees")', async () => {
    for (const [t, thing] of [['pistol that shoots homing bees', 'bee'], ['pistol that shoots exploding cats', 'cat'], ['minigun that shoots exploding bees', 'bee']] as const) {
      const { r } = await start(t);
      expect(r.projectile.thing, t).toBe(thing);
    }
  });
});

describe('2. "X made of Y" is Y\'s look', () => {
  it('a gun made of cheese is a cheese-coloured gun that fires plain shots', async () => {
    for (const t of ['made of cheese', 'gun made of cheese', 'a gun made out of cheese', 'pistol made of cheese']) {
      const { r, row } = await start(t);
      expect(r.projectile.thing, t).toBeUndefined();
      expect(r.projectile.model, t).toBeUndefined();
      expect(r.look.primary, t).toBe('#f0b830');
      expect(r.look.name, t).toMatch(/^Cheese /);
      expect(row('cheese')!.became, t).toBe('CHEESE · LOOK ONLY');
    }
  });

  it('a shotgun made of ice looks like ice and brings ice\'s one effect, said on its row; gold stays the reader\'s colour', async () => {
    const ice = await start('shotgun made of ice');
    expect(ice.kinds).toEqual(['freeze']);
    expect(ice.r.look.frame).toBe('pump');
    expect(ice.r.projectile.thing).toBeUndefined();
    expect(ice.row('ice')!.became).toBe('ICE LOOK · FREEZE');
    expect(ice.row('shotgun')!.became).toBe('BASE GUN · SHOTGUN');
    const gold = await start('a pistol made of gold');
    expect(gold.r.look.name).toBe('Gold Pistol');
  });
});

describe('3. what the words mean together', () => {
  it('"popcorn machine gun" is a machine gun that fires popcorn', async () => {
    const { r } = await start('popcorn machine gun');
    expect(r.projectile.thing).toBe('popcorn');
    expect(r.emitter.rate).toBeGreaterThan(10);
    expect(r.look.name).toBe('Popcorn Machine Gun');
  });

  it('"toxic sludge sprayer" sprays toxic sludge, never a nuke', async () => {
    const { r, shown } = await start('toxic sludge sprayer');
    expect(r.projectile.thing).toBe('toxic sludge');
    expect(r.rules.some((x) => x.effect.kind === 'explode')).toBe(false);
    expect(shown).not.toMatch(/NUKE/);
    expect((await start('toxic waste gun')).r.projectile.thing).toBe('toxic waste');
  });

  it('"why are bananas yellow" says it was a question and what the gun was taken from', async () => {
    const { row, shown } = await start('why are bananas yellow');
    expect(row('why are')!.became).toBe('A QUESTION · TOOK BANANAS · YELLOW');
    expect(shown).toMatch(/A QUESTION · TOOK BANANAS/);
  });
});

describe('4. a twin of a gun is a second gun, firing in turn', () => {
  it('"twin pistols", "dual uzis", "dual fire and ice pistols": a gun in each hand, said TWIN GUN', async () => {
    for (const t of ['twin pistols', 'dual pistols', 'dual uzis', 'dual shotguns', 'dual fire and ice pistols']) {
      const { r, shown } = await start(t);
      expect(r.emitter.hands, t).toBe(2);
      expect(r.emitter.count, t).toBe(t.includes('shotgun') ? 8 : 1);
      expect(shown, t).toMatch(/TWIN GUN/);
      expect(r.look.name, t).not.toMatch(/Akimbo/);
    }
    // A count of barrels or shots stays a count, never a gun in each hand, and never a person's look.
    for (const t of ['twin shot pistol', 'dual barrel pistol']) {
      const { r } = await start(t);
      expect(r.emitter.hands ?? 1, t).toBe(1);
      expect(r.emitter.count, t).toBe(2);
      expect(r.look.primary, t).not.toBe('#ffdfb6');
    }
  });
});

describe('5. fridge, guitar and piano guns are drawn by hand', () => {
  it('each has its own model with its telling parts', () => {
    for (const noun of ['fridge', 'refrigerator', 'guitar', 'piano', 'grand piano']) {
      expect(OBJECT_GUNS[noun], noun).toBeDefined();
      expect(objectGunModel(noun)!.parts.length, noun).toBeGreaterThanOrEqual(10);
    }
    // The piano's black keys and the guitar's strings are there to read at a glance.
    expect(objectGunModel('piano')!.parts.filter((p) => p.c === '#141418').length).toBeGreaterThanOrEqual(7);
    expect(objectGunModel('guitar')!.parts.filter((p) => p.c === '#f0f0f0').length).toBe(6);
  });
});
