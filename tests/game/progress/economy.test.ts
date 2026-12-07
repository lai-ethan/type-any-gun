import { describe, expect, it } from 'vitest';
import {
  HEALS_PER_VISIT, KILL_SCRAP, MAX_PIPS, cacheReward, cannotBuy, clearScrap, comboScrap, healAfterBoss, healAfterClear, killScrap,
  objectiveScrap, openWorkshop, priceOf, rest, setMaxPips, workshopPrices, type Health,
} from '../../../src/game/progress/economy';
import { ENEMY_KINDS } from '../../../src/sim/enemies';
import { BASE_MODS } from '../../../src/game/progress/mods';
import { makeRng } from '../../../src/game/progress/rng';
import { ACTS, unitsPerWave, type ActNumber } from '../../../src/game/progress/acts';
import {
  bossNext, buy, chooseEvent, chooseNode, openEvent, clearRoom, earn, enterBoss, leaveCache, leaveWorkshop, mapChoices, pickPerk, pickTaken, restAt, roomSetup, startRun,
  type RunProgress,
} from '../../../src/game/progress/runstate';

const H = (pips: number, maxPips = 5, patches = 0): Health => ({ pips, maxPips, patches });

describe('income', () => {
  it('pays for every sim enemy kind; swarm pays nothing', () => {
    for (const k of ENEMY_KINDS) expect(KILL_SCRAP[k], k).toBeDefined();
    expect(killScrap('swarm', undefined)).toBe(0);
    expect(killScrap('chaser', 'elite')).toBe(3);
    expect(killScrap('shield', 'miniboss', 1.5)).toBe(11);
  });

  it('combo, clear and objective scrap grow as designed', () => {
    expect(comboScrap(9)).toBe(0);
    expect(comboScrap(25)).toBe(6);
    expect(clearScrap('elite', 1, false)).toBeGreaterThan(clearScrap('fight', 1, false) * 2);
    expect(clearScrap('fight', 3, false)).toBeGreaterThan(clearScrap('fight', 1, false));
    expect(clearScrap('fight', 1, true)).toBeGreaterThan(clearScrap('fight', 1, false));
    expect(objectiveScrap(2)).toBeGreaterThan(objectiveScrap(1));
  });

  it('caches pay 30–45 × act and sometimes hold a perk', () => {
    let perks = 0;
    for (let s = 0; s < 1000; s++) {
      const c = cacheReward(makeRng(s), 1);
      expect(c.scrap).toBeGreaterThanOrEqual(30);
      expect(c.scrap).toBeLessThanOrEqual(45);
      if (c.perkFloor) perks++;
    }
    expect(perks / 1000).toBeGreaterThan(0.25);
    expect(perks / 1000).toBeLessThan(0.45);
  });
});

describe('workshop', () => {
  it('prices grow by act and fall with priceMul', () => {
    const a1 = workshopPrices(1);
    const a3 = workshopPrices(3);
    expect(a3.heal).toBeGreaterThan(a1.heal);
    expect(workshopPrices(1, 0.5).perk.rare).toBeLessThan(a1.perk.rare);
    expect(a1.perk.common).toBeLessThan(a1.perk.rare);
    expect(a1.perk.rare).toBeLessThan(a1.perk.epic);
  });

  it('stocks a shelf of distinct perks and enforces its limits', () => {
    const w = openWorkshop(makeRng(3), 1, { owned: {}, pools: ['base'], act: 1 });
    expect(w.shelf.length).toBe(3);
    expect(new Set(w.shelf).size).toBe(3);
    expect(cannotBuy(w, { t: 'heal' }, 0, 3, 5)).toBe('not enough scrap');
    expect(cannotBuy(w, { t: 'heal' }, 999, 5, 5)).toBe('full health');
    expect(cannotBuy({ ...w, healsLeft: 0 }, { t: 'heal' }, 999, 3, 5)).toBe('sold out');
    expect(cannotBuy(w, { t: 'perk', id: 'nope', rarity: 'common' }, 999, 3, 5)).toBe('not on the shelf');
    expect(cannotBuy(w, { t: 'heal' }, 999, 3, 5)).toBeNull();
    expect(priceOf({ ...w, rerolls: 2 }, { t: 'reroll' })).toBeGreaterThan(priceOf(w, { t: 'reroll' }));
    expect(HEALS_PER_VISIT).toBe(2);
  });
});

describe('health', () => {
  it('a whole pip per clear', () => {
    let h = H(2);
    h = healAfterClear(h, BASE_MODS);
    expect(h.pips).toBe(3);
    expect(h.patches).toBeCloseTo(0, 9);
    h = healAfterClear(h, BASE_MODS);
    expect(h.pips).toBe(4);
  });

  it('nothing banks while full: the next clear after a hurt heals its own +1, never a refill', () => {
    let h = H(5);
    for (let i = 0; i < 10; i++) h = healAfterClear(h, BASE_MODS);
    expect(h.pips).toBe(5);
    expect(h.patches).toBe(0);
    h = healAfterClear({ ...h, pips: 2 }, BASE_MODS);
    expect(h.pips).toBe(3);
    expect(healAfterBoss({ pips: 1, maxPips: 5, patches: 0 }, BASE_MODS).pips).toBe(3);
  });

  // A boss heals two (it was three: a decent player left every boss full and the run's health came from them).
  it('boss heals two, rest heals two or fortifies', () => {
    expect(healAfterBoss(H(1), BASE_MODS).pips).toBe(3);
    expect(healAfterBoss(H(4), BASE_MODS).pips).toBe(5);
    expect(rest(H(1), 'heal', BASE_MODS)).toEqual(H(3));
    expect(rest(H(3), 'fortify', BASE_MODS)).toEqual(H(4, 6));
    expect(rest(H(9, 9), 'fortify', BASE_MODS)).toEqual(H(9, 9));
    expect(MAX_PIPS).toBe(9);
  });

  it('max pips: a gain adds pips, a loss clamps, never below 1', () => {
    expect(setMaxPips(H(3), 6)).toEqual(H(4, 6));
    expect(setMaxPips(H(5), 4)).toEqual(H(4, 4));
    expect(setMaxPips(H(1), 0).pips).toBe(1);
  });
});

/**
 * A simulated average run: random map choices, every enemy killed, an average
 * combo, 40% of rooms clean, half the objectives won, the first offer always
 * taken, no buying (to measure income). Income per act ÷ the act's average buy
 * (a pip, a common perk, a change) is the number of buys the act affords.
 */
function simulate(seed: number): { incomeByAct: number[]; basketByAct: number[] } {
  const rng = makeRng(seed);
  let p: RunProgress = startRun({ seed });
  const incomeByAct = [0, 0, 0];
  const basketByAct = ACTS.map((a) => { const pr = workshopPrices(a); return (pr.heal + pr.perk.common + pr.change) / 3; });
  const pay = (act: ActNumber, before: number, after: number) => { incomeByAct[act - 1]! += after - before; };
  for (let guard = 0; guard < 100 && p.phase !== 'won'; guard++) {
    const act = p.act;
    const before = p.scrap;
    if (p.phase === 'map') {
      if (bossNext(p)) p = enterBoss(p);
      else { const c = mapChoices(p); p = chooseNode(p, c[Math.floor(rng.next() * c.length)]!.id); }
    } else if (p.phase === 'room' || p.phase === 'boss') {
      const setup = roomSetup(p);
      let kills = 0;
      for (const r of setup.plan.rows) kills += r.count * killScrapFor(r.kind, r.rank);
      const live = kills + comboScrap(Math.round(setup.plan.units * 0.4));
      p = earn(p, live);
      p = clearRoom(p, { clean: rng.next() < 0.4, objectiveWon: setup.objective !== null && rng.next() < 0.5 });
    } else if (p.phase === 'pick') p = pickTaken(p);
    else if (p.phase === 'draft') p = pickPerk(p, p.draft!.offers[0]!);
    else if (p.phase === 'event') p = chooseEvent(p, openEvent(p)!.options.length - 1);
    else if (p.phase === 'cache') p = leaveCache(p);
    else if (p.phase === 'workshop') p = leaveWorkshop(p);
    else if (p.phase === 'rest') p = restAt(p, 'heal');
    pay(act, before, p.scrap);
  }
  expect(p.phase).toBe('won');
  return { incomeByAct, basketByAct };
}
const killScrapFor = (kind: string, rank?: 'elite' | 'miniboss') => killScrap(kind, rank);

describe('economy sanity (simulated average runs)', () => {
  // Income grows faster than prices (×1.7 an act against ×1.2): a later act's one or two visits afford about two buys each.
  it('an average act affords about 2–4 workshop buys, more later', () => {
    const N = 200;
    const buys = [0, 0, 0];
    for (let s = 0; s < N; s++) {
      const r = simulate(s * 977 + 5);
      for (let a = 0; a < 3; a++) buys[a]! += r.incomeByAct[a]! / r.basketByAct[a]! / N;
    }
    for (let a = 0; a < 3; a++) {
      // Act I's lighter elite and challenge rooms pay a little less: 1.9 there.
      expect(buys[a], `act ${a + 1}: ${buys[a]!.toFixed(2)} buys`).toBeGreaterThanOrEqual(a === 0 ? 1.9 : 2);
      // Rooms send about twice the enemies they did (more waves), so kills pay more; the workshop has more to sell
      // (FULL HEAL, RARE PICK) and scrap left at the end turns into score: up to five and a half buys an act.
      expect(buys[a], `act ${a + 1}: ${buys[a]!.toFixed(2)} buys`).toBeLessThanOrEqual(5.5);
    }
  });

  it('never more than LIVE_CAP per wave in a real run', () => {
    let p = startRun({ seed: 9 });
    const rng = makeRng(1);
    for (let guard = 0; guard < 100 && p.phase !== 'won'; guard++) {
      if (p.phase === 'map') { if (bossNext(p)) p = enterBoss(p); else { const c = mapChoices(p); p = chooseNode(p, c[Math.floor(rng.next() * c.length)]!.id); } }
      else if (p.phase === 'room' || p.phase === 'boss') { for (const w of unitsPerWave(roomSetup(p).plan)) expect(w).toBeLessThanOrEqual(40); p = clearRoom(p, { clean: true }); }
      else if (p.phase === 'pick') p = pickTaken(p);
      else if (p.phase === 'draft') p = pickPerk(p, p.draft!.offers[0]!);
      else if (p.phase === 'cache') p = leaveCache(p);
      else if (p.phase === 'event') p = chooseEvent(p, openEvent(p)!.options.length - 1);
      else if (p.phase === 'workshop') p = buyWhatYouCan(p);
      else if (p.phase === 'rest') p = restAt(p, 'fortify');
    }
    expect(p.phase).toBe('won');
  });
});

function buyWhatYouCan(p: RunProgress): RunProgress {
  for (let i = 0; i < 5; i++) {
    try { p = buy(p, { t: 'change' }); } catch { break; }
    // An EXTRA PICK opens its pick; taking it comes back to the workshop.
    while (p.phase === 'pick') p = pickTaken(p);
  }
  return leaveWorkshop(p);
}
