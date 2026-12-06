// interpret(): the one call the game makes to turn typed text into a recipe. The
// matcher always reads the text first. When it read the text confidently, its gun is
// the answer; otherwise the language model (when loaded) picks a few tags that are
// merged over the matcher's reading. Any model failure leaves the matcher's gun.

import { STARTER, normalize, type Recipe } from '../recipe/schema';
import type { Budget } from '../balance/ledger';
import { knowsWord, matchDetailed, type Embedder, type MatchDetail } from './matcher';
import { readBack, type ReadSpan } from './readback';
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

const finish = (input: unknown): Recipe => withDescriptions(normalize(input));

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
    const d = o.detail ?? await matchDetailed(text, { previous, embed: deps.embed });
    const full = { ...d, recipe: o.recipe };
    const { readback, budget } = await readBack(text, previous, full, (t, opts) => matchDetailed(t, { ...opts, embed: deps.embed }), knowsWord);
    return { ...o, readback, budget };
  } catch {
    return o;
  }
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
    result = await run(text, previous, d);
    const t = cut(typeof text === 'string' ? text.trim() : '', MAX_TEXT);
    if (t !== '') result = await withReadback(result, t, isObj(previous) ? finish(previous) : undefined, d);
    delete result.detail;
  } catch {
    result = { recipe: finish(isObj(previous) ? previous : STARTER), via: 'matcher', coverage: 0, modelMs: null, unreadWords: [], readNotes: [] };
  }
  return { ...result, ms: performance.now() - start };
}
