// The intent pass: what the player MEANT, said plainly before the matcher reads the words. It runs
// on every reading (matchDetailed), so the readback's per-span re-reads see the same thing.
//
//   - short typos of everyday words ("taht" → that, "beez" → bees, "teh" → the): a swap of two
//     neighbouring letters, or a trailing z for s, onto a short list of common words. Longer typos are the
//     ladder's (ladder.ts). A made-up word is never "corrected": only words on the list are targets.
//   - sounds ("hoots", "hums a lullaby", "quacks"): a flavour note, never a mechanic, costing nothing.
//   - similes ("kicks like a mule", "hits like a truck"): the likeness says HOW the verb is done; the
//     animal or thing is not added to the gun. A kick like a mule is a heavy kick: recoil and knockback.
//   - idioms: "fan the hammer" is rapid fire; "shoots holes" is piercing.
//   - aiming ("when I aim"): "becomes a sniper when I aim" is a scope (it zooms and steadies the gun while
//     aiming); anything else is said plainly as "while aiming" (the whileAiming trigger reads it).
//   - drawbacks with no mechanic ("jams if it overheats"): said as not built, and free.
//   - a shot's adjectives that would make a companion ("fires a loyal corgi"): the corgi is the shot.
//
// Pure and deterministic: text in, text out, with notes for the readback.

import { flatten } from './stats';

/** A typed phrase the pass took out or turned into something else, and what to tell the player. */
export interface IntentNote {
  /** The words as typed (lower case), so the readback can find their spans. */
  words: string[];
  /** What the player reads: "flavour only: ...", "not built: ...", "read as ...". */
  note: string;
  /** flavour and notBuilt cost nothing and change nothing; read: the words became other words. */
  kind: 'flavour' | 'notBuilt' | 'read';
}

export interface Intent { text: string; notes: IntentNote[] }

/** Short everyday words a swap of letters or a z for an s is read as. */
const SHORT_WORDS = new Set(('that this then than them they with when what fire fires shot shots bees bee gun guns ammo from into '
  + 'have make more fast slow big huge tiny ice acid bomb nuke dogs cats bats rats ants and the your shoots bullets bullet').split(' '));
/** Common misspellings no letter rule finds. */
const FIXES: Record<string, string> = {
  firs: 'fires', frie: 'fire', shoost: 'shoots', shooots: 'shoots', lanuches: 'launches', launchs: 'launches',
  teh: 'the', adn: 'and', nad: 'and', taht: 'that', thta: 'that', wiht: 'with', whit: 'with', fiers: 'fires', shoting: 'shooting',
  bulets: 'bullets', bullts: 'bullets', beez: 'bees', bes: 'bees', gunn: 'gun', shotgn: 'shotgun', shotgnu: 'shotgun', pistl: 'pistol',
  rocekt: 'rocket', rockt: 'rocket', lazer: 'laser', lazers: 'lasers', lazor: 'laser',
  firey: 'fiery', freezy: 'freezing', snipre: 'sniper', snyper: 'sniper', minigunn: 'minigun', revolvr: 'revolver', homming: 'homing',
};

function swapped(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const d: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i);
  return d.length === 2 && d[1] === d[0]! + 1 && a[d[0]!] === b[d[1]!] && a[d[1]!] === b[d[0]!];
}

/** Joining words: a short unknown word one letter off one of these is that word misspelt ("wth", "tht", "adn"), never a made-up word. */
const FUNCTION_WORDS = ('with that the and then than this from into when what have your also just like make some for but its has was '
  + 'are can will who very much only all any out off our they them their there here were been more most each such even ever').split(' ');

/** One insertion, deletion, substitution or swap apart. */
function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const d: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i);
    return d.length === 1 || swapped(a, b);
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return true;
  return false;
}

/** The everyday word a short typo stands for, or undefined. `known` says the reader knows a word as it is. */
export function shortTypo(w: string, known: (w: string) => boolean): string | undefined {
  if (Object.hasOwn(FIXES, w)) return FIXES[w];
  if (w.length < 3 || w.length > 6 || known(w)) return undefined;
  for (const c of SHORT_WORDS) if (swapped(w, c)) return c;
  if (w.endsWith('z') && SHORT_WORDS.has(`${w.slice(0, -1)}s`)) return `${w.slice(0, -1)}s`;
  // A short word one letter off a joining word ("wth" → with, "tht" → that): filler, never a guess.
  if (w.length <= 4) {
    const near = FUNCTION_WORDS.filter((c) => c.length >= 3 && oneOff(w, c) && (w.length > 3 || c.length >= 3));
    // Prefer the one with the same first letter, then the one with the same length plus one ("wth" → with).
    const best = near.find((c) => c[0] === w[0] && c.length === w.length + 1) ?? near.find((c) => c[0] === w[0]) ?? (near.length === 1 ? near[0] : undefined);
    if (best) return best;
  }
  return undefined;
}

// ---------------------------------------------------------------- sounds

/** Sound verbs: a flavour, never a mechanic. */
const SOUND_VERB = String.raw`(?:hum|hums|humming|hoot|hoots|hooting|quack|quacks|quacking|sing|sings|singing|buzz|buzzes|buzzing|roar|roars|roaring`
  + String.raw`|meow|meows|meowing|bark|barks|barking|chirp|chirps|chirping|tweet|tweets|beep|beeps|beeping|moo|moos|mooing|oink|oinks`
  + String.raw`|squeak|squeaks|squeaking|purr|purrs|purring|growl|growls|growling|howl|howls|howling|honk|honks|honking|cluck|clucks|neigh|neighs`
  + String.raw`|ribbit|ribbits|croak|croaks|croaking|chime|chimes|jingle|jingles|whirr|whirrs|whirs|dings|giggle|giggles|giggling|laugh|laughs|laughing`
  + String.raw`|cackle|cackles|whistles|yodel|yodels|hiss|hisses|hissing|squeals|squawk|squawks|caw|caws|baa|baas|bleat|bleats|trills|warbles|plays)`;
const SONG = String.raw`(?:(?:a|an|the|some|its|his|her|little|soft|sad|happy|sweet|gentle|quiet|loud|catchy|tiny|cute)\s+)*`
  + String.raw`(?:lullaby|lullabies|song|songs|tune|tunes|melody|melodies|jingle|hymn|anthem|music|shanty|ditty|ballad|opera|aria|chorus|note|notes|serenade|theme|rap|jazz)`;
const SOUND_RE = new RegExp(String.raw`(?:\b(?:that|which|who|and|it|also|always|constantly|softly|loudly|quietly)\s+)?\b(${SOUND_VERB})\b(?:\s+${SONG})?(?:\s+(?:when|while|as|whenever)\s+(?:it\s+|i\s+)?\w+)?`, 'g');
/** "plays" alone is not a sound; only "plays a song". */
const PLAYS_ALONE = /^(?:(?:that|which|who|and|it|also)\s+)?plays$/;

// ---------------------------------------------------------------- similes

const SIMILE_VERB = String.raw`(kicks?|kicking|hits?|hitting|punch(?:es)?|slams?|smacks?|smashes|bites?|stings?|burns?|shoots?|fires?|sounds?|moves?|runs?|flies|fly|works?|feels?|roars?|screams?|goes|hurts?|explodes?|spits?|sprays?)`;
const SIMILE_RE = new RegExp(String.raw`\b${SIMILE_VERB}\s+(?:just\s+)?(?:like|as\s+hard\s+as|as\s+fast\s+as|as\s+much\s+as)\s+(?:a|an|the|some)?\s*([a-z]+(?:\s+[a-z]+)?)\b`, 'g');
/** Similes whose likeness IS a weapon or a mechanic word: the matcher's likeness reading keeps them ("fires like a shotgun"). */
const KEEP_LIKENESS = /^(?:shotgun|sniper|machine\s*gun|minigun|laser|rocket|cannon|rifle|pistol|smg|uzi|bow|crossbow|flamethrower|railgun|boomerang|grenade|bomb|missile|homing|magnet|vampire|bullet|sword|knife)s?$/;

/** What a strength simile does to its verb: the plain words for it. */
function similePlain(verb: string, how = ''): string {
  if (/fast/.test(how) && /^(shoot|fire|spit|spray)/.test(verb)) return 'rapid fire';
  if (/^kick/.test(verb)) return 'heavy recoil knockback';
  if (/^(hit|punch|slam|smack|smash)/.test(verb)) return 'hits hard knockback';
  if (/^(bite|sting|hurt)/.test(verb)) return 'hits hard';
  if (/^burn/.test(verb)) return 'burns';
  if (/^explode/.test(verb)) return 'explodes';
  if (/^(fly|flies|move|run|goes)/.test(verb)) return 'fast shots';
  return '';
}

// ---------------------------------------------------------------- conditions and drawbacks

const AIM = String.raw`(?:aim|aims|aiming|ads|ad\s*s|scope\s+in|scoped|scoping|zoom\s+in|zoomed\s+in|zooming|look\s+down\s+the\s+sights?|aim\s+down\s+(?:the\s+)?sights?|right\s+click)`;
const AIM_SNIPER_RE = new RegExp(String.raw`\b(?:becomes?|turns?\s+into|transforms?\s+into|is|acts?\s+like|works?\s+like|switches\s+to)\s+(?:a|an)\s+(?:sniper(?:\s+rifle)?|scoped\s+rifle|marksman\s+rifle)\s+(?:when|while|whenever|if)\s+(?:i\s*(?:'?m)?|you(?:'re)?|we)?\s*${AIM}\b`, 'g');
const AIM_RE = new RegExp(String.raw`\b(?:when|while|whenever|if|as)\s+(?:i\s*(?:'?m|\s+am)?|you(?:'re|\s+are)?|we)?\s*${AIM}\b`, 'g');
const JAM_RE = /\b(?:(?:and\s+|but\s+|it\s+|that\s+)?(?:sometimes\s+|randomly\s+|occasionally\s+)?(?:jams?|jamming|misfires?|misfiring)(?:\s+(?:if|when|whenever|once)\s+(?:it\s+)?(?:over\s*heats?|gets\s+(?:too\s+)?hot|is\s+(?:too\s+)?hot|fires\s+too\s+(?:much|fast)))?|(?:and\s+|but\s+)?(?:it\s+)?over\s*heats?(?:\s+(?:if|when)\s+(?:i|you)\s+(?:fire|shoot)\s+too\s+(?:much|fast|long))?)\b/g;
const HAMMER_RE = /\b(?:can\s+|lets?\s+(?:me|you)\s+)?fan(?:s|ning)?\s+(?:the\s+)?hammer\b/g;
const HOLES_RE = /\b(?:shoots|fires|punches|makes|leaves|blows|puts|shoot|fire|punch)\s+holes(?:\s+(?:in|into|through)\s+(?:them|enemies|things|everything|everyone|walls))?\b/g;
const LOYAL_RE = /\b((?:fires|shoots|launches|throws|spits|lobs|fire|shoot|launch|throw)\s+(?:a|an|the|some)?\s*)(loyal|faithful|trusty|devoted|obedient|good|friendly|brave)\s+(?=[a-z])/g;
const WHISPER_RE = /\b(?:(?:that|which|it)\s+)?whisper(?:s|ing)?\b(?!\s+(?:of|to)\b)/g;
const SHOULDER_RE = /\b(an?\s+|the\s+|my\s+)?([a-z]+)\s+(?:that\s+)?(?:sits|sitting|perched|riding|rides)?\s*on\s+(?:my|your|the)\s+shoulders?\b/gi;

/** Words of mood: how the gun feels, never what it does (an effect word is not a mood: "scary" scares). */
export const MOOD_RE = /\b(?:angry|angrier|mad|grumpy|furious|sad|sadder|gloomy|moody|lonely|melancholy|melancholic|depressed|depressing|upset|annoyed|irritated|livid|fuming|seething|angy|cranky|grouchy|sulky|bored|boring|blue\s+(?=mood)|miserable|cheerful|joyful|jolly|merry|chill|calm|serene|peaceful|nostalgic|wistful|anxious|nervous|emo)\b/gi;

/** Words that say the prompt is a mood, not a weapon. */
const VIBE_RE = /\b(?:vibes?|vibey|aesthetic|atmosphere|ambien(?:ce|t)|feels?\s+like|feeling\s+of|energy\s+of|mood\s+of)\b/i;
/** A weapon named outright: the prompt is then read as typed. */
const VIBE_WEAPON = /\b(?:pistol|revolver|rifle|shotgun|smg|sniper|minigun|cannon|launcher|bazooka|crossbow|bow|sword|axe|hammer|blaster|flamethrower|railgun|laser)s?\b/i;
/** A verb of firing with something after it: the prompt names a gun, not a mood. */
const SHOOTS_SOMETHING = /\b(?:shoots?|fires?|launch(?:es)?|throws?|spits?|lobs?|sprays?|flings?|hurls?)\s+\w/i;
/** Mood words to the modest thing a gun of them fires (the first that matches wins). */
const VIBE_THEMES: readonly [RegExp, string][] = [
  [/^(?:rain\w*|drizzl\w*|wet|showers?|puddles?|stormy|storms?|umbrellas?)$/, 'raindrop'],
  [/^(?:snow\w*|winter\w*|frost\w*|icy|cold|chilly|december|christmas)$/, 'snowflake'],
  [/^(?:autumn\w*|fall|leaves|leafy|cozy|cosy|october|november|harvest)$/, 'leaf'],
  [/^(?:sunn?y|sun|sunshine|summer\w*|beach\w*|morning|dawn|sunrise|bright)$/, 'sunbeam'],
  [/^(?:spooky|halloween|haunted|ghostly|ghosts?|creepy|eerie)$/, 'ghost'],
  [/^(?:fog\w*|mist\w*|haz[ey]|cloudy|grey|gray|overcast)$/, 'fog'],
  [/^(?:night\w*|midnight|dark\w*|evening|dusk|twilight|shadowy)$/, 'shadow'],
  [/^(?:star\w*|space|cosmic|galax\w*|celestial)$/, 'star'],
];
const VIBE_STOP = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'at', 'with', 'and', 'like', 'some', 'my', 'that', 'is', 'its', 'it', 'gun', 'weapon']);

/** The theme of a mood prompt ("vibes of a sad rainy monday" → raindrops), or undefined. */
function vibeOf(text: string): { word: string; thing: string } | undefined {
  if (!VIBE_RE.test(text) || VIBE_WEAPON.test(text)) return undefined;
  // "a wooden spoon that launches soup, I want it to feel like ...": a thing that fires something is the gun.
  if (SHOOTS_SOMETHING.test(text)) return undefined;
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).filter(Boolean);
  for (const [re, thing] of VIBE_THEMES) {
    const w = ws.find((x) => re.test(x));
    if (w) return { word: w, thing };
  }
  return undefined;
}

/** A pet word right before a creature and a launcher noun ("pet goldfish launcher", "pet cat cannon"). */
const PET_LAUNCHER = /\b(pets?|tame|tamed)\s+((?:[a-z]+\s+){0,2}?(?:launcher|gun|cannon|blaster|shooter|thrower|bazooka|catapult|slingshot|rifle|pistol|shotgun|minigun|crossbow|sling|mortar)s?)\b/gi;
/** Words that ask for a creature that fights beside the player. */
const PET_ASKED = /\b(?:follows?\s+me|by\s+my\s+side|helps?\s+me|fights?\s+for\s+me|guards?\s+me|protects?\s+me|fetch\w*|with\s+(?:an?\s+|my\s+)?(?:pet|companion|sidekick|familiar))\b/i;

/** A likeness of the whole gun after a comma or a feel word ("..., like a siege weapon", "feel like a ..."). */
const LIKE_CLAUSE_RE = /(?:,\s*|\b(?:(?:i\s+want\s+it\s+to\s+)?(?:feels?|looks?|seems?)\s+))(?:just\s+)?like\s+(?:a|an|the|some)\s+((?:[a-z]+\s+){0,4}?[a-z]+)(?:\s+used\s+by\s+(?:[a-z]+\s+){0,3}?[a-z]+)?(?=\s*(?:[,.;!?]|$)|\s+(?:but|and|that|which|on|when|while|only)\b)/g;
/** A condition of the world (a weekday, the weather, the time of day) the gun cannot know. */
const DAYS = String.raw`(?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|weekends?|weekdays?|days|nights|mornings|evenings|afternoons|holidays|birthdays|full\s+moons?)`;
const WHEN_WORLD_RE = new RegExp(String.raw`\b(?:but\s+)?(?:only\s+)?(?:on|during)\s+(?:(?:rainy|sunny|snowy|cold|hot|stormy|windy|foggy|cloudy|lazy|school|gloomy|grey|gray)\s+)?${DAYS}\b`
  + String.raw`|\b(?:but\s+)?(?:only\s+)?(?:when|if|while)\s+it(?:'?s|\s+is)?\s+(?:raining|rains|snowing|snows|sunny|dark|night|cold|hot|windy)\b`, 'gi');
/** A count of guns ("3 shotguns", "two pistols"), not after a firing verb ("shoots 3 shotguns" is what it fires). */
const GUNS_COUNT_RE = /(^|(?<!\b(?:shoots?|fires?|launch(?:es)?|throws?|spits?|of)\s+))\b(\d+|two|three|four|five|six|seven|eight)\s+(pistols|revolvers|shotguns|rifles|smgs|uzis|miniguns|blasters|handguns|magnums|crossbows|guns)\b/gi;
/** "with 6 shots", "holds 8 rounds": a magazine of that many. */
const MAG_COUNT_RE = /\b(?:with|holds?|holding)\s+(?:an?\s+)?(\d+|two|three|four|five|six|seven|eight|ten|twelve)\s+(?:shots|rounds|bullets|shells|chambers)\b(?!\s+(?:at\s+once|per|each|a\s+(?:second|shot)))/gi;
/** "giant shotgun": the size of a gun. */
const GIANT_GUN_RE = /\b(giant|gigantic|colossal|enormous|massive|humongous|titanic|jumbo|mammoth)\s+(?=(?:[a-z]+\s+)?(?:pistol|revolver|rifle|shotgun|smg|sniper|minigun|cannon|launcher|bazooka|crossbow|bow|blaster|railgun|gun|uzi|magnum)s?\b)/gi;
/** Any gun named. */
const GUN_NAMED_RE = /\b(?:pistol|revolver|rifle|shotgun|smg|sniper|minigun|cannon|launcher|bazooka|crossbow|bow|blaster|railgun|gun|uzi|magnum|laser|flamethrower|sword)s?\b/i;

const NUMBER_WORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, another: 1, an: 1 };
/** "giant" anywhere is a size (a bigger gun, bigger shots), never a creature. */
const GIANT_ANY_RE = /\b(giant|gigantic|colossal|humongous|mammoth)\b(?!\s*-)/gi;
const DOUBLE_OTHER = /\b(?:double|twin)[\s-]+barrel(?:l?ed)?[\s-]+(revolvers?|pistols?|rifles?|smgs?|snipers?|sniper\s+rifles?|minigun|cannons?|launchers?|rocket\s+launchers?|crossbows?|blasters?|guns?|uzis?|carbines?)\b/gi;
const BARRELS_RE =/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|another)\s+(?:more\s+|extra\s+|additional\s+)?barrels?\b/gi;

/** "kicks like a mule" kept the gun gun-shaped: "kick" here is the gun's kick, not a melee kick. */

/**
 * Reads `text0` for intent: returns the text the matcher should read and a note for every phrase it
 * took out or rewrote. `known` is the reader's own vocabulary (matcher.knowsWord), so a word it reads as
 * it is is never "corrected".
 */
export function readIntent(text0: string, known: (w: string) => boolean = () => false): Intent {
  if (typeof text0 !== 'string' || text0.trim() === '') return { text: text0, notes: [] };
  const notes: IntentNote[] = [];
  let t = flatten(text0).replace(/[’`]/g, '\'');
  const wordsOf = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').trim().split(/\s+/).filter(Boolean);

  // "vibes of a sad rainy monday": a mood prompt is a modest guess themed on its words (rain: a gun of raindrops),
  // one effect at most; every other word is flavour.
  const vibe = vibeOf(t);
  if (vibe) {
    for (const w of wordsOf(t)) {
      if (VIBE_STOP.has(w)) continue;
      notes.push(w === vibe.word ? { words: [w], note: `read as ${vibe.thing} (a guess from the mood)`, kind: 'read' }
        : { words: [w], note: `flavour only: "${w}"`, kind: 'flavour' });
    }
    return { text: `${vibe.thing} gun`, notes };
  }

  // Short typos, word by word.
  t = t.replace(/[\p{L}]+/gu, (w) => {
    const fix = shortTypo(w.toLowerCase(), known);
    if (fix === undefined || fix === w.toLowerCase()) return w;
    notes.push({ words: [w.toLowerCase()], note: `read as "${fix}" (a typo)`, kind: 'read' });
    return fix;
  });

  // Aim: a sniper while aiming is a scope; anything else while aiming applies all the time.
  t = t.replace(AIM_SNIPER_RE, (m) => {
    notes.push({ words: wordsOf(m), note: 'read as a scope', kind: 'read' });
    return ' with a scope ';
  });
  // Anything else while aiming switches on only while the sights are up (the whileAiming trigger).
  t = t.replace(AIM_RE, () => ' while aiming ');

  // Idioms.
  t = t.replace(HAMMER_RE, (m) => {
    notes.push({ words: wordsOf(m), note: 'read as rapid fire', kind: 'read' });
    return ' rapid fire ';
  });
  t = t.replace(HOLES_RE, (m) => {
    notes.push({ words: wordsOf(m), note: 'read as piercing', kind: 'read' });
    return ' piercing ';
  });
  t = t.replace(LOYAL_RE, (_m, lead: string, adj: string) => {
    notes.push({ words: [adj], note: `flavour only: "${adj}"`, kind: 'flavour' });
    return lead;
  });

  // Plain rewrites: a lever-action is a bolt-action frame; "full of nails" is what it fires; "six barrel" is six barrels.
  t = t.replace(/\blever[\s-]*action\b/g, (m) => {
    notes.push({ words: wordsOf(m), note: 'read as a bolt-action rifle', kind: 'read' });
    return ' bolt action ';
  });
  t = t.replace(/\b(?:full\s+of|filled\s+with|loaded\s+with|stuffed\s+with)\b/g, (m) => {
    notes.push({ words: wordsOf(m), note: 'read as what it fires', kind: 'read' });
    return ' that fires ';
  });
  // "six barrel pistol" is a pistol with six barrels (the barrels are the gun's, not a wooden barrel it shoots).
  // The barrels go after the whole noun phrase ("2-barrel frozen trombone" → "frozen trombone with 2 barrels").
  t = t.replace(/\b(\d+|two|three|four|five|six|seven|eight)[\s-]+barrel(?:s|ed|led)?\s+((?!(?:that|which|who|and|with|but|plus|or|when|while|if)\b)[a-z]+(?:\s+(?!(?:that|which|who|and|with|but|plus|or|when|while|if)\b)[a-z]+){0,3})\b/gi,
    (_m, n: string, what: string) => ` ${what} with ${n} barrels `);
  t = t.replace(/\bswiss[\s-]+army\b/g, (m) => {
    notes.push({ words: wordsOf(m), note: 'flavour only: "swiss army"', kind: 'flavour' });
    return ' ';
  });

  // "an owl on my shoulder": a companion that rides with you (a pet), not a shot.
  t = t.replace(SHOULDER_RE, (m, a: string, who: string) => {
    notes.push({ words: wordsOf(m).filter((w) => w !== who && !['a', 'an', 'the', 'my', 'on'].includes(w)), note: `read as a pet ${who}`, kind: 'read' });
    return ` ${a ?? ''}pet ${who} `;
  });

  // Drawbacks with no mechanic.
  t = t.replace(JAM_RE, (m) => {
    if (m.trim() === '') return m;
    notes.push({ words: wordsOf(m).filter((w) => !['and', 'but', 'it', 'that', 'if', 'when', 'i', 'you'].includes(w)), note: `not built: "${m.trim()}"`, kind: 'notBuilt' });
    return ' ';
  });

  // "..., like a medieval siege weapon used by tired grandmothers": a likeness of the whole gun is its flavour.
  t = t.replace(LIKE_CLAUSE_RE, (m, like: string) => {
    if (KEEP_LIKENESS.test(like.trim().split(/\s+/).at(-1)!)) return m;
    const ws = wordsOf(m).filter((w) => !['a', 'an', 'the', 'some', 'just', 'i', 'want', 'it', 'to'].includes(w));
    notes.push({ words: ws, note: `flavour only: "${ws.join(' ')}"`, kind: 'flavour' });
    return ' , ';
  });
  // "but only on rainy tuesdays", "only when it rains": a condition of the world the game has no clock for.
  t = t.replace(WHEN_WORLD_RE, (m) => {
    const ws = wordsOf(m);
    notes.push({ words: ws, note: `not built: "${ws.filter((w) => w !== 'but').join(' ')}"`, kind: 'notBuilt' });
    return ' ';
  });
  // "3 shotguns", "two pistols": more than one gun is a gun in each hand.
  t = t.replace(GUNS_COUNT_RE, (m, lead: string, n: string, noun: string) => {
    if (/^(?:1|one|a|an)$/i.test(n)) return m;
    notes.push({ words: [n.toLowerCase()], note: `read as twin ${noun.toLowerCase()}`, kind: 'read' });
    return `${lead}akimbo ${noun}`;
  });
  // "a revolver with 6 shots": what it holds, a magazine; "6 barrels" or "6 at once" are what it fires at once.
  t = t.replace(MAG_COUNT_RE, (_m, n: string) => {
    const k = NUMBER_WORD[n.toLowerCase()] ?? Number(n);
    notes.push({ words: wordsOf(_m).filter((w) => !['with', 'a', 'an', 'that', 'holds', 'hold', 'holding'].includes(w)), note: `mag ${k}`, kind: 'read' });
    return ` with a ${k} round magazine `;
  });
  // "a giant shotgun": a giant is a size here, not a creature.
  t = t.replace(GIANT_GUN_RE, (_m, w: string) => {
    notes.push({ words: [w.toLowerCase()], note: 'read as huge', kind: 'read' });
    return 'huge ';
  });
  t = t.replace(GIANT_ANY_RE, (_m, w: string) => {
    notes.push({ words: [w.toLowerCase()], note: 'read as huge', kind: 'read' });
    return 'huge';
  });
  // "a gun that shots fish": "shots" after a joining word is the verb, misspelt.
  t = t.replace(/\b(that|which|it|and)\s+shots\b/g, (_m, w: string) => {
    notes.push({ words: ['shots'], note: 'read as "shoots" (a typo)', kind: 'read' });
    return `${w} shoots`;
  });
  // "never ever reloads": the second word only stresses the first.
  t = t.replace(/\bnever\s+(?:ever\s+)+/g, 'never ');
  // "gold plated": a finish, the colour of it.
  t = t.replace(/\b(gold|golden|silver|chrome|copper|bronze|nickel|platinum)[\s-]+plated\b/gi, (_m, metal: string) => {
    notes.push({ words: ['plated'], note: 'flavour only: "plated"', kind: 'flavour' });
    return metal;
  });
  // "two shotguns taped together": how it was put together is its flavour.
  t = t.replace(/\b(taped|glued|duct[\s-]?taped|welded|bolted|stuck|strapped|tied|stitched|sewn|zip[\s-]?tied)\s+together\b/gi, (m) => {
    notes.push({ words: wordsOf(m), note: `flavour only: "${m.toLowerCase()}"`, kind: 'flavour' });
    return ' ';
  });
  // "two shotguns that shoot lasers": a gun's shots that look like laser bolts, not a gun of laser guns.
  if (/\b(?:pistol|revolver|rifle|shotgun|smg|sniper|minigun|cannon|crossbow|bow|blaster|uzi|magnum|akimbo)s?\b/.test(t)) {
    t = t.replace(/(?:\b(?:that|which)\s+)?\b(?:shoots?|fires?|shooting|firing)\s+((?:laser|lazer)s)\b/g, (_m, l: string) => {
      notes.push({ words: [l], note: 'read as laser bolts', kind: 'read' });
      return ' with laser bullets ';
    });
  }
  // "a sniper with a laser": on a gun that is no laser, the laser is the look of its shots (laser bolts).
  if (/\b(?:pistol|revolver|rifle|shotgun|smg|sniper|minigun|cannon|crossbow|bow|blaster|uzi|magnum|akimbo|launcher|gatling)s?\b/.test(t)) {
    t = t.replace(/\b(?:with|and|plus|that\s+has|has)\s+(?:an?\s+|some\s+)?((?:laser|lazer)s?)\b(?!\s+(?:sights?|scopes?|pointers?|dots?|bullets?|beams?|rounds?|bolts?|shots?|guns?|rifles?|pistols?))/g, (_m, l: string) => {
      notes.push({ words: [l], note: 'read as laser bolts', kind: 'read' });
      return ' with laser bullets ';
    });
  }
  // "a boomerang saw blade": the saw blade is the thing; "boomerang" says how it flies (it comes back).
  t = t.replace(/\bboomerang\s+(?!(?:that|which|and|with|who|gun|guns|launcher|cannon|blaster|pistol|rifle|shotgun|bow|shooter)\b)([a-z]+(?:\s+blades?)?)\b/gi, (_m, thing: string) => {
    notes.push({ words: ['boomerang'], note: 'read as comes back', kind: 'read' });
    return `${thing} that comes back `;
  });
  // "7 barrels" with no gun named: a gun with 7 barrels (not a launcher of wooden barrels).
  if (!GUN_NAMED_RE.test(t) && !SHOOTS_SOMETHING.test(t)) t = t.replace(/^\s*((?:a|an|the)\s+)?((?:\d+|two|three|four|five|six|seven|eight|nine|ten|twenty)\s+barrels?)\s*$/i, (_m, _a, b: string) => `pistol with ${b}`);

  // Similes.
  t = t.replace(SIMILE_RE, (m, verb: string, like: string) => {
    if (KEEP_LIKENESS.test(like)) return m;
    const plain = similePlain(verb, m);
    const likeWords = wordsOf(m).slice(/^(sound|roar|scream)/.test(verb) && !plain ? 0 : 1).filter((w) => !['a', 'an', 'the', 'some', 'like', 'as', 'just', 'hard', 'fast', 'much'].includes(w));
    notes.push({ words: likeWords, note: `flavour only: "like a ${like}"${plain ? ` · read as ${plain}` : ''}`, kind: 'flavour' });
    // A sound ("sounds like a duck", "roars like a lion") is only a sound: nothing of it is left to read.
    return plain ? ` ${plain} ` : /^(sound|roar|scream)/.test(verb) ? ' ' : ` ${verb} `;
  });

  // "a gun that whispers": a quiet gun.
  t = t.replace(WHISPER_RE, (m) => {
    notes.push({ words: wordsOf(m).filter((w) => !['that', 'which', 'it'].includes(w)), note: 'read as silenced', kind: 'read' });
    return ' silent ';
  });

  // "double barrel pistol": a pistol with two barrels (a "double barrel" alone, or a shotgun, is the double shotgun).
  t = t.replace(DOUBLE_OTHER, (m, noun: string) => {
    notes.push({ words: wordsOf(m).filter((w) => w !== noun.toLowerCase()), note: 'read as 2 barrels', kind: 'read' });
    return `2 barrel ${noun}`;
  });
  // "5 barreled sniper", "4-barrel shotgun": the same count.
  t = t.replace(/\b(\d|one|two|three|four|five|six|seven|eight)[\s-]+barrel(?:l?ed|s)?\b/gi, (_m, n: string) => `${n} barrel`);

  // A count of barrels is one idea ("3 more barrels": one row, one price), not a number and a noun.
  for (const m of t.matchAll(BARRELS_RE)) {
    const n = NUMBER_WORD[m[1]!.toLowerCase()] ?? Number(m[1]);
    const more = /more|extra|additional|another/i.test(m[0]);
    notes.push({ words: wordsOf(m[0]), note: `${more ? `+${n}` : n} barrel${n === 1 && !more ? "" : "s"}`, kind: "read" });
  }

  // Moods ("an angry thundercloud", "a sad gun"): a feeling is flavour, never a mechanic.
  t = t.replace(MOOD_RE, (m) => {
    const w = m.toLowerCase();
    notes.push({ words: [w], note: `flavour only: "${w}"`, kind: 'flavour' });
    return ' ';
  });

  // "a pet goldfish launcher": a launcher of a creature fires the creature; "pet" is how it feels about it. A
  // companion is made only when it is asked to follow or help ("that follows me", "with a pet cat").
  if (!PET_ASKED.test(t)) {
    t = t.replace(PET_LAUNCHER, (_m, pet: string, rest: string) => {
      notes.push({ words: [pet.toLowerCase()], note: `flavour only: "${pet.toLowerCase()}"`, kind: 'flavour' });
      return ` ${rest}`;
    });
  }

  // Sounds.
  t = t.replace(SOUND_RE, (m) => {
    const ws = wordsOf(m);
    if (PLAYS_ALONE.test(m.trim())) return m;
    const sound = ws.find((w) => new RegExp(`^${SOUND_VERB}$`).test(w)) ?? ws[0]!;
    const song = ws.filter((w) => w !== sound && !['that', 'which', 'who', 'and', 'it', 'also', 'a', 'an', 'the', 'some', 'when', 'while', 'as', 'whenever', 'i'].includes(w));
    notes.push({ words: [sound, ...song], note: `flavour only: ${sound}${song.length ? ` ${song.join(' ')}` : ''}`, kind: 'flavour' });
    return ' ';
  });

  t = t.replace(/\s{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
  if (notes.length === 0) return { text: text0, notes };
  // Nothing left: the gun is a plain one (the notes still say what was typed).
  if (!/[\p{L}\p{N}]/u.test(t)) t = 'gun';
  return { text: t, notes };
}
