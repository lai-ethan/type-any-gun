// Sentence → roles: the delivery word (a verb or a weapon head), the payload noun
// phrases with their modifiers, a body part, counts, "made of" donors, and the clauses
// that name explicit mechanics ("…that explode when I dash"), handed back as leftovers
// for the existing matcher. Pure and deterministic.

import { lookup, type Entry, type Pos } from './knowledge';
import { infer, type InferOptions, type Reading } from './infer';
import type { BodyPart } from './ontology';

/** Verbs that, followed by "me", only ask for the weapon. */
const ASKING = new Set(['give', 'gimme', 'make', 'build', 'get', 'craft']);
/** Words after which a noun is something the payload wears or carries, not a payload of its own. */
const WEARING = new Set(['wearing', 'holding', 'carrying', 'riding', 'wielding']);

export interface NounPhrase {
  /** The thing: the last noun of the phrase. */
  noun: Reading;
  /** Earlier nouns in the phrase ("shark" in "shark sword"), and "made of"/"with" donors. */
  donors: Reading[];
  /** Adjectives and modifiers, in order. */
  mods: Reading[];
  count?: number;
  /** Words kept only for the name (unknown words beside a known noun: "mario bros shell"). */
  nameWords: string[];
  /** The player said "my" ("my farts"). */
  mine: boolean;
}

export interface Parsed {
  tokens: string[];
  /** Verbs in order (the first is the delivery verb). */
  verbs: Reading[];
  /** Weapon heads ("launcher", "zooka"), in order; also heads found inside made-up words. */
  heads: { word: string; entry: Entry }[];
  payloads: NounPhrase[];
  body?: { part: BodyPart; word: string };
  /** Modifiers that belong to no noun ("my farts are DEADLY", "… but SPICY"). */
  looseMods: Reading[];
  /** Noun donors from a "but …" clause or "made of …" with no noun of its own. */
  looseDonors: Reading[];
  leftovers: string[];
  /** The typed words, unknown ones included, for naming. */
  typed: string[];
}

const STOP = new Set(['a', 'an', 'the', 'my', 'your', 'his', 'her', 'their', 'our', 'its', 'it', 'is', 'are', 'be', 'am', 'was',
  'were', 'that', 'which', 'who', 'of', 'at', 'to', 'them', 'him', 'they', 'enemies', 'enemy', 'people', 'everyone', 'everybody',
  'everything', 'bad', 'guys', 'baddies', 'foes', 'i', 'me', 'you', 'with', 'very', 'really', 'so', 'just', 'like', 'kind',
  'sort', 'some', 'thing', 'things', 'stuff', 'can', 'could', 'will', 'would', 'should', 'make', 'makes', 'made', 'out', 'from',
  'into', 'onto', 'on', 'in', 'by', 'for', 'as', 'all', 'this', 'these', 'those', 'what', 'and', 'or', 'plus', 'then', 'but',
  'also', 'too', 'lets', 'let', 'using', 'use', 'uses', 'via', 'has', 'have', 'having', 'there', 'here', 'up', 'down',
  'around', 'over', 'not', 'no', 'do', 'does', 'any', 'way', 'basically', 'literally', 'actually', 'lol', 'lmao', 'pls',
  'please', 'want', 'wanna', 'gonna', 'kinda', 'sorta', 'type', 'one', 'ones', 'mine', 'own', 'full', 'filled', 'loaded',
]);

/** Things that are also body verbs, read as the thing when they stand alone (see bodyVerb below). */
const THING_FIRST = new Set(['sock', 'socks', 'scarf', 'scarves', 'rake', 'vacuum', 'watch', 'gong', 'cuff', 'wolf', 'wolves', 'hawk', 'hawks', 'squash']);
/** Words after which a word reads as a verb ("I bite", "that shoots", "to throw"). */
const VERB_LEAD = new Set(['i', 'to', 'that', 'which', 'who', 'it', 'can', 'will', 'and', 'then', 'me', 'you', 'they', 'lets',
  'let', 'just', 'gun', 'weapon', 'thing', 'shooter', 'launcher', 'cannon', 'blaster', 'and', 'or']);

/** A clause holding one of these is an explicit mechanic: handed back to the matcher. */
const CONDITION = new Set(['when', 'whenever', 'if', 'while', 'after', 'before', 'once', 'until', 'every', 'each', 'everytime']);
const MECHANIC = new Set(['explode', 'explodes', 'exploding', 'explosive', 'home', 'homes', 'homing', 'split', 'splits',
  'splitting', 'ricochet', 'ricochets', 'pierce', 'pierces', 'piercing', 'teleport', 'teleports', 'orbit', 'orbits',
  'orbiting', 'reload', 'reloads', 'crits', 'dash', 'dashes', 'jump', 'jumps', 'kill', 'kills', 'faster', 'stronger', 'bounce', 'bounces', 'bouncing',
  'spawn', 'spawns', 'heals', 'shield', 'shields', 'lifesteal', 'seeks', 'seeking', 'boomerang', 'returns', 'freezes',
  'burns', 'shocks', 'stuns', 'slows', 'pulls', 'pushes', 'multiply', 'multiplies', 'duplicates', 'clones']);
const SHOOT_VERB = new Set(['shoots', 'shoot', 'fires', 'fire', 'throws', 'throw', 'launches', 'launch', 'spits', 'spit', 'lobs', 'sprays', 'flings', 'hurls', 'shooting', 'firing']);
const NOUNISH = new Set(['shield', 'shields', 'boomerang', 'home', 'orbit', 'dash', 'jump', 'spawn', 'split', 'clones', 'explosive', 'bounce']);
const HELPER = new Set(['will', 'can', 'also', 'to', 'then', 'should', 'does', 'always', 'sometimes']);
const SEPARATORS = new Set([',', 'and', 'or', '&', 'plus', 'then', '.']);
const NUMBERS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12,
  twenty: 20, hundred: 24, hundreds: 24, thousand: 24, thousands: 24, million: 24, millions: 24, lots: 8, many: 6,
  bunch: 5, handful: 5, few: 3, couple: 2, several: 4, infinite: 24, endless: 24, double: 2, triple: 3, pair: 2, both: 2,
};

/** Lower case, contractions opened, punctuation reduced to ',' tokens, hyphens split. */
export function tokenize(text: string): string[] {
  const t = text.toLowerCase().replace(/[’‘`]/g, "'")
    .replace(/\b(i|you|they|we)'m\b/g, '$1 am').replace(/\b(it|that|he|she)'s\b/g, '$1 is').replace(/'s\b/g, '')
    .replace(/n't\b/g, ' not').replace(/'(re|ve|ll|d)\b/g, ' $1').replace(/'/g, '')
    .replace(/[-_/]+/g, ' ').replace(/[.;:!?()[\]{}"]+/g, ' , ').replace(/,/g, ' , ').replace(/[^a-z0-9, &]+/g, ' ');
  return t.split(/\s+/).filter(Boolean);
}

interface Cand { len: number; words: string; byPos: Partial<Record<Pos, { entry: Entry; stem: string }>> }

/** Known readings of the phrase starting at `i`, longest first (up to 3 words). */
function candidates(tokens: readonly string[], i: number): Cand | undefined {
  for (let len = Math.min(3, tokens.length - i); len >= 1; len--) {
    const slice = tokens.slice(i, i + len);
    if (slice.some((w) => w === ',')) continue;
    const words = slice.join(' ');
    if (len === 1 && STOP.has(words)) return undefined;
    const byPos: Cand['byPos'] = {};
    let any = false;
    for (const pos of ['n', 'v', 'a', 'w'] as const) {
      const r = lookup(words, pos);
      if (r) { byPos[pos] = r; any = true; }
    }
    if (any) return { len, words, byPos };
  }
  return undefined;
}

const reading = (word: string, pos: Pos, r: { entry: Entry; stem: string }): Reading =>
  ({ word, how: r.stem === word ? 'known' : 'stem', via: [r.stem], pos, entry: r.entry, props: r.entry.props });

/** What the next token can be read as. */
function peek(tokens: readonly string[], i: number): { noun: boolean; adj: boolean; head: boolean; verb: boolean; end: boolean; word?: string } {
  let j = i;
  while (j < tokens.length && (tokens[j] === 'a' || tokens[j] === 'an' || tokens[j] === 'the')) j++;
  const w = tokens[j];
  if (w === undefined || w === ',' || SEPARATORS.has(w) || CONDITION.has(w)) return { noun: false, adj: false, head: false, verb: false, end: true, word: w };
  const c = candidates(tokens, j);
  if (!c) {
    if (STOP.has(w)) return { noun: false, adj: false, head: false, verb: false, end: false, word: w };
    const r = infer(w, { allowGuess: false });
    // An unknown word reads as a thing.
    return { noun: !r || r.pos === 'n' || Boolean(r.head), adj: r?.pos === 'a', head: Boolean(r?.head) || r?.pos === 'w', verb: r?.pos === 'v', end: false, word: w };
  }
  return { noun: Boolean(c.byPos.n), adj: Boolean(c.byPos.a), head: Boolean(c.byPos.w), verb: Boolean(c.byPos.v), end: false, word: w };
}

/** Melee weapon nouns that are also heads ("sword"): a noun before them themes the weapon, it is not swung. */
const isWeaponNoun = (c: Cand) => Boolean(c.byPos.n && c.byPos.w && ['swing', 'whip'].includes(c.byPos.w.entry.delivery ?? ''));

const MATERIAL_CHAINS = new Set(['substance', 'mineral', 'metal', 'gem', 'element thing', 'food', 'liquid', 'goo', 'gas', 'plant',
  'bodily thing', 'bodily gas', 'weather', 'rock', 'tree', 'fungus', 'celestial']);
/** True when a noun names stuff a thing can be made of (cheese, gold, slime), not a creature or an object. */
export function isMaterialNoun(r: Reading): boolean {
  const e = r.entry;
  if (!e || e.pos !== 'n') return r.props.material !== undefined && !r.props.traits.includes('alive');
  return MATERIAL_CHAINS.has(e.word) || e.chain.some((c) => MATERIAL_CHAINS.has(c));
}

/**
 * Parses `text`. `opts` is passed to infer for unknown words (model answers).
 */
export function parse(text: string, opts: InferOptions = {}): Parsed {
  const all = tokenize(text).slice(0, 60);
  const out: Parsed = { tokens: all, verbs: [], heads: [], payloads: [], looseMods: [], looseDonors: [], leftovers: [], typed: [] };

  // ── leftovers: clauses that name explicit mechanics ──
  // A clause (between commas and "but") with a condition word, or with a mechanic verb
  // after a relative word ("that explode"), is the matcher's from that relative word on.
  const keep: string[] = [];
  let seg: string[] = [];
  const REL = new Set(['that', 'which', 'who', 'it', 'they', 'and']);
  const flush = () => {
    let at = seg.findIndex((x) => CONDITION.has(x));
    // A word that is also a thing ("a wooden shield", "a boomerang") counts as a mechanic
    // only right after a relative or helper word ("that shields", "it can dash").
    // A mechanic word between a shoot verb and the thing shot describes the thing ("that shoots homing bees"): the
    // bees are still the payload.
    const describesShot = (k: number) => !REL.has(seg[k - 1]!) && !HELPER.has(seg[k - 1]!) && seg[k + 1] !== undefined
      && !REL.has(seg[k + 1]!) && !HELPER.has(seg[k + 1]!) && !MECHANIC.has(seg[k + 1]!) && !CONDITION.has(seg[k + 1]!)
      && seg.slice(Math.max(0, k - 3), k).some((y) => SHOOT_VERB.has(y));
    const mechAt = seg.findIndex((x, k) => MECHANIC.has(x) && seg.slice(0, k).some((y) => REL.has(y))
      && (!NOUNISH.has(x) || REL.has(seg[k - 1]!) || HELPER.has(seg[k - 1]!)) && !describesShot(k));
    if (mechAt >= 0 && (at < 0 || mechAt < at)) at = mechAt;
    if (at < 0) keep.push(...seg);
    else {
      let from = at;
      for (let k = at - 1; k >= 0; k--) if (REL.has(seg[k]!) && seg[k] !== 'it' && seg[k] !== 'they') { from = k; break; }
      keep.push(...seg.slice(0, from));
      out.leftovers.push(seg.slice(from).join(' '));
    }
    seg = [];
  };
  for (const w of all) {
    if (w === ',' || w === 'but') { flush(); keep.push(w); } else seg.push(w);
  }
  flush();

  // ── "but": what follows modifies the main thing ──
  const butAt = keep.indexOf('but');
  const main = butAt >= 0 ? keep.slice(0, butAt) : keep;
  const butClause = butAt >= 0 ? keep.slice(butAt + 1) : [];

  scan(main, out, opts, false);
  if (butClause.length) scan(butClause, out, opts, true);
  return out;
}

function scan(tokens: string[], out: Parsed, opts: InferOptions, butClause: boolean): void {
  let np: { nouns: Reading[]; mods: Reading[]; count?: number; mine: boolean; unknown: string[]; donorMode: boolean; withMode: boolean } = fresh();
  let mine = false;
  let donorMode = false;
  let withMode = false;
  let clauseStart = true;
  function fresh() { return { nouns: [] as Reading[], mods: [] as Reading[], count: undefined as number | undefined, mine: false, unknown: [] as string[], donorMode: false, withMode: false }; }

  const finish = (byHead = false) => {
    mine = false; donorMode = false; withMode = false;
    if (np.nouns.length === 0 && np.unknown.length > 0) {
      const last = np.unknown[np.unknown.length - 1]!;
      const r = infer(last, { ...opts, allowGuess: true, order: ['n', 'a'] })!;
      np.nouns.push(r);
      np.unknown = np.unknown.slice(0, -1);
    }
    if (np.nouns.length === 0) {
      out.looseMods.push(...np.mods);
      np = fresh();
      return;
    }
    const noun = np.nouns[np.nouns.length - 1]!;
    const donors = np.nouns.slice(0, -1);
    // Body parts: "with my mouth", "my fists", "headbutt" → the body, not a payload.
    const body = noun.entry?.body ?? noun.entry?.own.body;
    const bodyPartNoun = body && noun.entry && (noun.entry.chain.includes('body part') || noun.entry.word === 'body part');
    if (bodyPartNoun && !byHead && (np.withMode || np.mine || out.payloads.length > 0 || !out.body)) {
      if (!out.body) out.body = { part: body, word: noun.word };
      if (!np.withMode && !np.mine && out.payloads.length === 0 && out.verbs.length === 0 && out.heads.length === 0) {
        // A bare body part ("laser eyes", "a fist") is the whole weapon: no payload.
      }
      out.looseMods.push(...np.mods);
      np = fresh();
      return;
    }
    if (np.donorMode || butClause || np.withMode) {
      out.looseDonors.push(...np.nouns);
      out.looseMods.push(...np.mods);
      np = fresh();
      return;
    }
    out.payloads.push({ noun, donors, mods: np.mods, count: np.count, nameWords: np.unknown, mine: np.mine });
    np = fresh();
  };

  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i]!;
    const prev = tokens[i - 1];
    if (w === ',' || SEPARATORS.has(w)) {
      finish();
      clauseStart = w !== 'and' && w !== 'or' ? true : clauseStart;
      if (w === 'and' || w === 'then') clauseStart = true;
      continue;
    }
    // "give me …", "make me …": a request, not a gift.
    if (ASKING.has(w) && (tokens[i + 1] === 'me' || tokens[i + 1] === 'us')) { i++; continue; }
    if (w === 'my' || w === 'our') { mine = true; np.mine = true; continue; }
    if ((w === 'made' || w === 'out' || w === 'built') && (tokens[i + 1] === 'of' || tokens[i + 1] === 'from')) {
      finish(); donorMode = true; np.donorMode = true; i++; continue;
    }
    // What it has on it or in its hands only dresses it up: "cats wearing hats" throws cats.
    if (w === 'with' || w === 'using' || WEARING.has(w)) { finish(); withMode = true; np.withMode = true; continue; }
    if (w === 'at' || w === 'on' || w === 'into') {
      // "throw cats at them": what follows is the target, unless it is a thing ("on fire").
      const nx = tokens[i + 1];
      if (nx === 'them' || nx === 'enemies' || nx === 'people' || nx === 'everyone' || nx === 'him' || nx === 'her' || nx === 'the' || nx === 'my') {
        finish();
        let j = i + 1;
        while (j < tokens.length && tokens[j] !== ',' && !SEPARATORS.has(tokens[j]!) && tokens[j] !== 'with') j++;
        i = j - 1;
        continue;
      }
      if (w === 'on' && nx && !STOP.has(nx)) { finish(); np.donorMode = true; continue; }
      continue;
    }
    if (/^\d+$/.test(w)) { np.count = Math.max(1, Math.min(24, Number(w))); continue; }
    if (NUMBERS[w] !== undefined && !(w === 'double' && lookup(w, 'a'))) { np.count = NUMBERS[w]; continue; }
    const c = candidates(tokens, i);
    if (!c) {
      if (STOP.has(w)) { if (VERB_LEAD.has(w)) clauseStart = true; continue; }
      out.typed.push(w);
      const nxu = peek(tokens, i + 1);
      const r = infer(w, { ...opts, allowGuess: false });
      if (r?.head) {
        out.heads.push({ word: w, entry: r.head });
        np.nouns.push({ ...r, head: undefined });
        finish(true);
      } else if (r && r.pos === 'v') {
        // A misspelt verb only where a verb can stand; before a weapon word it is the thing ("zarp launcher").
        if ((clauseStart || (prev !== undefined && VERB_LEAD.has(prev))) && !nxu.head && !nxu.noun) { finish(); out.verbs.push(r); }
        else np.unknown.push(w);
      } else if (r && r.pos === 'a' && !nxu.head) np.mods.push(r);
      else if (r && r.pos === 'w') { out.heads.push({ word: w, entry: r.entry! }); }
      else if (r && r.pos === 'n') np.nouns.push(r);
      else np.unknown.push(w);
      clauseStart = false;
      continue;
    }
    out.typed.push(...c.words.split(' '));
    const nx = peek(tokens, i + c.len);
    const { byPos } = c;
    let pos: Pos;
    const verbSpot = clauseStart || (prev !== undefined && VERB_LEAD.has(prev));
    // A thing that is also a body verb ("sock" = punch, "wolf" = gobble) is the thing when it stands alone.
    const bodyVerb = Boolean(byPos.v && (byPos.v.entry.body || byPos.v.entry.implies)) && !THING_FIRST.has(c.words);
    const exact = (q: Pos) => byPos[q]?.stem === c.words;
    // A describing word right before a thing is a modifier: "bouncy poop", "cursed bananas", "flaming poop".
    const modifierSpot = (nx.noun || nx.adj) && !nx.head;
    const participle = /(ing|ed|y)$/.test(c.words) && !exact('v');
    // A noun followed by "made of", "that" … is the thing, never a verb ("hammer made of ice").
    const nounNext = Boolean(byPos.n) && ['made', 'that', 'which', 'built', 'from', 'but', 'of'].includes(nx.word ?? '');
    if (byPos.a && modifierSpot && (exact('a') || !byPos.n || !exact('n')) && !(byPos.n && /(s|es)$/.test(c.words) && !nx.noun)) pos = 'a';
    else if (byPos.v && participle && modifierSpot && !byPos.n) pos = 'a';
    else if (byPos.v && verbSpot && !nx.head && !nounNext && !(byPos.n && nx.end && !bodyVerb)
      && !(byPos.n && nx.verb && !nx.noun)
      && !(byPos.n && (prev === 'a' || prev === 'an' || prev === 'the' || prev === 'my'))) pos = 'v';
    else if (byPos.w && !isWeaponNoun(c) && !(byPos.n && nx.head)
      && (np.nouns.length > 0 || np.unknown.length > 0 || out.payloads.length > 0 || !byPos.n)) pos = 'w';
    else if (byPos.w && isWeaponNoun(c)) pos = 'n';
    else if (byPos.a && byPos.n && exact('a') && !exact('n') && !/(s|es)$/.test(c.words)) pos = 'a';
    else if (byPos.a && (nx.noun || nx.adj || (nx.head && !byPos.n)) && !(byPos.n && nx.head && np.nouns.length === 0)) pos = 'a';
    else if (byPos.n) pos = 'n';
    else if (byPos.w) pos = 'w';
    else if (byPos.a) pos = 'a';
    else pos = 'v';
    // A verb form used as a modifier ("flaming", "haunted") reads through its verb.
    const r = pos === 'a' && !byPos.a ? reading(c.words, 'v', byPos.v!) : reading(c.words, pos, byPos[pos]!);
    if (pos === 'v') { finish(); out.verbs.push(r); }
    else if (pos === 'w') {
      out.heads.push({ word: c.words, entry: r.entry! });
      // A head ends the phrase: "poop launcher" (and "fist launcher" fires the fist).
      finish(true);
    } else if (pos === 'a') np.mods.push(r);
    else {
      // A new noun after an adjective-less complete phrase in a list stays in this phrase ("shark sword").
      np.nouns.push(r);
    }
    if (mine) np.mine = true;
    if (donorMode) np.donorMode = true;
    if (withMode) np.withMode = true;
    clauseStart = false;
    i += c.len - 1;
  }
  finish();
}
