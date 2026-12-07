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

/**
 * Named guns whose handling IS their identity, matched on the gun's name (Recipe.look.name, the
 * weapon noun) or its class id: a revolver holds six, a bolt action cycles one heavy round at a
 * time, a double barrel fires two and reloads long, an assault rifle is full auto, a blade is one
 * strong slash. Their bounds are not widened by the reading's defaults (a "bolt action rifle" read
 * as a 30-round burst rifle comes back a bolt action); numbers the player asked for come back
 * through the run's pins (game/gunbudget.ts), and a drawback (a smaller magazine, a slower reload)
 * widens them. Calibration then spends the budget on damage, so a
 * slower or smaller-magazine class hits harder per shot.
 */
export interface SubClass { id: string; match: RegExp; kinds?: readonly Emitter['kind'][]; bounds: ClassBounds }
export const SUBCLASSES: readonly SubClass[] = [
  { id: 'doublebarrel', match: /\b(double[- ]?barrel(?:l?ed)?|coach ?gun|sawn[- ]?off|sawed[- ]?off|side[- ]?by[- ]?side)\b/i, kinds: ['spread', 'single', 'burst'],
    bounds: { magazine: [2, 2], reloadS: [2.2, 3], rate: [2.5, 4], spreadDeg: [8, 16], count: [6, 10] } },
  { id: 'revolver', match: /\b(revolver|six[- ]?shooter|six[- ]?gun|colt|peacemaker)\b/i, kinds: ['single', 'burst'],
    bounds: { magazine: [6, 6], reloadS: [1.8, 2.6], rate: [1.5, 3], spreadDeg: [0, 2], count: [1, 1] } },
  { id: 'bolt', match: /\bbolt[- ]?(action)?\b|\b(lever[- ]?action|musket|hunting rifle)\b/i, kinds: ['single', 'burst', 'charge'],
    bounds: { magazine: [1, 5], reloadS: [0.9, 2.4], rate: [0.6, 1], spreadDeg: [0, 1], count: [1, 1] } },
  { id: 'assault', match: /\b(assault( rifle)?|ak[- ]?47|ak|m4|m16|carbine|battle rifle|auto(matic)? rifle|machine ?gun)\b/i, kinds: ['single', 'burst'],
    bounds: { magazine: [25, 40], reloadS: [1.6, 2.4], rate: [8, 12], spreadDeg: [1, 4], count: [1, 1] } },
  { id: 'blade', match: /\b(katana|sword|blade|sabre|saber|machete|axe|cleaver|scythe|dagger|knife|claymore|rapier|scimitar|slash)\b/i, kinds: ['melee'],
    bounds: { rate: [0.9, 1.6] } },
];

/** The named sub-class `r` belongs to (its name first, then its class id), or null. */
export function subclassOf(r: Pick<Recipe, 'cls' | 'look' | 'emitter'>): SubClass | null {
  const name = r.look?.name ?? '';
  for (const s of SUBCLASSES) {
    if (s.kinds && !s.kinds.includes(r.emitter.kind)) continue;
    if (s.match.test(name) || r.cls === s.id) return s;
  }
  return null;
}

const widen = (r: Range, v: number): Range => [Math.min(r[0], v), Math.max(r[1], v)];
const clamp = (x: number, [lo, hi]: Range): number => Math.min(hi, Math.max(lo, x));

/**
 * The emitter ranges `typed` may move in: its class's, widened to take in what the typed gun already
 * has; a named sub-class's (SUBCLASSES) as they are; a charge never winds up longer than CHARGE_AUTO_S
 * (or the typed charge, if longer). Fields the class does not bound are absent.
 */
export function boundsFor(typed: Recipe): Partial<Record<'magazine' | 'reloadS' | 'rate' | 'spreadDeg' | 'count' | 'chargeS', Range>> {
  const c = typed.cls ? CLASS_BOUNDS[typed.cls] : undefined;
  const e = typed.emitter;
  const out: Partial<Record<'magazine' | 'reloadS' | 'rate' | 'spreadDeg' | 'count' | 'chargeS', Range>> = {};
  // A charge gun's wind-up already paces it: its class does not bound its fire rate as well.
  if (c) for (const k of ['magazine', 'reloadS', 'rate', 'spreadDeg', 'count'] as const) if (c[k] && !(k === 'rate' && e.kind === 'charge')) out[k] = widen(c[k]!, e[k]);
  const sub = subclassOf(typed);
  if (sub) {
    for (const k of ['magazine', 'reloadS', 'rate', 'spreadDeg', 'count'] as const) if (sub.bounds[k] && !(k === 'rate' && e.kind === 'charge')) out[k] = sub.bounds[k];
    // A drawback typed on top (a tiny magazine, a slow reload) still widens the range: it is paid back in damage.
    if (out.magazine && e.magazine < out.magazine[0]) out.magazine = [e.magazine, out.magazine[1]];
    if (out.reloadS && e.reloadS > out.reloadS[1]) out.reloadS = [out.reloadS[0], e.reloadS];
    // So does a barrel added on top (+1 BARREL on a revolver fires two).
    if (out.count && (typed.look.barrels ?? 1) > 1 && e.count > out.count[1]) {
      out.count = [out.count[0], e.count];
      // A volley of several barrels fans out enough that each shot reads (a 5-barrel musket, a triple revolver).
      if (out.spreadDeg && e.count >= 3) out.spreadDeg = [Math.max(out.spreadDeg[0], Math.min(6, e.spreadDeg)), Math.max(out.spreadDeg[1], Math.min(6, e.spreadDeg))];
    }
  }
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
