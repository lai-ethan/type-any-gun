import { describe, expect, it } from 'vitest';
import { ARCHETYPES, GLYPHS, LEXICON as TABLE } from '../../src/interpret/lexicon';
import { CONDITIONS, LEXICON, matchDetailed, matchRecipe, tokenize, type Embedder } from '../../src/interpret/matcher';
import {
  EFFECT_KINDS, EMITTER_KINDS, FLIGHT_KINDS, LIMITS, TRIGGER_KINDS, normalize, type Recipe, type Rule,
} from '../../src/recipe/schema';

const kinds = (r: Recipe): string[] => r.rules.map((x) => x.effect.kind);
const ruleOf = (r: Recipe, kind: string): Rule | undefined => r.rules.find((x) => x.effect.kind === kind);

/** Every recipe nested under `r`, including `r`. */
function allRecipes(r: Recipe): Recipe[] {
  return [r, ...r.rules.flatMap((x) => (x.effect.child ? allRecipes(x.effect.child) : []))];
}

describe('matchRecipe: brief examples', () => {
  it('shotgun that fires smaller shotguns → spread with onHit/onExpire spawn of a spread child', async () => {
    const r = await matchRecipe('a shotgun that fires smaller shotguns');
    expect(r.emitter.kind).toBe('spread');
    const spawn = r.rules.find((x) => x.effect.kind === 'spawn')!;
    expect(['onHit', 'onExpire']).toContain(spawn.trigger);
    expect(spawn.effect.child!.emitter.kind).toBe('spread');
    expect(spawn.effect.child!.projectile.size).toBeLessThan(r.projectile.size);
  });

  it('sniper that swaps places with whatever it hits', async () => {
    const r = await matchRecipe('sniper that swaps places with whatever it hits');
    expect(r.emitter.kind).toBe('single');
    expect(r.projectile.damage).toBeGreaterThan(40);
    expect(r.rules).toContainEqual(expect.objectContaining({ trigger: 'onHit', effect: expect.objectContaining({ kind: 'swap' }) }));
  });

  it('freezing bouncy minigun', async () => {
    const r = await matchRecipe('freezing bouncy minigun');
    expect(r.emitter.rate).toBeGreaterThanOrEqual(10);
    expect(r.projectile.flight).toContain('bouncing');
    expect(r.rules).toContainEqual(expect.objectContaining({ trigger: 'onHit', effect: expect.objectContaining({ kind: 'freeze' }) }));
  });

  it('gets stronger when I am low on health', async () => {
    const r = await matchRecipe('gets stronger when I am low on health');
    expect(r.rules).toContainEqual(expect.objectContaining({ trigger: 'whenLowHealth', effect: expect.objectContaining({ kind: 'damageBoost' }) }));
    expect(r.rules.every((x) => x.trigger === 'whenLowHealth')).toBe(true);
  });

  it('unknown theme still yields a gun and themes the look', async () => {
    const r = await matchRecipe('a gun that shoots my unread emails');
    expect(r.look.name.length).toBeGreaterThan(0);
    expect(r.projectile.shape).toBe('glyph');
    expect(r.projectile.glyph).toBe('✉️');
    expect(r.look.name).toBe('Email Shooter');
    expect(r.rules.some((x) => x.effect.kind === 'spawn')).toBe(false);
  });

  it('edit keeps the gun and adds the part', async () => {
    const a = await matchRecipe('shotgun');
    const b = await matchRecipe('now the bullets also freeze', { previous: a });
    expect(b.emitter.kind).toBe('spread');
    expect(b.rules.some((x) => x.effect.kind === 'freeze')).toBe(true);
    // The name follows the edit (A4).
    expect(b.look.name).toBe('Freezing Shotgun');
    expect(b.emitter.count).toBe(a.emitter.count);
  });

  it.each(['', '   ', 'x'.repeat(2000), '🔫🔫🔫', 'DROP TABLE guns;'])('degenerate input %# gives a valid gun fast', async (t) => {
    const t0 = performance.now();
    const r = await matchRecipe(t);
    expect(normalize(r)).toEqual(r);
    expect(performance.now() - t0).toBeLessThan(200);
  });

  it('uses the embedder for unknown words', async () => {
    // A fake embedder: "zorbly" (a word no synonym, stem or typo reads) and "freeze" share a direction;
    // everything else is orthogonal to them. Without it the ladder only guesses (piercing, by its hash).
    const calls: string[][] = [];
    const embed: Embedder = async (texts) => {
      calls.push(texts);
      return texts.map((t) => (t === 'zorbly' || t === 'freeze' ? [1, 0.1, 0] : [0, 0, 1]));
    };
    const without = await matchRecipe('a zorbly pistol');
    expect(kinds(without)).not.toContain('freeze');
    const r = await matchRecipe('a zorbly pistol', { embed });
    // Round 12 (the owner's effect allowlist, allow.ts): a word that is no effect word never adds an effect, whatever
    // the embedder reads it as; it is asked, and the gun keeps its look only.
    expect(kinds(r)).not.toContain('freeze');
    expect(calls.some((c) => c.includes('zorbly'))).toBe(true);
    expect(calls.some((c) => c.includes('pistol'))).toBe(false); // known words never go to the embedder
  });
});

describe('matchRecipe: archetypes', () => {
  it.each([
    ['shotgun', 'spread'], ['sniper rifle', 'single'], ['minigun', 'single'], ['grenade launcher', 'thrown'], ['hand grenade', 'thrown'],
    ['laser', 'beam'], ['bow', 'charge'], ['cannon', 'single'], ['charged cannon', 'charge'], ['assault rifle', 'single'], ['burst rifle', 'burst'], ['pistol', 'single'], ['a gun', 'single'],
  ])('%s → %s', async (text, kind) => {
    expect((await matchRecipe(text)).emitter.kind).toBe(kind);
  });

  it('gives each archetype its character', async () => {
    const sniper = await matchRecipe('sniper');
    const minigun = await matchRecipe('minigun');
    const grenade = await matchRecipe('grenade launcher');
    expect(sniper.emitter.rate).toBeLessThan(1);
    expect(sniper.projectile.speed).toBeGreaterThan(100);
    expect(minigun.emitter.rate).toBeGreaterThanOrEqual(10);
    expect(grenade.projectile.gravity).toBeGreaterThan(0);
    expect(kinds(grenade)).toContain('explode');
  });

  it('the head noun wins: the last of weapon nouns side by side ("laser shotgun" is a shotgun), else the first', async () => {
    expect((await matchRecipe('a laser shotgun')).emitter.kind).toBe('spread');
    expect((await matchRecipe('a shotgun laser')).emitter.kind).toBe('beam');
    expect((await matchRecipe('a shotgun that shoots lasers')).emitter.kind).toBe('spread');
  });
});

describe('matchRecipe: common prompts', () => {
  it.each([
    ['fire gun', 'burn'], ['ice pistol', 'freeze'], ['lightning rifle', 'shock'], ['poison darts', 'poison'], ['acid sprayer', 'zone'],
    ['exploding bullets', 'explode'], ['a gun that explodes', 'explode'], ['splitting shots', 'split'], ['healing gun', 'heal'],
    ['shield gun', 'shield'], ['teleport gun', 'blink'], ['black hole gun', 'pull'], ['vacuum cannon', 'pull'], ['push gun', 'push'],
    ['gravity gun', 'pull'], ['antigravity pistol', 'gravityFlip'], ['stun gun', 'shock'], ['shrink ray', 'shrink'],
    ['confusing pistol', 'charm'], ['charm gun', 'charm'], ['marking rifle', 'mark'], ['vampire gun', 'leech'], ['confetti gun', 'confetti'],
    ['rocket jump gun', 'recoilJump'], ['slow motion gun', 'slowTime'], ['ricochet pistol', 'ricochet'], ['growing bullets', 'grow'],
    ['toxic gas grenade', 'zone'],
  ])('%s → %s', async (text, kind) => {
    expect(kinds(await matchRecipe(text))).toContain(kind);
  });

  it.each([
    ['homing missiles', 'homing'], ['seeking pistol', 'homing'], ['bullets that chase enemies', 'homing'], ['bouncy gun', 'bouncing'],
    ['bullets that bounce off walls', 'bouncing'], ['orbiting orbs', 'orbiting'], ['boomerang gun', 'boomerang'],
    ['bullets that return to me', 'boomerang'], ['piercing sniper', 'piercing'], ['bullets that go through walls', 'phasing'],
  ])('%s → flight %s', async (text, flight) => {
    const r = await matchRecipe(text);
    // Orbiting shots are satellites the gun's shots release (they circle the player and never reach far).
    const flights = flight === 'orbiting' ? allRecipes(r).flatMap((x) => x.projectile.flight) : r.projectile.flight;
    expect(flights).toContain(flight);
  });

  it('sizes and speeds move the numbers the right way', async () => {
    const plain = await matchRecipe('pistol');
    expect((await matchRecipe('huge pistol')).projectile.size).toBeGreaterThan(plain.projectile.size);
    expect((await matchRecipe('tiny pistol')).projectile.size).toBeLessThan(plain.projectile.size);
    expect((await matchRecipe('fast pistol')).projectile.speed).toBeGreaterThan(plain.projectile.speed);
    expect((await matchRecipe('slow pistol')).projectile.speed).toBeLessThan(plain.projectile.speed);
    expect((await matchRecipe('rapid fire pistol')).emitter.rate).toBeGreaterThan(plain.emitter.rate);
    expect((await matchRecipe('strong pistol')).projectile.damage).toBeGreaterThan(plain.projectile.damage);
    expect((await matchRecipe('weak pistol')).projectile.damage).toBeLessThan(plain.projectile.damage);
    expect((await matchRecipe('very huge pistol')).projectile.size).toBeGreaterThan((await matchRecipe('huge pistol')).projectile.size);
  });

  it('modifiers scale the archetype instead of replacing it', async () => {
    const sniper = await matchRecipe('sniper');
    const fastSniper = await matchRecipe('fast sniper');
    expect(fastSniper.projectile.speed).toBeGreaterThanOrEqual(sniper.projectile.speed);
    expect((await matchRecipe('triple shotgun')).emitter.count).toBeGreaterThanOrEqual(sniper.emitter.count);
    // A count word on a gun that already fires several at once multiplies it (capped at LIMITS.count).
    expect((await matchRecipe('triple shotgun')).emitter.count).toBe(Math.min(LIMITS.count[1], 3 * (await matchRecipe('shotgun')).emitter.count));
    expect((await matchRecipe('double shotgun')).emitter.count).toBe(2 * (await matchRecipe('shotgun')).emitter.count);
    expect((await matchRecipe('double pistol')).emitter.count).toBe(2);
  });

  it('overpowered wishes get maximum damage and a charge emitter', async () => {
    for (const text of ['a gun that kills everything instantly', 'infinite damage', 'overpowered gun', 'one shot kill']) {
      const r = await matchRecipe(text);
      expect(r.projectile.damage, text).toBe(LIMITS.damage[1]);
      expect(r.emitter.kind, text).toBe('charge');
      expect(r.emitter.chargeS, text).toBeGreaterThan(0);
    }
    // A weapon noun keeps its kind, but the wish still costs a charge.
    const op = await matchRecipe('overpowered shotgun');
    expect(op.emitter.kind).toBe('spread');
    expect(op.projectile.damage).toBe(LIMITS.damage[1]);
    // Only a charge emitter waits on its charge (sim.ts): no wind-up the gun never has.
    expect(op.emitter.chargeS).toBe(0);
  });

  it('counts shots from numbers', async () => {
    expect((await matchRecipe('a gun that shoots 5 bullets at once')).emitter.count).toBe(5);
    expect((await matchRecipe('fires three bees')).emitter.count).toBe(3);
    expect(ruleOf(await matchRecipe('bullets that split into 5'), 'split')!.effect.count).toBe(5);
  });

  it('skips negated parts in a fresh gun', async () => {
    const r = await matchRecipe('a shotgun that does not explode');
    expect(kinds(r)).not.toContain('explode');
    expect((await matchRecipe('no bouncing pistol')).projectile.flight).not.toContain('bouncing');
  });

  it('element words colour the gun', async () => {
    const fire = await matchRecipe('fire pistol');
    const ice = await matchRecipe('ice pistol');
    expect(fire.look.primary).not.toBe(ice.look.primary);
  });

  it('describes the result', async () => {
    const r = await matchRecipe('freezing bouncy minigun');
    expect(r.description).toMatch(/bouncing/);
    expect(r.description).toMatch(/freezes/);
  });
});

describe('matchRecipe: structure rules', () => {
  it.each(CONDITIONS.map((c) => [c.example, c.trigger] as const))('"%s" → %s', async (text, trigger) => {
    const r = await matchRecipe(text);
    expect(r.rules.map((x) => x.trigger)).toContain(trigger);
  });

  it('a condition only changes its own clause', async () => {
    const r = await matchRecipe('a freezing shotgun that explodes on kill');
    expect(ruleOf(r, 'freeze')!.trigger).toBe('onHit');
    expect(ruleOf(r, 'explode')!.trigger).toBe('onKill');
  });

  it('a condition on its own clause applies to the next one', async () => {
    const r = await matchRecipe("when I'm low on health, it heals me");
    expect(ruleOf(r, 'heal')!.trigger).toBe('whenLowHealth');
  });

  it('every N seconds sets the timer', async () => {
    const r = await matchRecipe('a pistol that explodes every 2.5 seconds');
    expect(ruleOf(r, 'explode')).toMatchObject({ trigger: 'onTimer', everyS: 2.5 });
    expect(ruleOf(await matchRecipe('heals me every second'), 'heal')).toMatchObject({ trigger: 'onTimer', everyS: 1 });
    expect(ruleOf(await matchRecipe('shield every five seconds'), 'shield')).toMatchObject({ trigger: 'onTimer', everyS: 5 });
  });

  it('when I jump / in the air → whenAirborne', async () => {
    expect(ruleOf(await matchRecipe('explodes when I jump'), 'explode')!.trigger).toBe('whenAirborne');
    expect(ruleOf(await matchRecipe('freezes enemies while in the air'), 'freeze')!.trigger).toBe('whenAirborne');
  });

  it('on kill / when it kills → onKill', async () => {
    expect(ruleOf(await matchRecipe('heals me when it kills'), 'heal')!.trigger).toBe('onKill');
    expect(ruleOf(await matchRecipe('explodes on kill'), 'explode')!.trigger).toBe('onKill');
  });

  it('bounces trigger onBounce and imply bouncing flight', async () => {
    const r = await matchRecipe('explodes when it bounces');
    expect(ruleOf(r, 'explode')!.trigger).toBe('onBounce');
    expect(r.projectile.flight).toContain('bouncing');
  });

  it('"that shoots X" with a weapon noun spawns a child gun', async () => {
    const r = await matchRecipe('a minigun that shoots grenades');
    const spawn = ruleOf(r, 'spawn')!;
    expect(spawn.effect.child!.emitter.kind).toBe('thrown');
    expect(r.emitter.rate).toBeGreaterThanOrEqual(10);
  });

  it('a child is half the parent in shot size and damage', async () => {
    const r = await matchRecipe('a cannon that fires tiny lasers');
    const child = ruleOf(r, 'spawn')!.effect.child!;
    expect(child.emitter.kind).toBe('beam');
    expect(child.projectile.size).toBeCloseTo(r.projectile.size * 0.5);
    expect(child.projectile.damage).toBeCloseTo(r.projectile.damage * 0.5);
  });

  it('a spawn count comes from the number', async () => {
    expect(ruleOf(await matchRecipe('a pistol that shoots 3 mini shotguns'), 'spawn')!.effect.count).toBe(3);
  });

  it('the child’s words stay with the child', async () => {
    const r = await matchRecipe('a sniper that fires smaller freezing shotguns');
    expect(kinds(r)).not.toContain('freeze');
    expect(kinds(ruleOf(r, 'spawn')!.effect.child!)).toContain('freeze');
  });

  it('nesting stops at depth 3', async () => {
    const r = await matchRecipe('a gun that shoots smaller guns that shoot smaller guns that shoot smaller guns that shoot smaller guns');
    const depth = (x: Recipe): number => 1 + Math.max(0, ...x.rules.map((y) => (y.effect.child ? depth(y.effect.child) : 0)));
    expect(depth(r)).toBe(LIMITS.maxDepth);
    const deepest = allRecipes(r).at(-1)!;
    expect(deepest.rules.some((x) => x.effect.kind === 'spawn')).toBe(false);
  });

  it('"shoots X" without a weapon noun themes the shots instead', async () => {
    const r = await matchRecipe('a shotgun that shoots bees');
    expect(kinds(r)).not.toContain('spawn');
    expect(r.projectile.shape).toBe('glyph');
    expect(r.projectile.glyph).toBe('🐝');
    expect(r.emitter.kind).toBe('spread');
  });
});

describe('matchRecipe: review round 1 regressions', () => {
  it('each nested child is half its own parent in shot size and damage', async () => {
    const r = await matchRecipe('a sniper that fires smaller shotguns that fire smaller pistols');
    const child = ruleOf(r, 'spawn')!.effect.child!;
    const grandchild = ruleOf(child, 'spawn')!.effect.child!;
    expect(child.emitter.kind).toBe('spread');
    expect(grandchild.emitter.kind).toBe('single');
    expect(child.projectile.damage).toBeCloseTo(r.projectile.damage * 0.5);
    expect(child.projectile.size).toBeCloseTo(Math.max(LIMITS.size[0], r.projectile.size * 0.5));
    expect(grandchild.projectile.damage).toBeCloseTo(child.projectile.damage * 0.5);
    expect(grandchild.projectile.damage).toBeCloseTo(15);
    expect(grandchild.projectile.size).toBeCloseTo(Math.max(LIMITS.size[0], child.projectile.size * 0.5));
  });

  it('a depth-3 child built from large shots keeps exact 0.5 size ratios', async () => {
    const r = await matchRecipe('a huge cannon that fires smaller cannons that fire smaller cannons');
    const child = ruleOf(r, 'spawn')!.effect.child!;
    const grandchild = ruleOf(child, 'spawn')!.effect.child!;
    expect(child.projectile.size / r.projectile.size).toBeCloseTo(0.5);
    expect(grandchild.projectile.size / child.projectile.size).toBeCloseTo(0.5);
    expect(grandchild.projectile.damage / child.projectile.damage).toBeCloseTo(0.5);
  });

  it('"fire" after "and" is the element, not a verb', async () => {
    const a = await matchRecipe('ice and fire shotgun');
    expect(a.emitter.kind).toBe('spread');
    expect(kinds(a)).toEqual(expect.arrayContaining(['freeze', 'burn']));
    expect(kinds(a)).not.toContain('spawn');
    const b = await matchRecipe('poison and fire pistol');
    expect(b.emitter.kind).toBe('single');
    expect(b.look.name).toBe('Poison Fire Pistol');
    expect(b.rules.filter((x) => x.effect.kind === 'burn').length).toBeGreaterThanOrEqual(1);
    // Poison is its own effect now (not a burn): both are there.
    expect(kinds(b)).toEqual(expect.arrayContaining(['poison', 'burn']));
    expect(kinds(b)).not.toContain('spawn');
  });

  it('the verb "fires" is not the element "fire"', async () => {
    expect(kinds(await matchRecipe('a gun that fires cats'))).not.toContain('burn');
    const r = await matchRecipe('a pistol that fires lightning');
    expect(kinds(r)).toContain('shock');
    expect(kinds(r)).not.toContain('burn');
  });

  it('"every time I jump" adds no fire, slow time or jump parts', async () => {
    const r = await matchRecipe('a gun that fires every time I jump');
    expect(kinds(r)).not.toContain('burn');
    expect(kinds(r)).not.toContain('slowTime');
    expect(kinds(r)).not.toContain('recoilJump');
    expect(kinds(await matchRecipe('bullet time pistol'))).toContain('slowTime');
    expect(kinds(await matchRecipe('a pistol that can slow time'))).toContain('slowTime');
  });

  it('an embedder that fails once is tried again on the next prompt', async () => {
    let calls = 0;
    const flaky: Embedder = async (texts) => {
      calls++;
      if (calls === 1) throw new Error('model still loading');
      return texts.map((t) => (t === 'zorbly' || t === 'freeze' ? [1, 0.1, 0] : [0, 0, 1]));
    };
    const first = await matchRecipe('a zorbly pistol', { embed: flaky });
    expect(kinds(first)).not.toContain('freeze');
    await matchRecipe('a zorbly pistol', { embed: flaky });
    // Asked again on the next prompt (round 12: what it reads still adds no effect to a word outside the allowlist).
    expect(calls).toBeGreaterThan(1);
  });
});

describe('matchRecipe: edits', () => {
  it('stat words scale the previous gun', async () => {
    const a = await matchRecipe('sniper');
    const b = await matchRecipe('make it bigger', { previous: a });
    expect(b.projectile.size).toBeGreaterThan(a.projectile.size);
    expect(b.emitter.kind).toBe('single');
    expect(b.projectile.damage).toBe(a.projectile.damage);
  });

  it('"fire faster" raises the fire rate', async () => {
    const a = await matchRecipe('pistol');
    const b = await matchRecipe('make it fire faster', { previous: a });
    expect(b.emitter.rate).toBeGreaterThan(a.emitter.rate);
    expect(b.rules).toEqual([]);
  });

  it('negated parts are removed from the previous gun', async () => {
    const a = await matchRecipe('freezing bouncy minigun');
    const b = await matchRecipe('no more freezing and no bouncing', { previous: a });
    expect(kinds(b)).not.toContain('freeze');
    expect(b.projectile.flight).not.toContain('bouncing');
    expect(b.emitter.rate).toBe(a.emitter.rate);
  });

  it('a new weapon noun changes the kind but keeps the parts', async () => {
    const a = await matchRecipe('freezing pistol');
    const b = await matchRecipe('make it a shotgun', { previous: a });
    expect(b.emitter.kind).toBe('spread');
    expect(kinds(b)).toContain('freeze');
    // The name follows the new weapon noun (A4).
    expect(b.look.name).toBe('Freezing Shotgun');
  });

  it('does not duplicate a part the gun already has', async () => {
    const a = await matchRecipe('freezing pistol');
    const b = await matchRecipe('more freezing', { previous: a });
    expect(kinds(b).filter((k) => k === 'freeze')).toHaveLength(1);
  });

  it('an empty edit changes nothing', async () => {
    const a = await matchRecipe('a homing fire shotgun');
    expect(await matchRecipe('', { previous: a })).toEqual(a);
  });
});

describe('matchRecipe: look', () => {
  it('names the gun with a short name: modifiers and the weapon word, filler dropped', async () => {
    expect((await matchRecipe('a very big gun that shoots really fast things')).look.name).toMatch(/^Big (?:Fast|Rapid) Gun$/);
  });

  it('a noun with an emoji becomes the glyph', async () => {
    for (const [text, glyph] of [['pizza launcher', '🍕'], ['a gun that fires cats', '🐱'], ['skull pistol', '💀']] as const) {
      const r = await matchRecipe(text);
      expect(r.projectile.shape, text).toBe('glyph');
      expect(r.projectile.glyph, text).toBe(glyph);
    }
  });

  it('with no noun and no weapon word, the shot is never a letter glyph (B7): it gets a model descriptor', async () => {
    const r = await matchRecipe('the wobbly philosophy of tuesdays');
    expect(r.projectile.shape).not.toBe('glyph');
    expect(r.projectile.model).toBeDefined();
  });

  it('a gun with a weapon word and no noun keeps its shape', async () => {
    expect((await matchRecipe('freezing bouncy minigun')).projectile.shape).toBe('sphere');
  });

  it('non-English and symbol-only input get a valid themed gun', async () => {
    for (const text of ['火の銃', 'pistolet de glace très rapide', '🔫🔫🔫', '¿¡!?', '∑∫∂']) {
      const r = await matchRecipe(text);
      expect(normalize(r), text).toEqual(r);
      expect(r.look.primary, text).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect((await matchRecipe('火の銃')).projectile).toMatchObject({ shape: 'glyph', glyph: '火' });
    expect((await matchRecipe('🐝🐝')).projectile).toMatchObject({ shape: 'glyph', glyph: '🐝' });
    const a = await matchRecipe('火の銃');
    const b = await matchRecipe('水の銃');
    expect(a.look.primary).not.toBe(b.look.primary);
  });

  it('is deterministic', async () => {
    for (const text of ['a shotgun that fires smaller shotguns', 'a gun that shoots my unread emails', 'gets stronger when I am low on health']) {
      expect(await matchRecipe(text)).toEqual(await matchRecipe(text));
    }
  });

  it('every glyph fits in two code points', () => {
    for (const g of Object.values(GLYPHS)) expect(Array.from(g).length).toBeLessThanOrEqual(2);
  });
});

describe('matchRecipe: robustness', () => {
  it('never throws, even when the embedder does', async () => {
    const broken: Embedder = async () => { throw new Error('offline'); };
    const r = await matchRecipe('a frosty shotgun', { embed: broken });
    expect(r.emitter.kind).toBe('spread');
    const short: Embedder = async () => [];
    expect((await matchRecipe('a frosty shotgun', { embed: short })).emitter.kind).toBe('spread');
  });

  it('handles a long prompt full of parts within the limits', async () => {
    const text = Array.from({ length: 40 }, (_, i) => TABLE[i * 3]!.phrases[0]).join(' and ');
    const t0 = performance.now();
    const r = await matchRecipe(text);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(normalize(r)).toEqual(r);
    expect(r.rules.length).toBeLessThanOrEqual(LIMITS.maxRules);
  });

  it('every lexicon phrase on its own gives a valid gun', async () => {
    for (const entry of LEXICON) {
      const text = entry.phrases[0]!.replace(/\*$/, 'ing');
      const r = await matchRecipe(text);
      expect(normalize(r), text).toEqual(r);
    }
  });
});

describe('LEXICON', () => {
  it('has at least 150 entries and is the table the matcher uses', () => {
    expect(LEXICON.length).toBeGreaterThanOrEqual(150);
    expect(LEXICON).toBe(TABLE);
  });

  it('phrases are written the way the tokenizer reads text', () => {
    for (const entry of [...LEXICON, ...ARCHETYPES]) {
      for (const p of entry.phrases) expect(tokenize(p.replace(/\*$/, '')).join(' '), p).toBe(p.replace(/\*$/, ''));
    }
  });

  it('no phrase belongs to two entries', () => {
    const owner = new Map<string, number>();
    [...ARCHETYPES, ...LEXICON].forEach((entry, i) => {
      for (const p of entry.phrases) {
        expect(owner.has(p) && owner.get(p) !== i, `"${p}" appears twice`).toBe(false);
        owner.set(p, i);
      }
    });
  });

  it('every effect, trigger, flight and emitter kind is reachable', async () => {
    const effects = new Set<string>();
    const triggers = new Set<string>();
    const flights = new Set<string>();
    const emitters = new Set<string>();
    for (const entry of [...LEXICON, ...ARCHETYPES]) {
      for (const r of entry.apply.addRules ?? []) { effects.add(r.effect.kind); triggers.add(r.trigger); }
      for (const f of entry.apply.projectile?.flight ?? []) flights.add(f);
      if (entry.apply.emitter?.kind) emitters.add(entry.apply.emitter.kind);
    }
    const examples = [...CONDITIONS.map((c) => c.example), 'a shotgun that fires smaller shotguns', 'bullets that orbit me', 'a rifle that calls down an airstrike'];
    for (const text of examples) {
      for (const r of allRecipes(await matchRecipe(text))) {
        for (const rule of r.rules) { effects.add(rule.effect.kind); triggers.add(rule.trigger); }
        for (const f of r.projectile.flight) flights.add(f);
        emitters.add(r.emitter.kind);
      }
    }
    // teleport: the owner's ruling makes a typed teleport the player's blink on a dash; the sim keeps the effect for enemies.
    expect([...EFFECT_KINDS].filter((k) => !effects.has(k) && k !== 'teleport')).toEqual([]);
    expect(effects.has('teleport')).toBe(false);
    expect([...TRIGGER_KINDS].filter((k) => !triggers.has(k))).toEqual([]);
    expect([...FLIGHT_KINDS].filter((k) => !flights.has(k))).toEqual([]);
    expect([...EMITTER_KINDS].filter((k) => !emitters.has(k))).toEqual([]);
  });
});

describe('src/interpret', () => {
  it('does not import three.js or touch the DOM', async () => {
    // Loaded at run time: the project has no Node type definitions.
    const fsModule = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (p: URL, enc: 'utf8') => string };
    for (const file of ['lexicon.ts', 'matcher.ts']) {
      const src = readFileSync(new URL(`../../src/interpret/${file}`, import.meta.url), 'utf8');
      expect(src, file).not.toMatch(/from ['"]three/);
      expect(src, file).not.toMatch(/\b(?:document|window|Math\.random|Date\.now)\b/);
    }
  });
});

describe('matchDetailed', () => {
  it('"shotgun that freezes": archetype found, nearly everything understood', async () => {
    const d = await matchDetailed('shotgun that freezes');
    expect(d.archetypeFound).toBe(true);
    expect(d.coverage).toBeGreaterThanOrEqual(0.8);
  });

  it('"fires a glorp that bounces": coverage under 0.8', async () => {
    const d = await matchDetailed('fires a glorp that bounces');
    expect(d.coverage).toBeLessThan(0.8);
  });

  it('gives the same recipe as matchRecipe', async () => {
    for (const text of ['shotgun that freezes', 'a shotgun that fires smaller shotguns', 'zorp blim', '']) {
      expect((await matchDetailed(text)).recipe).toEqual(await matchRecipe(text));
    }
  });

  it('coverage is 1 for empty text and 0 when nothing is understood', async () => {
    expect((await matchDetailed('')).coverage).toBe(1);
    expect((await matchDetailed('the a of it')).coverage).toBe(1);
    const none = await matchDetailed('zorp blim');
    expect(none.coverage).toBe(0);
    expect(none.archetypeFound).toBe(false);
  });

  it('counts glyph nouns, conditions and embedder hits as understood', async () => {
    expect((await matchDetailed('shoots fish')).coverage).toBe(1);
    expect((await matchDetailed('zorp when i jump')).coverage).toBe(0.5);
    const embed: Embedder = async (texts) => texts.map((t) => (t === 'zorp' || t === 'freeze' ? [1, 0] : t === 'blim' ? [0, 0] : [0, 1]));
    expect((await matchDetailed('zorp blim', { embed })).coverage).toBe(0.5);
  });

  it('reports a colour word and the archetype numbers', async () => {
    const d = await matchDetailed('red shotgun');
    expect(d.colourWord).toBe(true);
    expect(d.archetypeStats).toEqual({ damage: 8, rate: 1.2, size: 0.1, speed: 50 });
    expect((await matchDetailed('shotgun')).colourWord).toBe(false);
  });
});
