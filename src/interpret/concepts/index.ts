/**
 * The concept engine: understands ANY weapon idea by what its words MEAN, not by a
 * phrase list. "mario bros shell launcher", "poop launcher", "fart spray", "bite with
 * my mouth", "sword made of cheese", "a cat", "fartzooka" … each is read as
 *   DELIVERY (how it reaches the enemy) × PAYLOAD (properties of the thing) → BEHAVIOUR
 *   (recipe parts implied by the properties) + HOLD + FEEL (sound, impact, tone, name).
 * `understand(text)` is pure, synchronous and deterministic. Knowledge (≈4,200 headwords,
 * ≈12,000 names) is parsed on first use; import this module lazily (`await import(...)`)
 * so its data is its own chunk.
 *
 * ── Integration plan (mechanical; nothing here edits existing files) ────────────────
 * 1. WHERE: in src/interpret/matcher.ts `matchDetailed`, after tokenizing and before the
 *    archetype/lexicon pass, call `const u = understand(text)` (fresh guns only; for an
 *    edit pass `understand(text)` too but only merge `u.parts.rules` and look tweaks).
 * 2. PRECEDENCE (explicit beats inferred):
 *    a. A LEXICON/ARCHETYPE hit on a mechanic phrase (homing, explode, every 3rd shot,
 *       conditions) always wins for the part it names. Run the matcher on `u.leftovers`
 *       (joined) AND on the full text as today; its rules are appended after the concept's.
 *    b. Weapon nouns the matcher knows (shotgun, minigun, sniper …) keep their emitter;
 *       the concept then contributes only payload behaviours (`u.parts.rules`, flight,
 *       projectile shape/size/gravity) and the look. Rule of thumb: if the matcher found
 *       an archetype (`archetypeFound`) and `u.deliveryFrom` is not 'head'|'verb'|'body',
 *       keep the matcher's emitter.
 *    c. Otherwise (no archetype, or the matcher only themed/guessed: `themed` true or
 *       coverage < confidentAt) and `u.confidence >= 0.5` and `!u.plain`: start from
 *       `toRecipe(u)` instead of STARTER, then apply the matcher's explicit hits on top.
 *       This replaces today's "unknown thing becomes a glyph on a plain bullet".
 *    d. Cap at LIMITS.maxRules: concept rules are sorted by importance already; drop
 *       from the end of the concept's list first, never the matcher's explicit ones.
 * 3. NOTES TO THE CARD: append `u.notes` to MatchDetail.readNotes (they are plain
 *    one-liners: "'fart' read as: a cloud of gas that hangs in the air …"); the HUD
 *    already prints readNotes in the muted line under the description.
 * 4. LOOK TO THE RENDERER: put `u.look.recipe` into recipe.look (name, colours, sound,
 *    recoil, body). For the payload model, add a side field the renderer can read —
 *    recommended `projectile.model?: string` in schema (normalize keeps ≤ 40 chars) set
 *    to `u.look.model.key`; at gun creation call
 *    `registerShotModel(u.look.model.key, buildShotModel(u.look.model))` (shotmodel.ts
 *    returns the renderer's part-table format) and have shotmodels.shotModelFor() look
 *    the key up before the glyph. Until that field exists, set `projectile.glyph` to the
 *    best emoji (or '') and register the model under the noun so findShotModel(noun)
 *    works. `u.look.family` is a built-in family (gunfamily.ts) to pass as a hint;
 *    `u.look.wishFamily` names a family to add with registerGunFamily (teeth, hands,
 *    sprayer, hose, held, megaphone …). trail/impact/sound flavours map onto shotstyle's
 *    ShotTrail and impact pools (add 'drips', 'stink', 'confetti', 'hearts', 'notes').
 * 5. BALANCE: composed parts are ordinary schema parts, so src/balance prices them like
 *    any recipe (calibrate after the merge). Concept numbers are only a starting shape:
 *    let calibrate scale damage; keep utility rules (fear, slowEnemies, charm …) as
 *    priced utility. Rules tagged by `u.behaviours[i].wish` are approximations; when the
 *    wished part ships, swap the rule in compose.ts (one line each).
 * 6. MODEL: when the in-browser model is ready, call `understandWithModel(text, ask)`
 *    instead; it asks only about words read by guess (≤ 3, strict one-line prompt,
 *    validated parse) and falls back to the guess on any failure or timeout.
 */

import { STARTER, normalize, type Recipe } from '../../recipe/schema';
import { compose, WISHES, type Behaviour, type Fragment, type WishId } from './compose';
import { applyFields, lookup, type Entry, type Fields } from './knowledge';
import { askAbout, donate, type AskModel, type How, type Reading } from './infer';
import { composeLook, holdFor, nameFor, type ConceptLook } from './look';
import { emptyProps, type BodyPart, type Delivery, type Hold, type Impact, type Props, type SoundFlavour, type Tone } from './ontology';
import { isMaterialNoun, parse, type NounPhrase } from './parse';
import { buildShotModel } from './shotmodel';

export { buildShotModel, WISHES };
export type { Behaviour, ConceptLook, Fragment, WishId };

export interface PayloadOut {
  /** As typed. */
  word: string;
  /** The known word it was read as ("poop" for "poopoo"). */
  noun: string;
  how: How;
  via: string[];
  props: Props;
  chain: string[];
  count?: number;
  /**
   * Where the payload came from: typed as a noun, read from a describing word alone ("gloopy
   * launcher"), the stuff a gun is "made of", or implied by a verb or head ("flamethrower").
   */
  source: 'typed' | 'mod' | 'donor' | 'implied';
  /** The typed words of this payload: its noun, the nouns beside it, its describing words. */
  words: { noun: string; donors: string[]; mods: string[] };
}

export interface Understanding {
  delivery: Delivery;
  /** Where the delivery came from: an explicit head word, a verb, a body part, the payload's nature, or a guess from properties. */
  deliveryFrom: 'head' | 'verb' | 'body' | 'payload' | 'properties' | 'default';
  body?: BodyPart;
  payloads: PayloadOut[];
  /** The properties behaviour was composed from: the main payload's, or (no payload) the body part's and the verb's. */
  props: Props;
  hold: Hold;
  feel: { sound: SoundFlavour; impact: Impact; tone: Tone; trail: ConceptLook['trail'] };
  /** The recipe fragment (emitter, projectile, rules): schema-legal parts only. */
  parts: Fragment;
  behaviours: Behaviour[];
  wishes: WishId[];
  look: ConceptLook;
  name: string;
  notes: string[];
  /** Clauses with explicit mechanics, for the existing matcher. */
  leftovers: string[];
  /** 0-1: how much of this was read from known words rather than guessed. */
  confidence: number;
  /** Nothing was understood (empty text): callers should ignore the result. */
  plain: boolean;
  /** Typed words by role, for the matcher merge: the delivery word, the body word, and flavour-only words. */
  words: { delivery?: string; body?: string; flavour: string[] };
}

export interface UnderstandOptions {
  /** Model answers for unknown words (from understandWithModel). */
  modelFields?: ReadonlyMap<string, Fields>;
}

const HOW_CONF: Record<How, number> = { known: 1, stem: 1, stretched: 0.9, doubled: 0.9, suffix: 0.85, compound: 0.8, prefix: 0.85, typo: 0.8, model: 0.6, guess: 0.3 };

/** A modifier's effect on properties: its own codes, plus its resolved properties as a donor. */
function applyMod(p: Props, r: Reading): Props {
  if (r.entry && r.entry.pos === 'a') {
    let out = applyFields(p, r.entry.own);
    // Inherited parts of the adjective (e.g. "ginormous" < "giant" < "big").
    if (r.entry.sizeDelta && !r.entry.own.sizeDelta) out = applyFields(out, { ...blank(), sizeDelta: r.entry.sizeDelta });
    if (r.entry.massDelta && !r.entry.own.massDelta) out = applyFields(out, { ...blank(), massDelta: r.entry.massDelta });
    const inherited = r.entry.props;
    if (!r.entry.own.material && inherited.material) out.material = inherited.material;
    if (!r.entry.own.element && inherited.element) out.element = inherited.element;
    for (const t of inherited.traits) if (!out.traits.includes(t)) out.traits.push(t);
    for (const s of inherited.surface) if (!out.surface.includes(s)) out.surface.push(s);
    out.traits = out.traits.filter((t) => !r.entry!.noTraits.includes(t));
    return out;
  }
  if (r.entry && r.entry.pos === 'v') {
    // A verb form as a modifier ("flaming poop", "haunted toaster"): its element and character.
    const out: Props = { ...p, surface: [...p.surface], colors: [...p.colors], traits: [...p.traits] };
    if (r.entry.props.element) out.element = r.entry.props.element;
    for (const t of r.entry.props.traits) if (!out.traits.includes(t)) out.traits.push(t);
    return out;
  }
  // A noun or guess used as a modifier ("gold poop", "zorpy cat"): it lends what it is made of.
  return isMaterialNoun(r) ? donate(p, r.props) : theme(p, r.props);
}

const blank = (): Fields => ({ surface: [], colors: [], traits: [], noTraits: [], noSurface: [] });

/** A non-material noun beside the thing ("shark sword") lends its character, not its stuff. */
function theme(p: Props, donor: Props): Props {
  const out: Props = { ...p, surface: [...p.surface], colors: [...p.colors], traits: [...p.traits] };
  const LEND = ['scary', 'biting', 'cute', 'funny', 'angry', 'fast', 'slow', 'loud', 'smelly', 'gross', 'glowing', 'ghostly',
    'cursed', 'stinging', 'venomous', 'explosive', 'flying', 'swimming', 'hopping', 'musical', 'party', 'love', 'magnetic',
    'spinning', 'returning', 'seeking', 'mechanical', 'tough', 'sleepy', 'valuable', 'lucky', 'healing', 'swarm', 'hot', 'cold'];
  for (const t of donor.traits) if (LEND.includes(t) && !out.traits.includes(t)) out.traits.push(t);
  if (donor.element && !out.element) out.element = donor.element;
  if (donor.surface.includes('spiky') && !out.surface.includes('spiky')) out.surface.push('spiky');
  return out;
}

function payloadProps(np: NounPhrase): Props {
  let p = np.noun.props;
  for (const d of np.donors) p = isMaterialNoun(d) ? donate(p, d.props) : theme(p, d.props);
  for (const m of np.mods) p = applyMod(p, m);
  return p;
}

const SIZE_WORD = ['tiny', 'small', '', 'big', 'huge'];
const SHAPE_WORD: Record<string, string> = { ball: 'ball', disc: 'flat round thing', blob: 'blob', cloud: 'cloud', stick: 'stick',
  blade: 'blade', slab: 'slab', creature: 'creature', ring: 'ring', cone: 'cone', shard: 'shard', drop: 'splash', box: 'block' };

/** "a small, sticky, slippery blob of goo" */
function describeProps(p: Props): string {
  const adj: string[] = [];
  const sw = SIZE_WORD[(p.size ?? 3) - 1];
  if (sw) adj.push(sw);
  if ((p.mass ?? 3) >= 4 && p.shape !== 'creature') adj.push('heavy');
  if ((p.mass ?? 3) <= 1 && p.material !== 'gas') adj.push('light');
  adj.push(...p.surface.slice(0, 2));
  for (const t of ['alive', 'smelly', 'explosive', 'cute', 'scary', 'funny'] as const) if (p.traits.includes(t) && adj.length < 4) adj.push(t === 'alive' ? 'living' : t);
  const shape = SHAPE_WORD[p.shape ?? 'ball'] ?? 'thing';
  const of = p.material && p.shape !== 'creature' ? ` of ${p.material}` : '';
  const head = `${adj.join(', ')}${adj.length ? ' ' : ''}${shape}${of}`;
  return `${/^[aeiou]/.test(head) ? 'an' : 'a'} ${head}`;
}

const MELEE: readonly Delivery[] = ['swing', 'whip', 'bite', 'punch', 'kick', 'slam'];

/** Delivery from properties alone (a bare noun). */
function deliveryFromProps(p: Props): Delivery {
  const t = (x: string) => p.traits.includes(x as never);
  if ((t('alive') || (t('mechanical') && p.shape === 'creature')) && !t('swarm') && (t('pet') || (p.size ?? 3) >= 4 || t('mechanical'))) return 'summon';
  if (t('alive')) return 'shoot';
  if (p.material === 'gas' || p.material === 'smoke' || p.shape === 'cloud') return 'cloud';
  if (p.material === 'liquid') return 'stream';
  if (t('explosive')) return 'throw';
  if (p.material === 'goo' || (p.mass ?? 3) >= 4 || (p.size ?? 3) >= 5) return 'launch';
  if (p.shape === 'blade' || p.shape === 'disc' || p.shape === 'shard') return 'throw';
  return 'shoot';
}

const isWeaponEntry = (e: Entry | undefined) => Boolean(e && (e.delivery === 'swing' || e.delivery === 'whip'
  || e.chain.includes('blade weapon') || e.chain.includes('blunt weapon')));

/** Understands a weapon idea. Pure, synchronous, deterministic; never throws. */
export function understand(text: string, opts: UnderstandOptions = {}): Understanding {
  try {
    return run(typeof text === 'string' ? text : '', opts);
  } catch {
    return run('', opts);
  }
}

function run(text: string, opts: UnderstandOptions): Understanding {
  const p = parse(text, { modelFields: opts.modelFields });
  const notes: string[] = [];
  const verb = p.verbs.find((v) => v.entry?.delivery);
  const head = p.heads[p.heads.length - 1];
  // A head found inside a made-up word ("fartzooka").
  const innerHead = p.payloads.find((x) => x.noun.head)?.noun;

  // ── payloads ──
  let nps = p.payloads;
  let holder: string | undefined;
  // "a toaster that shoots bagels": what comes after the shooting verb is the shot; the thing before it is
  // what fires them (kept as a later payload, so it still themes the look and name).
  if (verb && nps.length >= 2 && ['launch', 'shoot', 'spray', 'stream', 'throw'].includes(verb.entry?.delivery ?? '')) {
    const at = (w: string) => p.tokens.indexOf(w);
    const v = at(verb.word);
    const after = nps.findIndex((x) => at(x.noun.word) > v);
    // "gun that shoots bike pumps": the gun word itself is no holder.
    const gunWord = (w: string) => /^(?:guns?|weapons?|blasters?|things?|launchers?|cannons?)$/.test(w);
    if (v > 0 && after > 0 && at(nps[0]!.noun.word) < v && !nps.slice(0, after).some((x) => gunWord(x.noun.word))) {
      holder = nps[after - 1]!.noun.word;
      nps = [...nps.slice(after), ...nps.slice(0, after)];
    }
  }
  let source: PayloadOut['source'] = 'typed';
  let impliedFrom: string | undefined;
  if (nps.length === 0 && p.looseDonors.length === 0 && p.looseMods.length > 0 && p.heads.length > 0) {
    // "gloopy launcher": only a describing word — it fires a blob of that.
    const m = p.looseMods.pop()!;
    source = 'mod';
    const base: Props = { ...emptyProps(), shape: m.props.shape ?? (m.props.material === 'goo' ? 'blob' : 'ball'), colors: [...m.props.colors] };
    nps = [{ noun: { ...m, pos: 'n', props: applyMod(base, m) }, donors: [], mods: [], nameWords: [], mine: false }];
  }
  if (nps.length === 0 && p.looseDonors.length > 0 && (p.heads.length > 0 || p.verbs.length > 0)) {
    // "gun made of jelly": the stuff is the thing fired.
    nps = [{ noun: p.looseDonors[0]!, donors: [], mods: [], nameWords: [], mine: false }];
    p.looseDonors.splice(0, 1);
    source = 'donor';
  }
  if (nps.length === 0) {
    const implied = verb?.entry?.implies ?? head?.entry.implies;
    const imp = implied ? lookup(implied, 'n') : undefined;
    if (imp) {
      impliedFrom = verb?.entry?.implies ? verb.word : head?.word;
      source = 'implied';
      nps = [{ noun: { word: implied!, how: 'known', via: [imp.stem], pos: 'n', entry: imp.entry, props: imp.entry.props }, donors: [], mods: [], nameWords: [], mine: false }];
    }
  }
  const payloads: PayloadOut[] = [];
  const propsList: Props[] = [];
  const flavour: string[] = [];
  for (const np of nps) {
    let props = payloadProps(np);
    if (payloads.length === 0) {
      for (const d of p.looseDonors) props = isMaterialNoun(d) ? donate(props, d.props) : theme(props, d.props);
      for (const m of p.looseMods) props = applyMod(props, m);
    }
    propsList.push(props);
    payloads.push({ word: np.noun.word, noun: np.noun.entry?.word ?? np.noun.via[0] ?? np.noun.word, how: np.noun.how, via: np.noun.via, props,
      chain: np.noun.entry ? [np.noun.entry.word, ...np.noun.entry.chain] : [], count: np.count,
      source: payloads.length === 0 ? source : 'typed',
      words: { noun: np.noun.word, donors: np.donors.map((d) => d.word), mods: np.mods.map((m) => m.word) } });
    for (const w of np.nameWords) { notes.push(`'${w}' kept for flavour only`); flavour.push(w); }
  }
  const main = nps[0];
  let props = propsList[0] ?? emptyProps();
  if (!main) {
    // No payload: modifiers still shape the attack ("a giant spicy bite").
    for (const m of p.looseMods) props = applyMod(props, m);
  }

  // ── delivery ──
  let delivery: Delivery = 'shoot';
  let deliveryFrom: Understanding['deliveryFrom'] = 'default';
  let deliveryWord: string | undefined;
  let nounHold: Hold | undefined;
  const headEntry = head?.entry ?? innerHead?.head;
  const bodyEntry = p.body ? lookup(p.body.word, 'n')?.entry : undefined;
  if (headEntry?.delivery) { delivery = headEntry.delivery; deliveryFrom = 'head'; deliveryWord = head?.word ?? innerHead?.word; }
  else if (verb?.entry?.delivery) { delivery = verb.entry.delivery; deliveryFrom = 'verb'; deliveryWord = verb.word; }
  else if (bodyEntry?.delivery && (!main || main.mine)) { delivery = bodyEntry.delivery; deliveryFrom = 'body'; deliveryWord = p.body!.word; }
  else if (main?.noun.entry?.delivery) { delivery = main.noun.entry.delivery; deliveryFrom = 'payload'; deliveryWord = main.noun.word; }
  else if (main && lookup(main.noun.word, 'w')?.entry.delivery && p.payloads.length === 1) {
    // A bare weapon noun ("hammer", "boomerang") is used the way that weapon is used.
    const w = lookup(main.noun.word, 'w')!.entry;
    delivery = w.delivery!; deliveryFrom = 'payload'; deliveryWord = main.noun.word; nounHold = w.hold;
  }
  else if (main) { delivery = deliveryFromProps(props); deliveryFrom = 'properties'; }
  else if (bodyEntry?.delivery) { delivery = bodyEntry.delivery; deliveryFrom = 'body'; deliveryWord = p.body!.word; }

  // ── body ──
  let body: BodyPart | undefined = p.body?.part ?? verb?.entry?.body;
  if (!body && main?.mine && main.noun.entry?.body) body = main.noun.entry.body;
  if (!body && delivery === 'bite') body = 'mouth';
  if (!body && deliveryFrom === 'payload' && main?.noun.entry?.body && !main.noun.entry.chain.includes('body part')) {
    // "farts" alone: a fart comes from your butt only when you say it is yours.
  }

  // ── hold ──
  let hold: Hold;
  if (deliveryFrom === 'head' && headEntry?.hold) hold = headEntry.hold;
  else if (body) hold = holdFor(delivery, body, props);
  else if (deliveryFrom === 'verb' && verb?.entry?.hold) hold = verb.entry.hold;
  else hold = holdFor(delivery, undefined, props);
  if (deliveryFrom === 'payload' && (main?.noun.entry?.hold || nounHold)) hold = main?.noun.entry?.hold ?? nounHold!;

  // ── behaviour ──
  const melee = MELEE.includes(delivery);
  const verbProps = verb?.entry?.props;
  // A melee body attack with no payload is made of the body itself.
  let composeProps = !main && bodyEntry ? applyMod(bodyEntry.props, { word: '', how: 'known', via: [], pos: 'a', props }) : props;
  if (!main && verbProps) {
    composeProps = { ...composeProps, traits: [...new Set([...composeProps.traits, ...verbProps.traits])], element: composeProps.element ?? verbProps.element };
  }
  // Each typed describing word's facts (it brings at most one behaviour of its own; compose.ts).
  const factsOf = (x: Props): string[] => [...x.traits.map((v) => `trait:${v}`), ...x.surface.map((v) => `surface:${v}`),
    ...(x.element ? [`element:${x.element}`] : []), ...(x.material ? [`material:${x.material}`] : [])];
  const typed = [...[...(main?.mods ?? []), ...(main?.donors ?? []), ...p.looseMods, ...p.looseDonors].map((m) => factsOf(m.props)), ...propsList.slice(1).map(factsOf)].filter((g) => g.length > 0);
  const { fragment, behaviours, wishes } = compose({
    delivery, body, props: composeProps, extra: propsList.slice(1), chain: payloads[0]?.chain, count: main?.count, verbProps, typed,
  });

  // ── look and name ──
  const compound = innerHead && (innerHead.how === 'suffix' || innerHead.how === 'compound') ? innerHead.word
    : head && main && head.word === main.noun.word ? head.word : undefined;
  const nounWord = main && !impliedFrom ? (main.noun.how === 'guess' || main.noun.how === 'model' ? main.noun.word : main.noun.via[0] ?? main.noun.word) : impliedFrom ? main?.noun.via[0] : undefined;
  const themeDonor = [...(main?.donors ?? []), ...p.looseDonors].find((d) => isMaterialNoun(d) || isWeaponEntry(main?.noun.entry));
  const themeWord = themeDonor?.via[0];
  const modWord = main?.mods[0]?.word ?? (!main ? p.looseMods[0]?.word : undefined);
  const name = nameFor({
    delivery, noun: compound ? undefined : nounWord?.replace(/_/g, ' '), nounIsWeapon: isWeaponEntry(main?.noun.entry), theme: themeWord, mod: modWord,
    head: compound ? undefined : deliveryFrom === 'head' ? head?.word : holder, compound,
    verb: deliveryFrom === 'verb' || deliveryFrom === 'body' ? (deliveryFrom === 'verb' ? verb?.via[0] : verb?.via[0] ?? (delivery === 'bite' ? 'bite' : undefined)) : undefined,
  });
  const flying = !melee && delivery !== 'aura';
  const look = composeLook({
    delivery, body, props: composeProps, noun: nounWord ?? (main ? main.noun.word : undefined), hold, name,
    sound: verb?.entry?.sound && deliveryFrom === 'verb' ? verb.entry.sound : main?.noun.entry?.sound ?? headEntry?.sound,
    impact: main?.noun.entry?.impact, flying: flying && Boolean(main),
  });

  // ── notes ──
  const fromPayload = behaviours.filter((b) => !b.part.startsWith('wish:') && !b.from.startsWith('delivery:') && !b.from.startsWith('count:') && !b.part.startsWith('emitter:'));
  const deliveryNote = behaviours[0]?.note ?? '';
  const bodyOnly = !main ? [...new Set(fromPayload.map((b) => b.note))].slice(0, 2) : [];
  const deliveryLine = [deliveryNote, ...behaviours.filter((b) => b.from.startsWith('delivery:') && b.note !== deliveryNote).map((b) => b.note), ...bodyOnly].slice(0, 4).join('; ');
  if (deliveryWord) notes.unshift(`'${deliveryWord}' → ${deliveryLine}`);
  else notes.unshift(`→ ${deliveryNote} (from what it is)`);
  payloads.forEach((pl, i) => {
    const how = pl.how === 'known' || pl.how === 'stem' ? '' : pl.how === 'guess'
      ? ` (unknown word, guessed${pl.via.length ? ` from its sound: ${pl.via.join(', ')}` : ''})`
      : ` (read ${pl.how === 'model' ? 'by the model' : `as ${pl.via.join(' + ')}`})`;
    const what = describeProps(pl.props);
    const does = i === 0 ? [...new Set(fromPayload.map((b) => b.note))].slice(0, 3) : [];
    notes.splice(1 + i, 0, `'${pl.word}'${how} read as: ${what}${does.length ? `; ${does.join('; ')}` : ''}`);
  });
  if (body) notes.push(`attack made with your ${body}`);
  for (const l of p.leftovers) notes.push(`'${l}' left to the mechanics reader`);

  // ── confidence ──
  const dConf = deliveryFrom === 'head' || deliveryFrom === 'verb' || deliveryFrom === 'body' ? 1 : deliveryFrom === 'payload' ? 0.9 : deliveryFrom === 'properties' ? 0.7 : 0.4;
  const pConf = main ? HOW_CONF[main.noun.how] : deliveryFrom === 'default' ? 0 : 1;
  const unknownPenalty = nps.reduce((n, np) => n + np.nameWords.length, 0) * 0.05;
  const confidence = Math.max(0, Math.min(1, Math.round(((dConf + pConf) / 2 - unknownPenalty) * 100) / 100));

  return {
    delivery, deliveryFrom, body, payloads, props: composeProps, hold,
    feel: { sound: look.sound, impact: look.impact, tone: look.tone, trail: look.trail },
    parts: fragment, behaviours, wishes, look, name, notes, leftovers: p.leftovers, confidence,
    plain: !main && deliveryFrom === 'default' && p.verbs.length === 0,
    words: { delivery: deliveryWord, body: p.body?.word, flavour },
  };
}

/** The understanding as a full, normalized Recipe (STARTER fills what the fragment leaves out). */
export function toRecipe(u: Understanding): Recipe {
  return normalize({
    ...STARTER,
    emitter: { ...STARTER.emitter, ...u.parts.emitter },
    projectile: { ...STARTER.projectile, ...u.parts.projectile },
    // What the thing does is the thing's: an edit that makes it another thing replaces these (Rule.of).
    rules: u.parts.rules.map((r) => ({ ...r, of: 'thing' as const })),
    look: u.look.recipe,
    description: u.notes.slice(0, 2).join('; '),
  });
}

/**
 * understand() with the in-browser model reading words that would otherwise be guessed
 * (at most 3). `ask` is injected by the caller; any failure leaves the guess.
 */
export async function understandWithModel(text: string, ask: AskModel): Promise<Understanding> {
  const first = understand(text);
  const unknown = first.payloads.filter((x) => x.how === 'guess').map((x) => x.word.toLowerCase());
  if (unknown.length === 0) return first;
  const modelFields = await askAbout(unknown, ask);
  return modelFields.size ? understand(text, { modelFields }) : first;
}
