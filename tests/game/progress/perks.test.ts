import { describe, expect, it } from 'vitest';
import { HOOK_ACTIONS, type HookEvent } from '../../../src/game/progress/mods';
import { CARD_PERKS, PERKS, PERK_BY_ID, RARITIES, type PerkCategory } from '../../../src/game/progress/perks';
import { CHIPS } from '../../../src/game/progress/chips';
import { EFFECT_KINDS, EMITTER_KINDS, FLIGHT_KINDS, TRIGGER_KINDS } from '../../../src/recipe/schema';

const HOOK_EVENTS: readonly HookEvent[] = ['kill', 'eliteKill', 'headshotKill', 'airKill', 'headshot', 'dash', 'slide', 'jump', 'land', 'hurt',
  'lowHealth', 'lethal', 'shieldBreak', 'roomStart', 'roomClear', 'reload', 'fire', 'comboTier', 'pickup', 'bossPhase', 'objectiveComplete'];

describe('perk catalogue', () => {
  it('has about forty perks with unique ids and names', () => {
    expect(PERKS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(PERKS.map((p) => p.id)).size).toBe(PERKS.length);
    expect(new Set(PERKS.map((p) => p.name)).size).toBe(PERKS.length);
    // The card-only perks (a PICK A CHANGE card grants them) are looked up too.
    expect(PERK_BY_ID.size).toBe(PERKS.length + CARD_PERKS.length);
  });

  it('covers every category (at least five each) and every rarity', () => {
    const cats: PerkCategory[] = ['movement', 'survival', 'handling', 'economy', 'synergy'];
    for (const c of cats) expect(PERKS.filter((p) => p.category === c).length, c).toBeGreaterThanOrEqual(5);
    for (const r of RARITIES) expect(PERKS.filter((p) => p.rarity === r).length, r).toBeGreaterThanOrEqual(3);
    // The pyramid: more commons than rares than epics than legendaries.
    const n = (r: string) => PERKS.filter((p) => p.rarity === r).length;
    expect(n('common')).toBeGreaterThan(n('epic'));
    expect(n('rare')).toBeGreaterThan(n('legendary'));
  });

  it('has build-defining perks, and every legendary is one', () => {
    expect(PERKS.filter((p) => p.defining).length).toBeGreaterThanOrEqual(5);
    for (const p of PERKS.filter((q) => q.rarity === 'legendary')) expect(p.defining, p.id).toBe(true);
  });

  it('every perk does something, with a blurb and a sane stack cap', () => {
    for (const p of PERKS) {
      const effect = Object.keys(p.mods).length + (p.hooks?.length ?? 0) + (p.synergies?.length ?? 0);
      expect(effect, p.id).toBeGreaterThan(0);
      expect(p.blurb.length, p.id).toBeGreaterThan(5);
      expect(p.blurb.length, p.id).toBeLessThanOrEqual(90);
      expect(p.maxStacks, p.id).toBeGreaterThanOrEqual(1);
      expect(p.maxStacks, p.id).toBeLessThanOrEqual(3);
      if (p.rarity === 'legendary' || p.rarity === 'epic') expect(p.maxStacks, p.id).toBe(1);
    }
  });

  it('hooks use known events and actions with valid numbers', () => {
    for (const x of [...PERKS, ...CHIPS]) {
      for (const h of x.hooks ?? []) {
        expect(HOOK_EVENTS, x.id).toContain(h.on);
        expect(Object.keys(HOOK_ACTIONS), x.id).toContain(h.do);
        expect(Number.isFinite(h.amount), x.id).toBe(true);
        if (h.chance !== undefined) { expect(h.chance).toBeGreaterThan(0); expect(h.chance).toBeLessThanOrEqual(1); }
        if (h.do === 'blast') expect(h.radius, x.id).toBeGreaterThan(0);
        if (h.do === 'revive') expect(h.on, x.id).toBe('lethal');
        if (h.do === 'revive') expect(h.perRun, x.id).toBe(1);
      }
    }
  });

  it('synergy perks speak the recipe\'s own tag names, and need the tag to be offered', () => {
    const lists = { emitter: EMITTER_KINDS as readonly string[], flight: FLIGHT_KINDS as readonly string[],
      effect: EFFECT_KINDS as readonly string[], trigger: TRIGGER_KINDS as readonly string[] };
    for (const p of PERKS) {
      const queries = [...(p.requiresGun ? [p.requiresGun] : []), ...(p.synergies ?? []).map((y) => y.when)];
      for (const q of queries) {
        for (const k of ['emitter', 'flight', 'effect', 'trigger'] as const) {
          for (const tag of q[k] ?? []) expect(lists[k], `${p.id} ${k} ${tag}`).toContain(tag);
        }
      }
      if (p.synergies?.length) expect(p.requiresGun, p.id).toBeDefined();
    }
    expect(PERKS.filter((p) => p.category === 'synergy' && p.synergies).length).toBeGreaterThanOrEqual(8);
  });

  it('prerequisites and exclusions name real perks', () => {
    for (const p of PERKS) {
      for (const id of [...(p.requiresPerk ?? []), ...(p.excludes ?? [])]) expect(PERK_BY_ID.has(id), `${p.id} → ${id}`).toBe(true);
    }
  });

  it('a starting player can draft at least 25 perks from the base pool', () => {
    expect(PERKS.filter((p) => p.pool === 'base').length).toBeGreaterThanOrEqual(25);
  });
});
