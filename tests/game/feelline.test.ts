// The feel line says how the gun plays, by rule from the recipe's own numbers and effects: every start gun gets one,
// and changing its rate, magazine, arc, reach or an effect changes the words.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { normalize, STARTER, type Recipe } from '../../src/recipe/schema';
import { FEEL_MAX, feelLine, handlingParts, kindWord, paceWord } from '../../src/game/feelline';

async function startGun(t: string): Promise<Recipe> {
  const read = (x: string) => interpret(x, undefined, {});
  return (await capStartGun(t, await read(t), read)).result.recipe;
}

const frags = (line: string) => line.split(' · ');
const gun = (o: { emitter?: Partial<Recipe['emitter']>; projectile?: Partial<Recipe['projectile']>; rules?: Recipe['rules'] } = {}): Recipe =>
  normalize({ ...STARTER, emitter: { ...STARTER.emitter, ...o.emitter }, projectile: { ...STARTER.projectile, ...o.projectile }, rules: o.rules ?? STARTER.rules });

/** Each typed gun and fragments its line must have (and, after "!", must not). */
const TYPED: readonly [string, readonly string[]][] = [
  ['fridge', ['HEAVY', 'SLOW', '5 SHOTS', 'LOBBED', 'HITS HARD']],
  ['spider', ['SWARM', 'FAST', '30 SHOTS', 'GLUE']],
  ['bees', ['SWARM', '30 SHOTS', 'POISON']],
  ['anvil', ['HEAVY', 'LOBBED', 'HITS HARD', 'PUSH']],
  ['pistol', ['PISTOL', 'STEADY', '12 SHOTS', '!HITS HARD', '!LOBBED']],
  ['revolver', ['PISTOL', '6 SHOTS']],
  ['shotgun', ['SPREAD ×8', 'SLOW', '6 SHOTS']],
  ['sniper rifle', ['PRECISE', 'VERY SLOW', 'HITS HARD']],
  ['minigun', ['RAPID', 'LIGHT HITS']],
  ['smg', ['RAPID']],
  ['burst rifle', ['BURST ×3']],
  ['railgun', ['CHARGE', 'HITS HARD', 'PIERCE']],
  ['bow', ['CHARGE', 'ONE AT A TIME', 'HITS HARD']],
  ['laser beam', ['BEAM', '10 S OF FIRE']],
  ['flamethrower', ['SPRAY', 'BURN']],
  ['sword', ['MELEE', 'REACH 3.2 M']],
  ['spear', ['LONG MELEE', 'THRUST']],
  ['hammer', ['MELEE', 'SLOW', 'PUSH']],
  ['twin pistols', ['PISTOL', 'TWIN', '!AKIMBO']],
  ['landmine', ['TRAP']],
  ['grenade launcher', ['THROWN', 'EXPLODE']],
  ['a shotgun that fires bees', ['SPREAD ×8', 'POISON']],
  ['pencil', ['FLIES FAST']],
];

describe('the feel line of typed guns', () => {
  it('says how each of ~20 start guns plays, in caps fragments, never a budget or power number', async () => {
    const seen = new Set<string>();
    for (const [t, want] of TYPED) {
      const line = feelLine(await startGun(t));
      seen.add(line);
      expect(line, t).toMatch(/^[A-Z0-9 ·×.+-]+$/);
      expect(line.length, `${t}: ${line}`).toBeLessThanOrEqual(FEEL_MAX + 12);
      expect(line, t).not.toMatch(/POWER|BUDGET|%/);
      const f = frags(line);
      for (const w of want) {
        if (w.startsWith('!')) expect(f, `${t}: ${line}`).not.toContain(w.slice(1));
        else expect(f, `${t}: ${line}`).toContain(w);
      }
    }
    // Different guns read differently.
    expect(seen.size).toBeGreaterThanOrEqual(TYPED.length - 3);
  }, 120_000);
});

describe('the feel line follows the recipe', () => {
  it('the rate changes the pace word', () => {
    expect(frags(feelLine(gun({ emitter: { rate: 4 } })))).toContain('STEADY');
    expect(frags(feelLine(gun({ emitter: { rate: 1.5 } })))).toContain('SLOW');
    expect(frags(feelLine(gun({ emitter: { rate: 0.6 } })))).toContain('VERY SLOW');
    expect(frags(feelLine(gun({ emitter: { rate: 8 } })))).toContain('FAST');
    expect(paceWord(2.5)).toBe('PACED');
  });
  it('the magazine is said as a count', () => {
    expect(frags(feelLine(gun({ emitter: { magazine: 12 } })))).toContain('12 SHOTS');
    expect(frags(feelLine(gun({ emitter: { magazine: 30 } })))).toContain('30 SHOTS');
    expect(frags(feelLine(gun({ emitter: { magazine: 1 } })))).toContain('ONE AT A TIME');
  });
  it('a dropping shot arcs or is lobbed; a fast one flies fast', () => {
    expect(frags(feelLine(gun()))).not.toContain('LOBBED');
    expect(frags(feelLine(gun({ projectile: { gravity: 0.8 } })))).toContain('LOBBED');
    expect(frags(feelLine(gun({ projectile: { gravity: 0.3 } })))).toContain('ARCS');
    expect(frags(feelLine(gun({ projectile: { speed: 110 } })))).toContain('FLIES FAST');
  });
  it('a few big shots a second hit hard and read heavy; many small ones are light', () => {
    const heavy = feelLine(gun({ emitter: { rate: 1.2, magazine: 5 }, projectile: { size: 0.5, gravity: 0.8 } }));
    expect(frags(heavy).slice(0, 5)).toEqual(['HEAVY', 'SLOW', '5 SHOTS', 'LOBBED', 'HITS HARD']);
    const swarm = feelLine(gun({ emitter: { rate: 8, magazine: 30 }, projectile: { size: 0.08 } }));
    expect(frags(swarm).slice(0, 3)).toEqual(['SWARM', 'FAST', '30 SHOTS']);
    expect(frags(swarm)).toContain('LIGHT HITS');
  });
  it('an effect is said after the handling, and taking it away takes its word', () => {
    const glue = gun({ rules: [{ trigger: 'onHit', effect: { kind: 'glue', power: 0.5, radius: 1.5, durationS: 3, count: 1 }, everyS: 1 }] });
    expect(frags(feelLine(glue))).toContain('GLUE');
    expect(frags(feelLine(gun()))).not.toContain('GLUE');
    const homing = gun({ projectile: { flight: ['homing'] } });
    expect(frags(feelLine(homing))).toContain('HOMING');
  });
  it('the fire kind leads: spread, burst, charge, beam, melee', () => {
    expect(kindWord(gun({ emitter: { kind: 'spread', count: 6 } }))).toBe('SPREAD ×6');
    expect(kindWord(gun({ emitter: { kind: 'burst', count: 3 } }))).toBe('BURST ×3');
    expect(frags(feelLine(gun({ emitter: { kind: 'charge', chargeS: 1.2 } })))).toContain('1.2 S DRAW');
    expect(feelLine(gun({ emitter: { kind: 'beam', rate: 10, magazine: 80 } }))).toBe('BEAM · 8 S OF FIRE');
  });
  it('a melee weapon says its swing and its reach in metres; a wider arc or longer reach changes them', () => {
    const narrow = handlingParts(gun({ emitter: { kind: 'melee', spreadDeg: 10, reach: 2.6, rate: 1.5 } }));
    expect(narrow).toContain('REACH 2.6 M');
    const wide = handlingParts(gun({ emitter: { kind: 'melee', spreadDeg: 60, reach: 2.6, rate: 1.5 } }));
    expect(wide).toContain('WIDE SWING');
    expect(narrow).not.toContain('WIDE SWING');
    const long = handlingParts(gun({ emitter: { kind: 'melee', spreadDeg: 4, reach: 6, rate: 1.5 } }));
    expect(long[0]).toBe('LONG MELEE');
    expect(long).toContain('THRUST');
    expect(long).toContain('REACH 6 M');
  });
  it('two hands say TWIN once', () => {
    const f = frags(feelLine(gun({ emitter: { hands: 2 } })));
    expect(f).toContain('TWIN');
    expect(f).not.toContain('AKIMBO');
  });
  it('a long line keeps the handling and counts what did not fit', () => {
    const many = gun({
      emitter: { rate: 0.8, magazine: 4, reloadS: 3 }, projectile: { speed: 120, flight: ['homing', 'bouncing', 'piercing'] },
      rules: (['burn', 'freeze', 'poison', 'shock'] as const).map((kind) => ({ trigger: 'onHit' as const, effect: { kind, power: 0.4, radius: 2, durationS: 2, count: 1 }, everyS: 1 })),
    });
    const line = feelLine(many);
    expect(line.length).toBeLessThanOrEqual(FEEL_MAX);
    expect(line).toMatch(/\+\d+$/);
    expect(frags(line)).toContain('4 SHOTS');
  });
});
