import { describe, expect, it } from 'vitest';
import {
  BASE_MODS, CLAMPS, MOD_FIELDS, OVERCLOCK_PENALTY, TELL_MIN_S, applyDelta, foldMods, foldSources, gunMatches, isMulField, modsForGun,
  neutralMods, tellSeconds, type GunTags, type ModDelta,
} from '../../../src/game/progress/mods';
import { CHIPS } from '../../../src/game/progress/chips';
import { CARD_PERKS, PERKS, PERK_BY_ID } from '../../../src/game/progress/perks';
import { MAX_TIER, TIERS, clampTier, maxSelectableTier, tierMods, twistsUpTo } from '../../../src/game/progress/difficulty';
import { START_BONUSES } from '../../../src/game/progress/starts';
import { DAILY_TWISTS } from '../../../src/game/progress/daily';

const GUN: GunTags = { emitter: 'single', flights: ['straight'], effects: [], triggers: ['onHit'] };

describe('RunMods fold', () => {
  it('an empty fold is exactly the base (today\'s game)', () => {
    const m = foldMods({});
    for (const f of MOD_FIELDS) expect(m[f], f).toBeCloseTo(BASE_MODS[f], 12);
    expect(m.hooks).toEqual([]);
    expect(m.synergies).toEqual([]);
    expect(m.overclocked).toBe(false);
  });

  it('every base value sits inside its clamp', () => {
    for (const f of MOD_FIELDS) {
      expect(BASE_MODS[f], f).toBeGreaterThanOrEqual(CLAMPS[f][0]);
      expect(BASE_MODS[f], f).toBeLessThanOrEqual(CLAMPS[f][1]);
      if (isMulField(f)) expect(BASE_MODS[f], f).toBe(1);
    }
  });

  it('Mul fields multiply, others add', () => {
    const m = neutralMods();
    applyDelta(m, { speedMul: 1.1, maxPips: 2 });
    applyDelta(m, { speedMul: 1.1, maxPips: -1 });
    expect(m.speedMul).toBeCloseTo(1.21, 10);
    expect(m.maxPips).toBe(6);
  });

  it('stacks apply n times and are capped at maxStacks', () => {
    const one = foldMods({ perks: { tailwind: 1 } });
    const three = foldMods({ perks: { tailwind: 3 } });
    const ten = foldMods({ perks: { tailwind: 10 } });
    expect(one.speedMul).toBeCloseTo(1.06, 10);
    expect(three.speedMul).toBeCloseTo(1.06 ** 3, 10);
    expect(ten.speedMul).toBeCloseTo(three.speedMul, 10);
  });

  it('clamps every field: no stack can break a system', () => {
    const huge = foldSources([{ id: 'x', mods: Object.fromEntries(MOD_FIELDS.map((f) => [f, isMulField(f) ? 100 : 1e6])) as ModDelta }]);
    const tiny = foldSources([{ id: 'y', mods: Object.fromEntries(MOD_FIELDS.map((f) => [f, isMulField(f) ? 1e-12 : -100])) as ModDelta }]);
    for (const f of MOD_FIELDS) {
      expect(huge[f], f).toBe(CLAMPS[f][1]);
      expect(tiny[f], f).toBeCloseTo(CLAMPS[f][0], 9);
    }
  });

  it('a bad stack count counts as none', () => {
    for (const n of [NaN, -2, 0, Infinity]) expect(foldMods({ perks: { tailwind: n } }).speedMul, String(n)).toBe(n === Infinity ? 1.06 ** 3 : 1);
  });

  it('ignores unknown chips, perks and bonuses (an old save)', () => {
    const m = foldMods({ chips: ['nope'], perks: { 'nope': 3 }, startBonus: 'nope' });
    for (const f of MOD_FIELDS) expect(m[f], f).toBeCloseTo(BASE_MODS[f], 12);
  });

  it('chips, perks, tier, bonus and overclock all land', () => {
    const m = foldMods({ chips: ['spare-cell', 'sprinter'], perks: { 'spare-plating': 1 }, tier: 6, startBonus: 'nest-egg', overclocked: true });
    // 5 + 1 (chip) + 1 (perk) − 1 (tier 6) − 1 (overclock)
    expect(m.maxPips).toBe(5);
    expect(m.speedMul).toBeCloseTo(1.05, 10);
    expect(m.startScrap).toBe(40);
    expect(m.enemyHpMul).toBeCloseTo(1.1, 10);
    expect(m.overclocked).toBe(true);
    expect(m.healOnClear).toBeCloseTo(1 - 1 / 6 - 1 / 6, 10);
  });

  it('hooks repeat per stack unless stackAmount, and carry their source', () => {
    const a = foldMods({ perks: { 'bounty-board': 2 } });
    expect(a.hooks).toHaveLength(1);
    expect(a.hooks[0]!.amount).toBe(12);
    expect(a.hooks[0]!.source).toBe('bounty-board');
    const b = foldMods({ perks: { 'last-stand': 1 } });
    expect(b.hooks.map((h) => h.do).sort()).toEqual(['invuln', 'slowTime']);
  });

  it('synergies apply only while the gun has the tag', () => {
    const m = foldMods({ perks: { kindling: 1 } });
    expect(m.effectPowerMul).toBe(1);
    expect(modsForGun(m, GUN).effectPowerMul).toBe(1);
    expect(modsForGun(m, { ...GUN, effects: ['burn'] }).effectPowerMul).toBeCloseTo(1.3, 10);
    // The base object is not changed.
    expect(m.effectPowerMul).toBe(1);
  });

  it('gunMatches is any-of and an empty query matches nothing', () => {
    expect(gunMatches({}, GUN)).toBe(false);
    expect(gunMatches({ emitter: ['single', 'beam'] }, GUN)).toBe(true);
    expect(gunMatches({ flight: ['homing'], trigger: ['onHit'] }, GUN)).toBe(true);
    expect(gunMatches({ effect: ['burn'] }, GUN)).toBe(false);
  });

  it('tells never drop below TELL_MIN_S', () => {
    expect(tellSeconds(1, { telegraphMul: 0.85 })).toBeCloseTo(0.85, 10);
    expect(tellSeconds(0.3, { telegraphMul: 1 })).toBe(TELL_MIN_S);
    expect(tellSeconds(0.5, { telegraphMul: CLAMPS.telegraphMul[0] })).toBe(TELL_MIN_S);
  });

  it('every catalogue delta names real fields with finite numbers', () => {
    const deltas: [string, ModDelta][] = [
      ...PERKS.map((p) => [`perk ${p.id}`, p.mods] as [string, ModDelta]),
      ...PERKS.flatMap((p) => (p.synergies ?? []).map((y) => [`perk ${p.id} synergy`, y.mods] as [string, ModDelta])),
      ...CHIPS.map((c) => [`chip ${c.id}`, c.mods] as [string, ModDelta]),
      ...TIERS.map((t) => [`tier ${t.level}`, t.mods] as [string, ModDelta]),
      ...START_BONUSES.map((b) => [`bonus ${b.id}`, b.mods] as [string, ModDelta]),
      ...DAILY_TWISTS.map((d) => [`daily ${d.id}`, d.mods] as [string, ModDelta]),
      ['overclock', OVERCLOCK_PENALTY],
    ];
    for (const [name, d] of deltas) {
      for (const [k, v] of Object.entries(d)) {
        expect(MOD_FIELDS, `${name}: ${k}`).toContain(k);
        expect(Number.isFinite(v), `${name}: ${k}`).toBe(true);
        if (isMulField(k as keyof typeof BASE_MODS)) expect(v, `${name}: ${k}`).toBeGreaterThan(0);
      }
    }
  });

  it('every perk at max stacks alone stays inside the clamps unclamped (no perk relies on clamping)', () => {
    for (const p of PERKS) {
      const m = neutralMods();
      applyDelta(m, p.mods, p.maxStacks);
      for (const f of MOD_FIELDS) {
        expect(m[f], `${p.id} ${f}`).toBeGreaterThanOrEqual(CLAMPS[f][0] - 1e-9);
        expect(m[f], `${p.id} ${f}`).toBeLessThanOrEqual(CLAMPS[f][1] + 1e-9);
      }
    }
    expect(PERK_BY_ID.size).toBe(PERKS.length + CARD_PERKS.length);
  });
});

describe('difficulty tiers', () => {
  it('has a standard tier and six named twists, cumulative', () => {
    expect(TIERS[0]!.name).toBe('Standard');
    expect(MAX_TIER).toBe(6);
    expect(new Set(TIERS.map((t) => t.name)).size).toBe(TIERS.length);
    expect(tierMods(0)).toEqual({});
    const t2 = tierMods(2);
    expect(t2.enemyHpMul).toBeCloseTo(1.1, 10);
    expect(t2.healOnClear).toBeCloseTo(-1 / 6, 10);
    expect(t2.xpMul).toBeCloseTo(1.15 ** 2, 10);
    expect(tierMods(99)).toEqual(tierMods(6));
    expect(twistsUpTo(3)).toHaveLength(3);
  });

  it('each tier is strictly harder and pays more XP than the last', () => {
    for (let t = 1; t <= MAX_TIER; t++) {
      expect(foldMods({ tier: t }).xpMul).toBeGreaterThan(foldMods({ tier: t - 1 }).xpMul);
      expect(Object.keys(TIERS[t]!.mods).filter((k) => k !== 'xpMul' && k !== 'scoreMul').length, `tier ${t}`).toBeGreaterThan(0);
    }
  });

  it('a win opens the next tier; tier input is clamped', () => {
    expect(maxSelectableTier(-1)).toBe(0);
    expect(maxSelectableTier(0)).toBe(1);
    expect(maxSelectableTier(6)).toBe(6);
    expect(clampTier(NaN)).toBe(0);
    expect(clampTier(-3)).toBe(0);
    expect(clampTier(2.7)).toBe(2);
  });

  it('the top tier keeps tells readable (≥ 0.6 of base)', () => {
    expect(foldMods({ tier: MAX_TIER }).telegraphMul).toBeGreaterThanOrEqual(0.6);
  });
});
