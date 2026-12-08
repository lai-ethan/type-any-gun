// A run is a build, not card luck (the judge's round: "runs feel decided by card luck"): every PICK A CHANGE screen
// shows at least one build-defining card (a new effect, flight or frame, or a held-back idea) and at least one card
// that suits the gun as built (its handling, or an effect it has), and small stat bumps thin out as the run goes on.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { CATEGORY_WEIGHTS, PICK_BY_ID, SUITS, buildsGun, gunProfile, offerPlan, suitsGun } from '../../src/game/picks';
import { interpret } from '../../src/interpret/index';
import type { ActNumber } from '../../src/game/progress/index';
import type { Recipe } from '../../src/recipe/schema';
import { fakeHud, makeSim } from './fakes';

const GUNS = ['pistol', 'pump shotgun', 'smg', 'bow', 'katana', 'laser beam', 'rocket launcher', 'minigun', 'bolt action sniper', 'revolver'];

async function screens(gun: string, seed: number, act: ActNumber, n: number) {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(seed, 0);
  await run.answer(gun);
  run.debugJump(act, 'fight', 1);
  const out: { cards: { cat: string; id: string }[]; gun: Recipe }[] = [];
  for (let i = 0; i < n; i++) {
    run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: i, draws: 0, left: 1 } };
    (run.state as { phase: string }).phase = 'between';
    (run as unknown as { drawCards(): void }).drawCards();
    const cards = (await run.offersReady())!;
    out.push({ cards: cards.map((c) => ({ cat: c.cat, id: c.id })), gun: run.sim.recipe });
    // Take the first card so the history moves on as in a run.
    run.pick(0);
    run.debugJump(act, 'fight', Math.min(4, 1 + i));
  }
  return out;
}

describe('the three cards', () => {
  it('every id in SUITS is a pool card', () => {
    for (const ids of Object.values(SUITS)) for (const id of ids) expect(PICK_BY_ID.has(id), id).toBe(true);
  });

  it(`always include a build-defining card and one that suits the gun (${GUNS.length} guns × 2 seeds × 3 acts × 3 screens)`, async () => {
    const bad: string[] = [];
    for (const gun of GUNS) for (const seed of [1, 2]) for (const act of [1, 2, 3] as const) {
      const out = await screens(gun, seed, act, 3);
      out.forEach(({ cards, gun: armed }, i) => {
        if (cards.length < 3) return;
        if (!cards.some((c) => buildsGun(c.cat as never))) bad.push(`${gun} s${seed} a${act} #${i}: no build card ${cards.map((c) => c.id).join(',')}`);
        if (!cards.some((c) => suitsGun(c.id, armed) || c.id.startsWith('held:'))) bad.push(`${gun} s${seed} a${act} #${i}: none suits (${gunProfile(armed)}) ${cards.map((c) => c.id).join(',')}`);
      });
    }
    expect(bad, bad.join('\n')).toEqual([]);
  }, 300_000);

  it('stat bumps thin out: MORE weighs less each act, and from act II the bumps that suit the gun come first', async () => {
    expect(CATEGORY_WEIGHTS[2]!.more).toBeLessThan(CATEGORY_WEIGHTS[1]!.more);
    expect(CATEGORY_WEIGHTS[3]!.more).toBeLessThan(CATEGORY_WEIGHTS[2]!.more);
    const gun = (await interpret('minigun', undefined, {})).recipe;
    for (let seed = 1; seed <= 20; seed++) {
      const p = offerPlan({ seed, act: 3, step: 1, source: 'room', draws: 0, gun, perks: {}, held: [] });
      const first = p.candidates.more[0];
      if (first && first.cat !== 'held') expect(suitsGun(first.option.id, gun), `seed ${seed}: ${first.option.id}`).toBe(true);
    }
  });
});
