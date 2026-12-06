// Weapon classes: what an ordinary gun of a kind looks like. A weapon noun ("sniper rifle",
// "smg") gives the recipe its class (Recipe.cls); fitting and calibration then keep the
// magazine, reload, fire rate, shots and spread inside the class's sane ranges, so a sniper
// never comes back from the range with 200 rounds and a 0.2 s reload, and an SMG never
// becomes a shotgun. A value the player typed outside the range (infinite ammo, a 3 s charge)
// widens the range to include it: the class only stops the balance code from inventing one.
// Pure data and arithmetic.

import { CHARGE_AUTO_S, LIMITS, type Emitter, type Recipe } from '../recipe/schema';

export { CHARGE_AUTO_S };

type Range = readonly [number, number];
export interface ClassBounds {
  magazine?: Range; reloadS?: Range; rate?: Range; spreadDeg?: Range; count?: Range;
}


export const CLASS_BOUNDS: Readonly<Record<string, ClassBounds>> = {
  pistol: { magazine: [6, 30], reloadS: [0.7, 2], rate: [1.5, 8], spreadDeg: [0, 6], count: [1, 2] },
  magnum: { magazine: [5, 8], reloadS: [1, 2.5], rate: [0.8, 3], spreadDeg: [0, 3], count: [1, 1] },
  shotgun: { magazine: [2, 12], reloadS: [0.9, 3], rate: [0.5, 2.2], spreadDeg: [8, 32], count: [5, 14] },
  sniper: { magazine: [1, 10], reloadS: [1.2, 3.5], rate: [0.35, 1.5], spreadDeg: [0, 1], count: [1, 1] },
  minigun: { magazine: [80, 200], reloadS: [2, 5], rate: [9, 20], spreadDeg: [2, 10], count: [1, 2] },
  smg: { magazine: [20, 60], reloadS: [1, 2.5], rate: [7, 16], spreadDeg: [2, 8], count: [1, 1] },
  rifle: { magazine: [18, 45], reloadS: [1.2, 2.8], rate: [1.5, 9], spreadDeg: [0, 5], count: [1, 4] },
  grenade: { magazine: [1, 8], reloadS: [1.2, 3.5], rate: [0.5, 1.6], count: [1, 3] },
  launcher: { magazine: [1, 8], reloadS: [1.4, 3.5], rate: [0.4, 1.6], spreadDeg: [0, 4], count: [1, 3] },
  laser: { magazine: [50, 200], reloadS: [1, 3], rate: [6, 20], count: [1, 2] },
  bow: { magazine: [1, 3], reloadS: [0.3, 1.4], rate: [0.6, 2.5], spreadDeg: [0, 2], count: [1, 3] },
  railgun: { magazine: [1, 6], reloadS: [1.4, 3.5], rate: [0.3, 1.2], spreadDeg: [0, 1], count: [1, 1] },
  flak: { magazine: [2, 8], reloadS: [1.4, 3], rate: [0.6, 1.6], count: [4, 10] },
  cannon: { magazine: [1, 4], reloadS: [1, 3], rate: [0.3, 1.2], count: [1, 1] },
  flamethrower: { magazine: [60, 200], reloadS: [1.5, 3], rate: [10, 20], spreadDeg: [2, 12], count: [1, 2] },
  water: { magazine: [50, 200], reloadS: [1, 3], rate: [8, 20], count: [1, 2] },
  nailgun: { magazine: [20, 80], reloadS: [1, 2.5], rate: [4, 12], count: [1, 2] },
  harpoon: { magazine: [1, 3], reloadS: [0.8, 2.5], rate: [0.5, 1.5], count: [1, 1] },
};

const widen = (r: Range, v: number): Range => [Math.min(r[0], v), Math.max(r[1], v)];
const clamp = (x: number, [lo, hi]: Range): number => Math.min(hi, Math.max(lo, x));

/**
 * The emitter ranges `typed` may move in: its class's, widened to take in what the typed gun already
 * has; a charge never winds up longer than CHARGE_AUTO_S (or the typed charge, if longer).
 * Fields the class does not bound are absent.
 */
export function boundsFor(typed: Recipe): Partial<Record<'magazine' | 'reloadS' | 'rate' | 'spreadDeg' | 'count' | 'chargeS', Range>> {
  const c = typed.cls ? CLASS_BOUNDS[typed.cls] : undefined;
  const e = typed.emitter;
  const out: Partial<Record<'magazine' | 'reloadS' | 'rate' | 'spreadDeg' | 'count' | 'chargeS', Range>> = {};
  // A charge gun's wind-up already paces it: its class does not bound its fire rate as well.
  if (c) for (const k of ['magazine', 'reloadS', 'rate', 'spreadDeg', 'count'] as const) if (c[k] && !(k === 'rate' && e.kind === 'charge')) out[k] = widen(c[k]!, e[k]);
  if (e.kind === 'charge') out.chargeS = [LIMITS.chargeS[0], Math.max(CHARGE_AUTO_S, e.chargeS)];
  return out;
}

/** `r`'s emitter moved into `bounds` (from boundsFor); the rest unchanged. */
export function withinBounds(r: Recipe, bounds: ReturnType<typeof boundsFor>): Recipe {
  let e: Emitter | undefined;
  for (const [k, range] of Object.entries(bounds) as [keyof typeof bounds, Range][]) {
    const v = r.emitter[k];
    const to = k === 'magazine' || k === 'count' ? Math.round(clamp(v, range)) : clamp(v, range);
    if (to !== v) { e ??= { ...r.emitter }; e[k] = to; }
  }
  return e ? { ...r, emitter: e } : r;
}
