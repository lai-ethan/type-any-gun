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

import { LIMITS, normalize, type Flight, type Recipe, type Rule } from '../recipe/schema';
import { encodeModel } from '../recipe/model';
import { applyEdit } from '../recipe/edit';
import { describe } from '../recipe/describe';
import { toRecipe, understand, type Understanding } from './concepts';
import { singular } from './name';
import { LEXICON } from './lexicon';
import { isGlyphNoun, isThingWord, isPartNoun, isStructureWord, isWeaponWord, knowsWord, tokenize, withoutRename, type MatchDetail, type MatchOptions } from './matcher';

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
  const guessed = new Set(d.readNotes.map((n) => / → .*\(guess\)$/.test(n) ? n.split(' → ')[0]! : '').flatMap(splitWords));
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
    if (noun.some((w) => heardThing(w) ? false : (heard.has(w) && !conceptEntry(w, 'merge')) || !ok(w))) return;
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
const blank = (s: string) => !/[\p{L}\p{N}]/u.test(s.replace(/\b(a|an|the|of|my|with|that|which|it|its|and|gun|thing)\b/g, ''));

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

/** The look hints the renderer reads (hold, trail, impact) and the model, onto `r`. */
function withLook(r: Recipe, u: Understanding, hold: boolean): Recipe {
  const model = modelOf(u);
  return normalize({
    ...r,
    projectile: { ...r.projectile, ...(model ? { model } : {}) },
    look: { ...r.look, ...(hold ? { hold: u.hold } : {}), trail: u.feel.trail, impact: u.feel.impact },
  });
}

/** The concept's rules and flights that come from its payload (not from how it is delivered). */
function payloadParts(u: Understanding): { rules: Rule[]; flights: Flight[] } {
  const keys = new Set(u.behaviours.filter((b) => b.part.startsWith('rule:') && PAYLOAD_FROM.test(b.from)).map((b) => b.part.slice(5)));
  const rules = u.parts.rules.filter((r) => keys.has(`${r.trigger}:${r.effect.kind}`));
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
  // "new: …" / "change: …" only says what kind of request it is (the matcher drops it the same way).
  text = text.replace(/^\s*(?:new|new\s+gun|change|edit|update)\s*:\s*/i, '');
  const cut = withoutRename(text);
  const u = understand(cut);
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
  if (!owned.any && !body && !trap) {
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
  if (previous || (!trap && !leads(u, plain, owned, body))) {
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
