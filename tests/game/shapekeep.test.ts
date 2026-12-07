// A SHAPE card ("MAKE IT A MUSKET") changes the frame, the model and the handling, and keeps what the player typed
// and picked: the shot count (a 5-barrel shotgun made a musket is a 5-barrel volley musket), the effects, the
// flights, the creature it fires. A shape that cannot carry one of them is not offered. Shapes are rare: at most
// one a screen, one screen in four, three screens a run; one shown (taken or passed over) never comes back, and over
// many runs many different shapes come up. A frame is a graft: the name keeps the typed words ("Rubber Duck Minigun").

import { describe, expect, it } from 'vitest';
import { PICK_POOL, SHAPE_GAP, SHAPE_SCREENS_MAX, carryTyped, heldId, heldPerScreen, heldTurns, isShapeId, offerPlan, shapeLoses, type PickScreen } from '../../src/game/picks';
import { Run, graftName } from '../../src/game/run';
import { interpret } from '../../src/interpret/index';
import { fakeHud, makeSim } from './fakes';

const START_GUNS = [
  'homing freezing shotgun with 5 barrels', 'chicken cannon', 'pistol', 'pump shotgun', 'smg', 'assault rifle', 'bolt action sniper',
  'rocket launcher', 'minigun', 'bow', 'crossbow', 'revolver', 'shotgun that fires bees', 'bouncing pistol', 'burning smg',
  'poison crossbow', 'cat launcher', 'piercing sniper rifle', 'triple barrel shotgun', 'exploding revolver', 'homing bow',
  'grenade launcher', 'freezing minigun', 'shocking nail gun',
];
const SHAPES = PICK_POOL.filter((o) => o.cat === 'shape' && o.edit !== undefined);

describe('a shape card keeps what was typed', () => {
  it('there are 19 shapes', () => {
    expect(PICK_POOL.filter((o) => o.cat === 'shape').length).toBe(19);
  });

  it('carryTyped keeps the shots, flights, effects and creature (or says it cannot)', async () => {
    const before = (await interpret('homing burning shotgun', undefined, {})).recipe;
    const musket = (await interpret('make it a musket', before, {})).recipe;
    const kept = carryTyped(before, musket)!;
    expect(kept.emitter.count).toBe(before.emitter.count);
    expect(shapeLoses(before, kept)).toBe('');
  });

  for (const [i, g] of START_GUNS.entries()) {
    it(`"${g}": every shape offered keeps its shots, effects, flights and creature`, async () => {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
      await run.start(5 + i, 0);
      await run.answer(g);
      const bad: string[] = [];
      for (const o of SHAPES) {
        if (o.fits && !o.fits(run.typedGun)) continue;
        const t = await run.tryOption(o);
        if (!t) continue;
        const lost = shapeLoses(t.before, t.after);
        if (lost) bad.push(`${o.title}: ${lost}`);
      }
      expect(bad, bad.join('\n')).toEqual([]);
    }, 60_000);
  }
});

describe('shapes are rare', () => {
  it('one screen in four at most, three a run, one shown never comes back, and many shapes come up over many runs', async () => {
    const gun = (await interpret('pump shotgun', undefined, {})).recipe;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const hist: PickScreen[] = [];
      for (let s = 0; s < 16; s++) {
        const plan = offerPlan({ seed, act: 1 + Math.floor(s / 5), step: s % 5, source: 'room', draws: 0, gun, perks: {}, held: [], history: hist });
        const sh = plan.candidates.shape[0];
        const offered = sh && sh.cat === 'shape' ? [sh.option.id] : [];
        for (const id of offered) {
          seen.add(id);
          expect(hist.some((h) => h.offered.includes(id)), `seed ${seed} screen ${s}: ${id} again`).toBe(false);
          for (let k = Math.max(0, s - SHAPE_GAP); k < s; k++) expect(hist[k]!.offered.some(isShapeId), `seed ${seed} screen ${s}: shapes ${s - k} screens apart`).toBe(false);
        }
        hist.push({ offered, taken: s % 3 === 0 ? offered[0] ?? null : null });
      }
      expect(hist.filter((h) => h.offered.some(isShapeId)).length, `seed ${seed}`).toBeLessThanOrEqual(SHAPE_SCREENS_MAX);
    }
    expect(seen.size).toBeGreaterThanOrEqual(10);
  });

  it('a whole run shows at most one shape a screen and at most three shape screens, never a "—" row', async () => {
    for (const [i, g] of ['smg', 'pump shotgun', 'pistol', 'bolt action sniper', 'rubber duck cannon', 'railgun'].entries()) {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
      await run.start(31 + i, 0);
      await run.answer(g);
      let shapeScreens = 0;
      for (let k = 0; k < 14; k++) {
        run.progress = { ...run.progress, act: (1 + Math.floor(k / 5)) as 1 | 2 | 3, phase: 'pick', pick: { source: 'room', step: k % 5, draws: 0, left: 1 } };
        (run.state as { phase: string }).phase = 'between';
        (run as unknown as { drawCards(): void }).drawCards();
        const cards = (await run.offersReady())!;
        const shapes = cards.filter((c) => c.cat === 'shape');
        expect(shapes.length, `${g} screen ${k}`).toBeLessThanOrEqual(1);
        if (shapes.length) shapeScreens++;
        for (const c of cards) for (const r of c.rows) expect(r.text, `${g}: ${c.title}`).not.toContain('—');
        for (const c of shapes) expect(c.title, g).toMatch(/^[A-Z ]+ FRAME$|^BIGGER CREATURE$/);
        // Pass over everything but a non-shape card (a declined frame never returns).
        run.pick(Math.max(0, cards.findIndex((c) => c.cat !== 'shape')));
      }
      expect(shapeScreens, g).toBeLessThanOrEqual(SHAPE_SCREENS_MAX);
    }
  }, 240_000);

  it('a frame keeps the typed name in front of the new noun and the typed colours', async () => {
    expect(graftName('Rubber Duck', 'minigun')).toBe('Rubber Duck Minigun');
    expect(graftName('Rubber Duck Minigun', 'crossbow', 'minigun')).toBe('Rubber Duck Crossbow');
    expect(graftName('Pistol', 'sniper rifle')).toBe('Pistol Sniper Rifle');
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(3, 0);
    await run.answer('red smg');
    const o = PICK_POOL.find((x) => x.id === 'shape-minigun')!;
    const t = (await run.tryOption(o))!;
    expect(t).not.toBeNull();
    expect(t.title).toBe('MINIGUN FRAME');
    expect(t.say).toBe('FAST · SMALL HITS');
    expect(t.after.look.name.toLowerCase()).toMatch(/smg minigun$/);
    expect(t.after.look.primary).toBe(run.typedGun.look.primary);
  }, 60_000);
});

describe('held-back ideas take turns', () => {
  it('five held ideas: every one is offered within the first three screens (three a screen) and they keep coming back', () => {
    const held = ['explodes', 'bounces', 'splits', 'blinks', 'freezes'].map((t) => ({ text: t, say: t.toUpperCase(), units: [t] }));
    const hist: PickScreen[] = [];
    const shown: string[][] = [];
    for (let s = 0; s < 9; s++) {
      const on = heldTurns(held, hist).slice(0, heldPerScreen(held.length)).map((i) => heldId(held[i]!));
      expect(on.length).toBeLessThanOrEqual(3);
      shown.push(on);
      hist.push({ offered: on, taken: null });
    }
    for (const h of held) expect(shown.slice(0, 3).flat(), h.text).toContain(heldId(h));
    for (const h of held) expect(shown.slice(3, 6).flat(), h.text).toContain(heldId(h));
    expect(heldPerScreen(3)).toBe(2);
    expect(heldPerScreen(4)).toBe(3);
  });

  it('a run with five held ideas offers each of them within its first three pick screens, even when none is taken', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(5, 0);
    await run.answer('fire pistol that explodes, bounces, splits, blinks and freezes');
    const ideas = run.heldBack.map((h) => heldId(h));
    expect(ideas.length).toBeGreaterThanOrEqual(4);
    const seen = new Set<string>();
    for (let k = 0; k < 3; k++) {
      run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: k, draws: 0, left: 1 } };
      (run.state as { phase: string }).phase = 'between';
      (run as unknown as { drawCards(): void }).drawCards();
      const cards = (await run.offersReady())!;
      for (const c of cards) if (c.cat === 'held') seen.add(c.id);
      run.pick(Math.max(0, cards.findIndex((c) => c.cat !== 'held')));
    }
    for (const id of ideas) expect([...seen], id).toContain(id);
  }, 120_000);

  it('three held ideas: each offered within the first two screens, a declined one comes back, never two screens running', () => {
    const held = ['homing', 'freezes', 'teleports'].map((t) => ({ text: t, say: t.toUpperCase(), units: [t] }));
    const hist: PickScreen[] = [];
    const shown: string[][] = [];
    for (let s = 0; s < 6; s++) {
      const on = heldTurns(held, hist).slice(0, 2).map((i) => heldId(held[i]!));
      shown.push(on);
      if (s > 0) for (const id of on) expect(hist[s - 1]!.offered.includes(id), `screen ${s}: ${id} two screens running`).toBe(false);
      hist.push({ offered: on, taken: null });
    }
    for (const h of held) expect(shown.slice(0, 2).flat()).toContain(heldId(h));
    for (const h of held) expect(shown.slice(2).flat()).toContain(heldId(h));
  });
});
