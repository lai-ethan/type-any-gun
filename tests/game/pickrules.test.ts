// The pick screens' rules over whole runs of picks: one card per idea on a screen, a declined card stays out for
// DECLINE_SCREENS screens, a stackable card stacks at most STACK_MAX times and never on two screens running, a
// shape or wild card on every second screen, at most one MORE card a screen. Every taken card visibly changes the
// gun (the model or the numbers) and never lowers its damage a second unless it states a trade.

import { describe, expect, it } from 'vitest';
import { DECLINE_SCREENS, SIG_DECLINE_SCREENS, STACK_DEFAULT, STACK_MAX, historyBlock, offerPlan, type PickScreen } from '../../src/game/picks';
import { isSigId } from '../../src/game/signature';
import { NAME_MODIFIERS, Run, keptName } from '../../src/game/run';
import { MAX_CHARS, MAX_WORDS } from '../../src/interpret/name';
import { sustainedDps } from '../../src/balance/budget';
import { gunLayout } from '../../src/game/render/gunparts';
import { interpret } from '../../src/interpret/index';
import { makeRng } from '../../src/game/progress/rng';
import type { Recipe } from '../../src/recipe/schema';
import { fakeHud, makeSim } from './fakes';

const SCREENS = 12;

/** The rules every run of screens keeps (ids as the screens showed them). */
function checkHistory(hist: readonly PickScreen[], where: string): void {
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i]!;
    expect(new Set(h.offered).size, `${where} screen ${i}: one card per id`).toBe(h.offered.length);
    for (const id of h.offered) {
      if (id.startsWith('held:')) continue;
      // Declined within the last DECLINE_SCREENS screens: not back (a signature card rests SIG_DECLINE_SCREENS).
      for (let k = Math.max(0, i - (isSigId(id) ? SIG_DECLINE_SCREENS : DECLINE_SCREENS)); k < i; k++) {
        const p = hist[k]!;
        expect(p.offered.includes(id) && p.taken !== id, `${where} screen ${i}: ${id} declined on screen ${k}`).toBe(false);
      }
      if (i > 0) expect(hist[i - 1]!.taken, `${where} screen ${i}: ${id} taken on the screen before`).not.toBe(id);
    }
  }
  const taken = new Map<string, number>();
  for (const h of hist) if (h.taken) taken.set(h.taken, (taken.get(h.taken) ?? 0) + 1);
  for (const [id, n] of taken) if (!id.startsWith('held:')) expect(n, `${where}: ${id} stacked`).toBeLessThanOrEqual(STACK_MAX[id] ?? STACK_DEFAULT);
}

describe('offerPlan over 200 seeded runs of twelve screens', () => {
  it('keeps the declined, stacking and shape-or-wild rules', async () => {
    const gun = (await interpret('pistol', undefined, {})).recipe;
    let odd = 0, oddScreens = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const rng = makeRng(seed * 977);
      const hist: PickScreen[] = [];
      for (let s = 0; s < SCREENS; s++) {
        const plan = offerPlan({ seed, act: 1 + Math.floor(s / 5), step: s % 5, source: s % 5 === 4 ? 'elite' : 'room', draws: 0, gun, perks: {}, held: [], history: hist });
        // Each category once in the order: at most one MORE card on a screen.
        expect(plan.order.filter((c) => c === 'more').length).toBeLessThanOrEqual(1);
        expect(new Set(plan.order).size).toBe(plan.order.length);
        // The screen as the run fills it: the first candidate of each category in order, three cards.
        const offered: string[] = [];
        for (const cat of plan.order) {
          if (offered.length >= 3) break;
          const c = plan.candidates[cat].find((x) => x.cat !== 'held' && !offered.includes(x.option.id));
          if (c && c.cat !== 'held') {
            expect(historyBlock(c.option.id, hist), `seed ${seed} screen ${s}: ${c.option.id}`).toBe('');
            offered.push(c.option.id);
          }
        }
        if (s % 2 === 1) {
          oddScreens++;
          if (plan.order.slice(0, 2).some((c) => c === 'shape' || c === 'wild')) odd++;
        }
        const taken = rng.next() < 0.15 ? null : offered[Math.floor(rng.next() * offered.length)] ?? null;
        hist.push({ offered, taken });
      }
      checkHistory(hist, `seed ${seed}`);
    }
    // Every second screen leads with a shape or wild card.
    expect(odd).toBe(oddScreens);
  });
});

/** Opens a pick on `run` as a room clear would, and waits for its cards. */
async function openPick(run: Run, step: number): Promise<NonNullable<Awaited<ReturnType<Run['offersReady']>>>> {
  run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step, draws: 0, left: 1 } };
  (run.state as { phase: string }).phase = 'between';
  (run as unknown as { drawCards(): void }).drawCards();
  return (await run.offersReady())!;
}

/** What the player sees of the gun: its parts and their paint, and its colours. */
const look = (r: Recipe) => JSON.stringify([r.look.primary, r.look.secondary, gunLayout(r.look, r.emitter, r).parts.map((p) => [p.paint, p.size, p.pos])]);

describe('twelve picks in a run', () => {
  const GUNS = ['pistol', 'pump shotgun', 'minigun', 'bow', 'katana', 'freezing bouncy minigun'];
  for (const [i, g] of GUNS.entries()) {
    it(`"${g}": the screens keep the rules; each pick changes the gun, visibly, and never weakens it unless a trade`, async () => {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
      await run.start(11 + i, 0);
      await run.answer(g);
      const rng = makeRng(31 + i);
      let shapeOrWild = 0;
      const bad: string[] = [];
      for (let s = 0; s < SCREENS; s++) {
        const cards = await openPick(run, s % 5);
        expect(cards.length, `screen ${s}`).toBeGreaterThanOrEqual(2);
        expect(new Set(cards.map((c) => c.title)).size, `screen ${s}: ${cards.map((c) => c.title).join(', ')}`).toBe(cards.length);
        expect(cards.filter((c) => c.cat === 'more').length, `screen ${s}`).toBeLessThanOrEqual(1);
        for (const c of cards) expect(c.rows.length > 0 || c.say.length > 0, `${c.title}: a number or an effect line`).toBe(true);
        if (cards.some((c) => c.cat === 'shape' || c.cat === 'wild')) shapeOrWild++;
        // Mostly a gun card (a perk card changes the body, not the gun).
        const k = Math.floor(rng.next() * cards.length);
        const card = cards[k]!;
        const before = run.sim.recipe;
        run.pick(k);
        const after = run.sim.recipe;
        // A perk card changes the body, not the gun.
        if (JSON.stringify(after) === JSON.stringify(before)) continue;
        // The name keeps its words (a shape card swaps the noun); only the name's cap drops the oldest.
        if (card.cat !== 'shape') {
          const aw = after.look.name.toLowerCase().split(' ');
          for (const w of before.look.name.toLowerCase().split(' ')) {
            if (!aw.includes(w) && aw.length < Math.min(MAX_WORDS, 1 + NAME_MODIFIERS) && [...aw, w].join(' ').length <= MAX_CHARS) bad.push(`screen ${s}: ${card.title} renamed ${before.look.name} → ${after.look.name}`);
          }
        }
        if (!card.trade && sustainedDps(after) < sustainedDps(before) * 0.98) {
          bad.push(`screen ${s}: ${card.title} dps ${sustainedDps(before).toFixed(1)} → ${sustainedDps(after).toFixed(1)}`);
        }
        if ((card.cat === 'effect' || card.cat === 'flight' || card.cat === 'shape') && look(after) === look(before)) {
          bad.push(`screen ${s}: ${card.title} (${card.cat}) left the model as it was (${before.look.name} → ${after.look.name}, ${before.look.frame} → ${after.look.frame})`);
        }
      }
      expect(bad, bad.join('\n')).toEqual([]);
      checkHistory((run as unknown as { pickHistory: PickScreen[] }).pickHistory, g);
      expect(shapeOrWild, 'a shape or wild card on at least every second screen').toBeGreaterThanOrEqual(SCREENS / 2);
    }, 120_000);
  }
});

describe('the gun\'s name after a card', () => {
  it('puts the card\'s words in front and keeps the words picked before; a shape swaps the noun', () => {
    expect(keptName('Volatile Mortar', 'Magnetic Mortar', false)).toBe('Magnetic Volatile Mortar');
    expect(keptName('Bowling Gassy Crossbow', 'Longbow', true)).toBe('Bowling Gassy Longbow');
    expect(keptName('Volatile Grenade Launcher', 'Mortar', true)).toBe('Volatile Mortar');
    expect(keptName('Pistol', 'Homing Pistol', false)).toBe('Homing Pistol');
    // Past the cap the oldest kept word goes; the card's word and the noun stay.
    expect(keptName('Bouncing Freezing Minigun', 'Boomerang Bouncing Minigun', false)).toBe('Boomerang Bouncing Minigun');
    // The noun and at most two words in front: the newest stay.
    expect(keptName('Shocking Magnetic Gun', 'Ostrich Gun', false)).toBe('Ostrich Shocking Gun');
    expect(keptName('Twin Pistol', 'Triple Pistol', false)).toBe('Triple Pistol');
    expect(keptName('Homing Twin Pistol', 'Triple Homing Pistol', false)).toBe('Triple Homing Pistol');
  });
});
