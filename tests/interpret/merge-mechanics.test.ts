// The model's tags are laid over the matcher's reading. A reply that only picks an
// emoji (a 💣 for "shoots bombs") must never cost the gun the mechanic its words named.
import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { matchDetailed } from '../../src/interpret/matcher';
import type { GunModel } from '../../src/interpret/model';
import { mergeTags, type TagRead } from '../../src/interpret/tags';
import type { Recipe } from '../../src/recipe/schema';

const NEUTRAL: TagRead = {
  emitter: 'none', flights: [], rules: [], child: 'none',
  power: 3, rate: 3, size: 3, speed: 3, name: '', emoji: '', color: '',
};
const tags = (t: Partial<TagRead>): TagRead => ({ ...NEUTRAL, ...t });

/** A ready fake model that always replies `reply`. */
function replying(reply: unknown): GunModel {
  return { ready: true, generate: async () => reply };
}

/** What the gun does, without its look. */
const mechanics = (r: Recipe) => ({
  emitter: r.emitter.kind, count: r.emitter.count, flight: [...r.projectile.flight].sort(), gravity: r.projectile.gravity,
  size: r.projectile.size, rules: r.rules.map((x) => `${x.trigger}>${x.effect.kind}`).sort(),
});

const NAMED = ['shoots bombs', 'bomb gun', 'shoot rockets', 'cluster bomb', 'mines', 'bullets ricochet off walls',
  'rebounding discs', 'shoots saw blades', 'shoots swords', 'dynamite', 'nuke', 'molotov cocktail'];

describe('a tag reply with only an emoji keeps every matcher mechanic', () => {
  it.each(NAMED)('%s (mergeTags, at every coverage)', async (p) => {
    const base = await matchDetailed(p);
    for (const coverage of [0, 0.3, 0.6, 0.9]) {
      const r = mergeTags({ ...base, coverage }, tags({ emoji: '💣' }));
      expect(mechanics(r)).toEqual(mechanics(base.recipe));
    }
  });

  it.each(NAMED)('%s (interpret, model always asked)', async (p) => {
    const alone = await interpret(p, undefined, {});
    const res = await interpret(p, undefined, { model: replying({ ...NEUTRAL, emoji: '💥', name: 'Kaboom' }), confidentAt: 0 });
    expect(res.via).toBe('model');
    expect(mechanics(res.recipe)).toEqual(mechanics(alone.recipe));
  });

  it('the matcher\'s own bomb glyph stays, and the bomb stays big even if the tags say small', async () => {
    const base = await matchDetailed('shoots bombs');
    const r = mergeTags({ ...base, coverage: 0.2 }, tags({ emoji: '🧨', size: 1 }));
    expect(r.projectile.glyph).toBe('💣');
    expect(r.projectile.size).toBe(base.recipe.projectile.size);
    expect(r.projectile.size).toBeGreaterThanOrEqual(0.3);
  });
});

describe('tags never take away a named mechanic', () => {
  it('a tags emitter does not stop a bomb being thrown, even when the matcher read little', async () => {
    const base = await matchDetailed('shoots bombs at the glorpy zorblaxes of fnord');
    expect(base.coverage).toBeLessThan(0.5);
    const r = mergeTags(base, tags({ emitter: 'single', emoji: '💣' }));
    expect(r.emitter.kind).toBe('thrown');
    expect(r.rules.filter((x) => x.effect.kind === 'explode').map((x) => x.trigger).sort()).toEqual(['onExpire', 'onHit']);
  });

  it('tag rules and flights add to a ricochet, never replace it', async () => {
    const base = await matchDetailed('bullets ricochet off the glorps');
    const r = mergeTags({ ...base, coverage: 0.2 }, tags({ rules: [{ when: 'onHit', do: 'confetti' }], flights: ['homing'], emoji: '🏓' }));
    expect(r.projectile.flight).toContain('bouncing');
    expect(r.rules.some((x) => x.trigger === 'onHit' && x.effect.kind === 'ricochet')).toBe(true);
  });

  it('a themed prompt (no mechanical words) still lets tag rules replace its fallback theme', async () => {
    const base = await matchDetailed('a monday morning');
    expect(base.themed).toBe(true);
    const r = mergeTags(base, tags({ rules: [{ when: 'onHit', do: 'explode' }], emoji: '☕' }));
    expect(r.rules.map((x) => x.effect.kind)).toEqual(['explode']);
  });

  it('an emoji alone does not clear a themed prompt\'s rule either', async () => {
    // A made-up word's theme seeds one mild effect (a real word's theme is a look only).
    const base = await matchDetailed('zorblaxian splendour');
    const r = mergeTags(base, tags({ emoji: '☕' }));
    expect(r.rules).toHaveLength(base.recipe.rules.length);
  });
});
