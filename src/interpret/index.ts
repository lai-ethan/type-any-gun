// interpret(): the one call the game makes to turn typed text into a recipe. The
// language model is the main path when it is loaded; the matcher is the fallback
// whenever the model is missing, slow, or returns something unusable.

import { describe } from '../recipe/describe';
import { STARTER, normalize, type Recipe } from '../recipe/schema';
import { matchRecipe, type Embedder } from './matcher';
import type { GunModel } from './model';

export interface InterpretResult { recipe: Recipe; via: 'model' | 'matcher'; ms: number }
export interface InterpretDeps { model?: GunModel; embed?: Embedder; timeoutMs?: number }

const DEFAULT_TIMEOUT_MS = 20000;
const MAX_TEXT = 300;

/** Words that ask for the plain starter gun, so a plain answer from the model is a real answer. */
const PLAIN_PISTOL = /\b(plain|basic|simple|normal|standard|regular|ordinary|starter|default|boring)\b.*\b(pistol|handgun|gun)\b|^\s*(an?\s+)?(pistol|handgun)\s*$/i;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

/** First `max` characters by code point, so emoji are never split. */
function cut(s: string, max: number): string {
  return Array.from(s).slice(0, max).join('');
}

/** Every level gets its description from describe(); whatever was there is replaced. */
function withDescriptions(r: Recipe): Recipe {
  for (const rule of r.rules) {
    if (rule.effect.child) rule.effect.child = withDescriptions(rule.effect.child);
  }
  r.description = describe(r);
  return r;
}

const finish = (input: unknown): Recipe => withDescriptions(normalize(input));

/** Fields the model leaves out of an edit keep the previous gun's values. */
function overPrevious(out: Obj, previous: Recipe): Obj {
  const part = (key: 'emitter' | 'projectile' | 'look') => ({ ...previous[key], ...(isObj(out[key]) ? out[key] : {}) });
  return {
    emitter: part('emitter'), projectile: part('projectile'), look: part('look'),
    rules: Array.isArray(out.rules) ? out.rules : previous.rules,
  };
}

function sameMechanicsAsStarter(r: Recipe): boolean {
  return r.rules.length === 0
    && JSON.stringify(r.emitter) === JSON.stringify(STARTER.emitter)
    && JSON.stringify(r.projectile) === JSON.stringify(STARTER.projectile);
}

/** Rejects with an error once `ms` pass, aborting `controller` so the model can stop. */
function timeout(ms: number, controller: AbortController): { promise: Promise<never>; clear: () => void } {
  let id: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<never>((_, reject) => {
    id = setTimeout(() => { controller.abort(); reject(new Error('model timed out')); }, ms);
  });
  return { promise, clear: () => clearTimeout(id) };
}

/** The model's recipe, or null when it failed to give a usable one. */
async function fromModel(model: GunModel, text: string, previous: Recipe | undefined, timeoutMs: number): Promise<Recipe | null> {
  const controller = new AbortController();
  const timer = timeout(timeoutMs, controller);
  let raw: unknown;
  try {
    raw = await Promise.race([model.generate(text, previous, controller.signal), timer.promise]);
  } catch {
    return null;
  } finally {
    timer.clear();
  }
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!isObj(raw)) return null;
  const recipe = finish(previous ? overPrevious(raw, previous) : raw);
  if (sameMechanicsAsStarter(recipe) && !PLAIN_PISTOL.test(text)) return null;
  return recipe;
}

async function run(input: unknown, previousInput: unknown, deps: InterpretDeps): Promise<Omit<InterpretResult, 'ms'>> {
  const text = cut(typeof input === 'string' ? input : '', MAX_TEXT);
  const previous = isObj(previousInput) ? finish(previousInput) : undefined;

  if (text.trim() === '') {
    // Nothing typed: a change keeps the current gun; a new gun is a plain pistol.
    if (previous) return { recipe: previous, via: 'matcher' };
    return { recipe: finish(await matchRecipe('pistol', { embed: deps.embed })), via: 'matcher' };
  }

  if (deps.model?.ready) {
    const recipe = await fromModel(deps.model, text, previous, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (recipe) return { recipe, via: 'model' };
  }
  return { recipe: finish(await matchRecipe(text, { previous, embed: deps.embed })), via: 'matcher' };
}

/**
 * Turns the player's text (and, for a change, the current gun) into a recipe.
 * Never throws: if everything else fails the result is the previous gun or the starter.
 */
export async function interpret(text: string, previous: Recipe | undefined, deps: InterpretDeps): Promise<InterpretResult> {
  const start = performance.now();
  let result: Omit<InterpretResult, 'ms'>;
  try {
    result = await run(text, previous, isObj(deps) ? deps : {});
  } catch {
    result = { recipe: finish(isObj(previous) ? previous : STARTER), via: 'matcher' };
  }
  return { ...result, ms: performance.now() - start };
}
