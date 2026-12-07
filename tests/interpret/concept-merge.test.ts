// The concept merge (src/interpret/concept.ts): the matcher's explicit words and the concept
// engine's reading of what the other words mean, together, through matchDetailed.
import { describe, expect, it } from 'vitest';
import { matchDetailed, matchLexicon, matchRecipe } from '../../src/interpret/matcher';
import { interpret } from '../../src/interpret';
import { parseModel, encodeModel } from '../../src/recipe/model';
import { LIMITS, MODEL_MAX, STARTER, normalize, type Recipe } from '../../src/recipe/schema';

const kinds = (r: Recipe) => r.rules.map((x) => x.effect.kind);
const has = (r: Recipe, kind: string, trigger?: string) => r.rules.some((x) => x.effect.kind === kind && (!trigger || x.trigger === trigger));

describe("the owner's four examples, through the matcher", () => {
  it('mario bros shell launcher: a sliding shell from a launcher, named with its flavour, no guessed mechanic', async () => {
    const d = await matchDetailed('mario bros shell launcher');
    const r = d.recipe;
    expect(r.projectile.flight).toContain('sliding');
    expect(r.projectile.flight).not.toContain('accelerating'); // the matcher's guess from "mario bros" is gone
    expect(r.look.name).toMatch(/Mario/);
    expect(r.look.name).toMatch(/Shell Launcher/);
    expect(r.look.hold).toBe('launcher');
    expect(parseModel(r.projectile.model)?.shape).toBe('disc');
    expect(d.readNotes.join(' ')).toMatch(/'mario' kept for flavour only/);
    expect(d.readNotes.join(' ')).toMatch(/'shell' read as/);
  });

  // Ruling (one intrinsic effect per typed noun): poop brings its one obvious behaviour, the stink that repels
  // (it used to bring glue, a puddle and the stink at once).
  it('poop launcher: a stink that repels, and nothing more unasked; a goo blob model', async () => {
    const r = await matchRecipe('poop launcher');
    expect(has(r, 'repelAura')).toBe(true);
    expect(kinds(r).filter((k) => ['glue', 'puddle', 'repelAura'].includes(k))).toHaveLength(1);
    expect(r.emitter.kind).toBe('thrown');
    const m = parseModel(r.projectile.model)!;
    expect(m.shape).toBe('blob');
    expect(m.material).toBe('goo');
    expect(r.look).toMatchObject({ hold: 'launcher', trail: 'stink', impact: 'splat', name: 'Poop Launcher' });
  });

  it('fart spray: a short cone that leaves a flammable cloud enemies flee', async () => {
    const r = await matchRecipe('fart spray');
    expect(r.emitter.kind).toBe('spread');
    const cloud = r.rules.find((x) => x.effect.kind === 'gasCloud');
    expect(cloud?.trigger).toBe('onExpire');
    expect(cloud?.effect.count).toBe(2);
    expect(cloud?.effect.fuel).toBe(1);
    expect(r.look).toMatchObject({ hold: 'sprayer', trail: 'stink', name: 'Fart Spray' });
  });

  it('bite with my mouth: a lunging melee bite that eats, held in the teeth, nothing flies', async () => {
    const r = await matchRecipe('bite with my mouth');
    expect(r.emitter.kind).toBe('melee');
    expect(r.emitter.lunge).toBeGreaterThan(0);
    expect(has(r, 'eat', 'onHit')).toBe(true);
    expect(r.look.hold).toBe('teeth');
    expect(r.projectile.model).toBeUndefined();
    expect(r.projectile.shape).not.toBe('glyph');
  });
});

describe('attacks made with the body', () => {
  it('"kick them" is a melee kick in a boot that knocks them down; a mechanic typed with it stays', async () => {
    const r = await matchRecipe('kick them');
    expect(r.emitter.kind).toBe('melee');
    expect(has(r, 'knockDown', 'onHit')).toBe(true);
    expect(r.look.hold).toBe('boot');
    expect(kinds(await matchRecipe('kick that freezes'))).toEqual(expect.arrayContaining(['knockDown', 'freeze']));
  });

  it('a verb the matcher already reads as a mechanic stays the matcher\'s', async () => {
    expect((await matchRecipe('makes enemies dance')).look.name).toBe('Dance Gun');
    expect(kinds(await matchRecipe('shout at them'))).toContain('fear');
  });

  it('body verbs the matcher can only theme are the body\'s: spit is wet and sticky, a headbutt lunges, a lick is a melee', async () => {
    const spit = await matchRecipe('spit on them');
    expect(kinds(spit)).toContain('glue');
    expect(parseModel(spit.projectile.model)?.material).toBe('liquid');
    const head = await matchRecipe('headbutt');
    expect(head.emitter.kind).toBe('melee');
    expect(head.emitter.lunge).toBeGreaterThan(0);
    expect(kinds(head)).not.toContain('gravityFlip');
    const lick = await matchRecipe('lick them');
    expect(lick.emitter.kind).toBe('melee');
    expect(kinds(lick)).not.toContain('burn');
  });

  // Owner ruling (judge round): one typed word brings one effect: a shout scares; it does not also shove.
  it('a shout the matcher reads only as a scare is still a shout: a sound wave from the mouth that scares', async () => {
    for (const t of ['shout at them', 'scream at them', 'yell']) {
      const r = await matchRecipe(t);
      expect(r.projectile.shape, t).toBe('wave');
      expect(kinds(r), t).toEqual(['fear']);
      expect(r.look.name, t).not.toMatch(/Gun$/);
    }
    // A shout the matcher reads as more than a scare keeps the matcher's gun.
    expect((await matchRecipe('makes enemies dance')).look.name).toBe('Dance Gun');
  });
});

describe('precedence: explicit words beat inferred ones', () => {
  it('a weapon noun keeps how it fires; the payload adds what it does', async () => {
    const plain = await matchLexicon('shotgun that shoots cats');
    const r = await matchRecipe('shotgun that shoots cats');
    expect(r.emitter.kind).toBe(plain.recipe.emitter.kind);
    expect(r.emitter.count).toBe(plain.recipe.emitter.count);
    expect(r.look.name).toBe(plain.recipe.look.name);
    // Owner ruling: the payload brings its look; a cat shot that is gone once it hits flies straight (creatures.ts).
    expect(r.projectile.flight).not.toContain('homing');
    expect(parseModel(r.projectile.model)?.alive).toBe(true);
  });

  it('a mechanic word the matcher reads stays the matcher\'s, alongside the concept', async () => {
    const r = await matchRecipe('homing poop launcher');
    expect(r.projectile.flight).toContain('homing');
    expect(kinds(r)).toContain('repelAura');
    const e = await matchRecipe('poop launcher that explodes when I reload');
    expect(e.rules.some((x) => x.effect.kind === 'explode' && x.trigger === 'onReload')).toBe(true);
  });

  it('at the rule cap the concept\'s rules go first, never the typed ones', async () => {
    const text = 'poop launcher that freezes, burns, shocks, explodes, charms, heals me and pulls enemies in';
    const r = await matchRecipe(text);
    expect(r.rules.length).toBeLessThanOrEqual(LIMITS.maxRules);
    for (const k of ['freeze', 'burn', 'shock', 'explode', 'charm', 'pull']) expect(kinds(r), k).toContain(k);
  });

  it('words the matcher reads as parts or likenesses are never payloads', async () => {
    for (const t of ['no bouncing pistol', 'sniper that goes through walls', 'a sniper that fires smaller freezing snipers',
      'bullets that look like shotgun shells', 'freezing pistol', 'flamethrower', 'rocket launcher', 'mines behind me when i dash']) {
      const a = await matchLexicon(t);
      const b = await matchDetailed(t);
      // The in-hand shape (frame.ts: the weapon class, barrels, attachments) is drawn from the words, not a payload.
      const plainLook = ({ frame: _f, barrels: _b, attach: _a, object: _o, paint: _p, ...look }: typeof b.recipe.look) => look;
      expect({ ...b.recipe, look: plainLook(b.recipe.look) }, t).toEqual({ ...a.recipe, look: plainLook(a.recipe.look) });
    }
  });

  it('a hose of something wet pours a stream, not a ray; a stream of lasers stays a beam', async () => {
    for (const t of ['a hose that sprays a stream of hot sauce', 'water hose', 'garden hose of slime', 'hose']) {
      const r = await matchRecipe(t);
      expect(r.emitter.kind, t).toBe('stream');
      expect(r.look.hold, t).toBe('hose');
      expect(r.projectile.gravity, t).toBeGreaterThan(0);
      expect(r.look.name, t).not.toMatch(/Ray/);
    }
    expect(kinds(await matchRecipe('a hose that sprays a stream of hot sauce'))).toContain('burn');
    expect((await matchRecipe('a stream of lasers')).emitter.kind).toBe('beam');
    expect((await matchRecipe('death ray')).emitter.kind).toBe('beam');
  });

  it('a trap of something is set on the floor and does what the thing does: a banana peel trap slips them over', async () => {
    const r = await matchRecipe('banana peel trap');
    expect(r.emitter.trap, 'a laid trap (B8)').toBe(1);
    expect(r.projectile.flight).toContain('sticky');
    expect(r.projectile.flight).not.toContain('sliding');
    expect(kinds(r)).toContain('knockDown');
    expect(kinds(r)).not.toContain('freeze');
    expect(r.look.name).toMatch(/Trap/);
    expect(parseModel(r.projectile.model)).not.toBeNull();
    const g = await matchRecipe('a trap made of glue');
    expect(g.projectile.flight).toContain('sticky');
    expect(kinds(g)).toContain('glue');
    // "trap" alone is still the matcher's snare.
    expect(kinds(await matchRecipe('pistol that traps enemies'))).toContain('freeze');
  });

  it('a typed name wins over the concept\'s', async () => {
    const r = await matchRecipe('poop launcher called the stinker');
    expect(r.look.name).toBe('The Stinker');
    expect(kinds(r)).toContain('repelAura');
  });

  it('a "new:" prefix is only the kind of request', async () => {
    for (const t of ['poop launcher', 'mario bros shell launcher', 'fart spray', 'bite with my mouth']) {
      expect((await matchDetailed(`new: ${t}`)).recipe, t).toEqual((await matchDetailed(t)).recipe);
    }
  });

  it('names, notes, look and parts are deterministic', async () => {
    const a = await matchDetailed('a cat');
    const b = await matchDetailed('a cat');
    expect(a).toEqual(b);
  });
});

describe('edits go through the concept engine too', () => {
  it('"now it\'s a cat" gives the gun a cat: its model and what a cat does, keeping how it fires', async () => {
    const pistol = await matchRecipe('pistol');
    const r = await matchRecipe("now it's a cat", { previous: pistol });
    // Owner ruling (judge round): "it's a X now" on a plain gun is a fresh X; the pistol's class and name go.
    const cat = await matchRecipe('cat');
    expect(r.emitter.kind).toBe(cat.emitter.kind);
    expect(parseModel(r.projectile.model)?.shape).toBe('creature');
    // Owner ruling: a cat shot that does not land and stay flies straight (creatures.ts), no unasked homing.
    expect(r.projectile.flight).not.toContain('homing');
    // The name is the fresh cat gun's; no pistol words.
    expect(r.look.name).toBe(cat.look.name);
    expect(r.look.name).not.toMatch(/pistol/i);
  });

  it('"make it sticky" glues', async () => {
    const pistol = await matchRecipe('pistol');
    const r = await matchRecipe('make it sticky', { previous: pistol });
    expect(kinds(r)).toContain('glue');
  });

  it('"make it poop" on a shotgun keeps the spread and adds the poop', async () => {
    const shotgun = await matchRecipe('shotgun');
    const r = await matchRecipe('make it shoot poop', { previous: shotgun });
    expect(r.emitter.kind).toBe('spread');
    expect(kinds(r)).toEqual(expect.arrayContaining(['repelAura']));
  });
});

describe('interpret: the game\'s entry', () => {
  it('reads the four examples at full coverage (no model needed) with the concept\'s notes', async () => {
    for (const t of ['mario bros shell launcher', 'poop launcher', 'fart spray', 'bite with my mouth']) {
      const res = await interpret(t, undefined, {});
      expect(res.coverage, t).toBeGreaterThanOrEqual(0.8);
      expect(res.readNotes.some((n) => /read as|→/.test(n)), t).toBe(true);
    }
  });
});

describe('model descriptors (recipe/model.ts)', () => {
  it('round-trips, stays short and legal, and old recipes load unchanged', () => {
    const s = encodeModel({ shape: 'creature', material: 'crystal', surface: 'slippery', alive: true, colours: ['#AABBCC', '#001122'] });
    expect(s.length).toBeLessThanOrEqual(MODEL_MAX);
    expect(parseModel(s)).toEqual({ shape: 'creature', material: 'crystal', surface: 'slippery', alive: true, colours: ['#aabbcc', '#001122'] });
    expect(normalize({ ...STARTER, projectile: { ...STARTER.projectile, model: s } }).projectile.model).toBe(s);
    expect(normalize(STARTER).projectile.model).toBeUndefined();
    expect(normalize({ ...STARTER, projectile: { ...STARTER.projectile, model: 'DROP TABLE; <script>' } }).projectile.model).toBeUndefined();
    expect(parseModel('concept:shell')).toBeNull();
    expect(encodeModel({ shape: 'teapot', material: 'cheese' })).toBe('ball.stone.-.-.8a8378.5e584f');
  });
});

describe('src/interpret/matcher.ts', () => {
  it('loads the concept engine lazily (its word data is its own chunk)', async () => {
    const fsModule = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (p: URL, enc: 'utf8') => string };
    const src = readFileSync(new URL('../../src/interpret/matcher.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/^import[^;]*from '\.\/concepts?(\/[^']*)?';/m);
    expect(src).toMatch(/import\('\.\/concept'\)/);
    const idx = readFileSync(new URL('../../src/interpret/index.ts', import.meta.url), 'utf8');
    expect(idx).not.toMatch(/from '\.\/concepts?'/);
  });
});
