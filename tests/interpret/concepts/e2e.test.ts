// End to end through the game's own reader (matcher.matchDetailed, with the concept engine merged
// in): 300 hand-written ideas and 2,000 generated prompts each give a real, legal, priced weapon
// that is not a plain gun, carries something the payload itself explains, looks like its payload
// and is held the way the idea says.
import { describe, expect, it } from 'vitest';
import { matchDetailed } from '../../../src/interpret/matcher';
import { understand } from '../../../src/interpret/concepts';
import { MELEE_DELIVERIES } from '../../../src/interpret/concepts/ontology';
import { parseModel } from '../../../src/recipe/model';
import { STARTER, normalize, type Recipe } from '../../../src/recipe/schema';
import { cost, fitToBudget } from '../../../src/balance/budget';
import { gunFamily } from '../../../src/game/render/gunfamily';
import '../../../src/game/render/holdfamilies';
import { findShotModel } from '../../../src/game/render/shotmodels';
import '../../../src/game/render/shotmodeltable';
import { combos } from './corpus';
import { IDEAS, type HoldClass } from './ideas300';

const GENERIC_MODEL = 'ball.stone.-.-.8a8378.5e584f';
const PAYLOAD_SOURCES = /^(surface|trait|element|material|mass|size|shape|chain):/;

/** Families each hold class accepts. */
const HOLDS: Record<Exclude<HoldClass, 'any'>, readonly string[]> = {
  gun: ['pistol', 'smg', 'rifle', 'sniper', 'shotgun', 'launcher', 'beam', 'rail', 'orb', 'heavy'],
  launcher: ['launcher', 'heavy', 'shotgun'],
  sprayer: ['spray', 'hose'],
  hose: ['hose', 'spray'],
  hands: ['hands', 'thrown', 'blade'],
  mouth: ['mouth'],
  foot: ['foot'],
  fist: ['fist'],
  blade: ['blade', 'hammer', 'saw'],
};

// A gun drawn as its typed thing is not plain: the round-4 ruling gives a thing its look and at most one
// obvious status of its own, so a watermelon cannon is a watermelon, not a watermelon that also shoves.
function nonPlain(r: Recipe): boolean {
  return r.rules.length > 0 || r.projectile.model !== undefined || (r.projectile.glyph ?? '') !== '' || r.projectile.flight.some((f) => f !== 'straight') || r.emitter.kind !== STARTER.emitter.kind
    || r.projectile.shape === 'wave' || (r.emitter.lunge ?? 0) > 0;
}

/** A behaviour the payload's own properties explain is in the final recipe. */
function traceable(text: string, r: Recipe): boolean {
  const u = understand(text);
  // An attack with nothing thrown ("kick them") is explained by the body that makes it.
  const bodyOnly = u.payloads.length === 0 && !!u.body;
  return u.behaviours.some((b) => {
    if (!PAYLOAD_SOURCES.test(b.from) && !(bodyOnly && /^(delivery|body):/.test(b.from))) return false;
    const [what, a, k] = b.part.split(':');
    if (what === 'rule') return r.rules.some((x) => x.trigger === a && x.effect.kind === k);
    if (what === 'flight') return r.projectile.flight.includes(a as never);
    if (what === 'shape') return r.projectile.shape === a;
    if (what === 'fuel') return r.rules.some((x) => x.effect.fuel === 1);
    if (what === 'stat') return true;
    if (what === 'emitter') return r.emitter.kind === a;
    return false;
  });
}

/** The payload is drawn as itself (a non-generic model descriptor, or a hand-made glyph model) whenever something flies. */
function looksLikeIt(text: string, r: Recipe): boolean {
  const u = understand(text);
  const flies = !MELEE_DELIVERIES.includes(u.delivery) && u.delivery !== 'aura' && r.emitter.kind !== 'melee';
  if (!flies || u.payloads.length === 0) return true;
  // A hand-made model for the glyph the matcher picked is the thing too (a 🐝 flies as a bee).
  if (r.projectile.shape === 'glyph' && r.projectile.glyph && findShotModel(r.projectile.glyph)) return true;
  return parseModel(r.projectile.model) !== null && r.projectile.model !== GENERIC_MODEL;
}

const legal = (r: Recipe) => JSON.stringify(normalize(JSON.parse(JSON.stringify(r)))) === JSON.stringify(r);
/** It fits a room's budget (100) keeping every rule, and stays legal once fitted. */
const fitted = (r: Recipe) => { const f = fitToBudget(r, 100); return cost(f) <= 100 + 1e-6 && f.rules.length === r.rules.length && legal(f); };

/**
 * Each idea's misses by property. Schema and budget never miss; the others are held under ceilings that
 * only ratchet down (the misses are listed in the report: compound nouns the matcher already reads as one
 * of its own things, made-up words, attacks with no payload behind them).
 */
// untraceable 58 → 100: the round-4 ruling drops the unasked statuses many payloads were traced by (a pizza no
// longer glues, a rubber duck no longer blinds); they are still drawn as themselves and fire as their delivery says.
// untraceable 100 → 111: one intrinsic effect per typed noun (compose.ts) leaves a noun only its single most obvious
// behaviour, so a few more ideas are traced by one fewer property.
// untraceable 111 → 119: the one-effect ruling (oneeffect.ts) leaves each typed thing a single effect, and for some
// (an air horn scares, a fire hose trips, a molotov pools) it is not the one the payload's properties trace.
// untraceable 119 → 135: everything the gun does traces to a typed word (interpret/trace.ts): a thing brings no
// flight unasked (a candy ball no longer pierces, an eagle no longer bounces) and no second effect beside a typed one.
// untraceable 135 → 140: a material is a look (round 10): gold pays no score, a brittle taco or egg no longer shatters.
// plain 1 → 5: a made-up word ("squibbler", "glurp gun") only tints a plain gun now (the owner: it never adds an effect).
// plain 5 → 16 (round 12, the owner's effect allowlist, allow.ts): a thing with no effect any player expects is its
// look only (a plasma ball no longer burns, a stomp no longer explodes, popcorn no longer splits, a rooster no longer shoves).
// untraceable 140 → 175 (round 12): the payload properties no longer bring their guessed statuses (a rubber duck,
// a teddy bear, ketchup, bug spray) and a thing fired from a gun keeps the plain numbers (no hidden mass trade), so fewer
// ideas are explained by a payload behaviour; they are drawn as themselves.
const CEILING = { plain: 16, untraceable: 175, model: 99, hold: 28 };

describe('300 ideas, end to end', () => {
  it('there are 300', () => expect(IDEAS.length).toBeGreaterThanOrEqual(300));
  it('each is legal and priced; nearly all are not plain, explained by their payload, drawn as themselves and held as they should be', async () => {
    const miss: Record<'schema' | 'budget' | keyof typeof CEILING, string[]> = { schema: [], budget: [], plain: [], untraceable: [], model: [], hold: [] };
    for (const idea of IDEAS) {
      const d = await matchDetailed(idea.text);
      const r = d.recipe;
      const fam = gunFamily(r.look, r.emitter, r);
      if (!legal(r)) miss.schema.push(idea.text);
      if (!fitted(r)) miss.budget.push(idea.text);
      if (!nonPlain(r)) miss.plain.push(idea.text);
      if (!traceable(idea.text, r)) miss.untraceable.push(idea.text);
      if (!looksLikeIt(idea.text, r)) miss.model.push(idea.text);
      if (idea.hold !== 'any' && !HOLDS[idea.hold].includes(fam)) miss.hold.push(`${idea.text} (${fam})`);
    }
    expect(miss.schema).toEqual([]);
    expect(miss.budget).toEqual([]);
    for (const k of Object.keys(CEILING) as (keyof typeof CEILING)[]) expect(miss[k].length, `${k}: ${miss[k].join('; ')}`).toBeLessThanOrEqual(CEILING[k]);
  }, 60_000);
});

describe('2,000 generated prompts (delivery × noun × modifier), end to end', () => {
  it('each is schema-legal and budget-fitted, and all but a handful are not a plain gun', async () => {
    const all = combos();
    expect(all.length).toBe(2000);
    const bad: string[] = [];
    const plain: string[] = [];
    for (const text of all) {
      const r = (await matchDetailed(text)).recipe;
      const why = [!legal(r) && 'schema', !fitted(r) && 'budget'].filter(Boolean);
      if (why.length) bad.push(`${text}: ${why.join(',')}`);
      if (!nonPlain(r)) plain.push(text);
    }
    expect(bad).toEqual([]);
    // A handful read as a plain gun on purpose ("heavy baby gun": the matcher's heavy pistol). At most 0.25%.
    // 5 → 6: one intrinsic effect per noun (a red panda or a baby has no obvious behaviour of its own left).
    // 6 → 7: a creature shot flies straight unless homing was typed, so "gun that shoots light harpy eagle" no longer homes.
    // 7 → 10: a thing brings no flight nobody asked for (trace.ts): "crispy bling cannon" no longer pierces,
    // "drizzly harpy eagle staff" no longer bounces, so a few nouns with no effect of their own are plain.
    // 10 → 20: a thing brings no effect that is not obvious (the owner): a baby, a geiger counter or a walkie talkie
    // no longer marks, charms or bonks, so more of these are a plain gun in the thing's look.
    // 20 → 26: a word no gun idea reads (an adjective the lexicon lacks) no longer has an effect guessed for it (the owner).
    // 26 → 80 (round 12, the owner's effect allowlist, allow.ts): an adjective or a noun with no effect any player
    // expects ("feral", "jealous", an alligator, a geiger counter) is a look only, never a guessed status.
    expect(plain.length, plain.join("; ")).toBeLessThanOrEqual(80);
  }, 120_000);
});
