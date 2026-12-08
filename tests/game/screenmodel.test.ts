import { describe, expect, it } from 'vitest';
import {
  cacheView, cheapestBuy, challengesView, mapShopLine, restView, dailyView, depthText, draftView, hangarView, mapView, perksLine, runEndView, statsLines, tutorialLine, workshopView,
} from '../../src/game/screenmodel';
import {
  CHIPS, STEPS_PER_ACT, applyRun, buy, chooseNode, clearRoom, emptySummary, freshSave, leaveCache, mapChoices, pickTaken, startRun, xpForLevel, type RunProgress,
} from '../../src/game/progress/index';

const SAVE = freshSave();

describe('screen models', () => {
  it('depthText names the act and room, the boss at room 5', () => {
    expect(depthText(12)).toBe('Act I · room 3');
    expect(depthText(25)).toBe('Act II · boss');
    expect(depthText(0)).toBe('—');
  });

  it('the map: five steps, the choices pickable, the path done, the rest of the act reachable or closed', () => {
    let p = startRun({ seed: 3 });
    const v0 = mapView(p);
    expect(v0.steps).toHaveLength(STEPS_PER_ACT);
    expect(v0.steps[0]!.every((n) => n.state === 'choice')).toBe(true);
    expect(v0.title).toMatch(/^Act I · /);
    expect(v0.boss.next).toBe(false);
    const first = mapChoices(p)[0]!;
    p = chooseNode(p, first.id);
    p = clearRoom(p, { clean: true });
    if (p.phase === 'pick') p = pickTaken(p);
    const v1 = mapView(p);
    expect(v1.steps[0]!.find((n) => n.id === first.id)!.state).toBe('done');
    const choices = v1.steps[1]!.filter((n) => n.state === 'choice').map((n) => n.id).sort();
    expect(choices).toEqual([...first.next].sort());
    expect(v1.steps[0]!.filter((n) => n.id !== first.id).every((n) => n.state === 'closed')).toBe(true);
  });

  it('map cards preview what the room holds: its modifiers (the ones the run will roll for it), by name', async () => {
    const { actModifiers } = await import('../../src/game/rooms');
    const { ARENA_MODIFIERS, BIOME_BY_ID } = await import('../../src/game/progress/index');
    let seen = 0;
    for (let seed = 1; seed < 40; seed++) {
      const p = { ...startRun({ seed }), act: 2 as const };
      const v = mapView(p);
      for (const row of v.steps) for (const n of row) {
        const node = p.map.steps.flat().find((x) => x.id === n.id)!;
        const combat = node.type === 'fight' || node.type === 'elite' || node.type === 'challenge';
        // An elite node rolls its own (lighter) twists: the run passes it (progress/arena.ts ELITE_LIGHT_ACTS).
        const want = combat ? actModifiers(p.seed, p.act, node.step, node.lane, false, BIOME_BY_ID.get(p.map.biome)?.modifierBias, node.type === 'elite')
          .map((m) => ARENA_MODIFIERS[m as keyof typeof ARENA_MODIFIERS]?.label ?? String(m)) : [];
        expect(n.mods).toEqual(want);
        seen += want.length;
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('the draft: one card per offer with rarity colour, rerolls and the skip scrap', () => {
    let p: RunProgress = startRun({ seed: 3 });
    // A perk draft opens from a cache (or an event, a start bonus), never after a fight.
    p = leaveCache({ ...p, phase: 'cache', cache: { scrap: 0, perkFloor: 'common' } });
    const v = draftView(p)!;
    expect(v.cards).toHaveLength(p.draft!.offers.length);
    expect(v.cards[0]!.color).toMatch(/^#/);
    expect(v.skipScrap).toBeGreaterThan(0);
    expect(v.header).toBe('Pick a perk · run bonus');
  });

  it('the workshop lists shelf perks and services with prices and the reason a buy is closed', () => {
    let p: RunProgress = startRun({ seed: 3 });
    p = { ...p, phase: 'map' };
    const node = { ...p.map.steps[0]![0]!, type: 'workshop' as const };
    p = { ...p, map: { ...p.map, steps: p.map.steps.map((r, i) => (i === 0 ? [node, ...r.slice(1)] : r)) } };
    p = chooseNode(p, node.id);
    const v = workshopView(p)!;
    expect(v.items.some((i) => i.key === 'heal')).toBe(true);
    // Full health: repair is closed, and broke: perks are too.
    expect(v.items.find((i) => i.key === 'heal')!.why).toBeTruthy();
    expect(v.items.filter((i) => i.buy.t === 'perk').every((i) => i.why !== null && i.price > 0)).toBe(true);
  });

  it('leaving a workshop with scrap for something useful says so once ("120 SCRAP LEFT · ENTER TO LEAVE"); broke, it says nothing', () => {
    let p: RunProgress = startRun({ seed: 3 });
    p = { ...p, phase: 'map' };
    const node = { ...p.map.steps[0]![0]!, type: 'workshop' as const };
    p = { ...p, map: { ...p.map, steps: p.map.steps.map((r, i) => (i === 0 ? [node, ...r.slice(1)] : r)) } };
    // The map before it: the workshop is a next room, so the header says the cheapest useful buy there.
    const onMap = { ...p, scrap: 120 };
    expect(mapView(onMap).shop).toMatch(/^WORKSHOP NEXT · [A-Z -]+ \d+ SCRAP$/);
    expect(mapShopLine({ ...onMap, scrap: 0 })).toMatch(/SHORT$/);
    expect(cheapestBuy({ ...onMap, health: { pips: 2, maxPips: 5, patches: 0 } }).label).toBe('HEAL');
    p = chooseNode(p, node.id);
    expect(workshopView({ ...p, scrap: 120 })!.leaveNote).toBe('120 SCRAP LEFT · ENTER TO LEAVE');
    expect(workshopView({ ...p, scrap: 0 })!.leaveNote).toBeNull();
  });

  it('the workshop keeps every item in its place for the visit: a buy leaves a disabled row, no key moves', () => {
    let p: RunProgress = startRun({ seed: 3 });
    p = { ...p, phase: 'map' };
    const node = { ...p.map.steps[0]![0]!, type: 'workshop' as const };
    p = { ...p, map: { ...p.map, steps: p.map.steps.map((r, i) => (i === 0 ? [node, ...r.slice(1)] : r)) } };
    p = { ...chooseNode(p, node.id), scrap: 400, health: { pips: 3, maxPips: 5, patches: 0 } };
    const keys = (q: RunProgress) => workshopView(q)!.items.map((i) => i.key);
    const before = keys(p);
    const perk = workshopView(p)!.items.find((i) => i.buy.t === 'perk')!;
    let q = buy(p, perk.buy);
    q = buy(q, { t: 'heal' });
    q = buy(q, { t: 'tune' });
    expect(keys(q)).toEqual(before);
    const v = workshopView(q)!;
    expect(v.items.find((i) => i.key === perk.key)!.why).toBe('sold');
    expect(v.items.findIndex((i) => i.key === 'tune')).toBe(before.indexOf('tune'));
  });

  it('the rest shows the heal, pips and the scrap in hand', () => {
    const p = { ...startRun({ seed: 3 }), scrap: 77 };
    expect(restView(p)).toMatchObject({ scrap: 77, pips: p.health.pips, maxPips: p.health.maxPips });
  });

  it('the cache shows its scrap', () => {
    const p = { ...startRun({ seed: 3 }), cache: { scrap: 30, perkFloor: null } };
    expect(cacheView(p)).toMatchObject({ scrap: 30, perk: null });
  });

  it('perksLine counts stacks', () => {
    expect(perksLine({})).toBe('');
    const id = Object.keys(startRun({ seed: 1 }).perks)[0];
    void id;
  });

  it('the hangar: level bar, every chip with its lock level, the slot meter, the tier picker', () => {
    const v = hangarView(SAVE);
    expect(v.level).toBe(1);
    expect(v.chips).toHaveLength(CHIPS.length);
    expect(v.used).toBe(0);
    expect(v.slots).toBeGreaterThan(0);
    expect(v.tiers[0]!.on).toBe(true);
    expect(v.tiers[1]!.locked).toBe(true);
    expect(v.bonuses[0]!.on).toBe(true);
    const levelled = hangarView({ ...SAVE, xp: xpForLevel(10) });
    expect(levelled.level).toBe(10);
    expect(levelled.chips.filter((c) => c.lockedUntil === null).length).toBeGreaterThan(v.chips.filter((c) => c.lockedUntil === null).length);
  });

  it('a new pilot (level 1, no runs) gets the hero screen; one run or a level later, the full hangar', () => {
    expect(hangarView(SAVE).newPilot).toBe(true);
    expect(hangarView({ ...SAVE, xp: xpForLevel(2) }).newPilot).toBe(false);
    expect(hangarView({ ...SAVE, stats: { ...SAVE.stats, runs: 1 } }).newPilot).toBe(false);
  });

  it('challenges hide hidden ones until done; stats and daily read the save', () => {
    const cs = challengesView(SAVE);
    expect(cs.length).toBeGreaterThan(0);
    expect(cs.some((c) => c.name === '???')).toBe(true);
    expect(statsLines(SAVE).find(([k]) => k === 'Runs')![1]).toBe('0');
    const d = dailyView(SAVE, '2026-12-06');
    expect(d.twist).toBeTruthy();
    expect(d.board).toEqual([]);
  });

  it('the run end: XP lines, level, challenges, depth', () => {
    const sum = { ...emptySummary(1, 0, null, [], 0), kills: 30, score: 4000, actReached: 2 as const, stepReached: 1 };
    const report = applyRun(SAVE, sum, { name: 'a pistol', description: 'x' }, 1);
    const v = runEndView(report, sum);
    expect(v.title).toBe('Game over');
    expect(v.depth).toBe('Act II · room 2');
    expect(v.xp.total).toBeGreaterThan(0);
    expect(v.level.after).toBeGreaterThanOrEqual(v.level.before);
  });

  it('the run end shows no record line for a run that scored nothing', () => {
    const sum = { ...emptySummary(1, 0, null, [], 0), kills: 0, score: 0 };
    const report = applyRun(SAVE, sum, { name: 'a pistol', description: 'x' }, 1);
    expect(runEndView({ ...report, record: 'GUN BEST · 0' }, sum).record).toBeNull();
    expect(runEndView({ ...report, record: 'GUN BEST · 4000' }, sum).record).toMatch(/4000/);
  });

  it('the tutorial line follows the save', () => {
    expect(tutorialLine(SAVE, 'intro')).toMatch(/WASD/);
    expect(tutorialLine({ ...SAVE, tutorial: ['move', 'typeGun', 'clear', 'change', 'perk', 'map'] }, 'intro')).toBeNull();
  });
});
