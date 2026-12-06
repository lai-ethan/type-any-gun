import { describe, expect, it } from 'vitest';
import { STAT_LINE_MAX, statLine } from '../../src/recipe/statline';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { interpret } from '../../src/interpret/index';

const gun = (over: (r: Recipe) => void): Recipe => { const r = normalize(structuredClone(STARTER)); over(r); return normalize(r); };

describe('statLine (the HUD corner and the death card)', () => {
  it('is caps fragments joined by dots, no sentences', () => {
    const r = gun((x) => {
      x.emitter = { ...x.emitter, kind: 'burst', count: 3, magazine: 3, reloadS: 2.5 };
      x.projectile.flight = ['homing', 'bouncing'];
      x.projectile.bounces = 2;
      x.rules = [{ trigger: 'onHit', effect: { kind: 'burn', power: 0.5, radius: 0, durationS: 2, count: 1 }, everyS: 0 },
        { trigger: 'onKill', effect: { kind: 'heal', power: 0.5, radius: 0, durationS: 0, count: 1 }, everyS: 0 }] as Recipe['rules'];
    });
    expect(statLine(r)).toBe('BURST ×3 · HOMING · BOUNCE 2 · BURN · ON KILL HEAL · MAG 3 · RELOAD 2.5S');
  });

  it('keeps the prices and counts what does not fit', () => {
    const r = gun((x) => {
      x.emitter = { ...x.emitter, kind: 'charge', chargeS: 2, selfDamage: 1 };
      x.rules = (['burn', 'freeze', 'shock', 'poison', 'blind', 'pull', 'push', 'mark'] as const)
        .map((kind) => ({ trigger: 'onHit' as const, effect: { kind, power: 0.5, radius: 1, durationS: 1, count: 1 }, everyS: 0 })) as Recipe['rules'];
    });
    const line = statLine(r);
    expect(line.length).toBeLessThanOrEqual(STAT_LINE_MAX);
    expect(line).toMatch(/^CHARGE 2S · .*\+\d+ · HURTS YOU$/);
  });

  it('reads typed guns tersely', async () => {
    for (const t of ['a shotgun that fires bees', 'freezing bouncy minigun', 'sniper that swaps places with what it hits', 'a toaster that launches flaming bread']) {
      const line = statLine((await interpret(t, undefined, {})).recipe);
      expect(line, t).toMatch(/^[A-Z0-9 ×·+\-−'".:/()…]+$/);
      expect(line, t).not.toMatch(/[;]|\bthe\b/i);
      expect(line.length, t).toBeLessThanOrEqual(STAT_LINE_MAX);
    }
  }, 60_000);
});
