// Every held-back idea kind (an acid pool, a pull, a heal, a turret, fire, ice, a flight) comes back as a YOU TYPED
// card while it is held, even when the player keeps taking other cards: within a few screens each is offered.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { fakeHud, makeSim } from './fakes';

const PROMPTS = [
  'a gun that shoots lightning, acid, ice and fire',
  'homing pistol with acid pools that heals me and pulls enemies',
  'fire shotgun with a turret, acid and homing',
  'bouncy pistol that heals, freezes and shoots acid',
  'explosive rifle that pulls enemies in, homes and leaves acid',
];

describe('held-back ideas are all offered', () => {
  it.each(PROMPTS.flatMap((p) => [[p, false], [p, true]] as const))('%s (taking held cards: %s)', async (typed, takeHeld) => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(5, 0);
    await run.answer(typed);
    const held = run.heldBack.map((h) => h.say);
    expect(held.length, typed).toBeGreaterThanOrEqual(2);
    const offered = new Set<string>();
    for (let k = 0; k < 6 && run.heldBack.length > 0; k++) {
      run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: k, draws: 0, left: 1 } };
      (run.state as { phase: string }).phase = 'between';
      (run as unknown as { drawCards(): void }).drawCards();
      const cards = (await run.offersReady())!;
      for (const c of cards) if (c.cat === 'held') offered.add(c.title);
      // The player passes the held ideas by (takes another card when there is one), or takes them one by one.
      const at = cards.findIndex((c) => (takeHeld ? c.cat === 'held' : c.cat !== 'held'));
      run.pick(at >= 0 ? at : 0);
    }
    for (const h of held) expect([...offered], `${typed}: ${h} never offered (held ${held.join(', ')})`).toContain(h);
    // Nothing is left held that can no longer be offered.
    if (takeHeld) expect(run.heldBack.map((h) => h.say), typed).toEqual([]);
  }, 120_000);
});
