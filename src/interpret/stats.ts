// Stat edits: comparatives and multipliers said of a gun's own numbers ("faster reload", "reload faster",
// "bigger magazine", "double the magazine", "less recoil", "shoot twice as fast", "shorter charge time",
// "make the flames last longer", "remove the charge"). They are read before anything else, in a new gun
// and in an edit alike, and always change the number they name: a stat word with a comparative is never a
// thing ("bigger magazine" is not a paper slab) and never left to the rest of the reading. What they
// leave of the text goes on to the matcher and the edit layer; the change is applied to what those read.
// Pure and deterministic.

import { describe } from '../recipe/describe';
import { LIMITS, damageLimits, normalize, type EffectKind, type Emitter, type Recipe } from '../recipe/schema';

export type StatKey = 'reload' | 'charge' | 'magazine' | 'damage' | 'rate' | 'range' | 'recoil' | 'spread' | 'speed' | 'weight' | 'duration' | 'effect';

/** One stat edit read from the text: `[start, end)` is where it was typed (offsets into the text given to readStats). */
export interface StatOp {
  stat: StatKey;
  /** Multiplier on the stat (0 removes it: no charge, no recoil). */
  factor: number;
  start: number; end: number;
  /** For 'effect' and 'duration': which effects (empty: every effect the gun has). */
  effects?: EffectKind[];
  /** For 'effect': power (stronger) or radius (bigger blast). */
  field?: 'power' | 'radius';
  /** Set the stat to this number outright ("6 round magazine"), instead of multiplying. */
  set?: number;
}

/** What an op did to the gun: "reload 1.2 s → 0.75 s". */
export interface StatChange { op: StatOp; text: string; changed: boolean }

type Sense = 'up' | 'down' | 'better' | 'worse' | 'fast' | 'slow';

const UP = 'more|bigger|larger|higher|greater|increased|extra|boosted|deeper|extended|longer|heavier|stronger|wider|further|farther|huger|bigger|maxed|max';
const DOWN = 'less|smaller|lower|reduced|decreased|fewer|shorter|narrower|tighter|softer|lighter|weaker|lesser|minimal|lowered|tinier|closer';
const BETTER = 'better|improved|buffed|enhanced|upgraded';
const WORSE = 'worse|nerfed|downgraded|worsened';
const FAST = 'faster|quicker|speedier|snappier|swifter|rapider|zippier';
const SLOW = 'slower|sluggisher|lazier';
const COMP = `${UP}|${DOWN}|${BETTER}|${WORSE}|${FAST}|${SLOW}`;
const VERB_UP = 'increase|increases|raise|raises|boost|boosts|up|extend|extends|maximize|maximise|lengthen|lengthens|add\\s+more';
const VERB_DOWN = 'decrease|decreases|reduce|reduces|lower|lowers|cut|cuts|shrink|shrinks|minimize|minimise|shorten|shortens|trim|lessen';
const VERB_BETTER = 'improve|improves|buff|buffs|upgrade|upgrades|speed\\s+up|speeds\\s+up';
const VERB_WORSE = 'nerf|nerfs|downgrade|downgrades|worsen|slow\\s+down|slows\\s+down';
const INT_UP = 'much|way|a\\s+lot|lots|far|significantly|super|really|very|even|extremely|massively|hugely|insanely|a\\s+whole\\s+lot|loads';
const INT_DOWN = 'slightly|a\\s+bit|a\\s+little(?:\\s+bit)?|a\\s+tad|somewhat|marginally|kinda|kind\\s+of|a\\s+touch';
const MULT = 'double|doubled|doubles|twice|2x|x2|two\\s+times|triple|tripled|triples|thrice|3x|x3|three\\s+times|quadruple|quadrupled|4x|four\\s+times|half|halve|halved|halves|ten\\s+times|10x';
const POSITIVE = 'big|large|huge|giant|massive|extended|small|tiny|little|short|long|fast|quick|slow|high|low|tight|wide|strong|weak';
const NUMBER_WORDS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const NUM = `(\\d+|${Object.keys(NUMBER_WORDS).join('|')})`;
const numOf = (w: string): number => NUMBER_WORDS[w] ?? Number.parseInt(w, 10);
const DET = '(?:(?:the|its|it\'?s|a|an|my|your|this|that|gun\'?s|weapon\'?s)\\s+)?';

/** Stat nouns, per stat. Plurals and "-ing" are in the alternations. */
const NOUN: Record<Exclude<StatKey, 'weight' | 'duration' | 'effect'>, string> = {
  reload: '(?:reload(?:s|ing)?(?:\\s+(?:time|times|speed|duration))?)',
  charge: '(?:(?:charge|charging|charge\\s+up|wind\\s*up|windup|spin\\s*up)(?:\\s+(?:time|times|speed|duration|up))?)',
  magazine: '(?:(?:magazine|mag|clip|drum)s?(?:\\s+(?:size|capacity))?|ammo\\s+capacity|ammo|capacity)',
  damage: '(?:damage|dmg|firepower|fire\\s+power|stopping\\s+power|power)',
  rate: '(?:fire\\s*rate|firerate|rate\\s+of\\s+fire|firing\\s+(?:rate|speed)|fire\\s+speed|attack\\s+speed|shooting\\s+speed|rof|rpm|shot\\s+rate)',
  range: '(?:range|reach|distance)',
  recoil: '(?:recoil|kick|kickback)',
  spread: '(?:(?:bullet\\s+)?spread|accuracy|cone)',
  speed: '(?:(?:bullet|shot|projectile|missile|rocket|arrow|round)\\s+(?:speed|velocity)|(?:bullets|shots|projectiles|missiles|rockets|arrows|rounds|bullet|shot|projectile|velocity))',
};

/** Verbs whose comparative is the stat: "fires faster", "reloads quicker", "charges up slower", "hits harder". */
const VERB_STAT: [string, Exclude<StatKey, 'weight' | 'duration' | 'effect'>][] = [
  ['(?:fire|fires|firing|shoot|shoots|shooting|shot)', 'rate'],
  ['(?:reload|reloads|reloading)', 'reload'],
  ['(?:charge|charges|charging)(?:\\s+up)?', 'charge'],
  ['(?:hit|hits|hitting)', 'damage'],
  ['(?:bullets?|shots?|projectiles?|rounds?)\\s+(?:fly|flies|travel|travels|go|goes|move|moves)', 'speed'],
];

/** Effect nouns an effect comparative names ("stronger burn", "bigger explosions", "the flames last longer"). */
const EFFECT_NOUN: [RegExp, EffectKind[]][] = [
  [/^(?:burn|burns|burning|fire|fires|flame|flames|flaming|bleed|bleeding)$/, ['burn']],
  [/^(?:freeze|freezing|ice|frost|chill|slow|slows|slowing)$/, ['freeze', 'slowEnemies']],
  [/^(?:poison|poisons|venom|toxin|toxic|gas|cloud|clouds)$/, ['poison', 'gasCloud']],
  [/^(?:explosion|explosions|blast|blasts|boom|booms|explosive|explosives|blast\s+radius|explosion\s+radius)$/, ['explode']],
  [/^(?:shock|shocks|lightning|electric|electricity|zap|zaps|chain)$/, ['shock']],
  [/^(?:zone|zones|puddle|puddles|field|fields|aura)$/, ['zone', 'puddle', 'repelAura']],
  [/^(?:stun|stuns|knockdown|knock\s+down)$/, ['knockDown', 'stunDance']],
  [/^(?:effect|effects|status|statuses|debuff|debuffs)$/, []],
];

const WHOLE = new Map<string, RegExp>();
const whole = (alts: string): RegExp => {
  let r = WHOLE.get(alts);
  if (!r) { r = new RegExp(`^(?:${alts})$`); WHOLE.set(alts, r); }
  return r;
};

function senseOf(word: string): Sense | undefined {
  const w = word.replace(/\s+/g, ' ');
  const is = (alts: string) => whole(alts).test(w);
  if (is(FAST)) return 'fast';
  if (is(SLOW)) return 'slow';
  if (is(BETTER) || is(VERB_BETTER)) return 'better';
  if (is(WORSE) || is(VERB_WORSE)) return 'worse';
  if (is(UP) || is(VERB_UP)) return 'up';
  if (is(DOWN) || is(VERB_DOWN)) return 'down';
  return undefined;
}

/** +1 raises the number, −1 lowers it, 0: the comparative says nothing of this stat. */
function direction(stat: StatKey, sense: Sense, noun = ''): 1 | -1 | 0 {
  const accuracy = /accura/.test(noun);
  switch (stat) {
    case 'reload': case 'charge':
      return sense === 'up' || sense === 'worse' || sense === 'slow' ? 1 : -1;
    case 'rate':
      return sense === 'up' || sense === 'better' || sense === 'fast' ? 1 : -1;
    case 'speed':
      return sense === 'fast' || sense === 'up' || sense === 'better' ? 1 : -1;
    case 'recoil':
      return sense === 'up' || sense === 'worse' ? 1 : sense === 'fast' || sense === 'slow' ? 0 : -1;
    case 'spread':
      if (accuracy) return sense === 'up' || sense === 'better' ? -1 : sense === 'fast' || sense === 'slow' ? 0 : 1;
      return sense === 'up' || sense === 'worse' ? 1 : sense === 'fast' || sense === 'slow' ? 0 : -1;
    default:
      return sense === 'up' || sense === 'better' ? 1 : sense === 'down' || sense === 'worse' ? -1 : 0;
  }
}

/** One comparative step, per stat: what "faster reload" or "bigger magazine" multiplies by. */
const STEP: Record<StatKey, number> = {
  reload: 1.6, charge: 1.6, magazine: 2, damage: 1.5, rate: 1.5, range: 1.6, recoil: 2, spread: 2, speed: 1.5, weight: 1.3, duration: 1.6, effect: 1.5,
};

function multOf(word: string): number | undefined {
  const w = word.replace(/\s+/g, ' ');
  if (/^(?:double|doubled|doubles|twice|2x|x2|two times)$/.test(w)) return 2;
  if (/^(?:triple|tripled|triples|thrice|3x|x3|three times)$/.test(w)) return 3;
  if (/^(?:quadruple|quadrupled|4x|four times)$/.test(w)) return 4;
  if (/^(?:ten times|10x)$/.test(w)) return 10;
  if (/^(?:half|halve|halved|halves)$/.test(w)) return 0.5;
  return undefined;
}

function intensity(word: string | undefined): number {
  if (!word) return 1;
  const w = word.replace(/\s+/g, ' ').trim();
  if (whole(INT_UP).test(w)) return 2;
  if (whole(INT_DOWN).test(w)) return 0.5;
  return 1;
}

/** The factor for `stat` moved in `dir` by one step at `int` (2 for "much", 0.5 for "slightly"). */
function stepFactor(stat: StatKey, dir: 1 | -1, int: number): number {
  const f = STEP[stat] ** int;
  return dir > 0 ? f : 1 / f;
}

/**
 * Lower-cased, hyphens and underscores as spaces, every other character kept where it was, so offsets
 * into the result are offsets into `text`.
 */
export function flatten(text: string): string {
  let out = '';
  for (const ch of text) {
    const l = ch.toLowerCase();
    const c = l.length === ch.length ? l : ch;
    out += c === '-' || c === '_' ? ' ' : c === '’' || c === '`' ? '\'' : c;
  }
  return out;
}

interface Pat { re: RegExp; make: (m: RegExpExecArray) => Omit<StatOp, 'start' | 'end'> | undefined }

const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const re = (s: string) => new RegExp(`${B}${s}${E}`, 'gu');

const STAT_KEYS = Object.keys(NOUN) as (keyof typeof NOUN)[];

function statOfNoun(noun: string): keyof typeof NOUN | undefined {
  const n = noun.replace(/\s+/g, ' ').trim();
  for (const k of STAT_KEYS) if (whole(NOUN[k]).test(n)) return k;
  return undefined;
}

function effectsOf(noun: string): EffectKind[] | undefined {
  const n = noun.replace(/\s+/g, ' ').trim();
  for (const [r, kinds] of EFFECT_NOUN) if (r.test(n)) return kinds;
  return undefined;
}

const ALL_NOUNS = STAT_KEYS.map((k) => NOUN[k]).join('|');
const EFFECT_WORDS = 'burn|burns|fire|flames?|bleed|freeze|ice|frost|chill|poison|venom|toxin|gas|clouds?|explosions?|blasts?|booms?|explosives?|blast\\s+radius|explosion\\s+radius|shocks?|lightning|electricity|zaps?|zones?|puddles?|fields?|aura|stuns?|effects?|status(?:es)?|debuffs?';

/** "comparative then noun", "noun then comparative", multipliers, verbs; longest first where they overlap. */
const PATTERNS: Pat[] = [
  // A fire rate said as a number: "10 per second", "8 shots a second", "fires 5 times a second", "fire rate of 10", "600 rpm".
  { re: re(`${NUM}\\s+(?:(?:shots?|bullets?|rounds?|times|pellets?)\\s+)?(?:per|a|an|each|every)\\s+(?:second|sec|s)`), make: (m) => ({ stat: 'rate', factor: 1, set: numOf(m[1]!) }) },
  { re: re(`(?:fire\\s*rate|rate\\s+of\\s+fire|firing\\s+rate)\\s+(?:of\\s+|is\\s+|at\\s+)?${NUM}(?:\\s*(?:/\\s*s|per\\s+second|a\\s+second|shots?\\s+(?:per|a)\\s+second))?`), make: (m) => ({ stat: 'rate', factor: 1, set: numOf(m[1]!) }) },
  { re: re(`${NUM}\\s*(?:rpm|(?:shots?|rounds?|bullets?)\\s+(?:per|a)\\s+minute)`), make: (m) => ({ stat: 'rate', factor: 1, set: numOf(m[1]!) / 60 }) },
  // "3 magazines", "two extra mags": that much more magazine (a magazine is never a thing fired).
  { re: re(`${NUM}\\s+(?:extra\\s+|more\\s+)?(?:magazines|mags|clips|drums)`), make: (m) => (numOf(m[1]!) >= 2 ? { stat: 'magazine', factor: numOf(m[1]!) } : undefined) },
  // A magazine said as a number: "6 round magazine", "30 bullet clip", "magazine of 30", "mag holds 8", "6 shot revolver".
  { re: re(`${NUM}\\s*(?:round|shot|bullet|shell)s?\\s+(?:magazine|mag|clip|cylinder|drum)s?`), make: (m) => ({ stat: 'magazine', factor: 1, set: numOf(m[1]!) }) },
  { re: re(`(?:magazine|mag|clip|cylinder|drum)\\s+(?:of|holds|with|that\\s+holds|size)\\s+${NUM}(?:\\s+(?:rounds?|shots?|bullets?|shells?))?`), make: (m) => ({ stat: 'magazine', factor: 1, set: numOf(m[1]!) }) },
  { re: re(`(?<=(?:revolver|six\\s+shooter|pistol|handgun|magnum|rifle|sniper|shotgun)\\s+(?:with\\s+|holding\\s+|that\\s+holds\\s+|of\\s+)?)${NUM}\\s+(?:shots|rounds|bullets|shells)(?!\\s+(?:at|per|each|in\\s+a))`),
    make: (m) => ({ stat: 'magazine', factor: 1, set: numOf(m[1]!) }) },
  // "10 round revolver", "a 30-round rifle", "6 shot revolver": the magazine (the words after the count are the gun, not part of it).
  { re: new RegExp(`${B}${NUM}\\s*(?:shot(?=\\s+(?:revolver|six\\s+shooter))|round|bullet|shell)s?(?=\\s+(?:revolver|pistol|rifle|assault\\s+rifle|sniper|sniper\\s+rifle|handgun|six\\s+shooter|shotgun|magnum|minigun|smg|uzi|carbine|musket|machine\\s+gun|lmg|gatling|blaster|cannon|crossbow|gun)${E})`, 'gu'), make: (m) => ({ stat: 'magazine', factor: 1, set: numOf(m[1]!) }) },
  // Charge removal: "remove the charge", "no charge", "no charge time", "without charging", "fires instantly".
  { re: re(`(?:remove|removes|get\\s+rid\\s+of|no\\s+more|without|ditch|drop|lose|no|skip|disable)\\s+${DET}(?:charge|charging|charge\\s+up|charge\\s+time|wind\\s*up|windup)(?:\\s+time)?`),
    make: () => ({ stat: 'charge', factor: 0 }) },
  // Spread removal: "no spread", "without the spread", "zero spread": the pellets fly tight.
  { re: re(`(?<!(?:remove|removes|drop|lose|ditch)\\s+(?:the\\s+)?)(?:without|no|zero)\\s+${DET}(?:bullet\\s+)?(?:spread|scatter)`),
    make: () => ({ stat: 'spread', factor: 0.2 }) },
  // Recoil removal.
  { re: re(`(?:remove|removes|get\\s+rid\\s+of|no\\s+more|without|ditch|drop|lose|no|zero)\\s+${DET}(?:recoil|kick|kickback)`),
    make: () => ({ stat: 'recoil', factor: 0 }) },
  // "shoot twice as fast", "reload twice as fast", "bullets twice as fast", "twice as fast": a multiplier said as a speed.
  { re: re(`(?:(${VERB_STAT.map(([v]) => v).join('|')})\\s+)?(${MULT}|\\d+(?:\\.\\d+)?\\s*(?:x|times))\\s+(?:as\\s+)?(fast|quick|quickly|rapidly|often|slow|slowly|far|hard|much\\s+damage|strong|long)`),
    make: (m) => {
      const verb = m[1];
      let k = multOf(m[2]!) ?? Number.parseFloat(m[2]!);
      if (!(k > 0)) return undefined;
      const adj = m[3]!;
      let stat: StatKey = 'rate';
      if (verb) stat = VERB_STAT.find(([v]) => whole(v).test(verb))?.[1] ?? 'rate';
      else if (/far/.test(adj)) stat = 'range';
      else if (/hard|damage|strong/.test(adj)) stat = 'damage';
      if (/slow/.test(adj)) k = 1 / k;
      if (stat === 'reload' || stat === 'charge') k = 1 / k;
      if (/long/.test(adj)) stat = 'duration';
      return { stat, factor: k };
    } },
  // Effect comparatives: "stronger burn", "bigger explosions", "longer freeze", "weaker poison".
  { re: re(`(?:(${INT_UP}|${INT_DOWN})\\s+)?(stronger|weaker|bigger|larger|smaller|wider|longer|shorter|more\\s+powerful|less\\s+powerful|deadlier)\\s+${DET}(${EFFECT_WORDS})`),
    make: (m) => {
      const kinds = effectsOf(m[3]!);
      if (!kinds) return undefined;
      const word = m[2]!;
      const up = /stronger|bigger|larger|wider|longer|more|deadlier/.test(word);
      const field = /bigger|larger|smaller|wider/.test(word) ? 'radius' : /longer|shorter/.test(word) ? undefined : 'power';
      const f = stepFactor('effect', up ? 1 : -1, intensity(m[1]));
      return field ? { stat: 'effect', factor: f, effects: kinds, field } : { stat: 'duration', factor: f, effects: kinds };
    } },
  // Duration: "make the flames last longer", "freeze lasts longer", "effects last shorter".
  { re: re(`(?:${DET}(${EFFECT_WORDS}|it|they|them|everything)\\s+)?(?:last|lasts|lasting|linger|lingers|stay|stays|stick\\s+around|sticks\\s+around)\\s+(?:(${INT_UP}|${INT_DOWN})\\s+)?(longer|shorter|less|more)(?:\\s+time)?`),
    make: (m) => ({ stat: 'duration', factor: stepFactor('duration', /longer|more/.test(m[3]!) ? 1 : -1, intensity(m[2])),
      effects: m[1] && !/^(?:it|they|them|everything)$/.test(m[1]) ? effectsOf(m[1]) ?? [] : [] }) },
  { re: re(`(?:(${INT_UP}|${INT_DOWN})\\s+)?(longer|shorter)\\s+(?:lasting|duration)(?:\\s+(${EFFECT_WORDS}))?`),
    make: (m) => ({ stat: 'duration', factor: stepFactor('duration', m[2] === 'longer' ? 1 : -1, intensity(m[1])), effects: m[3] ? effectsOf(m[3]) ?? [] : [] }) },
  // Multiplier on a noun: "double the magazine", "twice the damage", "half the reload time", "2x fire rate", "triple ammo".
  { re: re(`(${MULT}|\\d+(?:\\.\\d+)?\\s*x)\\s+(?:(?:the|its|my|of\\s+the|as\\s+much)\\s+)?(${ALL_NOUNS})(?!\\s+(?:at\\s+once|at\\s+a\\s+time))`),
    make: (m) => {
      const stat = statOfNoun(m[2]!);
      const k = multOf(m[1]!) ?? Number.parseFloat(m[1]!);
      if (!stat || !(k > 0)) return undefined;
      // "double shots" is two at once, not shot speed.
      if (stat === 'speed') return undefined;
      return { stat, factor: k };
    } },
  // Noun then multiplier: "magazine doubled", "reload halved".
  { re: re(`${DET}(${ALL_NOUNS})\\s+(?:is\\s+|gets\\s+)?(doubled|tripled|halved|quadrupled)`),
    make: (m) => {
      const stat = statOfNoun(m[1]!);
      const k = multOf(m[2]!);
      return stat && k && stat !== 'speed' ? { stat, factor: k } : undefined;
    } },
  // Verb + noun: "increase the magazine", "reduce recoil", "lower the reload time", "improve accuracy", "speed up the reload".
  { re: re(`(${VERB_UP}|${VERB_DOWN}|${VERB_BETTER}|${VERB_WORSE})\\s+${DET}(${ALL_NOUNS})(?:\\s+(?:a\\s+lot|by\\s+a\\s+lot|a\\s+bit|slightly))?`),
    make: (m) => {
      const stat = statOfNoun(m[2]!);
      const sense = senseOf(m[1]!);
      if (!stat || !sense) return undefined;
      const dir = direction(stat, sense, m[2]!);
      return dir === 0 ? undefined : { stat, factor: stepFactor(stat, dir, intensity(/a\s+bit|slightly/.test(m[0]) ? 'slightly' : /a\s+lot/.test(m[0]) ? 'much' : undefined)) };
    } },
  // Comparative then noun: "faster reload", "much bigger magazine", "more damage", "less recoil", "tighter spread", "more accuracy".
  { re: re(`(?:(${INT_UP}|${INT_DOWN})\\s+)?(${COMP}|more\\s+rapid|more\\s+powerful)\\s+${DET}(${ALL_NOUNS})`),
    make: (m) => {
      const stat = statOfNoun(m[3]!);
      const word = m[2]!.replace(/^more\s+(?:rapid|powerful)$/, 'more');
      const sense = senseOf(word);
      if (!stat || !sense) return undefined;
      // "more bullets", "more shots", "extra rounds": more at once, not faster ones (the matcher's count).
      if (stat === 'speed' && sense !== 'fast' && sense !== 'slow') return undefined;
      const dir = direction(stat, sense, m[3]!);
      return dir === 0 ? undefined : { stat, factor: stepFactor(stat, dir, intensity(m[1])) };
    } },
  // "more accurate", "less accurate", "way more accurate".
  { re: re(`(?:(${INT_UP}|${INT_DOWN})\\s+)?(more|less)\\s+(accurate|precise|inaccurate)`),
    make: (m) => {
      const tighter = (m[2] === 'more') !== (m[3] === 'inaccurate');
      return { stat: 'spread', factor: stepFactor('spread', tighter ? -1 : 1, intensity(m[1])) };
    } },
  // Noun then comparative: "reload faster", "the magazine bigger", "range longer", "spread tighter", "recoil lower".
  { re: re(`${DET}(${ALL_NOUNS})\\s+(?:is\\s+|be\\s+|gets\\s+|that\\s+is\\s+)?(?:(${INT_UP}|${INT_DOWN})\\s+)?(${COMP})`),
    make: (m) => {
      const stat = statOfNoun(m[1]!);
      const sense = senseOf(m[3]!);
      if (!stat || !sense) return undefined;
      const dir = direction(stat, sense, m[1]!);
      return dir === 0 ? undefined : { stat, factor: stepFactor(stat, dir, intensity(m[2])) };
    } },
  // Verb then comparative: "fires faster", "shoot slower", "reloads way quicker", "charges up faster", "hits harder".
  { re: re(`(${VERB_STAT.map(([v]) => v).join('|')})\\s+(?:(${INT_UP}|${INT_DOWN})\\s+)?(${FAST}|${SLOW}|harder|softer|weaker|more\\s+often|less\\s+often|more\\s+rapidly|more\\s+slowly)`),
    make: (m) => {
      const verb = m[1]!;
      const stat = VERB_STAT.find(([v]) => whole(v).test(verb))?.[1];
      if (!stat) return undefined;
      const w = m[3]!;
      const sense: Sense = /harder/.test(w) ? 'up' : /softer|weaker/.test(w) ? 'down' : /more\s+often|more\s+rapidly/.test(w) ? 'fast'
        : /less\s+often|more\s+slowly/.test(w) ? 'slow' : senseOf(w)!;
      if (stat === 'damage' && (sense === 'fast' || sense === 'slow')) return undefined;
      const dir = direction(stat, sense);
      return dir === 0 ? undefined : { stat, factor: stepFactor(stat, dir, intensity(m[2])) };
    } },
  // Weight: "heavier", "lighter", "much heavier".
  { re: re(`(?:(${INT_UP}|${INT_DOWN})\\s+)?(heavier|lighter)(?!\\s+(?:${EFFECT_WORDS}))`),
    make: (m) => ({ stat: 'weight', factor: stepFactor('weight', m[2] === 'heavier' ? 1 : -1, intensity(m[1])) }) },
];

const POSITIVE_SENSE: Readonly<Record<string, Sense>> = {
  big: 'up', large: 'up', huge: 'up', giant: 'up', massive: 'up', extended: 'up', long: 'up', high: 'up', wide: 'up', strong: 'up',
  small: 'down', tiny: 'down', little: 'down', short: 'down', low: 'down', tight: 'down', weak: 'down', fast: 'fast', quick: 'fast', slow: 'slow',
};
/** In an edit, plain adjectives on a stat noun change it too ("big magazine", "fast reload", "short range"). */
const POSITIVE_PAT: Pat = {
  re: re(`(?:(${INT_UP}|${INT_DOWN})\\s+)?(${POSITIVE})\\s+${DET}(${ALL_NOUNS})`),
  make: (m) => {
    const stat = statOfNoun(m[3]!);
    const sense = POSITIVE_SENSE[m[2]!];
    if (!stat || !sense || stat === 'speed' && sense !== 'fast' && sense !== 'slow') return undefined;
    const dir = direction(stat, sense, m[3]!);
    return dir === 0 ? undefined : { stat, factor: stepFactor(stat, dir, intensity(m[1])) };
  },
};

const CONDITION_AFTER = /^\s+(?:when|whenever|while|if|after|at\s+(?:full|low|max|high|half)|on\s+(?:kill|hit|reload|dash|jump|land|crit|headshot)|every|each\s+time|for\s+(?:\d|a\s+few|a\s+while|some)|during|until|as\s+(?:you|i|it)|the\s+(?:lower|more|less|higher|closer|further))\b/;

/**
 * The stat edits in `text`, in the order typed, and the text with them blanked out (same length, so the
 * rest keeps its offsets; a comma marks each cut so clauses stay apart).
 */
/** A cheap test: text with none of these words has no stat edit. */
const ANY = /(?:reload|charg|magaz|\bmag|clip|drum|ammo|capac|damage|dmg|power|rate|rof|rpm|range|reach|distan|recoil|kick|spread|accura|cone|bullet|shot|projectile|missile|rocket|arrow|round|velocity|heav|light|last|linger|stay|fire|fir|shoot|hit|double|twice|triple|half|halve|thrice|quad|\dx|times|stronger|weaker|bigger|larger|smaller|wider|longer|shorter|deadlier|cylinder|shell|speed)/;

export function readStats(text: string, edit = false): { ops: StatOp[]; rest: string } {
  const flat = flatten(text);
  if (!ANY.test(flat)) return { ops: [], rest: text };
  const patterns = edit ? [...PATTERNS, POSITIVE_PAT] : PATTERNS;
  const taken: boolean[] = new Array<boolean>(flat.length).fill(false);
  const ops: StatOp[] = [];
  for (const p of patterns) {
    p.re.lastIndex = 0;
    for (let m = p.re.exec(flat); m; m = p.re.exec(flat)) {
      const start = m.index;
      const end = start + m[0].length;
      if (m[0].length === 0) { p.re.lastIndex++; continue; }
      let free = true;
      for (let i = start; i < end; i++) if (taken[i]) { free = false; break; }
      if (!free) continue;
      // "shoots faster at full health", "reloads faster when I kill": a condition makes it a rule, the matcher's.
      if (CONDITION_AFTER.test(flat.slice(end))) continue;
      const op = p.make(m);
      if (!op) continue;
      // A leading determiner or a trailing space is not part of what was said.
      let s = start;
      const lead = /^(?:(?:the|its|it'?s|a|an|my|your|this|that)\s+)/.exec(m[0]);
      if (lead && op.stat !== 'duration') s += lead[0].length;
      for (let i = s; i < end; i++) taken[i] = true;
      ops.push({ ...op, start: s, end });
    }
  }
  ops.sort((a, b) => a.start - b.start);
  let rest = '';
  for (let i = 0; i < text.length; i++) rest += taken[i] ? (taken[i - 1] ? ' ' : ',') : text[i];
  return { ops, rest };
}

const round2 = (x: number): number => Math.round(x * 100) / 100;
const fmt = (x: number): string => (Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x >= 10 ? x.toFixed(0) : String(round2(x)));
const clamp = (x: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, x));

/** `r` with `op` applied, and what that changed, in words. Numbers stay inside LIMITS. */
export function applyStat(r: Recipe, op: StatOp): { recipe: Recipe; change: StatChange } {
  const e = r.emitter;
  const p = r.projectile;
  const f = op.factor;
  const withE = (x: Partial<Emitter>): Recipe => normalize({ ...r, emitter: { ...e, ...x } });
  let out = r;
  let text = '';
  switch (op.stat) {
    case 'reload': {
      const to = clamp(e.reloadS * f, LIMITS.reloadS);
      out = withE({ reloadS: to });
      text = `reload ${fmt(e.reloadS)} s → ${fmt(to)} s`;
      break;
    }
    case 'charge': {
      if (f === 0 || e.kind !== 'charge') {
        if (f === 0 && e.kind === 'charge') {
          out = withE({ kind: 'single', chargeS: 0 });
          text = `no charge: fires on the pull (was ${fmt(e.chargeS)} s)`;
        } else if (f === 0) {
          text = 'no charge to remove';
        } else {
          text = 'not a charge gun: no charge time to change';
        }
        break;
      }
      const to = clamp(e.chargeS * f, LIMITS.chargeS);
      out = withE({ chargeS: to });
      text = `charge ${fmt(e.chargeS)} s → ${fmt(to)} s`;
      break;
    }
    case 'magazine': {
      if (e.kind === 'melee') { text = 'a melee weapon has no magazine'; break; }
      const to = Math.round(clamp(Math.max(1, op.set ?? e.magazine * f), LIMITS.magazine));
      out = withE({ magazine: to });
      text = `magazine ${e.magazine} → ${to}`;
      break;
    }
    case 'damage': {
      const lim = damageLimits(e.kind, r.cls);
      const to = clamp(p.damage * f, lim[1] < p.damage ? [0, p.damage * f] : lim);
      out = normalize({ ...r, projectile: { ...p, damage: to } });
      text = `damage ${fmt(p.damage)} → ${fmt(out.projectile.damage)}`;
      break;
    }
    case 'rate': {
      const to = clamp(op.set ?? e.rate * f, LIMITS.rate);
      out = withE({ rate: to });
      text = `fire rate ${fmt(e.rate)}/s → ${fmt(to)}/s`;
      break;
    }
    case 'range': {
      const life = clamp(p.lifeS * f, LIMITS.lifeS);
      const speed = clamp(p.speed * (f > 1 ? Math.min(1.25, f) : 1), LIMITS.speed);
      out = normalize({ ...r, projectile: { ...p, lifeS: life, speed } });
      text = `range ${fmt(p.speed * p.lifeS)} m → ${fmt(out.projectile.speed * out.projectile.lifeS)} m`;
      break;
    }
    case 'recoil': {
      const to = f === 0 ? 0 : clamp(e.kick === 0 && f > 1 ? 0.3 * f : e.kick * f, LIMITS.kick);
      out = normalize({ ...r, emitter: { ...e, kick: to }, look: { ...r.look, recoil: to === 0 ? 'none' : to >= 0.6 ? 'heavy' : r.look.recoil === 'none' ? 'snap' : r.look.recoil } });
      text = `recoil ${fmt(e.kick)} → ${fmt(to)}`;
      break;
    }
    case 'spread': {
      const from = e.spreadDeg;
      const to = clamp(from === 0 && f > 1 ? 3 * f : from * f, LIMITS.spreadDeg);
      out = withE({ spreadDeg: to });
      text = `spread ${fmt(from)}° → ${fmt(to)}°`;
      break;
    }
    case 'speed': {
      const to = clamp(p.speed * f, LIMITS.speed);
      out = normalize({ ...r, projectile: { ...p, speed: to } });
      text = `shot speed ${fmt(p.speed)} → ${fmt(to)} m/s`;
      break;
    }
    case 'weight': {
      // Heavier: harder, slower shots that kick more; lighter: softer, quicker, kinder to aim.
      const dmg = clamp(p.damage * f, LIMITS.damage);
      const speed = clamp(p.speed / Math.sqrt(f), LIMITS.speed);
      const kick = clamp(e.kick * f * f, LIMITS.kick);
      const rate = clamp(e.rate / Math.sqrt(f), LIMITS.rate);
      out = normalize({ ...r, emitter: { ...e, kick, rate }, projectile: { ...p, damage: dmg, speed } });
      text = `${f > 1 ? 'heavier' : 'lighter'}: damage ${fmt(p.damage)} → ${fmt(dmg)}, fire rate ${fmt(e.rate)} → ${fmt(rate)}/s`;
      break;
    }
    case 'duration': {
      const kinds = op.effects ?? [];
      const hit = r.rules.filter((x) => (kinds.length === 0 || kinds.includes(x.effect.kind)));
      if (hit.length === 0) {
        if (kinds.length > 0) { text = `it has no ${kinds[0]} to make last ${f > 1 ? 'longer' : 'shorter'}`; break; }
        const life = clamp(p.lifeS * f, LIMITS.lifeS);
        out = normalize({ ...r, projectile: { ...p, lifeS: life } });
        text = `shots last ${fmt(p.lifeS)} s → ${fmt(life)} s`;
        break;
      }
      const before = hit[0]!.effect.durationS;
      out = normalize({ ...r, rules: r.rules.map((x) => (hit.includes(x) ? { ...x, effect: { ...x.effect, durationS: clamp(x.effect.durationS * f, LIMITS.durationS) } } : x)) });
      const after = out.rules[r.rules.indexOf(hit[0]!)]!.effect.durationS;
      text = `${hit[0]!.effect.kind} lasts ${fmt(before)} s → ${fmt(after)} s`;
      break;
    }
    case 'effect': {
      const kinds = op.effects ?? [];
      const field = op.field ?? 'power';
      const hit = r.rules.filter((x) => (kinds.length === 0 || kinds.includes(x.effect.kind)));
      if (hit.length === 0) { text = `it has no ${kinds[0] ?? 'effect'} to change`; break; }
      const lim = field === 'power' ? LIMITS.power : LIMITS.radius;
      const before = hit[0]!.effect[field];
      out = normalize({ ...r, rules: r.rules.map((x) => (hit.includes(x) ? { ...x, effect: { ...x.effect, [field]: clamp(x.effect[field] * f, lim) } } : x)) });
      const after = out.rules[r.rules.indexOf(hit[0]!)]!.effect[field];
      text = `${hit[0]!.effect.kind} ${field === 'power' ? 'power' : 'radius'} ${fmt(before)} → ${fmt(after)}`;
      break;
    }
  }
  const changed = JSON.stringify([out.emitter, out.projectile, out.rules]) !== JSON.stringify([r.emitter, r.projectile, r.rules]);
  if (!changed && !/^(?:no |not |it has no|a melee)/.test(text)) text = `${text} (already at its limit)`;
  return { recipe: out, change: { op, text, changed } };
}

/** Every op applied in order, with a fresh description. */
export function applyStats(r: Recipe, ops: readonly StatOp[]): { recipe: Recipe; changes: StatChange[] } {
  let out = r;
  const changes: StatChange[] = [];
  for (const op of ops) {
    const a = applyStat(out, op);
    out = a.recipe;
    changes.push(a.change);
  }
  out = normalize(out);
  if (r.undo) out.undo = r.undo;
  return { recipe: { ...out, description: describe(out) }, changes };
}
