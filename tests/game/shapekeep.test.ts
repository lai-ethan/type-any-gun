// A SHAPE card ("MAKE IT A MUSKET") changes the frame, the model and the handling, and keeps what the player typed
// and picked: the shot count (a 5-barrel shotgun made a musket is a 5-barrel volley musket), the effects, the
// flights, the creature it fires. A shape that cannot carry one of them is not offered. Shapes take turns: one
// shown rests SHAPE_REST screens, one taken never comes back, and over a run many different shapes come up.

import { describe, expect, it } from 'vitest';
import { PICK_POOL, SHAPE_REST, carryTyped, heldId, heldTurns, offerPlan, shapeLoses, type PickScreen } from '../../src/game/picks';
import { Run } from '../../src/game/run';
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

describe('shapes take turns', () => {
  it('a shape shown rests SHAPE_REST screens, a shape taken never comes back, and many shapes come up', async () => {
    const gun = (await interpret('pump shotgun', undefined, {})).recipe;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const hist: PickScreen[] = [];
      for (let s = 0; s < 14; s++) {
        const plan = offerPlan({ seed, act: 1 + Math.floor(s / 5), step: s % 5, source: 'room', draws: 0, gun, perks: {}, held: [], history: hist });
        const sh = plan.candidates.shape[0];
        const offered = sh && sh.cat === 'shape' ? [sh.option.id] : [];
        for (const id of offered) {
          seen.add(id);
          for (let k = Math.max(0, s - SHAPE_REST); k < s; k++) expect(hist[k]!.offered.includes(id), `seed ${seed} screen ${s}: ${id} again`).toBe(false);
          expect(hist.some((h) => h.taken === id)).toBe(false);
        }
        hist.push({ offered, taken: s % 3 === 0 ? offered[0] ?? null : null });
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(12);
  });
});

describe('held-back ideas take turns', () => {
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
