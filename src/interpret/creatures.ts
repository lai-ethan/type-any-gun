// A creature the gun shoots (a cat, a chicken, a dog) chases enemies ONLY when it lands and stays in the
// world: a shot that leaves a critter or a pet behind where it lands or hits. A shot that is just shaped
// like the animal, and is gone once it hits or falls, flies straight like a bullet, unless the player typed
// homing words ("homing cat bullets", "cats that chase them"). This is the one place that rule is made;
// the readback says which case a creature shot is ("lands and chases" or "flies straight"). Pure.

import { normalize, type Recipe } from '../recipe/schema';
import { GLYPHS } from './lexicon';
import { knowledgeLoaded, lookup } from './concepts/knowledge';

/** Animals the lexicon itself gives a flight to (lexicon.ts things), known without the knowledge base. */
const ANIMALS = new Set(('cat kitten kitty tiger lion chicken hen rooster duck goose turkey dog puppy pupper bird bee wasp hornet '
  + 'frog snake spider bat rat mouse hamster shark fish piranha wolf bear monkey owl eagle hawk crow pigeon parrot ant beetle '
  + 'scorpion crab lobster squid octopus snail slug worm penguin rabbit bunny fox raccoon horse cow pig goat sheep').split(' '));

/** Typed words that ask for a seeking shot. */
export const HOMING_WORDS = /\b(?:hom(?:e|es|ing|ed)|seek(?:s|ing|er|ers)?|heat[\s-]?seeking|track(?:s|ing|er|ers)?|chas(?:e|es|ing|ed|er|ers)|hunt(?:s|ing|er|ers)?|guided|lock[\s-]?on|locks?\s+on|follow(?:s|ing)?|corners?|cornering|pounce(?:s|ing)?)\b/i;

const GLYPH_NOUN = new Map<string, string>();
for (const [noun, g] of Object.entries(GLYPHS)) if (!GLYPH_NOUN.has(g)) GLYPH_NOUN.set(g, noun);

/** The creature a recipe's shot is (its thing, or the noun of its glyph), or undefined when it is not one. */
export function shotCreature(r: Recipe): string | undefined {
  const word = (r.projectile.thing ?? (r.projectile.glyph ? GLYPH_NOUN.get(r.projectile.glyph) : undefined))?.toLowerCase();
  if (!word) return undefined;
  if (ANIMALS.has(word) || ANIMALS.has(word.replace(/s$/, ''))) return word;
  if (knowledgeLoaded()) {
    const e = lookup(word, 'n')?.entry;
    if (e && (e.chain.includes('animal') || e.props.traits.includes('alive'))) return word;
  }
  return undefined;
}

/** The shot leaves a creature in the world where it lands or hits (a critter, a pet): it lands and stays. */
export function landsAndStays(r: Recipe): boolean {
  return r.rules.some((x) => (x.trigger === 'onExpire' || x.trigger === 'onHit') && (x.effect.kind === 'critter' || x.effect.kind === 'summonPet'));
}

/**
 * The creature rule: a creature shot that does not land and stay loses a homing flight nobody typed (and the
 * gun before did not have). Anything else is returned as it is.
 */
export function creatureFlight(text: string, previous: Recipe | undefined, recipe: Recipe): Recipe {
  if (!recipe.projectile.flight.includes('homing') || !shotCreature(recipe) || landsAndStays(recipe)) return recipe;
  if (HOMING_WORDS.test(text)) return recipe;
  if (previous && normalize(previous).projectile.flight.includes('homing')) return recipe;
  const flight = recipe.projectile.flight.filter((f) => f !== 'homing');
  return normalize({ ...recipe, projectile: { ...recipe.projectile, flight: flight.length > 0 ? flight : ['straight'] } });
}

/** What the readback says of a creature shot: which case it is, or undefined when the shot is no creature. */
export function creatureSaid(r: Recipe): { creature: string; said: string } | undefined {
  const creature = shotCreature(r);
  if (!creature) return undefined;
  if (landsAndStays(r)) return { creature, said: 'lands and chases' };
  return { creature, said: r.projectile.flight.includes('homing') ? 'homes in on them' : 'flies straight like a bullet' };
}
