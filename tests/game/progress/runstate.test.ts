import { describe, expect, it } from 'vitest';
import {
  bossNext, buy, chooseEvent, pickTaken, rerollPick, pickRerollPrice, chooseNode, openEvent, clearRoom, die, earn, enterBoss, leaveCache, leaveWorkshop, mapChoices, pickPerk, rerollOffer, restAt,
  roomSetup, setGun, setPips, skipDraft, startRun, type RunProgress,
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
      case 'pick': log.push(`card ${p.pick!.source} ${p.pick!.draws}`); p = pickTaken(p); break;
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

  it('every path meets a workshop each act: acts II and III open at one, whatever the map', () => {
    for (let s = 0; s < 40; s++) {
      const { log } = play(s * 13 + 5, s);
      for (const act of [1, 2]) {
        const i = log.indexOf(`boss ${act}`);
        // The boss's room and card(s) come first, then the next act's workshop before any node of it.
        const after = log.slice(i + 1);
        const firstPick = after.findIndex((l) => l.startsWith('pick '));
        const shop = after.findIndex((l) => l.startsWith('shelf '));
        expect(shop, `seed ${s} act ${act}: ${after.slice(0, 6).join(' | ')}`).toBeGreaterThanOrEqual(0);
        expect(shop, `seed ${s} act ${act}`).toBeLessThan(firstPick);
      }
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

  it('clearing pays scrap and opens PICK A CHANGE (no perk draft); an elite clear is an elite pick', () => {
    let p = startRun({ seed: 11 });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    expect(p.scrap).toBeGreaterThan(0);
    expect(p.phase).toBe('pick');
    expect(p.draft).toBeNull();
    expect(p.pick).toEqual({ source: 'room', step: 0, draws: 0, left: 1 });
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
          expect(q.pick!.source).toBe('elite');
          return;
        }
        q = clearRoom(q, { clean: true });
        q = pickTaken(q);
      }
    }
    throw new Error('no elite found in 200 seeds');
  });

  it('perks refold the mods and max pips follow', () => {
    let p = startRun({ seed: 3 });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    const forced: RunProgress = { ...p, phase: 'draft', pick: null, draft: { offers: ['spare-plating', 'tailwind', 'haggler'], pity: 0 } };
    const q = pickPerk(forced, 'spare-plating');
    expect(q.mods.maxPips).toBe(6);
    expect(q.health.maxPips).toBe(6);
    expect(q.health.pips).toBe(p.health.pips + 1);
    expect(q.phase).toBe('map');
    expect(() => pickPerk(forced, 'bulwark')).toThrow();
  });

  it('a pick reroll spends a free reroll, else scrap (dearer each time on the same screen), and draws again', () => {
    let p = startRun({ seed: 3, startBonus: null });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    // No free reroll: it costs scrap, 15 in act I, ×1.5 the next time on the same screen.
    expect(pickRerollPrice({ ...p, scrap: 0 })).toBe(15);
    expect(() => rerollPick({ ...p, scrap: 0 })).toThrow(/not enough scrap/);
    const paid = rerollPick({ ...p, scrap: 100 });
    expect(paid.scrap).toBe(85);
    expect(paid.pick!.draws).toBe(1);
    expect(pickRerollPrice(paid)).toBe(23);
    const r = rerollPick({ ...p, rerolls: 1 });
    expect(r.rerolls).toBe(0);
    expect(r.pick!.draws).toBe(1);
  });

  it('draft rerolls spend free rerolls and change the offer; skip pays a little', () => {
    let p = startRun({ seed: 3, startBonus: null });
    p = chooseNode(p, mapChoices(p)[0]!.id);
    p = clearRoom(p, { clean: true });
    p = { ...p, phase: 'draft', pick: null, draft: { offers: ['spare-plating', 'tailwind', 'haggler'], pity: 0 } };
    expect(() => rerollOffer(p)).toThrow(/no rerolls/);
    const rich = { ...p, rerolls: 1 };
    const r = rerollOffer(rich);
    expect(r.rerolls).toBe(0);
    expect(r.draft!.offers).not.toEqual(p.draft!.offers);
    const skipped = skipDraft(p);
    expect(skipped.scrap).toBeGreaterThan(p.scrap);
    expect(skipped.phase).toBe('map');
  });

  it('start bonuses: scrap, a free draft, an extra pick', () => {
    expect(startRun({ seed: 1, startBonus: 'nest-egg' }).scrap).toBe(40);
    const d = startRun({ seed: 1, startBonus: 'rare-find' });
    expect(d.phase).toBe('draft');
    expect(PERK_BY_ID.get(d.draft!.offers[0]!)!.rarity).not.toBe('common');
    expect(pickPerk(d, d.draft!.offers[0]!).phase).toBe('map');
    let w = startRun({ seed: 1, startBonus: 'spare-words' });
    expect(w.extraPicks).toBe(1);
    w = clearRoom(chooseNode(w, mapChoices(w)[0]!.id), { clean: true });
    expect(w.pick!.left).toBe(2);
    expect(w.extraPicks).toBe(0);
    w = pickTaken(w);
    expect(w.phase).toBe('pick');
    expect(pickTaken(w).phase).toBe('map');
  });

  it('workshop buys cost scrap and do what they say', () => {
    for (let s = 0; s < 300; s++) {
      let p = startRun({ seed: s });
      const ws = mapChoices(p).find((n) => n.type === 'workshop');
      if (!ws) { p = chooseNode(p, mapChoices(p)[0]!.id); p = clearRoom(p, { clean: true }); p = pickTaken(p); }
      const w2 = mapChoices(p).find((n) => n.type === 'workshop');
      if (!w2) continue;
      p = { ...chooseNode(p, w2.id), scrap: 500, health: { pips: 3, maxPips: 5, patches: 0 } };
      const prices = workshopPrices(1);
      const healed = buy(p, { t: 'heal' });
      expect(healed.health.pips).toBe(4);
      expect(healed.scrap).toBe(500 - prices.heal);
      // EXTRA PICK: a pick now, then back to the workshop; its cards reroll for the workshop's price.
      const extra = buy(p, { t: 'change' });
      expect(extra.phase).toBe('pick');
      expect(extra.pick!.source).toBe('workshop');
      expect(extra.scrap).toBe(500 - prices.change);
      expect(pickRerollPrice({ ...extra, rerolls: 0 })).toBe(prices.reroll);
      expect(rerollPick({ ...extra, rerolls: 0 }).scrap).toBe(500 - prices.change - prices.reroll);
      expect(pickTaken(extra).phase).toBe('workshop');
      expect(buy(p, { t: 'maxPip' }).health).toEqual({ pips: 4, maxPips: 6, patches: 0 });
      const id = p.workshop!.shelf[0]!;
      const bought = buy(p, { t: 'perk', id, rarity: PERK_BY_ID.get(id)!.rarity });
      expect(bought.perks[id]).toBe(1);
      expect(bought.workshop!.shelf).toContain(id);
      expect(bought.workshop!.sold).toContain(id);
      expect(() => buy({ ...bought, scrap: 999 }, { t: 'perk', id, rarity: PERK_BY_ID.get(id)!.rarity })).toThrow(/sold/);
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
      p = leaveCache({ ...p, phase: 'cache', cache: { scrap: 0, perkFloor: 'common' } });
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
    expect(p.phase).toBe('pick');
    p = rs.grantPerk(rs.pickTaken(p), 'tailwind');
    expect(p.health.maxPips).toBeGreaterThanOrEqual(6);
  });
});
