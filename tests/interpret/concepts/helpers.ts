// Shared checks for the concept-engine tests.
import { normalize, STARTER } from '../../../src/recipe/schema';
import { toRecipe, type Understanding } from '../../../src/interpret/concepts';

export const ruleKinds = (u: Understanding) => u.parts.rules.map((r) => r.effect.kind);
export const hasRule = (u: Understanding, kind: string, trigger?: string) =>
  u.parts.rules.some((r) => r.effect.kind === kind && (!trigger || r.trigger === trigger));
export const flights = (u: Understanding) => u.parts.projectile.flight;
export const main = (u: Understanding) => u.payloads[0]?.props;

/** The fragment survives normalize unchanged: every part and number is schema-legal. */
export function schemaLegal(u: Understanding): boolean {
  const r = toRecipe(u);
  const again = normalize(JSON.parse(JSON.stringify(r)));
  if (JSON.stringify(again) !== JSON.stringify(r)) return false;
  if (r.rules.length !== u.parts.rules.length) return false;
  for (const [k, v] of Object.entries(u.parts.emitter)) if ((r.emitter as unknown as Record<string, unknown>)[k] !== v) return false;
  for (const [k, v] of Object.entries(u.parts.projectile)) {
    if (JSON.stringify((r.projectile as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)) return false;
  }
  return true;
}

/** Not a plain pistol: some rule, a non-straight flight, a different emitter kind, a sound wave or a lunge. */
export function nonPlain(u: Understanding): boolean {
  return u.parts.rules.length > 0 || flights(u).some((f) => f !== 'straight') || u.parts.emitter.kind !== STARTER.emitter.kind
    || u.parts.projectile.shape === 'wave' || (u.parts.emitter.lunge ?? 0) > 0;
}

const PAYLOAD_SOURCES = /^(surface|trait|element|material|mass|size|shape|chain):/;
/** At least one behaviour comes from a property of the payload (not only from the delivery). */
export function traceable(u: Understanding): boolean {
  return u.behaviours.some((b) => PAYLOAD_SOURCES.test(b.from));
}
