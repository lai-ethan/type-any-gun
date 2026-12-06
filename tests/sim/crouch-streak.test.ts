// The sim side of the triggers onCrouch, whileCrouching and onKillStreak. The schema may not list
// them yet (normalize would drop the rules), so the recipes here are set on the sim directly.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe, type Trigger } from '../../src/recipe/schema';
import { Sim } from '../../src/sim/sim';
import { KILL_STREAK_N, ON_CROUCH, ON_KILL_STREAK, STATE_PERIOD_S, WHILE_CROUCHING } from '../../src/sim/effects';
import { hitPlayer, spawnEnemy } from '../../src/sim/enemies';
import type { FireInput, MotionFlags, SimEvent } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const still: MotionFlags = { dashed: false, jumped: false, landed: false, slid: false, sliding: false, speed: 0 };

/** The starter with one confetti rule on `trigger` (any string), set on the sim without normalize. */
function simWith(trigger: string, n?: number): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-50, 0, -50], max: [50, 30, 50] }, solids: [] });
  const base = normalize(STARTER);
  const r: Recipe = {
    ...base,
    rules: [{ trigger: trigger as Trigger, effect: { kind: 'confetti', power: 1, radius: 3, durationS: 2, count: 1 }, everyS: 1, ...(n ? { n } : {}) }],
  };
  s.setRecipe(base);
  s.recipe = r;
  return s;
}

const effects = (ev: SimEvent[]) => ev.filter((e) => e.t === 'effect').length;
function steps(s: Sim, n: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(IDLE));
  return all;
}

describe('onCrouch / whileCrouching', () => {
  it('onCrouch fires once on the crouch press edge, at the feet', () => {
    const s = simWith(ON_CROUCH);
    s.player.motion = { ...still, crouched: true, crouching: true };
    const ev = steps(s, 10);
    expect(effects(ev)).toBe(1);
    const fx = ev.find((e) => e.t === 'effect') as Extract<SimEvent, { t: 'effect' }>;
    expect(fx.pos[1]).toBeCloseTo(0.3, 5);
  });

  it('whileCrouching fires twice a second while crouched, never standing', () => {
    const s = simWith(WHILE_CROUCHING);
    s.player.motion = { ...still, crouching: true };
    expect(effects(steps(s, Math.round(2 / (1 / 60))))).toBe(Math.round(2 / STATE_PERIOD_S));
    s.player.motion = { ...still };
    expect(effects(steps(s, 120))).toBe(0);
  });
});

describe('onKillStreak', () => {
  function killOne(s: Sim): SimEvent[] {
    // Killed inside a step (a lethal burn), as the gun would: the step's kill event is what counts.
    const id = spawnEnemy(s, 'chaser', [0, 0, -20], 1);
    const t = s.targets.find((x) => x.id === id)!;
    t.status.burn = 1;
    t.statusPower.burn = 1e7;
    const ev = s.step(IDLE);
    expect(ev.some((e) => e.t === 'kill' && e.target === id)).toBe(true);
    return [...ev, ...s.step(IDLE)];
  }

  it(`fires on every ${KILL_STREAK_N}th kill of a streak (or the rule's n)`, () => {
    const s = simWith(ON_KILL_STREAK);
    s.player.invulnS = 1e9;
    let fx = 0;
    for (let i = 0; i < 7; i++) fx += effects(killOne(s));
    expect(fx).toBe(Math.floor(7 / KILL_STREAK_N));
    const s5 = simWith(ON_KILL_STREAK, 5);
    s5.player.invulnS = 1e9;
    let fx5 = 0;
    for (let i = 0; i < 10; i++) fx5 += effects(killOne(s5));
    expect(fx5).toBe(2);
  });

  it('losing a pip ends the streak: the count starts over', () => {
    const s = simWith(ON_KILL_STREAK);
    let fx = 0;
    fx += effects(killOne(s));
    fx += effects(killOne(s));
    const ev: SimEvent[] = [];
    hitPlayer(s, ev);
    fx += effects(s.step(IDLE));
    fx += effects(killOne(s));
    fx += effects(killOne(s));
    expect(fx).toBe(0);
    fx += effects(killOne(s));
    expect(fx).toBe(1);
  });

  it('unknown trigger kinds are harmless: nothing fires, nothing throws', () => {
    const s = simWith('onSomethingNew');
    s.player.motion = { ...still, crouched: true, crouching: true };
    expect(effects(steps(s, 60))).toBe(0);
    expect(effects(killOne(s))).toBe(0);
  });
});
