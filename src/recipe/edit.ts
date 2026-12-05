// Applies a change typed between rooms to an existing recipe.

import { describe } from './describe';
import { normalize, type Emitter, type Look, type Projectile, type Recipe, type Rule } from './schema';

export interface RecipeEdit {
  emitter?: Partial<Emitter>; projectile?: Partial<Projectile>;
  addRules?: Rule[]; removeRuleIndexes?: number[]; look?: Partial<Look>;
}

/** The fields of `o` that are not undefined, so `{ rate: undefined }` changes nothing. */
function defined<T extends object>(o: Partial<T> | undefined): Partial<T> {
  return Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/**
 * Merges `e` into `r`. Removals use indexes into `r.rules` and happen before additions;
 * added rules go last. Past LIMITS.maxRules the newest valid rules are kept.
 * Returns a normalized recipe with its description regenerated; inputs are not changed.
 */
export function applyEdit(r: Recipe, e: RecipeEdit): Recipe {
  const removed = new Set(e.removeRuleIndexes ?? []);
  const rules = [...r.rules.filter((_, i) => !removed.has(i)), ...(e.addRules ?? [])];
  // normalize keeps the first maxRules valid rules, so feed it newest-first and
  // flip the result back: that keeps the newest valid rules in their order.
  const out = normalize({
    ...r,
    emitter: { ...r.emitter, ...defined(e.emitter) },
    projectile: { ...r.projectile, ...defined(e.projectile) },
    look: { ...r.look, ...defined(e.look) },
    rules: rules.reverse(),
  });
  out.rules.reverse();
  out.description = describe(out);
  return out;
}
