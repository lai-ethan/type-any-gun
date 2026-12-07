// "while aiming": rules on whileAiming fire only while FireInput.ads is held (as whileCrouching does for a crouch).

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { Sim } from '../../src/sim/sim';
import { STATE_PERIOD_S, WHILE_AIMING } from '../../src/sim/effects';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { interpret } from '../../src/interpret/index';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const AIM: FireInput = { ...IDLE, ads: true };

function simWith(): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-50, 0, -50], max: [50, 30, 50] }, solids: [] });
  const base = normalize(STARTER);
  const r: Recipe = normalize({ ...base, rules: [{ trigger: WHILE_AIMING, effect: { kind: 'confetti', power: 1, radius: 3, durationS: 2, count: 1 }, everyS: 1 }] });
  expect(r.rules[0]!.trigger).toBe('whileAiming');
  s.setRecipe(r);
  return s;
}

const effects = (ev: SimEvent[]) => ev.filter((e) => e.t === 'effect').length;
function steps(s: Sim, n: number, input: FireInput): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...s.step(input));
  return all;
}

describe('whileAiming', () => {
  it('fires twice a second while aiming down sights, never with the sights down', () => {
    const s = simWith();
    expect(effects(steps(s, 120, IDLE))).toBe(0);
    expect(effects(steps(s, 120, AIM))).toBe(Math.round(2 / STATE_PERIOD_S));
    expect(effects(steps(s, 120, IDLE))).toBe(0);
  });

  it('the interpreter reads "while aiming" / "while I aim down sights" / "while scoped in" as whileAiming', async () => {
    for (const [text, kind] of [['pistol that makes me faster while aiming', 'speedBoost'], ['heals me while aiming', 'heal'],
      ['rifle that shields me while I aim down sights', 'shield'], ['sniper that slows time while scoped in', 'slowTime']] as const) {
      const r = (await interpret(text, undefined, {})).recipe;
      expect(r.rules.some((x) => x.trigger === 'whileAiming' && x.effect.kind === kind), text).toBe(true);
    }
    const said = await interpret('heals me while aiming', undefined, {});
    expect(said.readback!.some((x) => /while aiming/i.test(x.became))).toBe(true);
  }, 30_000);

  it('"becomes a sniper when I aim" stays a scope', async () => {
    const r = (await interpret('pistol that becomes a sniper when I aim', undefined, {})).recipe;
    expect(r.look.attach).toContain('scope');
    expect(r.rules.some((x) => x.trigger === 'whileAiming')).toBe(false);
  }, 30_000);
});
