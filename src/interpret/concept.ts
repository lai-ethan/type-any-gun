// The concept merge: the lexicon matcher reads the mechanic words ("homing", "explodes when I
// reload", "shotgun"), the concept engine (concepts/) reads what the other words MEAN ("poop",
// "mario bros shell", "bite with my mouth"), and this file puts the two readings together.
//
// Precedence (explicit beats inferred):
// - A word the concept OWNS is taken out of the text before the matcher reads it again: the
//   payload nouns (and the nouns beside them), flavour words ("mario bros": kept for the name,
//   never a guessed mechanic), the body part, and describing words the matcher did not read.
//   Words the matcher read as parts ("freezing", "homing", "when I reload") stay the matcher's.
// - With a weapon noun the matcher knows (shotgun, minigun, launcher ...), the matcher's gun
//   stays: the concept adds only what its payload does (its rules, flights, model, trail and
//   impact). A body part or a melee verb ("bite with my mouth") leads even then.
// - With no weapon noun, the concept's gun is the base and the matcher's reading of the rest
//   of the text is applied on top of it as an edit, so explicit parts are added last and the
//   rule cap drops the concept's rules first.
// - Edits ("make it sticky", "now it's a cat") are read the same way, on the previous gun.
// Loaded lazily by matcher.ts (its word data is its own chunk).

import { LIMITS, STARTER, normalize, type Flight, type Recipe, type Rule } from '../recipe/schema';
import { lookup } from './concepts/knowledge';
import { seededColours, seededModel } from './seeded';
import { encodeModel } from '../recipe/model';
import { applyEdit } from '../recipe/edit';
import { describe } from '../recipe/describe';
import { toRecipe, understand, type Understanding } from './concepts';
import { setExternalKnown } from './concepts/infer';
import { NAMER_WORDS, singular } from './name';
import { LEXICON, THEME_GLYPHS } from './lexicon';
import { REWRITES, isGlyphNoun, isThingWord, isPartNoun, isStructureWord, isWeaponWord, knowsWord, tokenize, withoutRename, type MatchDetail, type MatchOptions } from './matcher';
import { inWordList, loadWords } from './words';
import { signatureIn, signatureModel } from './signatures';
import { natureOf, untouched, withIntrinsic, withNature, type Nature } from './nature';
import type { Props } from './concepts/ontology';
import { traceToWords, unitOf, wordsOf } from './trace';
import { thingAllows, withoutNotAsk } from './allow';

type MatchFn = (text: string, opts: MatchOptions) => Promise<MatchDetail>;

/** Below this the concept's reading is a guess: the matcher's stands alone. */
export const MIN_CONFIDENCE = 0.5;
/** A name made with flavour words ("Mario Bros Shell Launcher") is at most this long. */
const NAME_MAX = 28;
/** Generic ammo words: what any gun fires, not a thing with properties. */
const GENERIC = new Set(['bullet', 'shot', 'round', 'pellet', 'ammo', 'projectile', 'slug', 'cartridge', 'casing', 'thing', 'stuff', 'something',
  'it', 'one', 'kind', 'type']);
/** Words of lexicon entries the concept engine reads too (lexicon `concept`), by how. */
const LEXICON_CONCEPT = new Map(LEXICON.filter((e) => e.concept).flatMap((e) => e.phrases.map((p) => [p, e.concept!] as const)));
/** True when `w` (or its singular) is a word of a lexicon entry marked `mode`. */
const conceptEntry = (w: string, mode: 'replace' | 'merge') => LEXICON_CONCEPT.get(w) === mode || LEXICON_CONCEPT.get(singular(w)) === mode;

/** Behaviour sources that are the payload's own (not the delivery's). */
const PAYLOAD_FROM = /^(surface|trait|element|material|mass|size|shape|chain|body):/;
/** A thing the matcher read too adds one rule, and only while the gun has fewer than this many. */
const SHARED_RULES = 4;
/** At most this many read notes after the merge. */
const MAX_NOTES = 8;

const BREAK = '|';
const norm = (w: string) => w.toLowerCase().replace(/['’`]/g, '');
const splitWords = (w: string) => norm(w).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

interface Owned {
  /** Tokens the matcher should not read again. */
  tokens: Set<string>;
  /** The concept has a payload or a body attack of its own (not one the matcher's words already name). */
  any: boolean;
  /** The main payload (the thing the gun is about) is the concept's. */
  main: boolean;
  /** The body part is the concept's ("with my mouth"). */
  body: boolean;
  /** The main payload is a thing the matcher heard too ("swords"): the matcher's gun stays, the concept adds to it. */
  shared: boolean;
}

/** Concept readings trusted to replace the matcher's: known words, stems and close forms; not typos or guesses. */
const TRUSTED = new Set(['known', 'stem', 'stretched', 'doubled', 'suffix', 'compound', 'prefix', 'model']);

/**
 * A word the concept may read instead of the matcher: one the matcher does not know, a thing it only
 * draws as an emoji, or a gun-part noun ("shell") that is not a part of a named weapon ("shotgun shells").
 */
function conceptWord(w: string, toks: string[], guessed: Set<string>, heardAll: Set<string>): boolean {
  if (isPartNoun(w)) {
    const at = toks.indexOf(w);
    const before = at > 0 ? toks[at - 1]! : '';
    return at >= 0 && !isWeaponWord(before) && !['like', 'as', 'of'].includes(before);
  }
  if (isStructureWord(w) || isStructureWord(singular(w))) return false;
  // Known to the matcher only as a word it guessed at, an emoji it draws, or a concept entry's word.
  return !knowsWord(w) || isGlyphNoun(w) || guessed.has(w) || heardAll.has(w);
}

/** The words the concept owns in this text (see the header). */
function ownedWords(u: Understanding, d: MatchDetail, text: string): Owned {
  const toks = tokenize(text);
  const heard = new Set((d.heard?.words ?? []).map(norm));
  // Words the matcher only guessed at ("fart → fire (guess)") and words of its concept entries (lexicon `concept`).
  const guessed = new Set(d.readNotes.map((n) => / → .*\(guess\)$/.test(n) ? n.split(' → ')[0]! : FLAVOUR_NOTE.exec(n)?.[1] ?? '').flatMap(splitWords));
  const conceptEntries = new Set(toks.filter((t) => !heard.has(t) && (conceptEntry(t, 'replace') || conceptEntry(t, 'merge'))));
  const ok = (w: string) => conceptWord(w, toks, guessed, conceptEntries);
  const archetype = new Set((d.heard?.archetype ?? []).map(norm));
  const tokens = new Set<string>();
  let any = false;
  let main = false;
  let shared = false;
  u.payloads.forEach((p, i) => {
    // Implied payloads ("flamethrower" → fire) are the weapon noun's; a describing word alone ("zesty pistol") is the
    // matcher's to read or guess (its guesses are noted, and the model is asked about them).
    if (p.source === 'implied' || p.source === 'mod') return;
    const noun = splitWords(p.words.noun);
    if (noun.length === 0) return;
    if (noun.some((w) => archetype.has(w) || isWeaponWord(w) || GENERIC.has(singular(w)))) return;
    // A word the matcher read as a part ("bombs", "venom", "freezing", "through walls") is its: explicit beats inferred.
    // A thing the matcher heard too ("rocks", "bees", "fireball") is read by both, like a 'merge' entry: the
    // matcher's gun and reading stay, the concept adds what the thing itself does and looks like.
    const heardThing = (w: string) => heard.has(w) && (isThingWord(w) || isThingWord(singular(w))) && !isWeaponWord(w) && !isWeaponWord(singular(w))
      && !isPartNoun(w) && !isStructureWord(w) && !isStructureWord(singular(w));
    // A thing of several words the knowledge base knows whole ("giant squid", "fire extinguisher") is the concept's,
    // even where the matcher read one of its words as a part ("giant" → size, "fire" → burn).
    const whole = noun.length > 1 && (p.how === 'known' || p.how === 'stem') && noun.some((w) => !knowsWord(w) || guessed.has(w));
    if (!whole && noun.some((w) => heardThing(w) ? false : (heard.has(w) && !conceptEntry(w, 'merge')) || !ok(w))) return;
    // "refuses to look": a word before "to" is a verb, whatever the dictionary says.
    if (noun.some((w) => toks[toks.indexOf(w) + 1] === 'to')) return;
    // A word the concept engine only guessed at or took for a typo is the matcher's to guess (noted as a guess).
    if (!TRUSTED.has(p.how)) return;
    // Something with no shape and no stuff ("regret", "deadlines") is the matcher's theme to read.
    if (!p.props.shape && !p.props.material) return;
    any = true;
    if (i === 0) { main = true; shared = noun.some(heardThing); }
    // A 'merge' thing ("cat", "banana") stays in the matcher's text too: its lexicon reading still applies.
    for (const w of noun) if (!conceptEntry(w, 'merge') && !heardThing(w)) tokens.add(w);
    for (const donor of p.words.donors) for (const w of splitWords(donor)) if (!archetype.has(w) && !isWeaponWord(w) && !heard.has(w)) tokens.add(w);
    for (const mod of p.words.mods) for (const w of splitWords(mod)) if (!heard.has(w) && !knowsWord(w)) tokens.add(w);
  });
  // Flavour words go with a payload the concept reads alone (a thing the matcher read too leaves the text as it is).
  if (any && tokens.size > 0) for (const f of flavourOf(u)) for (const w of splitWords(f)) tokens.add(w);
  const bodyWords = u.words.body ? splitWords(u.words.body) : [];
  const body = Boolean(u.body) && bodyWords.length > 0 && bodyWords.every((w) => !heard.has(w) && ok(w) && !isWeaponWord(w));
  if (body) { any = true; for (const w of bodyWords) tokens.add(w); }
  return { tokens, any, main, body, shared };
}

/** The concept leads (its delivery is the gun) rather than only adding its payload. */
/**
 * An attack made with the body and nothing thrown ("kick them", "headbutt", "shout at them"): the
 * matcher has no body to hold, the concept does.
 */
function bodyAttack(u: Understanding, d: MatchDetail): boolean {
  return !d.archetypeFound && u.deliveryFrom === 'verb' && BODY_ATTACKS.has(u.delivery ?? '')
    && !!u.body && !!u.words.delivery && u.payloads.every((p) => p.source === 'implied') && u.confidence >= 0.9;
}
/** Attacks the body makes; "shoot" only with what the verb itself brings up ("spit"). */
const BODY_ATTACKS = new Set(['kick', 'punch', 'bite', 'slam', 'shout', 'shoot']);
/** What the matcher may read into an attack verb without owning it (besides the attack's own effects): a mood it carries. */
const BODY_MOODS = new Set(['fear']);

function leads(u: Understanding, d: MatchDetail, owned: Owned, body: boolean): boolean {
  if (owned.body || body) return true;
  if (d.archetypeFound || !owned.main || owned.shared) return false;
  // A delivery word the matcher read ("spray", "thunderstorm") stays the matcher's.
  const heard = new Set((d.heard?.words ?? []).map(norm));
  return !u.words.delivery || !splitWords(u.words.delivery).some((w) => heard.has(w));
}

/** A plain gun: no rule, straight flight, a single shot, no wave, no lunge. */
function plainGun(r: Recipe): boolean {
  return r.rules.length === 0 && r.projectile.flight.every((f) => f === 'straight') && r.emitter.kind === 'single'
    && r.projectile.shape !== 'wave' && !(r.emitter.lunge! > 0);
}

/** The text with the owned tokens (and, when the concept leads, its delivery word) taken out. */
function residual(text: string, drop: Set<string>): string {
  const out: string[] = [];
  for (const t of tokenize(text)) {
    if (t === BREAK) { if (out.length && out[out.length - 1] !== ',') out.push(','); continue; }
    if (!drop.has(t) && !drop.has(singular(t))) out.push(t);
  }
  return out.join(' ').replace(/\s+,/g, ',').replace(/^,|,$/g, '').trim();
}

/** True when nothing but filler is left for the matcher. */
const blank = (s: string) => !/[\p{L}\p{N}]/u.test(s.replace(/\b(a|an|the|of|my|with|that|which|it|its|and|gun|thing|look|looks|style|skin|vibe|theme|fires|shoots|shoot|launches|throws|lobs|spits)\b/g, ''));

/** The payload's model descriptor (recipe/model.ts), or undefined when nothing flies. */
function modelOf(u: Understanding): string | undefined {
  const m = u.look.model;
  const p = u.payloads[0]?.props;
  if (!m || !p) return undefined;
  const alive = m.eyes !== 'none' || p.traits.includes('alive');
  const material = p.material ?? (p.element === 'stink' || p.element === 'wind' ? 'gas' : p.element === 'fire' ? 'fire' : p.element === 'ice' ? 'ice'
    : p.element === 'water' ? 'liquid' : p.element === 'shock' || p.element === 'magic' ? 'energy' : undefined);
  return encodeModel({ shape: m.shape, material, surface: p.surface[0], alive, colours: m.colors });
}

/** Things whose headword is not how a player writes them. */
const THING_SPELLING: Readonly<Record<string, string>> = { 'yo yo': 'yo-yo', yoyo: 'yo-yo', hotdog: 'hot dog', cacti: 'cactus' };
/** What the shot is, as a plain noun (Projectile.thing): the main payload's known word. */
export function thingNoun(word: string | undefined): string | undefined {
  if (!word) return undefined;
  const w = word.toLowerCase().replace(/_/g, ' ').replace(/[^a-z -]/g, '').replace(/\s+/g, ' ').trim();
  const out = THING_SPELLING[w] ?? w;
  return /^[a-z][a-z -]{0,22}[a-z]$/.test(out) ? out : undefined;
}
function thingOf(u: Understanding): string | undefined {
  const p = u.payloads[0];
  return p && p.source !== 'implied' ? thingNoun(p.noun) : undefined;
}

/** The look hints the renderer reads (hold, trail, impact) and the model, onto `r`. */
function withLook(r: Recipe, u: Understanding, hold: boolean): Recipe {
  const model = modelOf(u);
  const thing = model ? thingOf(u) : undefined;
  // "piano dropped from the sky": what falls in each strike is the thing too.
  const rules = model ? r.rules.map((x) => (x.effect.kind === 'spawn' && x.effect.child?.projectile.flight.includes('airdrop')
    ? { ...x, effect: { ...x.effect, child: { ...x.effect.child, projectile: { ...x.effect.child.projectile, model, thing, glyph: '',
      shape: x.effect.child.projectile.shape === 'glyph' ? 'sphere' : x.effect.child.projectile.shape } } } }
    : x)) : r.rules;
  return normalize({
    ...r,
    rules,
    projectile: { ...r.projectile, ...(model ? { model, thing } : {}) },
    look: { ...r.look, ...(hold ? { hold: u.hold } : {}), trail: u.feel.trail, impact: u.feel.impact },
  });
}

/** The concept's rules and flights that come from its payload (not from how it is delivered). */
function payloadParts(u: Understanding): { rules: Rule[]; flights: Flight[] } {
  const keys = new Set(u.behaviours.filter((b) => b.part.startsWith('rule:') && PAYLOAD_FROM.test(b.from)).map((b) => b.part.slice(5)));
  const rules = u.parts.rules.filter((r) => keys.has(`${r.trigger}:${r.effect.kind}`)).map((r) => ({ ...r, of: 'thing' as const }));
  const flights = u.behaviours.filter((b) => b.part.startsWith('flight:') && PAYLOAD_FROM.test(b.from)).map((b) => b.part.slice(7) as Flight);
  return { rules, flights };
}

/** `extra` rules after `r`'s own, while there is room; the same trigger and effect are not added twice. */
function addRules(r: Recipe, extra: Rule[], upTo: number = LIMITS.maxRules): Rule[] {
  const out = [...r.rules];
  const seen = new Set(out.map((x) => `${x.trigger}/${x.effect.kind}`));
  const cap = Math.min(LIMITS.maxRules, Math.max(upTo, r.rules.length));
  for (const x of extra) {
    if (out.length >= cap) break;
    const k = `${x.trigger}/${x.effect.kind}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(structuredClone(x));
  }
  return out;
}

/** The concept's payload added to a gun the matcher built (a weapon noun's, or the previous gun in an edit). */
/**
 * The matcher's recipe plus the concept's payload parts, its rules only while the recipe has fewer than
 * `upTo` (a thing the matcher read too adds one at most, and none of its flights: the matcher's reading of how
 * it flies stands, and later edits must not push typed rules out).
 */
function overlay(r: Recipe, u: Understanding, hold: boolean, upTo: number = LIMITS.maxRules, fly = true): Recipe {
  const { rules, flights } = payloadParts(u);
  const flight = new Set<Flight>(r.projectile.flight);
  if (fly && r.emitter.kind !== 'beam' && r.emitter.kind !== 'melee') {
    for (const f of flights) flight.add(f);
    if (flight.has('sliding')) flight.delete('bouncing');
    if (flight.size > 1) flight.delete('straight');
  }
  const out = normalize({ ...r, rules: addRules(r, rules, upTo), projectile: { ...r.projectile, flight: [...flight] } });
  return withLook(out, u, hold);
}

/** Materials a hose pours. */
const POURED = new Set(['liquid', 'goo', 'food']);
/**
 * A hose (or a stream of something wet) the matcher read as a ray ("hose", "stream" are its beam words): the
 * concept's reading, a stream that arcs and splashes, is what was meant. A stream of lasers stays a beam.
 */
function pours(u: Understanding, r: Recipe): boolean {
  if (u.delivery !== 'stream' || u.hold !== 'hose' || r.emitter.kind !== 'beam') return false;
  const material = u.payloads[u.payloads.length - 1]?.props.material;
  return splitWords(u.words.delivery ?? '').includes('hose') || (material !== undefined && POURED.has(material));
}

/** `r` pouring the concept's stream: its emitter and how its drops fly, held as a hose, named one. */
function asStream(r: Recipe, u: Understanding): Recipe {
  const c = toRecipe(u);
  return normalize({
    ...r,
    emitter: { ...c.emitter },
    projectile: { ...r.projectile, speed: c.projectile.speed, gravity: c.projectile.gravity, lifeS: c.projectile.lifeS },
    look: { ...r.look, hold: u.hold, name: r.look.name.replace(/\b(Ray|Beam|Laser)\b/, 'Hose') },
  });
}

/** Flavour words (kept for the name only), less words the matcher reads ("now", "really"). */
const flavourOf = (u: Understanding) => u.words.flavour.filter((w) => !knowsWord(w));

/** "Mario Bros" + "Shell Launcher" → "Mario Bros Shell Launcher", when it fits. */
function nameWith(u: Understanding): string {
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const flavour = flavourOf(u).map(cap).join(' ');
  // A verb read as its canonical attack ("knocking" → a kick) keeps the word as typed in the name: "Cat Knocking".
  let name = u.name;
  const typed = u.words.delivery;
  if (u.deliveryFrom === 'verb' && typed && !norm(name).includes(norm(typed))) {
    const ws = name.split(' ');
    ws[ws.length - 1] = cap(norm(typed));
    name = ws.join(' ');
  }
  const full = flavour ? `${flavour} ${name}` : name;
  return full.length <= NAME_MAX ? full : name;
}

const FLAVOUR_NOTE = /^'([^']+)' kept for flavour only$/;
/** Notes, once each, without flavour notes for words the matcher reads ("now"). */
const dedupe = (notes: string[]) => [...new Set(notes)].filter((n) => !knowsWord(FLAVOUR_NOTE.exec(n)?.[1] ?? '')).slice(0, MAX_NOTES);

/**
 * The merged reading of `text`: `plain` is the matcher's own; `match` runs the matcher again
 * (on the text without the concept's words). Returns `plain` when the concept adds nothing.
 */
export async function mergeConcept(text: string, opts: MatchOptions, plain: MatchDetail, match: MatchFn): Promise<MatchDetail> {
  setExternalKnown(knowsWord);
  await loadWords();
  if (!opts.previous) {
    const sig = await signed(text, opts, plain, match);
    if (sig) return sig;
  }
  const made = opts.previous ? [] : madeUpWords(withoutRename(text), plain);
  if (made.length > 0) return seeded(text, opts, plain, match, made);
  if (!opts.previous) {
    const spoken = spokenFor(text, plain);
    if (spoken) return spoken;
  }
  const out = await mergeInner(text, opts, plain, match);
  return opts.previous ? out : drawn(namedForThing(text, natured(text, out)));
}

/** Role nouns that say only that it is a gun: a thing with one still plays like the thing. */
const ROLE_ONLY = /^(?:guns?|blasters?|shooters?|weapons?)$/;

/** The bare thing a fresh text names (its knowledge-base properties), or undefined when words say how it is used. */
function bareThing(text: string, archetypeFound: boolean, r?: Recipe): { props: Props; words: string[] } | undefined {
  if (archetypeFound) return undefined;
  const cut = withoutRename(text);
  const u = understand(cut.replace(SKY, ' '));
  const p = u.payloads[0];
  if (!p || (p.source !== 'typed' && p.source !== 'donor') || !TRUSTED.has(p.how) || (!p.props.shape && !p.props.material)) return undefined;
  // A weapon noun beside the thing says how it is used ("spider shotgun"); the thing's own word is no weapon ("eagle").
  const own = new Set(splitWords(p.words.noun));
  if (tokenize(cut).some((t) => t !== BREAK && !own.has(t) && isWeaponWord(t) && !isPartNoun(t) && !ROLE_ONLY.test(t))) return undefined;
  // "fridge gun" is a fridge's gun: only a word that says how it is fired ("launcher", "spits") changes that.
  const roleHead = u.deliveryFrom === 'head' && splitWords(u.words.delivery ?? '').every((w) => ROLE_ONLY.test(w))
    && !['head', 'verb', 'body'].includes(understand(residual(cut, new Set(tokenize(cut).filter((t) => ROLE_ONLY.test(t))))).deliveryFrom);
  if ((u.deliveryFrom === 'head' && !roleHead) || u.deliveryFrom === 'verb' || u.deliveryFrom === 'body' || u.body) return undefined;
  if (splitWords(p.words.noun).some((w) => isStructureWord(w) || isPartNoun(w) || GENERIC.has(singular(w)))) return undefined;
  // A noun that is a mechanic's own words ("speed boost on kill"): the mechanic, not a thing fired.
  if (r && r.rules.some((x) => { const u = unitOf(x); return wordsOf(u)?.test(withoutNotAsk(p.words.noun)) && !thingAllows(u, p.words.noun); })) return undefined;
  return { props: p.props, words: splitWords(p.words.noun) };
}

/**
 * A fresh gun of a bare thing plays like the thing (nature.ts): its handling from what it is. Not when a weapon noun,
 * a firing word or a body part says how it is used. What it checks is the gun as the trace will leave it (what
 * nothing typed asked for goes), so a companion or a flight a reader stacked up does not keep the thing from its
 * nature. Typed numbers ("fast", "big magazine") are applied after this, on top of what the thing gives.
 */
function natured(text: string, d: MatchDetail): MatchDetail {
  const thing = bareThing(text, d.archetypeFound, d.recipe);
  if (!thing) return d;
  const n = untouched(traceToWords(d.recipe, withoutRename(text))) ? natureOf(thing.props) : undefined;
  if (!n) return d;
  const recipe = withNature(d.recipe, n);
  recipe.description = describe(recipe);
  return { ...d, recipe };
}

/**
 * The nature a fresh gun of a bare thing plays by (nature.ts), when `r` really has its handling (a typed number may
 * scale one of them), for its readback row to say; undefined otherwise.
 */
export function thingNature(text: string, r: Recipe, archetypeFound: boolean): { nature: Nature; words: string[] } | undefined {
  const thing = bareThing(text, archetypeFound, r);
  const n = thing ? natureOf(thing.props) : undefined;
  if (!thing || !n || r.emitter.kind !== 'single') return undefined;
  return r.emitter.rate === n.emitter.rate || r.emitter.magazine === n.emitter.magazine ? { nature: n, words: thing.words } : undefined;
}

/**
 * The thing's one obvious effect (nature.ts withIntrinsic), when the readers built none: read last on a fresh gun
 * (matcher.matchNamed, after the trace), so what it sees is what the gun really does.
 */
export function thingEffect(text: string, d: MatchDetail): MatchDetail {
  if (!bareThing(text, d.archetypeFound, d.recipe)) return d;
  const recipe = withIntrinsic(d.recipe, withoutRename(text));
  if (recipe === d.recipe) return d;
  recipe.description = describe(recipe);
  return { ...d, recipe };
}

/**
 * A thing the matcher already read as something other than the shot: "enemies drop hearts" (a pickup they
 * drop), "a pet dog that bites" (a companion). The thing is not the gun's shot, so the concept engine does
 * not draw it or give the shot its traits; the gun is the matcher's, named for the thing.
 */
function spokenFor(text: string, plain: MatchDetail): MatchDetail | undefined {
  const t = withoutRename(text).toLowerCase();
  // A companion the tidy pass already placed beside a weapon keeps its weapon's name.
  if (plain.recipe.look.companion && plain.recipe.look.hold !== 'whistle') return undefined;
  const pet = plain.recipe.rules.some((x) => x.effect.kind === 'summonPet') ? /\bpet\s+([a-z]+)/.exec(t) : null;
  const drop = plain.recipe.rules.some((x) => x.effect.kind === 'dropPickup') ? /\bdrops?\s+(?:a\s+|some\s+|extra\s+)?([a-z]+)/.exec(t) : null;
  const m = pet ?? drop;
  if (!m || NOT_A_THING.has(m[1]!)) return undefined;
  const thing = singular(m[1]!);
  const name = pet ? `Pet ${cap(thing)} Gun` : `${cap(thing)} Dropper`;
  // The companion's own way of hunting is not the gun's ("homing" only when typed).
  const flight = plain.recipe.projectile.flight.filter((f) => f !== 'homing' || /\b(?:hom|seek|track|corner)/.test(t));
  const recipe = normalize({ ...plain.recipe, projectile: { ...plain.recipe.projectile, flight: flight.length > 0 ? flight : ['straight'] },
    look: { ...plain.recipe.look, name } });
  recipe.description = describe(recipe);
  return { ...plain, recipe, defaultName: name };
}
const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);

/** A real word: one the matcher reads, or one the knowledge base knows (as itself or a stem). */
function realWord(w: string): boolean {
  return knowsWord(w) || (['n', 'a', 'v', 'w'] as const).some((p) => lookup(w, p) !== undefined);
}

/** Words nothing knows ("zorblax"): letters only, not a typo the matcher corrected, not a number. */
function madeUpWords(text: string, plain: MatchDetail): string[] {
  // Words the matcher corrected or read by a synonym or stem ("relaod → reload"): known after all.
  const fixed = new Set(plain.readNotes.map((n) => /^[\p{L}\p{N}]+ → [\p{L}\p{N} ]+$/u.test(n) && !/ → (?:a theme|what it fires|the \w+)$/.test(n) ? n.split(' → ')[0]! : '').filter(Boolean));
  // Words the matcher read inside one of its phrases ("goes brrr") are known too.
  const heard = new Set(plain.heard?.words ?? []);
  // The matcher's own rewrites first ("goes brrr" is rapid fire).
  const said = REWRITES.reduce((x, [re, to]) => x.replace(re, to), text);
  return [...new Set(tokenize(said).filter((t) => t !== BREAK && /^[a-z]{3,}$/.test(t) && !fixed.has(t) && !heard.has(t) && !realWord(t) && !realWord(singular(t))
    && !understandsAsPart(t) && !KNOWN_NAMES.has(t) && !COMMON.has(t) && !inWordList(t) && !inWordList(singular(t)) && !englishShaped(t)))];
}
/** Everyday words the matcher only reads inside its phrases ("the last shot", "die near me"). */
const COMMON = new Set(('about above across after again against ago all almost alone along already also although always among another any anyone '
  + 'anything anywhere around away back because been before behind being below beneath beside besides between beyond both but can cannot '
  + 'could did does doing done down during each either else enough even ever every everyone everything except far few first for from '
  + 'further had has have having her here hers herself him himself his how however into its itself just last later least less let lets '
  + 'like little lot lots many maybe mine more most much must myself near nearby nearly neither never next nobody none nor not nothing now '
  + 'off often once one only onto other others our ours out over own per perhaps please quite rather really same several she should since '
  + 'some somebody someone something sometimes somewhere soon still such than that the their theirs them themselves then there these they '
  + 'thing things this those though through thru till too toward towards under unless until upon very was were what whatever when '
  + 'whenever where wherever whether which while who whoever whole whom whose why will with within without would yet you your yours '
  + 'yourself yourselves time times way ways kind sort stuff whatnot gonna wanna gotta kinda sorta dude bro bruh yeah yep nope okay '
  + 'cool awesome epic sick dope lit insane crazy wild super mega ultra hyper basically literally actually totally seriously honestly').split(' '));
/** Built from a real word ("unread", "reloader", "blasty"): English, not made up. */
function englishShaped(w: string): boolean {
  const known = (x: string): boolean => x.length >= 3 && (realWord(x) || COMMON.has(x) || inWordList(x));
  for (const pre of ['un', 're', 'dis', 'non', 'over', 'under', 'out', 'pre', 'mis', 'anti', 'super', 'mega', 'ultra']) {
    if (w.startsWith(pre) && known(w.slice(pre.length))) return true;
  }
  for (const suf of ['ed', 'd', 'ing', 'ly', 'ness', 'er', 'ers', 'est', 'y', 'ish', 'ful', 'less', 'able', 'ible', 'ment', 'ments', 'tion', 'ous', 'ies', 's', 'es']) {
    if (w.endsWith(suf) && w.length > suf.length + 2) {
      const stem = w.slice(0, -suf.length);
      if (known(stem) || known(`${stem}e`) || known(stem.replace(/(.)\1$/, '$1')) || (suf === 'ies' && known(`${stem}y`))) return true;
    }
  }
  return false;
}
/** Names everyone knows (games, films, characters): flavour for the name, never a made-up word to seed from. */
const KNOWN_NAMES = new Set(['mario', 'luigi', 'wario', 'bowser', 'yoshi', 'peach', 'toad', 'zelda', 'sonic', 'tails', 'knuckles', 'pikachu',
  'pokemon', 'kirby', 'samus', 'metroid', 'megaman', 'pacman', 'tetris', 'minecraft', 'creeper', 'fortnite', 'halo', 'doom', 'quake',
  'kratos', 'mjolnir', 'gandalf', 'sauron', 'voldemort', 'hogwarts', 'batman', 'superman', 'spiderman', 'ironman', 'hulk', 'thanos',
  'yoda', 'vader', 'jedi', 'sith', 'ghostbusters', 'goku', 'naruto', 'shrek', 'godzilla', 'rambo', 'terminator', 'xenomorph', 'gundam',
  'minion', 'minions', 'bros', 'nintendo', 'roblox', 'valorant', 'overwatch', 'borderlands', 'skyrim', 'elden', 'zombies']);
/** A made-up word built from known parts ("fartzooka", "snotrocket") is the concept engine's reading, not a seed. */
function understandsAsPart(w: string): boolean {
  const p = understand(w).payloads[0];
  if (p === undefined || p.how === 'guess' || p.how === 'typo') return false;
  // A part that says nothing about the thing ("bonk" in "bonkinator") seeds it all the same.
  return Boolean(p.props.material || p.props.element || p.props.traits.length > 0 || p.props.surface.length > 0);
}

/**
 * A made-up word (the owner: it never replaces the gun or its name and never adds an effect): the rest of the
 * text is read as usual (a plain gun when nothing is left) and the first made-up word only tints it, from the
 * word's hash, unless a colour was typed. Every made-up word is said on its row ("XYZZY · MADE-UP · COLOUR ONLY").
 */
async function seeded(text: string, opts: MatchOptions, plain: MatchDetail, match: MatchFn, made: readonly string[]): Promise<MatchDetail> {
  const word = made[0]!;
  const restText = residual(text, new Set(made));
  const base = blank(restText) ? null : await match(restText, { ...opts, guess: false });
  const r0 = base?.recipe ?? (await match('gun', { ...opts, guess: false })).recipe;
  const [primary, secondary] = seededColours(word);
  const tint = !(base?.colourWord ?? false);
  const recipe = normalize({ ...r0, look: { ...r0.look, ...(tint ? { primary, secondary } : {}) } });
  recipe.description = describe(recipe);
  const notes = made.map((w, i) => `'${w}' is made up: ${i === 0 && tint ? 'colour only' : 'not built'}`);
  return {
    ...(base ?? plain), recipe, archetypeFound: base?.archetypeFound ?? false, kindWord: base?.kindWord ?? false, themed: undefined, readParts: true,
    coverage: plain.coverage, colourWord: base?.colourWord ?? false, unreadWords: [], defaultName: recipe.look.name,
    readNotes: dedupe([...notes, ...(base?.readNotes ?? [])]),
  };
}

/**
 * A thing with a way of working of its own (signatures.ts: a hair dryer's hot gust, a landmine laid as
 * a trap): the rest of the text is read as usual, then the signature's delivery (unless the rest names a
 * weapon or a firing word), flight, rules, model and name go on top. Typed numbers ("rapid fire") still
 * scale the signature's own.
 */
async function signed(text: string, opts: MatchOptions, plain: MatchDetail, match: MatchFn): Promise<MatchDetail | undefined> {
  const cut = withoutRename(text);
  const ws = tokenize(cut).filter((t) => t !== BREAK);
  const hit = signatureIn(ws) ?? signatureIn(ws.map((w) => singular(w)));
  if (!hit) return undefined;
  const s = hit.sig;
  const phrase = ws.slice(hit.at, hit.at + hit.len);
  // "banana peel trap": the word "trap" is the signature's delivery, not the matcher's snare.
  const restText = residual(cut, new Set([...phrase, ...(s.emitter.trap ? ['trap', 'traps'] : [])]));
  const base = blank(restText) ? null : await match(restText, { ...opts, guess: false });
  const r0 = base?.recipe ?? normalize(STARTER);
  const keep = base !== null && (base.archetypeFound || base.kindWord === true);
  const e0 = normalize(STARTER).emitter;
  const emitter = keep ? r0.emitter : { ...r0.emitter, ...s.emitter };
  if (!keep) {
    // "rapid fire hair dryer": what the words did to the starter, done to the signature's numbers.
    for (const k of ['rate', 'magazine', 'reloadS', 'count'] as const) {
      if (r0.emitter[k] !== e0[k] && e0[k] > 0 && s.emitter[k] !== undefined) emitter[k] = s.emitter[k]! * (r0.emitter[k] / e0[k]);
    }
  }
  // A trap stays a trap when a weapon noun says how it gets there ("landmine launcher" throws them).
  if (keep && s.emitter.trap && (emitter.kind === 'single' || emitter.kind === 'thrown' || emitter.kind === 'spread' || emitter.kind === 'burst')) emitter.trap = 1;
  const flight = new Set<Flight>([...(s.projectile.flight ?? []), ...r0.projectile.flight]);
  // A trap sits where it is set down (sim/traps.ts).
  if (emitter.trap) flight.add('sticky');
  if (flight.size > 1) flight.delete('straight');
  const own = s.rules().map((x) => ({ ...x, of: 'thing' as const }));
  const typed = r0.rules.filter((x) => !own.some((y) => y.trigger === x.trigger && y.effect.kind === x.effect.kind));
  const title = phrase.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const head = keep ? (base!.defaultName ?? r0.look.name).split(' ').slice(-1)[0]! : '';
  const named = keep && head && !title.toLowerCase().includes(head.toLowerCase()) ? `${title} ${head}` : s.asTyped ? title : s.name;
  // "umbrella that shoots rain": the thing that fires it is the gun, and names it ("Rain Umbrella").
  const holder = /^(?:an?\s+|the\s+|my\s+)?([a-z]+)\s+(?:that|which)\s+(?:shoots|fires|throws|launches|sprays|spits|lobs)\b/.exec(cut.toLowerCase().trim())?.[1];
  const held = !keep && holder && !phrase.includes(holder) && !isWeaponWord(holder) && !/^(?:gun|weapon|thing|it)$/.test(holder)
    ? `${title} ${holder.charAt(0).toUpperCase()}${holder.slice(1)}` : undefined;
  // "banana peel trap": the typed word "trap" stays in the name.
  const name = held ?? (emitter.trap && /\btraps?\b/.test(cut.toLowerCase()) && !/Trap/.test(named) ? `${named} Trap` : named);
  let recipe = normalize({
    ...r0,
    emitter,
    projectile: { ...r0.projectile, ...(keep ? {} : s.projectile), shape: s.projectile.shape ?? 'sphere', glyph: '', model: signatureModel(s), flight: [...flight],
      thing: s.thing ?? thingNoun([...phrase.slice(0, -1), singular(phrase.at(-1)!)].join(' ')) },
    rules: [...own, ...typed].slice(0, LIMITS.maxRules),
    look: { ...r0.look, primary: s.model.colours[0], secondary: s.model.colours[1], name,
      ...(s.hold ? { hold: s.hold } : {}), ...(s.trail ? { trail: s.trail } : {}), ...(s.impact ? { impact: s.impact } : {}) },
  });
  recipe = applyEdit(recipe, {});
  return {
    ...(base ?? plain), recipe, archetypeFound: base?.archetypeFound ?? false, kindWord: true, themed: undefined, readParts: true,
    coverage: Math.max(plain.coverage, base?.coverage ?? 0), colourWord: true, unreadWords: [], defaultName: recipe.look.name,
    readNotes: dedupe([`'${phrase.join(' ')}' → ${s.what}`, ...(base?.readNotes ?? [])]),
  };
}

/** Never in a gun's name. */
const NAME_SLANG = /^(?:bruh|bro|lol|lmao|lmfao|yeet|pls|plz|ok|okay|dude|fr|ngl|tbh|omg|wow|literally|uh|um|yo|xd|haha)$/i;
/** Nouns that are never the thing a gun is named for. */
const NOT_A_THING = new Set(['gun', 'guns', 'weapon', 'weapons', 'thing', 'things', 'enemy', 'enemies', 'them', 'me', 'shot', 'shots', 'bullet',
  'bullets', 'projectile', 'projectiles', 'round', 'rounds', 'shoots', 'fires', 'launches', 'throws', 'spits', 'hit', 'hits', 'kill', 'kills',
  'time', 'way', 'lot', 'lots', 'bit', 'kind', 'sort', 'everything', 'something', 'anything', 'stuff', 'one', 'ones',
  'behind', 'front', 'back', 'side', 'top', 'bottom', 'inside', 'outside', 'around', 'near', 'feet', 'foot', 'head', 'air', 'ground', 'floor', 'wall', 'walls']);
const NAME_HEAD = /^(?:Gun|Launcher|Blaster|Cannon|Thrower|Ray|Shooter|Spitter|Lobber|Hose|Toss|Burster|Scattergun)$/;

/**
 * A fresh gun's name says the typed thing (A4): "a black hole" is the Black Hole Gun, not a Magnetic Gun.
 * Only a name made of the namer's own words is changed; slang never stays in a name.
 */
function namedForThing(text: string, d: MatchDetail): MatchDetail {
  // No slang, and no word twice ("Gun Gun").
  const ws = d.recipe.look.name.split(' ').filter((w, i, all) => w !== '' && !NAME_SLANG.test(w)
    && (i === 0 || singular(all[i - 1]!.toLowerCase()) !== singular(w.toLowerCase())));
  let name = ws.join(' ');
  const toks = tokenize(withoutRename(text)).filter((t) => t !== BREAK && /^[a-z]+$/.test(t));
  // A name word that already says a typed word ("Minelayer" for "mines") is kept.
  const says = ws.some((w) => !NAME_HEAD.test(w) && toks.some((t) => t.length >= 3 && w.toLowerCase().includes(singular(t))));
  // A weapon noun with only namer words before it ("Knockback Launcher" for rocks) is generic too when the
  // shot is drawn as a typed thing: the thing leads the name ("Rock Launcher").
  const generic = !says && d.recipe.emitter.kind !== 'melee' && ws.length > 0
    && (d.archetypeFound ? ws.length > 1 && d.recipe.projectile.model !== undefined && NAME_HEAD.test(ws.at(-1)!) : true)
    && ws.slice(0, d.archetypeFound ? -1 : undefined).every((w) => NAMER_WORDS.has(w.toLowerCase()));
  if (generic) {
    let thing: string[] | undefined;
    for (let i = toks.length - 1; i >= 0 && !thing; i--) {
      const t = toks[i]!;
      if (NOT_A_THING.has(t) || NAME_SLANG.test(t)) continue;
      const prev = toks[i - 1];
      if (prev && !NOT_A_THING.has(prev) && lookup(`${prev} ${t}`, 'n') !== undefined) thing = [prev, singular(t)];
      // A plural is a thing ("rocks"), even where the word is also an adjective.
      else if (lookup(t, 'n') !== undefined && (lookup(t, 'a') === undefined || (singular(t) !== t && lookup(singular(t), 'n') !== undefined))) thing = [singular(t)];
    }
    if (thing && !ws.some((w) => thing!.includes(singular(w.toLowerCase())))) {
      const last = ws.at(-1)!;
      const head = NAME_HEAD.test(last) ? last : 'Gun';
      name = [...thing.map((w) => w.charAt(0).toUpperCase() + w.slice(1)), head].join(' ');
    }
  }
  if (name === d.recipe.look.name || name === '') return d;
  const recipe = normalize({ ...d.recipe, look: { ...d.recipe.look, name } });
  recipe.description = d.recipe.description;
  return { ...d, recipe, defaultName: name };
}

/** A fresh gun drawn as itself: a shot that would be a letter gets a seeded model of the word instead. */
function drawn(d: MatchDetail): MatchDetail {
  const p = d.recipe.projectile;
  if (p.shape !== 'glyph' || !/^\p{Lu}$/u.test(p.glyph) || p.model) return d;
  const recipe = normalize({ ...d.recipe, projectile: { ...p, shape: 'sphere', glyph: '', model: seededModel(d.recipe.look.name.toLowerCase()) } });
  recipe.description = describe(recipe);
  return { ...d, recipe };
}

const SKY = /\b(?:(?:dropped|drops?|dropping|falling|falls?|rain(?:s|ing)?)\s+)?(?:from|out\s+of)\s+(?:the\s+sky|above)\b/gi;

async function mergeInner(text: string, opts: MatchOptions, plain: MatchDetail, match: MatchFn): Promise<MatchDetail> {
  // "new: …" / "change: …" only says what kind of request it is (the matcher drops it the same way).
  text = text.replace(/^\s*(?:new|new\s+gun|change|edit|update)\s*:\s*/i, '');
  const cut = withoutRename(text);
  // "piano dropped from the sky": how it arrives is the matcher's airstrike, not part of the thing.
  // A count of barrels ("2-barrel") is the frame's (frame.ts), never the thing the words are about.
  const u = understand(cut.replace(SKY, ' ').replace(/\b(?:\d+|one|two|three|four|five|six|seven|eight|double|twin|triple|quad)[\s-]+barrel(?:l?ed|s)?\b/gi, ' '));
  if (u.plain || u.confidence < MIN_CONFIDENCE) return plain;
  const owned = ownedWords(u, plain, cut);
  // A body attack leads only when its verb alone means nothing to the matcher ("kick", not "dance").
  // A scare the verb carries anyway ("shout" → fear) still lets it lead, and comes along.
  // A verb the matcher can only take for a theme ("headbutt", "lick": nothing it reads) is the body's too.
  const verb = !opts.previous && bodyAttack(u, plain) ? await match(u.words.delivery!, { ...opts, guess: false }) : null;
  const themed = verb !== null && verb.coverage === 0;
  const verbRules = verb === null ? null : themed ? [] : verb.recipe.rules;
  const own = new Set(u.behaviours.filter((b) => b.part.startsWith('rule:') && /^(delivery|body):/.test(b.from)).map((b) => b.part.split(':')[2]));
  const body = verbRules !== null && verbRules.every((x) => BODY_MOODS.has(x.effect.kind) || own.has(x.effect.kind));
  if (!opts.previous && !owned.any && !body && pours(u, plain.recipe)) {
    const recipe = withLook(asStream(plain.recipe, u), u, true);
    recipe.description = describe(recipe);
    return { ...plain, recipe, defaultName: recipe.look.name, readNotes: dedupe([...plain.readNotes, ...u.notes]) };
  }
  // "<thing> trap": the matcher hears "trap" only as a snare; the concept sets the thing on the floor.
  const trap = !opts.previous && !plain.archetypeFound && u.delivery === 'trap' && (u.deliveryFrom === 'head' || u.deliveryFrom === 'verb')
    && u.payloads.length > 0 && plain.kindWord !== true && u.payloads.every((p) => (p.source === 'typed' || p.source === 'donor') && TRUSTED.has(p.how)
      && !splitWords(p.words.noun).some((w) => isWeaponWord(w) || isStructureWord(w) || isPartNoun(w) || GENERIC.has(singular(w))));
  // The matcher made only a theme of it (nothing it reads): what the concept engine knows the words to be leads.
  // A mood or an abstract idea ("regret", "deadlines") stays the matcher's theme; a typo the concept engine
  // made up ("stepping" → steppe) is no reading at all.
  const mainP = u.payloads[0];
  const themeLead = !opts.previous && plain.themed === true && !plain.archetypeFound
    && (mainP ? TRUSTED.has(mainP.how)
      && !splitWords(mainP.words.noun).some((w) => Object.hasOwn(THEME_GLYPHS, w)) : u.deliveryFrom === 'verb' || u.deliveryFrom === 'head');
  if (themeLead) for (const p of u.payloads) for (const w of splitWords(p.words.noun)) owned.tokens.add(w);
  if (!owned.any && !body && !trap && !themeLead) {
    // The matcher made nothing of it but a plain gun ("heavy baby gun"): the concept's reading of the thing
    // still says what it does.
    const thing = u.payloads.some((p) => p.source === 'typed' && TRUSTED.has(p.how) && (p.props.shape || p.props.material)
      && !splitWords(p.words.noun).some((w) => isWeaponWord(w) || isStructureWord(w) || isPartNoun(w) || GENERIC.has(singular(w))));
    if (opts.previous || plain.archetypeFound || !thing || !plainGun(plain.recipe)) return plain;
    const recipe = overlay(plain.recipe, u, false, 2);
    if (plainGun(recipe)) return plain;
    recipe.description = describe(recipe);
    return { ...plain, recipe, readNotes: dedupe([...plain.readNotes, ...u.notes]) };
  }
  const renamed = cut !== text;
  const previous = opts.previous;
  // Coverage rises only when the concept read words the matcher did not (a shared thing adds no new reading).
  const concept = { coverage: owned.tokens.size > 0 || body ? Math.max(plain.coverage, u.confidence) : plain.coverage, themed: undefined, readParts: true };

  // An edit, or a weapon noun the matcher keeps: the matcher's gun plus the concept's payload.
  if (previous || (!trap && !themeLead && !leads(u, plain, owned, body))) {
    const rest = residual(text, owned.tokens);
    const base = blank(rest) ? (previous ? { ...plain, recipe: normalize(previous) } : plain) : await match(rest, opts);
    const head = u.words.delivery !== undefined ? norm(u.words.delivery) : '';
    // The concept's delivery word is one the matcher read as how the gun fires ("launcher", "spray"): its hold fits.
    const headIsWeapon = !previous && head !== '' && u.deliveryFrom !== 'payload' && (plain.heard?.words ?? []).map(norm).includes(head) && plain.kindWord === true;
    // The concept's name when it names the same weapon ("Poop Launcher"); otherwise the matcher's ("Bee Shotgun").
    const conceptName = headIsWeapon && !owned.shared && nameWith(u).toLowerCase().includes(head);
    let recipe = overlay(base.recipe, u, headIsWeapon, owned.tokens.size === 0 ? Math.min(SHARED_RULES, base.recipe.rules.length + 1) : LIMITS.maxRules,
      owned.tokens.size > 0);
    // A launcher or a sprayer of the concept's payload throws it as the payload flies (a lobbed poop, a
    // short puff of fart), unless the text set how it flies: fields still at the weapon word's defaults.
    if (headIsWeapon && owned.main && !owned.shared) {
      const def = (await match(head, { ...opts, guess: false })).recipe.projectile;
      const cp = toRecipe(u).projectile;
      const bp = base.recipe.projectile;
      const proj = { ...recipe.projectile };
      for (const f of ['speed', 'gravity', 'lifeS'] as const) if (bp[f] === def[f]) proj[f] = cp[f];
      recipe = normalize({ ...recipe, projectile: proj });
    }
    // A fresh gun keeps the name the whole text gave it ("Poop Launcher", not "Launcher").
    if (!previous) recipe = normalize({ ...recipe, look: { ...recipe.look, name: renamed ? base.recipe.look.name : conceptName ? nameWith(u) : plain.recipe.look.name } });
    if (!previous && pours(u, recipe)) recipe = withLook(asStream(recipe, u), u, true);
    recipe.description = describe(recipe);
    return {
      ...base, ...concept, recipe, archetypeFound: plain.archetypeFound, kindWord: plain.kindWord,
      readNotes: dedupe([...base.readNotes, ...u.notes]), ...(previous ? {} : { defaultName: recipe.look.name }),
    };
  }

  // The concept leads: its gun, then the rest of the text as an edit on it.
  const drop = new Set(owned.tokens);
  if (u.words.delivery) for (const w of splitWords(u.words.delivery)) drop.add(w);
  // The trap's thing is the concept's whole (the matcher would read it again as a gun of its own).
  if (trap) for (const p of u.payloads) for (const w of splitWords(p.words.noun)) drop.add(w);
  const rest = residual(cut, drop);
  let recipe = withLook(normalize({ ...toRecipe(u), look: { ...toRecipe(u).look, name: nameWith(u) } }), u, true);
  if (body && verbRules!.length) recipe = normalize({ ...recipe, rules: addRules(recipe, verbRules!) });
  // A bare thing's nature before the rest of the words ("big magazine fridge": a fridge's magazine, made bigger).
  if (!previous && !blank(rest)) recipe = natured(text, { ...plain, recipe }).recipe;
  let readNotes = [...u.notes];
  if (!blank(rest)) {
    const more = await match(rest, { ...opts, previous: recipe, guess: false });
    recipe = more.recipe;
    readNotes = [...more.readNotes, ...u.notes];
  }
  // A typed name ("call it the Stinker") wins over the concept's.
  if (renamed) recipe = applyEdit(recipe, { look: { name: plain.recipe.look.name } });
  recipe.description = describe(recipe);
  return {
    recipe, archetypeFound: plain.archetypeFound, ...concept, colourWord: true, archetypeStats: plain.archetypeStats,
    nestingCue: plain.nestingCue, kindWord: u.deliveryFrom === 'head' || u.deliveryFrom === 'verb' || u.deliveryFrom === 'body',
    unreadWords: [], readNotes: dedupe(readNotes), ...(previous ? {} : { defaultName: recipe.look.name }),
    heard: plain.heard,
  };
}
