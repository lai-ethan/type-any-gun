// interpret(): the one call the game makes to turn typed text into a recipe. The
// matcher always reads the text first. When it read the text confidently, its gun is
// the answer; otherwise the language model (when loaded) picks a few tags that are
// merged over the matcher's reading. Any model failure leaves the matcher's gun.

import { STARTER, normalize, type Recipe } from '../recipe/schema';
import { describe } from '../recipe/describe';
import { lostIdeas, nameWithout } from './replaced';
import { creatureSaid } from './creatures';
import type { Budget } from '../balance/ledger';
import { LASER_SHOTS, correctSpelling, knowsWord, matchDetailed, type Embedder, type MatchDetail, type SpellFix } from './matcher';
import { readBack, type ReadSpan } from './readback';
import { EFFECT_FLIGHTS, unitSaid, unitsOf, wordsOf } from './trace';
import type { StatKey } from './stats';
import type { GunModel } from './model';
import { mergeTags, parseTags, withDescriptions, type TagRead } from './tags';

/**
 * `coverage` is the matcher's share of understood content words; `modelMs` is how long
 * the model took, or null when it was not asked.
 */
export interface InterpretResult {
  recipe: Recipe; via: 'model' | 'matcher'; ms: number; coverage: number; modelMs: number | null;
  /** Words nothing read: always empty (the matcher's coverage ladder, then the model, read every word). */
  unreadWords: string[];
  /** How words outside the lexicon were read, for the HUD's muted line under the description. */
  readNotes: string[];
  /** A change that changed nothing: what to tell the player ("no change: already homing"). Absent when it changed the gun. */
  noChange?: string;
  /**
   * Every span of the text and what it became (readback.ts): applied, guessed, merged into another span,
   * filler, or not understood. Nothing typed is left out. Absent only for an empty text.
   */
  readback?: ReadSpan[];
  /** Where the gun's power went, by the player's own words (balance/ledger.ts): items sum to spent ≤ total. */
  budget?: Budget;
  /** The stat edits the words asked for ("double the damage", "a 3 second charge"), for the run's pins (game/gunbudget.ts). */
  asked?: { stat: StatKey; factor: number; set?: number }[];
  /**
   * An edit: the ideas the gun had before that it no longer has, in the player's words ("revolver", "bees",
   * "homing"); the readback says them as "replaced: ..." (or "removed: ..."). Their budget rows should go.
   */
  replaced?: string[];
}
/**
 * `confidentAt`: at or above this coverage the matcher answers alone, weapon noun or not
 * (the model is never asked just for a name). 0 turns that off, so every prompt goes to the model.
 */
export interface InterpretDeps { model?: GunModel; embed?: Embedder; timeoutMs?: number; confidentAt?: number }

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_CONFIDENT_AT = 0.8;
const MAX_TEXT = 300;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

/** First `max` characters by code point, so emoji are never split. */
function cut(s: string, max: number): string {
  return Array.from(s).slice(0, max).join('');
}

/**
 * The owner's ruling on teleport: the player's gun never moves the player to where a shot lands. Whatever asked
 * for a teleport (a word, the model's tags) becomes the player's own short blink on a dash, once.
 */
export function blinkNotTeleport(r: Recipe): Recipe {
  if (!r.rules.some((x) => x.effect.kind === 'teleport')) return r;
  const had = r.rules.some((x) => x.effect.kind === 'blink');
  const rules = r.rules.filter((x) => x.effect.kind !== 'teleport');
  if (!had) rules.push({ trigger: 'onDash', effect: { kind: 'blink', power: 0.5, radius: 3, durationS: 2, count: 1 }, everyS: 1 });
  return { ...r, rules };
}

const finish = (input: unknown): Recipe => withDescriptions(blinkNotTeleport(normalize(input)));

/** Rejects with an error once `ms` pass, aborting `controller` so the model can stop. */
function timeout(ms: number, controller: AbortController): { promise: Promise<never>; clear: () => void } {
  let id: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<never>((_, reject) => {
    id = setTimeout(() => { controller.abort(); reject(new Error('model timed out')); }, ms);
  });
  return { promise, clear: () => clearTimeout(id) };
}

/** The model's tags (null when it failed to give usable ones) and how long it took. */
async function askModel(model: GunModel, text: string, previous: Recipe | undefined, timeoutMs: number): Promise<{ tags: TagRead | null; ms: number }> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = timeout(timeoutMs, controller);
  try {
    const raw = await Promise.race([model.generate(text, previous, controller.signal), timer.promise]);
    return { tags: parseTags(raw), ms: performance.now() - start };
  } catch {
    return { tags: null, ms: performance.now() - start };
  } finally {
    timer.clear();
  }
}

type Outcome = Omit<InterpretResult, 'ms'> & { detail?: MatchDetail };

const askedOf = (d: MatchDetail): NonNullable<InterpretResult['asked']> =>
  (d.statChanges ?? []).map((c) => ({ stat: c.op.stat, factor: c.op.factor, ...(c.op.set !== undefined ? { set: c.op.set } : {}) }));

const fromMatcher = (d: MatchDetail, modelMs: number | null = null): Outcome =>
  ({ recipe: finish(d.recipe), via: 'matcher', coverage: d.coverage, modelMs, unreadWords: d.unreadWords, readNotes: d.readNotes,
    asked: askedOf(d), ...(d.noChange ? { noChange: d.noChange } : {}), detail: d });

/** The readback and the budget of `text` (see readback.ts); never throws. */
async function withReadback(o: Outcome, text: string, previous: Recipe | undefined, deps: InterpretDeps): Promise<Outcome> {
  try {
    // An undo is one row: back to the gun before the last change, exactly as it was (Recipe.undo).
    if (previous && /^\s*(?:undo|revert|go\s+back|change\s+it\s+back|put\s+it\s+back|take\s+(?:that|it)\s+back|ctrl\s*z)\b/i.test(text)) {
      const back = previous.undo !== undefined;
      return { ...o, readback: [{ text, start: 0, end: text.length, status: back ? 'applied' : 'unknown',
        became: back ? `UNDONE · BACK TO ${o.recipe.look.name.toUpperCase()}` : 'NOTHING TO UNDO', kind: 'look' }],
      budget: { total: 100, spent: 100, items: [{ words: o.recipe.look.name, became: 'GUN BEFORE LAST CHANGE', cost: 100, share: 1, kind: 'damage', base: true }] } };
    }
    const d = o.detail ?? await matchDetailed(text, { previous, embed: deps.embed });
    const full = { ...d, recipe: o.recipe };
    const { readback, budget } = await readBack(text, previous, full, (t, opts) => matchDetailed(t, { ...opts, embed: deps.embed }), knowsWord);
    return markGuesses({ ...o, readback, budget });
  } catch {
    return o;
  }
}

/** The words the reader guessed at (a made-up word, a theme read from a word it does not know), from its notes. */
export function guessedWords(notes: readonly string[]): string[] {
  const out: string[] = [];
  for (const n of notes) {
    const m = /^'?(.+?)'? → (?:.+ \(guess\)|a theme)$/.exec(n) ?? /^'(.+?)' is new to me/.exec(n);
    if (m) for (const w of m[1]!.toLowerCase().split(/\s+/)) if (w && !out.includes(w)) out.push(w);
  }
  return out;
}

/**
 * A guess is said where the player reads first: the description line starts "(guess from ...)", and every
 * span the guess came from is marked a guess in the readback.
 */
function markGuesses(o: Outcome): Outcome {
  const guessed = guessedWords(o.readNotes);
  if (guessed.length === 0 || !o.readback || o.via === 'model') return o;
  const readback = o.readback.map((s) => {
    const ws = s.text.toLowerCase().split(/\s+/);
    if (s.status !== 'applied' || !ws.some((w) => guessed.includes(w))) return s;
    return { ...s, status: 'guess' as const, became: /\(guess\)$/.test(s.became) ? s.became : `${s.became} (guess)` };
  });
  const guess = guessed.slice(0, 3).map((w) => `"${w}"`).join(', ');
  const recipe = { ...o.recipe, guess };
  return { ...o, readback, recipe: { ...recipe, description: describe(recipe) } };
}

/**
 * An edit that took ideas away says exactly which ("replaced: revolver, bees, homing, poison"), on the readback
 * row of the words that replaced them and in the notes; an undo says what it brought back instead.
 */
function sayReplaced(o: Outcome, text: string, previous: Recipe): Outcome {
  if (/^\s*(?:undo|revert|go\s+back|ctrl\s*z)/i.test(text)) return o;
  const lost = lostIdeas(previous, o.recipe);
  if (lost.length === 0) return { ...o, replaced: [] };
  const removing = /\b(?:remove|removes|no|without|take\s+off|take\s+away|lose|get\s+rid|stop|drop|minus)\b/i.test(text);
  const said = `${removing ? 'removed' : 'replaced'}: ${lost.join(', ')}`;
  const readback = o.readback ? o.readback.map((x) => ({ ...x })) : undefined;
  const row = readback?.find((x) => x.status === 'applied' || x.status === 'guess');
  if (row) row.became = `${row.became} · ${said.replace(/:\s*/, ' ').toUpperCase()}`;
  // The name loses the words of what went ("Poison Sniper" → "Sniper"), unless the player named it.
  const name = nameWithout(o.recipe.look.name, lost.filter((x) => !new RegExp(`\\b${x.split(' ')[0]}`, 'i').test(text) || removing));
  const recipe = name === o.recipe.look.name ? o.recipe : { ...o.recipe, look: { ...o.recipe.look, name } };
  return { ...o, recipe, readback, replaced: lost, readNotes: [said, ...o.readNotes] };
}

/** A creature shot's row says which it is: "CAT SHOT · LANDS · CHASES", "DUCK SHOT · STRAIGHT" or "· HOMING" (creatures.ts). */
function sayCreature(o: Outcome): Outcome {
  const c = creatureSaid(o.recipe);
  if (!c || !o.readback) return o;
  const stem = c.creature.slice(0, Math.min(4, c.creature.length));
  let done = false;
  const head = `${c.creature.toUpperCase()} SHOT · ${c.said}`;
  const readback = o.readback.map((x) => {
    if (done || (x.status !== 'applied' && x.status !== 'guess') || !x.text.toLowerCase().split(/[\s-]+/).some((w) => w.startsWith(stem))) return x;
    done = true;
    const guess = / \(guess\)$/.test(x.became);
    const rest = x.became.replace(/ \(guess\)$/, '').split(' · ').filter((p) => p !== '' && !/ SHOT$/.test(p) && !['HOMING', 'STRAIGHT', 'LANDS', 'CHASES'].includes(p));
    return { ...x, became: `${[head, ...rest].join(' · ')}${guess ? ' (guess)' : ''}` };
  });
  return done ? { ...o, readback } : o;
}

/**
 * A gun that IS a thing (look.object: a hair dryer, a "duck-shaped gun") says so on the row of the thing's
 * words ("· HAIR DRYER-SHAPED GUN"), so the readback matches what is drawn in hand as well as what it fires.
 */
function sayObject(o: Outcome, previous: Recipe | undefined): Outcome {
  const obj = o.recipe.look.object;
  if (!obj || !o.readback || (previous && previous.look.object === obj)) return o;
  const heads = obj.toLowerCase().split(/\s+/).map((w) => w.slice(0, 4));
  let done = false;
  const readback = o.readback.map((x) => {
    if (done || (x.status !== 'applied' && x.status !== 'guess')) return x;
    if (!x.text.toLowerCase().split(/\s+/).some((w) => heads.some((h) => w.startsWith(h)))) return x;
    done = true;
    if (/SHAPED GUN/.test(x.became)) return x;
    // A tool that is the gun (a hair dryer) shoots what it makes, not itself.
    const own = `${obj.toUpperCase()} SHOT`;
    return { ...x, became: [...x.became.split(' · ').filter((p) => p !== own), `${obj.toUpperCase()}-SHAPED GUN`].join(' · ') };
  });
  return done ? { ...o, readback } : o;
}

const COUNT_WORD: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
/** "3 shotguns": a gun in each hand, and the row says the count typed and the two held ("3 SHOTGUNS · 2 IN HAND · 2 MAX"). */
function sayTwin(o: Outcome, text: string): Outcome {
  if (!o.readback || (o.recipe.emitter.hands ?? 1) < 2) return o;
  const m = /\b(\d+|two|three|four|five|six|seven|eight)\s+(pistols|revolvers|shotguns|rifles|smgs|uzis|miniguns|blasters|handguns|magnums|crossbows|guns)\b/i.exec(text);
  if (!m) return o;
  const n = COUNT_WORD[m[1]!.toLowerCase()] ?? Number(m[1]);
  if (!(n >= 2)) return o;
  const readback = o.readback.map((x) => (x.start <= m.index && m.index < x.end && /TWIN GUN/.test(x.became)
    ? { ...x, became: [`${n} ${m[2]!.toUpperCase()}`, '2 IN HAND', ...(n > 2 ? ['2 MAX'] : []), ...x.became.split(' · ')].join(' · ') } : x));
  return { ...o, readback };
}

/**
 * Nothing is in the gun without a row naming it: each effect and each flight that is not straight is said on
 * the row of the words that asked or named it ("RAILGUN · PIERCING"), else on the first row that built something.
 */
function sayUnits(o: Outcome, previous: Recipe | undefined): Outcome {
  if (!o.readback) return o;
  const r = finish(o.recipe);
  const had = new Set(previous ? toName(previous) : []);
  const readback = o.readback.map((x) => ({ ...x }));
  const built = (x: ReadSpan) => x.status === 'applied' || x.status === 'guess';
  let changed = false;
  for (const u of toName(r)) {
    const { re, say } = unitSaid(u);
    if (readback.some((x) => re.test(x.became.toUpperCase()))) continue;
    if (had.has(u) && previous) continue;
    const words = wordsOf(u);
    let row = readback.find((x) => built(x) && words?.test(x.text)) ?? readback.find((x) => built(x) && !/^(?:NOT BUILT|FLAVOUR)/.test(x.became));
    // Nothing built it on its own row ("a fridge that freezes": the fridge read as ice): the words that ask for it say it.
    if (!row) {
      row = readback.find((x) => x.status === 'merged' && words?.test(x.text) && !/^(?:NOT BUILT|FLAVOUR|LATER)/i.test(x.became));
      if (row) { row.status = 'applied'; row.became = ''; }
    }
    if (!row) continue;
    const guess = / \(guess\)$/.test(row.became);
    row.became = row.became === '' ? say : `${row.became.replace(/ \(guess\)$/, '')} · ${say}${guess ? ' (guess)' : ''}`;
    changed = true;
  }
  return changed ? { ...o, readback } : o;
}

/** "laser bullets" on a gun that is no laser: the row says it is the look of the shots, nothing more. */
function sayLaser(o: Outcome, text: string): Outcome {
  const withLaser = /\b(?:with|and|plus|has)\s+(?:an?\s+|some\s+)?(?:laser|lazer)s?\b(?!\s+(?:sights?|scopes?|pointers?|dots?|guns?|rifles?|pistols?))/i;
  if (!o.readback || !(LASER_SHOTS.test(text) || withLaser.test(text) || /\b(?:shoots?|fires?|shooting|firing)\s+(?:laser|lazer)s\b/i.test(text)) || o.recipe.emitter.kind === 'beam' || o.recipe.projectile.shape !== 'shard') return o;
  const readback = o.readback.map((x) => (/^(?:laser|lazer|lasor|lazor)s?(?:[\s-]+(?:bullets?|rounds?|shots?|bolts?|ammo|beams?|blasts?|shells?|pellets?|slugs?))?$/i.test(x.text.trim())
    ? { ...x, status: 'applied' as const, became: 'LASER-BOLT LOOK · LOOK ONLY' } : x));
  return { ...o, readback };
}

/**
 * A mood prompt ("vibes of a sad rainy monday") is a guess themed on one word: that word's row says the guess
 * ("RAINDROP SHOTS · GUESS FROM THE MOOD"), every other word is flavour.
 */
function sayVibe(o: Outcome): Outcome {
  const note = o.readNotes.map((n) => /^([^:]+): read as (.+) \(a guess from the mood\)$/.exec(n)).find((m) => m !== null);
  if (!note || !o.readback) return o;
  const [, word, thing] = note;
  const readback = o.readback.map((x) => {
    const w = x.text.toLowerCase().trim();
    if (w === word) return { ...x, status: 'guess' as const, became: `${thing!.toUpperCase()} SHOTS · GUESS FROM THE MOOD (guess)` };
    if (x.status === 'filler' || /^FLAVOUR ONLY/.test(x.became)) return x;
    return { ...x, status: 'merged' as const, became: `FLAVOUR ONLY · "${w.toUpperCase()}"` };
  });
  return { ...o, readback };
}

/** Every effect unit and every flight that is not straight of `r` (what a row must name). */
export function toName(r: Recipe): string[] {
  const out = unitsOf(r);
  for (const f of r.projectile.flight) if (f !== 'straight' && !EFFECT_FLIGHTS.has(f)) out.push(`flight:${f}`);
  return out;
}

/**
 * A reading of the spelt-right text said in the words as typed: each row's span moves back onto the typed text
 * (a misspelt word's row is its typed word, "shotgnu"), the budget's words likewise, and a note says each fix.
 */
export function asTyped(o: Outcome, typed: string, fixes: readonly SpellFix[]): Outcome {
  // Offsets in the spelt text → offsets in the typed text.
  const segs: { s: number; e: number; ts: number; te: number }[] = [];
  let delta = 0;
  for (const f of fixes) {
    const s = f.start + delta;
    segs.push({ s, e: s + f.to.length, ts: f.start, te: f.end });
    delta += f.to.length - (f.end - f.start);
  }
  const back = (p: number, end: boolean): number => {
    let d = 0;
    for (const g of segs) {
      if (p < g.s) break;
      if (p === g.s) return g.ts;
      if (p < g.e) return end ? g.te : g.ts;
      if (p === g.e) return g.te;
      d = g.te - g.e;
    }
    return p + d;
  };
  const readback = o.readback?.map((x) => {
    const start = back(x.start, false);
    const end = Math.max(start, back(x.end, true));
    const text = typed.slice(start, end);
    return { ...x, start, end, text, ...(text !== x.text ? { read: x.text } : {}) };
  });
  const swapWords = (s: string): string => fixes.reduce((a, f) => a.replace(new RegExp(`\\b${f.to}\\b`, 'i'), f.from), s);
  const budget = o.budget ? { ...o.budget, items: o.budget.items.map((it) => ({ ...it, words: swapWords(it.words) })) } : undefined;
  const notes = fixes.map((f) => `${f.from}: read as "${f.to}" (a typo)`);
  return { ...o, ...(readback ? { readback } : {}), ...(budget ? { budget } : {}), readNotes: [...notes, ...o.readNotes.filter((n) => !notes.includes(n))] };
}

async function run(input: unknown, previousInput: unknown, deps: InterpretDeps): Promise<Outcome> {
  const text = cut(typeof input === 'string' ? input.trim() : '', MAX_TEXT);
  const previous = isObj(previousInput) ? finish(previousInput) : undefined;

  if (text === '') {
    // Nothing typed: a change keeps the current gun; a new gun is a plain pistol.
    if (previous) return { recipe: previous, via: 'matcher', coverage: 1, modelMs: null, unreadWords: [], readNotes: [] };
    const pistol = await matchDetailed('pistol', { embed: deps.embed });
    return { ...fromMatcher(pistol), coverage: 1 };
  }

  const detail = await matchDetailed(text, { previous, embed: deps.embed });
  const confidentAt = deps.confidentAt ?? DEFAULT_CONFIDENT_AT;
  const confident = confidentAt > 0 && detail.coverage >= confidentAt;
  if (!deps.model?.ready || confident) return fromMatcher(detail);

  const { tags, ms } = await askModel(deps.model, text, previous, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  if (!tags) return fromMatcher(detail, ms);
  // The model's tags are the ladder's rung before a guess: they read what the matcher only guessed at.
  const plain = await matchDetailed(text, { previous, embed: deps.embed, guess: false });
  const readNotes = [...plain.readNotes.filter((n) => !n.endsWith('→ a theme')), 'the rest read by the model'];
  return { recipe: finish(mergeTags(plain, tags, previous)), via: 'model', coverage: plain.coverage, modelMs: ms, unreadWords: [], readNotes, asked: askedOf(plain) };
}

/**
 * Turns the player's text (and, for a change, the current gun) into a recipe.
 * Never throws: if everything else fails the result is the previous gun or the starter.
 */
export async function interpret(text: string, previous: Recipe | undefined, deps: InterpretDeps): Promise<InterpretResult> {
  const start = performance.now();
  let result: Outcome;
  try {
    const d = isObj(deps) ? deps : {};
    const typed = cut(typeof text === 'string' ? text.trim() : '', MAX_TEXT);
    // Misspelt words are read as the words they stand for, everywhere (matcher.correctSpelling): a typo builds
    // exactly what its right spelling builds. The rows keep the words as typed.
    const spelt = typed !== '' ? await correctSpelling(typed) : { text: typed, fixes: [] };
    result = await run(spelt.fixes.length > 0 ? spelt.text : text, previous, d);
    const t = spelt.text;
    if (t !== '') result = await withReadback(result, t, isObj(previous) ? finish(previous) : undefined, d);
    if (t !== '' && isObj(previous)) result = sayReplaced(result, t, finish(previous));
    if (t !== '') {
      const before = isObj(previous) ? finish(previous) : undefined;
      result = sayTwin(sayLaser(sayUnits(sayVibe(sayObject(sayCreature(result), before)), before), t), t);
    }
    if (spelt.fixes.length > 0) result = asTyped(result, typed, spelt.fixes);
    delete result.detail;
  } catch {
    result = { recipe: finish(isObj(previous) ? previous : STARTER), via: 'matcher', coverage: 0, modelMs: null, unreadWords: [], readNotes: [] };
  }
  return { ...result, ms: performance.now() - start };
}
