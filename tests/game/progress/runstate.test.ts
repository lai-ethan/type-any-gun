import { describe, expect, it } from 'vitest';
import {
  bossNext, buy, changesAllowed, chooseEvent, chooseNode, openEvent, clearRoom, die, earn, enterBoss, leaveCache, leaveWorkshop, mapChoices, pickPerk, rerollOffer, restAt,
  roomSetup, setGun, setPips, skipDraft, spendChanges, startRun, type RunProgress,
} from '../../../src/game/progress/runstate';
import { STEPS_PER_ACT, actBudget, scalingRoom } from '../../../src/game/progress/acts';
import { makeRng } from '../../../src/game/progress/rng';
import { PERK_BY_ID } from '../../../src/game/progress/perks';
import { workshopPrices } from '../../../src/game/progress/economy';
import { DAILY_TWISTS, dailySpec } from '../../../src/game/progress/daily';
import { BASE_MODS } from '../../../src/game/progress/mods';

type Log = string[];

/** Plays a whole run with seeded choices; returns the end state and a log of every decision and offer. */
function play(seed: number, choiceSeed: number, opts: Parameters<typeof startRun>[0] = { seed }): { p: RunProgress; log: Log } {
  const rng = makeRng(choiceSeed);
  let p = startRun({ ...opts, seed });
  const log: Log = [];
  for (let guard = 0; guard < 200 && p.phase !== 'won' && p.phase !== 'dead'; guard++) {
    switch (p.phase) {
      case 'map': {
        if (bossNext(p)) { p = enterBoss(p); log.push(`boss ${p.act}`); break; }
        const c = mapChoices(p);
        const n = c[Math.floor(rng.next() * c.length)]!;
        log.push(`pick ${n.id} ${n.type}`);
        p = chooseNode(p, n.id);
        break;
      }
      case 'room': case 'boss': {
        const s = roomSetup(p);
        log.push(`room ${s.node} units ${s.plan.units} budget ${s.budget.toFixed(1)}`);
        p = earn(p, s.plan.units);
        p = setPips(p, p.health.pips - 1);
        p = clearRoom(p, { clean: false, objectiveWon: s.objective !== null });
        break;
      }
      case 'draft': log.push(`offer ${p.draft!.offers.join(',')}`); p = pickPerk(p, p.draft!.offers[0]!); break;
      case 'cache': log.push(`cache ${p.cache!.scrap}`); p = leaveCache(p); break;
      case 'event': log.push(`event ${p.event}`); p = chooseEvent(p, openEvent(p)!.options.length - 1); break;
      case 'workshop': {
        log.push(`shelf ${p.workshop!.shelf.join(',')}`);
        try { p = buy(p, { t: 'heal' }); } catch { /* full or poor */ }
        p = leaveWorkshop(p);
        break;
      }
      case 'rest': p = restAt(p, p.health.pips <= 2 ? 'heal' : 'fortify'); break;
    }
  }
  return { p, log };
}

describe('run progress', () => {
  it('a seeded run with the same choices replays exactly', () => {
    for (let s = 0; s < 20; s++) expect(play(s, 99)).toEqual(play(s, 99));
  });

  it('every seed can be played from the map through three bosses to a win', () => {
    for (let s = 0; s < 100; s++) {
      const { p, log } = play(s * 7 + 1, s);
      expect(p.phase, `seed ${s}`).toBe('won');
      expect(log.filter((l) => l.startsWith('boss')).length).toBe(3);
      expect(log.filter((l) => l.startsWith('pick')).length).toBe(3 * STEPS_PER_ACT);
      expect(p.scrap).toBeGreaterThanOrEqual(0);
      expect(p.health.pips).toBeLessThanOrEqual(p.health.maxPips);
    }
  });

  it('room setup: budget × budgetMul, scaling room, objective only on challenge nodes', () => {
    let p = startRun({ seed: 5 });
    const n = mapChoices(p)[0]!;
    p = chooseNode(p, n.id);
    const s = roomSetup(p);
    expect(s.budget).toBe(actBudget(1, 0));
    expect(s.scalingRoom).toBe(scalingRoom(1, 0));
    expect(s.layout).toBe(n.layout);
    expect(s.objective).toBeNull();
    expect(s.boss).toBeNull();
    const strong = startRun({ seed: 5, chips: ['amplifier'] });
    expect(roomSetup(chooseNode(strong, mapChoices(strong)[0]!.id)).budget).toBeCloseTo(actBudget(1, 0) * 1.08, 9);
  });

  it('clearing pays scrap and opens a draft; elite drafts start rare', () => {
    let p = startRun({ seed: 11 });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    expect(p.scrap).toBeGreaterThan(0);
    expect(p.phase).toBe('draft');
    expect(p.draft!.offers.length).toBe(3);
    // Find an elite somewhere in some seed and check the floor.
    for (let s = 0; s < 200; s++) {
      let q = startRun({ seed: s });
      const path: string[] = [];
      for (let step = 0; step < STEPS_PER_ACT; step++) {
        const elite = mapChoices(q).find((x) => x.type === 'elite');
        const pick = elite ?? mapChoices(q).find((x) => x.type === 'fight' || x.type === 'challenge');
        if (!pick) break;
        q = chooseNode(q, pick.id);
        path.push(pick.type);
        if (pick.type === 'elite') {
          q = clearRoom(q, { clean: true });
          expect(['rare', 'epic', 'legendary']).toContain(PERK_BY_ID.get(q.draft!.offers[0]!)!.rarity);
          return;
        }
        q = clearRoom(q, { clean: true });
        q = pickPerk(q, q.draft!.offers[0]!);
      }
    }
    throw new Error('no elite found in 200 seeds');
  });

  it('perks refold the mods and max pips follow', () => {
    let p = startRun({ seed: 3 });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    const forced = { ...p, draft: { offers: ['spare-plating', 'tailwind', 'haggler'], pity: 0 } };
    const q = pickPerk(forced, 'spare-plating');
    expect(q.mods.maxPips).toBe(6);
    expect(q.health.maxPips).toBe(6);
    expect(q.health.pips).toBe(p.health.pips + 1);
    expect(q.phase).toBe('map');
    expect(() => pickPerk(forced, 'bulwark')).toThrow();
  });

  it('rerolls spend free rerolls and change the offer; skip pays a little', () => {
    let p = startRun({ seed: 3, startBonus: null });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    expect(() => rerollOffer(p)).toThrow(/no rerolls/);
    const rich = { ...p, rerolls: 1 };
    const r = rerollOffer(rich);
    expect(r.rerolls).toBe(0);
    expect(r.draft!.offers).not.toEqual(p.draft!.offers);
    const skipped = skipDraft(p);
    expect(skipped.scrap).toBeGreaterThan(p.scrap);
    expect(skipped.phase).toBe('map');
  });

  it('start bonuses: scrap, a free draft, change tokens', () => {
    expect(startRun({ seed: 1, startBonus: 'nest-egg' }).scrap).toBe(40);
    const d = startRun({ seed: 1, startBonus: 'rare-find' });
    expect(d.phase).toBe('draft');
    expect(PERK_BY_ID.get(d.draft!.offers[0]!)!.rarity).not.toBe('common');
    expect(pickPerk(d, d.draft!.offers[0]!).phase).toBe('map');
    const w = startRun({ seed: 1, startBonus: 'spare-words' });
    expect(changesAllowed(w)).toBe(2);
    expect(spendChanges(w, 1).changeTokens).toBe(1);
    expect(spendChanges(w, 2).changeTokens).toBe(0);
  });

  it('workshop buys cost scrap and do what they say', () => {
    for (let s = 0; s < 300; s++) {
      let p = startRun({ seed: s });
      const ws = mapChoices(p).find((n) => n.type === 'workshop');
      if (!ws) { p = chooseNode(p, mapChoices(p)[0]!.id); p = clearRoom(p, { clean: true }); p = pickPerk(p, p.draft!.offers[0]!); }
      const w2 = mapChoices(p).find((n) => n.type === 'workshop');
      if (!w2) continue;
      p = { ...chooseNode(p, w2.id), scrap: 500, health: { pips: 3, maxPips: 5, patches: 0 } };
      const prices = workshopPrices(1);
      const healed = buy(p, { t: 'heal' });
      expect(healed.health.pips).toBe(4);
      expect(healed.scrap).toBe(500 - prices.heal);
      expect(buy(p, { t: 'change' }).changeTokens).toBe(1);
      expect(buy(p, { t: 'maxPip' }).health).toEqual({ pips: 4, maxPips: 6, patches: 0 });
      const id = p.workshop!.shelf[0]!;
      const bought = buy(p, { t: 'perk', id, rarity: PERK_BY_ID.get(id)!.rarity });
      expect(bought.perks[id]).toBe(1);
      expect(bought.workshop!.shelf).not.toContain(id);
      const rerolled = buy(p, { t: 'reroll' });
      expect(rerolled.workshop!.shelf).not.toEqual(p.workshop!.shelf);
      expect(() => buy({ ...p, scrap: 0 }, { t: 'heal' })).toThrow(/scrap/);
      return;
    }
    throw new Error('no workshop found');
  });

  it('a daily run uses the date\'s seed and twist, whatever seed is passed', () => {
    const a = startRun({ seed: 1, daily: '2026-12-05' });
    const b = startRun({ seed: 2, daily: '2026-12-05' });
    expect(a.seed).toBe(dailySpec('2026-12-05').seed);
    expect(a).toEqual(b);
    expect(a.twist).toBe(dailySpec('2026-12-05').twist.id);
    const twist = DAILY_TWISTS.find((t) => t.id === a.twist)!;
    for (const [k, v] of Object.entries(twist.mods)) {
      const base = (BASE_MODS as Record<string, number>)[k]!;
      expect((a.mods as unknown as Record<string, number>)[k], k).toBeCloseTo(k.endsWith('Mul') ? base * v : base + v, 9);
    }
    expect(startRun({ seed: 1 }).twist).toBeNull();
  });

  it('illegal moves throw', () => {
    const p = startRun({ seed: 1 });
    expect(() => chooseNode(p, 'nope')).toThrow();
    expect(() => enterBoss(p)).toThrow();
    expect(() => clearRoom(p, { clean: true })).toThrow();
    expect(() => roomSetup(p)).toThrow();
    expect(() => restAt(p, 'heal')).toThrow();
    expect(() => leaveWorkshop(p)).toThrow();
    expect(die(p).phase).toBe('dead');
  });

  it('synergy perks become draftable once the gun has the tag', () => {
    const gun = { emitter: 'thrown', flights: [], effects: ['burn'], triggers: [] };
    let seen = false;
    for (let s = 0; s < 100 && !seen; s++) {
      let p = setGun(startRun({ seed: s }), gun);
      p = chooseNode(p, mapChoices(p)[0]!.id);
      p = clearRoom(p, { clean: true });
      if (p.draft!.offers.some((id) => PERK_BY_ID.get(id)!.requiresGun)) seen = true;
    }
    expect(seen).toBe(true);
  });

  it('acts advance after each boss and the map changes', () => {
    const { log } = play(4, 4);
    const acts = log.filter((l) => l.startsWith('pick')).map((l) => l.split(' ')[1]!.slice(0, 2));
    expect(acts.slice(0, 5).every((a) => a === 'a1')).toBe(true);
    expect(acts.slice(5, 10).every((a) => a === 'a2')).toBe(true);
    expect(acts.slice(10).every((a) => a === 'a3')).toBe(true);
  });
});

describe('max pips from a Rest survive a later perk', () => {
  it('fortify at a rest, then take a perk: the extra max pip stays', async () => {
    const rs = await import('../../../src/game/progress/runstate');
    let p = rs.restAt({ ...rs.startRun({ seed: 11 }), phase: 'rest' }, 'fortify');
    expect(p.health.maxPips).toBe(6);
    p = rs.chooseNode(p, rs.mapChoices(p)[0]!.id);
    p = rs.clearRoom(p, { clean: true });
    expect(p.phase).toBe('draft');
    p = rs.pickPerk(p, p.draft!.offers[0]!);
    expect(p.health.maxPips).toBeGreaterThanOrEqual(6);
  });
});
