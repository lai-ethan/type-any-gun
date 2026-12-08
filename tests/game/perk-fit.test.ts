// Perks and cards fit the gun (the judge's round: a workshop offered DEMOLITION PERMIT, a blast perk, to a gun with
// no blast). Over many guns, seeds and picks, every perk a draft, a cache, a workshop shelf or a PICK A CHANGE card
// offers needs nothing the gun in hand lacks: its requirement matches the gun as built (the typed gun and the armed
// one alike).

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { PICK_POOL, offerable, tagsOf } from '../../src/game/picks';
import { draftPerks, gunMatches, makeRng, openWorkshop, PERK_BY_ID, type ActNumber, type DraftContext } from '../../src/game/progress/index';
import { fakeHud, makeSim } from './fakes';

const GUNS = [
  'pistol', 'revolver', 'pump shotgun', 'bolt action sniper', 'bow', 'crossbow', 'katana', 'a cannon that shoots angry chickens', 'rocket launcher',
  'grenade launcher', 'minigun', 'mortar', 'smg', 'laser beam', 'shotgun that fires bees', 'minigun that fires homing explosive bees', 'flamethrower',
  'railgun', 'slingshot', 'gun that shoots cats', 'musket', 'pistol with a shield', 'boomerang', 'hand cannon', 'frying pan', 'water pistol',
  'nail gun', 'harpoon gun', 'crossbow that fires fireworks', 'sniper rifle that shoots lightning', 'slow explosive cannon',
];
/** Cards a run takes on the way (some add a blast, a bounce, homing: the perks that need them may then come). */
const CARDS = ['burn', 'bounce', 'homing', 'shock', 'freeze', 'pop', 'corpse', 'split'];

describe('every offered perk fits the gun', () => {
  it('drafts, caches and workshop shelves over 31 guns × 6 seeds × 3 acts, with and without picks taken', async () => {
    let checked = 0;
    const bad: string[] = [];
    for (const gun of GUNS) {
      for (let seed = 1; seed <= 6; seed++) {
        const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
        await run.start(seed, 0);
        await run.answer(gun);
        // Half the seeds take two cards first (a seeded pair), as a run would by act II.
        if (seed % 2 === 0) for (const id of [CARDS[seed % CARDS.length]!, CARDS[(seed * 3) % CARDS.length]!]) await run.debugCard(id);
        const armed = tagsOf(run.sim.recipe);
        const typed = tagsOf(run.typedGun);
        const gt = run.progress.gun;
        expect(gt, gun).toBeDefined();
        for (const act of [1, 2, 3] as ActNumber[]) {
          const ctx: DraftContext = { owned: {}, pools: ['base', 'salvage', 'arsenal'], act, luck: 0, choices: 4, pity: 0, gun: gt };
          const offers = [
            ...draftPerks(makeRng(seed * 97 + act), ctx).offers,
            ...draftPerks(makeRng(seed * 89 + act), { ...ctx, floor: 'rare' }).offers,
            ...openWorkshop(makeRng(seed * 83 + act), act, ctx).shelf,
          ];
          for (const id of offers) {
            const p = PERK_BY_ID.get(id)!;
            checked++;
            if (p.requiresGun && !(gunMatches(p.requiresGun, armed) && gunMatches(p.requiresGun, typed))) bad.push(`${gun} s${seed} act ${act}: ${p.name}`);
          }
          // PICK A CHANGE's perk cards: the same rule.
          for (const o of PICK_POOL) {
            if (!o.perk || !offerable(o, run.typedGun, act, {})) continue;
            const p = PERK_BY_ID.get(o.perk)!;
            checked++;
            if (p.requiresGun && !gunMatches(p.requiresGun, typed)) bad.push(`${gun} s${seed} act ${act}: card ${o.title}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(bad, bad.slice(0, 20).join('\n')).toEqual([]);
  }, 300_000);

  it('a gun with no blast is never offered DEMOLITION PERMIT; one with a blast can be', async () => {
    const seen = async (gun: string) => {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
      await run.start(3, 0);
      await run.answer(gun);
      const ids = new Set<string>();
      for (let s = 0; s < 200; s++) {
        const ctx: DraftContext = { owned: {}, pools: ['base'], act: 2, luck: 2, choices: 4, pity: 0, gun: run.progress.gun };
        for (const id of openWorkshop(makeRng(s), 2, ctx).shelf) ids.add(id);
      }
      return ids;
    };
    expect((await seen('pistol')).has('demolition-permit')).toBe(false);
    expect((await seen('rocket launcher')).has('demolition-permit')).toBe(true);
  }, 120_000);
});
