import { describe, expect, it } from 'vitest';
import { debugSpawn, overrideInput } from '../../src/game/tag';
import { kindOf } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import type { MoveInput } from '../../src/game/player';
import type { FireInput, Vec3 } from '../../src/sim/types';

const move = (): MoveInput => ({ fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0 });
const fire = (): FireInput => ({ held: false, pressed: false, reload: false });

describe('overrideInput', () => {
  it('writes only the given fields, and presses the trigger on its first held step', () => {
    const m = move();
    const f = fire();
    expect(overrideInput({ fwd: 1, reload: true }, m, f, false)).toBe(false);
    expect(m).toMatchObject({ fwd: 1, right: 0, jump: false });
    expect(f).toEqual({ held: false, pressed: false, reload: true });
    const f1 = fire();
    expect(overrideInput({ fire: true }, move(), f1, false)).toBe(true);
    expect(f1).toMatchObject({ held: true, pressed: true });
    const f2 = fire();
    expect(overrideInput({ fire: true }, move(), f2, true)).toBe(true);
    expect(f2).toMatchObject({ held: true, pressed: false });
    expect(overrideInput({ fire: false }, move(), fire(), true)).toBe(false);
  });
});

describe('debug.spawn', () => {
  const BOUNDS = { min: [-20, 0, -20] as Vec3, max: [20, 8, 20] as Vec3 };
  const fresh = () => new Sim({ seed: 1, bounds: BOUNDS, solids: [] });

  it('spawns any enemy kind, ranked when asked (elite, miniboss)', () => {
    const s = fresh();
    const id = debugSpawn(s, 'shooter', 3, 4, 2, 'elite');
    const t = s.targets.find((x) => x.id === id)!;
    expect(kindOf(t)).toBe('shooter');
    expect(t.rank).toBe('elite');
    const mid = debugSpawn(s, 'chaser', 0, 5, 1, 'miniboss');
    const m = s.targets.find((x) => x.id === mid)!;
    expect(m.rank).toBe('miniboss');
  });

  it('spawns a range dummy for "dummy"', () => {
    const s = fresh();
    const id = debugSpawn(s, 'dummy', 1, 2);
    const t = s.targets.find((x) => x.id === id)!;
    expect(t.kind).toBe('dummy');
    expect(t.pos[0]).toBe(1);
    expect(t.pos[2]).toBe(2);
  });

  it('names what it does not know', () => {
    expect(() => debugSpawn(fresh(), 'dragon', 0, 0)).toThrow(/unknown enemy kind: dragon/);
    expect(() => debugSpawn(fresh(), 'chaser', 0, 0, 1, 'legendary')).toThrow(/unknown rank: legendary/);
  });
});

import { grantSave, resetSaveData } from '../../src/game/tag';
import { freshSave, profileOf, startRun, grantPerk, PERKS } from '../../src/game/progress/index';

describe('debug grants', () => {
  it('grantSave adds XP, lifts to a level, and unlocks + equips a chip', () => {
    const s = freshSave();
    expect(grantSave(s, { xp: 50 }).xp).toBe(s.xp + 50);
    expect(profileOf(grantSave(s, { level: 6 })).level).toBe(6);
    const c = grantSave(s, { chip: 'buffer' });
    expect(profileOf(c).level).toBeGreaterThanOrEqual(4);
    expect(c.loadout.chips).toContain('buffer');
    expect(() => grantSave(s, { chip: 'nope' })).toThrow();
    expect(resetSaveData()).toEqual(freshSave());
  });

  it('grantPerk stacks one perk up to its max and refolds the mods', () => {
    const perk = PERKS[0]!;
    let p = startRun({ seed: 1 });
    for (let i = 0; i < perk.maxStacks + 2; i++) p = grantPerk(p, perk.id);
    expect(p.perks[perk.id]).toBe(perk.maxStacks);
    expect(() => grantPerk(p, 'nope')).toThrow();
  });
});
