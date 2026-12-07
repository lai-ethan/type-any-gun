// The coverage ladder: no typed word is ignored. A synonym, a stem or a typo of a lexicon
// phrase reads it; with a model loaded its tags read the rest; otherwise a deterministic
// guess picked by the word's hash from ideas that fit the clause's subject. Coverage
// counts only real reads, so the model is still asked about guessed words.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { GUESS_POOLS, SYNONYMS, buildIndex, editDistance, readWord, subjectOf } from '../../src/interpret/ladder';
import { LEXICON } from '../../src/interpret/lexicon';
import { matchDetailed, matchRecipe } from '../../src/interpret/matcher';
import type { GunModel } from '../../src/interpret/model';
import type { TagRead } from '../../src/interpret/tags';
import type { Recipe } from '../../src/recipe/schema';

const PHRASES = new Set(LEXICON.flatMap((e) => e.phrases));
const IX = buildIndex([...PHRASES]);
const kinds = (r: Recipe): string[] => r.rules.map((x) => x.effect.kind);

describe('the synonym table', () => {
  it('has several hundred words, each one token, each pointing at a lexicon phrase', () => {
    expect(SYNONYMS.size).toBeGreaterThanOrEqual(500);
    for (const [w, phrase] of SYNONYMS) {
      expect(w, w).toMatch(/^[a-z0-9]+$/);
      expect(PHRASES.has(phrase), `${w} → ${phrase}`).toBe(true);
    }
  });

  it('every guess pool idea is a lexicon phrase', () => {
    for (const p of Object.values(GUESS_POOLS).flat()) expect(PHRASES.has(p), p).toBe(true);
  });
});

describe('rungs 1-3: synonyms, stems, typos', () => {
  it.each([
    ['frigid', 'ice', 'synonym'], ['spicy', 'fire', 'synonym'], ['chonky', 'huge', 'synonym'], ['bolts', 'arrow', 'synonym'],
    ['frostiest', 'ice', 'stem'], ['explodding', 'explod*', 'stem'], ['homign', 'homing', 'typo'], ['explosve', 'explod*', 'typo'],
    ['ricoshet', 'ricochet*', 'typo'], ['teleprot', 'teleport', 'typo'], ['lightnign', 'lightning', 'typo'],
  ])('%s → %s (%s)', (w, phrase, rung) => {
    expect(readWord(w, IX)).toMatchObject({ phrase, rung });
  });

  it.each(['unread', 'deadlines', 'table', 'monday', 'morning', 'refuses', 'regret'])('%s is a real word, not a typo of a phrase', (w) => {
    expect(readWord(w, IX)).toBeUndefined();
  });

  it('edit distance counts a swap of neighbours as one', () => {
    expect(editDistance('homign', 'homing', 2)).toBe(1);
    expect(editDistance('kitten', 'sitting', 3)).toBe(3);
    expect(editDistance('abc', 'xyzw', 1)).toBe(2);
  });

  it('a typo gun is named as spelt right and reads at full coverage', async () => {
    const d = await matchDetailed('explosve homign pistol');
    expect(d.recipe.look.name).toMatch(/Explosive/);
    expect(d.recipe.projectile.flight).toContain('homing');
    expect(kinds(d.recipe)).toContain('explode');
    expect(d.coverage).toBe(1);
    expect(d.readNotes).toEqual(expect.arrayContaining(['explosve → explosive', 'homign → homing']));
  });

  it('"ricoshet lazer" bounces; "firey frostiest" burns and freezes', async () => {
    const r = await matchRecipe('ricoshet lazer');
    expect(r.projectile.flight).toContain('bouncing');
    expect(kinds(r)).toContain('ricochet');
    expect(kinds(await matchRecipe('firey frostiest gun'))).toEqual(expect.arrayContaining(['burn', 'freeze']));
  });
});

describe('rung 5: a guess by subject', () => {
  it('the clause\'s subject picks the pool', () => {
    expect(subjectOf(['makes', 'me', 'zesty'])).toBe('player');
    expect(subjectOf(['makes', 'enemies', 'zesty'])).toBe('enemy');
    expect(subjectOf(['zesty', 'pistol'])).toBe('shot');
  });

  it('an unknown word does something, the same thing every time, and is noted as a guess', async () => {
    const a = await matchDetailed('a zesty pistol');
    const b = await matchDetailed('a zesty pistol');
    expect(a.recipe).toEqual(b.recipe);
    const plain = await matchRecipe('a pistol');
    expect(a.recipe.rules.length + a.recipe.projectile.flight.length).toBeGreaterThan(plain.rules.length + plain.projectile.flight.length);
    expect(a.readNotes.some((n) => n.startsWith('zesty →') && n.endsWith('(guess)'))).toBe(true);
    expect(a.unreadWords).toEqual([]);
    // A guess is not a read: coverage stays low so the model, when loaded, is asked.
    expect(a.coverage).toBeLessThan(0.8);
  });

  it('a player clause gets a player idea, an enemy clause an enemy idea', async () => {
    const player = await matchRecipe('a pistol that makes me zesty');
    const enemy = await matchRecipe('a pistol that makes enemies zesty');
    const playerKinds = new Set(['speedBoost', 'jumpBoost', 'glide', 'shield', 'heal', 'invisibility', 'armor', 'maxPipUp', 'thorns', 'luck', 'dropPickup', 'blink', 'lowGravitySelf']);
    expect(kinds(player).some((k) => playerKinds.has(k))).toBe(true);
    expect(kinds(enemy).length).toBeGreaterThan(0);
  });

  it('a clause\'s unread words make one guess, not one each', async () => {
    const d = await matchDetailed('a pistol, glorpy zibbly fnordish');
    // Made-up words are never guessed at (the owner): each is said as made up, none adds an effect.
    expect(d.readNotes.filter((n) => n.endsWith('(guess)'))).toHaveLength(0);
    expect(d.readNotes.filter((n) => /is made up/.test(n)).length).toBeGreaterThan(0);
    expect(d.recipe.rules).toEqual([]);
  });

  it('every word of an edit changes the gun', async () => {
    const previous = await matchRecipe('shotgun');
    for (const t of ['make it blorpy', 'more zesty', 'flibbertigibbet']) {
      const r = await matchRecipe(t, { previous });
      expect(JSON.stringify(r), t).not.toBe(JSON.stringify(previous));
    }
  });

  it('a theme is read as a theme, not guessed at', async () => {
    const d = await matchDetailed('regret');
    expect(d.themed).toBe(true);
    expect(d.readNotes).toEqual(['regret → a theme']);
  });

  it('a made-up thing it fires ("fires a zorp") never names the gun or adds an effect: a plain gun, tinted', async () => {
    const d = await matchDetailed('fires a zorp');
    expect(d.recipe.look.name).toBe('Gun');
    expect(d.recipe.rules).toEqual([]);
    expect(d.readNotes[0]).toBe("'zorp' is made up: colour only");
  });

  it('parts past the rule cap are named, not silently dropped', async () => {
    const d = await matchDetailed('fire ice lightning poison vampire charm fear dance polymorph shrink pull push gun');
    expect(d.recipe.rules.length).toBe(8);
    expect(d.readNotes.find((n) => n.startsWith('over 8 parts, dropped:'))).toMatch(/burn.*freeze.*shock/);
  });
});

describe('the model reads what the matcher would only guess', () => {
  const tags: TagRead = { emitter: 'none', flights: [], rules: [{ when: 'onHit', do: 'freeze' }], child: 'none', power: 3, rate: 3, size: 3, speed: 3, name: '', emoji: '', color: '' };
  const model: GunModel = { ready: true, generate: async () => tags };

  it('with tags, the guess is gone and the note says so', async () => {
    const guessed = await interpret('a zesty pistol', undefined, {});
    expect(guessed.readNotes.some((n) => n.endsWith('(guess)'))).toBe(true);
    const res = await interpret('a zesty pistol', undefined, { model });
    expect(res.via).toBe('model');
    expect(res.readNotes).toContain('the rest read by the model');
    expect(res.readNotes.some((n) => n.endsWith('(guess)'))).toBe(false);
    expect(res.unreadWords).toEqual([]);
    expect(kinds(res.recipe)).toContain('freeze');
  });
});

describe('typos are corrected before anything reads the words', () => {
  it.each([
    ['shogtun that heals me when I relaod', (r: Recipe) => r.emitter.kind === 'spread' && r.rules.some((x) => x.trigger === 'onReload' && x.effect.kind === 'heal')],
    ['uzi that gets strogner the lower my health', (r: Recipe) => (r.emitter.desperation ?? 0) > 0 && r.emitter.rate >= 8],
    ['gatilng gun that splits when it hits a wall', (r: Recipe) => r.emitter.rate >= 8 && r.rules.some((x) => x.effect.kind === 'split')],
    ['wand that shoots thruogh walls', (r: Recipe) => r.projectile.flight.includes('phasing')],
    ['thonrs pistol', (r: Recipe) => kinds(r).includes('thorns')],
  ])('%s', async (text, ok) => {
    expect(ok(await matchRecipe(text))).toBe(true);
  });

  it('a payload under a condition is released then, even on a hard-hitting weapon noun', async () => {
    const r = await matchRecipe('sniper rifle that drops mines when I dash');
    expect(r.rules.find((x) => x.effect.kind === 'spawn')?.trigger).toBe('onDash');
    expect(r.projectile.flight).not.toContain('sticky');
  });

  it('a guess in an edit picks an idea the gun does not have yet', async () => {
    const previous = await matchRecipe('freezing bouncy minigun');
    const r = await matchRecipe('more blorpy', { previous });
    expect(JSON.stringify({ ...r, description: '' })).not.toBe(JSON.stringify({ ...previous, description: '' }));
  });

  it('"throws enemies into the air" launches enemies; the gun does not throw its shots', async () => {
    const r = await matchRecipe('tornado launcher that throws enemies into the air');
    expect(kinds(r)).toContain('launchEnemy');
    expect(r.projectile.speed).toBeGreaterThan(10);
  });
});
