// Tidy: the last word on a new gun's reading (round-3 typing judge). Runs after the matcher and the
// concept engine on a fresh gun (never an edit), and only removes what the player did not say or fixes
// what they said that the readers dropped:
//   - slang that only means "for real" ("fr fr no cap") is not read at all (stripSlang, before anything);
//   - a thing's own effects: at most THING_MAX, and none of the odd statuses (freeze, charm, blind, mark,
//     glue …) next to an effect the player typed ("banana boomerang that explodes" does not also freeze);
//   - "X made of Y": X's shape with Y's effects only ("a fish made of bees" stings, it does not shove);
//   - look words on the gun itself ("huge glowing silenced pistol") set the look as the edits do;
//   - names: no verbs ("Toaster Shoots"), no look words, a big idea named for itself ("Meteor Shower");
//   - a party gun is a light hitter ("confetti cannon"); mines thrown out fly out.
import { LIMITS, normalize, type Recipe, type Rule } from '../recipe/schema';
import { GLYPHS, fx } from './lexicon';
import { signatureIn } from './signatures';
import { CONDITIONS, withoutRename, type MatchDetail } from './matcher';
import { companionGun, companionIn, machineBeside, petBeside } from './companion';
import { describe } from '../recipe/describe';
import { oneThingEffect } from './oneeffect';

/**
 * Kinds of effect a thing brings by itself, at most. Three, not two: the owner's poop launcher glues,
 * leaves a puddle and stinks. Odd statuses only while the thing has at most ODD_MAX kinds in all.
 */
export const THING_MAX = 3;
export const ODD_MAX = 2;
/** Statuses a thing's own reading reaches for that rarely fit the thing; dropped next to a typed effect. */
const ODD: ReadonlySet<string> = new Set(['freeze', 'charm', 'blind', 'mark', 'confuse', 'polymorph', 'shrink', 'grow',
  'swap', 'teleport', 'stunDance']);

/** A ring of shots all the way around the player. */
export const RING_RE = /\b(?:in\s+a\s+(?:circle|ring)(?:\s+around\s+(?:me|you|myself))?|(?:all\s+(?:the\s+way\s+)?)?around\s+(?:me|you|myself)\s+in\s+a\s+(?:circle|ring)|in\s+all\s+directions|(?:in\s+)?every\s+direction|360(?:\s*(?:degrees?|°))?|ring\s+of\s+(?:bullets|shots|fire|lasers)|nova)\b/i;
const RING_COUNT = 8;
/** Companion phrases the companion reading owns (companion.ts), taken out before the rest is read. */
const COMPANION_REST = /\b(?:(?:that|which|who)\s+)?(?:fetch(?:es|ing)?|follows?\s+me|by\s+my\s+side|guards?\s+me|protects?\s+me|helps?\s+me|fights?\s+for\s+me|good\s+(?:boy|girl))\b/g;
const DRONE_RE = /^(?:an?\s+|my\s+)?(?:combat\s+|attack\s+|helper\s+)?drones?$/i;
const BOMB_RE = /\b(?:nukes?|nuclear|atom(?:ic)?\s+bombs?|h[- ]bombs?)\b/i;
const SLANG_RE = /\b(?:fr\s*fr|fr|no\s+cap|on\s+god|ong|deadass|lowkey|highkey|ngl|tbh|bruh|istg|frfr)\b/gi;
/** Text with slang that only says "for real" taken out (kept the same length of words otherwise). */
export function stripSlang(text: string): string {
  return text.replace(SLANG_RE, ' ').replace(/\byo[\s-]+yo(s?)\b/gi, 'yoyo$1').replace(/\bhot[\s-]+dog(s?)\b/gi, 'hotdog$1')
    .replace(/\s{2,}/g, ' ').trim();
}

const GLOW_RE = /\b(?:glowing|glowy|glows|luminous|glow[- ]in[- ]the[- ]dark)\b/i;
const SILENT_RE = /\b(?:silent|silenced|suppressed)\b/i;
const NOT_THE_GUN = String.raw`(?!\s+(?:bullets?|shots?|rounds?|projectiles?|balls?|explosions?|blasts?|magazines?|mags?|clips?|damage|ammo|bees|arrows?|rockets?|missiles?))`;
const BIG_RE = new RegExp(String.raw`^(?:an?\s+)?(?:\w+\s+){0,2}?(?:huge|giant|massive|enormous|gigantic|colossal)\b${NOT_THE_GUN}`, 'i');
const SMALL_RE = new RegExp(String.raw`^(?:an?\s+)?(?:\w+\s+){0,2}?(?:tiny|mini|miniature|itty[- ]bitty)\b${NOT_THE_GUN}`, 'i');
const BIG_SCALE = 1.5;
const SMALL_SCALE = 0.7;
/** Words a look word puts in a name; the look itself says them. */
const LOOK_NAME = /^(?:glowing|glowy|luminous|silenced|silent|suppressed|huge|giant|massive|enormous|gigantic|colossal|tiny|mini)$/i;
/** Verbs and edit words that are never part of a name. */
const VERB_NAME = /^(?:shoots?|fires|firing|shooting|launches|throws|add|adds|make|makes|with)$/i;
/** Big ideas named for themselves. */
const IDEA_NAMES: readonly [RegExp, string][] = [
  [/\bmeteor\s+showers?\b/i, 'Meteor Shower'], [/\bblack\s+holes?\b/i, 'Black Hole'], [/\bconfetti\s+cannons?\b/i, 'Confetti Cannon'],
];
/** A party gun's shot: never harder than this. */
const PARTY_DAMAGE = 6;
const MADE_OF_RE = /^(?:an?\s+|the\s+)?([a-z]+)\s+made\s+(?:out\s+)?(?:of|from)\s+([a-z]+(?:\s+[a-z]+)?)\s*$/i;
const MINES_OUT_RE = /\b(?:mines?|landmines?)\s+(?:at\s+(?:a\s+)?(?:range|distance)|far\s+away|i\s+can\s+throw)\b/i;
/** A mine thrown out flies at least this fast. */
const THROWN_SPEED = 18;

type Read = (text: string) => Promise<MatchDetail>;
/** Nesting depth of the tidy pass's own readings: they never read again (no loop through a typo'd noun). */
let depth = 0;
async function nested<T>(f: () => Promise<T>): Promise<T> {
  depth++;
  try { return await f(); } finally { depth--; }
}

/**
 * Coordinator ruling (round 4): a typed object brings its look plus at most ONE effect of its own, and only an
 * intrinsic, obvious one: fire things burn, ice things freeze, sticky things glue, heavy things knock back, sharp
 * things bleed, electric things shock, poison and goo things poison or leave goo, bombs explode. A signature
 * (signatures.ts: a poop launcher, a landmine) is the one exception: its own effects are its nature.
 */
export const INTRINSIC_MAX = 1;
/**
 * The statuses the judge saw things bring unasked, and the words that make each one the thing's obvious nature
 * (fire things burn, ice things freeze, sticky things glue, heavy things knock back ...). A thing keeps at most
 * INTRINSIC_MAX of these; its other effects (a bomb's blast, a saw's bleed, a cluster's bomblets) are its nature.
 */
const HEAVY_RE = /\b(?:heavy|anvils?|bricks?|boulders?|rocks?|stones?|hammers?|dinosaurs?|dino|t ?rex|pianos?|fridges?|refrigerators?|cars?|trucks?|wrecking|bowling balls?|safes?|cannon ?balls?|meteors?|elephants?|sumo|whales?|sinks?|gorillas?|bulls?|rams?|hippos?|rhinos?|boots?|kicks?|fists?|punch\w*|shouts?|yell\w*|roar\w*|scream\w*|sound ?waves?|knock\w*|shove\w*|push\w*|blasts?|gusts?|wind|hair ?dryers?|fans?|leaf ?blowers?)\b/i;
/** Birds that peck: a peck shoves (their one effect). */
const PECK_RE = /\b(?:chickens?|hens?|roosters?|geese|goose|turkeys?|peck\w*)\b/i;
const STATUS: Readonly<Record<string, RegExp>> = {
  push: new RegExp(`${HEAVY_RE.source}|${PECK_RE.source}`, 'i'),
  knockDown: HEAVY_RE,
  freeze: /\b(?:ice|icy|frost\w*|freez\w*|snow\w*|cold|fridges?|refrigerators?|frozen|glacier|yetis?|penguins?|polar|popsicles?|blizzard|winter|cryo\w*)\b/i,
  glue: /\b(?:sticky|stick\w*|glue\w*|goo\w*|slim\w*|honey|gum|tar|syrup|webs?|spider\w*|poop|poo|dung|jam|sap|mucus|snot|boogers?|spit\w*)\b/i,
  blind: /\b(?:blind\w*|flash\w*|disco|sun|camera|glitter|sand|pepper ?spray|strobe|light ?bulbs?|lasers? pointer)\b/i,
  confetti: /\b(?:confetti|party|celebrat\w*|birthday|pi[nñ]atas?|unicorns?|streamers?|parade)\b/i,
  critter: /\b(?:swarm\w*|bees|wasps|hornets|rats|mice|spiders|ants|critters?|chickens|frogs|bugs|insects|locusts|bats|snakes|piranhas)\b/i,
  heal: /\b(?:heal\w*|medic\w*|bandages?|potions?|health\w*|first aid|herbs?|life|vitamins?|doctor|nurse)\b/i,
  charm: /\b(?:love\w*|hearts?|charm\w*|cupid|flowers?|roses?|valentine|kiss\w*)\b/i,
  mark: /\b(?:mark\w*|targets?|paint\w*|tag\w*|emails?|mail|letters?|spot\w*|dogs?|puppy|bites?|cats?|kittens?|kitty|tigers?|lions?|scratch\w*|claws?|cact(?:us|i|uses)|spik\w*|thorn\w*|needles?|porcupines?|hedgehogs?|prickl\w*)\b/i,
  fear: /\b(?:scar\w*|fear\w*|ghosts?|skulls?|horror|yell\w*|scream\w*|roar\w*|shout\w*|howl\w*|clowns?|spooky|haunted)\b/i,
  stunDance: /\b(?:disco|danc\w*|music\w*|boogie|groov\w*|trombones?|guitars?|songs?|sing\w*|tunes?|stun\w*)\b/i,
  reveal: /\b(?:reveal\w*|radar|sonar|x[- ]?ray|eyes?|eyeballs?|see\w*|scan\w*)\b/i,
  launchEnemy: /\b(?:aliens?|ufos?|launch\w*|tornado\w*|geysers?|abduct\w*|yeet\w*)\b/i,
  dropPickup: /\b(?:money|cash|dollars?|coins?|loot|pi[nñ]atas?|treasure|gold)\b/i,
  burn: /\b(?:fire\w*|fiery|flam\w*|lava|burn\w*|hot|toasters?|dragons?|sun|torch\w*|candles?|magma|volcan\w*|chil(?:i|li)\w*|peppers?|embers?|blaz\w*|inferno|ovens?|matches|phoenix|hell\w*|molten|campfire|molotovs?|fireworks?|napalm|thermite|incendiar\w*|lasers?|saws?|chainsaws?|buzzsaws?|meteors?|rockets?)\b/i,
  shock: /\b(?:electr\w*|shock\w*|zap\w*|lightning|thunder\w*|robots?|batter(?:y|ies)|tesla|sparks?|volt\w*|eels?|taser|plasma|storm\w*)\b/i,
  summonPet: /\b(?:pets?|companions?|summon\w*|follow\w*|buddy|sidekicks?|tame\w*|fetch\w*|loyal)\b/i,
  slowEnemies: /\b(?:spaghetti|noodles?|pasta|macaroni|tangl\w*|webs?|tar|mud|honey|syrup|slow\w*|quicksand|molasses|poop|stink\w*|glue)\b/i,
};
/** Words that ask for a status outright (kept past INTRINSIC_MAX): a shout scares and shoves. */
const EXPLICIT: Readonly<Record<string, RegExp>> = {
  fear: /\b(?:scar\w*|fear\w*|frighten\w*|terrif\w*|spook\w*|shout\w*|yell\w*|scream\w*|roar\w*|howl\w*)\b/i,
  push: /\b(?:push\w*|knock\w*|shov\w*|blow\w* (?:away|back)|shout\w*|yell\w*|scream\w*|roar\w*|kick\w*|punch\w*)\b/i,
  knockDown: /\b(?:knock\w*|kick\w*|trip\w*|topple\w*)\b/i,
  freeze: /\b(?:freez\w*|frozen|ice|icy|frost\w*)\b/i,
  blind: /\bblind\w*\b/i, heal: /\bheal\w*\b/i, charm: /\bcharm\w*\b/i, glue: /\b(?:glue\w*|stick\w*|sticky)\b/i,
  stunDance: /\b(?:danc\w*|stun\w*)\b/i, slowEnemies: /\bslow\w*\b/i, mark: /\bmark\w*\b/i, confetti: /\bconfetti\b/i,
};
/** Flights a thing may bring only when the words ask for them, or when they are the thing's nature. */
const ASKED_FLIGHT: Readonly<Record<string, RegExp>> = {
  homing: /\b(?:hom\w*|stars?|seek\w*|track\w*|guid\w*|lock\w*|heat|chas\w*|follow\w*|smart|missiles?|rockets?|birds?|bees?|wasps?|hornets?|bats?|drones?|chickens?|cats?|dogs?|ghosts?|spirits?|souls?|eagles?|hawks?|owls?|pigeons?|crows?|fireflies|fairies|fairy|magic)\b/i,
  bouncing: /\b(?:\w*saws?|bounc\w*|ricochet\w*|boing\w*|balls?|discs?|disks?|coins?|saws?|blades?|frisbees?|pinballs?|chakrams?|mirrors?|rubber balls?|tennis|basketballs?|super ?balls?|springs?|jelly|slime)\b/i,
};

/**
 * Coordinator ruling (round 4): a typed object brings its look plus at most ONE unasked status, and only one
 * that is obviously its nature (STATUS); no homing or bounce unless asked or obvious (ASKED_FLIGHT). A signature
 * (signatures.ts: a poop launcher, a landmine) keeps its own.
 */
export function intrinsicOnly(r: Recipe, text: string): Recipe {
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')))) return r;
  const things = r.rules.filter((x) => x.of === 'thing');
  const thingy = things.length > 0 || r.projectile.model !== undefined || (r.projectile.glyph ?? '') !== '';
  if (!thingy) return r;
  const statuses = [...new Set(things.map((x) => x.effect.kind).filter((k) => k in STATUS))];
  const keep = new Set([...statuses.filter((k) => STATUS[k]!.test(text)).slice(0, INTRINSIC_MAX), ...statuses.filter((k) => EXPLICIT[k]?.test(text))]);
  const rules = r.rules.filter((x) => x.of !== 'thing' || !(x.effect.kind in STATUS) || keep.has(x.effect.kind));
  const flight = r.projectile.flight.filter((f) => !(f in ASKED_FLIGHT) || ASKED_FLIGHT[f]!.test(text));
  return { ...r, rules, projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } };
}

const PAYLOAD_RE = /\b(?:shoots?|fires?|(?:is|becomes?|turns\s+into)(?=\s+(?:a|an)\s)|drops?|throws?|launch(?:es)?|lays?|spawns?|releases?|leaves?|spits?)\s+(?:out\s+)?(?:a|an|some|one|two|three|\d+)?\s*([a-z]+(?:\s+[a-z]+)?)/i;
const PAYLOAD_STOP = /^(?:when|whenever|every|each|on|if|while|after|at|and|that|which|as|then|per|with|to|from)$/i;
/** Triggers a "shoots X <condition>" phrase can set (the gun's own firing ones are not conditions on a payload). */
const NOT_A_CONDITION = new Set(['onFire', 'onHit', 'onExpire', 'whileHeld', 'onBounce', 'always']);

async function conditionalPayload(r: Recipe, t: string, d: MatchDetail, read: Read): Promise<Recipe> {
  const low = t.toLowerCase().replace(/['’]/g, '');
  let cond: { trigger: Rule['trigger']; n?: number } | undefined;
  for (const c of CONDITIONS) {
    if (NOT_A_CONDITION.has(c.trigger)) continue;
    const m = c.re.exec(low);
    if (m) { cond = { trigger: c.trigger, ...(c.n ? { n: c.n(m) } : {}) }; break; }
  }
  const pm = PAYLOAD_RE.exec(low);
  if (!cond || !pm) return r;
  const thing = pm[1]!.split(/\s+/).filter((w, i, all) => !PAYLOAD_STOP.test(w) && all.slice(0, i).every((x) => !PAYLOAD_STOP.test(x))).join(' ');
  if (thing === '' || /^(?:shots?|bullets?|rounds?|it|them|faster|more)$/.test(thing)) return r;
  const child = normalize((await nested(() => read(thing))).recipe);
  const drawn = child.projectile.model !== undefined || (child.projectile.glyph ?? '') !== '';
  if (!drawn && !child.rules.length) return r;
  const has = r.rules.find((x) => x.trigger === cond!.trigger);
  let rules: Rule[];
  if (has && has.effect.kind === 'spawn') {
    rules = r.rules.map((x) => (x === has ? { ...x, effect: { ...x.effect, child } } : x));
  } else if (!has && r.rules.length < LIMITS.maxRules) {
    rules = [...r.rules, { trigger: cond.trigger, everyS: 1, ...(cond.n ? { n: cond.n } : {}),
      effect: { kind: 'spawn', power: 0.5, radius: 0, durationS: 0, count: 1, child } }];
  } else return r;
  let out: Recipe = { ...r, rules };
  // A weapon noun typed with it: the gun shoots as that weapon; the thing is the conditional payload only.
  const nouns = d.heard?.archetype ?? [];
  if (d.archetypeFound && nouns.length > 0 && drawn) {
    const gun = normalize((await nested(() => read(nouns.join(' ')))).recipe);
    out = { ...out, emitter: { ...gun.emitter }, projectile: { ...gun.projectile }, cls: gun.cls,
      rules: out.rules.filter((x) => x.of !== 'thing' || x.effect.kind === 'spawn') };
  }
  return out;
}

/** The thing's own effects, trimmed (see the header). Typed effects and the weapon's own are kept. */
export function trimThingRules(rules: readonly Rule[], text = ''): Rule[] {
  const typed = rules.some((r) => r.of === undefined);
  let things = rules.filter((r) => r.of === 'thing' && !(typed && ODD.has(r.effect.kind)));
  // A bomb's blast is not glue, whatever its goo looks like.
  if (BOMB_RE.test(text)) things = things.filter((r) => r.effect.kind !== 'glue');
  // Counted by kind (a blast on hit and on landing is one effect): odd statuses go first past ODD_MAX
  // kinds, and nothing past THING_MAX.
  const kinds = [...new Set(things.map((r) => r.effect.kind))];
  const plain = kinds.filter((k) => !ODD.has(k));
  const odd = kinds.filter((k) => ODD.has(k));
  const keep = new Set([...plain, ...odd.slice(0, Math.max(0, ODD_MAX - plain.length))].slice(0, THING_MAX));
  return rules.filter((r) => r.of !== 'thing' || (things.includes(r) && keep.has(r.effect.kind)));
}

/** The tidy pass on a fresh gun's reading (see the header). Never throws past its caller's try. */
export async function tidyNew(text: string, d: MatchDetail, read: Read): Promise<MatchDetail> {
  const t = text.trim();
  // A companion typed as the gun ("pet dog", "drone"): the creature fights beside you, called with a whistle or remote.
  if (depth === 0) {
    const plainText = withoutRename(t);
    const c = companionIn(plainText, d);
    if (c) {
      const owned = new Set(c.words);
      const restText = plainText.toLowerCase().replace(/['’]/g, '').replace(COMPANION_REST, ' ').split(/\s+/)
        .filter((w) => w !== '' && !owned.has(w)).join(' ').replace(/^(?:(?:a|an|the|that|which|who|and|gun|weapon)\b\s*)+$/, '').trim();
      const rest = /[a-z]{3,}/.test(restText.replace(/\b(?:that|which|who|and|gun|weapon|with|the|an?)\b/g, '')) ? (await nested(() => read(restText))).recipe : null;
      let recipe = companionGun(c, rest, d.recipe);
      if (plainText !== t) recipe = { ...recipe, look: { ...recipe.look, name: d.recipe.look.name } };
      recipe = normalize(recipe);
      recipe.description = describe(recipe);
      return { ...d, recipe, defaultName: recipe.look.name, readParts: true, kindWord: true, themed: undefined };
    }
    // "assault rifle with a pet cat", "katana with a pet dragon": the weapon fires (or swings) as usual and the
    // creature fights beside it. The creature is not the shot, and its own traits (a dragon's burn) are not the gun's.
    const pet = d.recipe.rules.some((x) => x.effect.kind === 'summonPet') ? petBeside(plainText) : undefined;
    const before = /^(.+?)\s+(?:with|plus|and)\b/.exec(plainText.toLowerCase())?.[1]?.replace(/^(?:an?|the|my)\s+/, '').trim() ?? '';
    const cap = (w: string) => w.split(' ').map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');
    const base = (d.heard?.archetype ?? []).join(' ') || (/^[a-z]+(?: [a-z]+)?$/.test(before) ? before : '');
    if (pet && base) {
      const p = d.recipe.projectile;
      const last = pet.split(' ').at(-1)!;
      const shotIsPet = (p.shape === 'glyph' && p.glyph === (GLYPHS[last] ?? p.glyph)) || p.thing === last || p.thing === pet;
      const t0 = plainText.toLowerCase();
      const flight = p.flight.filter((f) => f !== 'homing' || /\b(?:hom|seek|track|corner)/.test(t0));
      let recipe = normalize({ ...d.recipe,
        rules: shotIsPet ? d.recipe.rules.filter((x) => x.of !== 'thing') : d.recipe.rules,
        projectile: shotIsPet ? { ...p, shape: p.shape === 'glyph' ? 'sphere' : p.shape, glyph: '', thing: undefined, model: undefined, flight: flight.length > 0 ? flight : ['straight'] } : p,
        look: { ...d.recipe.look, companion: pet, ...(plainText === t ? { name: `Pet ${cap(pet)} ${cap(base)}` } : {}) } });
      recipe.description = describe(recipe);
      d = { ...d, recipe, defaultName: recipe.look.name };
    }
    // "pistol with a drone": the drone fights beside the gun (not a homing shot).
    const machine = !pet && base ? machineBeside(plainText) : undefined;
    if (machine) {
      const t0 = plainText.toLowerCase();
      const flight = d.recipe.projectile.flight.filter((f) => f !== 'homing' || /\b(?:hom|seek|track|corner)/.test(t0));
      const has = d.recipe.rules.some((x) => x.effect.kind === machine.kind);
      const rules = has ? d.recipe.rules : [fx(machine.kind, 'onRoomStart', { power: 0.6, durationS: 10 }), ...d.recipe.rules].slice(0, LIMITS.maxRules);
      const named = plainText === t && !has ? { name: `${cap(machine.creature)} ${cap(base)}` } : {};
      let recipe = normalize({ ...d.recipe, rules,
        projectile: { ...d.recipe.projectile, flight: flight.length > 0 ? flight : ['straight'] },
        look: { ...d.recipe.look, companion: machine.creature, ...named } });
      recipe.description = describe(recipe);
      d = { ...d, recipe, defaultName: recipe.look.name };
    }
  }
  let r: Recipe = { ...d.recipe, rules: trimThingRules(d.recipe.rules, t) };

  // "anvil cannon": a thing before a weapon noun that the readers dropped is the weapon's shot.
  const nouns = d.heard?.archetype ?? [];
  if (d.archetypeFound && r.rules.length === 0 && r.projectile.model === undefined && nouns.length > 0 && depth === 0) {
    const all = t.toLowerCase().split(/\s+/);
    const rest = all.filter((w) => !nouns.includes(w) && !/^(?:an?|the)$/.test(w)).join(' ');
    // Only a reading of fewer words, once (a typo'd noun, "pistl", is not in `nouns` as typed).
    if (/^[a-z]+(?: [a-z]+)?$/.test(rest) && rest.split(' ').length < all.length) {
      const thing = (await nested(() => read(rest))).recipe;
      if (thing.projectile.model !== undefined && thing.rules.length > 0) {
        r = { ...r, rules: thing.rules.map((x) => ({ ...x, of: 'thing' as const })),
          projectile: { ...r.projectile, model: thing.projectile.model, shape: thing.projectile.shape, glyph: thing.projectile.glyph } };
      }
    }
  }

  // X made of Y: X's shape, Y's effects (and what the player typed).
  const m = MADE_OF_RE.exec(t);
  if (m && r.emitter.kind !== 'melee' && depth === 0) {
    const y = (await nested(() => read(m[2]!))).recipe;
    const ys = new Set(y.rules.map((x) => `${x.trigger}:${x.effect.kind}`));
    const rules = r.rules.filter((x) => x.of !== 'thing' || ys.has(`${x.trigger}:${x.effect.kind}`));
    for (const x of y.rules) {
      if (rules.length >= LIMITS.maxRules) break;
      if (!rules.some((z) => z.trigger === x.trigger && z.effect.kind === x.effect.kind)) rules.push({ ...x, of: 'thing' });
    }
    r = { ...r, rules };
  }

  // "shoots in a circle around me": a ring of shots, not orbiting ones (and not a guessed word's rule).
  if (RING_RE.test(t) && r.emitter.kind !== 'melee' && r.emitter.kind !== 'beam' && r.emitter.kind !== 'stream') {
    const rules = r.rules.filter((x) => !(x.effect.kind === 'thorns' && !/\b(?:thorns?|spik\w*)\b/i.test(t)) && !(x.effect.kind === 'spawn' && x.trigger === 'onFire' && !/\b(?:spawn\w*|split\w*|smaller|mini)\b/i.test(t)));
    const flight = r.projectile.flight.filter((f) => f !== 'orbiting' || /\borbit/i.test(t));
    const named = r.look.name.split(' ').filter((w) => !/^(?:orbiting|around|circle|ring)$/i.test(w));
    const name = named.length === 0 || (named.length === 1 && /^gun$/i.test(named[0]!)) ? 'Ring Gun' : `Ring ${named.join(' ')}`;
    r = { ...r, rules, look: { ...r.look, name }, emitter: { ...r.emitter, ring: 1, count: Math.max(r.emitter.count, RING_COUNT) },
      projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } };
  }

  // "shoots a heart when I land", "every 5th shot fires a nuke", "drops a landmine every third shot": the
  // thing comes out when the condition happens (a spawn with the thing as its child); the gun stays the gun.
  if (depth === 0) r = await conditionalPayload(r, t, d, read);

  // One intrinsic effect per typed object (the ruling above).
  if (depth === 0) r = intrinsicOnly(r, t);
  // A text that names only a thing: one effect of it, whatever the readers stacked up (oneeffect.ts).
  r = oneThingEffect(r, t);

  // A drone on its own is a drone that fights for you ("shoots drones" stays a drone shot).
  if (DRONE_RE.test(t) && !r.rules.some((x) => x.effect.kind === 'summonDrone') && r.rules.length < LIMITS.maxRules) {
    r = { ...r, rules: [...r.rules, fx('summonDrone', 'onRoomStart', { durationS: 20 })] };
  }

  // Look words on the gun itself, as the edits set them.
  const look = { ...r.look };
  if (GLOW_RE.test(t)) { look.glow = 1; look.trail = look.trail ?? 'sparkle'; }
  if (SILENT_RE.test(t)) { look.silent = 1; look.sound = 'pew'; if (look.recoil === 'heavy') look.recoil = 'snap'; }
  if (BIG_RE.test(t)) look.scale = Math.min(LIMITS.scale[1], BIG_SCALE);
  else if (SMALL_RE.test(t)) look.scale = Math.max(LIMITS.scale[0], SMALL_SCALE);

  // The name: no verbs, no look words, a big idea by its own name.
  const ws = look.name.split(' ').filter((w) => w !== '');
  const kept = ws.filter((w) => !VERB_NAME.test(w) && !LOOK_NAME.test(w));
  if (kept.length > 0) look.name = kept.join(' ');
  const idea = IDEA_NAMES.find(([re]) => re.test(t));
  if (idea && !look.name.includes(idea[1])) look.name = idea[1];
  r = { ...r, look };

  // A party gun hits softly; a mine thrown out flies out.
  if (r.rules.some((x) => x.effect.kind === 'confetti') && !/\b(?:damage|deadly|lethal|powerful|strong)\b/i.test(t)) {
    r = { ...r, projectile: { ...r.projectile, damage: Math.min(r.projectile.damage, PARTY_DAMAGE) } };
  }
  if (MINES_OUT_RE.test(t)) {
    const { trap: _trap, ...emitter } = r.emitter;
    r = { ...r, emitter, projectile: { ...r.projectile, speed: Math.max(r.projectile.speed, THROWN_SPEED) } };
  }
  return { ...d, recipe: normalize(r) };
}
