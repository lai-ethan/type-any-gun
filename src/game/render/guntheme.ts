// Theming the gun in view from what was typed: the family's parts (gunparts.ts,
// holdfamilies.ts) are the skeleton, the payload's descriptor (recipe/model.ts,
// payloadmodel.ts) is the skin. For every recipe:
//   (a) the family is recoloured from the descriptor's colours and finish (a toaster
//       is brushed steel, a baguette crusty and matte, a shark grey-blue and wet) and
//       re-proportioned by its shape class (a box gets boxy, a stick gets long);
//   (b) 1 to 3 signature parts are attached from its shape class and traits (and the
//       name's words): a fin and jaw, ears, eyes, toaster slots that pop, leaves,
//       drips, spikes, a glow core, fur tufts, bubbles, wings, stripes, horns...;
//   (c) the loaded payload is shown at the muzzle (or in the hand) where the family
//       allows, and a live payload crawls over the body.
// Recipes with no descriptor get one derived from their look colours, emitter and
// top rule (derivedDesc), so a plain pistol fires a deliberate slug, a shotgun
// pellets, a rail gun a bolt. All of it is deterministic from the recipe (seeded
// from its name and model) and pure: no three.js.

import type { Emitter, Look, Recipe } from '../../recipe/schema';
import { parseModel } from '../../recipe/model';
import type { GunLayout, PartPaint, PartRole, PartShape, PartSpec } from './gunparts';
import { isHeldThing, playerTyped, type GunFamily } from './gunfamily';
import { typedObject } from './objectmodels';
import { MATERIAL_BASE, type PayloadDesc, type PayloadMaterial, type PayloadShape, payloadColours } from './payloadmodel';

export type SigPart = 'eyes' | 'fin' | 'jaw' | 'ears' | 'slots' | 'leaves' | 'drips' | 'spikes' | 'glow' | 'tufts' | 'bubbles' | 'wings'
  | 'stripes' | 'horns' | 'tail' | 'crystals' | 'rivets' | 'scoring' | 'smear' | 'flames' | 'tentacles' | 'toppings' | 'vents' | 'tab';
export const SIG_PARTS: readonly SigPart[] = ['eyes', 'fin', 'jaw', 'ears', 'slots', 'leaves', 'drips', 'spikes', 'glow', 'tufts', 'bubbles', 'wings',
  'stripes', 'horns', 'tail', 'crystals', 'rivets', 'scoring', 'smear', 'flames', 'tentacles', 'toppings', 'vents', 'tab'];

/** How the gun's paint takes light (GunView turns these into roughness / metalness / emissive). */
export type Finish = 'metal' | 'matte' | 'gloss' | 'wet' | 'glass' | 'glow' | 'fuzzy';

export interface GunTheme {
  /** What the payload is (the recipe's descriptor, or one derived from its look and mechanics). */
  desc: PayloadDesc;
  /** True when the recipe carried no descriptor (a plain gun): recoloured only, kept gun-shaped. */
  derived: boolean;
  seed: number;
  /** Main, accent, detail ('#rrggbb'). */
  colours: [string, string, string];
  finish: Finish;
  /** Stretch about the grip (x, y, z). */
  stretch: [number, number, number];
  /** The signature parts, in order (1 to 3, none for a derived theme of a plain gun). */
  parts: SigPart[];
  /**
   * A typed thing (objectmodels.ts): `body` when it is the gun itself (a stapler, a trombone, a lava lamp, a cactus),
   * else what the gun shoots (an anvil, a sock), sitting on top of a plain gun like a hopper.
   */
  object?: string;
  objectBody?: boolean;
  /** The player named the weapon (Look.frame) or typed its colour (Look.paint): its silhouette stays, never shelled, stretched or dressed. */
  named?: boolean;
  /** It shoots a typed thing (a glyph or a named thing): one of them rides big on a gun that would not show it. */
  rider?: boolean;
}

export type ThemeInput = { look: Pick<Look, 'name' | 'primary' | 'secondary'> & Partial<Look>; emitter: Pick<Emitter, 'kind' | 'rate'> & Partial<Emitter> }
  & Partial<Pick<Recipe, 'projectile' | 'rules'>> & {
    /** What the player typed for this gun (the first prompt and each change): the noun the recipe's name may have lost ("owl" reads as a "Homing Gun"). */
    typed?: string;
  };

export { setPlayerTyped } from './gunfamily';
/** The words typed for a recipe: its own, else the player's when it is the player's gun. */
export function typedOf(r: ThemeInput): string | undefined {
  return r.typed ?? playerTyped(r.look.name);
}

/** The words a theme reads: the recipe's name and what was typed. */
function words(r: ThemeInput): string {
  return `${r.look.name ?? ''} ${r.typed ?? ''}`;
}

/** True when the typed words name a thing, not a weapon ("owl", "tennis ball"; not "ice shotgun"). */
function typedThing(r: ThemeInput): boolean {
  const t = (r.typed ?? '').trim();
  return /\p{L}{2}/u.test(t) && !PLAIN_GUN.test(t) && !WEAPON_WORD.test(t);
}

// ------------------------------------------------------------------ helpers

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function rng(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (c: string | undefined, fb: string): string => (c && HEX.test(c) ? c.toLowerCase() : fb);

/** A colour turned up to ±30° round the hue wheel and lightened or darkened a little, by a hash. */
export function shade(c: string, h: number): string {
  const n = parseInt(c.slice(1), 16);
  let r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let hue = 0;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + ((h & 63) / 63 - 0.5) * 60 + 360) % 360;
  const L = Math.min(0.85, Math.max(0.15, l + (((h >>> 6) & 15) / 15 - 0.5) * 0.16));
  const C = (1 - Math.abs(2 * L - 1)) * sat, X = C * (1 - Math.abs(((hue / 60) % 2) - 1)), m = L - C / 2;
  const k = Math.floor(hue / 60);
  [r, g, b] = k === 0 ? [C, X, 0] : k === 1 ? [X, C, 0] : k === 2 ? [0, C, X] : k === 3 ? [0, X, C] : k === 4 ? [X, 0, C] : [C, 0, X];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** True for a glyph that is a lone letter or digit (the matcher's last resort): never drawn as itself. */
export function letterGlyph(g: string | undefined): boolean {
  return !!g && /^[\p{L}\p{N}]{1,2}$/u.test(g);
}

// ------------------------------------------------------------------ descriptors

/** Nouns the matcher often reads without a descriptor, and what they are made of (a fallback only). */
const NOUN_HINTS: readonly (readonly [RegExp, Omit<PayloadDesc, 'seed'>])[] = [
  [/\b(poop|poo|turd|dung|manure|crap)\b/i, { shape: 'blob', material: 'dirt', surface: 'sticky', colours: ['#7a4a1e', '#5a3412', '#b07a3c'] }],
  [/\b(vomit|puke|barf|spew)\b/i, { shape: 'drop', material: 'goo', surface: 'sticky', colours: ['#c8c040', '#90a030', '#f0e080'] }],
  [/\b(snot|booger|sneeze|mucus|phlegm)\b/i, { shape: 'drop', material: 'goo', surface: 'sticky', colours: ['#a8d840', '#70a020', '#e0ff90'] }],
  [/\b(hair ?dryer|blow ?dryer|fan|leaf ?blower)\b/i, { shape: 'cloud', material: 'gas', colours: ['#ffb070', '#ff7040', '#fff0d0'] }],
  [/\b(stapler|staples?|nail ?gun|nails?)\b/i, { shape: 'stick', material: 'metal', colours: ['#c0c8d0', '#d03030', '#ffffff'] }],
  [/\b(soda|cola|pop can|soda can|can)\b/i, { shape: 'drop', material: 'liquid', colours: ['#d02030', '#f4f4f4', '#ffd0d0'] }],
  [/\b(hot ?dogs?|sausages?|frankfurters?)\b/i, { shape: 'stick', material: 'food', surface: 'soft', colours: ['#c0502a', '#e8b860', '#f0d020'] }],
  [/\b(cactus|cacti)\b/i, { shape: 'stick', material: 'plant', surface: 'spiky', colours: ['#3a9a3a', '#f0e0a0', '#ff70a0'] }],
  [/\b(rubber ?duck|duck|ducky|duckling)\b/i, { shape: 'creature', material: 'rubber', surface: 'bouncy', alive: true, colours: ['#ffd820', '#ff8a10', '#ffffff'] }],
  [/\b(anvil)\b/i, { shape: 'slab', material: 'metal', surface: 'hard', colours: ['#404048', '#2a2a2f', '#9aa4b2'] }],
  [/\b(sock|socks)\b/i, { shape: 'stick', material: 'cloth', surface: 'soft', colours: ['#f0f0f0', '#d03040', '#3060d0'] }],
  [/\b(glue|slime|goo|ooze)\b/i, { shape: 'blob', material: 'goo', surface: 'sticky', colours: ['#6ad83a', '#3a9a20', '#d8ff9a'] }],
  [/\b(lava|magma)\b/i, { shape: 'blob', material: 'fire', colours: ['#ff5a1a', '#ffd23a', '#7a1a0a'] }],
  [/\b(bubbles?|soap)\b/i, { shape: 'ball', material: 'glass', colours: ['#c0f0ff', '#ff90e0', '#ffffff'] }],
  [/\b(fart|farts|stink|gas)\b/i, { shape: 'cloud', material: 'gas', colours: ['#b8d860', '#8aa040', '#eaffb0'] }],
  [/\b(spit|saliva|drool)\b/i, { shape: 'drop', material: 'liquid', colours: ['#d8f0ff', '#a0d0f0', '#ffffff'] }],
  [/\b(sand|dirt|mud)\b/i, { shape: 'blob', material: 'dirt', colours: ['#7a5432', '#4a3020', '#a8845a'] }],
  [/\b(coin|coins|money|cash)\b/i, { shape: 'disc', material: 'metal', colours: ['#ffd040', '#c09020', '#fff0a0'] }],
  [/\b(trap|snare|bear ?trap)\b/i, { shape: 'ring', material: 'metal', surface: 'sharp', colours: ['#8a9098', '#5a6068', '#e0e4e8'] }],
];

/**
 * Kinds of thing, for nouns no hint names: what the kind is made of and its shape. Their
 * colours come from the look (so two birds still differ), the shape and stuff from the kind.
 */
const KIND_HINTS: readonly (readonly [RegExp, Omit<PayloadDesc, 'seed' | 'colours'>])[] = [
  [/\b(birds?|owls?|eagles?|parrots?|pigeons?|crows?|ravens?|hawks?|penguins?|geese|goose|chickens?|hens?|bats?|butterfl(y|ies)|moths?|flamingos?)\b/i, { shape: 'creature', material: 'flesh', surface: 'fluffy', alive: true }],
  [/\b(wasps?|hornets?|mosquito(e?s)?|ants?|flies|fly|beetles?|ladybugs?|spiders?|scorpions?|crickets?|locusts?|termites?)\b/i, { shape: 'creature', material: 'bone', surface: 'hard', alive: true }],
  [/\b(worms?|slugs?|snails?|leech(es)?|maggots?|caterpillars?)\b/i, { shape: 'creature', material: 'goo', surface: 'slippery', alive: true }],
  [/\b(fish|sharks?|piranhas?|whales?|dolphins?|goldfish|octop(us|i)|squid|jellyfish|crabs?|lobsters?|starfish|eels?)\b/i, { shape: 'creature', material: 'flesh', surface: 'slippery', alive: true }],
  [/\b(cats?|kittens?|(?<!hot )dogs?|pupp(y|ies)|wol(f|ves)|fox(es)?|bears?|pandas?|lions?|tigers?|rabbits?|hamsters?|mice|mouse|rats?|monkeys?|gorillas?|elephants?|giraffes?|cows?|pigs?|horses?|goats?|sheep|teddy)\b/i, { shape: 'creature', material: 'flesh', surface: 'fluffy', alive: true }],
  [/\b(snakes?|lizards?|turtles?|frogs?|toads?|crocodiles?|alligators?|dragons?|dinosaurs?)\b/i, { shape: 'creature', material: 'flesh', surface: 'rough', alive: true }],
  [/\b(ghosts?|spirits?|phantoms?)\b/i, { shape: 'cloud', material: 'smoke', alive: true }],
  [/\b(zombies?|vampires?|aliens?|robots?|ninjas?|pirates?|wizards?|unicorns?|goblins?|monsters?)\b/i, { shape: 'creature', material: 'plastic', alive: true }],
  [/\b(balls?|marbles?|pebbles?|beads?|pearls?|bowling)\b/i, { shape: 'ball', material: 'rubber', surface: 'bouncy' }],
  [/\b(frisbees?|plates?|discs?|disks?|pucks?|records?|cds?|pizzas?|pancakes?|cookies?|lids?)\b/i, { shape: 'disc', material: 'plastic' }],
  [/\b(rings?|tires?|donuts?|doughnuts?|bagels?|hoops?|yo-?yos?|necklaces?|bracelets?)\b/i, { shape: 'ring', material: 'rubber' }],
  [/\b(nails?|bolts?|screws?|forks?|spoons?|keys?|pencils?|pens?|needles?|darts?|chopsticks?|wrench(es)?|screwdrivers?|chains?|paperclips?|rulers?|toothbrush(es)?|candles?|carrots?|hot ?dogs?|sausages?|bananas?|corn)\b/i, { shape: 'stick', material: 'metal' }],
  [/\b(knives|knife|scissors|blades?|razors?|swords?|saws?)\b/i, { shape: 'blade', material: 'metal', surface: 'sharp' }],
  [/\b(dice|die|cubes?|crates?|box(es)?|bricks?|books?|envelopes?|phones?|calculators?|keyboards?|televisions?|tvs?|microwaves?|fridges?|blenders?|toasters?|wallets?|gold ?bars?|batter(y|ies)|magnets?|stamps?|erasers?|sponges?|soaps?|cheese|sushi|chairs?|tables?|mailbox(es)?|trash ?cans?|bins?|barrels?|buckets?|cups?|teapots?|backpacks?|pillows?|blankets?|towels?|drums?|guitars?|trumpets?|bells?|lamps?|lightbulbs?|skateboards?|bicycles?|chess)\b/i, { shape: 'box', material: 'plastic', surface: 'hard' }],
  [/\b(rocks?|stones?|boulders?|bricks?|concrete)\b/i, { shape: 'blob', material: 'stone', surface: 'rough' }],
  [/\b(diamonds?|crystals?|gems?|jewels?|shards?|glass|icicles?|snowflakes?)\b/i, { shape: 'shard', material: 'crystal', surface: 'sharp' }],
  [/\b(apples?|oranges?|lemons?|limes?|cherr(y|ies)|grapes?|melons?|watermelons?|coconuts?|peach(es)?|plums?|berr(y|ies)|tomato(es)?|potato(es)?|eggs?|onions?|pineapples?|cabbages?|broccoli)\b/i, { shape: 'ball', material: 'food', surface: 'soft' }],
  [/\b(burgers?|tacos?|cupcakes?|cakes?|pies?|bread|croissants?|pretzels?|muffins?|sandwich(es)?|burritos?|candy|candies|chocolate)\b/i, { shape: 'blob', material: 'food', surface: 'soft' }],
  [/\b(clouds?|tornado(es)?|storms?|smoke|steam|fog|mist)\b/i, { shape: 'cloud', material: 'gas' }],
  [/\b(shoes?|boots?|hats?|gloves?|scarf|scarves|umbrellas?|kites?|glasses|towels?|flags?)\b/i, { shape: 'slab', material: 'cloth', surface: 'soft' }],
  [/\b(hammers?|wrench(es)?|anvils?|tools?|pans?|frying ?pans?|cones?|traffic ?cones?|hydrants?|fire ?hydrants?)\b/i, { shape: 'cone', material: 'metal', surface: 'hard' }],
];

/** The noun hint for a recipe's name or typed words, if one fits. */
function nounHint(r: ThemeInput): Omit<PayloadDesc, 'seed'> | null {
  const w = words(r);
  for (const [re, d] of NOUN_HINTS) if (re.test(w)) return d;
  // A kind of thing: only for what was typed, coloured by the look.
  const t = r.typed ?? '';
  if (t) {
    // Its own shade of the look's colours, from the words, so two things the matcher reads alike still differ.
    const h = hashStr(t.toLowerCase());
    for (const [re, d] of KIND_HINTS) if (re.test(t)) {
      return { ...d, colours: [shade(hex(r.look.primary, '#c060ff'), h), shade(hex(r.look.secondary, '#40e0a0'), h >>> 11)] };
    }
  }
  return null;
}

/** Effects whose element sets a derived payload's material (the first rule that has one wins). */
const RULE_MATERIAL: Partial<Record<string, PayloadMaterial>> = {
  burn: 'fire', freeze: 'ice', shock: 'energy', poison: 'goo', gasCloud: 'gas', puddle: 'liquid', glue: 'goo', heal: 'light',
  charm: 'plastic', leech: 'flesh', slowTime: 'crystal', pull: 'shadow', blind: 'smoke', shatter: 'glass',
};

/**
 * A descriptor for a recipe that carries none: a noun hint from its name when one fits,
 * else from what it does: a fast gun fires a tracer bolt, a shotgun pellets, a rail or
 * charge gun a glowing shard, a stream drops, a thrown gun a stone, an explosive a shell;
 * coloured by its look and made of its element when a rule has one.
 */
export function derivedDesc(r: ThemeInput): PayloadDesc {
  const seed = hashStr(`${r.look.name}|${r.typed ?? ''}|${r.look.primary}|${r.look.secondary}|${r.emitter.kind}`);
  const hint = nounHint(r);
  if (hint) return { ...hint, seed };
  let element: PayloadMaterial | undefined;
  let explodes = false;
  for (const rule of r.rules ?? []) {
    if (rule.effect.kind === 'explode') explodes = true;
    element ??= RULE_MATERIAL[rule.effect.kind];
  }
  const e = r.emitter;
  let shape: PayloadShape;
  let material: PayloadMaterial;
  if (e.kind === 'stream') { shape = 'drop'; material = element ?? 'liquid'; }
  else if (e.kind === 'beam' || e.kind === 'charge') { shape = 'shard'; material = element ?? 'energy'; }
  else if (explodes) { shape = 'cone'; material = element ?? 'metal'; }
  else if (e.kind === 'spread') { shape = 'ball'; material = element ?? 'metal'; }
  else if (e.kind === 'thrown') { shape = 'ball'; material = element ?? 'stone'; }
  else if (e.kind === 'melee') { shape = 'blade'; material = element ?? 'metal'; }
  else if (e.rate >= 8) { shape = 'stick'; material = element ?? 'energy'; }
  else { shape = 'cone'; material = element ?? 'metal'; }
  return { shape, material, colours: [hex(r.look.secondary, '#ffb040'), hex(r.look.primary, '#c0c0c0')], seed };
}

/** The recipe's descriptor (projectile.model) as a PayloadDesc, or null when it has none. */
export function recipeDesc(r: ThemeInput): PayloadDesc | null {
  const spec = parseModel(r.projectile?.model);
  if (!spec) return null;
  return {
    shape: spec.shape, material: spec.material, ...(spec.surface ? { surface: spec.surface } : {}), alive: spec.alive,
    colours: [...spec.colours], seed: hashStr(r.projectile!.model!),
  };
}

/** True when the recipe names a weapon only (a pistol, a shotgun): its theme stays a light recolour. */
const PLAIN_GUN = /^(the )?(starter )?(pistol|revolver|handgun|shotgun|rifle|smg|uzi|sniper( rifle)?|carbine|railgun|rail gun|laser|blaster|minigun|machine ?gun|rocket launcher|launcher|grenade launcher|bazooka|cannon|crossbow|bow|flamethrower|ray gun|plasma rifle|assault rifle|gun)$/i;

// ------------------------------------------------------------------ traits

/** Weapon words in a name (unanchored): such a gun stays gun-shaped when it has no descriptor. */
const WEAPON_WORD = /\b(pistol|revolver|handgun|shotgun|rifle|smg|uzi|sniper|carbine|rail ?gun|laser|blaster|minigun|gatling|machine ?gun|launcher|bazooka|cannon|crossbow|bow|flamethrower|ray ?gun|musket|magnum|derringer|mortar|gun|sword|blade|knife|axe|hammer|spear|staff|wand)\b/i;

const INVENT_SHAPES: readonly PayloadShape[] = ['blob', 'creature', 'shard', 'ball', 'cone', 'drop', 'box', 'stick', 'disc', 'ring', 'cloud'];
const INVENT_MATERIALS: readonly PayloadMaterial[] = ['goo', 'crystal', 'flesh', 'energy', 'plant', 'metal', 'plastic', 'rubber', 'stone', 'ice', 'shadow'];

/** A descriptor invented from a name nothing else reads (a made-up word): its shape, material and life from the name's hash, its colours from the look. */
export function inventedDesc(r: ThemeInput): PayloadDesc {
  const seed = hashStr(`invent|${(typedThing(r) ? r.typed! : r.look.name ?? '').toLowerCase().trim()}`);
  const rand = rng(seed);
  const shape = INVENT_SHAPES[Math.floor(rand() * INVENT_SHAPES.length)]!;
  const material = INVENT_MATERIALS[Math.floor(rand() * INVENT_MATERIALS.length)]!;
  return { shape, material, alive: shape === 'creature' || rand() < 0.4, colours: [hex(r.look.primary, '#c060ff'), hex(r.look.secondary, '#40e0a0')], seed };
}

/** Name words that ask for a signature part (checked before the descriptor's own). */
const WORD_PARTS: readonly (readonly [RegExp, SigPart[]])[] = [
  [/\b(shark|sharks|dolphin|orca|whale|fish|tuna|piranha|salmon|swordfish|megalodon)\b/i, ['fin', 'jaw', 'eyes']],
  [/\b(bees?|wasps?|hornets?|hive|bumble ?bee|honey)\b/i, ['stripes', 'wings', 'eyes']],
  [/\b(birds?|duck|ducks|chicken|chickens|eagle|parrot|pigeon|crow|owl|penguin|goose|geese|bat|bats|butterfly|moth|fly|flies|dragonfly)\b/i, ['wings', 'eyes']],
  [/\b(cats?|kitten|(?<!hot )dogs?|puppy|fox|wolf|wolves|bear|bears|rabbit|bunny|bunnies|mouse|mice|rat|rats|hamster|panda|tiger|lion|koala|raccoon)\b/i, ['ears', 'eyes', 'tail']],
  [/\b(frogs?|toad|toads|lizard|gecko|snake|snakes|turtle)\b/i, ['eyes', 'tail']],
  [/\b(squid|octopus|octopi|jelly ?fish|kraken|tentacles?)\b/i, ['tentacles', 'eyes']],
  [/\b(dragon|dragons|demon|devil|goat|bull|ram|unicorn|dinosaur|t-?rex)\b/i, ['horns', 'eyes', 'wings']],
  [/\b(toaster|toast)\b/i, ['slots', 'vents']],
  [/\b(bread|baguette|loaf|toast|croissant|bun|bagel|pretzel)\b/i, ['scoring']],
  [/\b(pizza|pie|cake|cookie|donut|doughnut|burger)\b/i, ['toppings']],
  [/\b(cactus|cacti|porcupine|hedgehog|urchin)\b/i, ['spikes', 'leaves']],
  [/\b(trees?|plants?|flowers?|leaf|leaves|vines?|broccoli|lettuce|salad|carrot)\b/i, ['leaves']],
  [/\b(poop|poo|turd|dung|mud|manure|vomit|puke)\b/i, ['smear', 'drips']],
  [/\b(soda|cola|can|beer|juice)\b/i, ['tab', 'bubbles']],
  [/\b(hair ?dryer|blow ?dryer|fan|vacuum|leaf ?blower|engine)\b/i, ['vents', 'glow']],
  [/\b(snow|snowball|ice|icicle|frost|glacier|crystal|diamond|gem)\b/i, ['crystals']],
  [/\b(fire|flame|lava|dragon|torch|candle|magma|volcano)\b/i, ['flames']],
  [/\b(stapler|robot|tank|truck|car|anvil|safe)\b/i, ['rivets']],
  [/\b(sheep|lamb|yeti|cloud|fluff|pillow|teddy|sock|wool|yarn)\b/i, ['tufts']],
  [/\b(balloon|bubble|soap|fizz|foam)\b/i, ['bubbles']],
];

/** The signature parts a descriptor asks for by itself, best first. */
function descParts(d: PayloadDesc): SigPart[] {
  const out: SigPart[] = [];
  const m = MATERIAL_BASE[d.material] ?? 'stone';
  if (d.alive || d.shape === 'creature') out.push('eyes');
  if (d.surface === 'spiky' || d.surface === 'sharp') out.push('spikes');
  if (d.surface === 'fluffy' || (d.surface === 'soft' && m === 'cloth')) out.push('tufts');
  if (d.material === 'plant') out.push('leaves');
  if (d.material === 'fire') out.push('flames');
  if (m === 'goo' || m === 'liquid' || d.surface === 'sticky') out.push('drips');
  if (m === 'gas') out.push('bubbles');
  if (m === 'energy') out.push('glow');
  if (m === 'ice' || m === 'glass') out.push('crystals');
  if (d.shape === 'box') out.push('slots');
  if (m === 'food') out.push('scoring');
  if (m === 'metal') out.push('rivets');
  if (d.shape === 'creature') out.push('tail');
  if (d.surface === 'bouncy') out.push('stripes');
  if (out.length === 0) out.push(m === 'stone' || m === 'bone' ? 'spikes' : 'glow');
  return out;
}

/** Finish per core material. */
const FINISH: Record<string, Finish> = {
  metal: 'metal', stone: 'matte', wood: 'matte', flesh: 'gloss', goo: 'wet', gas: 'matte', liquid: 'wet', fire: 'glow', ice: 'glass',
  energy: 'glow', food: 'matte', paper: 'matte', glass: 'glass', cloth: 'fuzzy', bone: 'matte',
};

/** Stretch (x, y, z) per shape class: a box gets boxy, a stick long, a ball round. */
const STRETCH: Record<PayloadShape, [number, number, number]> = {
  box: [1.15, 1.1, 0.9], stick: [0.95, 0.95, 1.25], ball: [1.1, 1.1, 0.9], blob: [1.12, 1.05, 0.9], cloud: [1.12, 1.1, 0.88],
  creature: [1.08, 1.05, 1.05], disc: [1.12, 0.9, 1.0], blade: [0.9, 1.0, 1.15], shard: [0.92, 1.0, 1.12], cone: [1.0, 1.0, 1.1],
  slab: [1.15, 0.95, 1.0], drop: [1.05, 1.1, 1.0], ring: [1.1, 1.1, 0.92], shell: [1.12, 1.0, 1.0],
};

/** Families whose model is a body part or a melee weapon: themed in colour and parts but not stretched or loaded. */
const BODY_FAMILIES = new Set(['mouth', 'foot', 'fist', 'head']);
const MELEE_FAMILIES = new Set(['blade', 'hammer', 'saw']);
/** A named weapon's own silhouette (gunframes.ts): recoloured by its theme but never stretched, shelled or dressed. */
const FRAMED = new Set(['revolver', 'bolt', 'double', 'pump', 'minigun', 'bow', 'crossbow', 'flamer', 'staff', 'wand', 'objectgun']);
/** Families that show the loaded payload sitting in their muzzle (and how big, m). */
export function loadedSize(family: GunFamily): number {
  switch (family) {
    case 'launcher': case 'heavy': return 0.05;
    case 'shotgun': case 'orb': case 'rail': case 'sniper': case 'rifle': return 0.034;
    case 'pistol': case 'smg': case 'spray': case 'hose': case 'beam': return 0.03;
    default: return 0;
  }
}

/** The theme for a recipe: deterministic from it. */
export function gunTheme(input: ThemeInput): GunTheme {
  const typed = typedOf(input);
  const r: ThemeInput = typed === input.typed ? input : { ...input, typed };
  const own = recipeDesc(r);
  const name = r.look.name ?? '';
  const plain = !own && PLAIN_GUN.test(name.trim()) && !typedThing(r) && !nounHint(r);
  // A weapon by name (an "ice shotgun") stays a gun: recoloured, its shot derived from what it does.
  const weapon = !own && WEAPON_WORD.test(name);
  const hinted = !own && !!nounHint(r);
  // A typed thing the name lost ("owl" read as a "Homing Gun") is still that thing.
  // A plain gun named only "Gun" ("xyzzy blorp", "Monday Gun") that fires nothing of its own is the default gun,
  // tinted: a made-up or an abstract word is never a thing (the owner).
  const payload = !!(r.projectile?.thing || r.projectile?.model || (r.projectile?.shape === 'glyph' && r.projectile.glyph) || r.look.object);
  // A theme's glyph shots ("monday": a guess, look only) do not make the gun a thing either.
  const themed = typeof (r as { guess?: unknown }).guess === 'string' && !r.projectile?.thing && !r.projectile?.model && !r.look.object;
  const plainNamed = /(?:^|\s)gun$/i.test(name.trim()) && (!payload || themed);
  const thing = !own && !hinted && typedThing(r) && !plainNamed;
  // Anything else with no descriptor (a made-up word) is invented from its name: still a thing, never a stock gun.
  const desc = own ?? (hinted || (!thing && (weapon || plain)) ? derivedDesc(r) : inventedDesc(r));
  const derived = !own && !hinted && !thing && (weapon || plain);
  const seed = hashStr(`${name}|${r.typed ?? ''}|${r.projectile?.model ?? ''}|${r.projectile?.glyph ?? ''}|${desc.shape}.${desc.material}`);
  const rand = rng(seed);
  const colours = payloadColours(desc);
  const base = MATERIAL_BASE[desc.material] ?? 'stone';
  const finish: Finish = desc.material === 'plastic' || desc.material === 'rubber' ? 'gloss' : FINISH[base] ?? 'matte';
  const st = STRETCH[desc.shape] ?? [1, 1, 1];
  const j = () => 0.94 + rand() * 0.12;
  const stretch: [number, number, number] = plain ? [1, 1, 1] : [st[0] * j(), st[1] * j(), st[2] * j()];
  let parts: SigPart[] = [];
  if (!plain) {
    const w = words(r);
    for (const [re, ps] of WORD_PARTS) if (re.test(w)) for (const p of ps) if (!parts.includes(p)) parts.push(p);
    for (const p of descParts(desc)) if (!parts.includes(p)) parts.push(p);
    parts = parts.slice(0, 3);
  }
  // A tool typed by name is the body itself (its own colours, no signature parts on it).
  const obj = typedObject(r.typed, name, r.projectile?.thing);
  const named = r.look.frame !== undefined || r.look.object !== undefined || (r.look.paint ?? 0) > 0 ? { named: true } : {};
  if (obj?.body) return { desc, derived: false, seed, colours, finish, stretch: [1, 1, 1], parts: [], object: obj.id, objectBody: true, ...named };
  if (obj) return { desc, derived, seed, colours, finish, stretch: [1, 1, 1], parts: [], object: obj.id, objectBody: false, ...named };
  // A typed thing it shoots (a glyph or a named thing): one rides big on the gun (themeLayout).
  const rider = input.projectile?.thing !== undefined || (input.projectile?.shape === 'glyph' && !!input.projectile.glyph);
  return { desc, derived, seed, colours, finish, stretch, parts, ...named, ...(rider ? { rider: true } : {}) };
}

// ------------------------------------------------------------------ parts

function part(shape: PartShape, size: [number, number, number], pos: [number, number, number], paint: PartPaint,
  rot: [number, number, number] = [0, 0, 0], role?: PartRole, spin = 0): PartSpec {
  return role ? { shape, size, pos, rot, paint, spin, role } : { shape, size, pos, rot, paint, spin };
}

/** The body's box in gun space (min/max per axis), from its larger parts. */
interface Box3 { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
function bodyBox(parts: readonly PartSpec[]): Box3 {
  const b: Box3 = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const p of parts) {
    if (p.role === 'payload' || p.role === 'loaded') continue;
    const [a, h, c] = p.size;
    const hx = p.shape === 'box' ? a / 2 : a, hy = p.shape === 'box' || p.shape === 'cyl' || p.shape === 'cone' ? h / 2 : h, hz = p.shape === 'box' ? c / 2 : c;
    if (Math.max(hx, hy, hz) < 0.012) continue;
    // Rotated parts: use the largest half-extent on every axis (a safe over-estimate).
    const rotated = p.rot.some((v) => Math.abs(v) > 0.3);
    const m = rotated ? Math.max(hx, hy, hz) : 0;
    b.x0 = Math.min(b.x0, p.pos[0] - (m || hx)); b.x1 = Math.max(b.x1, p.pos[0] + (m || hx));
    b.y0 = Math.min(b.y0, p.pos[1] - (m || hy)); b.y1 = Math.max(b.y1, p.pos[1] + (m || hy));
    b.z0 = Math.min(b.z0, p.pos[2] - (m || hz)); b.z1 = Math.max(b.z1, p.pos[2] + (m || hz));
  }
  if (!Number.isFinite(b.x0)) return { x0: -0.035, x1: 0.035, y0: -0.05, y1: 0.06, z0: -0.2, z1: 0.06 };
  return b;
}

/**
 * Signature part builders, placed on the body box: `top` the upper face (above the grip), `front`
 * toward the muzzle, `side` the left face the view shows. Sizes follow the body's width `u`.
 */
function sigParts(kind: SigPart, b: Box3, r: () => number): PartSpec[] {
  const cx = (b.x0 + b.x1) / 2;
  const w = Math.max(0.05, b.x1 - b.x0);
  const u = Math.min(0.09, w);
  const top = b.y1, bot = b.y0;
  const len = Math.max(0.12, b.z1 - b.z0);
  const front = b.z0, mid = b.z0 + len * 0.45, back = b.z1;
  const side = b.x0; // the left side faces the camera
  const jit = () => (r() - 0.5) * 0.2;
  switch (kind) {
    case 'eyes': {
      const ez = front + len * (0.18 + 0.1 * r()), ey = top - u * 0.15;
      const s = u * (0.32 + 0.1 * r());
      return [
        part('ball', [s * 0.5, s * 0.55, s * 0.3], [side - 0.002, ey, ez], 'white'),
        part('ball', [s * 0.24, s * 0.28, s * 0.14], [side - s * 0.16, ey - s * 0.05, ez - s * 0.06], 'black'),
        part('ball', [s * 0.5, s * 0.55, s * 0.3], [b.x1 + 0.002, ey, ez], 'white'),
        part('ball', [s * 0.24, s * 0.28, s * 0.14], [b.x1 + s * 0.16, ey - s * 0.05, ez - s * 0.06], 'black'),
      ];
    }
    case 'fin':
      return [part('cone', [u * 0.16, u * (1.3 + 0.4 * r()), u * 0.75], [cx, top + u * 0.5, mid + len * 0.1], 'main', [-0.5 + jit(), 0, 0])];
    case 'jaw': {
      const out: PartSpec[] = [part('box', [u * 1.05, u * 0.18, u * 0.5], [cx, bot + u * 0.15, front + u * 0.22], 'black')];
      for (let i = 0; i < 4; i++) out.push(part('cone', [u * 0.09, u * 0.2, u * 0.09], [cx - u * 0.36 + i * u * 0.24, bot + u * 0.32, front + u * 0.1], 'white', [Math.PI, 0, 0]));
      return out;
    }
    case 'ears': {
      const ez = back - len * 0.25;
      return [
        part('cone', [u * 0.3, u * 0.6, u * 0.16], [b.x0 + u * 0.15, top + u * 0.25, ez], 'main', [0, 0, 0.35 + jit()]),
        part('cone', [u * 0.3, u * 0.6, u * 0.16], [b.x1 - u * 0.15, top + u * 0.25, ez], 'main', [0, 0, -0.35 - jit()]),
        part('cone', [u * 0.15, u * 0.36, u * 0.08], [b.x0 + u * 0.16, top + u * 0.22, ez - u * 0.04], 'accent', [0, 0, 0.35]),
      ];
    }
    case 'slots': {
      const out: PartSpec[] = [];
      for (const dx of [-0.22, 0.22]) {
        out.push(part('box', [u * 0.2, u * 0.06, len * 0.5], [cx + dx * w, top + 0.001, mid], 'black'));
        out.push(part('box', [u * 0.15, u * 0.5, len * 0.42], [cx + dx * w, top + u * 0.04, mid], 'bread', [0, 0, 0], 'pop'));
      }
      out.push(part('box', [u * 0.12, u * 0.3, u * 0.12], [b.x1 + u * 0.05, top - u * 0.3, back - len * 0.15], 'metal')); // lever
      return out;
    }
    case 'leaves': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 3; i++) {
        const a = -0.7 + i * 0.7 + jit();
        out.push(part('ball', [u * 0.26, u * 0.05, u * 0.55], [cx + Math.sin(a) * u * 0.3, top + u * 0.12, back - len * 0.15 + Math.cos(a) * u * 0.1], 'detail', [0.5, a, 0]));
      }
      return out;
    }
    case 'drips': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 3; i++) {
        const z = front + len * (0.15 + 0.25 * i) + jit() * 0.02, x = cx + (i % 2 ? 0.3 : -0.3) * w;
        const h = u * (0.35 + 0.35 * r());
        out.push(part('cone', [u * 0.1, h, u * 0.1], [x, bot - h * 0.45, z], 'main', [Math.PI, 0, 0], 'bob'));
        out.push(part('ball', [u * 0.12, u * 0.14, u * 0.12], [x, bot - h * 0.9, z], 'main', [0, 0, 0], 'bob'));
      }
      return out;
    }
    case 'spikes': {
      const out: PartSpec[] = [];
      const n = 5;
      for (let i = 0; i < n; i++) {
        const z = front + len * (0.12 + (0.76 * i) / (n - 1));
        const left = i % 2 === 0;
        out.push(part('cone', [u * 0.1, u * 0.38, u * 0.1], [left ? b.x0 - u * 0.1 : b.x1 + u * 0.1, top - u * 0.2, z], 'accent', [0, 0, left ? 1.2 : -1.2]));
        out.push(part('cone', [u * 0.1, u * 0.34, u * 0.1], [cx, top + u * 0.14, z + len * 0.06], 'accent'));
      }
      return out.slice(0, 8);
    }
    case 'glow':
      return [
        part('ball', [u * 0.3, u * 0.3, u * 0.3], [side - u * 0.05, (top + bot) / 2 + u * 0.2, mid], 'glow', [0, 0, 0], 'bob'),
        part('box', [u * 0.06, u * 0.06, len * 0.6], [side - 0.003, top - u * 0.12, mid], 'glow'),
      ];
    case 'tufts': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('blob', [u * 0.22, u * 0.18, u * 0.22], [cx + (i % 2 ? 0.25 : -0.25) * w, top + u * 0.06, front + len * (0.2 + 0.2 * i)], i % 2 ? 'main' : 'detail'));
      return out;
    }
    case 'bubbles': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('ball', [u * (0.1 + 0.06 * (i % 3)), u * (0.1 + 0.06 * (i % 3)), u * (0.1 + 0.06 * (i % 3))], [side - u * 0.1, top + u * (0.15 + 0.22 * i), front + len * (0.15 + 0.12 * i)], 'detail', [0, 0, 0], 'bob'));
      return out;
    }
    case 'wings':
      return [
        part('box', [u * 0.9, u * 0.03, u * 0.5], [b.x0 - u * 0.25, top + u * 0.1, mid], 'detail', [0, 0.3, 0.45], 'flap'),
        part('box', [u * 0.9, u * 0.03, u * 0.5], [b.x1 + u * 0.25, top + u * 0.1, mid], 'detail', [0, -0.3, -0.45], 'flap'),
      ];
    case 'stripes': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 3; i++) out.push(part('box', [w * 1.04, (top - bot) * 0.6, len * 0.07], [cx, top - (top - bot) * 0.3, front + len * (0.28 + 0.2 * i)], 'black'));
      return out;
    }
    case 'horns':
      return [
        part('cone', [u * 0.14, u * 0.5, u * 0.14], [b.x0 + u * 0.1, top + u * 0.2, front + len * 0.3], 'detail', [-0.4, 0, 0.5]),
        part('cone', [u * 0.14, u * 0.5, u * 0.14], [b.x1 - u * 0.1, top + u * 0.2, front + len * 0.3], 'detail', [-0.4, 0, -0.5]),
      ];
    case 'tail':
      return [part('cone', [u * 0.16, u * 0.7, u * 0.16], [cx, top - u * 0.1, back + u * 0.2], 'main', [1.0 + jit(), 0, 0], 'flap')];
    case 'crystals': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 3; i++) out.push(part('cone', [u * 0.12, u * (0.4 + 0.2 * r()), u * 0.12], [cx + (i - 1) * w * 0.3, top + u * 0.15, front + len * (0.3 + 0.18 * i)], 'detail', [jit(), 0, (i - 1) * 0.5]));
      return out;
    }
    case 'rivets': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('box', [u * 0.1, u * 0.1, u * 0.1], [side - 0.002, (i < 2 ? top - u * 0.15 : bot + u * 0.35), front + len * (i % 2 ? 0.7 : 0.25)], 'metal'));
      return out;
    }
    case 'scoring': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('box', [w * 0.5, u * 0.08, u * 0.16], [cx, top - u * 0.02, front + len * (0.12 + 0.22 * i)], 'accent', [0, 0.6, 0]));
      return out;
    }
    case 'smear': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('blob', [u * (0.2 + 0.12 * r()), u * (0.12 + 0.08 * r()), u * (0.25 + 0.15 * r())], [i % 2 ? side : b.x1, top - (top - bot) * (0.2 + 0.4 * r()), front + len * (0.15 + 0.22 * i)], 'main'));
      return out;
    }
    case 'flames': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 3; i++) out.push(part('cone', [u * 0.14, u * (0.4 + 0.15 * i), u * 0.14], [cx + (i - 1) * w * 0.28, top + u * 0.22, front + len * 0.2], i === 1 ? 'glow' : 'accent', [-0.3, 0, 0], 'bob'));
      return out;
    }
    case 'tentacles': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('cyl', [u * 0.07, u * 0.8, u * 0.07], [cx + (i - 1.5) * w * 0.25, bot - u * 0.3, front + len * (0.25 + 0.08 * i)], 'main', [0.4, 0, (i - 1.5) * 0.25], 'flap'));
      return out;
    }
    case 'toppings': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 4; i++) out.push(part('cyl', [u * 0.14, u * 0.04, u * 0.14], [cx + (i % 2 ? 0.2 : -0.2) * w, top + 0.004, front + len * (0.2 + 0.18 * i)], i % 2 ? 'accent' : 'detail'));
      return out;
    }
    case 'vents': {
      const out: PartSpec[] = [];
      for (let i = 0; i < 3; i++) out.push(part('box', [u * 0.04, (top - bot) * 0.5, u * 0.05], [side - 0.002, (top + bot) / 2 + u * 0.1, back - len * (0.12 + 0.08 * i)], 'black'));
      return out;
    }
    case 'tab':
      return [
        part('ring', [u * 0.12, u * 0.12, u * 0.12], [cx, top + 0.004, back - len * 0.2], 'metal', [Math.PI / 2, 0, 0]),
        part('cyl', [w * 0.45, u * 0.05, w * 0.45], [cx, top, back - len * 0.2], 'metal'),
      ];
  }
}

/**
 * The shell for a payload shape over the gun's upper body box `b` (gun space), ending just behind the
 * muzzle: returns its parts (main colour, accent trim) and the box the signature parts sit on.
 */
function shellParts(shape: PayloadShape, b: Box3, muzzle: readonly [number, number, number], r: () => number): { parts: PartSpec[]; box: Box3; muzzle?: [number, number, number] } {
  const cx = (b.x0 + b.x1) / 2;
  const w = Math.min(0.16, Math.max(0.1, (b.x1 - b.x0) * 1.7));
  const h = Math.min(0.15, Math.max(0.09, (b.y1 - b.y0) * 1.45));
  const z0 = muzzle[2] + 0.025, z1 = Math.max(z0 + 0.14, b.z1 + 0.01);
  const len = z1 - z0, cz = (z0 + z1) / 2, cy = (b.y0 + b.y1) / 2 + 0.005;
  const out: PartSpec[] = [];
  let bw = w, bh = h;
  switch (shape) {
    case 'box': case 'slab':
      out.push(part('box', [w, h, len], [cx, cy, cz], 'main'));
      out.push(part('box', [w * 1.04, h * 0.12, len * 1.02], [cx, cy - h * 0.44, cz], 'accent')); // base trim
      break;
    case 'stick': case 'blade': case 'shard': {
      // A long rounded loaf / rod along the barrel, well past the muzzle, its ends tapered.
      bw = w; bh = h * 0.95;
      const zf = z0 - 0.16, l2 = z1 - zf;
      out.push(part('blob', [bw / 2, bh / 2, l2 * 0.5], [cx, cy, (zf + z1) / 2], 'main'));
      out.push(part('blob', [bw * 0.36, bh * 0.36, 0.06], [cx, cy, zf + 0.01], 'main'));
      return { parts: out, box: { x0: cx - bw / 2, x1: cx + bw / 2, y0: cy - bh / 2, y1: cy + bh / 2, z0: zf, z1 }, muzzle: [cx, cy, zf - 0.03] };
    }
    case 'cone':
      out.push(part('cyl', [w * 0.45, len * 0.7, w * 0.45], [cx, cy, cz + len * 0.12], 'main', [Math.PI / 2, 0, 0]));
      out.push(part('cone', [w * 0.45, len * 0.35, w * 0.45], [cx, cy, z0 + len * 0.1], 'accent', [-Math.PI / 2, 0, 0]));
      break;
    case 'disc': case 'ring':
      out.push(part('cyl', [w * 0.75, h * 0.45, w * 0.75], [cx, cy, cz], 'main', [Math.PI / 2, 0, 0]));
      out.push(part('ring', [w * 0.7, w * 0.7, w * 0.7], [cx, cy, cz - h * 0.25], 'accent'));
      bh = w * 1.5;
      break;
    case 'creature':
      out.push(part('blob', [w * 0.6, h * 0.6, len * 0.5], [cx, cy, cz + len * 0.08], 'main'));
      out.push(part('blob', [w * 0.5, h * 0.5, len * 0.22], [cx, cy + h * 0.05, z0 + len * 0.12], 'main')); // head
      out.push(part('box', [w * 0.9, h * 0.1, len * 0.7], [cx, cy + h * 0.5, cz + len * 0.05], 'accent')); // back stripe
      break;
    default: {
      // ball, blob, cloud, drop, shell: a lumpy round mass, a few blobs bulging out of it.
      out.push(part('blob', [w * 0.62, h * 0.62, len * 0.45], [cx, cy, cz], 'main'));
      for (let i = 0; i < 3; i++) {
        const a = r() * Math.PI * 2;
        out.push(part('blob', [w * 0.3, h * 0.3, len * 0.2], [cx + Math.sin(a) * w * 0.35, cy + Math.cos(a) * h * 0.3, cz + (i - 1) * len * 0.25], i === 1 ? 'accent' : 'main'));
      }
      break;
    }
  }
  return { parts: out, box: { x0: cx - bw / 2, x1: cx + bw / 2, y0: cy - bh / 2, y1: cy + bh / 2, z0, z1 } };
}

/** The box a typed tool takes over the gun's upper body `b`: as long as the gun from its back to just past the muzzle. */
function objectBox(b: Box3, muzzle: readonly [number, number, number]): Box3 {
  const cx = (b.x0 + b.x1) / 2;
  const z0 = Math.min(muzzle[2], b.z0) - 0.02, z1 = Math.max(z0 + 0.16, b.z1);
  const len = Math.min(0.42, z1 - z0);
  const w = Math.min(0.16, Math.max(0.08, len * 0.4)), h = Math.min(0.2, Math.max(0.1, len * 0.5));
  const cy = (b.y0 + b.y1) / 2 + 0.01;
  return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2, z0: z1 - len, z1 };
}

/**
 * The family's layout themed: recoloured parts (primary → the payload's main colour,
 * secondary → its accent), stretched about the grip by the shape class, the signature
 * parts on the body, and the loaded payload at the muzzle (a `loaded` part; GunView
 * swaps in the payload's own model). The arms are not touched.
 */
export function themeLayout(layout: GunLayout, family: GunFamily, grip: readonly [number, number, number], theme: GunTheme): GunLayout {
  const body = BODY_FAMILIES.has(family);
  const melee = MELEE_FAMILIES.has(family);
  // Hands and a trap hold the thing itself: never stretched, shelled or dressed.
  const holds = family === 'hands' || family === 'trap' || family === 'whistle' || family === 'remote' || family === 'shield';
  const framed = FRAMED.has(family) || isHeldThing(family) || !!theme.named;
  const stretch = body || melee || holds || framed ? [1, 1, 1] as const : theme.stretch;
  const [sx, sy, sz] = stretch;
  const g = grip;
  const at = (p: readonly [number, number, number]): [number, number, number] => [g[0] + (p[0] - g[0]) * sx, g[1] + (p[1] - g[1]) * sy, g[2] + (p[2] - g[2]) * sz];
  // A derived theme keeps the gun's own two-tone look; a payload's theme paints it in the payload's colours.
  const recolour = (p: PartPaint): PartPaint => theme.derived ? p : p === 'primary' ? 'main' : p === 'secondary' ? 'accent' : p;
  const parts: PartSpec[] = layout.parts.map((p) => ({
    ...p, pos: at(p.pos), size: [p.size[0] * sx, p.size[1] * sy, p.size[2] * sz] as [number, number, number], paint: recolour(p.paint),
  }));
  let muzzle = at(layout.muzzle);
  const r = rng(theme.seed ^ 0x51ed);
  // A payload's theme wraps the gun's upper body in a shell shaped like the payload (a toaster's box,
  // a loaf, a blob, a creature's body): the family keeps the grip, hands and muzzle; the payload is the gun.
  let box = bodyBox(parts);
  if (family === 'objectgun' || isHeldThing(family)) {
    // The gun is the thing already (its own `object` part): nothing more on it.
  } else if (theme.object && theme.objectBody && !body && !melee && !holds && family !== 'thrown' && !framed) {
    // A typed tool is the gun: one `object` part (GunView draws the thing's own model there) in place of the gun's upper body.
    const ob = objectBox(bodyBox(parts.filter((p) => p.pos[1] > g[1] + 0.045 * sy)), muzzle);
    for (let i = parts.length - 1; i >= 0; i--) {
      const [x, y, z] = parts[i]!.pos;
      if (y > g[1] + 0.03 && x >= ob.x0 - 0.02 && x <= ob.x1 + 0.02 && z >= ob.z0 - 0.04 && z <= ob.z1 + 0.04) parts.splice(i, 1);
    }
    const cx = (ob.x0 + ob.x1) / 2, cy = (ob.y0 + ob.y1) / 2, cz = (ob.z0 + ob.z1) / 2;
    parts.push(part('box', [ob.x1 - ob.x0, ob.y1 - ob.y0, ob.z1 - ob.z0], [cx, cy, cz], 'main', [0, 0, 0], 'object'));
    box = ob;
    muzzle = [cx, cy, ob.z0 - 0.01];
  } else if (theme.object && !body && !melee && !holds && family !== 'thrown') {
    // A gun that shoots a typed thing keeps its own shape, one of the things riding on top like a hopper.
    // On the body proper: unrotated parts near the barrel's line (not a sight post or a strap sticking up).
    const hb = bodyBox(parts.filter((p) => p.rot.every((v) => Math.abs(v) < 0.3) && Math.abs(p.pos[1] - muzzle[1]) < 0.09));
    const s = Math.min(0.11, Math.max(0.07, (hb.z1 - hb.z0) * 0.4));
    parts.push(part('box', [s, s, s], [(hb.x0 + hb.x1) / 2, hb.y1 + s * 0.42, hb.z0 + (hb.z1 - hb.z0) * 0.55], 'main', [0, 0, 0], 'object'));
  } else if (!theme.derived && !body && !melee && !holds && family !== 'thrown' && !framed) {
    const upper = bodyBox(parts.filter((p) => p.pos[1] > g[1] + 0.045 * sy));
    const shell = shellParts(theme.desc.shape, upper, muzzle, r);
    // The gun's own upper parts inside the shell go (their corners would poke through it).
    const sb = shell.box;
    for (let i = parts.length - 1; i >= 0; i--) {
      const [x, y, z] = parts[i]!.pos;
      if (x >= sb.x0 && x <= sb.x1 && y >= sb.y0 - 0.01 && y <= sb.y1 + 0.03 && z >= sb.z0 - 0.02 && z <= sb.z1 + 0.03) parts.splice(i, 1);
    }
    parts.push(...shell.parts);
    box = shell.box;
    if (shell.muzzle) muzzle = shell.muzzle;
  }
  if (theme.parts.length > 0 && !holds && !framed) {
    for (const k of theme.parts) parts.push(...sigParts(k, box, r));
  }
  const ls = loadedSize(family);
  if (ls > 0) parts.push(part('ball', [ls, ls, ls], [muzzle[0], muzzle[1], muzzle[2] - ls * 0.35], 'main', [0, 0, 0], 'loaded'));
  // A gun named only for the thing it fires ("a teddy bear", "my homework"): one of the things sits big on top, so
  // the hand reads as that thing's launcher at a glance (the muzzle's own small one is easy to miss).
  if (ls > 0 && theme.rider && !body && !melee && !holds && !theme.object && family !== 'thrown') {
    const top = bodyBox(parts.filter((p) => p.role !== 'loaded'));
    // On a gun already shelled as the thing, a smaller one (the shell says the most of it).
    const shelled = !theme.derived && !framed;
    const big = shelled ? 0.042 : Math.min(0.09, Math.max(0.07, (top.z1 - top.z0) * 0.3));
    parts.push(part('ball', [big, big, big], [(top.x0 + top.x1) / 2, top.y1 + big * 0.55, top.z0 + (top.z1 - top.z0) * 0.5], 'main', [0, 0, 0], 'loaded'));
  }
  // A live payload crawls over the body (bees on a hive).
  if ((theme.desc.alive || theme.desc.shape === 'creature') && !body && !holds) {
    const box = bodyBox(parts);
    for (let i = 0; i < 2; i++) parts.push(part('ball', [0.022, 0.022, 0.022], [box.x0, box.y1, box.z0 + (box.z1 - box.z0) * (0.3 + 0.4 * i)], 'main', [0, 0, 0], 'crawl', 0.6 + i * 0.5));
  }
  return { parts, muzzle, scale: layout.scale };
}

/**
 * A short signature of what the view would show for a recipe: family, quantised paints,
 * stretch, signature parts and the part table's shape hash. Two recipes with the same
 * signature look the same in hand; main.ts rebuilds the view whenever it changes.
 */
export function viewSignature(family: GunFamily, theme: GunTheme, layout: GunLayout): string {
  let h = 2166136261;
  const mix = (v: number) => { h = Math.imul(h ^ (Math.round(v * 1000) | 0), 16777619); };
  for (const p of layout.parts) {
    mix(p.shape.length * 7 + p.paint.length);
    for (const v of p.size) mix(v);
    for (const v of p.pos) mix(v);
    for (const v of p.rot) mix(v);
  }
  const q = theme.colours.map((c) => c.slice(1)).join('');
  return `${family}|${theme.desc.shape}.${theme.desc.material}|${q}|${theme.parts.join('+')}|${theme.object ?? ''}${theme.objectBody ? '+' : ''}|${(h >>> 0).toString(36)}`;
}
