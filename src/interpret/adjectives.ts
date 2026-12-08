// Adjectives, abstract nouns, people and filler (the owner's table, one place):
//   (a) size words (big, huge, giant, tiny, small ...): size only, one row. Left to the reader.
//   (b) speed words: on the gun (fast, rapid, quick, slow ...) the fire rate; on the shots ("fast bullets") the
//       shot speed. One row, never RANGE. canonSpeed() rewrites a gun's speed word as the reader's fire-rate phrase.
//   (c) explicit stat words (powerful, strong, heavy, long range, accurate): that stat, one row. Left to the reader
//       ("heavy" is read as "powerful": damage, not range and recoil).
//   (d) every other describing word (pretty, old, used, glowy, spooky, cool, nice, awesome ...): look only. No stat,
//       no effect, said "<WORD> · LOOK ONLY"; it may tint the gun.
//   (e) question words, pronouns, "I want / give me / please": filler, no row of their own (the reader's).
//   (f) abstract nouns (justice, hope, love ...) never name a gun, unless one is all that was typed ("Justice Gun").
// People, relatives and professions in a sentence ("my grandpa", "a teacher") are no ammo unless they follow a
// shooting verb ("shoots grandpas"): their row is flavour only.
// blankLooks() finds the (d), (f) and people words and blanks them out of the text (same length, so every row keeps
// its place); interpret() reads the rest, then says each blanked word on its own row. Pure.

import { ADJS } from './concepts/data/adjs';
import type { CountFix } from './numbers';

/** (a) Size words: the reader's own size rows. */
const SIZE = new Set(('big bigger biggest large larger huge giant gigantic giga ginormous humongous enormous gargantuan jumbo massive mammoth '
  + 'colossal titanic immense mega small smaller smallest smol little lil tiny teeny teensy wee petite mini miniature micro microscopic '
  + 'minuscule nano oversized hulking tremendous chonky chonk chunky fat thicc bulky hefty beefy thick long short tall stubby').split(' '));
/** (b) Speed words, each way. */
const FAST = new Set('fast faster fastest quick quicker quickest rapid speedy speedier swift hasty zippy snappy brisk nimble agile turbo zoomy zooming supersonic hypersonic lightspeed'.split(' '));
const SLOW = new Set('slow slower slowest sluggish lazy leisurely plodding creeping crawling drifting'.split(' '));
/** (c) Explicit stat words: the reader's. */
const STAT = new Set(('powerful strong stronger strongest mighty mightier potent deadly lethal killer heavy weighty accurate precise '
  + 'precision pinpoint deadeye sharpshooter op overpowered godly godlike almighty ultimate unbeatable').split(' '));
/** Effect words a describing word may be: the effect asked outright (fiery, icy, explosive, homing, bouncy ...). */
const EFFECT = new RegExp(String.raw`^(?:fir(?:e|ey|y)|fiery|flam\w*|burn\w*|blaz\w*|scorch\w*|incendiar\w*|ignit\w*|molten|lava|magma|`
  + String.raw`ic[ye]y?|iced|frozen|freez\w*|frost\w*|cryo\w*|cold|chill\w*|glacial|wintry|arctic|polar|snowy|`
  + String.raw`explo\w*|nuclear|atomic|thermonuclear|fission|fusion|kaboom|`
  + String.raw`poison\w*|toxi\w*|venom\w*|acid\w*|corros\w*|radioactiv\w*|`
  + String.raw`electr\w*|shock\w*|zap\w*|lightning|thunder\w*|static|plasma|`
  + String.raw`homing|guided|tracking|seek\w*|hunting|chasing|following|smart|heat\w*seeking|`
  + String.raw`bounc\w*|boing\w*|springy|elastic|rubber\w*|ricochet\w*|rebound\w*|pierc\w*|penetrat\w*|`
  + String.raw`stick\w*|adhesive|glue\w*|gooey|slimy|magnet\w*|vampir\w*|leech\w*|heal\w*|healing|`
  + String.raw`returning|boomerang|teleport\w*|phas\w*|ghostly|intangible|invisib\w*|silent|silenced|quiet|`
  + String.raw`spinning|orbit\w*|circl\w*|swirl\w*|splitting|split|cluster\w*|shatter\w*|charged|supercharged|overcharged|windup|sliding|accelerat\w*|`
  + String.raw`gravity|antigravity|floating|floaty|burst|auto|automatic|semi|full)$`);
/** Colours and finishes: the reader's colour rows (look only already). */
const COLOUR = new RegExp(String.raw`^(?:red|orange|yellow|green|blue|purple|violet|pink|black|white|grey|gray|brown|cyan|teal|magenta|`
  + String.raw`gold|golden|silver|chrome|bronze|copper|brass|steel|iron|platinum|rainbow|neon|pastel|crimson|scarlet|maroon|navy|`
  + String.raw`indigo|lime|olive|beige|tan|turquoise|aqua|lavender|lilac|amber|ivory|ebony|onyx|obsidian|ruby|emerald|sapphire|`
  + String.raw`camo|camouflage|wooden|wood|metal|metallic|glass|crystal|plastic|stone|paper|dark|light|bright)$`);
/** Counts the number reader reads ("double", "twin", "triple"). */
const COUNTISH = /^(?:single|double|twin|dual|triple|quad|quadruple|multi|many|several|more|extra|less|fewer|no|every|each|all|both)$/;

/** (d) Describing words with no stat or effect of their own beyond the vocabulary's. */
const PLAIN = new Set(('pretty old used new cool nice awesome amazing great good bad best better worst beautiful cute ugly fancy '
  + 'glowy glowing glow spooky scary creepy weird strange funny silly goofy happy sad angry mad crazy wild epic legendary '
  + 'mythic mythical magical magic mystical ancient vintage antique retro classic modern futuristic sci fi scifi alien '
  + 'evil holy divine cursed blessed royal noble fierce brutal savage vicious nasty mean friendly kind gentle soft hard tough '
  + 'flimsy wimpy puny weak lame boring basic plain normal regular simple standard default stupid dumb clever cheap expensive pricey rusted '
  + 'shiny glossy matte polished '
  + 'sparkly sparkling glittery glitter shimmering shimmery twinkly dazzling gleaming fluffy fuzzy furry hairy squishy '
  + 'dirty clean dusty muddy rotten stinky smelly fresh sweet sour bitter salty tasty yummy delicious '
  + 'loud noisy rowdy chaotic random lucky unlucky sneaky stealthy tactical military rugged sturdy durable reliable trusty '
  + 'trusted favorite favourite special unique rare common famous secret hidden mysterious unknown forbidden lost broken '
  + 'busted cracked ripped worn battered beaten rusty grandpa grandma toy fake real true sacred elegant sleek slick stylish '
  + 'dope sick rad gnarly sweet lit goated based cringe sus fabulous gorgeous lovely adorable precious '
  + 'shiny sleepy dreamy dreaming peaceful calm chill relaxed gloomy moody dramatic heroic villainous wicked insane '
  + 'hardcore badass beastly monstrous demonic angelic heavenly hellish infernal festive jolly merry spooky haunted '
  + 'rocky stony eggy rainy sunny cloudy windy stormy breezy foamy bubbly soapy papery mossy oily lumpy craggy feathery '
  + 'cottony pillowy fatty waspy mousy antsy swarming flocking horde rocking pouncing clawing clawed scratched scratchy '
  + 'bolted nailed riveted tied bearded hatched wheeled surfing crowned princely fated jurassic feline tigerish bearish '
  + 'teddy disco party partying fun funner funnest celebratory celebrating festive surprise birthday trashy clownish jokey clowny '
  + 'tacky spiky spikey spiked thorny barbed thorned bricky hardy irony steely tungsten foaming frothing pukey maggoty '
  + 'powered buffed relentless insane harmless pacifist friendly bowling psychic telekinetic beaming streamer gunslinger '
  + 'snapping cobwebbed pineappley pyrotechnic flimsy cardboardy foam squishy popcorny plush cardboard cotton '
  + 'lightweight featherlight dense celebration fiesta carnival festival').split(' '));
/** (f) Abstract nouns: never a name unless alone. */
const ABSTRACT = new Set(('justice hope love freedom liberty peace truth honor honour glory destiny fate chaos regret sadness '
 + 'happiness joy sorrow grief courage bravery wisdom friendship victory defeat doom despair karma faith dreams dream '
 + 'soul spirit democracy capitalism communism democracy philosophy existence nothingness infinity eternity '
 + 'kindness envy greed pride lust loneliness nostalgia memories memory moonlight sunlight starlight sunshine twilight darkness '
 + 'patience anxiety stress boredom curiosity imagination mystery beauty').split(' '));
/** People, relatives and professions. */
const PEOPLE = new Set(('grandpa grandpas grandma grandmas granny grandad granddad grandfather grandmother nana papa mama mom mum mother '
  + 'dad daddy father brother sister bro sis uncle aunt auntie cousin son daughter wife husband girlfriend boyfriend friend '
  + 'friends buddy neighbor neighbour teacher teachers boss doctor nurse cop policeman fireman firefighter chef farmer '
  + 'coach principal mailman plumber dentist lawyer banker priest pastor nun president king queen prince princess '
  + 'kid kids boy girl man woman guy dude lady gentleman people person everyone someone somebody nobody grownup grandkids').split(' '));
/** (e) Question words and pronouns: filler, never a look or a name. */
const FILLER = new Set('what whats why whatever whichever dunno idk guess lol haha hmm um uh hey hello hi please pls plz thanks thx'.split(' '));
/** Sounds a gun makes ("pew pew", "bang"): its look and sound, nothing it fires. */
const SOUNDS = new Set('pew bang blam blammo brrt brrr brr ratatat tatata kapow pow zing zap pang bam blap'.split(' '));

/** A question or a greeting, and the words that only ask. */
const QUESTION = /^\s*(?:what(?:'?s)?|whats|which|who|how|why|where|when|is|are|can|could|would|do|does|hello|hi|hiya|hey|sup|howdy|greetings|i\s+dunno|idk|give\s+me|make\s+me|surprise\s+me|just\s+give|whatever|i\s+(?:was\s+)?think(?:ing)?|i\s+guess|maybe|i\s+want|i\s+would\s+like|i'?d\s+like)\b(?!-)/i;
const ASKING = new Set(('what whats which who how why where when is are am was were can could would will should do does did you your u me '
  + 'hello hi hiya hey sup howdy greetings the best good greatest top strongest coolest in this that game kind sort type of '
  + 'dunno idk guess just maybe some something anything thing stuff like i give make surprise whatever think thinks reckon '
  + 'possible random any was thinking or want would id up u').split(' '));

/** Shooting verbs: a person after one is ammo ("shoots grandpas"). */
const SHOOT = /\b(?:shoots?|shooting|fires?|firing|launch(?:es|ing)?|throws?|throwing|spits?|lobs?|hurls?|flings?|sprays?|made\s+of|full\s+of)\s+(?:(?:a|an|the|tiny|little|small|big|giant|angry|lots\s+of|many|some|\d+)\s+){0,3}$/i;

let vocab: Set<string> | null = null;
/** Every single-word describing word of the concept vocabulary. */
function adjVocab(): Set<string> {
  if (vocab) return vocab;
  vocab = new Set<string>();
  for (const line of ADJS.split('\n')) {
    if (/^\s*(?:#|$)/.test(line)) continue;
    for (const w of line.trim().split(/[\s<]/)[0]!.split(',')) if (/^[a-z]+$/.test(w)) vocab.add(w);
  }
  return vocab;
}

/** What one describing word is, by the owner's table. */
export type AdjClass = 'size' | 'fast' | 'slow' | 'stat' | 'effect' | 'colour' | 'count' | 'look' | 'abstract' | 'person' | 'filler';

/**
 * The class of `w0` by the table above, or undefined when it is no describing word (a noun the reader reads as a thing
 * or a weapon). `isThing` tells a thing the reader shoots ("rock", "egg") from a describing word.
 */
export function adjClass(w0: string, isThing: (w: string) => boolean = () => false): AdjClass | undefined {
  const w = w0.toLowerCase();
  if (SIZE.has(w)) return 'size';
  if (FAST.has(w)) return 'fast';
  if (SLOW.has(w)) return 'slow';
  if (STAT.has(w)) return 'stat';
  if (COLOUR.test(w)) return 'colour';
  if (COUNTISH.test(w)) return 'count';
  if (PEOPLE.has(w)) return 'person';
  if (FILLER.has(w)) return 'filler';
  if (SOUNDS.has(w)) return 'look';
  if (ABSTRACT.has(w)) return 'abstract';
  if (PLAIN.has(w)) return 'look';
  if (EFFECT.test(w)) return 'effect';
  if (isThing(w)) return undefined;
  if (adjVocab().has(w) && /(?:y|ish|ous|ful|ive|al|ic|ed|ing|less|ent|ant|able|ible|ary|ly|esque|like)$/.test(w)) return 'look';
  return undefined;
}

/** Every describing word and abstract noun the table reads as look only or NOT BUILT (for tests and probes). */
export function lookOnlyWords(isThing: (w: string) => boolean = () => false): string[] {
  const out = new Set<string>([...PLAIN, ...ABSTRACT]);
  for (const w of adjVocab()) out.add(w);
  return [...out].filter((w) => { const c = adjClass(w, isThing); return c === 'look' || c === 'abstract'; }).sort();
}
export const SPEED_WORDS = { fast: [...FAST], slow: [...SLOW] };
export const SIZE_WORDS = [...SIZE];

/** A word blanked out of the text, and how its row says it. */
export interface Blanked { start: number; end: number; word: string; cls: 'look' | 'abstract' | 'person' | 'filler' | 'theme'; /** What the gun is made of ("made of cheese"): its look, never its shot. */ madeOf?: true;
  /** Set by the reader: the one effect what it is made of brings ("FREEZE" for ice). */ said?: string }

/** Shot nouns a speed word may describe ("fast bullets"). */
const SHOT_NOUN = /^(?:bullets?|shots?|rounds?|projectiles?|ammo|pellets?|slugs?|darts?|arrows?|bolts?|missiles?|rockets?|lasers?|beams?|balls?|orbs?|shells?)$/i;
/** Words after a speed word that already say the fire rate ("fast firing", "rapid fire"). */
const RATE_NEXT = /^(?:fir(?:e|es|ing)|shoot(?:s|ing)?|rate|reload\w*|trigger|firing|auto|action|shots?\s+per)$/i;

/**
 * The speed words said the one way the reader reads them: on the gun the fire rate ("speedy pistol" → "faster fire
 * rate pistol"), so it is one row of the fire rate, never the range. A speed word before a shot noun is the shots'
 * (left as typed: its row says FASTER SHOTS). Fixes in the same shape as numbers.canonCounts.
 */
export function canonSpeed(text: string): { text: string; fixes: CountFix[] } {
  const fixes: CountFix[] = [];
  let out = '';
  let at = 0;
  const words = [...text.matchAll(/[A-Za-z]+/g)];
  for (let k = 0; k < words.length; k++) {
    const m = words[k]!;
    const w = m[0].toLowerCase();
    const fast = FAST.has(w), slow = SLOW.has(w), heavy = /^(?:heavy|weighty)$/.test(w);
    if (!fast && !slow && !heavy) continue;
    const next = words[k + 1]?.[0] ?? '';
    const prev = words[k - 1]?.[0].toLowerCase() ?? '';
    // "not a slow one", "never fast": the negation reads it (negation.ts).
    const before = text.slice(Math.max(0, m.index! - 24), m.index!);
    if (/\b(?:not|no|never|without|isn'?t|aren'?t|don'?t|doesn'?t)\s+(?:(?:a|an|the|too|so|very|that)\s+)?$/i.test(before)) continue;
    if (heavy) {
      // "heavy machine gun", "heavy weapons" are the weapon's own name; "heavy" names damage only right before a gun.
      const ahead = words.slice(k + 1, k + 5).map((x) => x[0].toLowerCase()).join(' ');
      if (/^(?:machine|weapons?|metal|duty|minigun|miniguns|chaingun|gatling|lmg|mg|artillery)$/i.test(next) || /\b(?:minigun|chaingun|gatling|machine\s+gun|lmg)\b/.test(ahead)) continue;
      fixes.push({ start: m.index!, end: m.index! + m[0].length, from: w, to: 'powerful', note: 'more damage' });
      out += text.slice(at, m.index!) + 'powerful';
      at = m.index! + m[0].length;
      continue;
    }
    // Said of the shots ("speedy bullets"): the reader's "fast bullets", the shots' speed.
    if (SHOT_NOUN.test(next)) {
      const to = fast ? 'fast' : 'slow';
      if (w !== to) {
        fixes.push({ start: m.index!, end: m.index! + m[0].length, from: w, to, note: fast ? 'faster shots' : 'slower shots' });
        out += text.slice(at, m.index!) + to;
        at = m.index! + m[0].length;
      }
      continue;
    }
    // Said of the firing, or of the player's own feet ("run fast", "fast reload"): the reader's.
    if ( RATE_NEXT.test(next) || /^(?:fir(?:e|es|ing)|shoots?|shooting|run|runs|move|moves|travel\w*|fly|flies|go|goes|reload\w*|very|so|really|super)$/i.test(prev)) continue;
    if (/^(?:time|motion|mo|down|up|charge|charging|charges|reload|reloads|reloading|as|than|enough)$/i.test(next) || /^(?:as|more|way|much|twice|so|too|plus)$/i.test(prev)) continue;
    const to = fast ? 'faster fire rate' : 'slower fire rate';
    fixes.push({ start: m.index!, end: m.index! + m[0].length, from: w, to, note: fast ? 'a faster fire rate' : 'a slower fire rate' });
    out += text.slice(at, m.index!) + to;
    at = m.index! + m[0].length;
  }
  return fixes.length === 0 ? { text, fixes } : { text: out + text.slice(at), fixes };
}

/** What a gun "made of" is that the reader already reads as a colour or finish ("made of gold", "made of steel"). */
const MADE_OF_READ = /^(?:gold|golden|silver|bronze|copper|chrome|steel|iron|metal|platinum|brass|titanium|wood|wooden|plastic|glass|crystal|diamond|diamonds|stone|marble|obsidian|jade|ruby|emerald|sapphire|pearl|carbon|rubber|paper|cardboard|leather|neon|rainbow|light|shadow|shadows|darkness|pure)$/;

/**
 * The (d) describing words, (f) abstract nouns and people of `text` (a person after a shooting verb is ammo, kept),
 * and the text with them blanked out. Nothing is blanked when it would leave no word at all, unless what is left is
 * the plain gun: a lone abstract word is the theme of a plain gun ("justice": "Justice Gun").
 */
export function blankLooks(text: string, isThing: (w: string) => boolean, isCompound: (phrase: string) => boolean = () => false): { text: string; blanked: Blanked[] } {
  const blanked: Blanked[] = [];
  let out = text;
  const blank = (b: Blanked) => { blanked.push(b); out = out.slice(0, b.start) + ' '.repeat(b.end - b.start) + out.slice(b.end); };
  // A mood prompt ("rainy day vibes", "feels like a sad monday") is the reader's own themed guess.
  if (/\b(?:vibes?|vibey|aesthetic|feels?\s+like|mood|energy)\b/i.test(text)) return { text, blanked };
  // A shooting verb first, a weapon after ("fires 5 arrows each pull crossbow"): the verb only says it shoots.
  const lead = /^\s*(fires|shoots|shooting|firing)\b(?=.*\b(?:guns?|pistols?|rifles?|shotguns?|crossbows?|bows?|launchers?|cannons?|snipers?|smgs?|miniguns?|revolvers?|blasters?)\b)/i.exec(text);
  if (lead) {
    const at = lead.index + lead[0].indexOf(lead[1]!);
    blank({ start: at, end: at + lead[1]!.length, word: lead[1]!.toLowerCase(), cls: 'filler' });
  }
  // "X made of Y" (the owner): Y is what the gun is made of, its look; the gun never fires Y ("a gun made of cheese"
  // is a cheese-looking gun). "made", "out", "of" are filler. A colour or finish the reader reads ("made of gold") stays
  // the reader's.
  for (const m of text.matchAll(/\b(made|built|carved|crafted|forged|sculpted|constructed)(\s+(?:entirely\s+|completely\s+|totally\s+|purely\s+|all\s+)?(?:out\s+)?(?:of|from)\s+(?:pure\s+|solid\s+)?)([a-z]+)(?:\s+([a-z]+))?/gi)) {
    const y = m[3]!.toLowerCase();
    if (MADE_OF_READ.test(y) || /^(?:a|an|the|my|some)$/.test(y)) continue;
    const at = m.index!;
    blank({ start: at, end: at + m[1]!.length, word: m[1]!.toLowerCase(), cls: 'filler' });
    for (const f of m[2]!.matchAll(/[A-Za-z]+/g)) {
      const fa = at + m[1]!.length + f.index!;
      blank({ start: fa, end: fa + f[0].length, word: f[0].toLowerCase(), cls: 'filler' });
    }
    const yStart = at + m[1]!.length + m[2]!.length;
    // A two-word stuff ("swiss cheese", "rubber bands"): both words are the look, unless the second is a weapon or a clause word.
    const two = m[4] && !/^(?:that|which|who|and|with|shoots?|fires?|gun|guns|pistol|rifle|shotgun|weapon|but|or|plus)$/i.test(m[4]) && isCompound(`${y} ${m[4].toLowerCase()}`);
    const end = two ? text.indexOf(m[4]!, yStart + y.length) + m[4]!.length : yStart + y.length;
    blank({ start: yStart, end, word: text.slice(yStart, end).toLowerCase(), cls: 'look', madeOf: true });
  }
  for (const m of text.matchAll(/[A-Za-z]+(?:-[A-Za-z]+)?/g)) {
    const w = m[0].toLowerCase();
    if (blanked.some((b) => m.index! >= b.start && m.index! < b.end)) continue;
    let cls = adjClass(w, isThing);
    // "light": the gun's weight ("a light pistol"), or a colour's lightness ("light blue"): look only either way.
    if (w === 'light') cls = 'look';
    if (cls !== 'look' && cls !== 'abstract' && cls !== 'person' && cls !== 'filler') continue;
    if (blanked.some((b) => b.start === m.index!)) continue;
    if (cls === 'person' && SHOOT.test(text.slice(0, m.index!))) continue;
    // A describing word right after a shooting verb's object is still a describing word; a look word used as a noun
    // of a thing ("party hat", "disco ball") is the thing's: kept.
    const after = text.slice(m.index! + m[0].length);
    if (cls === 'look' && /^\s+(?:hat|ball|balls|popper|poppers|ball|cake|candles?|bomb|bombs|music|light|lights|dog|cat|bear|bears)\b/i.test(after)) continue;
    // Part of a thing of two words ("rolling pin", "old man", "sleeping bag"): the thing's.
    const next = /^\s+([a-z]+)(?:\s+([a-z]+))?/i.exec(after);
    const prevW = /([a-z]+)\s+$/i.exec(text.slice(0, m.index!))?.[1]?.toLowerCase();
    const n1 = next?.[1]?.toLowerCase(), n2 = next?.[2]?.toLowerCase();
    const phrases = [n1 && `${w} ${n1}`, n1 && n2 && `${w} ${n1} ${n2}`, prevW && `${prevW} ${w}`, prevW && n1 && `${prevW} ${w} ${n1}`].filter((x): x is string => !!x);
    if (phrases.some((ph) => isCompound(ph))) continue;
    blanked.push({ start: m.index!, end: m.index! + m[0].length, word: w, cls });
    out = out.slice(0, m.index!) + ' '.repeat(m[0].length) + out.slice(m.index! + m[0].length);
  }
  // Hedges anywhere ("... i think", "or something", "you know"): filler.
  for (const m of text.matchAll(/\b(?:i\s+(?:think|guess|suppose|reckon)|or\s+(?:something|whatever|so)|you\s+know|i\s+dunno)\b/gi)) {
    for (const w of m[0].matchAll(/[A-Za-z]+/g)) {
      const at = m.index! + w.index!;
      if (!blanked.some((b) => b.start === at)) blank({ start: at, end: at + w[0].length, word: w[0].toLowerCase(), cls: 'filler' });
    }
  }
  // Ammo words are never a thing fired ("explosive shells", "incendiary rounds"): what they say is the word before.
  for (const m of text.matchAll(/\b([a-z]+)\s+(shells|cartridges)\b/gi)) {
    if (/^(?:sea|turtle|snail|clam|egg|coconut|nut|peanut|tortoise|oyster|crab|shoots?|fires?|launch(?:es)?|throws?|of|with|the|a|some)$/i.test(m[1]!)) continue;
    const at = m.index! + m[0].length - m[2]!.length;
    if (!blanked.some((b) => b.start === at)) blank({ start: at, end: at + m[2]!.length, word: m[2]!.toLowerCase(), cls: 'filler' });
  }
  // A question or a greeting about a gun ("hello whats the best weapon in this game", "what kind of gun shoots the
  // farthest"): its asking words are filler, the rest is read.
  if (QUESTION.test(text)) {
    for (const m of text.matchAll(/[A-Za-z']+/g)) {
      const w = m[0].toLowerCase().replace(/'/g, '');
      if (!ASKING.has(w)) continue;
      // "kind of" / "sort of" / "type of" only as asking words.
      if (/^(?:kind|sort|type)$/.test(w) && !/^\s+of\b/i.test(text.slice(m.index! + m[0].length))) continue;
      // A describing word asked about ("the best weapon") is asking, not a look.
      const had = blanked.findIndex((b) => b.start === m.index!);
      if (had >= 0) { blanked[had] = { ...blanked[had]!, cls: 'filler' }; continue; }
      blanked.push({ start: m.index!, end: m.index! + m[0].length, word: w, cls: 'filler' });
      out = out.slice(0, m.index!) + ' '.repeat(m[0].length) + out.slice(m.index! + m[0].length);
    }
    blanked.sort((a, b) => a.start - b.start);
  }
  // Nothing else typed: a lone theme word is the plain gun's theme, left to the reader.
  if (blanked.length > 0 && !/[A-Za-z]/.test(out.replace(/\b(?:a|an|the|my|some|i|want|please|gun|guns|weapon|and|or|of|with|like|very|really|so)\b/gi, ''))) {
    const kinds = new Set(blanked.map((b) => b.cls));
    if (blanked.filter((b) => b.cls !== 'filler').length === 1 && kinds.has('abstract')) {
      return { text: out, blanked: blanked.map((b) => (b.cls === 'abstract' ? { ...b, cls: 'theme' as const } : b)) };
    }
  }
  return { text: out, blanked };
}
