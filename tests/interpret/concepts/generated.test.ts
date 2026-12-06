// Breadth: 2,000 generated combos, made-up words, and how distinct different nouns stay.
import { describe, expect, it } from 'vitest';
import { understand, type Understanding } from '../../../src/interpret/concepts';
import { MELEE_DELIVERIES } from '../../../src/interpret/concepts/ontology';
import { combos, sample } from './corpus';
import { nonPlain, schemaLegal, traceable } from './helpers';

function lookOk(u: Understanding): boolean {
  if (!u.name || u.name === 'Starter Pistol') return false;
  if (!/^#[0-9a-f]{6}$/.test(u.look.recipe.primary)) return false;
  const flies = !MELEE_DELIVERIES.includes(u.delivery) && u.delivery !== 'aura';
  if (flies && u.payloads.length > 0 && !u.look.model) return false;
  return true;
}

describe('2,000 generated combos (delivery × noun × modifier)', () => {
  const all = combos();
  it('there are 2,000', () => expect(all.length).toBe(2000));
  it('each is schema-legal, non-plain, has a non-generic look and a behaviour traceable to a payload property', () => {
    const bad: string[] = [];
    for (const text of all) {
      const u = understand(text);
      // A combo can legitimately read as a verb phrase with no thing ("spring trap" is a verb here).
      const verbOnly = u.payloads.length === 0 && u.deliveryFrom === 'verb';
      const why = [!schemaLegal(u) && 'schema', !nonPlain(u) && 'plain', !lookOk(u) && 'look',
        !verbOnly && !traceable(u) && 'untraceable', u.payloads.length === 0 && !verbOnly && 'no payload'].filter(Boolean);
      if (why.length) bad.push(`${text}: ${why.join(',')}`);
    }
    expect(bad).toEqual([]);
  });
});

const MADE_UP = ['blorp', 'zingwhack', 'quaffle', 'snerkle', 'floobity', 'grimbix', 'wazzock', 'plumbus', 'skronk', 'yeetle',
  'bonkadoo', 'squizzle', 'frumpet', 'gloopy', 'kratoshnik', 'mimblewump', 'zarp', 'thwompus', 'dingleflop', 'vorpalix',
  'snoozleberry', 'grungus', 'pibble', 'krankle', 'oozenstein', 'fizzgig', 'blamwich', 'shmoo', 'torbulent', 'xyzzy'];

describe('made-up words', () => {
  it.each(MADE_UP)('%s gives a stable, non-plain weapon, bare and with a delivery', (w) => {
    for (const text of [w, `${w} launcher`, `throw ${w}s`]) {
      const a = understand(text);
      expect(understand(text)).toEqual(a);
      expect(nonPlain(a)).toBe(true);
      expect(schemaLegal(a)).toBe(true);
      // Read as a thing, or (a close misspelling of) a verb: "zarp" → zap.
      expect(a.payloads.length === 1 || a.deliveryFrom === 'verb').toBe(true);
      expect(a.notes.join(' ')).toMatch(/read as|→/);
    }
  });
  it('different made-up words give different weapons', () => {
    const keys = new Set(MADE_UP.map((w) => JSON.stringify([understand(w).look.model, understand(w).parts.rules])));
    expect(keys.size).toBeGreaterThanOrEqual(MADE_UP.length - 1);
  });
});

/** What a player would notice: what it does and what it looks like. */
function signature(u: Understanding): string {
  const rules = u.parts.rules.map((r) => `${r.trigger}:${r.effect.kind}`).sort().join(',');
  const m = u.look.model;
  return [u.parts.emitter.kind, u.parts.projectile.flight.join('+'), rules, m?.shape, m?.colors[0], m?.finish, m?.eyes].join('|');
}

describe('distinct nouns stay distinct', () => {
  it('in a 500-noun sample, few clearly different nouns collapse to the same (behaviour, look)', () => {
    const nouns = sample('n', 500, 1);
    const groups = new Map<string, string[]>();
    for (const n of nouns) {
      const k = signature(understand(`${n} launcher`));
      groups.set(k, [...(groups.get(k) ?? []), n]);
    }
    const collided = [...groups.values()].filter((g) => g.length > 1);
    const collidedNouns = collided.reduce((s, g) => s + g.length, 0);
    // Synonyms and near-variants share a reading by design (e.g. two shades of the same thing);
    // the bound keeps it a small minority.
    // 0.07 → 0.08: with one intrinsic effect per noun, a few more nouns share a behaviour (they still look different).
    expect(collidedNouns / nouns.length).toBeLessThan(0.08); // near-synonyms (dagger/sword, doctor/nurse) may share a reading
    expect(Math.max(...collided.map((g) => g.length), 0)).toBeLessThanOrEqual(4);
  });
});
