// interpret(): the one call the game makes to turn typed text into a recipe. The
// matcher always reads the text first. When it read the text confidently, its gun is
// the answer; otherwise the language model (when loaded) picks a few tags that are
// merged over the matcher's reading. Any model failure leaves the matcher's gun.

import { LIMITS, STARTER, normalize, type Recipe } from '../recipe/schema';
import { describe } from '../recipe/describe';
import { lostIdeas, nameWithout } from './replaced';
import { creatureSaid } from './creatures';
import type { Budget } from '../balance/ledger';
import { LASER_SHOTS, correctSpelling, genericName, withoutRename, knowsWord, isThingWord, matchDetailed, type Embedder, type MatchDetail, type SpellFix } from './matcher';
import { readBack, type ReadSpan } from './readback';
import { EFFECT_FLIGHTS, unitOf, unitSaid, unitsOf, wordsOf } from './trace';
import type { StatKey } from './stats';
import type { GunModel } from './model';
import { canonCounts, composeFixes, type CountFix } from './numbers';
import { blankLooks, canonSpeed, type Blanked } from './adjectives';
import { canonAmmo, canonModels, canonSayings } from './ammo';
import { mergeTags, parseTags, withDescriptions, type TagRead } from './tags';
import { typedName } from './typedname';
import { EFFECT_ADJ } from './name';
import { chatterRows, isChatter, questionRows } from './chatter';
import { inWordList } from './words';
import { isWeaponNoun, negatedRows, readNegations, withoutNegated, type Negated } from './negation';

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

/** A row's parts that are numbers a thing's nature set (the nature says them in words instead). */
const NATURE_STAT = /^(?:DAMAGE|RATE|FIRE RATE|MAG|MAGAZINE|RANGE|RELOAD|SHOT SPEED)\b.*→|^(?:SMALLER|BIGGER) SHOTS$|^(?:LESS|MORE) KICK$|^STEADY$|^(?:FASTER|SLOWER) SHOTS$/;

/**
 * A fresh gun of a bare thing says on the thing's row how its nature plays (nature.ts): "SPIDER SHOT · SWARM ·
 * FAST · LIGHT · GLUE", "HEAVY · SLOW · HITS HARD · FRIDGE-SHAPED GUN", in place of the numbers it changed.
 */
async function sayNature(o: Outcome, text: string): Promise<Outcome> {
  if (!o.readback) return o;
  const { thingNature } = await import('./concept');
  const t = thingNature(text, o.recipe, o.detail?.archetypeFound ?? false);
  if (!t) return o;
  const built = (x: ReadSpan) => x.status === 'applied' || x.status === 'guess';
  // The thing's row: the one of the thing's own words.
  const stems = t.words.map((w) => w.slice(0, Math.min(4, w.length)));
  const ofThing = (words: string) => words.toLowerCase().split(/[\s-]+/).some((w) => stems.some((s) => w.startsWith(s)));
  const i = o.readback.findIndex((x) => built(x) && ofThing(x.text));
  if (i < 0) return o;
  const flies = o.recipe.projectile.flight.some((f) => f !== 'straight');
  const said = (became: string): string => {
    const guess = / \(guess\)$/.test(became);
    const parts = became.replace(/ \(guess\)$/, '').split(' · ').filter((p) => p !== '' && !NATURE_STAT.test(p)
      // A hopping or bouncing thing does not fly straight; "BOUNCES ONCE" already says it bounces.
      && !(p === 'STRAIGHT' && flies) && !(p === 'BOUNCING' && became.includes('BOUNCES ONCE')));
    // After what it fires and how a creature shot flies ("CAT SHOT · STRAIGHT"); a base line keeps "BASE GUN" with the
    // word after it, which says what the base is.
    let shot = parts.findIndex((p) => / SHOT$/.test(p));
    while (shot >= 0 && ['STRAIGHT', 'HOMING', 'LANDS', 'CHASES'].includes(parts[shot + 1] ?? '')) shot++;
    parts.splice(shot >= 0 ? shot + 1 : parts[0] === 'BASE GUN' ? Math.min(2, parts.length) : 0, 0, ...t.nature.say.split(' · ').filter((p) => !parts.includes(p)));
    return `${parts.join(' · ')}${guess ? ' (guess)' : ''}`;
  };
  const row = o.readback[i]!;
  const readback = o.readback.map((x, k) => (k === i ? { ...x, became: said(x.became) } : x));
  // The budget's line of the same words says it the same way.
  const budget = o.budget ? { ...o.budget, items: o.budget.items.map((it) => (it.words.toLowerCase().replace(/\s*\(base\)$/, '') === row.text.toLowerCase()
    ? { ...it, became: said(it.became) } : it)) } : undefined;
  return { ...o, readback, ...(budget ? { budget } : {}) };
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
    const verb = (x: ReadSpan) => /^(?:shoots?|fires?|shooting|firing|throws?|launch(?:es)?|spits?|sprays?)$/i.test(x.text.trim());
    let row = readback.find((x) => built(x) && !verb(x) && words?.test(x.text)) ?? readback.find((x) => built(x) && !verb(x) && !/^(?:NOT BUILT|FLAVOUR)/.test(x.became));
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
export function asTyped(o: Outcome, typed: string, fixes: readonly (SpellFix | CountFix)[]): Outcome {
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
  const readback0 = o.readback?.map((x) => {
    const start = back(x.start, false);
    const end = Math.max(start, back(x.end, true));
    const text = typed.slice(start, end);
    return { ...x, start, end, text, ...(text !== x.text ? { read: x.text } : {}) };
  });
  // Rows a rewrite folded onto the same typed words: the one that says something stays.
  const readback1 = readback0?.filter((x, i) => !readback0.some((y, j) => j !== i && y.start === x.start && y.end === x.end
    && (x.status === 'filler' || /^PART OF\b/.test(x.became)) && !(y.status === 'filler' || /^PART OF\b/.test(y.became))));
  // A word typed as two ("icebullets", "shotgunpistol"), or one read as two ("balls": "ball launcher"), is one row
  // that says what both did, the base first.
  const sorted = readback1 ? [...readback1].sort((a, b) => a.start - b.start || b.end - a.end) : undefined;
  const merged: ReadSpan[] = [];
  for (const x of sorted ?? []) {
    const prev = merged.at(-1);
    if (prev && x.start < prev.end && !(x.start === prev.start && x.end === prev.end) && prev.status !== 'filler' && x.status !== 'filler') {
      const start = Math.min(prev.start, x.start), end = Math.max(prev.end, x.end);
      merged[merged.length - 1] = { ...prev, start, end, text: typed.slice(start, end), status: prev.status === 'applied' || x.status === 'applied' ? 'applied' : prev.status,
        became: [...new Set([x, prev].sort(rowOrder)
          .flatMap((y) => y.became.split(' · ')).filter((p) => p !== '' && !/^(?:ALREADY SAID|PART OF\b|JOINS WORDS)/.test(p)))].join(' · ') };
    } else merged.push(x);
  }
  const readback2 = sorted ? merged : undefined;
  const readback = readback2?.flatMap((x) => {
    const same = readback2.filter((y) => y.start === x.start && y.end === x.end);
    if (same.length < 2) return [x];
    if (same[0] !== x) return [];
    const said = same.filter((y) => y.status === 'applied' || y.status === 'guess');
    if (said.length === 0) return [x];
    const parts = [...new Set([...said].sort(rowOrder)
      .flatMap((y) => y.became.split(' · ')).filter((p) => p !== '' && !/^(?:ALREADY SAID|PART OF\b)/.test(p)))];
    return [{ ...said[0]!, became: parts.join(' · ') }];
  });
  const swapWords = (s: string): string => fixes.reduce((a, f) => a.replace(new RegExp(`\\b${f.to.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), f.from), s);
  // A budget row of part of a rewritten count ("13" of "13-barrel") is the row of all of it ("thirteen barrel").
  const wholeWord = (s: string): string => fixes.find((f) => (('note' in f && f.note) || (f.to.includes(' ') && !f.from.includes(' ')))
    && f.to.toLowerCase().split(/[\s-]+/).includes(s.toLowerCase()))?.from ?? swapWords(s);
  // Each word of a priced phrase as typed ("bouncy ball" of "bouncy balls" read as "bouncy ball launcher").
  const whole = (s: string): string => {
    const one = wholeWord(s);
    if (one !== s || !/\s/.test(s)) return one;
    const ws = s.split(/\s+/).map((w) => wholeWord(w));
    return ws.filter((w, i) => w !== ws[i - 1]).join(' ');
  };
  const items0 = o.budget ? o.budget.items.map((it) => ({ ...it, words: whole(it.words) })) : [];
  // Two rows of the same words are one.
  const items: typeof items0 = [];
  for (const it of items0) {
    const same = items.find((x) => x.words.toLowerCase() === it.words.toLowerCase() && !x.base && !it.base);
    if (same) { same.cost += it.cost; same.share += it.share; } else items.push({ ...it });
  }
  const budget = o.budget ? { ...o.budget, items } : undefined;
  const notes = fixes.filter((f) => !('repeat' in f)).map((f) => ('note' in f && f.note ? `${f.from}: read as ${f.note}` : `${f.from}: read as "${f.to}" (a typo)`));
  return { ...o, ...(readback ? { readback } : {}), ...(budget ? { budget } : {}), readNotes: [...notes, ...o.readNotes.filter((n) => !notes.includes(n))] };
}

/**
 * Rows folded into one, in the order their parts are said: a count first (the start cap reads it there), then the
 * base, then the rest.
 */
function rowOrder(a: ReadSpan, b: ReadSpan): number {
  const rank = (x: ReadSpan) => (/SHOTS \d+ → \d+|×\d+ NOW|\d+ PER SHOT/.test(x.became) ? 0 : /^BASE GUN\b/.test(x.became) ? 1 : 2);
  return rank(a) - rank(b);
}

/**
 * A word typed again ("tiny tiny tiny"): one row over all of it that says how many times ("TINY ×3 · SMALLER SHOTS"),
 * or that it was said already when it built nothing more.
 */
function sayRepeats(o0: Outcome, fixes: readonly CountFix[], typed: string): Outcome {
  const o = sayMadeOf(o0, fixes);
  const reps = fixes.filter((f) => f.repeat);
  if (reps.length === 0 || !o.readback) return o;
  let readback = o.readback.map((x) => ({ ...x }));
  for (const f of reps) {
    const word = f.to.replace(/^very\s+/, '').toUpperCase();
    const over = readback.filter((x) => x.start >= f.start && x.end <= f.end);
    const main = over.find((x) => x.status === 'applied' || x.status === 'guess') ?? over.find((x) => x.status !== 'filler') ?? over[0];
    const tag = `${word} ×${f.repeat}`;
    if (!main) {
      readback.push({ text: typed.slice(f.start, f.end), start: f.start, end: f.end, status: 'merged', became: `${tag} · ALREADY SAID` });
    } else {
      main.start = f.start; main.end = f.end; main.text = typed.slice(f.start, f.end);
      main.became = main.status === 'filler' || main.became === '' ? `${tag} · ALREADY SAID` : `${tag} · ${main.became}`;
      if (main.status === 'filler') main.status = 'merged';
    }
    readback = readback.filter((x) => !(x !== main && x.start >= f.start && x.end <= f.end));
  }
  readback.sort((a, b) => a.start - b.start);
  // The budget's row of the word is the row of all of it.
  const budget = o.budget ? { ...o.budget, items: o.budget.items.map((it) => {
    const f = reps.find((r) => [r.to, r.to.replace(/^very\s+/, '')].includes(it.words.toLowerCase()));
    return f ? { ...it, words: typed.slice(f.start, f.end) } : it;
  }) } : undefined;
  return { ...o, readback, ...(budget ? { budget } : {}) };
}

/** Name words that only say "a gun". */
const NAME_GENERIC = /^(?:gun|launcher|blaster|shooter|caller|thrower|spitter|lobber|weapon)$/i;
/** Quality phrases that are never part of a name ("Never Reloads Laser"). */
const NAME_QUALITY = /\b(?:never|always|no)\s+(?:reloads?|misses|stops|jams|runs\s+out)\b\s*/gi;
/** Asking words and hedges never name a gun ("Somehow Shooter"). */
const NAME_FILLER = /^(?:how|somehow|maybe|perhaps|probably|possibly|kind|sort|just|please|anyway)$/i;
const titled = (w: string) => w.split(/[\s-]+/).map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');

/**
 * The name keeps the head noun typed: the gun is named for its base word ("laser harpoon" → "Laser Harpoon",
 * "a violin that shoots bees" → "Bee Violin") with at most two words before it, never a quality phrase
 * ("Never Reloads"); a theme word ("monday") names a plain gun ("Monday Gun") and says it is a look only.
 */
function headName(o: Outcome, text: string, previous: Recipe | undefined): Outcome {
  if (previous || !o.readback || withoutRename(text) !== text) return o;
  let name = o.recipe.look.name.replace(NAME_QUALITY, '').split(' ').filter((w) => !NAME_FILLER.test(w)).join(' ').trim() || o.recipe.look.name;
  const rows = [...o.readback].sort((a, b) => a.start - b.start);
  const baseAt = rows.findIndex((x) => /^BASE GUN · /.test(x.became) || /THE GUN ITSELF|-SHAPED GUN\b/.test(x.became));
  if (baseAt >= 0) {
    const base = rows[baseAt]!;
    const said = (base.read ?? base.text).toLowerCase().trim();
    const head = said.split(/\s+/).at(-1)!.replace(/(?:(?<=[sxz]|ch|sh)es|s)$/, '');
    const has = (w: string) => name.toLowerCase().split(/[\s-]+/).some((x) => x === w || x.replace(/s$/, '') === w);
    // A maker's name ("glock") is named as the kind of gun it is (matcher.genericName).
    const brand = genericName(titled(head)) !== titled(head);
    if (head.length >= 3 && !has(head) && !brand && /^[a-z]+$/.test(head) && !/^(?:gun|guns|weapon|thing)$/.test(head)) {
      const mods = name.split(' ').filter((w) => !NAME_GENERIC.test(w) && !/-Shaped$/i.test(w));
      name = [...mods.slice(-2), titled(head)].join(' ');
    }
    // A weapon word before the gun's own ("laser harpoon") says how it looks, and names it.
    const prev = rows[baseAt - 1];
    if (prev && /^[A-Z]+ LOOK · LOOK ONLY$/.test(prev.became) && /^[\s-]*$/.test(text.slice(prev.end, base.start))) {
      const w = titled((prev.read ?? prev.text).toLowerCase().trim());
      if (!name.toLowerCase().includes(w.toLowerCase())) name = `${w} ${name}`.split(' ').slice(-4).join(' ');
    }
  }
  // No weapon named and the gun fires a typed thing the name lost ("a dozen tiny penguins" → not "Freezing Gun").
  const thing = o.recipe.projectile.thing;
  if (baseAt < 0 && thing && /^[a-z ]+$/.test(thing) && text.toLowerCase().includes(thing.split(' ')[0]!) && !name.toLowerCase().includes(thing.split(' ').at(-1)!)) {
    const ws = name.split(' ');
    const head = NAME_GENERIC.test(ws.at(-1)!) ? ws.at(-1)! : 'Gun';
    const mods = ws.filter((w) => !NAME_GENERIC.test(w)).slice(-1);
    name = [...mods, titled(thing), head].join(' ');
  }
  // A gun that IS a thing is named for it, not for what it fires ("Frozen Trombone", "Twin Banjo").
  const obj = o.recipe.look.object;
  if (obj && !o.recipe.look.companion) {
    const ws = name.split(' ');
    if (ws.length > 2 && NAME_GENERIC.test(ws.at(-1)!) && ws.slice(0, -1).some((w) => obj.toLowerCase().split(' ').includes(w.toLowerCase()))) name = ws.slice(0, -1).join(' ');
  }
  if (!o.recipe.look.companion) name = name.replace(/\bCaller$/, 'Launcher');
  let readback = o.readback;
  // A theme ("monday", "regret"): a plain gun, the word its look only.
  let budget = o.budget;
  if (o.recipe.guess && baseAt < 0 && name.split(' ').length === 1 && !NAME_GENERIC.test(name)) {
    const word = name.toUpperCase();
    name = `${name} Gun`;
    readback = readback.map((x) => (/ LOOK \(guess\)$/.test(x.became) ? { ...x, became: x.became.replace(/ LOOK \(guess\)$/, ' · LOOK ONLY (guess)') } : x));
    // The base row says it too: a plain gun with the word's look ("MONDAY · LOOK ONLY").
    if (budget) budget = { ...budget, items: budget.items.map((it) => (it.base ? { ...it, became: `${word} · LOOK ONLY` } : it)) };
  }
  if (name === o.recipe.look.name && readback === o.readback && budget === o.budget) return o;
  const recipe = { ...o.recipe, look: { ...o.recipe.look, name } };
  return { ...o, readback, ...(budget ? { budget } : {}), recipe: { ...recipe, description: describe(recipe) } };
}

/** "glass cannon": a cannon of glass, named and said as typed ("Glass Cannon", "GLASS LOOK · LOOK ONLY"). */
function sayMadeOf(o: Outcome, fixes: readonly CountFix[]): Outcome {
  const looks = fixes.filter((f) => f.look);
  if (looks.length === 0) return o;
  const word = looks[0]!.look!;
  const cap = word.charAt(0).toUpperCase() + word.slice(1);
  const name = o.recipe.look.name.replace(/\bTranslucent\b/, cap);
  const readback = o.readback?.map((x) => (looks.some((f) => x.start === f.start && x.end === f.end) ? { ...x, status: 'applied' as const, became: `${word.toUpperCase()} LOOK · LOOK ONLY`, kind: 'look' as const } : x));
  // Glass of its own never shatters or splits: only words that ask for it do.
  const asked = (o.readback ?? []).some((x) => /shatter|split|shard|splinter|break/i.test(x.text));
  const rules = asked ? o.recipe.rules : o.recipe.rules.filter((r) => r.effect.kind !== 'shatter' && r.effect.kind !== 'split');
  const recipe = finish({ ...o.recipe, rules, look: { ...o.recipe.look, name } });
  const said = asked ? readback : readback?.map((x) => ({ ...x, became: x.became.split(' · ').filter((p) => p !== 'SHATTER' && p !== 'SPLIT').join(' · ') }));
  const budget = asked || !o.budget ? o.budget : { ...o.budget, items: o.budget.items.map((it) => ({ ...it, became: it.became.split(' · ').filter((p) => p !== 'SHATTER' && p !== 'SPLIT').join(' · ') })) };
  return { ...o, recipe: { ...recipe, description: describe(recipe) }, ...(said ? { readback: said } : {}), ...(budget ? { budget } : {}) };
}

/**
 * A pellet gun's barrels say how they fire with its pellets: "5 BARRELS · 8 PELLETS A PULL" (one pull fires all
 * its pellets, from all its barrels), never a count the gun does not fire.
 */
function sayBarrels(o: Outcome): Outcome {
  const e = o.recipe.emitter;
  if (!o.readback || e.kind !== 'spread' || e.count < 2) return o;
  const readback = o.readback.map((x) => {
    const m = /^(\d+) BARRELS?(?: · SMALL CHANGE)?$/.exec(x.became);
    if (!m) return x;
    const head = x.became.replace(/ · SMALL CHANGE$/, '');
    const drawn = o.recipe.look.barrels ?? Number(m[1]);
    return { ...x, became: drawn < Number(m[1]) ? `${head} · ${drawn} MAX · ${e.count} PELLETS` : `${head} · ${e.count} PELLETS A PULL` };
  });
  return { ...o, readback };
}

/**
 * The negated words' rows ("NO EXPLODE · NOT BUILT"), and the gun without what they negate, even a weapon's own
 * (a bazooka that doesn't explode): its rows and its description say it no longer.
 */
function sayNegated(o: Outcome, negs: readonly Negated[], text: string): Outcome {
  const before = o.recipe;
  const recipe = finish(withoutNegated(o.recipe, negs));
  const gone = toName(before).filter((u) => !toName(recipe).includes(u));
  const clean = (became: string) => gone.reduce((b, u) => b.split(' · ').filter((p) => !unitSaid(u).re.test(p)).join(' · '), became);
  // A row left saying nothing once its effect is negated ("lightning shotgun without the lightning") says so.
  const readback = negatedRows((o.readback ?? []).map((x) => {
    if (gone.length === 0) return x;
    const became = clean(x.became);
    return became === '' && x.became !== '' ? { ...x, status: 'merged' as const, became: 'NOT BUILT · NEGATED' } : { ...x, became };
  }), negs, text);
  // Nor is the gun named for what is negated ("Lightning Shotgun" without the lightning).
  const said = new Set(negs.flatMap((n) => n.words.toLowerCase().split(/\s+/)));
  const ws = recipe.look.name.split(' ');
  const kept = ws.filter((w) => !said.has(w.toLowerCase()) && !said.has(w.toLowerCase().replace(/s$/, '')));
  if (kept.length > 0 && kept.length < ws.length) recipe.look = { ...recipe.look, name: kept.join(' ') };
  const cleaned = o.budget && gone.length > 0 ? o.budget.items.map((it) => ({ ...it, became: clean(it.became) })) : undefined;
  // An item left buying nothing goes; its price back to the base gun.
  const empty = (cleaned ?? []).filter((it) => !it.base && it.became === '');
  const refund = empty.reduce((a, it) => a + it.cost, 0);
  const budget = o.budget && cleaned ? { ...o.budget, items: cleaned.filter((it) => !empty.includes(it)).map((it) => (it.base ? { ...it, cost: it.cost + refund } : it)) } : o.budget;
  return { ...o, recipe: { ...recipe, description: describe(recipe) }, readback, ...(budget ? { budget } : {}) };
}

/** What a gun does (not how it looks): two readings with the same are the same gun. */
function gunSig(r: Recipe): string {
  const e = r.emitter, p = r.projectile;
  return JSON.stringify([e.kind, e.count, e.rate, e.magazine, e.spreadDeg, e.reloadS, e.chargeS, e.hands, p.damage, p.size, p.speed, p.lifeS, p.gravity,
    p.flight, p.thing ?? '', r.rules.map((x) => `${x.trigger}:${x.effect.kind}`).sort(), r.look.scale ?? 1, r.look.object ?? '', r.look.companion ?? '', r.look.frame ?? '']);
}

/** `r` wearing the colours (and glow) of `full`, the reading with the describing words: a look-only tint. */
function tinted(r: Recipe, full: Recipe, blanked: readonly Blanked[]): Recipe {
  const looks = blanked.filter((b) => b.cls === 'look');
  const l = { ...r.look, primary: full.look.primary, secondary: full.look.secondary,
    ...(full.look.glow ? { glow: full.look.glow } : {}), ...(full.look.paint ? { paint: full.look.paint } : {}) };
  void looks;
  const out = { ...r, look: l };
  return { ...out, description: describe(out) };
}

/**
 * Each blanked word's row: "PRETTY · LOOK ONLY" (or the reader's own "FLAVOUR ONLY"), an abstract noun its look or
 * "NOT BUILT · JUSTICE", a person "FLAVOUR ONLY · \"GRANDPA\"". An abstract noun, a person or a question word never
 * names a gun when anything else was typed.
 */
function sayBlanked(o: Outcome, blanked: readonly Blanked[], text: string): Outcome {
  const old = o.readback ?? [];
  const own = (b: Blanked) => old.find((x) => x.start <= b.start && x.end >= b.end && x.end - x.start <= b.end - b.start + 1);
  const inBlank = (p: number) => blanked.some((b) => p >= b.start && p < b.end);
  const wordsOf = (x: ReadSpan) => [...text.slice(x.start, x.end).matchAll(/[A-Za-z']+/g)].map((m) => x.start + m.index!);
  const named = (x: ReadSpan) => /^(?:NAME ONLY|SMALL CHANGE)\b/.test(x.became) && wordsOf(x).some(inBlank);
  const rows = old.filter((x) => !blanked.some((b) => x.start >= b.start && x.end <= b.end) && !(wordsOf(x).length > 0 && wordsOf(x).every(inBlank)) && !named(x));
  // The other words of a name-only row that goes are each said as what they are: a look ("cheap").
  for (const x of old.filter(named)) {
    for (const m of text.slice(x.start, x.end).matchAll(/[A-Za-z']+/g)) {
      const at = x.start + m.index!;
      if (inBlank(at) || /^(?:gun|guns|weapon|a|an|the)$/i.test(m[0])) continue;
      rows.push({ text: m[0], start: at, end: at + m[0].length, status: 'applied', became: `${m[0].toUpperCase()} · LOOK ONLY`, kind: 'look' });
    }
  }
  for (const b of blanked) {
    const W = b.word.toUpperCase();
    const mine = own(b);
    // The reader's own NOT BUILT or FLAVOUR row stays; an abstract noun's own look too ("DOOM LOOK").
    const keep = mine && b.cls !== 'filler' && (mine.status === 'unknown' || /^(?:FLAVOUR ONLY|NOT BUILT)/.test(mine.became) || (b.cls === 'abstract' && /^[A-Z ]+ LOOK$/.test(mine.became)));
    rows.push(keep ? mine! : b.said ? { text: text.slice(b.start, b.end), start: b.start, end: b.end, status: 'applied', became: `${W} LOOK · ${b.said}`, kind: 'look' }
      : b.cls === 'look' || b.cls === 'theme' ? { text: text.slice(b.start, b.end), start: b.start, end: b.end, status: 'applied', became: `${W} · LOOK ONLY`, kind: 'look' }
      : b.cls === 'abstract' ? { text: text.slice(b.start, b.end), start: b.start, end: b.end, status: 'unknown', became: `NOT BUILT · ${W}` }
        : b.cls === 'filler' ? { text: text.slice(b.start, b.end), start: b.start, end: b.end, status: 'filler', became: '' }
          : { text: text.slice(b.start, b.end), start: b.start, end: b.end, status: 'merged', became: `FLAVOUR ONLY · "${W}"` });
  }
  // The effect what it is made of brings is said on its own row only ("ICE LOOK · FREEZE", not on the sword's too).
  for (const b of blanked) {
    if (!b.said) continue;
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i]!;
      if (x.start === b.start || (x.status !== 'applied' && x.status !== 'guess')) continue;
      const parts = x.became.split(' · ');
      const kept = parts.filter((p) => p !== b.said);
      if (kept.length !== parts.length) rows[i] = { ...x, became: kept.join(' · ') || 'LOOK' };
    }
  }
  rows.sort((a, b) => a.start - b.start);
  // A plain gun is named for its first describing word ("pretty" → "Pretty Gun"), never for an abstract word or a person.
  const first = blanked.find((b) => b.cls === 'look' || b.cls === 'theme')?.word;
  const gone = new Set(blanked.filter((b) => b.cls !== 'look' && b.cls !== 'theme').map((b) => b.word));
  // A look word's own look part said on another word's row ("giant" GLOWS for "glowing") goes with it.
  if (blanked.some((b) => /glow/.test(b.word))) {
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i]!;
      if (/glow/i.test(x.text) || !/\bGLOWS\b/.test(x.became)) continue;
      rows[i] = { ...x, became: x.became.split(' · ').filter((p) => p !== 'GLOWS').join(' · ') || 'LOOK' };
    }
  }
  const ws = o.recipe.look.name.split(' ');
  const kept = ws.filter((w) => !gone.has(w.toLowerCase()) && !gone.has(w.toLowerCase().replace(/s$/, '')));
  let name = kept.length === ws.length ? o.recipe.look.name : kept.length === 0 || NAME_GENERIC.test(kept.join(' ')) ? 'Gun' : kept.join(' ');
  // A name of describing words only ("Cool") names no gun: "Cool Gun".
  if (first && (name === 'Gun' || name.split(' ').every((w) => blanked.some((b) => b.word === w.toLowerCase())))) name = `${titled(first)} Gun`;
  const VES_SINGULAR: Readonly<Record<string, string>> = { knives: 'knife', wolves: 'wolf', leaves: 'leaf', loaves: 'loaf', shelves: 'shelf', elves: 'elf', scarves: 'scarf', hooves: 'hoof', dwarves: 'dwarf' };
  // What it is made of names it ("pistol made of cheese": "Cheese Pistol").
  const made = blanked.find((b) => b.madeOf)?.word;
  if (made && !name.toLowerCase().includes(made.replace(/([^s])s$/, '$1'))) {
    const named = `${made.split(' ').map((w) => titled(/ves$/.test(w) && VES_SINGULAR[w] ? VES_SINGULAR[w]! : /[^s]s$/.test(w) ? w.slice(0, -1) : w)).join(' ')} ${name}`;
    if (named.split(' ').length <= 4 && named.length <= 28) name = named;
  }
  if (name !== o.recipe.look.name) {
    const was = o.recipe.look.name.toLowerCase();
    const recipe = { ...o.recipe, look: { ...o.recipe.look, name } };
    const budget = o.budget ? { ...o.budget, items: o.budget.items.map((it) => (it.base && (it.words.toLowerCase() === 'gun' || it.words.toLowerCase() === was) ? { ...it, words: recipe.look.name.toLowerCase() } : it)) } : undefined;
    return { ...o, readback: rows, recipe: { ...recipe, description: describe(recipe) }, ...(budget ? { budget } : {}) };
  }
  // The base row's words keep no filler ("cool gun please": "cool gun").
  const fillers = new Set(blanked.filter((b) => b.cls === 'filler' || b.cls === 'person').map((b) => b.word));
  if (o.budget && fillers.size > 0) {
    const budget = { ...o.budget, items: o.budget.items.map((it) => (it.base ? { ...it, words: it.words.split(/\s+/).filter((w) => !fillers.has(w.toLowerCase())).join(' ') || it.words } : it)) };
    return { ...o, readback: rows, budget };
  }
  return { ...o, readback: rows };
}

/** Speed words on the shots ("fast bullets") say the shots' speed, never a range: "FASTER SHOTS". */
const SHOT_SPEED = /^(?:fast|faster|quick|quicker|rapid|speedy|swift|hasty|zippy|snappy|supersonic|hypersonic|slow|slower|sluggish|lazy)\s+(?:bullets?|shots?|rounds?|projectiles?|ammo|pellets?|slugs?|darts?|arrows?|bolts?|missiles?|rockets?|lasers?|beams?|balls?|orbs?|shells?)$/i;
function sayShotSpeed(o: Outcome, text: string): Outcome {
  if (!o.readback) return o;
  let changed = false;
  const readback = o.readback.map((x) => {
    const m = SHOT_SPEED.exec(x.text.trim()) ?? SHOT_SPEED.exec(`${x.text.trim()} ${/^\s+(\S+)/.exec(text.slice(x.end))?.[1] ?? ''}`);
    if (!m || !/RANGE/.test(x.became)) return x;
    changed = true;
    const slow = /^(?:slow|slower|sluggish|lazy)/i.test(x.text.trim());
    return { ...x, became: x.became.split(' · ').map((p) => (/^RANGE /.test(p) ? (slow ? 'SLOWER SHOTS' : 'FASTER SHOTS') : p)).join(' · ') };
  });
  // The ammo word never names the gun ("Fast Bullets Pistol" is a pistol).
  const name = changed ? o.recipe.look.name.replace(/\s*\b(?:Fast|Faster|Quick|Slow|Slower)(?:\s+(?:Bullets?|Shots?|Rounds?|Ammo|Pellets?))?\b/g, '').trim() || 'Gun' : o.recipe.look.name;
  if (!changed && name === o.recipe.look.name) return o;
  const recipe = { ...o.recipe, look: { ...o.recipe.look, name } };
  return { ...o, readback, recipe: { ...recipe, description: describe(recipe) } };
}

/** A row "HOMING LOOK" of an effect word whose effect the gun has (a missile launcher's own homing) says the effect. */
function sayOwnUnits(o: Outcome): Outcome {
  if (!o.readback) return o;
  const r = finish(o.recipe);
  // A weapon's own effects too (a rocket launcher's blast): "explosive rockets" says EXPLODE, not a look.
  const units = [...new Set([...toName(r), ...r.rules.map((x) => unitOf(x))])];
  let changed = false;
  const readback = o.readback.map((x) => {
    const m = /^([A-Z' -]+) LOOK$/.exec(x.became);
    if (!m || x.status !== 'applied') return x;
    const u = units.find((u0) => { const w = wordsOf(u0); return w !== undefined && new RegExp(w.source, 'i').test(x.text); });
    if (!u) return x;
    changed = true;
    return { ...x, became: unitSaid(u).say };
  });
  return changed ? { ...o, readback } : o;
}

/**
 * A gun fires one kind of thing. A thing word that is not what it fires ("bomb" and "bees" beside "rocket") never
 * claims the shot: its row says only what of its own was built (the bees' POISON), else it is NOT BUILT, its price
 * going back to the base gun.
 */
function sayOneShot(o: Outcome, text: string): Outcome {
  const thing = (o.recipe.projectile.thing ?? '').toLowerCase();
  if (!o.readback || thing === '') return o;
  const heads = thing.split(/\s+/).map((t) => t.slice(0, Math.min(4, t.length)));
  const isMine = (text: string) => text.toLowerCase().split(/[\s-]+/).some((w) => heads.some((h) => w.startsWith(h)));
  const shotOf = (x: ReadSpan) => x.became.split(' · ').some((p) => / SHOT$/.test(p));
  if (!o.readback.some((x) => isMine(x.text) && (x.status === 'applied' || x.status === 'guess'))) return o;
  const r = finish(o.recipe);
  const must = [...toName(r), ...r.rules.map((x) => unitOf(x))].map((u) => unitSaid(u).re);
  const gone: string[] = [];
  const changed: Map<string, string> = new Map();
  const readback = o.readback.map((x) => {
    if ((x.status !== 'applied' && x.status !== 'guess') || isMine(x.text) || /^BASE GUN\b/.test(x.became) || /SHAPED GUN|THE GUN ITSELF/.test(x.became)) return x;
    if (o.recipe.look.object && x.text.toLowerCase().includes(o.recipe.look.object.split(' ')[0]!)) return x;
    // "a tuba that shoots notes": the thing before "shoots" is the gun itself, never NOT BUILT.
    if (/^\s+(?:that\s+|which\s+)?(?:shoots?|fires?|spits?|throws?|launch(?:es)?|sprays?)\b/i.test(text.slice(x.end))) return x;
    const word = x.text.trim().toLowerCase();
    if (/BARREL|×\d|LATER|NOT BUILT/.test(x.became)) return x;
    if (!shotOf(x) && !(/^[a-z]+$/.test(word) && isThingWord(word) && /^(?:SMALLER|BIGGER) SHOTS$|→/.test(x.became.split(' · ')[0] ?? ''))) return x;
    const kept = x.became.replace(/ \(guess\)$/, '').split(' · ').filter((p) => !/ SHOT$/.test(p) && must.some((re) => re.test(p)));
    if (kept.length > 0) { changed.set(word, kept.join(' · ')); return { ...x, became: kept.join(' · ') }; }
    gone.push(word);
    return { ...x, status: 'unknown' as const, became: `NOT BUILT · ${word.toUpperCase()} · ONE SHOT KIND` };
  });
  if (gone.length === 0 && changed.size === 0) return o;
  let budget = o.budget;
  if (budget) {
    const drop = budget.items.filter((it) => !it.base && gone.includes(it.words.toLowerCase()));
    const freed = drop.reduce((a, it) => a + it.cost, 0);
    budget = { ...budget, items: budget.items.filter((it) => !drop.includes(it)).map((it) => (it.base ? { ...it, cost: it.cost + freed }
      : changed.has(it.words.toLowerCase()) ? { ...it, became: changed.get(it.words.toLowerCase())! } : it)) };
  }
  return { ...o, readback, ...(budget ? { budget } : {}) };
}

/** Ammo and count words never name a gun ("Bullets Shot Gun", "Twenty Gun", "Per Pistol"): they are said on their rows. */
const NAME_AMMO = /^(?:shot|shots|bullet|bullets|round|rounds|shell|shells|per|ammo|magazines?|mags?|clips?|pellets?|projectiles?|dozen|couple|once|time|times|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred|thousand|million)$/i;
function nameWithoutAmmo(o: Outcome, typed: string): Outcome {
  // A count the reader named the gun for ("Quad Gun" for "4 pellets each pull") that was not typed as that word.
  const multi = /^(?:double|triple|quad|quadruple|quintuple|multi)$/i;
  const ws = o.recipe.look.name.split(' ').filter((w) => !multi.test(w) || new RegExp(`\\b${w}`, 'i').test(typed));
  // The gun's thing ("Shell Launcher" firing shells) keeps its name.
  const thing = (o.recipe.projectile.thing ?? '').toLowerCase();
  const kept = ws.filter((w, i) => !NAME_AMMO.test(w) || (thing !== '' && thing.includes(w.toLowerCase().replace(/s$/, '')))
    // "7 Shotguns": a count of guns held is the name's own.
    || (/^(?:\d+|two|three|four|five|six|seven|eight)$/i.test(w) && /s$/i.test(ws[i + 1] ?? '') && !NAME_AMMO.test(ws[i + 1] ?? '')));
  // A lone gun word ("Weapon", "Firearm", "Shooter") is the plain gun: "Gun".
  if (kept.length === 1 && /^(?:weapon|weapons|firearm|gat|shooter|blaster|boomstick)$/i.test(kept[0]!) && !/\bblaster|boomstick\b/i.test(typed)) kept[0] = 'Gun';
  if (kept.join(' ') === o.recipe.look.name) return o;
  const name = kept.length === 0 || NAME_GENERIC.test(kept.join(' ')) ? (kept.length === 1 ? kept[0]! : 'Gun') : kept.join(' ');
  const was = o.recipe.look.name.toLowerCase();
  const recipe = { ...o.recipe, look: { ...o.recipe.look, name } };
  const budget = o.budget ? { ...o.budget, items: o.budget.items.map((it) => (it.base && it.words.toLowerCase() === was ? { ...it, words: name.toLowerCase() } : it)) } : undefined;
  return { ...o, recipe: { ...recipe, description: describe(recipe) }, ...(budget ? { budget } : {}) };
}

/** An effect's name word the reader chose ("Venomous") said as the word typed for it ("Poisonous Pistol"). */
function effectNamedAsTyped(o: Outcome, typed: string): Outcome {
  const said = new Set(typed.toLowerCase().split(/[^a-z]+/));
  const ws = o.recipe.look.name.split(' ');
  let changed = false;
  const out = ws.map((w) => {
    const lw = w.toLowerCase();
    if (said.has(lw)) return w;
    const unit = (Object.entries(EFFECT_ADJ) as [string, string][]).find(([, adj]) => adj === w)?.[0];
    const re = unit ? wordsOf(unit) : undefined;
    // Only a describing word typed for it ("poisonous", "toxic"), never a verb ("freezes") or a slip ("freezign").
    const t = re ? typed.split(/[^A-Za-z]+/).find((x) => x.length > 2 && /(?:ous|ic|y|al|ive|ful)$/i.test(x) && knowsWord(x.toLowerCase())
      && new RegExp(`^(?:${re.source})$`, 'i').test(x)) : undefined;
    if (!t) return w;
    changed = true;
    return titled(t.toLowerCase());
  });
  if (!changed) return o;
  const recipe = { ...o.recipe, look: { ...o.recipe.look, name: out.join(' ') } };
  return { ...o, recipe: { ...recipe, description: describe(recipe) } };
}

/** A word read as another ("heavy" as "powerful") names the gun as typed ("Heavy Pistol"). */
function namedAsTyped(o: Outcome, fixes: readonly CountFix[]): Outcome {
  let name = o.recipe.look.name;
  for (const f of fixes) if (f.note && /^[a-z]+$/.test(f.to)) name = name.replace(new RegExp(`\\b${titled(f.to)}\\b`), titled(f.from));
  // A phrase read for a word ("slow" as "slower fire rate") never names the gun in the reading's words.
  for (const f of fixes) if (f.note && /\s/.test(f.to) && /rate$/.test(f.to)) name = name.replace(new RegExp(`\\b${f.to.split(' ').slice(0, 2).map(titled).join(' ')}(?: Rate)?\\b`), titled(f.from));
  if (name === o.recipe.look.name) return o;
  const recipe = { ...o.recipe, look: { ...o.recipe.look, name } };
  return { ...o, recipe: { ...recipe, description: describe(recipe) } };
}

/** Row parts that move one stat, each way: never both on one gun's rows. */
const BOTH_WAYS: readonly { up: RegExp; down: RegExp }[] = [
  { up: /^(?:BIGGER SHOTS|DRAWN BIGGER)$/, down: /^(?:SMALLER SHOTS|DRAWN SMALLER)$/ },
];
/** Words that ask a size outright: their row wins over a size a thing brought. */
const SIZE_WORD = /\b(?:tiny|small|smaller|little|mini|micro|big|bigger|huge|giant|enormous|massive|large|mega|colossal|gigantic)\b/i;

/**
 * No two rows move the same stat opposite ways ("BIGGER SHOTS" on "enormous" and "DRAWN SMALLER" on "bullet"): the row
 * of a word that asks the size outright says it (the last such word typed), the other row drops that part.
 */
function oneWay(o: Outcome, text: string): Outcome {
  if (!o.readback) return o;
  let readback = o.readback;
  for (const { up, down } of BOTH_WAYS) {
    const has = (re: RegExp) => readback.filter((x) => x.became.split(' · ').some((p) => re.test(p.replace(/ \(guess\)$/, ''))));
    const ups = has(up), downs = has(down);
    if (ups.length === 0 || downs.length === 0) continue;
    const asked = [...ups, ...downs].filter((x) => SIZE_WORD.test(x.text)).sort((a, b) => a.start - b.start).at(-1);
    const keepUp = asked ? ups.includes(asked) : ups[0]!.start > downs[0]!.start;
    const drop = keepUp ? down : up;
    readback = readback.map((x) => {
      const parts = x.became.split(' · ');
      const kept = parts.filter((p) => !drop.test(p.replace(/ \(guess\)$/, '')));
      return kept.length === parts.length ? x : { ...x, became: kept.join(' · ') || 'LOOK' };
    });
  }
  void text;
  return readback === o.readback ? o : { ...o, readback };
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
    // Counts said any way ("quintuple barrel", "thirteen", "two-barrel") are read as the one form the reader
    // reads exactly (numbers.ts), and a word typed again ("tiny tiny tiny") once, more strongly.
    // A gun's model name ("AK-47", "MP5") is the kind of gun it is, before its number is read as a count (ammo.ts).
    const said0 = canonSayings(typed);
    const models0 = canonModels(said0.text);
    const models = { text: models0.text, fixes: composeFixes(said0.fixes, models0.fixes) as CountFix[] };
    const counted1 = canonCounts(models.text);
    const counted0 = { text: counted1.text, fixes: composeFixes(models.fixes, counted1.fixes) as CountFix[] };
    // A speed word on the gun is its fire rate ("speedy pistol"), said the reader's way (adjectives.ts).
    const sped = isObj(previous) ? { text: counted0.text, fixes: [] } : canonSpeed(counted0.text);
    const counted = { text: sped.text, fixes: composeFixes(counted0.fixes, sped.fixes) as CountFix[] };
    const spelt0 = counted.text !== '' ? await correctSpelling(counted.text) : { text: counted.text, fixes: [] };
    const spelt1 = { text: spelt0.text, fixes: composeFixes(counted.fixes, spelt0.fixes) };
    // A lone ammo noun is fired from its launcher ("homing missiles": a missile launcher) (ammo.ts), read on the words
    // spelt right ("homeing misiles").
    const ammo = isObj(previous) ? { text: spelt1.text, fixes: [] } : canonAmmo(spelt1.text);
    const spelt = { text: ammo.text, fixes: composeFixes(spelt1.fixes as CountFix[], ammo.fixes) };
    // A question or a greeting that names nothing a gun is made of: the plain default gun, every word NOT BUILT.
    if (!isObj(previous) && isChatter(spelt.text)) {
      const plain = await withReadback(await run('gun', undefined, d), 'gun', undefined, d);
      const recipe = finish({ ...plain.recipe, look: { ...plain.recipe.look, name: 'Gun' } });
      delete plain.detail;
      return { ...plain, recipe: { ...recipe, description: describe(recipe) }, readback: chatterRows(typed), ms: performance.now() - start };
    }
    // What a negation negates is not read at all ("not a pistol, a bazooka", "doesn't explode"): blanked, and said
    // on a row of its own (negation.ts).
    const neg = readNegations(spelt.text);
    // Nothing left once the negated words go ("not a pistol"): the plain default gun, its base row says so.
    if (neg.negs.length > 0 && !isObj(previous) && !/[\p{L}\d]/u.test(neg.text)) neg.text = `gun${neg.text.slice(3)}`;
    // Describing words with no stat of their own, abstract nouns and people in a sentence are read as nothing (adjectives.ts):
    // blanked, said on rows of their own, the gun tinted by them.
    const kb = await import('./concepts/knowledge');
    const looks = isObj(previous) || (d as InterpretDeps).model?.ready ? { text: neg.text, blanked: [] as Blanked[] } : blankLooks(neg.text,
      (w) => isThingWord(w) || kb.lookup(w, 'n')?.stem === w, (ph) => kb.lookup(ph, 'n') !== undefined);
    result = await run(neg.negs.length > 0 ? neg.text : spelt.fixes.length > 0 ? spelt.text : text, previous, d);
    if (looks.blanked.length > 0) {
      const plainText = /[\p{L}\d]/u.test(looks.text) ? looks.text : `gun${looks.text.slice(3)}`;
      const plain = await run(plainText, previous, d);
      // Only when the words did something beyond a look (a stat, an effect, a thing) is the reading without them taken,
      // wearing their tint; either way each says on its row that it is a look only.
      if (gunSig(result.recipe) !== gunSig(plain.recipe) || looks.blanked.some((b) => b.madeOf)) {
        neg.text = plainText;
        let recipe = tinted(plain.recipe, result.recipe, looks.blanked);
        // What it is made of brings its look and at most its one obvious effect ("a sword made of ice" freezes), never its shot.
        for (const b of looks.blanked) {
          if (!b.madeOf) continue;
          const own = (await run(b.word, undefined, d)).recipe.rules.find((x) => x.of !== 'arch' && !recipe.rules.some((y) => y.effect.kind === x.effect.kind));
          if (!own || recipe.rules.length >= LIMITS.maxRules) continue;
          recipe = finish({ ...recipe, rules: [...recipe.rules, { ...own, of: 'thing' as const }] });
          b.said = unitSaid(unitOf(own)).say;
        }
        result = { ...plain, recipe: { ...recipe, description: describe(recipe) } };
      }
    }
    // A negated weapon is never the base, even when what is left names no weapon ("not a pistol, something cool").
    if (neg.negs.length > 0 && !isObj(previous) && neg.negs.some((n) => n.units.length === 0 && n.words.split(/\s+/).some((w) => isWeaponNoun(w)
      && new RegExp(`\\b${w.replace(/s$/, '')}`, 'i').test(`${result.recipe.look.name} ${result.recipe.look.frame ?? ''}`)))) {
      const plain = await run(`${neg.text} gun`, previous, d);
      result = { ...plain, recipe: finish({ ...plain.recipe, look: { ...plain.recipe.look, frame: undefined, name: plain.recipe.look.name.replace(/\b(?:Pistol)\b/, 'Gun') } }) };
    }
    const t = neg.text;
    if (t !== '') result = await withReadback(result, t, isObj(previous) ? finish(previous) : undefined, d);
    if (t !== '' && isObj(previous)) result = sayReplaced(result, t, finish(previous));
    if (t !== '') {
      const before = isObj(previous) ? finish(previous) : undefined;
      result = headName(sayBarrels(sayTwin(sayLaser(sayUnits(sayVibe(sayObject(sayCreature(result), before)), before), t), t)), t, before);
      if (!before) result = await sayNature(result, t);
      // A new gun is named in the player's own words, nothing else (typedname.ts).
      if (!before && withoutRename(t) === t && result.via !== 'model') {
        const name = typedName(result.recipe.look.name, t, result.recipe, result.readback ?? []);
        if (name !== result.recipe.look.name) {
          const old = result.recipe.look.name.toLowerCase();
          const recipe = { ...result.recipe, look: { ...result.recipe.look, name } };
          // The base row named for the old name says the new one.
          const budget = result.budget ? { ...result.budget, items: result.budget.items.map((it) => (it.base && it.words.toLowerCase() === old ? { ...it, words: name.toLowerCase() } : it)) } : undefined;
          result = { ...result, recipe: { ...recipe, description: describe(recipe) }, ...(budget ? { budget } : {}) };
        }
      }
    }
    if (neg.negs.length > 0) result = sayNegated(result, neg.negs, spelt.text);
    if (looks.blanked.length > 0) result = sayBlanked(result, looks.blanked, spelt.text);
    // "twin pistols" read as "akimbo pistols" is named as typed ("Twin Pistol").
    const akimbo = said0.fixes.filter((f) => f.to === 'akimbo' || f.to === 'minigun');
    result = sayOneShot(sayOwnUnits(namedAsTyped(sayShotSpeed(oneWay(result, spelt.text), spelt.text), [...sped.fixes, ...akimbo])), spelt.text);
    if (!isObj(previous)) result = effectNamedAsTyped(nameWithoutAmmo(result, typed), typed);
    if (spelt.fixes.length > 0) result = sayRepeats(asTyped(result, typed, spelt.fixes), counted.fixes, typed);
    // A word no one knows never reads as built ("PISTLE LOOK"): it tints the gun, said so.
    if (result.readback) {
      const rb = result.readback.map((x) => {
        const w = x.text.trim().toLowerCase();
        if (x.status !== 'applied' && x.status !== 'guess') return x;
        if (!new RegExp(`^${w.toUpperCase().replace(/[^A-Z0-9 -]/g, '')} LOOK(?: \\(guess\\))?$`).test(x.became) || !/^[a-z]+$/.test(w)) return x;
        return knowsWord(w) || inWordList(w) ? x : { ...x, became: 'MADE-UP · COLOUR ONLY' };
      });
      if (rb.some((x, i) => x !== result.readback![i])) result = { ...result, readback: rb };
    }
    // A question not about a gun is built from its words, and says so (chatter.ts questionRows).
    if (!isObj(previous) && result.readback) result = { ...result, readback: questionRows(typed, result.readback) };
    delete result.detail;
  } catch {
    result = { recipe: finish(isObj(previous) ? previous : STARTER), via: 'matcher', coverage: 0, modelMs: null, unreadWords: [], readNotes: [] };
  }
  return { ...result, ms: performance.now() - start };
}
