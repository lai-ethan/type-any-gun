// Task 16 A and B: prompts the matcher must read well on its own, and the short
// names it gives guns.

import { describe as group, expect, it } from 'vitest';
import { calibrate, measure } from '../../src/balance/range';
import { NAMER_WORDS, matchDetailed, matchRecipe, tokenize } from '../../src/interpret/matcher';
import { describe } from '../../src/recipe/describe';
import { LIMITS, STARTER, normalize, type Recipe, type Rule } from '../../src/recipe/schema';
import { BEAM_LIFE_S, Sim } from '../../src/sim/sim';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { GATE_PROMPTS } from '../fixtures/prompts';

const has = (r: Recipe, trigger: string, kind: string): Rule | undefined =>
  r.rules.find((x) => x.trigger === trigger && x.effect.kind === kind);

group('A: the matcher reads these prompts', () => {
  it('A1 a minigun that never needs to reload: biggest magazine, quickest reload, and truly never reloads (B10)', async () => {
    const r = await matchRecipe('a minigun that never needs to reload');
    expect(r.emitter.magazine).toBe(LIMITS.magazine[1]);
    expect(r.emitter.reloadS).toBe(LIMITS.reloadS[0]);
    expect(r.rules.map((x) => `${x.trigger}:${x.effect.kind}`)).toEqual(['always:ammoRefill']);
  });

  it.each(['a minigun without reloading', 'a pistol with no reloading', 'never reloading smg', 'a gun that never needs reloading',
    'a rifle that doesnt need to reload'])('A1 variant %s: biggest magazine, quickest reload, a refill so it never reloads', async (text) => {
    const r = await matchRecipe(text);
    expect(r.emitter.magazine).toBe(LIMITS.magazine[1]);
    expect(r.emitter.reloadS).toBe(LIMITS.reloadS[0]);
    expect(r.rules.map((x) => `${x.trigger}:${x.effect.kind}`)).toEqual(['always:ammoRefill']);
  });

  it('A2 the longer i hold the trigger the bigger the bullet gets: shots grow (onFire → grow)', async () => {
    const r = await matchRecipe('the longer i hold the trigger the bigger the bullet gets');
    // whileHeld is a gun-level trigger with no shot to grow, so the matcher uses onFire → grow.
    expect(has(r, 'onFire', 'grow')).toBeDefined();
    expect(r.rules).toHaveLength(1);
  });

  it('A3 when the mag is empty the last bullet is huge: onEmpty spawns one big shot', async () => {
    const d = await matchDetailed('when the mag is empty the last bullet is huge');
    const r = d.recipe;
    const spawn = has(r, 'onEmpty', 'spawn');
    expect(spawn).toBeDefined();
    expect(spawn!.effect.count).toBe(1);
    expect(spawn!.effect.child!.projectile.size).toBeGreaterThanOrEqual(r.projectile.size * 3);
    expect(spawn!.effect.child!.emitter.count).toBe(1);
    // Only the last bullet is huge: the magazine and the other shots are untouched.
    expect(r.emitter.magazine).toBe(STARTER.emitter.magazine);
    expect(r.projectile.size).toBe(STARTER.projectile.size);
    expect(d.coverage === 1 && r.rules.length === 0).toBe(false);
  });

  it('A4 bullets that bounce and each bounce makes a new bullet: bouncing, onBounce → spawn', async () => {
    const r = await matchRecipe('bullets that bounce and each bounce makes a new bullet');
    expect(r.projectile.flight).toContain('bouncing');
    expect(has(r, 'onBounce', 'spawn')).toBeDefined();
  });

  it('A5 fires a bubble and when it pops it releases fish that bite: onExpire spawns fish, no shield', async () => {
    const r = await matchRecipe('fires a bubble and when it pops it releases fish that bite');
    const spawn = has(r, 'onExpire', 'spawn');
    expect(spawn).toBeDefined();
    expect(spawn!.effect.child!.projectile).toMatchObject({ shape: 'glyph', glyph: '🐟' });
    expect(r.rules.some((x) => x.effect.kind === 'shield')).toBe(false);
    expect(r.projectile).toMatchObject({ shape: 'glyph', glyph: '🫧' });
    // "bubble shield" is still a shield.
    expect((await matchRecipe('a pistol with a bubble shield')).rules.some((x) => x.effect.kind === 'shield')).toBe(true);
  });

  it.each([
    'poison pistol', 'poisoned darts', 'a gun that poisons enemies', 'venom shotgun', 'venomous bullets', 'toxic rifle',
    'a gun with toxic bullets', 'snake venom', 'toxins', 'crossbow with poison bolts', 'crossbow with poision bolts',
  ])('A6 %s reads as poison (damage over time, not fire), not shock', async (text) => {
    const r = await matchRecipe(text);
    expect(r.rules.some((x) => x.effect.kind === 'poison')).toBe(true);
    expect(r.rules.some((x) => x.effect.kind === 'burn')).toBe(false);
    expect(r.rules.some((x) => x.effect.kind === 'shock')).toBe(false);
  });

  group('A7 thematic prompts', () => {
    // Nouns with a behaviour of their own ("emails", "cat") are no longer themes: see vocabulary.test.ts.
    const THEMES = ['regret', 'a monday morning', 'my unpaid taxes', 'deadlines'];
    const SAFE = ['push', 'freeze', 'burn', 'mark', 'ricochet', 'split', 'leech', 'gravityFlip'];
    const starterLook = ({ body, recoil, sound }: Recipe['look']): string => `${body}/${recoil}/${sound}`;

    it.each(THEMES)('%s: own name, colours, glyph and look, one mild effect, low coverage', async (text) => {
      const d = await matchDetailed(text);
      const r = d.recipe;
      expect(r.look.name).not.toBe(STARTER.look.name);
      expect(r.look.primary).not.toBe(STARTER.look.primary);
      expect(starterLook(r.look)).not.toBe(starterLook(STARTER.look));
      expect(r.projectile.shape).toBe('glyph');
      expect(r.rules).toHaveLength(1);
      expect(SAFE).toContain(r.rules[0]!.effect.kind);
      expect(r.rules[0]!.effect.power).toBeLessThanOrEqual(0.5);
      // The model, when loaded, still gets to add tags.
      expect(d.coverage).toBeLessThan(0.67);
      // Honest description: it says what the gun does, effect included.
      expect(r.description).toBe(describe(r));
      // Stable: the same text gives the same gun.
      expect(await matchRecipe(text)).toEqual(r);
    });

    it('emoji-able nouns become the glyph', async () => {
      expect((await matchRecipe('unread emails')).projectile.glyph).toBe('✉️');
      expect((await matchRecipe('my cat knocking things off the table')).projectile.glyph).toBe('🐱');
      expect((await matchRecipe('deadlines')).projectile.glyph).toBe('⏰');
      expect((await matchRecipe('a monday morning')).projectile.glyph).toBe('☕');
      expect((await matchRecipe('regret')).projectile.glyph).toBe('😔');
    });

    it('different thematic prompts look and behave differently', async () => {
      const rs = await Promise.all(THEMES.map((t) => matchRecipe(t)));
      expect(new Set(rs.map((r) => r.look.primary)).size).toBe(THEMES.length);
      expect(new Set(rs.map((r) => r.rules[0]!.effect.kind)).size).toBe(THEMES.length);
      expect(new Set(rs.map((r) => starterLook(r.look))).size).toBeGreaterThan(1);
    });

    it('a prompt with mechanical words is not themed', async () => {
      expect((await matchRecipe('pistol')).rules).toEqual([]);
      expect((await matchRecipe('a gun')).rules).toEqual([]);
    });
  });

  group('A8 guns that never hit a dummy now reach one', () => {
    const hitsSomething = (r: Recipe): boolean => {
      const m = measure(calibrate(r, 100));
      return m.coverage > 0 && m.dps > 0;
    };

    it.each(['bullets that orbit me', 'a satellite gun', 'a halo of bullets that circle around me', 'orbiting planets', 'solar system pistol'])(
      'orbit: %s still travels outward and hits', async (text) => {
        const r = await matchRecipe(text);
        expect(r.projectile.flight).not.toContain('orbiting');
        const sat = has(r, 'onFire', 'spawn');
        expect(sat?.effect.child?.projectile.flight).toContain('orbiting');
        expect(hitsSomething(r)).toBe(true);
      });

    it.each(['water gun', 'squirt gun', 'super soaker', 'water pistol', 'a slow water beam', 'freeze ray', 'a stream of fire'])(
      'beam: %s reaches at least 12 m and hits', async (text) => {
        const r = await matchRecipe(text);
        expect(r.emitter.kind).toBe('beam');
        expect(r.projectile.speed * Math.min(r.projectile.lifeS, BEAM_LIFE_S)).toBeGreaterThanOrEqual(12);
        expect(hitsSomething(r)).toBe(true);
      });

    it.each(['a wide pistol', 'broad sniper rifle', 'a sweeping revolver', 'wider gun', 'wide spread magnum'])(
      'cone: %s never puts one shot in a wide cone, and hits', async (text) => {
        const r = await matchRecipe(text);
        if (r.emitter.count === 1) expect(r.emitter.spreadDeg).toBeLessThanOrEqual(8);
        expect(hitsSomething(r)).toBe(true);
      });
  });
});

group('A: readings found while doing A1-A8', () => {
  it('"i hit someone" is a hit, not being hit', async () => {
    const r = await matchRecipe('heals me whenever i hit someone');
    expect(has(r, 'onHit', 'heal')).toBeDefined();
    expect(has(await matchRecipe('pushes enemies away when I get hit'), 'onDamaged', 'push')).toBeDefined();
  });

  it('"reloading makes ..." is on reload', async () => {
    expect(has(await matchRecipe('reloading makes a little explosion at my feet'), 'onReload', 'explode')).toBeDefined();
  });

  it('a weapon noun with its own colours keeps them', async () => {
    expect((await matchRecipe('water gun')).look.primary).toBe('#2f8cff');
    expect((await matchRecipe('flamethrower')).look.primary).toBe('#ff6a1a');
  });

  it('the model\'s tags replace a thematic prompt\'s fallback rule and look', async () => {
    const { mergeTags } = await import('../../src/interpret/tags');
    const d = await matchDetailed('regret');
    expect(d.themed).toBe(true);
    const r = mergeTags(d, {
      emitter: 'spread', flights: [], rules: [{ when: 'onHit', do: 'freeze' }], child: 'none',
      power: 3, rate: 3, size: 3, speed: 3, name: 'Sorrow Spray', emoji: '💧', color: 'blue',
    });
    expect(r.rules.map((x) => x.effect.kind)).toEqual(['freeze']);
    expect(r.look.body).toBe('wide');
    expect(r.projectile.glyph).toBe('💧');
    expect(r.look.name).toBe('Sorrow Spray');
  });
});

group('edits leave an untouched emitter alone', () => {
  it('an unrelated edit does not clamp spread or raise beam speed on a hand-built gun', async () => {
    const wide = normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'single', count: 1, spreadDeg: 30 } });
    const slowBeam = normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'beam', rate: 10 }, projectile: { ...STARTER.projectile, speed: 20 } });
    for (const previous of [wide, slowBeam]) {
      const r = await matchRecipe('make it red', { previous });
      expect(r.emitter).toEqual(previous.emitter);
      expect(r.projectile).toEqual(previous.projectile);
    }
  });

  it('an edit that changes the emitter still gets the reach and cone rules', async () => {
    const plain = normalize(STARTER);
    expect((await matchRecipe('make it a beam', { previous: plain })).projectile.speed * BEAM_LIFE_S).toBeGreaterThanOrEqual(12);
  });
});

group('big shots and satellites in the real sim', () => {
  const HOLD: FireInput = { held: true, pressed: false, reload: false };
  const PRESS: FireInput = { held: true, pressed: true, reload: false };
  const IDLE: FireInput = { held: false, pressed: false, reload: false };
  const RELOAD: FireInput = { held: false, pressed: false, reload: true };

  function armed(r: Recipe): Sim {
    const s = new Sim({ seed: 1, bounds: { min: [-100, 0, -100], max: [100, 30, 100] }, solids: [] });
    s.setRecipe(r);
    s.addTarget({ kind: 'dummy', pos: [0, 1.6, -8], hp: 1e6, radius: 1.5 });
    return s;
  }
  const big = (s: Sim, size: number): number => s.shots.filter((x) => !x.dead && x.recipe.projectile.size >= size - 1e-9).length;

  it('A3: emptying the magazine fires the big shot, and it lands', async () => {
    const r = await matchRecipe('when the mag is empty the last bullet is huge');
    const size = has(r, 'onEmpty', 'spawn')!.effect.child!.projectile.size;
    const s = armed(r);
    const dummy = s.targets[0]!.id;
    let emptyAt = -1;
    const events: SimEvent[] = [];
    for (let i = 0; i < 600 && emptyAt < 0; i++) {
      const ev = s.step(i === 0 ? PRESS : HOLD);
      events.push(...ev);
      if (ev.some((e) => e.t === 'empty')) {
        emptyAt = i;
        expect(ev.some((e) => e.t === 'effect' && e.kind === 'spawn')).toBe(true);
      }
    }
    expect(emptyAt).toBeGreaterThan(0);
    expect(big(s, size)).toBe(1);
    const bigShot = s.shots.find((x) => !x.dead && x.recipe.projectile.size >= size - 1e-9)!;
    // Let it fly the 8 m into the dummy: it hits and is used up.
    for (let i = 0; i < 60 && !bigShot.dead; i++) s.step(IDLE);
    expect(bigShot.hitIds).toContain(dummy);
    expect(bigShot.dead).toBe(true);
  });

  it.each([
    ['every 2 seconds the bullet is huge', 'onTimer'],
    ['when i reload the bullet is giant', 'onReload'],
  ] as const)('bigShot on a non-hit trigger (%s → %s spawn) fires in the sim', async (text, trigger) => {
    const r = await matchRecipe(text);
    const rule = has(r, trigger, 'spawn');
    expect(rule).toBeDefined();
    const size = rule!.effect.child!.projectile.size;
    expect(size).toBeGreaterThan(r.projectile.size);
    const s = armed(r);
    let seen = 0;
    // Fire a couple of shots first so a reload is allowed.
    for (let i = 0; i < 180; i++) {
      s.step(i === 0 ? PRESS : trigger === 'onReload' && i === 30 ? RELOAD : IDLE);
      seen = Math.max(seen, big(s, size));
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('A8: a rate-10 orbit gun held for 5 s stays far under the live-shot cap', async () => {
    const base = await matchRecipe('bullets that orbit me');
    const r = normalize({ ...base, emitter: { ...base.emitter, rate: 10, magazine: 200 } });
    const s = armed(r);
    let maxLive = 0;
    let culls = 0;
    for (let i = 0; i < 300; i++) {
      const ev = s.step(i === 0 ? PRESS : HOLD);
      culls += ev.filter((e) => e.t === 'cull').length;
      maxLive = Math.max(maxLive, s.liveShots);
    }
    // About 10 shots/s × 2 s plus 10 satellites/s × 3 s.
    expect(maxLive).toBeLessThanOrEqual(60);
    expect(maxLive).toBeLessThan(LIMITS.maxLive);
    expect(culls).toBe(0);
    expect(s.shots.some((x) => !x.dead && x.recipe.projectile.flight.includes('orbiting'))).toBe(true);
  });
});

group('B: gun names', () => {
  it.each([
    ['a shotgun that fires smaller shotguns', 'Shotgun of Shotguns'],
    ['a purple gun that throws bouncing skulls', 'Skull Thrower'],
    ['freezing shotgun', 'Freezing Shotgun'],
    ['shotgun that freezes', 'Freezing Shotgun'],
    ['revolver that shoots lightning', 'Lightning Revolver'],
    ['a gun that shoots my unread emails', 'Email Shooter'],
    ['rocket launcher with homing rockets', 'Homing Rocket Launcher'],
    ['a pistol with exploding bullets', 'Exploding Pistol'],
    ['sniper that swaps places with whatever it hits', 'Swapping Sniper'],
    ['a minigun that never needs to reload', 'Bottomless Minigun'],
    ['regret', 'Regret'],
    ['a gun that shoots smaller guns that shoot even smaller guns', 'Gun of Guns'],
    ['a pistol that shoots bees', 'Bee Pistol'],
    ['rockets that explode into a cloud of bees', 'Exploding Rocket Launcher'],
    ['a monday morning', 'Monday Morning'],
  ])('%s → %s', async (text, name) => {
    const d = await matchDetailed(text);
    expect(d.recipe.look.name).toBe(name);
    expect(d.defaultName).toBe(name);
  });

  const STOP = new Set(['a', 'an', 'the', 'that', 'which', 'it', 'and', 'or', 'of', 'to', 'with', 'in', 'on', 'at', 'is', 'my',
    'off', 'for', 'but', 'when', 'if', 'its', 'they', 'them', 'i', 'me']);

  it.each(GATE_PROMPTS.map((p) => p.text))('short name for gate prompt: %s', async (text) => {
    const d = await matchDetailed(text);
    const name = d.recipe.look.name;
    const ws = name.split(' ');
    // A typo the matcher corrected ("pistola → pistol") names the gun as corrected.
    const corrected = d.readNotes.map((n) => / → ([a-z]+)$/.exec(n)?.[1]).filter((w): w is string => w !== undefined);
    expect(ws.length).toBeLessThanOrEqual(4);
    expect(Array.from(name).length).toBeLessThanOrEqual(28);
    expect(STOP.has(ws.at(-1)!.toLowerCase())).toBe(false);
    expect(ws[0]!.toLowerCase()).not.toMatch(/^(a|an|the)$/);
    // Never cut mid-word: every word is a whole word of the prompt (or its singular or plural) or a word the namer adds.
    const promptWords = [...tokenize(text), ...corrected];
    for (const w of ws) {
      const lw = w.toLowerCase();
      const whole = promptWords.some((p) => p === lw || p === `${lw}s` || p === `${lw}es` || lw === `${p}s` || p.replace(/ies$/, 'y') === lw);
      expect(whole || NAMER_WORDS.has(lw), `${w} in ${name}`).toBe(true);
    }
    expect(await matchRecipe(text)).toEqual(await matchRecipe(text));
  });

  it('the name the matcher gives is the default name, so the model\'s name still wins', async () => {
    const d = await matchDetailed('a pistol with exploding bullets');
    expect(d.defaultName).toBe(d.recipe.look.name);
  });

  it('an edit\'s name follows the edit (A4)', async () => {
    const a = await matchRecipe('freezing shotgun');
    expect((await matchRecipe('make it explode too', { previous: a })).look.name).toBe('Exploding Freezing Shotgun');
  });
});
