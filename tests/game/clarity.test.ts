import { describe, expect, it } from 'vitest';
import {
  HOW_TO_PLAY, MAP_LEGEND, SCREEN_HINTS, firstRun, hintSeen, hintsReset, mapView, nodeFace, restView, screenHint, whereLine, workshopView,
  type HintKey,
} from '../../src/game/screenmodel';
import {
  CHANGE_EXAMPLES, CONTROLS_CARD_S, POWER_WHY, TRADE_WHY, boxHelp, extrasShown, plainWords, powerSum, roomLine,
} from '../../src/game/hudmodel';
import {
  CHIPS, EVENTS, NODE_INFO, PERKS, STEPS_PER_ACT, TUTORIAL, chooseNode, freshSave, nodeRisk, startRun, type RunProgress,
} from '../../src/game/progress/index';

const KEYS = Object.keys(SCREEN_HINTS) as HintKey[];

describe('first-time notes', () => {
  it('every screen type has a one-line note, shown until it is dismissed', () => {
    for (const k of ['map', 'draft', 'workshop', 'event', 'cache', 'rest'] as HintKey[]) {
      expect(SCREEN_HINTS[k].length).toBeGreaterThan(10);
      expect(SCREEN_HINTS[k]).not.toMatch(/\n/);
    }
    const save = freshSave();
    for (const k of KEYS) expect(screenHint(save, k)).toBe(SCREEN_HINTS[k]);
  });

  it('a dismissed note never shows again; the others still do', () => {
    const tutorial = hintSeen(freshSave().tutorial, 'map');
    expect(screenHint({ tutorial }, 'map')).toBeNull();
    expect(screenHint({ tutorial }, 'draft')).toBe(SCREEN_HINTS.draft);
    // Marking it twice keeps one entry.
    expect(hintSeen(tutorial, 'map').filter((t) => t === 'hint:map')).toHaveLength(1);
  });

  it('pause can bring every note back, and leaves the tutorial steps alone', () => {
    let t: string[] = ['move', 'typeGun', 'hint:controls'];
    for (const k of KEYS) t = hintSeen(t, k);
    const back = hintsReset(t);
    expect(back).toEqual(['move', 'typeGun']);
    for (const k of KEYS) expect(screenHint({ tutorial: back }, k)).toBe(SCREEN_HINTS[k]);
  });

  it('a first run is a save with no finished run', () => {
    const s = freshSave();
    expect(firstRun(s)).toBe(true);
    expect(firstRun({ ...s, stats: { ...s.stats, runs: 1 } })).toBe(false);
  });
});

describe('what waits until after the first run', () => {
  it('score, combo, their callouts and the map twists are hidden on a first run and shown after', () => {
    expect(Object.values(extrasShown(true)).every((v) => v === false)).toBe(true);
    expect(Object.values(extrasShown(false)).every((v) => v === true)).toBe(true);
  });

  it('the controls card lasts a few seconds of the first fight', () => {
    expect(CONTROLS_CARD_S).toBeGreaterThan(5);
    expect(CONTROLS_CARD_S).toBeLessThan(30);
  });
});

describe('the boxes say what to type and what it costs', () => {
  it('the first box asks for a gun; the cleared box asks for a free change and offers examples', () => {
    const gun = boxHelp('Describe your gun');
    expect(gun.kind).toBe('gun');
    expect(gun.examples!.length).toBeGreaterThan(3);
    const change = boxHelp('Room cleared: type one change to your gun');
    expect(change.kind).toBe('change');
    expect(change.hint).toMatch(/free/i);
    expect(change.hint).toMatch(/keeps it/);
    expect(change.examples).toBe(CHANGE_EXAMPLES);
  });

  it('the gun power panel says why a change takes power from something else', () => {
    expect(POWER_WHY).toMatch(/same power/);
    expect(TRADE_WHY).toMatch(/weaker/);
    expect(powerSum(80, 100, 0)).toBe('80 of 100 used');
    expect(powerSum(80, 100, 12)).toBe('80 of 100 used · +12 bonus from changes');
  });
});

describe('where you are', () => {
  it('the room line reads in words', () => {
    expect(roomLine('ACT I · 2/5 · 37 scrap')).toBe('ACT I · ROOM 2 OF 5 · 37 SCRAP');
    expect(plainWords('You died in Act I · step 2 with 3 pips')).toBe('You died in Act I · room 2 with 3 health');
  });

  it('every between-rooms screen names the act and the room', () => {
    const p = startRun({ seed: 3 });
    expect(whereLine({ ...p, phase: 'map' })).toBe(`Act I of 3 · room 1 of ${STEPS_PER_ACT}, then the boss`);
    expect(whereLine({ ...p, phase: 'boss' })).toBe('Act I of 3 · the boss');
    const done = Array.from({ length: STEPS_PER_ACT }, (_, i) => `n${i}`);
    expect(whereLine({ ...p, phase: 'map', node: null, path: done })).toBe('Act I of 3 · the boss is next');
    expect(mapView({ ...p, phase: 'map' }).where).toMatch(/^Act I of 3/);
  });

  it('the map has a legend for every room type and the boss', () => {
    const glyphs = MAP_LEGEND.map((l) => l.glyph);
    for (const g of ['⚔', '☠', '◎', '▣', '⚙', '✚', '❖', '♛']) expect(glyphs).toContain(g);
  });

  it('fight cards give their length in waves, not a foe count', () => {
    expect(nodeFace('fight', 1, NODE_INFO.fight.blurb, 2).lines[0]).toBe('2 waves');
    expect(nodeFace('fight', 1, NODE_INFO.fight.blurb, 1).lines[0]).toBe('1 wave');
  });
});

function shopRun(scrap: number): RunProgress {
  let p: RunProgress = { ...startRun({ seed: 3 }), phase: 'map' };
  const node = { ...p.map.steps[0]![0]!, type: 'workshop' as const };
  p = { ...p, map: { ...p.map, steps: p.map.steps.map((r, i) => (i === 0 ? [node, ...r.slice(1)] : r)) } };
  return { ...chooseNode(p, node.id), scrap };
}

describe('the rest and the workshop', () => {

  it('at full health the rest says why it will not heal and makes +1 max health the default', () => {
    const p = startRun({ seed: 3 });
    const full = restView({ ...p, health: { ...p.health, pips: p.health.maxPips } });
    expect(full.healWhy).toBe('Already at full health');
    expect(full.primary).toBe('fortify');
    const hurt = restView({ ...p, health: { ...p.health, pips: p.health.maxPips - 1 } });
    expect(hurt.healWhy).toBeNull();
    expect(hurt.primary).toBe('heal');
  });

  it('the workshop lists what you can buy first, says how scrap is earned, and names the extra gun change', () => {
    const v = workshopView(shopRun(60))!;
    expect(v.sub).toMatch(/scrap \(earned in fights\)/);
    const perks = v.items.filter((i) => i.buy.t === 'perk');
    const services = v.items.filter((i) => i.buy.t !== 'perk');
    for (const group of [perks, services]) {
      const firstClosed = group.findIndex((i) => i.why !== null);
      if (firstClosed >= 0) expect(group.slice(firstClosed).every((i) => i.why !== null)).toBe(true);
    }
    expect(v.items.find((i) => i.key === 'change')!.label).toBe('Extra gun change');
  });
});

describe('one word for each thing', () => {
  const p = startRun({ seed: 3 });
  const texts: [string, string][] = [
    ...PERKS.map((x) => [`perk ${x.id}`, `${x.name} ${x.blurb}`] as [string, string]),
    ...CHIPS.map((x) => [`chip ${x.id}`, `${x.name} ${x.blurb}`] as [string, string]),
    ...EVENTS.map((e) => [`event ${e.id}`, [e.title, e.text, ...e.options.map((o) => o.label)].join(' ')] as [string, string]),
    ...Object.entries(NODE_INFO).map(([k, v]) => [`node ${k}`, `${v.label} ${v.blurb}`] as [string, string]),
    ...(['fight', 'elite', 'cache', 'workshop', 'rest', 'event'] as const).map((t) => [`risk ${t}`, nodeRisk({ type: t }, 1)] as [string, string]),
    ...TUTORIAL.map((t) => [`tutorial ${t.step}`, t.text] as [string, string]),
    ...Object.entries(SCREEN_HINTS).map(([k, v]) => [`hint ${k}`, v] as [string, string]),
    ...HOW_TO_PLAY.map((h) => [`how ${h.term}`, `${h.term} ${h.text}`] as [string, string]),
    ...workshopView(shopRun(0))!.items.map((i) => [`shop ${i.key}`, `${i.label} ${i.blurb} ${i.why ?? ''}`] as [string, string]),
    ['shop sub', workshopView(shopRun(0))!.sub],
    ['rest', restView(p).healWhy ?? ''],
  ];

  it('health is health: no pips anywhere the player reads', () => {
    for (const [where, text] of texts) expect(text, where).not.toMatch(/\bpips?\b/i);
  });

  it('no old shop words (repair, restock, patch up) and no "step" for a room', () => {
    for (const [where, text] of texts) {
      expect(text, where).not.toMatch(/\b(repair|restock|patch up)\b/i);
      expect(text, where).not.toMatch(/\bstep \d/i);
    }
  });

  it('the tutorial lines stay short enough to read mid-fight', () => {
    for (const t of TUTORIAL) expect(t.text.length, t.step).toBeLessThanOrEqual(60);
  });

  it('How to play says what a perk, scrap, health and a gun change are', () => {
    const terms = HOW_TO_PLAY.map((h) => h.term);
    for (const t of ['Perks', 'Scrap', 'Health', 'Gun changes']) expect(terms).toContain(t);
  });
});
