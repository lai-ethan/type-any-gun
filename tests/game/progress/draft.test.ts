import { describe, expect, it } from 'vitest';
import {
  PITY_AFTER, RARITY_WEIGHTS, draftPerks, eligiblePerks, isEligible, rarityRank, rarityWeights, rerollDraft, takePerk, type DraftContext,
} from '../../../src/game/progress/draft';
import { PERKS, PERK_BY_ID, RARITIES, type Rarity } from '../../../src/game/progress/perks';
import { makeRng } from '../../../src/game/progress/rng';
import type { GunTags } from '../../../src/game/progress/mods';

const ALL_POOLS = ['base', 'kinetic', 'arsenal', 'salvage'] as const;
const GUN: GunTags = { emitter: 'thrown', flights: ['homing', 'bouncing'], effects: ['burn', 'explode', 'shock', 'freeze', 'summonDrone'], triggers: ['onHit'] };
const ctx = (over: Partial<DraftContext> = {}): DraftContext => ({ owned: {}, pools: ['base'], act: 1, ...over });
const rarityOf = (id: string): Rarity => PERK_BY_ID.get(id)!.rarity;

describe('draft', () => {
  it('is deterministic for a seed', () => {
    for (let s = 0; s < 50; s++) {
      expect(draftPerks(makeRng(s), ctx({ gun: GUN }))).toEqual(draftPerks(makeRng(s), ctx({ gun: GUN })));
    }
  });

  it('offers `choices` distinct eligible perks', () => {
    for (let s = 0; s < 500; s++) {
      const c = ctx({ pools: [...ALL_POOLS], act: 1 + (s % 3), gun: s % 2 ? GUN : undefined, choices: 3 + (s % 3) });
      const d = draftPerks(makeRng(s), c);
      expect(d.offers.length).toBe(c.choices);
      expect(new Set(d.offers).size).toBe(d.offers.length);
      for (const id of d.offers) expect(isEligible(PERK_BY_ID.get(id)!, c), id).toBe(true);
    }
  });

  it('never offers a perk at its stack cap, from a locked pool, without its gun tag, act or prerequisite', () => {
    const capped = Object.fromEntries(PERKS.filter((p) => p.rarity === 'common').map((p) => [p.id, p.maxStacks]));
    for (let s = 0; s < 300; s++) {
      const d = draftPerks(makeRng(s), ctx({ owned: capped }));
      for (const id of d.offers) {
        const p = PERK_BY_ID.get(id)!;
        expect(capped[id]).toBeUndefined();
        expect(p.pool).toBe('base');
        expect(p.requiresGun).toBeUndefined();
        expect(p.minAct ?? 1).toBe(1);
        expect(p.requiresPerk).toBeUndefined();
      }
    }
    const chain = PERK_BY_ID.get('chain-reaction')!;
    expect(isEligible(chain, ctx({ pools: [...ALL_POOLS] }))).toBe(false);
    expect(isEligible(chain, ctx({ pools: [...ALL_POOLS], owned: { kindling: 1 } }))).toBe(true);
    expect(isEligible(PERK_BY_ID.get('momentum-engine')!, ctx({ pools: [...ALL_POOLS], act: 1 }))).toBe(false);
    expect(isEligible(PERK_BY_ID.get('momentum-engine')!, ctx({ pools: [...ALL_POOLS], act: 2 }))).toBe(true);
  });

  it('first-slot rarity follows the weights (act 1, 20 000 drafts, no pity)', () => {
    const counts: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, legendary: 0 };
    const N = 20000;
    const c = ctx({ pools: [...ALL_POOLS], gun: GUN, act: 1, owned: { kindling: 1 } });
    for (let s = 0; s < N; s++) counts[rarityOf(draftPerks(makeRng(s * 7919 + 1), c).offers[0]!)]++;
    const total = Object.values(RARITY_WEIGHTS).reduce((a, b) => a + b, 0);
    for (const r of RARITIES) expect(counts[r] / N, r).toBeCloseTo(RARITY_WEIGHTS[r] / total, 1);
    // Legendaries are rare but real: 1–4% of first slots.
    expect(counts.legendary / N).toBeGreaterThan(0.01);
    expect(counts.legendary / N).toBeLessThan(0.04);
  });

  it('later acts and luck lean rarer', () => {
    expect(rarityWeights(3).legendary).toBeGreaterThan(rarityWeights(1).legendary);
    expect(rarityWeights(3).common).toBeLessThan(rarityWeights(1).common);
    expect(rarityWeights(1, 2).epic).toBeGreaterThan(rarityWeights(1).epic);
    expect(rarityWeights(1, 2).common).toBe(rarityWeights(1).common);
    for (const r of RARITIES) expect(rarityWeights(99, 99)[r]).toBeGreaterThanOrEqual(0);
  });

  it('pity: never more than PITY_AFTER drafts in a row without an epic or better', () => {
    const c0 = ctx({ pools: [...ALL_POOLS], gun: GUN, owned: { kindling: 1 } });
    for (let run = 0; run < 200; run++) {
      const rng = makeRng(run);
      let pity = 0;
      let streak = 0;
      let worst = 0;
      for (let i = 0; i < 30; i++) {
        const d = draftPerks(rng, { ...c0, pity });
        const hit = d.offers.some((id) => rarityRank(rarityOf(id)) >= 2);
        streak = hit ? 0 : streak + 1;
        worst = Math.max(worst, streak);
        expect(d.pity).toBe(hit ? 0 : pity + 1);
        pity = d.pity;
      }
      expect(worst).toBeLessThanOrEqual(PITY_AFTER);
    }
  });

  it('a pity draft has an epic or better in the first slot', () => {
    for (let s = 0; s < 200; s++) {
      const d = draftPerks(makeRng(s), ctx({ pity: PITY_AFTER }));
      expect(rarityRank(rarityOf(d.offers[0]!))).toBeGreaterThanOrEqual(2);
    }
  });

  it('a floor sets the first slot\'s minimum rarity; it is ignored when nothing that rare is left', () => {
    for (let s = 0; s < 200; s++) {
      expect(rarityRank(rarityOf(draftPerks(makeRng(s), ctx({ floor: 'rare' })).offers[0]!))).toBeGreaterThanOrEqual(1);
      expect(rarityRank(rarityOf(draftPerks(makeRng(s), ctx({ floor: 'epic' })).offers[0]!))).toBeGreaterThanOrEqual(2);
    }
    const noRares = Object.fromEntries(PERKS.filter((p) => p.rarity !== 'common').map((p) => [p.id, p.maxStacks]));
    expect(draftPerks(makeRng(1), ctx({ owned: noRares, floor: 'epic' })).offers.length).toBe(3);
  });

  it('a reroll avoids the current offer when it can', () => {
    for (let s = 0; s < 200; s++) {
      const c = ctx({ gun: GUN });
      const first = draftPerks(makeRng(s), c);
      const second = rerollDraft(makeRng(s + 1e6), c, first);
      for (const id of second.offers) expect(first.offers).not.toContain(id);
    }
  });

  it('shows fewer cards when few perks are left, none when all are capped', () => {
    const all = Object.fromEntries(PERKS.map((p) => [p.id, p.maxStacks]));
    expect(draftPerks(makeRng(1), ctx({ owned: all })).offers).toEqual([]);
    const left = Object.fromEntries(PERKS.filter((p) => p.id !== 'tailwind' && p.id !== 'haggler').map((p) => [p.id, p.maxStacks]));
    expect(draftPerks(makeRng(1), ctx({ owned: left })).offers.sort()).toEqual(['haggler', 'tailwind']);
    expect(eligiblePerks(ctx({ owned: left })).length).toBe(2);
  });

  it('takePerk adds a stack and rejects what was not offered or is capped', () => {
    const d = { offers: ['tailwind', 'haggler', 'quick-hands'], pity: 0 };
    expect(takePerk({}, d, 'tailwind', ctx())).toEqual({ tailwind: 1 });
    expect(takePerk({ tailwind: 2 }, d, 'tailwind', ctx())).toEqual({ tailwind: 3 });
    expect(() => takePerk({}, d, 'bulwark', ctx())).toThrow(/not offered/);
    expect(() => takePerk({ tailwind: 3 }, d, 'tailwind', ctx())).toThrow(/cannot/);
  });
});
