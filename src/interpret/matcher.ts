// Rule-and-lexicon interpreter: free text → Recipe, with no language model.
// It is the fallback path and the first gun a new player sees.
// Deterministic for the same text and options: no randomness, no clock, no DOM.
//
// Pipeline: tokenize → structure rules on the whole text ("fires smaller X" spawn,
// "shoots 5 X" count) → split into clauses → condition phrases per clause ("when I
// jump" → whenAirborne) → longest-first phrase matching against ARCHETYPES and
// LEXICON → optional embedder for words nothing matched → merge onto STARTER (or
// onto `previous` as an edit) → look (name, colours, glyph) → normalize.

import { applyEdit, type RecipeEdit } from '../recipe/edit';
import {
  LIMITS, STARTER, normalize, type Emitter, type Flight, type Look, type Projectile, type Recipe, type Rule, type Trigger,
} from '../recipe/schema';
import { BEAM_LIFE_S } from '../sim/sim';
import {
  AIRSTRIKE, AIRSTRIKE_SHELLS, ARCHETYPES, DESPERATE, GLYPHS, GUN_WORDS, LEXICON, ORBIT, THEME_GLYPHS, THEME_LOOKS, WALLS, fx,
  type LexiconEntry,
} from './lexicon';
import { SYNONYMS, buildIndex, correctTypo, editDistance, guessFor, readWord, stems } from './ladder';
import { CLASS_BOUNDS } from '../balance/classes';
import { typedName } from './typedname';
import { EFFECT_ADJ, FLIGHT_ADJ, NAMER_WORDS, shortName, singular, type NameParts } from './name';
import { applyStats, readStats, type StatChange } from './stats';
import { mechanicsOf, meleeBody, onlyFiller as onlyMechanicFiller, plainEffects } from './mechanics';
import { readIntent, shortTypo, type IntentNote } from './intent';
import { inWordList, loadWords } from './words';
import { adjClass } from './adjectives';
import { creatureFlight, letLoose, withCritter } from './creatures';
import { thingColours, thingOfName } from './oneeffect';
import { EFFECT_FLIGHTS, traceToWords } from './trace';
import { shapedAs, withFrame, containerAs } from './frame';
import { describe } from '../recipe/describe';

export { LEXICON, NAMER_WORDS };

export type Embedder = (texts: string[]) => Promise<number[][]>;
/** `guess: false` leaves words nothing read unguessed (the model's tags read them instead; see interpret). */
/** `plainEdit`: read an edit as parts only, without the edit layer (edits.ts); the edit layer itself sets it. */
export interface MatchOptions { previous?: Recipe; embed?: Embedder; guess?: boolean; plainEdit?: boolean;
  /** Creatures let loose were read already (matchDetailed letLoose): read the rest as it is. */
  loose?: boolean }

/** The gun's damage, fire rate, shot size and speed: the numbers the tagger's knobs scale. */
export interface KnobStats { damage: number; rate: number; size: number; speed: number }

/**
 * What the matcher made of the text. `coverage` is understood content words / content
 * words (0-1; 1 when the text has none). The optional fields are for mergeTags, which
 * does not see the text:
 * - `colourWord`: a word in the text set the gun's colour.
 * - `archetypeStats`: the knob numbers before any word changed them (the weapon noun's
 *   values on STARTER, or the previous gun's in an edit).
 * - `nestingCue`: the text has a word that says shots release other things (NESTING_CUES).
 * - `defaultName`: the name the matcher gives a fresh gun from the text; absent in an edit.
 * - `themed`: the text had nothing mechanical, so its look and its one rule are the
 *   matcher's fallback theme (see THEME_EFFECTS); tags replace them.
 * - `kindWord`: a word in the text (a weapon noun or a part such as "bomb" or "beam")
 *   set how the gun fires; the tags never change it.
 * - `unreadWords`, `readNotes`: see below; coverage counts the ladder's synonyms, stems
 *   and typos as understood, never its guesses.
 * - `readParts`: the matcher read at least one part of a gun (a phrase, a child, a shot
 *   count, a wall or desperation phrase, a name) from the text. In an edit the tags then
 *   add nothing: what the change says, the matcher built.
 */
export interface MatchDetail {
  recipe: Recipe; archetypeFound: boolean; coverage: number;
  colourWord?: boolean; archetypeStats?: KnobStats; nestingCue?: boolean; defaultName?: string; themed?: boolean;
  kindWord?: boolean; readParts?: boolean;
  /** Words nothing read. Always empty: the coverage ladder reads every word (kept so callers can check). */
  unreadWords: string[];
  /** How words outside the lexicon were read ("frigid → ice", "zesty → homing (guess)") and parts the rule cap dropped. */
  readNotes: string[];
  /**
   * The typed words the top level read as a part (a phrase, a synonym, a stem or a typo; never a guess), and
   * which of them are a weapon noun. For the concept merge (concept.ts): explicit words beat inferred ones.
   */
  heard?: { words: string[]; archetype: string[] };
  /** An edit that changed nothing: what to tell the player ("no change: already homing"). */
  noChange?: string;
  /** A made-up word seeded the gun (concept.ts seeded, seeded.ts): its delivery is the word's, not a firing word's. */
  seeded?: string;
  /** Stat edits read before the rest ("faster reload": stats.ts), in the order typed, and what each changed. */
  statChanges?: StatChange[];
  /** What the intent pass (intent.ts) took out or rewrote, for the readback. */
  intent?: IntentNote[];
}

/** Words and phrases that say shots release other shots or things. */
export const NESTING_CUES: readonly string[] = [
  'shoot', 'shoots', 'fire', 'fires', 'release', 'releases', 'split', 'splits', 'burst', 'bursts', 'spawn', 'spawns',
  'drop', 'drops', 'spit', 'spits', 'make', 'makes', 'create', 'creates', 'turn into', 'turns into', 'become', 'becomes',
  'full of', 'filled with',
];

function hasNestingCue(text: string): boolean {
  const joined = ` ${tokenize(text).join(' ')} `;
  return NESTING_CUES.some((cue) => joined.includes(` ${cue} `));
}

/** Characters and tokens read from the prompt; the rest is ignored. */
const MAX_CHARS = 1000;
const MAX_TOKENS = 200;
const EMBED_MIN_COSINE = 0.45;
const EMBED_MAX_WORDS = 16;
const CHILD_SCALE = 0.5;
/** Every beam reaches at least this far: its speed is raised to BEAM_REACH_M / BEAM_LIFE_S. */
const BEAM_REACH_M = 12.75;
/** A gun that fires one shot at a time never has a wider cone than this. */
const SINGLE_MAX_SPREAD_DEG = 8;
/** An orbiting satellite lives this long. */
const SATELLITE_LIFE_S = 3;
/** Size of the shot a "the last bullet is huge" rule fires, when the word gives none. */
const BIG_SHOT_SIZE = 0.45;
/** An airstrike's falling shot: at least this size, speed and life, with this blast. */
const STRIKE_MIN_SIZE = 0.3;
const STRIKE_MIN_SPEED = 30;
const STRIKE_MIN_LIFE_S = 3;
const STRIKE_BLAST = { power: 0.5, radius: 3 } as const;
/** Desperation a "the lower my health" phrase gives (see Emitter.desperation). */
const DESPERATION = 0.6;
/**
 * "Faster the lower my health", "hits harder as I get hurt", "last stand": the gun
 * scales with missing health (Emitter.desperation). Read on the whole text before
 * clauses and conditions, and its words removed, so "faster" here is not shot speed.
 */
const DESPERATION_RE = new RegExp(String.raw`\b(?:(?:shoots|shoot|fires|fire|hits|hit|gets|get|deals|does|grows|becomes|is)\s+)?`
  + String.raw`(?:(?:faster|harder|stronger|quicker|deadlier|more\s+damage|more\s+powerful)\s+(?:and\s+(?:faster|harder|stronger|quicker|deadlier)\s+)?)?`
  + String.raw`(?:the\s+(?:lower|less|weaker)\s+(?:my|your|the\s+players?|our)?\s*(?:health|hp|life)(?:\s+(?:is|gets|goes))?`
  + String.raw`|the\s+closer\s+(?:i\s+am\s+|you\s+are\s+)?to\s+death|the\s+more\s+(?:hurt|damaged|wounded)\s+(?:i|you)\s+(?:am|are|get)`
  + String.raw`|the\s+more\s+damage\s+(?:i|you)\s+(?:take|have\s+taken)|as\s+(?:i|you)\s+(?:get|am|are)\s+(?:hurt|damaged|weaker|wounded)`
  + String.raw`|with\s+missing\s+health|missing\s+health|desperat\w*|last\s+stand)\b`);
/** A number of seconds: "1.5", "one", "half a", "a" (one). */
const SECONDS_NUM = String.raw`(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|half\s+a|a|an)`;
const SECONDS_UNIT = String.raw`\s*(?:-\s*)?(?:seconds?|secs?|s)\b`;
/**
 * Explicit times: "charges for one second", "a 2 second charge", "reloads in half a second", "3 s reload".
 * Group 1 (or 2) is the number. Read on the whole text and the number words removed (the charge or
 * reload word stays for the phrase that reads it), so "one second" is a quantity, never a guessed part.
 */
const CHARGE_TIME_RE = new RegExp(String.raw`\b(?:(?:charg\w*|winds?\s+up|winding\s+up|spins?\s+up)\s+(?:up\s+)?(?:for|in|over|after|takes|taking)?\s*(?:about\s+|around\s+|exactly\s+)?${SECONDS_NUM}${SECONDS_UNIT}`
  + String.raw`|${SECONDS_NUM}${SECONDS_UNIT}\s+(?:of\s+)?(?:charge|charging|wind\s+up|windup|charge\s+up))`);
const RELOAD_TIME_RE = new RegExp(String.raw`\b(?:reload\w*\s+(?:takes\s+|in\s+|for\s+|of\s+)?(?:only\s+|just\s+|about\s+)?${SECONDS_NUM}${SECONDS_UNIT}`
  + String.raw`|${SECONDS_NUM}${SECONDS_UNIT}\s+reload\w*)`);
function secondsOf(word: string): number {
  if (word === 'a' || word === 'an') return 1;
  if (/^half\s+a$/.test(word)) return 0.5;
  return parseNumber(word) ?? 1;
}

/**
 * Through walls: "pierces walls", "goes through walls", "ignores cover", "through walls and
 * enemies", "pierces enemies and walls". Phasing, plus piercing when enemies are named with
 * the walls. Read on the whole text before clauses (an "and" inside it would split it) and
 * its words removed. Groups 1 and 2: an enemies word before or after the walls.
 */
const WALLS_RE = new RegExp(String.raw`\b(?:(?:pierc\w*|penetrat\w*|ignor\w*|phas\w*|clips?|noclips?)\s+(?:right\s+)?(?:through\s+|thru\s+)?`
  + String.raw`|(?:(?:goes|go|going|passes|pass|passing|flies|fly|flying|travels?|travell?ing|cuts?|punch\w*|blasts?|shoots?|fires?|slips?|moves?)\s+)?`
  + String.raw`(?:right\s+)?(?:through|thru)\s+)(?:(enem\w+|everything|everyone|targets?|bodies|people|them)\s+(?:and|plus)\s+)?`
  + String.raw`(?:the\s+|solid\s+|any\s+|all\s+)?(?:walls?|cover|obstacles?)`
  + String.raw`(?:\s+(?:and|plus)\s+(?:the\s+|any\s+|all\s+)?(enem\w+|targets?|bodies|people|them|everything|everyone))?\b`);
/**
 * "call it X", "name it X", "rename it to X", "named X", "called X": the gun's name, read from
 * the text as typed and taken out before anything else reads it. "called down", "called in"
 * are an airstrike, not a name.
 */
const RENAME_RE = new RegExp(String.raw`\b(?:(?:call|name|rename)\s+(?:it|this|the\s+gun|my\s+gun)(?:\s+to)?|rename\s+to|named|called)\s+["“']?`
  + String.raw`(?!(?:down|in|out|up|upon|from|for|an?)\b)([\p{L}\p{N}][\p{L}\p{N}'’\- ]*?)["”']?\s*`
  + String.raw`(?=$|[,.;!?\n]|\s(?:that|which|and|with|who|but)\b)`, 'iu');
/**
 * Whole-text rewrites run before tokenizing: sentences whose words would otherwise be read
 * piece by piece into the wrong thing ("enemies explode when they die" is not an explosion
 * when the shot ends). Each turns its match into words the lexicon reads.
 */
/** The element an effect makes a gun (B9: a typed element replaces the weapon's own). */
const ELEMENT_KIND: Partial<Record<string, string>> = { burn: 'fire', freeze: 'ice', shatter: 'ice', shock: 'shock', poison: 'poison' };

export const REWRITES: readonly [RegExp, string][] = [
  // "never stops", "nonstop", "doesn't stop firing": it never has to reload.
  [/\b(?:(?:never|doesn'?t|does\s+not|won'?t|will\s+not|can'?t)\s+(?:ever\s+)?stops?(?:\s+(?:firing|shooting))?|non[\s-]?stop)\b/gi, 'never reloads'],
  [/\b(?:(?:the\s+)?(?:enemies|they|targets|bodies|foes|monsters)\s+)?(?:explode|blow\s+up|burst|pop)\s+(?:when|after|once|as|if)\s+(?:they|enemies|it|targets)\s+(?:die|dies|are\s+killed|get\s+killed|is\s+killed)\b/gi,
    'corpse explosion'],
  [/\b(?:enemies|they|targets)\s+(?:explode|blow\s+up)\s+on\s+death\b/gi, 'corpse explosion'],
  [/\bheadshots?\s+(give|gives|grant|grants|heal|heals|refill|refills|reset|resets|make|makes|charge|charges)\b/gi, 'on headshot $1'],
  [/\btime\s+(?:only\s+)?moves\s+(?:only\s+)?when\s+(?:i|you)\s+move\b/gi, 'freeze time when i stand still'],
  [/\b(?:slow|slows)\s+(?:everyone|everybody|everything|all\s+enemies|the\s+enemies|enemies|them)(?:\s+down)?\b/gi, 'slow enemies'],
  [/\b(?:enemies|they|targets|everyone)\s+(?:move|moves|walk|walks|run|runs|are)\s+(?:slower|slowly|slow)\b/gi, 'slow enemies'],
  [/\b(?:gives?|grants?)\s+me\s+(?:a\s+)?(?:speed\s+boost|burst\s+of\s+speed|speed)\b/gi, 'speed boost'],
  [/\b(?:makes?|lets?)\s+me\s+(?:run|move|go|walk)\s+(?:faster|quicker|fast)\b/gi, 'makes me faster'],
  [/\bturns?\s+(?:enemies|them|targets|people)\s+into\s+(?:a\s+|an\s+)?(?:frogs?|sheep|chickens?|toads?|critters?|ducks?|bunn(?:y|ies)|rabbits?|pigs?|cats?)\b/gi, 'polymorph'],
  [/\b(?:makes?|make)\s+(?:enemies|them|targets|everyone)\s+(?:dance|boogie|groove)\b/gi, 'makes enemies dance'],
  [/\b(?:makes?|make)\s+(?:enemies|them|targets)\s+(?:run\s+away|flee|scared|afraid)\b/gi, 'fear'],
  [/\bgo(?:es)?\s+b+r{2,}\b|\bb+r{3,}\b/gi, 'rapid fire'],
  // "fires super fast" is the fire rate; "fires fast bullets" stays the shots' speed.
  [/\b(?:fires?|shoots?|firing|shooting)\s+(?:super\s+|really\s+|very\s+|so\s+|crazy\s+|insanely\s+|ultra\s+)?(?:fast|quickly|rapidly)\b(?!\s+(?:bullets?|shots?|projectiles?|rounds?|missiles?|rockets?|arrows?))/gi, 'rapid fire'],
  // "… while I move faster": the player moves faster (a clause of its own), not the gun firing faster while moving.
  [/\b(?:while|and|as)\s+(?:i|you)\s+(?:move|run|walk|go)\s+(?:faster|quicker)\b/gi, ', makes me faster'],
  // "when I double jump": a jump trigger, and the double jump itself.
  [/\b(when|whenever|every\s+time|each\s+time|if)\s+(i|you)\s+(?:double[- ]?jumps?|air[- ]?jumps?|mid[- ]?air\s+jumps?|jumps?\s+in\s+mid[- ]?air|jumps?\s+again\s+in\s+the\s+air)\b/gi, '$1 $2 double jump, double jump'],
  // Around corners: the shots steer to the target.
  [/\b(?:shoots?|fires?|goes|go|curves?|bends?|turns?)\s+(?:around|round)\s+(?:corners?|walls?|cover|obstacles?)\b/gi, 'homing'],
  [/\b(?:throws?|launch(?:es)?|knocks?|tosses|sends?|flings?|yeets?)\s+(?:enemies|them|targets|people|everyone)\s+(?:up\s+)?(?:into|in)\s+the\s+air\b/gi, 'uppercut'],
  [/^\s*(?:new|new\s+gun|change|edit|update)\s*:\s*/i, ''],
  // A companion "that attacks" is the companion, not a burn ("pet dog that attacks").
  [/\b(pets?|dogs?|cats?|wolf|wolves|drones?|turrets?|minions?|companions?|buddy|sidekick|hounds?)\s+(?:that|which|who|to)\s+(?:attacks?|fights?|helps?(?:\s+me)?|bites?)(?:\s+(?:enemies|them|for\s+me))?\b/gi, '$1'],
  // Calling animals to fight: a pet ("summons wolves").
  [/\b(?:summons?|summoning|calls?|spawns?)\s+(?:a\s+|an\s+|some\s+)?(?:pack\s+of\s+)?(?:wolf|wolves|dogs?|hounds?|cats?|bears?)\b/gi, 'pet wolf'],
  // Following the crosshair: the shots steer.
  [/\b(?:that\s+|which\s+)?(?:follows?|tracks?|chases?)\s+(?:my|the|your)\s+(?:crosshairs?|cursor|reticle|aim)\b|\bgoes\s+where\s+(?:i|you)\s+aim\b/gi, 'homing'],
  // Mines thrown out: a lobbed mine ("mines at range instead of at my feet").
  [/\b(mines?|landmines?)\s+(?:at\s+(?:a\s+)?(?:range|distance)|far\s+away|i\s+can\s+throw)(?:\s+instead\s+of\s+(?:at\s+)?(?:my|your)\s+feet)?\b/gi, 'thrown sticky grenade $1'],
  [/\b(?:shoots?|fires?)\s+(?:backwards?|behind\s+(?:me|you)|both\s+ways|forwards?\s+and\s+backwards?)(?:\s+too|\s+as\s+well)?\b/gi, 'shoots backwards'],
];

/** A name a rename sets is at most this long. */
const RENAME_MAX = 28;
/** Clause punctuation becomes this token. */
const BREAK = '|';
/** Prefix of the token that stands in for a spawn clause. */
const SPAWN = '\u0000spawn';

// ── Word lists ───────────────────────────────────────────────────────────────

const words = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean));

/** Verbs that introduce what the gun fires. */
const SHOOT_VERBS = words('fires shoots shoot launches launch spits spit throws spawns spawn releases summons deploys');
/** Before "fire", these make it the verb, not the element ("ice and fire" stays the element). */
const FIRE_VERB_LEAD = words('that which it they to can will cease open');
/** Shoot verbs that never match a phrase by plural ("fires" is not "fire"); exact phrases like "fires faster" still match. */
const VERB_ONLY = words('fires shoots shoot spits spit');
/** Between a shoot verb and what it shoots. */
const QUANTIFIERS = words('a an some more even many lots of other extra several few couple multiple its own');
const SMALL_ADJ = words('smaller tiny tinier mini little littler baby miniature small micro smol lil');
/** Words that end the "what it shoots" phrase. */
const OBJECT_STOP = words('and when while if whenever every each but then also plus on after until so once as');
/** A shoot verb followed by one of these is not followed by a thing being shot. */
const NOT_AN_OBJECT = words('like as at from faster slower fast slow quickly rapidly back out through into toward towards around up down off over it');
/** Clause separators (dropped). */
const SEPARATORS = words('and that which but then plus also who so');
/** Before a shoot verb, these make what it shoots an extra ("also shoots a rocket"), released rather than fired. */
const ALSO = words('also plus sometimes occasionally additionally randomly');
/** Before a weapon noun in an edit, it is a likeness ("looks like a shotgun"), not the gun. */
const LIKENESS = words('like as resembles resembling resemble looks look looking style styled shaped themed sounds sound similar kinda sorta');
/** After a weapon noun in an edit, it names a part ("shotgun shells", "sniper scope"), not the gun. */
const PART_NOUNS = words(`shell shells round rounds ammo bullet bullets slug slugs cartridge cartridges casing casings scope scopes barrel
  barrels stock sight sights mag mags magazine magazines clip clips sound sounds noise skin skins style attachment attachments mode
  grip muzzle recoil reload damage paint`);
const NEGATIONS = words('no not dont doesnt never without non remove removes stop stops rid lose nothing none cant cannot wont isnt arent nor minus disable');
/** Skipped when looking back from a phrase for a negation or intensifier. */
const FILLERS = words('the a an of any more its it them those these my your their bullets shots');
const INTENSIFIERS = words('very super extremely really insanely ultra mega hyper incredibly absurdly ridiculously crazy so too way extra totally completely absolutely utterly entirely truly seriously');
const DIMINISHERS = words('slightly somewhat kinda kind bit barely');
const COUNT_NOUNS = words('bullet shot pellet projectile round laser arrow missile rocket ball at bullets shots pellets projectiles rounds lasers arrows missiles rockets balls needle needles dart darts nail nails spike spikes shuriken shurikens');
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  twenty: 20, fifty: 50, hundred: 100, dozen: 12, couple: 2, few: 3, several: 4,
};
/**
 * Words that carry no idea of their own. Coverage counts content words: tokens that are
 * not stop words, numbers, weapon words (GUN_WORDS) or shoot verbs.
 */
const STOPWORDS = words(`
  a an the that which who whom whose it its i im ive id me my mine myself you your yours we us our they them their this these those
  is are was were be been being am do does did doing done have has had having will would can could should shall may might must
  to of in on at by for from with without into onto out up down over under about as than then so too very really just also and or
  but if when while whenever every each all any some more most less much many few no not nor only own same such there here where
  what whatever why how make makes made making get gets got let lets now please want wanted like likes give gives go goes going
  one ones thing things stuff something anything everything someone everyone enemy enemies bullet bullets shot shots projectile
  projectiles round rounds ammo shoots shoot shooting firing fires launches spits throws uses use using kind sort type lot lots bit
  way ways time times basically literally actually kinda sorta super extremely insanely ultra hyper again even still always never
  hit hits hitting whatever whoever whenever them add adds added call calls calling summon summoning behind put puts putting once away
  deal deals dealing dealt cool coolest best greatest awesome epic neat nice amazing ever honestly`);

// ── Conditions ───────────────────────────────────────────────────────────────

interface Condition {
  trigger: Trigger; re: RegExp; example: string; everyS?: (m: RegExpExecArray) => number;
  /** everyNthShot: which shot ("every 3rd shot" → 3). */
  n?: (m: RegExpExecArray) => number;
}

const ORDINALS: Record<string, number> = {
  other: 2, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, twentieth: 20,
};

function parseNumber(s: string | undefined): number | undefined {
  if (s === undefined) return undefined;
  const n = Number(s);
  if (Number.isFinite(n)) return n;
  return NUMBER_WORDS[s];
}

/**
 * Phrases that set when a clause's effects happen. The first match in a clause wins;
 * order matters where phrases overlap. Each `example` must produce its trigger.
 */
export const CONDITIONS: readonly Condition[] = [
  // Player events and states first: "when I dash", "when I land", "while I stand still".
  { trigger: 'onDash', example: 'drops mines behind me when I dash',
    re: /\b(?:(?:when|whenever|while|as|after|if|every\s+time|each\s+time)\s+(?:i|you)\s+(?:dash|dashes|dashing|dodge|dodges|dodging|roll|rolls|rolling)|on\s+(?:a\s+|each\s+|every\s+)?(?:dash|dodge)|(?:each|every|per|after\s+a|after\s+each)\s+(?:dash|dodge))\b/ },
  { trigger: 'onLand', example: 'shockwave when I land',
    re: /\b(?:(?:when|whenever|as|after|if|every\s+time|each\s+time|once)\s+(?:i|you)\s+(?:(?:land|lands|landing)(?!\s+(?:a|an|the|my)?\s*(?:kills?|hits?|headshots?|shots?|blows?|punch\w*|crits?)\b)|hit\s+the\s+ground|touch\s+down|touches\s+down)|on\s+(?:my\s+)?(?:touchdown|touch\s+down)|(?:each|every|on)\s+landing\s+(?:from|after)\s+a\s+jump)\b/ },
  // A jump in the air (the sim's doubleJump event): before the plain jump, which would read its "jump".
  { trigger: 'onDoubleJump', example: 'explodes when I double jump',
    re: /\b(?:(?:when|whenever|as|after|if|every\s+time|each\s+time)\s+(?:i|you)\s+double\s+jump|(?:on|each|every|per|with\s+each|with\s+every)\s+(?:double|air|mid[- ]?air)\s+jump)\b/ },
  { trigger: 'onJump', example: 'heals me every time I jump',
    re: /\b(?:(?:every|each)\s+time\s+(?:i|you)\s+(?:jump|jumps|hop|hops)|(?:on|each|every|per|with\s+each|with\s+every)\s+(?:jump|hop)|(?:when|whenever|as)\s+(?:i|you)\s+(?:start\s+a\s+jump|hop|hops|leave\s+the\s+ground))\b/ },
  { trigger: 'whileSliding', example: 'burns enemies while I slide',
    re: /\b(?:while\s+(?:i\s+am\s+|im\s+|i\s+)?(?:slide|slides|sliding)|during\s+(?:a\s+)?slides?)\b/ },
  { trigger: 'onSlide', example: 'freezes enemies when I slide',
    re: /\b(?:(?:when|whenever|as|after|if|every\s+time|each\s+time)\s+(?:i|you)\s+(?:slide|slides|crouch\s+slide)|on\s+(?:a\s+|each\s+)?slide|(?:each|every)\s+slide)\b/ },
  // Crouching without a slide (the slide phrases above take "crouch slide").
  { trigger: 'whileCrouching', example: 'heals me while crouching',
    re: /\b(?:(?:while|as\s+long\s+as)\s+(?:i\s+am\s+|im\s+|i\s+|you\s+are\s+|you\s+)?(?:crouch|crouches|crouching|crouched|ducking|duck|sneaking|sneak)|(?:when|if|whenever)\s+(?:i\s+am\s+|im\s+|you\s+are\s+)?(?:crouching|crouched|ducking|sneaking)|(?:when|while)\s+crouched)\b/ },
  // Aiming down sights (right mouse): "while aiming", "when I aim", "while scoped in", "while ADS".
  { trigger: 'whileAiming', example: 'makes me faster while aiming',
    re: /\b(?:(?:while|when|whenever|as\s+long\s+as|if)\s+(?:i\s+am\s+|im\s+|i\s+|you\s+are\s+|you\s+)?(?:aiming|aim|ads(?:ing)?|scoped(?:\s+in)?|scoping(?:\s+in)?|zoomed(?:\s+in)?|zooming(?:\s+in)?)(?:\s+down\s+(?:the\s+)?sights?)?|(?:while|when)\s+(?:aiming|aimed|scoped(?:\s+in)?)\s+down\s+(?:the\s+)?sights?)\b(?!\s+(?:at|for|toward|towards))/ },
  { trigger: 'onCrouch', example: 'explodes when I crouch',
    re: /\b(?:(?:when|whenever|as|after|if|every\s+time|each\s+time)\s+(?:i|you)\s+(?:crouch|crouches|duck|ducks|crouch\s+down|duck\s+down)|on\s+(?:a\s+|each\s+)?crouch|(?:each|every)\s+crouch)\b/ },
  { trigger: 'whileMoving', example: 'burns enemies while I am moving',
    re: /\b(?:(?:while|when|whenever|as\s+long\s+as)\s+(?:i\s+am\s+|im\s+|i\s+|you\s+are\s+|you\s+)?(?:moving|running|walking|sprinting|strafing|on\s+the\s+move|move|run|walk|sprint|strafe)(?!\s+(?:out|away|from|into))|on\s+the\s+move)\b/ },
  { trigger: 'whileStill', example: 'time freezes when I stand still',
    re: /\b(?:(?:when|while|whenever|if|as\s+long\s+as)\s+(?:i\s+am\s+|im\s+|i\s+|you\s+)?(?:stand|standing|stay|staying|stood|keep|am|are|hold)?\s*still|(?:when|while|if)\s+(?:i\s+am\s+|im\s+|i\s+)?(?:not\s+moving|stationary|camping|planted|idle|dont\s+move)|standing\s+still|stand\s+still)\b/ },
  { trigger: 'onShieldBreak', example: 'explodes when my shield breaks',
    re: /\b(?:(?:when|whenever|if|after|once)\s+(?:my\s+|the\s+|your\s+)?(?:shield|shields|armor|armour)\s+(?:breaks?|pops?|shatters?|goes\s+down|is\s+broken|runs\s+out|gets\s+hit)|on\s+shield\s+break)\b/ },
  { trigger: 'onEnemyDeathNear', example: 'heals me when enemies die near me',
    re: /\b(?:(?:when|whenever|if|as)\s+(?:an\s+|any\s+)?(?:enem\w+|something|someone|anything|they)\s+(?:dies?|die|are\s+killed|is\s+killed|gets\s+killed)\s+(?:near|close\s+to|next\s+to|around)\s+(?:me|you)|(?:nearby|close)\s+(?:deaths?|kills?)|enem\w+\s+dying\s+(?:near|around)\s+me)\b/ },
  { trigger: 'onKillStreak', example: 'freezes enemies on a kill streak',
    re: /\b(?:(?:on|after|during|with|for)\s+(?:a\s+|each\s+|every\s+|my\s+)?(?:(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+)?(?:kill\s*streaks?|killstreaks?|killing\s+spree|kill\s+spree|rampage)|(?:kill\s*streaks?|killstreaks?|killing\s+spree|kill\s+spree)|(?:\d+|two|three|four|five|six|seven|eight|nine|ten)\s+kills?\s+in\s+a\s+row|(?:streak|spree)\s+of\s+kills)\b/,
    n: (m) => { const k = parseNumber(m[1]) ?? parseNumber(/(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+kills?\s+in\s+a\s+row/.exec(m[0])?.[1]); return k ?? 3; } },
  // "every 3 kills", "every third kill", "after 5 kills": the kill rule on every n-th kill.
  { trigger: 'onKill', example: 'shields me every 3 kills',
    re: /\b(?:(?:every|each|after|per)\s+(\d+|two|three|four|five|six|seven|eight|nine|ten|other|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|twentieth)\s*(?:st|nd|rd|th)?\s+kills?)\b/,
    n: (m) => ORDINALS[m[1]!] ?? Math.max(2, parseNumber(m[1]) ?? 3) },
  { trigger: 'onMultiKill', example: 'shield on a multi kill',
    re: /\b(?:multi\s*kills?|multikills?|double\s+kills?|triple\s+kills?|(?:kill|kills|killing)\s+(?:two|2|three|3|several|multiple)\s+(?:enem\w+\s+)?at\s+once)\b/ },
  { trigger: 'onHeadshot', example: 'explodes on a headshot',
    re: /\b(?:on\s+(?:a\s+)?(?:headshots?|crits?|critical\s+hits?)|(?:each|every|per|with\s+each|with\s+every|after\s+a|after\s+each)\s+(?:headshot|crit|critical\s+hit)|(?:when|whenever|if)\s+(?:i|you|it)\s+(?:get\s+|land\s+|score\s+|hit\s+)?(?:a\s+)?(?:headshot|crit|critical\s+hit))\b/ },
  { trigger: 'onRoomStart', example: 'a shield at the start of each room',
    re: /\b(?:(?:at|on)\s+the\s+start\s+of\s+(?:each|every|a|the)\s+(?:new\s+)?(?:room|fight|wave|level|stage|round|battle)|(?:start|beginning)\s+of\s+(?:each|every|the|a)\s+(?:room|fight|wave|level|stage|battle)|(?:each|every|per)\s+(?:new\s+)?(?:room|wave|level|stage|fight|battle)|(?:when|whenever)\s+(?:a|the|each)\s+(?:room|fight|wave|level|battle)\s+(?:starts|begins)|on\s+(?:room|wave|fight)\s+start)\b/ },
  { trigger: 'onPickup', example: 'heals me when I pick up a powerup',
    re: /\b(?:(?:when|whenever|if|after|every\s+time|each\s+time)\s+(?:i|you)\s+(?:pick\s+up|picks\s+up|grab|grabs|collect|collects|get|loot|take)\s+(?:a\s+|an\s+|any\s+|some\s+)?(?:pickups?|powerups?|power\s+ups?|items?|things?|loot|hearts?|coins?|drops?|something)|on\s+(?:a\s+)?pickup|picking\s+(?:things\s+|stuff\s+)?up)\b/ },
  { trigger: 'whenFullHealth', example: 'shoots faster at full health',
    re: /\b(?:(?:at|on|with|while\s+at|when\s+at|if\s+at)\s+(?:full|max|maximum)\s+(?:health|hp|life|hearts)|(?:when|while|if)\s+(?:i\s+am|im|i\s+have)\s+(?:at\s+)?(?:full|max)\s+(?:health|hp|life|hearts)|(?:when|while|if)\s+(?:i\s+am\s+|im\s+)?(?:unhurt|undamaged|unscathed|healthy|untouched))\b/ },
  { trigger: 'everyNthShot', example: 'explodes every 3rd shot',
    re: /\b(?:on\s+)?(?:every|each)\s+(\d+|other|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|twentieth)\s*(?:st|nd|rd|th)?\s+(?:shot|shots|bullet|bullets|round|rounds|pull|trigger\s+pull|time\s+i\s+shoot)\b/,
    n: (m) => ORDINALS[m[1]!] ?? Math.max(2, Number(m[1]) || 3) },
  { trigger: 'onFirstShot', example: 'the first shot after a reload is huge',
    re: /\b(?:(?:the\s+)?(?:first|opening|initial)\s+(?:shot|bullet|round)(?:\s+(?:of|in|after|from)\s+(?:the|a|each|every)\s+(?:mag|magazine|clip|reload))?)\b/ },
  { trigger: 'onLastShot', example: 'the last shot explodes',
    re: /\b(?:(?:the\s+)?(?:last|final)\s+shot(?:\s+(?:of|in)\s+(?:the|a|each)\s+(?:mag|magazine|clip))?)\b/ },
  { trigger: 'onMiss', example: 'explodes when it misses',
    re: /\b(?:(?:when|whenever|if|every\s+time|each\s+time)\s+(?:it|they|a\s+shot|shots|bullets?|i|you|the\s+\w+)\s+(?:miss|misses|missed)|on\s+(?:a\s+)?miss|missed\s+shots?|(?:each|every)\s+miss)\b/ },
  { trigger: 'whenLowHealth', example: 'gets stronger when I am low on health',
    re: /\b(?:(?:when|while|if|whenever|once|as)\s+(?:i\s+am|im|i\s+get|my\s+health\s+is|health\s+is|my\s+hp\s+is|hp\s+is)\s+(?:\w+\s+)?(?:low|hurt|dying|injured|wounded|weak|bleeding|almost\s+dead|nearly\s+dead|close\s+to\s+death|about\s+to\s+die)(?:\s+on\s+(?:health|hp|life))?|low\s+(?:on\s+)?(?:health|hp|life)|at\s+low\s+health|near\s+death|(?:almost|nearly)\s+dead|last\s+stand|desperat\w*)\b/ },
  { trigger: 'whenAirborne', example: 'shoots fire when I jump',
    re: /\b(?:(?:when|while|if|whenever|as|every\s+time|each\s+time)\s+(?:i\s+am\s+|im\s+|i\s+)?(?:jump|jumps|jumping|fly|flying|fall|falling|airborne|in\s+(?:the\s+)?(?:air|midair)|mid\s*air)|in\s+(?:the\s+)?(?:air|midair)|mid\s+air|midair|airborne|aerial)\b/ },
  { trigger: 'onKill', example: 'explodes on kill',
    re: /\b(?:(?:when|whenever|if|after|once|every\s+time|each\s+time)\s+(?:i|you)\s+(?:land|get|score|make|secure)\s+(?:a|the)\s+kill|(?:on|after|per|upon|for|with)\s+(?:a\s+|each\s+|every\s+)?kills?|(?:each|every)\s+kill|(?:when|whenever|if|after|once)\s+(?:it|i|you|they|the\s+\w+|a\s+\w+)\s+(?:kills?|killed|gets\s+a\s+kill)|when\s+(?:an\s+)?enem(?:y|ies)\s+dies?|when\s+(?:something|someone)\s+dies|on\s+death|killing\s+blow|kills?(?=\s+(?:give|gives|grant|grants|refill|refills|restore|restores|make|makes|reset|resets|heal|heals|charge|charges|spawn|spawns|drop|drops|summon|summons)\b))\b/ },
  { trigger: 'onTimer', example: 'heals me every 3 seconds',
    re: /\b(?:(?:every|each|once\s+(?:a|per|every))\s+(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|few|couple(?:\s+of)?|a)?\s*(?:seconds?|secs?|s)|periodically|regularly)\b/,
    everyS: (m) => {
      const word = m[1]?.replace(/\s+of$/, '');
      if (m[0].startsWith('periodically') || m[0].startsWith('regularly')) return 2;
      return word === undefined || word === 'a' ? 1 : parseNumber(word) ?? 1;
    } },
  { trigger: 'onBounce', example: 'a bouncy gun that explodes on each bounce',
    re: /\b(?:(?:when|whenever|each\s+time|every\s+time|if|after)\s+(?:it|they|the\s+\w+|a\s+\w+)\s+bounc\w*|(?:on|each|every|per|after)\s+(?:each\s+|every\s+|a\s+)?bounces?)\b/ },
  { trigger: 'onEmpty', example: 'explodes when it is empty',
    re: /\b(?:(?:when|if|once|whenever)\s+(?:it|its|the\s+gun|the\s+magazine|my\s+magazine|the\s+mag|the\s+clip|i|im)\s+(?:is\s+|runs\s+|am\s+|run\s+|goes\s+|go\s+)?(?:empty|out\s+of\s+(?:ammo|bullets)|dry)|(?:when|if)\s+(?:empty|out\s+of\s+ammo)|out\s+of\s+ammo|on\s+empty|(?:the\s+)?(?:last|final)\s+(?:shot|bullet|round)(?:\s+in\s+the\s+(?:mag|magazine|clip))?|empty\s+mag\w*)\b/ },
  { trigger: 'onReload', example: 'shields me when I reload',
    re: /\b(?:(?:on|when|while|after|whenever|as|if)\s+(?:i\s+|you\s+|it\s+)?(?:reload|reloads|reloading|reloaded)|(?<!\b(?:without|no|never|needs|need|stop|stops)\s)reloading)\b/ },
  { trigger: 'onDamaged', example: 'pushes enemies away when I get hit',
    re: /\b(?:(?:when|whenever|if|after|as)\s+(?:i\s+(?:get|gets|am|am\s+being)|im(?:\s+being)?)\s+(?:hit|shot|damaged|attacked|struck)|(?:when|whenever|if)\s+i\s+take\s+(?:damage|a\s+hit)|(?:when|whenever|if)\s+(?:something|someone|an\s+enemy|enemies|they)\s+(?:hits|hurts|attacks|shoots|damages)\s+me|taking\s+damage|when\s+damaged)\b/ },
  { trigger: 'onExpire', example: 'a grenade that explodes when it lands',
    re: /\b(?:(?:when|whenever|once|after|if)\s+(?:it|they|the\s+\w+|a\s+\w+|bullets?|shots?)\s+(?:lands?(?!\s+on\b)|stops?|fades?|expires?|dies|disappears?|vanish\w*|runs\s+out|ends?|hits?\s+(?:the\s+)?(?:ground|floor)|hits?\s+(?:a\s+|the\s+)?(?:wall|walls|surface|surfaces)|pops?|bursts?|breaks?)|on\s+(?:landing|expire|expiry)|at\s+the\s+end|after\s+(?:a\s+)?(?:while|delay|moment))\b/ },
  { trigger: 'onHit', example: 'a pistol, on hit it pulls enemies in',
    re: /\b(?:on\s+(?:hit|impact|contact|touch)|upon\s+(?:hit|impact)|(?:when|whenever|if|once)\s+(?:it|they|the\s+\w+|a\s+\w+|bullets?|shots?)\s+(?:hits?|connects?|touch\w*|strikes?|lands\s+on)|(?:when|whenever|if|once|every\s+time|each\s+time)\s+(?:i|you)\s+hit\s+(?:someone|something|anyone|anything|an?\s+\w+|enem\w+|them|it))\b/ },
  { trigger: 'onFire', example: 'launches me back every shot',
    re: /\b(?:(?:every|each|per|with\s+each|with\s+every|on\s+each|on\s+every)\s+(?:trigger\s+)?pulls?(?:\s+of\s+the\s+trigger)?|(?:when|whenever|every\s+time|each\s+time|as)\s+(?:i|you)\s+(?:shoot|fire|fires|pull\s+the\s+trigger|attack)|(?:each|every|per|with\s+each|with\s+every|on\s+each|on\s+every)\s+shot|when\s+fired|on\s+shoot|on\s+firing)\b/ },
  { trigger: 'whileHeld', example: 'heals me while held',
    re: /\b(?:while\s+(?:held|holding|i\s+hold\w*|you\s+hold\w*|the\s+trigger\s+is\s+held|firing|shooting)|(?:hold|holding)\s+(?:down\s+)?(?:the\s+)?(?:trigger|button|mouse)|when\s+held|the\s+longer\s+(?:i|you)\s+hold(?:\s+(?:it|down))?(?:\s+(?:the\s+)?(?:trigger|button|mouse|fire))?|as\s+long\s+as\s+(?:i|you)\s+hold(?:\s+it)?)\b/ },
];

// ── Tokens and phrases ───────────────────────────────────────────────────────

interface Tok { t: string; i: number }

/** Lower-case words and numbers; clause punctuation becomes BREAK. Apostrophes vanish ("I'm" → "im"). */
export function tokenize(text: string): string[] {
  const s = text.slice(0, MAX_CHARS).toLowerCase().replace(/['’`]/g, '');
  const out: string[] = [];
  for (const m of s.matchAll(/\p{N}+(?:\.\p{N}+)?|[\p{L}\p{M}\p{N}]+|[.,;:!?\n]+/gu)) {
    out.push(/^[.,;:!?\n]+$/.test(m[0]) ? BREAK : m[0]);
    if (out.length >= MAX_TOKENS) break;
  }
  return out;
}

/** True when token `t` matches phrase word `p`; the last word also matches plurals, "x*" matches prefixes. */
function wordMatches(p: string, t: string, last: boolean): boolean {
  if (p.endsWith('*')) return last && t.startsWith(p.slice(0, -1));
  if (t === p) return true;
  if (!last || VERB_ONLY.has(t)) return false;
  return t === `${p}s` || t === `${p}es` || (p.endsWith('y') && t === `${p.slice(0, -1)}ies`);
}

interface Phrase { words: string[]; entry: LexiconEntry; archetype: boolean }

function phrasesOf(entries: LexiconEntry[], archetype: boolean): Phrase[] {
  return entries.flatMap((entry) => entry.phrases.map((p) => ({ words: p.split(' '), entry, archetype })));
}

/** Longest phrases first; at equal length weapon nouns before lexicon parts, then table order. */
const PHRASES: Phrase[] = [...phrasesOf(ARCHETYPES, true), ...phrasesOf(LEXICON, false)]
  .map((p, order) => ({ p, order }))
  .sort((a, b) => b.p.words.length - a.p.words.length || a.order - b.order)
  .map(({ p }) => p);
/** Things that are shot (payloads with a noun: "rocket", "bomb", "mines"). */
const PAYLOAD_PHRASES: Phrase[] = PHRASES.filter((p) => p.entry.noun !== undefined);
/** Lexicon phrases (not weapon nouns) by their text, for the coverage ladder. */
const PHRASE_BY_TEXT: ReadonlyMap<string, Phrase> = new Map(phrasesOf(LEXICON, false).map((p) => [p.words.join(' '), p] as const).reverse());
const LADDER_INDEX = buildIndex(LEXICON.flatMap((e) => e.phrases));
/** Words the condition, desperation and wall phrases are made of, so a typo of one is corrected too ("relaod"). */
const CONDITION_WORDS = words(`reload reloads reloading reloaded health lower stronger faster harder deadlier through walls wall enemies enemy
  jump jumps jumping dash dashes dashing dodge land lands landing slide slides sliding crouch crouches crouching crouched streak streaks
  killstreak killstreaks spree moving running walking still standing headshot
  headshots shield shields breaks pickup powerup powerups misses missed kill kills killed hit hits room wave start beginning every
  shot shots bullets bullet empty magazine ammo trigger hold held holding airborne damage hurt dying seconds bounce bounces lightning
  strikes airstrike between aim aiming aimed ads scoped scoping zoomed zooming sights`);
/**
 * Words the matcher only knows inside a weapon phrase ("pump shotgun", "bolt action"): alone they are
 * things ("a bike pump", "a lightning bolt") for the concept engine to read.
 */
const PART_ONLY: ReadonlySet<string> = new Set(['pump', 'bolt', 'barreled', 'barrelled', 'sawed', 'sawn', 'coach', 'assault', 'hunting', 'colt']);
/** Every word the matcher knows: a typo is corrected to one of these before anything reads it. */
const KNOWN_WORDS: ReadonlySet<string> = new Set([
  ...[...ARCHETYPES, ...LEXICON].flatMap((e) => e.phrases.flatMap((p) => p.split(' ').filter((w) => !PART_ONLY.has(w) || p === w))).filter((w) => !w.endsWith('*')),
  ...STOPWORDS, ...SYNONYMS.keys(), ...GUN_WORDS, ...Object.keys(NUMBER_WORDS), ...Object.keys(GLYPHS), ...Object.keys(THEME_GLYPHS),
  ...SHOOT_VERBS, ...QUANTIFIERS, ...SMALL_ADJ, ...OBJECT_STOP, ...NOT_AN_OBJECT, ...SEPARATORS, ...ALSO, ...LIKENESS, ...PART_NOUNS,
  ...NEGATIONS, ...INTENSIFIERS, ...DIMINISHERS, ...COUNT_NOUNS, ...CONDITION_WORDS,
]);
const KNOWN_PREFIXES: readonly string[] = [...ARCHETYPES, ...LEXICON].flatMap((e) => e.phrases).filter((p) => p.endsWith('*')).map((p) => p.slice(0, -1));
/** Typo candidates: known words of four letters or more, weapon words first (a near tie goes to the weapon). */
/** Things players type most that are read by the knowledge base, not the lexicon: a typo of one is the thing. */
const COMMON_THINGS = ('toaster trombone umbrella pumpkin octopus cactus banana spider guitar violin trumpet anvil harpoon ukulele banjo '
  + 'hammer piano pizza penguin shark dragon skeleton lollipop chicken tornado rubber teapot kettle shovel frying pan sausage burger '
  + 'pineapple watermelon carrot potato tomato pickle cupcake donut cookie pancake waffle balloon trumpet saxophone tuba drum cymbal '
  + 'toilet plunger bucket barrel bottle bubble rainbow lightning thunder volcano meteor comet planet galaxy unicorn dinosaur giraffe '
  + 'elephant monkey squirrel hamster rabbit turtle snake lizard parrot pigeon flamingo octopus jellyfish lobster crab whale dolphin '
  + 'golden silver purple orange yellow').split(' ');
const TYPO_TARGETS: readonly string[] = [...new Set([...ARCHETYPES.flatMap((e) => e.phrases.flatMap((p) => p.split(' '))), ...GUN_WORDS, ...KNOWN_WORDS,
  ...Object.keys(GLYPHS).filter((k) => /^[a-z]+$/.test(k)), ...COMMON_THINGS])]
  .filter((w) => w.length >= 4 && !/\d/.test(w) && !w.endsWith('*'));
/** One-word weapon nouns of five letters or more: a dropped letter in one is a typo ("pistl"). */
const WEAPON_NOUNS: ReadonlySet<string> = new Set(ARCHETYPES.flatMap((e) => e.phrases).filter((p) => !p.includes(' ') && !p.endsWith('*') && p.length >= 5));
/**
 * Real words the concept engine knows (its knowledge base, loaded with the first reading): a typo is
 * only corrected when it is not one of these, so "cleaner" never becomes "cleaver".
 */
let realWord: (w: string) => boolean = () => false;
/** A real thing (a noun the knowledge base knows): the concept engine reads what it is; the matcher never guesses at it. */
let realNoun: (w: string) => boolean = () => false;
/** A word the knowledge base knows as a noun at all (also when it is a verb or an adjective too). */
let anyNoun: (w: string) => boolean = () => false;
/** A word the knowledge base knows as itself (not by a stem or a compound of others). */
let exactWord: (w: string) => boolean = () => false;
let realWords: Promise<void> | undefined;
async function loadRealWords(): Promise<void> {
  realWords ??= Promise.all([import('./concepts/knowledge'), loadWords()]).then(([k]) => {
    realWord = (w) => (['n', 'a', 'v', 'w'] as const).some((p) => k.lookup(w, p) !== undefined);
    realNoun = (w) => k.lookup(w, 'n') !== undefined && k.lookup(w, 'a') === undefined && k.lookup(w, 'v') === undefined;
    anyNoun = (w) => k.lookup(w, 'n') !== undefined;
    exactWord = (w) => (['n', 'a', 'v', 'w'] as const).some((p) => k.lookup(w, p)?.stem === w);
  }).catch(() => {});
  await realWords;
}

/** True when the matcher reads `t` as it is: a known word, its plural, a prefix phrase's word, or a stem of one. */
function knownWord(t: string): boolean {
  if (KNOWN_WORDS.has(t) || isNumber(t) || glyphNoun(t) !== undefined) return true;
  if (KNOWN_PREFIXES.some((p) => t.startsWith(p))) return true;
  if (/(?:s|es)$/.test(t) && (KNOWN_WORDS.has(t.replace(/e?s$/, '')) || KNOWN_WORDS.has(t.replace(/ies$/, 'y')))) return true;
  return stems(t).some((x) => KNOWN_WORDS.has(x));
}

/** Words read for how they shape other words (negations, intensifiers, likeness, parts): never guessed at. */
const STRUCTURE_WORDS: ReadonlySet<string> = new Set([...NEGATIONS, ...INTENSIFIERS, ...DIMINISHERS, ...LIKENESS, ...SMALL_ADJ, ...QUANTIFIERS,
  ...PART_NOUNS, ...CONDITION_WORDS]);
/** At most this many read notes. */
const MAX_NOTES = 6;
const WEAPON_PHRASES: Phrase[] = [
  ...PHRASES.filter((p) => p.archetype),
  ...GUN_WORDS.map((w) => ({ words: [w], entry: { phrases: [w], apply: {} }, archetype: false })),
];
/** Every lexicon phrase, for the embedder (prefix markers dropped). */
const LEXICON_PHRASES: { text: string; entry: LexiconEntry }[] = LEXICON.flatMap((entry) =>
  entry.phrases.map((p) => ({ text: p.replace(/\*$/, ''), entry })));

function phraseAt(ph: Phrase, toks: Tok[], pos: number, used?: boolean[]): boolean {
  if (pos + ph.words.length > toks.length) return false;
  for (let k = 0; k < ph.words.length; k++) {
    if (used?.[pos + k]) return false;
    if (!wordMatches(ph.words[k]!, toks[pos + k]!.t, k === ph.words.length - 1)) return false;
  }
  return true;
}

function hasWeaponWord(toks: Tok[]): boolean {
  return toks.some((_, pos) => WEAPON_PHRASES.some((ph) => phraseAt(ph, toks, pos)));
}

/** True when the tokens hold a weapon noun (an ARCHETYPES phrase), not just "gun". */
function hasArchetype(toks: Tok[]): boolean {
  return toks.some((_, pos) => WEAPON_PHRASES.some((ph) => ph.archetype && phraseAt(ph, toks, pos)));
}

/** Units a number is counted in ("one second", "3 shots", "twice"): a quantity, never a guessed part. */
const QUANTITY_WORDS = words('second seconds sec secs s ms millisecond milliseconds minute minutes shot shots time times twice thrice once meter meters metre metres m percent');
function isQuantityWord(t: string): boolean {
  return QUANTITY_WORDS.has(t);
}

function isNumber(t: string): boolean {
  return /^\p{N}+(?:\.\p{N}+)?$/u.test(t) || t in NUMBER_WORDS;
}

/** The GLYPHS noun a token is ("emails" → "email"), if any. */
function glyphNoun(t: string): string | undefined {
  return [t, t.replace(/es$/, ''), t.replace(/s$/, ''), t.replace(/ies$/, 'y')].find((cand) => Object.hasOwn(GLYPHS, cand));
}

function glyphFor(t: string): string | undefined {
  const noun = glyphNoun(t);
  return noun === undefined ? undefined : GLYPHS[noun];
}

// ── Look helpers ─────────────────────────────────────────────────────────────

/** FNV-1a: a stable 32-bit hash of the text. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function hashedColours(text: string): Pick<Look, 'primary' | 'secondary'> {
  const h = hash(text.trim().toLowerCase());
  const hue = h % 360;
  return {
    primary: hslToHex(hue, 0.65 + ((h >>> 9) % 20) / 100, 0.55),
    secondary: hslToHex((hue + 150) % 360, 0.8, 0.5),
  };
}

/** For a prompt with no words to name it from (emoji only): its first emoji, if any. */
function emojiName(text: string): string {
  return firstEmoji(text.slice(0, MAX_CHARS)) ?? '';
}

/** The first emoji in the text (with its variation selector), if any. */
function firstEmoji(text: string): string | undefined {
  return /\p{Extended_Pictographic}️?/u.exec(text)?.[0];
}

// ── Merging numbers ──────────────────────────────────────────────────────────

type NumKey<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];
type EmitterNum = NumKey<Emitter>;
type ProjectileNum = NumKey<Projectile>;

const EMITTER_LIMITS: Record<EmitterNum, readonly [number, number]> = {
  rate: LIMITS.rate, count: LIMITS.count, spreadDeg: LIMITS.spreadDeg, magazine: LIMITS.magazine, reloadS: LIMITS.reloadS,
  chargeS: [0, LIMITS.chargeS[1]], kick: LIMITS.kick, selfDamage: LIMITS.selfDamage,
};
const PROJECTILE_LIMITS: Record<ProjectileNum, readonly [number, number]> = {
  speed: LIMITS.speed, size: LIMITS.size, gravity: LIMITS.gravity, lifeS: LIMITS.lifeS, damage: LIMITS.damage,
};

/**
 * How a lexicon number changes the gun's current value (see the note in lexicon.ts):
 * a value on a LIMITS bound is set outright; count and fields STARTER leaves at 0 only
 * go up; everything else is scaled by (value / STARTER value), to the power `intensity`.
 * A value the gun already exceeds (a charge shot past 100 damage, which only
 * calibration gives) is never cut by a word asking for more: the top bound is
 * then the current value.
 */
function mergeStat(current: number, value: number, starter: number, [lo, hi]: readonly [number, number], countLike: boolean, intensity: number): number {
  const top = Math.max(hi, current);
  let out: number;
  if (value === hi) out = Math.max(current, value);
  else if (value === lo) out = value;
  else if (countLike || starter === 0) out = Math.max(current, value);
  else out = current * Math.pow(value / starter, intensity);
  return Math.min(top, Math.max(lo, out));
}

/** Handling passives (Emitter.aimAssist, zoom, hands, critBonus, rear): a word sets them at least to its value. */
const PASSIVES: ReadonlySet<string> = new Set(['aimAssist', 'zoom', 'hands', 'critBonus', 'rear', 'guard', 'bayonet', 'reach']);
/**
 * Triggers that are not a shot's own (a player event or state, the gun's magazine, the room):
 * a thing that is shot ("mines") under one of these is released then, not fired as the gun's shot.
 */
const SHOTLESS: ReadonlySet<Trigger> = new Set<Trigger>(['onDash', 'onJump', 'onDoubleJump', 'onLand', 'onSlide', 'whileMoving', 'whileStill',
  'whileSliding', 'onMultiKill', 'onRoomStart', 'onPickup', 'onEnemyDeathNear', 'whenFullHealth', 'onShieldBreak', 'onDamaged',
  'onReload', 'onEmpty', 'onTimer', 'whenLowHealth', 'whenAirborne', 'onKill', 'onHeadshot', 'everyNthShot', 'onLastShot',
  'onFirstShot', 'onMiss', 'onCrouch', 'whileCrouching', 'onKillStreak', 'whileAiming']);
/** Names for a gun read from its shot count alone ("shoots 3 at once" → "Triple Gun"). */
const COUNT_NAMES: Record<number, string> = { 2: 'Twin', 3: 'Triple', 4: 'Quad', 5: 'Penta', 6: 'Hexa' };
/** Names for a gun whose only part is "shoots while I …". */
const TRIGGER_NAMES: Partial<Record<Trigger, string>> = {
  onDash: 'Dashing', onJump: 'Jumping', onLand: 'Landing', onSlide: 'Sliding', whileSliding: 'Sliding', onKill: 'Vengeful',
  onReload: 'Reloading', onDamaged: 'Retaliating', whileMoving: 'Running', whileStill: 'Sentry', whenAirborne: 'Aerial',
  onRoomStart: 'Opening', onTimer: 'Ticking', whenLowHealth: 'Desperate', onCrouch: 'Crouching', whileCrouching: 'Crouching', whileAiming: 'Steady',
  onKillStreak: 'Streak',
};
/** Shots a "shoots while I dash" clause (a shoot verb and a condition, nothing else) releases. */
const VERB_SHOTS = 3;

/** True when a lexicon number asks for more than STARTER has. */
function isIncrease(value: number, starter: number): boolean {
  return value > starter;
}

// ── The matcher ──────────────────────────────────────────────────────────────

interface Hit {
  entry: LexiconEntry; archetype: boolean; seg: number; at: number; len: number; typed: string[];
  negated: boolean; intensity: number; countAfter?: number;
  /** The coverage ladder's guess (rung 5), from one word or a run of them: not a part the text named. */
  guess?: 'word' | 'run';
}
interface SpawnClause { childText: string; count: number }
interface Segment { toks: Tok[]; trigger?: Trigger; everyS?: number; n?: number; used: boolean[]; verb?: boolean }

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * Up to `limit` words before `pos`, fillers skipped. With `used`, stops at a word another
 * phrase already took ("no reload smg": "no" belongs to "no reload", not to "smg").
 */
function lookBack(toks: Tok[], pos: number, limit: number, used?: boolean[]): string[] {
  const out: string[] = [];
  for (let k = pos - 1; k >= 0 && out.length < limit; k--) {
    if (used?.[k]) break;
    if (!FILLERS.has(toks[k]!.t)) out.push(toks[k]!.t);
  }
  return out;
}

/** True when gun `r` already has every rule kind and flight lexicon entry `e` adds. */
function hasParts(r: Recipe, e: LexiconEntry | undefined): boolean {
  if (!e) return false;
  const kinds = new Set(r.rules.map((x) => x.effect.kind));
  return (e.apply.addRules ?? []).every((x) => kinds.has(x.effect.kind))
    && (e.apply.projectile?.flight ?? []).every((f) => r.projectile.flight.includes(f))
    && ((e.apply.addRules?.length ?? 0) > 0 || (e.apply.projectile?.flight?.length ?? 0) > 0);
}

/** A hit for one word the coverage ladder read as phrase `ph` (negation and intensity read as for a phrase). */
function ladderHit(ph: Phrase, seg: Segment, s: number, pos: number, typed: string[]): Hit {
  const back = lookBack(seg.toks, pos, 2, seg.used);
  return {
    entry: ph.entry, archetype: false, seg: s, at: seg.toks[pos]!.i, len: 1, typed,
    negated: back.some((w) => NEGATIONS.has(w)),
    intensity: INTENSIFIERS.has(back[0] ?? '') ? 2 : DIMINISHERS.has(back[0] ?? '') ? 0.5 : 1,
  };
}

// ── Names ────────────────────────────────────────────────────────────────────

/** The weapon noun as the table spells it ("shotguns" → ["shotgun"]). */
function canonicalNoun(h: Hit): string[] {
  const typed = h.typed.map((t, i) => ({ t, i }));
  const ph = h.entry.phrases.find((p) => {
    const ws = p.split(' ');
    return ws.length === typed.length && phraseAt({ words: ws, entry: h.entry, archetype: true }, typed, 0);
  });
  return ph ? ph.split(' ') : h.typed;
}

/** Stands for a weapon word ("gun") as a child's noun: "a gun that shoots smaller guns" → "Gun of Guns". */
const GUN_NOUN: LexiconEntry = { phrases: [], apply: {} };

/** What the namer needs from a reading (see name.ts). */
function nameParts(raw: string[], archetype: Hit | undefined, child: Reading['noun'], shotObject: { toks: Tok[]; verb: string } | undefined,
  live: Hit[], kind: Emitter['kind'], themed: boolean): NameParts {
  const inHit = (i: number): boolean => live.some((h) => !h.archetype && h.at <= i && i < h.at + h.len);
  let thing: NameParts['thing'];
  if (shotObject) {
    const glyph = shotObject.toks.find((t) => glyphNoun(t.t) !== undefined);
    const plain = shotObject.toks.find((t) => !inHit(t.i) && !STOPWORDS.has(t.t) && !isNumber(t.t) && !SMALL_ADJ.has(t.t)
      && !QUANTIFIERS.has(t.t) && !GUN_WORDS.some((w) => wordMatches(w, t.t, true)));
    const tok = glyph ?? plain;
    if (tok) thing = { at: tok.i, word: glyph ? glyphNoun(tok.t)! : singular(tok.t), verb: shotObject.verb };
  }
  // "rockets that explode into bees": a text that starts with a thing is a launcher of it.
  const lead = raw.findIndex((t) => t !== BREAK && !STOPWORDS.has(t));
  if (!thing && !archetype && !themed && lead >= 0 && glyphNoun(raw[lead]!) !== undefined && !SHOOT_VERBS.has(raw[lead]!)) {
    thing = { at: lead, word: glyphNoun(raw[lead]!)!, verb: 'launches' };
  }
  return {
    toks: raw,
    ...(archetype ? { noun: { at: archetype.at, words: canonicalNoun(archetype), entry: archetype.entry } } : {}),
    gunWordAt: raw.findIndex((t) => GUN_WORDS.some((w) => wordMatches(w, t, true))),
    ...(thing ? { thing } : {}),
    ...(child ? { child } : {}),
    hits: live.filter((h) => !h.archetype).map((h) => ({ at: h.at, len: h.len, typed: h.typed, entry: h.entry })),
    kind,
  };
}

/** Weapon words that say how a thing is fired ("shuriken launcher", "laser gun"). */
const DELIVERY_WORDS = /^(?:launchers?|guns?|cannons?|blasters?|throwers?|shooters?|lobbers?|spitters?)$/;
/** A fresh gun (no previous gun to edit). */
const fresh0 = (previous: Recipe | undefined): boolean => previous === undefined;

/** Fresh gun or, with `previous`, a changed one. Never throws. */
export async function matchRecipe(text: string, opts: MatchOptions = {}): Promise<Recipe> {
  return (await matchDetailed(text, opts)).recipe;
}

/** True when token `t` is (part of) a weapon noun (an ARCHETYPES phrase) or a plain gun word, plurals included. */
export function isWeaponWord(t: string): boolean {
  const w = t.toLowerCase();
  // "pump", "bolt": part of a weapon phrase only, a thing of its own alone (PART_ONLY).
  if (PART_ONLY.has(w) || PART_ONLY.has(singular(w))) return false;
  return WEAPON_PHRASES.some((ph) => ph.words.some((p, k) => wordMatches(p, w, k === ph.words.length - 1) || p === w));
}

/** True when `t` (or its singular) is a thing with an emoji the matcher draws as the shot (GLYPHS). */
export function isGlyphNoun(t: string): boolean {
  return glyphNoun(t.toLowerCase()) !== undefined;
}

/** Words of lexicon entries that are things a gun shoots (a payload, a 'things' entry, or one that shapes the shot). */
const THING_WORDS: ReadonlySet<string> = new Set(LEXICON.filter((e) => e.keepTriggers || e.concept || e.noun
  || e.apply.projectile?.shape !== undefined || e.apply.projectile?.glyph !== undefined).flatMap((e) => e.phrases.filter((p) => !p.includes(' '))));
/** True when the matcher reads `t` as a thing that is shot ("rocks", "fireball", "dynamite", or a noun it draws). */
export function isThingWord(t: string): boolean {
  const w = t.toLowerCase();
  return isGlyphNoun(w) || THING_WORDS.has(w) || THING_WORDS.has(w.replace(/s$/, ''));
}

/** True when `t` is a word the matcher reads for the sentence's shape: a stop word, a condition, structure or gun word, a shoot verb. */
export function isStructureWord(t: string): boolean {
  const w = t.toLowerCase();
  return STOPWORDS.has(w) || STRUCTURE_WORDS.has(w) || CONDITION_WORDS.has(w) || SHOOT_VERBS.has(w) || GUN_WORDS.includes(w) || isNumber(w);
}

/** True when `t` is a gun-part noun ("shells", "rounds", "scope") the matcher reads as structure. */
export function isPartNoun(t: string): boolean {
  const w = t.toLowerCase();
  return PART_NOUNS.has(w) || PART_NOUNS.has(w.replace(/s$/, ''));
}

/** True when the matcher reads `t` as a word it knows (a phrase word, a stop word, a structure word, a stem or plural of one). */
export function knowsWord(t: string): boolean {
  return knownWord(t.toLowerCase());
}

/** True when `b` is `a` with two neighbouring letters swapped. */
function swappedPair(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const d: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i);
  return d.length === 2 && d[1] === d[0]! + 1 && a[d[0]!] === b[d[1]!] && a[d[1]!] === b[d[0]!];
}

/** A misspelt word and what it was read as, at its place in the typed text. */
export interface SpellFix { start: number; end: number; from: string; to: string }

/**
 * Every misspelt word of `text` spelt right ("shotgnu that firs beez" → "shotgun that fires bees"), so the whole
 * reading (the gun, its rows, its start cap) is exactly what the corrected words would build. A word the reader
 * or the knowledge base knows is never changed; a made-up word stays as typed. Never throws.
 */
export async function correctSpelling(text: string): Promise<{ text: string; fixes: SpellFix[] }> {
  if (typeof text !== 'string' || text.trim() === '') return { text, fixes: [] };
  await loadRealWords();
  const fixes: SpellFix[] = [];
  // A name the player gives ("call it Big Bertha") is theirs, spelt as typed.
  const named = RENAME_RE.exec(text);
  const words = [...text.matchAll(/[\p{L}]+/gu)].filter((m) => !named || m.index! < named.index || m.index! >= named.index + named[0].length);
  let out = '';
  let at = 0;
  for (let k = 0; k < words.length; k++) {
    const m = words[k]!;
    const typed = m[0];
    const w = typed.toLowerCase();
    // A weapon word split in two ("shot gun", "mini gun", "snipe r", "flaim thrower", "grenade launch er"): joined.
    const nx = words[k + 1];
    if (nx && /^[\s-]{1,2}$/.test(text.slice(m.index! + typed.length, nx.index!))) {
      const joined = joinTypo(w, nx[0].toLowerCase());
      if (joined !== undefined) {
        out += text.slice(at, m.index!) + joined;
        at = nx.index! + nx[0].length;
        fixes.push({ start: m.index!, end: at, from: text.slice(m.index!, at).toLowerCase(), to: joined });
        k++;
        continue;
      }
    }
    // Two words typed as one ("rocketlauncher", "icebullets", "shotgunpistol"): split where both halves are words.
    const split = splitTypo(w);
    if (split !== undefined) {
      out += text.slice(at, m.index!) + split;
      at = m.index! + typed.length;
      fixes.push({ start: m.index!, end: at, from: w, to: split });
      continue;
    }
    // A contraction ("doesn't", "won't", "it's") is spelt as typed: neither half is a word of its own.
    if (/^['’]\p{L}/u.test(text.slice(m.index! + typed.length, m.index! + typed.length + 2)) || /\p{L}['’]$/u.test(text.slice(Math.max(0, m.index! - 2), m.index!))) continue;
    let to = shortTypo(w, (x) => knownWord(x) || realWord(x));
    // A weapon or effect word one slip off ("pistle", "frezes", "bonces", "canon", "riffle"): the word it stands for,
    // even when the slip is itself some rare word; after a shooting verb a word one letter off an effect is the
    // effect ("shoots fir" is fire).
    const core = coreTypo(w, words[k - 1]?.[0].toLowerCase());
    if (core !== undefined) to = core;
    if (to === undefined && w.length >= 5 && !knownWord(w) && !realWord(w)) {
      const prev = words[k - 1]?.[0].toLowerCase();
      const next = words[k + 1]?.[0].toLowerCase();
      // Part of a two-word thing the knowledge base knows ("vacuum cleaner").
      if (!(prev && realWord(`${prev} ${w}`)) && !(next && realWord(`${w} ${next}`))) {
        // One vowel for another is the commonest misspelling of all ("poisen", "freezeng").
        to = correctTypo(w, TYPO_TARGETS, KNOWN_PREFIXES, WEAPON_NOUNS)
          ?? TYPO_TARGETS.find((c) => c.length === w.length && [...c].filter((ch, i) => ch !== w[i]).length === 1
            && [...c].every((ch, i) => ch === w[i] || (/[aeiouy]/.test(ch) && /[aeiouy]/.test(w[i]!))));
      }
    }
    // A short word with one letter dropped from a word the reader knows ("fsh" → fish): the only such word, same first letter.
    if (to === undefined && (w.length === 3 || w.length === 4) && !knownWord(w) && !realWord(w) && !inWordList(w)) {
      const near = TYPO_TARGETS.filter((c) => c.length === w.length + 1 && c[0] === w[0] && [...c].some((_, i) => c.slice(0, i) + c.slice(i + 1) === w));
      if (near.length === 1) to = near[0];
    }
    // A word the word list holds ("garden") is only taken for a one-letter slip of another, never a guess by sound.
    if (to !== undefined && to !== w && inWordList(w) && w.length >= 5 && !(editDistance(w, to, 2) === 1
      && (swappedPair(w, to) || (w.length >= 6 && (w.length !== to.length || w.length >= 7))))) to = undefined;
    // "an d": the split "and".
    if (to === undefined && w === 'd' && words[k - 1]?.[0].toLowerCase() === 'an') to = 'and';
    if (core !== undefined) to = core;
    // A word the adjective table knows ("rare", "lust", "grandpa") is that word.
    if (to !== undefined && adjClass(w) !== undefined && core === undefined) to = undefined;
    if (to === undefined || to === w) continue;
    out += text.slice(at, m.index!) + to;
    at = m.index! + typed.length;
    fixes.push({ start: m.index!, end: m.index! + typed.length, from: w, to });
  }
  return fixes.length === 0 ? { text, fixes } : { text: out + text.slice(at), fixes };
}

/** Weapon words a split typo may stand for ("shot gun" → shotgun). */
const JOIN_TARGETS: readonly string[] = [...new Set([...ARCHETYPES.flatMap((e) => e.phrases).filter((p) => !p.includes(' ') && !p.endsWith('*') && p.length >= 5),
  'shotgun', 'shotguns', 'minigun', 'miniguns', 'handgun', 'railgun', 'chaingun', 'flamethrower', 'launcher', 'launchers', 'sniper', 'snipers',
  'crossbow', 'revolver', 'bazooka', 'blowgun', 'nailgun', 'slingshot', 'longbow', 'machinegun', 'grenade', 'grenades', 'missile', 'missiles',
  'rocket', 'rockets', 'fireball', 'fireballs', 'snowball', 'snowballs', 'lightning', 'explosive', 'exploding', 'freezing', 'poisonous'])];
/** Two-word phrases the reader reads as they are ("machine gun", "flame thrower", "rail gun"): never joined. */
const PHRASE_PAIRS: ReadonlySet<string> = new Set([...ARCHETYPES, ...LEXICON].flatMap((e) => e.phrases).filter((p) => p.split(' ').length === 2));

/** The weapon word two neighbouring words stand for, typed apart ("shot gun", "snipe r", "flaim thrower"), or undefined. */
export function joinTypo(a: string, b: string): string | undefined {
  if (!/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b) || PHRASE_PAIRS.has(`${a} ${b}`)) return undefined;
  const j = a + b;
  if (j.length < 5) return undefined;
  if (JOIN_TARGETS.includes(j)) return j;
  // A slip as well: only when one half is no word at all ("flaim", "cher", "r").
  // A slip as well ("flaim thrower", "lawn cher"): one letter off a long weapon word, or two off a longer one when a
  // half is no word at all; never when the second word is a weapon word of its own ("ice launcher").
  const real = (x: string) => knownWord(x) || realWord(x);
  if (j.length < 7 || JOIN_TARGETS.includes(b) || isWeaponWord(b) && !/^(?:thrower|gun)$/.test(b)) return undefined;
  const loose = !(real(a) && real(b));
  const near = JOIN_TARGETS.filter((c) => c[0] === j[0] && editDistance(j, c, 2) <= (c.length >= 9 && loose ? 2 : 1) && (loose || c.length >= 8));
  const best = Math.min(...near.map((c) => editDistance(j, c, 2)));
  let closest = near.filter((c) => editDistance(j, c, 2) === best);
  // A word and its plural are one choice ("shot gunn": shotgun).
  if (closest.length === 2 && closest[0]!.replace(/s$/, '') === closest[1]!.replace(/s$/, '')) closest = [closest.find((c) => !c.endsWith('s'))!];
  return closest.length === 1 ? closest[0] : undefined;
}

/** Two words typed as one ("rocketlauncher" → "rocket launcher"), or undefined. */
function splitTypo(w: string): string | undefined {
  // A word read by a prefix ("explo*") is still split when both halves are words ("explodingarrows").
  if (w.length < 7 || KNOWN_WORDS.has(w) || KNOWN_WORDS.has(w.replace(/e?s$/, '')) || JOIN_TARGETS.includes(w) || exactWord(w) || (w.length <= 9 && inWordList(w))) return undefined;
  // A slip of one weapon word ("shotgnu") is that word, not two.
  if (JOIN_TARGETS.some((c) => editDistance(w, c, 2) <= (c.length >= 8 ? 2 : 1))) return undefined;
  const ok = (x: string) => x.length >= 3 && (knownWord(x) || realWord(x));
  // One half is a weapon or what a weapon fires ("rocket|launcher", "ice|bullets", "exploding|arrows").
  const gunny = (x: string) => JOIN_TARGETS.includes(x) || isWeaponWord(x) || /^(?:bullets?|rounds?|shots?|arrows?|bolts?|darts?|shells?|gun|guns|ammo)$/.test(x);
  for (let i = w.length - 3; i >= 3; i--) {
    const l = w.slice(0, i), r = w.slice(i);
    if (ok(l) && ok(r) && (gunny(l) || gunny(r))) return `${l} ${r}`;
  }
  // A slip in the weapon half ("grenadelaunchr", "rocketlauncer"): the half one letter off a weapon word.
  for (let i = w.length - 4; i >= 3; i--) {
    const l = w.slice(0, i), r = w.slice(i);
    if (!ok(l) || r.length < 5) continue;
    const near = JOIN_TARGETS.filter((c) => c[0] === r[0] && editDistance(r, c, 1) === 1 && !c.endsWith('s'));
    if (near.length === 1) return `${l} ${near[0]}`;
  }
  return undefined;
}

/** Weapon nouns and effect words a player misspells most, each form as the reader reads it. */
const CORE_WORDS = ('pistol pistols shotgun shotguns rifle rifles sniper snipers revolver revolvers crossbow crossbows cannon cannons '
  + 'grenade grenades missile missiles laser lasers plasma rocket rockets launcher launchers minigun miniguns flamethrower '
  + 'flamethrowers bazooka railgun bullet bullets blaster harpoon katana sword dagger '
  + 'bounce bounces bouncing bouncy freeze freezes freezing frozen explode explodes exploding explosive poison poisons poisonous '
  + 'lightning homing piercing pierces ricochet ricochets burning burns flaming electric shock shocks teleport teleports '
  + 'shoots shoot fires').split(' ');
const CORE_SET = new Set(CORE_WORDS);
/** Effect words a shooting verb may be followed by ("shoots fir" → fire). */
const AFTER_SHOOT = ['fire', 'ice', 'acid', 'lava', 'bees', 'lasers', 'lightning', 'poison', 'rockets', 'bullets'];
const SHOOT_VERB = /^(?:shoots?|shots|fires?|spits?|throws?|sprays?|launch(?:es)?)$/;
/** Words that are no slip of a core word though one letter off ("rifles"/"riffles" aside): left as typed. */
const NOT_CORE_SLIP = new Set(['pistil', 'pistils', 'canons', 'boned', 'bones', 'bounced', 'shooter', 'shot', 'shots', 'fire', 'fired', 'rifled',
  'freezer', 'freezers', 'frozen', 'rocked', 'lasers', 'lasered', 'missed', 'cannon', 'canoe', 'riffled', 'snipe', 'sniped', 'harp', 'pistols']);

/** Rare real words players type for a weapon or effect word ("canon", "riffle", "bonces"). */
const RARE_SLIPS = new Set(['canon', 'canons', 'riffle', 'riffles', 'bonces', 'pistle', 'pistles', 'frezes', 'lightnin', 'plazma', 'misile',
  'granade', 'rokcet', 'peircing', 'homeing', 'explods', 'poisen', 'bazoka', 'snipr', 'revolvr', 'crosbow', 'flamethrwer', 'richochet']);

/** The core word `w` is a slip of (one edit, two for a long word), or undefined. */
function coreTypo(w: string, prev: string | undefined): string | undefined {
  if (w.length < 3 || CORE_SET.has(w) || NOT_CORE_SLIP.has(w)) return undefined;
  if (prev && SHOOT_VERB.test(prev)) {
    const near = AFTER_SHOOT.filter((c) => c !== w && editDistance(w, c, 1) === 1 && c.length >= w.length);
    if (near.length === 1) return near[0];
  }
  if (w.length < 4 || KNOWN_WORDS.has(w) || KNOWN_WORDS.has(w.replace(/e?s$/, ''))) return undefined;
  // A real word ("boring", "bony", "stocky") is that word, unless it is a rare one players type for a gun word.
  if ((realWord(w) || inWordList(w)) && !RARE_SLIPS.has(w)) return undefined;
  const best = CORE_WORDS.map((c) => ({ c, d: editDistance(w, c, 2) })).filter((x) => x.d <= (x.c.length >= 6 ? 2 : 1) && x.c[0] === w[0]);
  if (best.length === 0) return undefined;
  const min = Math.min(...best.map((x) => x.d));
  let at = best.filter((x) => x.d === min);
  // A word and its plural are one choice: the one of the typed length, else the singular.
  if (at.length > 1 && at.every((x) => x.c.replace(/e?s$/, '') === at[0]!.c.replace(/e?s$/, ''))) {
    at = [at.find((x) => x.c.length === w.length) ?? at.slice().sort((a, b) => a.c.length - b.c.length)[0]!];
  }
  return at.length === 1 ? at[0]!.c : undefined;
}

/** The text without a name it gives ("call it the Icebox"), so nothing else reads the name's words. */
export function withoutRename(text: string): string {
  const named = RENAME_RE.exec(text.slice(0, MAX_CHARS));
  return named ? `${text.slice(0, named.index)} ${text.slice(named.index + named[0].length)}` : text;
}

/** The concept merge (concept.ts) is loaded on first use, so its word data is its own chunk. */
let conceptMerge: Promise<typeof import('./concept')> | undefined;
let editLayer: Promise<typeof import('./edits')> | undefined;

/**
 * matchRecipe plus what was understood: whether a weapon noun was found and the word coverage. Never throws.
 * The concept engine (concepts/) reads what the words MEAN as well; explicit mechanic words still win (concept.ts).
 */
/** Maker and model names a player may type: the gun built is named generically ("glock but gold" → "Gold Pistol"). */
const BRANDS: readonly [RegExp, string][] = [
  [/\b(?:glock|beretta|luger|walther|deagle|desert\s+eagle|sig\s+sauer|sig)s?\b/gi, 'Pistol'],
  [/\bcolt\b/gi, 'Revolver'],
  [/\b(?:uzi|mp5|mp-5|mac-?10|p90|thompson)s?\b/gi, 'SMG'],
  [/\b(?:ak-?47|ak|m16|m-16|m4|ar-?15|famas|winchester)\b/gi, 'Rifle'],
  [/\b(?:barrett|dragunov)\b/gi, 'Sniper'],
  [/\b(?:remington|mossberg|spas(?:-?12)?|benelli)\b/gi, 'Shotgun'],
];

/** `name` with maker names said as the kind of gun, a doubled word said once ("Colt Revolver" → "Revolver"). */
export function genericName(name: string, known = true): string {
  let n = name;
  // A maker name the reader did not read as a kind of gun says nothing of its own: it goes.
  for (const [re, kind] of BRANDS) n = n.replace(re, known ? kind : '');
  if (n === name) return name;
  n = n.trim() === '' ? 'Gun' : n;
  const ws = n.split(/\s+/).filter((w, i, all) => i === 0 || w.toLowerCase() !== all[i - 1]!.toLowerCase());
  // "Pistol Blaster", "SMG Gun": the kind is the noun.
  while (ws.length > 1 && /^(?:gun|blaster|launcher|shooter)$/i.test(ws.at(-1)!) && /^(?:pistol|revolver|smg|rifle|sniper|shotgun)$/i.test(ws.at(-2)!)) ws.pop();
  return ws.join(' ');
}

export async function matchDetailed(text0: string, opts: MatchOptions = {}): Promise<MatchDetail> {
  const out = await matchNamed(text0, opts);
  const known = out.recipe.cls !== undefined;
  const name = genericName(out.recipe.look.name, known);
  if (name === out.recipe.look.name) return out;
  const recipe = { ...out.recipe, look: { ...out.recipe.look, name } };
  return { ...out, recipe, ...(out.defaultName ? { defaultName: genericName(out.defaultName, known) } : {}) };
}

async function matchNamed(text0: string, opts: MatchOptions = {}): Promise<MatchDetail> {
  const swap = typeof text0 === 'string' && opts.previous ? await swapTo(text0, opts) : undefined;
  if (swap) return swap;
  const d = await realChange(await matchTraced(text0, opts), opts);
  if (typeof text0 !== 'string') return d;
  // Everything the gun does traces to a typed word (trace.ts): what nothing typed asked for is taken out.
  // A typo asks as the word it stands for ("homign" → homing, "lazer" → laser): the reader's own corrections.
  // Only a typo or a word of the slang table asks as the word it stands for: a word read as another it only
  // resembles ("spidery" → spider, "bandaged" → bandage) asks nothing of its own (the owner's allowlist, allow.ts).
  const fixes = (d.readNotes ?? []).flatMap((n) => {
    const m = /^'?([^']+?)'? → ([a-z][a-z ]*)$/.exec(n) ?? /^(.+?): read as "(.+)" \(a typo\)$/.exec(n);
    if (!m || /\(guess\)|a theme/.test(n)) return [];
    const from = m[1]!.toLowerCase(), to = m[2]!.toLowerCase();
    // A word made from a thing ("spidery", "windy", "miner", "bandaged") is a describing word, no typo of it.
    const derived = /(?:y|ey|ish|ier|er|ers|ed|d)$/.test(from) && !to.endsWith(from.slice(-2)) && !to.endsWith(from.slice(-1));
    // A word of the curated slang table ("spicy" → fire, "noxious" → poison) asks what it stands for.
    const slang = SYNONYMS.get(from)?.replace(/\*$/, '') === to;
    return slang || / \(a typo\)$/.test(n) || (!derived && editDistance(from, to, 2) <= Math.max(1, Math.floor(to.length / 4))) ? [m[2]!] : [];
  });
  const traced = traceToWords(d.recipe, fixes.length ? `${text0} ${fixes.join(' ')}` : text0, opts.previous ? normalize(opts.previous) : undefined);
  if (traced === d.recipe) return thingEffect(text0, d, opts);
  const recipe = normalize({ ...traced, look: { ...traced.look, name: nameWithoutTaken(d.recipe, traced, text0) } });
  if (d.recipe.undo) recipe.undo = d.recipe.undo;
  if (d.recipe.guess) recipe.guess = d.recipe.guess;
  recipe.description = describe(recipe);
  return thingEffect(text0, { ...d, recipe }, opts);
}

/** A fresh gun of a bare thing does the thing's one obvious effect (concept.ts thingEffect, nature.ts). */
async function thingEffect(text: string, d: MatchDetail, opts: MatchOptions): Promise<MatchDetail> {
  if (opts.previous || typeof text !== 'string' || text.trim() === '') return d;
  try {
    conceptMerge ??= import('./concept');
    return (await conceptMerge).thingEffect(text, d);
  } catch {
    return d;
  }
}

/**
 * The name without the words of what the trace took out ("Bouncing Ducky Gun" when nothing bounces): an effect's
 * or a flight's name word goes when the effect went, unless the player typed that word.
 */
function nameWithoutTaken(before: Recipe, after: Recipe, text: string): string {
  const kinds = new Set(after.rules.map((x) => x.effect.kind as string));
  const flights = new Set<string>(after.projectile.flight);
  const gone = new Set<string>();
  for (const x of before.rules) if (!kinds.has(x.effect.kind)) gone.add(EFFECT_ADJ[x.effect.kind].toLowerCase());
  for (const f of before.projectile.flight) if (!flights.has(f)) gone.add(FLIGHT_ADJ[f].toLowerCase());
  const typed = new Set(text.toLowerCase().split(/[^a-z0-9]+/));
  const ws = after.look.name.split(/\s+/);
  const kept = ws.filter((w) => !gone.has(w.toLowerCase()) || typed.has(w.toLowerCase()));
  return kept.length === 0 ? 'Gun' : kept.length === 1 && /^(?:gun|launcher|blaster|shooter)$/i.test(kept[0]!) ? 'Gun' : kept.join(' ');
}

/** "make it a sword", "turn it into a banana", "change it to a minigun", "it's a crossbow now": the thing named. */
const MAKE_A = [
  /^(?:(?:ok(?:ay)?|now|please|just|and|then|so)\s+)*(?:make|turn)\s+(?:it|this|the\s+gun|my\s+gun)\s+(?:into\s+(?:an?\s+|the\s+|some\s+)?|(?:an?|the)\s+)(.+?)(?:\s+(?:instead|now))?\s*[.!]*$/i,
  /^(?:(?:ok(?:ay)?|now|please|just)\s+)*(?:change|switch|swap)\s+(?:it\s+)?(?:to|into|for)\s+(?:an?\s+|the\s+|some\s+)?(.+?)(?:\s+(?:instead|now))?\s*[.!]*$/i,
  /^(?:now\s+)?it(?:'s|s|\s+is)\s+(?:an?|the)\s+(.+?)(?:\s+(?:instead|now))?\s*[.!]*$/i,
];
/** What follows "make it a" that is no thing ("a bit faster", "a lot bigger"). */
const NOT_A_THING = /^(?:bit|little|lot|tad|touch|smidge|ton|whole\s+lot|lil)\b/i;

/**
 * "make it a X" is a fresh X (its name, frame, shot and flights), keeping only what the player typed onto the
 * gun before: effects that were not the old thing's or class's own, and a typed colour. Undefined when the text
 * is not such a swap, or X is not a gun or a thing.
 */
async function swapTo(text0: string, opts: MatchOptions): Promise<MatchDetail | undefined> {
  const t = text0.trim();
  const x = MAKE_A.map((re) => re.exec(t)?.[1]).find((m) => m !== undefined)?.trim();
  if (!x || NOT_A_THING.test(x) || /\b(?:and|but|also|plus)\b/.test(x)) return undefined;
  const prev = normalize(opts.previous);
  const fresh = await matchDetailed(x, { embed: opts.embed });
  const f = fresh.recipe;
  const isThing = fresh.archetypeFound || f.projectile.model !== undefined || f.projectile.thing !== undefined || f.look.object !== undefined
    || f.emitter.kind === 'melee' || f.look.companion !== undefined || f.projectile.shape !== 'sphere';
  if (!isThing) return undefined;
  // A thing made another thing ("make it a frisbee" on a boomerang gun) is the edit layer's swap (edits.ts).
  const weapon = (r: Recipe) => r.cls !== undefined || r.emitter.kind === 'melee';
  // A thing made another thing ("make it a frisbee" on a boomerang gun, "make it a snake" on a bee shotgun) is the
  // edit layer's swap (edits.ts): the thing goes, a weapon noun typed with it stays.
  const oldThing = thingOfName(prev);
  const xIsWeapon = weapon(f) || fresh.archetypeFound;
  // "make it a sniper" on a gun of bees: the weapon named replaces the gun and its bees (held-and-said); a thing named
  // for a thing is the edit layer's.
  if ((oldThing !== undefined && prev.emitter.kind !== 'melee' && !(fresh.archetypeFound && weapon(f) && f.projectile.thing === undefined))
    || (!xIsWeapon && !weapon(prev))) return undefined;
  // What the player typed onto the old gun: effects and flights that are not the old thing's or class's own.
  const own = oldThing ? (await matchDetailed(oldThing, { embed: opts.embed })).recipe : undefined;
  const ownKinds = new Set(own?.rules.map((r) => r.effect.kind) ?? []);
  const freshKinds = new Set(f.rules.map((r) => r.effect.kind));
  // A gun of a thing made a weapon goes whole (ruling D: "make it a sniper" on homing poison bees replaces them all).
  const whole = oldThing !== undefined;
  const carried = whole ? [] : prev.rules.filter((r) => r.of !== 'arch' && r.of !== 'thing' && !ownKinds.has(r.effect.kind) && !freshKinds.has(r.effect.kind)
    && !(/^summon/.test(r.effect.kind) && prev.look.companion !== undefined));
  const flights = whole ? [] : prev.projectile.flight.filter((fl) => EFFECT_FLIGHTS.has(fl) && !(own?.projectile.flight ?? []).includes(fl)
    && !f.projectile.flight.includes(fl) && !(fl === 'piercing' && prev.emitter.kind === 'melee') && f.emitter.kind !== 'melee');
  // A colour the player typed: a word of the old name that reads as a colour.
  let colour: string | undefined;
  for (const w of prev.look.name.split(/\s+/)) {
    if (w.length < 3 || new RegExp(`\\b${w}\\b`, 'i').test(f.look.name)) continue;
    const c = await matchTraced(w.toLowerCase(), { embed: opts.embed, guess: false });
    if (c.colourWord && c.recipe.rules.length === 0 && c.recipe.look.primary === prev.look.primary) { colour = w; break; }
  }
  if (prev.look.paint !== undefined) colour ??= "paint";
  const flight = flights.length > 0 ? [...f.projectile.flight.filter((fl) => fl !== 'straight'), ...flights] : f.projectile.flight;
  // The fresh X's name, with the old name's words for what it keeps ("Freezing Pistol" made a shotgun: "Freezing Shotgun").
  const keptAdj = prev.look.name.split(/\s+/).filter((w) => carried.some((r) => EFFECT_ADJ[r.effect.kind] === w) && !f.look.name.split(' ').includes(w));
  const name = [...keptAdj, typedName(f.look.name, x, f)].join(' ').split(' ').slice(-4).join(' ');
  const recipe = normalize({ ...f, rules: [...f.rules, ...carried].slice(0, LIMITS.maxRules), projectile: { ...f.projectile, flight },
    look: { ...f.look, name, ...(colour ? { primary: prev.look.primary, ...(prev.look.paint !== undefined ? { paint: prev.look.paint } : {}) } : {}) } });
  recipe.undo = prev;
  recipe.description = describe(recipe);
  const lostName = prev.look.name.split(/\s+/).filter((w) => !recipe.look.name.split(' ').includes(w));
  return { ...fresh, recipe, coverage: 1, readNotes: [`replaced: ${lostName.join(' ').toLowerCase() || prev.look.name.toLowerCase()}`, ...fresh.readNotes].slice(0, MAX_NOTES) };
}

export const LASER_SHOTS = /\b(?:laser|lazer|lasor|lazor)s?[\s-]+(?:bullets?|rounds?|shots?|bolts?|ammo|beams?|blasts?|shells?|pellets?|slugs?)\b/i;
/**
 * "a revolver with laser bullets": on a gun that is not a laser, the shots look like laser bolts (thin, glowing,
 * sparking). Look only: how the gun fires stays its own.
 */
/** "laser pistol", "laser harpoon": a laser word before the weapon that is the gun. */
const LASER_BEFORE = /\b(?:laser|lazer)\s+(?=(?:pistols?|revolvers?|rifles?|shotguns?|smgs?|snipers?|miniguns?|crossbows?|bows?|harpoons?|cannons?|uzis?|magnums?|blasters?|launchers?)\b)/i;
function laserLook(text: string, r: Recipe): Recipe {
  if (!(LASER_SHOTS.test(text) || LASER_BEFORE.test(text)) || r.emitter.kind === 'beam' || r.emitter.kind === 'melee') return r;
  const p = r.projectile;
  return { ...r, projectile: { ...p, shape: 'shard', glyph: '', model: undefined, size: Math.min(p.size, 0.1) },
    look: { ...r.look, glow: 1, trail: 'spark', impact: r.look.impact ?? 'zap' } };
}

/** "no change" is said only of an edit that left the gun as it was (a later pass may have changed it: "3 barrels"). */
function realChange(d: MatchDetail, opts: MatchOptions): MatchDetail {
  if (!d.noChange || !opts.previous || /nothing to undo/.test(d.noChange)) return d;
  if (sameGun(normalize(d.recipe), normalize(opts.previous))) return d;
  const { noChange: _n, ...rest } = d;
  return rest;
}

async function matchTraced(text0: string, opts: MatchOptions = {}): Promise<MatchDetail> {
  if (typeof text0 !== 'string') return matchPlain(text0, opts);
  await loadRealWords();
  // "a gun shaped like a duck", "duck-shaped shotgun": the gun IS the duck and fires as the rest of the words say.
  // "a jar of wasps", "tornado in a bottle": the container is the gun, and it fires what is in it.
  const held = opts.previous ? undefined : containerAs(text0);
  if (held !== undefined) {
    const d = await matchTraced(held, opts);
    // Named for what it holds and what holds it ("Wasp Jar", "Thunderstorm Jar"): the shape word and the gun word go.
    const box = /(\S+)-shaped\b/.exec(held)?.[1] ?? 'jar';
    const inside = d.recipe.look.name.split(' ').filter((w) => !/-shaped$/i.test(w) && w.toLowerCase() !== box);
    while (inside.length > 1 && /^(?:gun|blaster|launcher|shooter|cannon)$/i.test(inside.at(-1)!)) inside.pop();
    const name = [...inside.slice(-2), box.charAt(0).toUpperCase() + box.slice(1)].join(' ');
    const recipe = { ...d.recipe, look: { ...d.recipe.look, name } };
    return { ...d, recipe, nestingCue: d.nestingCue || hasNestingCue(text0.toLowerCase()) };
  }
  const shaped = shapedAs(text0);
  if (shaped) return shapedGun(shaped, opts);
  // "releases cats", "chickens that attack": the creatures land and stay, and chase.
  const loose = opts.loose ? undefined : letLoose(text0);
  if (loose !== undefined) {
    const d = await matchDetailed(loose, { ...opts, loose: true });
    const recipe = withCritter(d.recipe);
    // Only a creature is let loose ("enemies drop hearts" is a pickup): anything else reads as typed.
    if (recipe !== d.recipe) {
      recipe.description = describe(recipe);
      return { ...d, recipe };
    }
  }
  // What the player meant (intent.ts): typos, sounds, similes, idioms and conditions said plainly first.
  const intent = readIntent(text0, (w) => knownWord(w) || realWord(w));
  const d = await matchPlain(intent.text, opts);
  // What the gun looks like in the hand (frame.ts): the weapon class, its barrels, attachments, colours.
  // A creature shot chases only when it lands and stays (creatures.ts).
  // A gun of a thing wears the thing's colours unless a colour was typed (oneeffect.ts thingColours).
  // A typo the reader corrected ("revlover → revolver") draws as the word it stands for.
  let seen = intent.text;
  for (const n of d.readNotes ?? []) {
    const m = /^([a-z][a-z-]*) → ([a-z]+)$/.exec(n);
    if (m && !/\(guess\)|a theme/.test(n)) seen = seen.replace(new RegExp(`\\b${m[1]}\\b`, 'gi'), m[2]!);
  }
  const framed = laserLook(seen, creatureFlight(text0, opts.previous, withFrame(text0, seen, opts.previous, d.recipe)));
  // An undo brings the gun back exactly, colours and all.
  const recipe = /^\s*(?:undo|revert|go\s+back|change\s+it\s+back|put\s+it\s+back|take\s+(?:that|it)\s+back|back\s+to\s+|ctrl\s*z)/i.test(text0)
    ? framed : thingColours(framed, opts.previous ? normalize(opts.previous) : undefined);
  const notes = intent.notes.map((n) => `${n.words.join(' ')}: ${n.note}`);
  // An edit whose look already was what it asks ("make it red" on a red gun) changed nothing: say so.
  let noChange = d.noChange;
  if (!noChange && opts.previous && sameGun(recipe, normalize(opts.previous))) {
    const what = text0.toLowerCase().replace(/^\s*(?:please\s+)?(?:now\s+)?(?:make|turn|paint|change)\s+(?:it|the\s+gun)\s+(?:into\s+)?(?:an?\s+)?/, '').trim();
    noChange = `no change: already ${what && what.length <= 40 ? what : `the ${opts.previous.look.name}`}`;
  }
  return { ...d, recipe, ...(noChange ? { noChange } : {}), ...(notes.length ? { readNotes: [...notes, ...d.readNotes], intent: intent.notes } : {}) };
}

/** Words that say only "a gun" or "change it": a shaped gun of only these fires as a plain gun (or as it did). */
const SHAPE_FILLER = /^(?:(?:a|an|the|some|gun|guns|weapon|make|turn|it|into|now|its|is|that|which|please)\s*)*$/;

/** A gun drawn as a thing (Look.object) that fires as `rest` says: normal shots unless the rest names others. */
async function shapedGun(s: { thing: string; object: string; rest: string }, opts: MatchOptions): Promise<MatchDetail> {
  const prev = opts.previous ? normalize(opts.previous) : undefined;
  const plain = SHAPE_FILLER.test(s.rest);
  const d: MatchDetail = plain && prev
    ? { recipe: { ...prev, undo: prev }, archetypeFound: false, coverage: 1, unreadWords: [], readNotes: [], readParts: true }
    : await matchDetailed(plain ? 'pistol' : s.rest, opts);
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const thing = s.thing.split(' ').map(cap).join(' ');
  const base = plain && !prev ? 'Gun' : d.recipe.look.name.replace(/^.*-Shaped\s+/, '');
  const name = `${thing}-Shaped ${base}`.length <= 28 ? `${thing}-Shaped ${base}` : `${thing}-Shaped Gun`;
  const recipe = normalize(thingColours({ ...d.recipe, look: { ...d.recipe.look, object: s.object, name } }, prev));
  if (prev) recipe.undo = prev;
  recipe.description = describe(recipe);
  return { ...d, recipe, defaultName: name, readNotes: [`${s.thing}: the gun is shaped like it`, ...d.readNotes] };
}

/** Two recipes that play and look the same (name, description and history aside). */
function sameGun(a: Recipe, b: Recipe): boolean {
  const key = (r: Recipe) => { const { description: _d, undo: _u, guess: _g, ...rest } = r; return JSON.stringify({ ...rest, look: { ...rest.look, name: '' } }); };
  return key(a) === key(b);
}

async function matchPlain(text0: string, opts: MatchOptions = {}): Promise<MatchDetail> {
  // "add a freezing slow effect to every hit": the effect sentence's frame words made plain (mechanics.ts plainEffects).
  const text = typeof text0 === 'string' ? plainEffects(text0) : text0;
  // Mechanic phrases (mechanics.ts) are read exactly: the rest of the text is read as usual, then they are set.
  const m = typeof text === 'string' ? mechanicsOf(text, isWeaponWord, opts.previous !== undefined || opts.plainEdit === true) : undefined;
  if (!m) { const d0 = await matchCore(text, opts); const mb = meleeBody(d0.recipe); return mb === d0.recipe ? d0 : { ...d0, recipe: mb }; }
  const prev = opts.previous ? normalize(opts.previous) : undefined;
  let d: MatchDetail;
  if (onlyMechanicFiller(m.rest)) {
    d = prev ? { recipe: { ...prev, undo: prev }, archetypeFound: false, coverage: 1, unreadWords: [], readNotes: [], readParts: true }
      : await matchCore('pistol', opts);
  } else {
    d = await matchCore(m.rest, opts);
  }
  const recipe = normalize(m.apply(d.recipe, prev));
  if (prev) recipe.undo = d.recipe.undo ?? prev;
  return { ...d, recipe, coverage: Math.max(d.coverage, 0.9) };
}

async function matchCore(text: string, opts: MatchOptions): Promise<MatchDetail> {
  tidyLayer ??= import('./tidy');
  const tidy = await tidyLayer;
  const clean = typeof text === 'string' ? tidy.stripSlang(text) : text;
  const d = noPhantomCharge(await readStatsLayer(clean, opts));
  // A fresh gun gets the tidy pass (tidy.ts); an edit, and the edit layer's own fresh reading, do not.
  if (opts.previous || opts.plainEdit || typeof clean !== 'string' || clean.trim() === '') return cleanName(d, clean, opts);
  try {
    return cleanName(await tidy.tidyNew(clean, d, (t) => matchPlain(t, {})), clean, opts);
  } catch {
    return d;
  }
}

/** Verbs a reading can leave in a name ("Pillow Puts", "Mirror Reflects"): never name words. */
const NAME_VERBS = new Set(['puts', 'makes', 'reflects', 'pulls', 'gets', 'does', 'goes', 'lets', 'takes',
  'gives', 'turns', 'sends', 'keeps', 'eats', 'breathes', 'throws', 'shoots', 'spits']);

/**
 * A made-up name never says a word twice ("Mighty Mighty Pistol") or keeps a stray verb. A name the
 * player typed ("call it …"), or one an edit left as it was, is theirs and stays.
 */
function cleanName(d: MatchDetail, text: unknown, opts: MatchOptions): MatchDetail {
  if (typeof text !== 'string' || withoutRename(text) !== text) return d;
  const name = d.recipe.look.name;
  if (opts.previous && normalize(opts.previous).look.name === name) return d;
  const seen = new Set<string>();
  const ws = name.split(' ').filter((w) => {
    const k = w.toLowerCase();
    if (seen.has(k) || NAME_VERBS.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Words the reader joins up are shown as typed ("Yoyo" → "Yo-Yo", "Hotdog" → "Hot Dog").
  const next = (ws.length > 0 ? ws.join(' ') : name).replace(/\bYoyo(s?)\b/g, 'Yo-Yo$1').replace(/\bHotdog(s?)\b/g, 'Hot Dog$1');
  if (next === name) return d;
  return { ...d, recipe: { ...d.recipe, look: { ...d.recipe.look, name: next } }, ...(d.defaultName === name ? { defaultName: next } : {}) };
}
let tidyLayer: Promise<typeof import('./tidy')> | undefined;

/**
 * Only a charge emitter waits on chargeS (sim.ts); any other keeps none, so no card, readback or
 * budget line shows a wind-up the gun never has ("sniper that one shots": no 3 s charge).
 */
function noPhantomCharge(d: MatchDetail): MatchDetail {
  const e = d.recipe.emitter;
  return e.kind === 'charge' || e.chargeS === 0 ? d : { ...d, recipe: { ...d.recipe, emitter: { ...e, chargeS: 0 } } };
}

/** matchDetailed before the tidy pass: the stat edits (stats.ts), then readWhole. */
async function readStatsLayer(text: string, opts: MatchOptions): Promise<MatchDetail> {
  if (typeof text !== 'string' || opts.plainEdit || text.trim() === '') return readWhole(text, opts);
  try {
    const { ops, rest } = readStats(text, opts.previous !== undefined);
    if (ops.length === 0) return readWhole(text, opts);
    const restText = onlyFiller(rest) ? '' : rest;
    const prev = opts.previous ? normalize(opts.previous) : undefined;
    const base: MatchDetail = restText !== '' ? await readWhole(restText, opts)
      : prev ? { recipe: prev, archetypeFound: false, coverage: 1, unreadWords: [], readNotes: [], readParts: true }
        : await readWhole('', opts);
    const { recipe, changes } = applyStats(base.recipe, ops);
    if (prev) recipe.undo = prev;
    const key = (r: Recipe) => JSON.stringify([r.emitter, r.projectile, r.rules, { ...r.look, name: '' }]);
    const same = prev !== undefined && key(recipe) === key(prev);
    const { noChange: _n, ...rest2 } = base;
    return {
      ...rest2, recipe, statChanges: changes, readParts: true,
      ...(same ? { noChange: `no change: ${changes.map((c) => c.text).join('; ')}` } : {}),
    };
  } catch {
    return readWhole(text, opts);
  }
}

/** Only words that say "change it" are left ("make it", "and", "with"). */
function onlyFiller(rest: string): boolean {
  return rest.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
    .every((w) => STAT_FILLER.has(w));
}
const STAT_FILLER = words('make it the its a an and with but also please pls now then so give have gun weapon to be should i want can you could lets let me my this that is are has more just and its');

/** matchDetailed without the stat edits (stats.ts): the edit layer, then the lexicon and concept reading. */
async function readWhole(text: string, opts: MatchOptions): Promise<MatchDetail> {
  if (opts.previous && !opts.plainEdit && typeof text === 'string' && text.trim() !== '') {
    try {
      editLayer ??= import('./edits');
      const { readEdit } = await editLayer;
      return await readEdit(text, opts, (t, o) => matchPlain(t, { ...o, plainEdit: true }));
    } catch {
      // The plain reading below.
    }
  }
  const plain = await matchLexicon(text, opts);
  if (typeof text !== 'string' || text.trim() === '') return plain;
  try {
    conceptMerge ??= import('./concept');
    const { mergeConcept } = await conceptMerge;
    return await mergeConcept(text, opts, plain, matchLexicon);
  } catch {
    return plain;
  }
}

/** The lexicon matcher alone (no concept reading). */
export async function matchLexicon(text: string, opts: MatchOptions = {}): Promise<MatchDetail> {
  try {
    await loadRealWords();
    const m = await matchAt(typeof text === 'string' ? text : '', 1, opts.previous, opts.embed, undefined, opts.guess !== false);
    const t = typeof text === 'string' ? text : '';
    return {
      recipe: m.recipe, archetypeFound: m.archetypeFound,
      coverage: m.content === 0 ? 1 : m.understood / m.content,
      colourWord: m.colourWord, archetypeStats: m.archetypeStats, ...(m.themed ? { themed: true } : {}),
      ...(m.kindWord ? { kindWord: true } : {}), ...(m.readParts ? { readParts: true } : {}),
      nestingCue: hasNestingCue(t), unreadWords: [], readNotes: [...new Set(m.notes)].slice(0, MAX_NOTES), heard: m.heard,
      // The name matchAt gave the fresh gun (after normalize): mergeTags replaces only this one.
      ...(opts.previous ? {} : { defaultName: m.recipe.look.name }),
    };
  } catch {
    const recipe = normalize(opts.previous ?? { ...STARTER, look: { ...STARTER.look, ...hashedColours(String(text)) } });
    return { recipe, archetypeFound: false, coverage: 0, unreadWords: [], readNotes: [] };
  }
}

/** Phrase embeddings per embedder, computed once. */
const phraseVectors = new WeakMap<Embedder, Promise<number[][]>>();

function cosine(a: number[], b: number[]): number {
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]!;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

async function embedHits(unknown: { tok: Tok; seg: number }[], embed: Embedder): Promise<Hit[]> {
  try {
    let phrases = phraseVectors.get(embed);
    if (!phrases) {
      const pending = embed(LEXICON_PHRASES.map((p) => p.text));
      phrases = pending;
      phraseVectors.set(embed, pending);
      // A failed call is not cached: the next prompt tries the embedder again.
      pending.catch(() => { if (phraseVectors.get(embed) === pending) phraseVectors.delete(embed); });
    }
    const [pv, uv] = await Promise.all([phrases, embed(unknown.map((u) => u.tok.t))]);
    const hits: Hit[] = [];
    unknown.forEach((u, k) => {
      let best = -1; let bestScore = EMBED_MIN_COSINE;
      pv.forEach((v, j) => {
        const score = cosine(uv[k] ?? [], v);
        if (score >= bestScore) { best = j; bestScore = score; }
      });
      if (best >= 0 && bestScore >= EMBED_MIN_COSINE) {
        hits.push({ entry: LEXICON_PHRASES[best]!.entry, archetype: false, seg: u.seg, at: u.tok.i, len: 1, typed: [u.tok.t], negated: false, intensity: 1 });
      }
    });
    return hits;
  } catch {
    return [];
  }
}

/** Shot size and damage a spawned child must have: half its parent's final values. */
interface ChildScale { size: number; damage: number }

/** One level's reading. `content` and `understood` count words, children included. */
interface Reading {
  recipe: Recipe; archetypeFound: boolean; content: number; understood: number;
  colourWord: boolean; archetypeStats: KnobStats; themed: boolean; kindWord: boolean; readParts: boolean;
  /** How words outside the lexicon were read, children included (see MatchDetail.readNotes). */
  notes: string[];
  /** The weapon noun's canonical words and entry, for a parent's name ("Shotgun of Shotguns"). */
  noun?: { words: string[]; entry: LexiconEntry };
  /** Typed tokens read as parts (no guesses), and those of the weapon noun (see MatchDetail.heard). */
  heard: { words: string[]; archetype: string[] };
}

/**
 * Triggers whose shot keeps flying, so growing it shows. Gun-level triggers (onEmpty,
 * whileHeld, onTimer, ...) have no shot at all: grow on them does nothing in the sim.
 */
const GROWS: ReadonlySet<Trigger> = new Set<Trigger>(['onFire', 'onBounce']);

/**
 * True when `r` already fires like weapon noun `entry` (an edit naming the gun it is changes
 * nothing about how it fires): same kind, same shots at once, same body, and a fire rate
 * within 3× of the noun's (calibration may have moved it).
 */
function isWeapon(r: Recipe, entry: LexiconEntry): boolean {
  const a = entry.apply;
  const rate = a.emitter?.rate ?? STARTER.emitter.rate;
  return r.emitter.kind === (a.emitter?.kind ?? STARTER.emitter.kind) && r.emitter.count === (a.emitter?.count ?? STARTER.emitter.count)
    && r.look.body === (a.look?.body ?? r.look.body) && r.emitter.rate <= rate * 3 && r.emitter.rate >= rate / 3;
}

const knobStats = (r: Recipe): KnobStats => ({
  damage: r.projectile.damage, rate: r.emitter.rate, size: r.projectile.size, speed: r.projectile.speed,
});

/** "call it the Icebox" → "The Icebox": each word capitalised, cut to RENAME_MAX at a word. */
function renameOf(typed: string): string {
  const ws = typed.trim().split(/\s+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  const out: string[] = [];
  for (const w of ws) {
    if ([...out, w].join(' ').length > RENAME_MAX) break;
    out.push(w);
  }
  return out.join(' ');
}

/** True when the clause from `from` on has a condition ("on kill", "when I jump"). */
function conditionAfter(toks: Tok[], from: number): boolean {
  const rest: string[] = [];
  for (let k = from; k < toks.length && toks[k]!.t !== BREAK; k++) rest.push(toks[k]!.t);
  const joined = rest.join(' ');
  return rest.length > 0 && CONDITIONS.some((c) => c.re.test(joined));
}

/** True when a payload phrase ("rocket", "bomb", "mines") is in `toks`. */
function hasPayload(toks: Tok[]): boolean {
  return toks.some((_, pos) => PAYLOAD_PHRASES.some((ph) => phraseAt(ph, toks, pos)));
}

/**
 * In an edit, whether weapon noun `h` names what the gun becomes ("make it a shotgun", a bare
 * "shotgun") rather than a likeness ("looks like a shotgun") or a part ("shotgun shells").
 */
function namesTheGun(h: Hit, raw: string[]): boolean {
  const before: string[] = [];
  for (let k = h.at - 1; k >= 0 && before.length < 3 && raw[k] !== BREAK; k--) if (!FILLERS.has(raw[k]!)) before.push(raw[k]!);
  if (before.some((w) => LIKENESS.has(w))) return false;
  return !PART_NOUNS.has(raw[h.at + h.len] ?? '');
}

async function matchAt(fullText: string, depth: number, previous: Recipe | undefined, embed: Embedder | undefined,
  scale?: ChildScale, guessing = true): Promise<Reading> {
  // A name the text gives ("call it the Icebox") is taken out before anything reads the words.
  const named = depth === 1 ? RENAME_RE.exec(fullText.slice(0, MAX_CHARS)) : null;
  const rename = named ? renameOf(named[1]!) : '';
  const cutText = named && rename ? `${fullText.slice(0, named.index)} ${fullText.slice(named.index + named[0].length)}` : fullText;
  const text = REWRITES.reduce((t, [re, to]) => t.replace(re, to), cutText);
  const raw = tokenize(text);
  // Rung 3 first: a typo of a known word is corrected before anything reads the words, so phrases, conditions
  // and weapon nouns all see it spelt right ("shogtun that heals me when I relaod").
  const typoNotes: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i]!;
    if (t === BREAK || t.length < 5 || knownWord(t) || realWord(t)) continue;
    // Part of a two-word thing the knowledge base knows ("vacuum cleaner").
    if ((i > 0 && realWord(`${raw[i - 1]} ${t}`)) || (i + 1 < raw.length && realWord(`${t} ${raw[i + 1]}`))) continue;
    const fixed = correctTypo(t, TYPO_TARGETS, KNOWN_PREFIXES, WEAPON_NOUNS);
    if (fixed !== undefined && fixed !== t) { raw[i] = fixed; typoNotes.push(`${t} → ${fixed}`); }
  }

  // "fire" right after a subject or "to" is the verb, not the element.
  for (let i = 1; i < raw.length; i++) {
    if (raw[i] === 'fire' && FIRE_VERB_LEAD.has(raw[i - 1]!)) raw[i] = 'fires';
  }
  let toks: Tok[] = raw.map((t, i) => ({ t, i }));

  // Structure: "fires [N] [smaller] X". A weapon noun in X makes it a spawned child gun;
  // otherwise N (if any) is how many shots the gun fires at once.
  // A later verb whose object is a thing with an emoji ("fires a bubble ... releases fish") spawns it too.
  const spawns: SpawnClause[] = [];
  let shotCount: number | undefined;
  let verbAt = -1;
  /** What the first shoot verb shoots, for the name: its tokens and the verb. */
  let shotObject: { toks: Tok[]; verb: string } | undefined;
  for (let i = 0; i < toks.length; i++) {
    if (!SHOOT_VERBS.has(toks[i]!.t)) continue;
    const first = verbAt < 0;
    if (first) verbAt = toks[i]!.i;
    let j = i + 1;
    let count: number | undefined;
    let countAt = -1;
    while (j < toks.length && (QUANTIFIERS.has(toks[j]!.t) || isNumber(toks[j]!.t))) {
      if (isNumber(toks[j]!.t)) { count = parseNumber(toks[j]!.t); countAt = j; }
      j++;
    }
    const smaller = j < toks.length && SMALL_ADJ.has(toks[j]!.t);
    if (smaller) j++;
    let k = j;
    while (k < toks.length && toks[k]!.t !== BREAK && !OBJECT_STOP.has(toks[k]!.t)) k++;
    const object = toks.slice(j, k);
    const isObject = object.length > 0 && !NOT_AN_OBJECT.has(object[0]!.t);
    if (first && isObject) shotObject = { toks: object, verb: toks[i]!.t };
    // "shoots grenades" with no other weapon word is a grenade launcher, not a pistol whose
    // bullets release grenades: the weapon noun stays in the text and sets the gun.
    const isGun = first && isObject && !smaller && hasArchetype(object)
      && !hasWeaponWord([...toks.slice(0, i), ...toks.slice(k)]);
    if (isGun) {
      if (count !== undefined && countAt >= 0) {
        shotCount = count;
        toks = [...toks.slice(0, countAt), ...toks.slice(countAt + 1)];
      }
      continue;
    }
    // A thing that is shot as an extra ("also shoots a rocket", "shoots a bomb on kill") is released, not fired.
    const extra = isObject && !isGun && hasPayload(object) && (ALSO.has(toks[i - 1]?.t ?? '') || conditionAfter(toks, k));
    if (isObject && (hasWeaponWord(object) || extra || (!first && object.some((o) => glyphFor(o.t) !== undefined)))) {
      if (first) shotObject = undefined;
      // Past maxDepth the child is dropped, words and all.
      const marker: Tok[] = depth < LIMITS.maxDepth ? [{ t: `${SPAWN}${spawns.length}`, i: toks[i]!.i }] : [];
      if (depth < LIMITS.maxDepth) spawns.push({ childText: object.map((o) => o.t).join(' '), count: count ?? 1 });
      toks = [...toks.slice(0, i), ...marker, ...toks.slice(k)];
    } else if (count !== undefined && countAt >= 0) {
      shotCount = count;
      toks = [...toks.slice(0, countAt), ...toks.slice(countAt + 1)];
    }
  }

  // Explicit times ("charges for one second", "reloads in 0.5 s"): the number and unit are read and removed.
  let chargeTime: number | undefined;
  let reloadTime: number | undefined;
  for (const [re, set] of [[CHARGE_TIME_RE, (v: number) => { chargeTime = v; }], [RELOAD_TIME_RE, (v: number) => { reloadTime = v; }]] as const) {
    const joined = toks.map((t) => t.t).join(' ');
    const m = re.exec(joined);
    if (!m) continue;
    const num = m[1] ?? m[2]!;
    set(secondsOf(num));
    // Remove the number and its unit words only.
    const numStart = joined.slice(0, m.index).split(' ').length - 1 + m[0].split(" ").findIndex((_w, k, all) => all.slice(k).join(' ').startsWith(num));
    const unitLen = num.split(' ').length + 1;
    toks = [...toks.slice(0, numStart), ...toks.slice(numStart + unitLen)];
  }

  // Desperation: "faster the lower my health". Its words are understood and removed.
  let desperation = 0;
  /** The first desperation phrase, for the name. */
  let desperate: Hit | undefined;
  for (let n = 0; n < 3; n++) {
    const joined = toks.map((t) => t.t).join(' ');
    const m = DESPERATION_RE.exec(joined);
    if (!m) break;
    const start = joined.slice(0, m.index).split(' ').length - 1;
    const len = m[0].trim().split(' ').length;
    desperate ??= { entry: DESPERATE, archetype: false, seg: -1, at: toks[start]!.i, len, negated: false, intensity: 1,
      typed: toks.slice(start, start + len).map((t) => t.t) };
    toks = [...toks.slice(0, start), ...toks.slice(start + len)];
    desperation = DESPERATION;
  }

  // Through walls: "pierces walls", "goes through walls and enemies". Its words are understood and removed.
  const wallFlights = new Set<Flight>();
  /** The first wall phrase, for the name; negated ("no longer goes through walls") takes phasing off in an edit. */
  let walled: Hit | undefined;
  for (let n = 0; n < 3; n++) {
    const joined = toks.map((t) => t.t).join(' ');
    const m = WALLS_RE.exec(joined);
    if (!m) break;
    const start = joined.slice(0, m.index).split(' ').length - 1;
    const len = m[0].trim().split(' ').length;
    const negated = lookBack(toks, start, 2).some((w) => NEGATIONS.has(w));
    walled ??= { entry: WALLS, archetype: false, seg: -1, at: toks[start]!.i, len, negated, intensity: 1,
      typed: toks.slice(start, start + len).map((t) => t.t) };
    toks = [...toks.slice(0, start), ...toks.slice(start + len)];
    if (!negated) {
      wallFlights.add('phasing');
      if (m[1] !== undefined || m[2] !== undefined) wallFlights.add('piercing');
    }
  }

  // Clauses.
  const segments: Segment[] = [];
  let current: Tok[] = [];
  for (const tok of [...toks, { t: BREAK, i: -1 }]) {
    if (tok.t === BREAK || SEPARATORS.has(tok.t)) {
      if (current.length > 0) segments.push({ toks: current, used: [] });
      current = [];
    } else current.push(tok);
  }

  // Content words for coverage, counted before conditions take theirs (a condition understands its words).
  const isContent = (t: string): boolean => !t.startsWith(SPAWN) && !STOPWORDS.has(t) && !isNumber(t)
    && !GUN_WORDS.some((w) => wordMatches(w, t, true));
  const contentTotal = segments.reduce((n, seg) => n + seg.toks.filter((t) => isContent(t.t) && !SHOOT_VERBS.has(t.t)).length, 0);

  // Conditions: the first one in a clause sets its trigger; its words are removed.
  for (const seg of segments) {
    const joined = seg.toks.map((t) => t.t).join(' ');
    for (const cond of CONDITIONS) {
      const m = cond.re.exec(joined);
      if (!m) continue;
      seg.trigger = cond.trigger;
      if (cond.everyS) seg.everyS = cond.everyS(m);
      if (cond.n) seg.n = Math.min(LIMITS.ruleN[1], Math.max(LIMITS.ruleN[0], cond.n(m)));
      // Every phrase of the winning condition is its words ("when the mag is empty the last bullet ...").
      for (let found: RegExpExecArray | null = m, n = 0; found && n < 4; n++) {
        const at = seg.toks.map((t) => t.t).join(' ');
        const start = at.slice(0, found.index).split(' ').filter(Boolean).length;
        const len = found[0].split(' ').filter(Boolean).length;
        seg.toks = [...seg.toks.slice(0, start), ...seg.toks.slice(start + len)];
        found = cond.re.exec(seg.toks.map((t) => t.t).join(' '));
      }
      break;
    }
    seg.used = seg.toks.map(() => false);
  }

  // Phrases, longest first, each token used once.
  const hits: Hit[] = [];
  const archetypeWords = new Set<number>();
  segments.forEach((seg, s) => {
    for (const ph of PHRASES) {
      for (let pos = 0; pos < seg.toks.length; pos++) {
        if (!phraseAt(ph, seg.toks, pos, seg.used)) continue;
        for (let k = 0; k < ph.words.length; k++) {
          seg.used[pos + k] = true;
          if (ph.archetype) archetypeWords.add(seg.toks[pos + k]!.i);
        }
        const back = lookBack(seg.toks, pos, 2, seg.used);
        const hit: Hit = {
          entry: ph.entry, archetype: ph.archetype, seg: s, at: seg.toks[pos]!.i, len: ph.words.length,
          typed: seg.toks.slice(pos, pos + ph.words.length).map((t) => t.t),
          negated: back.some((w) => NEGATIONS.has(w)),
          intensity: INTENSIFIERS.has(back[0] ?? '') ? 2 : DIMINISHERS.has(back[0] ?? '') ? 0.5 : 1,
        };
        // "splits into 5", "chains to 4 enemies": a number just after an effect is its count.
        if (ph.entry.apply.addRules?.length) {
          for (let k = pos + ph.words.length; k < Math.min(seg.toks.length, pos + ph.words.length + 3); k++) {
            if (!seg.used[k] && isNumber(seg.toks[k]!.t)) { hit.countAfter = parseNumber(seg.toks[k]!.t); seg.used[k] = true; break; }
          }
        }
        hits.push(hit);
      }
    }
  });

  // "5 bullets", "3 shots at once": a number before a shot noun is the shot count.
  for (const seg of segments) {
    seg.toks.forEach((tok, pos) => {
      if (seg.used[pos] || !isNumber(tok.t)) return;
      const next = seg.toks.slice(pos + 1, pos + 3).map((t) => t.t);
      // "10 round revolver", "30 bullet mag", "a 100 round drum": the magazine (stats.ts), never a shot count.
      const magWord = /^(?:mag|mags|magazine|magazines|clip|clips|drum|drums|cylinder|cylinders|belt|box)$/;
      if (next[1] !== undefined && ((/^(?:rounds?|bullets?|shells?)$/.test(next[0] ?? '') && (isWeaponWord(next[1]) || magWord.test(next[1])))
        || (/^shots?$/.test(next[0] ?? '') && (/^(?:revolvers?|six)$/.test(next[1]) || magWord.test(next[1]))))) return;
      if (next.some((w) => COUNT_NOUNS.has(w) || glyphFor(w) !== undefined)) { shotCount = parseNumber(tok.t); seg.used[pos] = true; }
    });
  }

  // The coverage ladder (ladder.ts), rungs 1-3: a synonym, a stem or a typo of a phrase reads a word no phrase took.
  const notes: string[] = [...typoNotes];
  segments.forEach((seg, s) => seg.toks.forEach((tok, pos) => {
    if (seg.used[pos] || !isContent(tok.t) || SHOOT_VERBS.has(tok.t) || glyphFor(tok.t) !== undefined) return;
    const read = readWord(tok.t, LADDER_INDEX);
    // A real word is never read as a typo of another ("cleaner" is not "cleaver").
    if (read?.rung === 'typo' && realWord(tok.t)) return;
    const ph = read && PHRASE_BY_TEXT.get(read.phrase);
    if (!read || !ph) return;
    seg.used[pos] = true;
    const shown = read.phrase.replace(/\*$/, '');
    // A typo is named as it should have been spelt ("explosve" → "explosive"); other reads keep the typed word.
    const typed = read.word !== undefined ? [read.word] : [tok.t];
    hits.push(ladderHit(ph, seg, s, pos, typed));
    notes.push(`${tok.t} → ${read.word ?? shown}`);
  }));

  // Content words: not filler, not a number, not already understood.
  const content: { tok: Tok; seg: number }[] = [];
  segments.forEach((seg, s) => seg.toks.forEach((tok, pos) => {
    if (!seg.used[pos] && isContent(tok.t)) content.push({ tok, seg: s });
  }));
  const unknown = content.filter((c) => glyphFor(c.tok.t) === undefined).slice(0, EMBED_MAX_WORDS);
  const embedded = embed && unknown.length > 0 ? await embedHits(unknown, embed) : [];
  hits.push(...embedded);
  for (const h of embedded) notes.push(`${h.typed[0]} → ${h.entry.phrases[0]!.replace(/\*$/, '')}`);
  const embeddedAt = new Set(embedded.map((h) => h.at));
  // Words before a thing that is shot ("my unread emails") describe it: read as its name, not a part.
  // With no thing the lexicon knows, the shot object's words are the thing itself ("fires a zorp": a Zorp Blaster with a Z glyph).
  const objectToks = shotObject?.toks ?? [];
  const glyphAt = objectToks.findIndex((t) => glyphNoun(t.t) !== undefined);
  const objectRead = objectToks.some((t) => hits.some((h) => h.at <= t.i && t.i < h.at + h.len));
  const thingAt = glyphAt >= 0 ? glyphAt : objectRead ? -1 : objectToks.length;
  const thingWords = new Set(thingAt > 0 ? objectToks.slice(0, thingAt).map((t) => t.i) : []);
  // Anywhere else, the words just before a thing with an emoji describe it too ("unread emails").
  raw.forEach((t, k) => {
    if (t === BREAK || glyphNoun(t) === undefined) return;
    for (let j = k - 1; j >= 0 && k - j <= 2 && raw[j] !== BREAK && !STOPWORDS.has(raw[j]!) && glyphNoun(raw[j]!) === undefined; j--) thingWords.add(j);
  });
  const thingOf = (i: number): string => {
    for (let k = i + 1; k < raw.length && raw[k] !== BREAK; k++) if (glyphNoun(raw[k]!) !== undefined) return raw[k]!;
    return '';
  };
  const inThing = (i: number): boolean => thingWords.has(i);
  const leftover = content.filter((c) => !SHOOT_VERBS.has(c.tok.t) && glyphFor(c.tok.t) === undefined && !embeddedAt.has(c.tok.i)
    && !STRUCTURE_WORDS.has(c.tok.t) && !inThing(c.tok.i));
  // Coverage counts only what was really read: guesses, a thing's own name and structure words stay not understood,
  // so the model (when loaded) is still asked about them.
  const notUnderstood = content.filter((c) => !SHOOT_VERBS.has(c.tok.t) && glyphFor(c.tok.t) === undefined && !embeddedAt.has(c.tok.i)).length;
  for (const c of content) if (inThing(c.tok.i) && glyphFor(c.tok.t) === undefined && !embeddedAt.has(c.tok.i)) notes.push(thingOf(c.tok.i) ? `${c.tok.t} → the ${thingOf(c.tok.i)}` : `${c.tok.t} → what it fires`);
  // Rung 5: a word still unread is taken as an idea that fits its clause's subject (a hash of the word picks it),
  // unless the whole text is a theme ("regret"), which the theme reads.
  const themeOnly = depth === 1 && !previous && spawns.length === 0 && shotCount === undefined && verbAt < 0
    && !hits.some((h) => !h.negated) && !toks.some((t) => GUN_WORDS.some((w) => wordMatches(w, t.t, true)));
  if (themeOnly) {
    if (leftover.length > 0) notes.push(`${leftover.map((c) => c.tok.t).slice(0, 3).join(' ')} → a theme`);
  } else if (guessing) {
    // One idea per clause: its unread words together pick it ("knocking things off the table" is one guess, not three).
    const bySeg = new Map<number, typeof leftover>();
    for (const c of leftover) {
      // A real word the lexicon does not read is the concept engine's to read (what it is), never a guessed part.
      const at = raw.indexOf(c.tok.t);
      const inPair = (at > 0 && realWord(`${raw[at - 1]} ${c.tok.t}`)) || (at >= 0 && at + 1 < raw.length && realWord(`${c.tok.t} ${raw[at + 1]}`));
      // The owner: a word that is no gun idea ("long", "somehow", "thirteen") never adds an effect nobody asked for.
      if (realNoun(c.tok.t) || inPair || isQuantityWord(c.tok.t)) {
        const seg = segments[c.seg]!;
        seg.used[seg.toks.findIndex((t) => t.i === c.tok.i)] = true;
        notes.push(`'${c.tok.t}' kept for flavour only`);
        continue;
      }
      // Any other real word is left unread (the concept engine and the readback say what it is), never guessed.
      if (!anyNoun(c.tok.t) && (realWord(c.tok.t) || inWordList(c.tok.t))) continue;
      bySeg.set(c.seg, [...(bySeg.get(c.seg) ?? []), c]);
    }
    for (const [s, words] of bySeg) {
      const seg = segments[s]!;
      const first = words[0]!;
      const pos = seg.toks.findIndex((t) => t.i === first.tok.i);
      const typed = words.map((c) => c.tok.t);
      const guess = guessFor(typed.join(' '), seg.toks.map((t) => t.t), (phrase) => previous !== undefined && hasParts(previous, PHRASE_BY_TEXT.get(phrase)?.entry));
      const ph = PHRASE_BY_TEXT.get(guess.phrase);
      if (!ph || pos < 0) continue;
      for (const c of words) seg.used[seg.toks.findIndex((t) => t.i === c.tok.i)] = true;
      // One unknown word names the gun ("Zesty Pistol"); a run of them (a sentence in another language) does not.
      hits.push({ ...ladderHit(ph, seg, s, pos, [first.tok.t]), guess: words.length === 1 ? 'word' : 'run' });
      notes.push(`${typed.join(' ')} → ${guess.phrase.replace(/\*$/, '')} (guess)`);
    }
  }
  hits.sort((a, b) => a.at - b.at);

  // A condition in a clause with nothing to apply it to moves to a neighbouring clause.
  const ruleBearing = (s: number): boolean =>
    segments[s]!.toks.some((t) => t.t.startsWith(SPAWN))
    // A weapon noun is not something a condition applies to; a payload ("mines") is.
    || hits.some((h) => h.seg === s && !h.negated && !h.archetype && (h.entry.noun !== undefined || (h.entry.apply.addRules?.length && !h.entry.keepTriggers)
      || (h.entry.apply.projectile?.damage ?? 0) > STARTER.projectile.damage || (h.entry.apply.emitter?.rate ?? 0) > STARTER.emitter.rate));
  segments.forEach((seg, s) => {
    if (!seg.trigger || ruleBearing(s)) return;
    const to = [s + 1, s - 1].find((n) => segments[n] && !segments[n]!.trigger && ruleBearing(n));
    if (to === undefined) return;
    segments[to]!.trigger = seg.trigger;
    segments[to]!.everyS = seg.everyS;
    seg.trigger = undefined;
  });

  // Base gun: the first weapon noun on STARTER, or in an edit, on the previous gun unless it already is that weapon.
  // A new weapon noun in an edit replaces how the gun fires and its shot's numbers (a shotgun made a minigun
  // fires one bullet at a time, not eight); the gun keeps its rules, flights and look.
  const live = hits.filter((h) => !h.negated);
  // How the gun fires: a firing mode ("charged", "burst fire") always; otherwise, with no weapon noun, what
  // the gun shoots ("a sword that shoots beams") before any other word.
  const inObject = (h: Hit): boolean => shotObject?.toks.some((t) => t.i === h.at) ?? false;
  // The head noun is the gun ("laser harpoon" is a harpoon, "pistol shotgun" a shotgun): the last weapon noun of
  // the first clause that names one, unless it is what the gun fires ("a shotgun that shoots lasers").
  const named0 = live.filter((h) => h.archetype && !inObject(h)).sort((a, b) => a.at - b.at);
  let head0 = named0[0];
  // Only a run of weapon nouns side by side ("laser harpoon"), never one later in the sentence ("a revolver with lasers").
  // A launcher word after a weapon noun ("shuriken launcher") fires it: the weapon noun before stays the gun.
  if (fresh0(previous)) for (const h of named0.slice(1)) if (head0 && h.at === head0.at + head0.len && !DELIVERY_WORDS.test(raw.slice(h.at, h.at + h.len).join(' '))) head0 = h;
  const archetype = head0 ?? live.find((h) => h.archetype);
  const kinded = (h: Hit): boolean => !h.archetype && h.entry.apply.emitter?.kind !== undefined;
  // A melee weapon named as what is shot ("shoots swords") is a shot, not a swing.
  const swingsAsShot = (h: Hit): boolean => h.entry.apply.emitter?.kind === 'melee' && inObject(h);
  const kindHit = live.find((h) => kinded(h) && h.entry.mode)
    ?? (archetype ? undefined : live.find((h) => kinded(h) && inObject(h) && !swingsAsShot(h)) ?? live.find((h) => kinded(h) && !swingsAsShot(h)));
  let base: Recipe = previous ? normalize(previous) : normalize(STARTER);
  // In an edit a weapon noun used as a likeness or a part ("bullets look like shotgun shells") changes nothing.
  if (archetype && (!previous || (!isWeapon(previous, archetype.entry) && namesTheGun(archetype, raw)))) {
    const a = archetype.entry.apply;
    const flight = previous && a.projectile?.flight ? [...new Set([...base.projectile.flight, ...a.projectile.flight])] : a.projectile?.flight;
    const fresh = previous ? { ...STARTER.emitter, ...a.emitter } : a.emitter;
    const shot = previous ? {
      size: STARTER.projectile.size, damage: STARTER.projectile.damage, speed: STARTER.projectile.speed,
      lifeS: STARTER.projectile.lifeS, gravity: STARTER.projectile.gravity, ...a.projectile, flight,
    } : { ...a.projectile, flight };
    base = applyEdit(base, { ...a, emitter: fresh, projectile: shot, addRules: (a.addRules ?? []).map((x) => ({ ...x, of: 'arch' as const })) });
    if (archetype.entry.cls) base.cls = archetype.entry.cls; else delete base.cls;
  }
  const archetypeStats = knobStats(base);

  const emitter: Emitter = { ...base.emitter };
  const proj: Projectile = { ...base.projectile, flight: [...base.projectile.flight] };
  const flights = new Set<Flight>(base.projectile.flight);
  for (const f of wallFlights) flights.add(f);
  if (walled?.negated && previous) flights.delete('phasing');
  const lookPatch: Partial<Look> = {};
  const rules: Rule[] = [];
  const removeRuleIndexes = new Set<number>();

  const boost = (kind: 'damageBoost' | 'rateBoost', seg: Segment, power: number): void => {
    // "Stronger each room" lasts: the run-long ramp, not a few seconds' boost.
    const r = kind === 'damageBoost' && seg.trigger === 'onRoomStart' ? fx('rampDamage', 'onRoomStart')
      : fx(kind, seg.trigger!, { power: clamp01(power) });
    r.everyS = seg.everyS ?? r.everyS;
    if (seg.n !== undefined) r.n = seg.n;
    rules.push(r);
  };
  /** Rules made per clause, so a clause with a shoot verb and a condition but nothing else still does something. */
  const madeIn = new Map<number, number>();
  /** Payloads released under a shotless trigger ("mines when I dash"): the payload as a child shot. */
  const releases: { rule: Rule; entry: LexiconEntry }[] = [];
  // "The last bullet is huge": a bigger shot under a condition. Where the shot keeps flying
  // it grows; elsewhere the condition fires one big shot (its child is filled in below).
  const bigShots: { rule: Rule; size: number; intensity: number }[] = [];
  const bigShot = (trigger: Trigger, everyS: number | undefined, size: number, intensity: number): void => {
    if (GROWS.has(trigger) || trigger === 'whileHeld') {
      // whileHeld has no shot to grow: "the longer I hold, the bigger the bullet" grows each shot fired.
      const r = fx('grow', trigger === 'whileHeld' ? 'onFire' : trigger, { power: clamp01(0.6 * intensity) });
      rules.push(r);
      return;
    }
    const r = fx('spawn', trigger, { count: 1 });
    if (everyS !== undefined) r.everyS = everyS;
    rules.push(r);
    bigShots.push({ rule: r, size, intensity });
  };
  /** Orbit rules: each shot releases a satellite whose child is filled in below. */
  const satellites: Rule[] = [];
  /** Airstrike rules: where each shot hits or lands, strikes fall; their child is filled in below. */
  const strikes: Rule[] = [];

  /** Entries already applied: "boxing glove that punches" is one glove, not two. */
  const applied = new Set<LexiconEntry>();
  for (const hit of hits) {
    if (hit.archetype) continue;
    const a = hit.entry.apply;
    if (!hit.negated && a.addRules === undefined && applied.has(hit.entry)) continue;
    if (!hit.negated && applied.has(hit.entry) && hit.entry.apply.emitter?.kind === 'melee') continue;
    if (!hit.negated) applied.add(hit.entry);
    if (hit.negated) {
      // In an edit, "no more freezing" takes the part off; in a fresh gun it is just skipped.
      if (!previous) continue;
      const kinds = new Set((a.addRules ?? []).map((r) => r.effect.kind));
      base.rules.forEach((r, i) => { if (kinds.has(r.effect.kind)) removeRuleIndexes.add(i); });
      for (const f of a.projectile?.flight ?? []) flights.delete(f);
      continue;
    }
    const seg = segments[hit.seg]!;
    const before = rules.length;
    if (hit.entry.noun !== undefined && seg.trigger && SHOTLESS.has(seg.trigger)) {
      // "Mines behind me when I dash": the dash drops one; the gun's own shots stay what they were.
      const r = fx('spawn', seg.trigger, { count: hit.countAfter ?? 1 });
      if (seg.everyS !== undefined) r.everyS = seg.everyS;
      if (seg.n !== undefined) r.n = seg.n;
      rules.push(r);
      releases.push({ rule: r, entry: hit.entry });
      madeIn.set(hit.seg, (madeIn.get(hit.seg) ?? 0) + 1);
      continue;
    }
    // A melee word that does not set how the gun fires ("cleaver longbow"): its swing's numbers (a wide arc of
    // short-lived blades) stay off the gun; its rules and look still apply.
    // "an smg that sprays bullets": with a gun that fires one shot at a time, spraying is how fast, not pellets.
    if (archetype && !seg.trigger && hit.typed.length === 1 && /^spray(?:s|ing|ed)?$/.test(hit.typed[0]!)
      && (archetype.entry.apply.emitter?.kind ?? 'single') !== 'spread') {
      emitter.rate = Math.min(LIMITS.rate[1], emitter.rate * 1.25);
      continue;
    }
    const swingOff = a.emitter?.kind === 'melee' && hit !== kindHit;
    for (const [key, value] of Object.entries(swingOff ? {} : a.emitter ?? {}) as [keyof Emitter, Emitter[keyof Emitter]][]) {
      if (key === 'kind') { if (hit === kindHit) emitter.kind = value as Emitter['kind']; continue; }
      if (PASSIVES.has(key)) {
        const cur = (emitter as unknown as Record<string, number | undefined>)[key];
        (emitter as unknown as Record<string, number>)[key] = Math.max(cur ?? 0, value as number);
        continue;
      }
      const k = key as EmitterNum;
      const v = value as number;
      if (k === 'rate' && seg.trigger && isIncrease(v, STARTER.emitter.rate)) { boost('rateBoost', seg, 0.5 * hit.intensity); continue; }
      // "double shotgun": twice the pellets, not still eight.
      if (k === 'count' && hit.entry.multiply && emitter.count > 1) {
        emitter.count = Math.min(LIMITS.count[1], emitter.count * v);
        continue;
      }
      emitter[k] = mergeStat(emitter[k], v, STARTER.emitter[k], EMITTER_LIMITS[k], k === 'count', hit.intensity);
    }
    if (hit.entry.trade !== undefined && !seg.trigger) emitter.rate = Math.max(LIMITS.rate[0], emitter.rate * Math.pow(hit.entry.trade, hit.intensity));
    // "full auto sniper": automatic whatever the noun (a condition makes it a boost instead, above).
    if (hit.entry.atLeast?.rate !== undefined && !seg.trigger) emitter.rate = Math.max(emitter.rate, hit.entry.atLeast.rate);
    // A thrown blade keeps what it does in flight (it cuts through, a chainsaw bounces) but not a swing's numbers.
    const shotParts = swingOff ? { flight: a.projectile?.flight ?? [], ...(a.projectile?.shape ? { shape: a.projectile.shape } : {}) } : a.projectile ?? {};
    for (const [key, value] of Object.entries(shotParts) as [keyof Projectile, Projectile[keyof Projectile]][]) {
      if (key === 'flight') { for (const f of value as Flight[]) flights.add(f); continue; }
      if (key === 'shape') { proj.shape = value as Projectile['shape']; continue; }
      if (key === 'glyph') { proj.glyph = value as string; continue; }
      const k = key as ProjectileNum;
      const v = value as number;
      if (k === 'damage' && seg.trigger && isIncrease(v, STARTER.projectile.damage)) {
        boost('damageBoost', seg, v >= LIMITS.damage[1] ? 1 : 0.5 * hit.intensity);
        continue;
      }
      if (k === 'size' && seg.trigger && seg.trigger !== 'onHit' && isIncrease(v, STARTER.projectile.size)) {
        bigShot(seg.trigger, seg.everyS, v, hit.intensity);
        continue;
      }
      proj[k] = mergeStat(proj[k], v, STARTER.projectile[k], PROJECTILE_LIMITS[k], false, hit.intensity);
    }
    Object.assign(lookPatch, a.look);
    for (const template of a.addRules ?? []) {
      const r: Rule = { ...template, effect: { ...template.effect } };
      if (seg.trigger && !hit.entry.keepTriggers) { r.trigger = seg.trigger; r.everyS = seg.everyS ?? r.everyS; }
      r.effect.power = clamp01(r.effect.power * hit.intensity);
      if (hit.countAfter !== undefined) r.effect.count = hit.countAfter;
      // grow needs a shot that keeps flying; on any other trigger it becomes a big shot (see bigShot).
      if (r.effect.kind === 'grow' && !GROWS.has(r.trigger)) {
        bigShot(r.trigger, seg.everyS, BIG_SHOT_SIZE, hit.intensity);
        continue;
      }
      if (r.trigger === seg.trigger && seg.n !== undefined) r.n = seg.n;
      if (r.effect.kind === 'damageBoost' && r.trigger === 'onRoomStart') { rules.push(fx('rampDamage', 'onRoomStart')); continue; }
      // A thing's own doing (a bee's sting, a fireball's blast) is the thing's (Rule.of); a mechanic word's is the player's.
      if (hit.entry.noun !== undefined || hit.entry.concept !== undefined) r.of = 'thing';
      if (hit.entry === ORBIT && r.effect.kind === 'spawn') satellites.push(r);
      if (hit.entry === AIRSTRIKE && r.effect.kind === 'spawn') strikes.push(r);
      rules.push(r);
    }
    madeIn.set(hit.seg, (madeIn.get(hit.seg) ?? 0) + rules.length - before);
  }
  /** Names for a gun read only from a shot count or a shoot verb under a condition (no part of its own to name it). */
  let verbHit: Hit | undefined;
  // "Shoots while I dash": a clause with a condition and a shoot verb but no part of its own releases a few of the gun's shots then.
  segments.forEach((seg, s) => {
    if (!seg.trigger || (madeIn.get(s) ?? 0) > 0 || !seg.toks.some((t) => SHOOT_VERBS.has(t.t) || t.t === 'fires')) return;
    if (seg.toks.some((t) => t.t.startsWith(SPAWN))) return;
    const r = fx('spawn', seg.trigger, { count: VERB_SHOTS });
    if (seg.everyS !== undefined) r.everyS = seg.everyS;
    if (seg.n !== undefined) r.n = seg.n;
    rules.push(r);
    bigShots.push({ rule: r, size: STARTER.projectile.size, intensity: 1 });
    verbHit ??= { entry: { phrases: [], apply: {}, name: TRIGGER_NAMES[seg.trigger] ?? 'Reactive' }, archetype: false, seg: s,
      at: seg.toks[0]!.i, len: 1, typed: [(TRIGGER_NAMES[seg.trigger] ?? 'Reactive').toLowerCase()], negated: false, intensity: 1 };
  });
  const countHit: Hit | undefined = shotCount !== undefined && shotCount > 1 && live.length === 0
    ? { entry: { phrases: [], apply: {}, name: COUNT_NAMES[shotCount] ?? 'Multi' }, archetype: false, seg: -1, at: Math.max(0, verbAt),
      len: 1, typed: [String(shotCount)], negated: false, intensity: 1 }
    : undefined;
  // A weapon noun's class keeps the words' side effects sane ("rapid fire smg" fires faster, not 117 rounds a
  // magazine); what the words name (fire rate, shot count, spread) and a value a word sets outright (a LIMITS
  // bound: "infinite ammo") stay.
  const bounds = base.cls ? CLASS_BOUNDS[base.cls] : undefined;
  if (bounds) {
    const outright = new Set<string>();
    for (const h of live) for (const [k, v] of Object.entries(h.entry.apply.emitter ?? {})) {
      const lim = (EMITTER_LIMITS as Record<string, readonly [number, number]>)[k];
      if (lim && (v === lim[0] || v === lim[1])) outright.add(k);
    }
    for (const k of ['magazine', 'reloadS'] as const) {
      const range = bounds[k];
      if (!range || outright.has(k) || emitter[k] === base.emitter[k]) continue;
      if (emitter.kind !== base.emitter.kind) continue;
      const v = Math.min(Math.max(emitter[k], range[0], Math.min(base.emitter[k], range[0])), Math.max(range[1], base.emitter[k]));
      emitter[k] = k === 'magazine' ? Math.round(v) : v;
    }
  }
  if (shotCount !== undefined) emitter.count = shotCount;
  if (chargeTime !== undefined) { emitter.kind = 'charge'; emitter.chargeS = Math.min(LIMITS.chargeS[1], Math.max(LIMITS.chargeS[0], chargeTime)); }
  if (reloadTime !== undefined) emitter.reloadS = Math.min(LIMITS.reloadS[1], Math.max(LIMITS.reloadS[0], reloadTime));
  if (desperation > 0) emitter.desperation = Math.max(emitter.desperation ?? 0, desperation);
  if (rules.some((r) => r.trigger === 'onBounce')) flights.add('bouncing');
  // A beam lives a split second, so it cannot fly out and back: a boomerang laser throws its shots instead.
  if (emitter.kind === 'beam' && flights.has('boomerang')) emitter.kind = 'single';
  // A lobbed shot that speeds up would overshoot every arc: it is propelled, flying straight.
  if (flights.has('accelerating') && emitter.kind === 'thrown') { emitter.kind = 'single'; proj.gravity = 0; }
  if (flights.size > 1) flights.delete('straight');
  proj.flight = flights.size > 0 ? [...flights] : ['straight'];
  // Reach: a beam always reaches BEAM_REACH_M; one shot at a time never goes in a wide cone. In an
  // edit only when the edit's own words changed the emitter (an unrelated edit leaves the gun alone).
  const emitterTouched = !previous || emitter.kind !== base.emitter.kind || emitter.count !== base.emitter.count
    || emitter.spreadDeg !== base.emitter.spreadDeg || proj.speed !== base.projectile.speed;
  if (emitterTouched && emitter.kind === 'beam') proj.speed = Math.min(LIMITS.speed[1], Math.max(proj.speed, BEAM_REACH_M / BEAM_LIFE_S));
  if (emitterTouched && emitter.count === 1 && emitter.kind !== 'spread') emitter.spreadDeg = Math.min(emitter.spreadDeg, SINGLE_MAX_SPREAD_DEG);

  // A thematic prompt ("regret", "a monday morning"): words, but no weapon word, no shoot verb and
  // nothing mechanical. Its look and one mild effect come from a hash of its text.
  const themed = depth === 1 && !previous && !archetype && live.length === 0 && spawns.length === 0
    && shotCount === undefined && verbAt < 0 && content.length > 0 && !toks.some((t) => GUN_WORDS.some((w) => wordMatches(w, t.t, true)));
  const textHash = hash(text.trim().toLowerCase());
  // A theme ("my homework", "regret", a made-up "zorp") is a look only: nothing typed asked for an effect.


  // One rule per trigger and effect; an edit does not re-add what the gun already has.
  const kept = base.rules.filter((_, i) => !removeRuleIndexes.has(i));
  const seen = new Set(kept.map((r) => `${r.trigger}/${r.effect.kind}`));
  const addRules: Rule[] = [];
  // Satellites and strikes are spawns of their own: a clone rule on the same trigger does not swallow them.
  const keyOf = (r: Rule): string => `${r.trigger}/${r.effect.kind}${strikes.includes(r) ? '/strike' : satellites.includes(r) ? '/orbit' : ''}`;
  for (const r of rules) {
    const key = keyOf(r);
    if (seen.has(key)) {
      const same = addRules.find((x) => keyOf(x) === key);
      if (same) same.effect.power = Math.max(same.effect.power, r.effect.power);
      continue;
    }
    seen.add(key);
    addRules.push(r);
  }

  // Look: fresh guns are coloured from the text (unless the weapon noun has its own colours); an edit keeps its look.
  const ownColours = archetype?.entry.apply.look?.primary !== undefined;
  const look: Partial<Look> = previous || ownColours ? { ...lookPatch } : { ...hashedColours(text), ...lookPatch };
  if (themed) Object.assign(look, THEME_LOOKS[(textHash >>> 9) % THEME_LOOKS.length]);

  const glyphTok = [...toks.filter((t) => t.i >= verbAt), ...toks]
    .find((t) => !archetypeWords.has(t.i) && glyphFor(t.t) !== undefined);
  const themeTok = themed ? content.find((c) => Object.hasOwn(THEME_GLYPHS, c.tok.t)) : undefined;
  const emoji = firstEmoji(text.slice(0, MAX_CHARS));
  if (glyphTok) { proj.shape = 'glyph'; proj.glyph = glyphFor(glyphTok.t)!; } else if (emoji) { proj.shape = 'glyph'; proj.glyph = emoji; } else if (themeTok) {
    proj.shape = 'glyph'; proj.glyph = THEME_GLYPHS[themeTok.tok.t]!;
  } else if (!previous && archetypeWords.size === 0 && !toks.some((t) => GUN_WORDS.some((w) => wordMatches(w, t.t, true)))) {
    // No noun and no weapon word: the first word nothing understood (not a shoot verb) becomes the glyph.
    const first = content.find((c) => !SHOOT_VERBS.has(c.tok.t));
    if (first) { proj.shape = 'glyph'; proj.glyph = (Array.from(first.tok.t)[0] ?? '').toUpperCase(); }
  }

  // Children made from this gun's final shot: big shots and orbiting satellites.
  const own = (projectile: Partial<Projectile>): Recipe => normalize({
    ...base, rules: [], look: { ...base.look, ...look }, emitter: { ...emitter, kind: 'single', count: 1, spreadDeg: 0 },
    projectile: { ...proj, ...projectile },
  });
  for (const b of bigShots) {
    b.rule.effect.child = own({ size: mergeStat(proj.size, b.size, STARTER.projectile.size, LIMITS.size, false, b.intensity) });
  }
  for (const { rule, entry } of releases) {
    const a = entry.apply;
    rule.effect.child = normalize({
      ...STARTER,
      emitter: { ...STARTER.emitter, kind: a.emitter?.kind === 'thrown' ? 'thrown' : 'single', count: 1, spreadDeg: 0 },
      projectile: { ...STARTER.projectile, ...a.projectile, damage: proj.damage * CHILD_SCALE },
      rules: (a.addRules ?? []).map((x) => structuredClone(x)),
      look: { ...base.look, ...look, ...a.look, name: singular(entry.phrases[0]!.split(' ').at(-1)!).replace(/^./, (c) => c.toUpperCase()) },
    });
  }
  for (const r of satellites) {
    r.effect.child = own({ size: proj.size * CHILD_SCALE, damage: proj.damage * CHILD_SCALE, lifeS: SATELLITE_LIFE_S, flight: ['orbiting'] });
  }
  if (strikes.length > 0) {
    // One strike: the gun's own shot, bigger and falling from the sky, going off where it lands.
    const strike = normalize({
      ...own({
        size: Math.max(proj.size, STRIKE_MIN_SIZE), speed: Math.max(proj.speed, STRIKE_MIN_SPEED),
        lifeS: Math.max(proj.lifeS, STRIKE_MIN_LIFE_S), gravity: 0, flight: ['airdrop'],
      }),
      rules: [fx('explode', 'onHit', STRIKE_BLAST), fx('explode', 'onExpire', STRIKE_BLAST)],
    });
    for (const r of strikes) { r.effect.child = strike; r.effect.count = Math.max(r.effect.count, AIRSTRIKE_SHELLS); }
  }

  const edit: RecipeEdit = { emitter, projectile: proj, addRules, removeRuleIndexes: [...removeRuleIndexes], look };
  let out = applyEdit(base, edit);
  // A child's size and damage are fixed before its own children are built, so each level is half the one above.
  if (scale) out = applyEdit(out, { projectile: { size: scale.size, damage: scale.damage } });

  // Spawned child guns: built from their own words, half the parent's shot size and damage.
  let contentWords = contentTotal;
  let understood = contentTotal - notUnderstood;
  let childNoun: Reading['noun'];
  for (const [n, clause] of spawns.entries()) {
    const segIndex = segments.findIndex((s) => s.toks.some((t) => t.t === `${SPAWN}${n}`));
    const seg = segments[segIndex];
    const marker = seg?.toks.findIndex((t) => t.t === `${SPAWN}${n}`) ?? -1;
    if (seg && marker >= 0 && lookBack(seg.toks, marker, 2).some((w) => NEGATIONS.has(w))) continue;
    const reading = await matchAt(clause.childText, depth + 1, undefined, embed,
      { size: out.projectile.size * CHILD_SCALE, damage: out.projectile.damage * CHILD_SCALE }, guessing);
    contentWords += reading.content;
    understood += reading.understood;
    notes.push(...reading.notes);
    childNoun ??= reading.noun;
    const rule = fx('spawn', seg?.trigger ?? 'onHit', { count: clause.count });
    rule.effect.child = reading.recipe;
    if (seg?.everyS) rule.everyS = seg.everyS;
    out = applyEdit(out, { addRules: [rule] });
  }

  // Name: a fresh gun gets a short name from what was read; an edit keeps its own.
  const gunWord = raw.find((t) => GUN_WORDS.some((w) => wordMatches(w, t, true)));
  if (rename) {
    out = applyEdit(out, { look: { name: rename } });
  } else if (!previous) {
    const extra = [desperate, walled, countHit, verbHit].filter((h): h is Hit => h !== undefined && !h.negated);
    // A melee weapon with no weapon noun is the noun itself: "Katana", "Boxing Glove".
    const nounHit = archetype ?? (emitter.kind === 'melee' && kindHit && !kindHit.archetype ? kindHit : undefined);
    const pool = live.filter((h) => h !== nounHit && h.guess !== 'run' && (!nounHit || nounHit.archetype || h.entry !== nounHit.entry));
    const parts = extra.length > 0 ? [...pool, ...extra].sort((a, b) => a.at - b.at) : pool;
    const name = shortName(nameParts(raw, nounHit, childNoun, shotObject, parts, emitter.kind, themed)) || emojiName(text);
    if (name) out = applyEdit(out, { look: { name } });
  }
  // "An ice sword", "a sword made of ice": the typed element is the weapon's element; the weapon's own
  // (a blade's fire) goes (B9). A gun whose element is what it is (a flamethrower's fire) keeps it:
  // "electric flamethrower" burns and shocks.
  const typedElements = out.emitter.kind !== 'melee' ? new Set<string>() : new Set(out.rules.filter((r) => r.of !== 'arch').map((r) => ELEMENT_KIND[r.effect.kind]).filter((e): e is string => e !== undefined));
  if (typedElements.size > 0) {
    const kept = out.rules.filter((r) => r.of !== 'arch' || ELEMENT_KIND[r.effect.kind] === undefined || typedElements.has(ELEMENT_KIND[r.effect.kind]!));
    if (kept.length !== out.rules.length) out = { ...out, rules: kept };
  }
  // Parts past the rule cap: named, so nothing typed vanishes silently.
  const finalKeys = new Set(out.rules.map((r) => `${r.trigger}/${r.effect.kind}`));
  const dropped = [...new Set([...kept, ...addRules].filter((r) => !finalKeys.has(`${r.trigger}/${r.effect.kind}`)).map((r) => r.effect.kind))];
  if (dropped.length > 0) notes.push(`over ${LIMITS.maxRules} parts, dropped: ${dropped.join(', ')}`);
  const readParts = live.some((h) => !h.guess) || spawns.length > 0 || shotCount !== undefined || desperate !== undefined || walled !== undefined
    || rename !== '' || hits.some((h) => h.negated);
  return {
    heard: {
      // Negated words were read too ("no bouncing"); words of a 'replace' concept entry (poop, farts) are left to the concept engine.
      words: [...new Set(hits.filter((h) => !h.guess && h.entry.concept !== 'replace').flatMap((h) => raw.slice(h.at, h.at + h.len)))],
      archetype: [...archetypeWords].map((i) => raw[i]!),
    },
    recipe: normalize(out), archetypeFound: archetype !== undefined, content: contentWords, understood,
    colourWord: lookPatch.primary !== undefined, archetypeStats, themed, readParts, notes,
    kindWord: archetype !== undefined || kindHit !== undefined,
    ...(archetype ? { noun: { words: canonicalNoun(archetype), entry: archetype.entry } }
      : gunWord ? { noun: { words: [singular(gunWord)], entry: GUN_NOUN } } : childNoun ? { noun: childNoun } : {}),
  };
}
