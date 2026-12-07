// The test range: before a typed gun reaches the player it is fired at dummies
// in a fast headless simulation, and corrected if its measured damage is far
// from what the room's budget asks for.
//
//   measure   10 simulated seconds; a bot holds fire at a ring of 12 dummies
//             (hp effectively infinite) 6-14 m away and reports the damage.
//   calibrate fitToBudget, then up to 3 rounds scaling damage and damaging
//             rule power (then prices, then rate, then a charge's wind-up) until
//             measured dps is within ±25% of rangeTargetDps; the range runs at most MAX_MEASURES times and
//             the best measured candidate is returned, its damage snapped onto the target when no limit
//             clips (so every gun spends its whole budget: a drawback buys damage back).
//
// Deterministic: the only randomness is the Sim's seeded RNG. `Measure.ms` is
// the one wall-clock number; the clock is injected (default: the host's
// high-resolution timer if it has one) and nothing else reads it.

import { describe } from '../recipe/describe';
import { FLIGHTS } from '../recipe/parts';
import { CHARGE_MIN_S, LIMITS, STARTER, damageLimits, normalize, type Effect, type Emitter, type Recipe } from '../recipe/schema';
import { DT, EYE_HEIGHT, GRAVITY, MELEE_REACH_M, Sim, THROWN_MIN_GRAVITY, THROW_UP_SPEED } from '../sim/sim';
import type { FireInput, Vec3 } from '../sim/types';
import { DESPERATION_SHARE, fitToBudget, pullRate, pullsIn, utilityShare } from './budget';
import { boundsFor, withinBounds } from './classes';

export interface Measure { dps: number; coverage: number; selfPips: number; maxLive: number; ms: number }

/** Simulated seconds per measurement. */
export const RANGE_S = 10;
/**
 * Dummy hit points, restored after every step, so no dummy dies during a
 * measurement. A power of two well above any one step's damage, small enough
 * that maxHp − hp is exact to about 1e-9 of a point (a 1e12 hp dummy would lose
 * burn ticks to rounding).
 */
const DUMMY_HP = 2 ** 24;
const DUMMY_RADIUS = 0.5;
/** Dummy centre height (a standing body; the player's eye is at 1.6). */
const DUMMY_Y = 1.3;
/** Calibration stops when measured dps is within this fraction of the target. */
const TOLERANCE = 0.25;
const MAX_ROUNDS = 3;
/** Runs of the range one calibration may spend (the fitted gun's included). */
export const MAX_MEASURES = 3;
/** Calibration never raises emitter.rate past this multiple of the recipe's own rate. */
const MAX_RATE_GAIN = 3;
/** A gun that measures no damage gets at least this projectile damage. */
const MIN_DAMAGE = 8;
/** How far from its dummy the bot swings a melee gun (inside MELEE_REACH_M). */
const MELEE_STAND_M = MELEE_REACH_M * 0.6;
/**
 * The gun's own shots deal at least this share of the dps aimed at (damage × count × pulls a
 * second): a gun whose damage is all in its rules (an airstrike, a big explosion) still hits
 * with every shot, never for 0.6 a bullet. What the floor adds, the rules give back.
 */
export const OWN_SHOT_SHARE = 0.25;
/** One round never scales by more than this factor (or less than its inverse). */
const MAX_FACTOR = 20;
const DEFAULT_SEED = 1;
/** Seconds the bot keeps its aim on one dummy before moving on, if the gun has not fired. */
const DWELL_S = 0.4;
const EPS = 1e-9;

/**
 * The ring: 12 dummies 30° apart, at distances 6-14 m in a shuffled order (the
 * k-th dummy's distance step is 5k mod 12), so neighbours are near and far.
 */
export const DUMMIES: readonly Vec3[] = Array.from({ length: 12 }, (_, k) => {
  const a = (k * Math.PI) / 6;
  const d = 6 + (8 * ((5 * k) % 12)) / 11;
  return [Math.sin(a) * d, DUMMY_Y, -Math.cos(a) * d] as Vec3;
});

const BOUNDS = { min: [-20, 0, -20] as Vec3, max: [20, 8, 20] as Vec3 };

/**
 * budget × 0.7. (The plan said 0.5, but fitToBudget puts guns at 60-100% of
 * budget and STARTER must cost at most 40, which left fitted guns measuring
 * about 1.8× a 0.5 target; 0.7 makes fitting and calibration agree.)
 */
export function targetDps(budget: number): number {
  return budget * 0.7;
}

/**
 * Calibration never pays a charge back below this (or below the gun's own
 * charge, if that is shorter): a charged gun keeps a wind-up the player feels.
 */
export const CHARGE_KEEP_S = 0.8;

/**
 * The dps calibrate aims `r` at on the range: targetDps(budget) divided by what
 * cost() charges for power the range cannot see. The range is fired at full
 * health (desperation does nothing there; cost() charges (1 + 0.3 d)²) at a ring
 * with no walls (phasing does nothing; cost() charges its flight mult). Without
 * this, both would come for free in the game.
 */
export function rangeTargetDps(r: Recipe, budget: number): number {
  const d = Math.min(1, Math.max(0, r.emitter.desperation ?? 0));
  const hurt = 1 + DESPERATION_SHARE * d;
  const walls = r.projectile.flight.includes('phasing') ? FLIGHTS.phasing.mult : 1;
  const homing = r.projectile.flight.includes('homing') ? HOMING_SEEN : 1;
  const selfHurt = 1 + SELF_DAMAGE_REFUND * Math.min(1, Math.max(0, r.emitter.selfDamage) * pullRate(r.emitter));
  return (targetDps(budget) * utilityDiscount(r) * homing * selfHurt * shortReach(r) * classFightMul(r)) / (hurt * hurt * walls);
}

/**
 * What the range cannot see about a kind of gun in a real fight, measured with the imperfect bot across start
 * guns of each class (tests/helpers/fairness.ts): a draw held through each shot, a blade or a beam that has to
 * stand close, a one-round gun that waits out every reload, all lose time and health the ring never charges.
 * The dps aimed at rises by this much so start guns of different classes clear act I in comparable time.
 */
export const CLASS_FIGHT_MUL: Readonly<Partial<Record<Emitter['kind'], number>>> = { charge: 1.15, melee: 1.25, beam: 1.15, stream: 1.1 };
/** A gun that holds one round (a bolt action) and reloads after every shot. */
export const ONE_ROUND_FIGHT_MUL = 1.15;
export function classFightMul(r: Recipe): number {
  const e = r.emitter;
  const k = CLASS_FIGHT_MUL[e.kind];
  if (k !== undefined) return k;
  return (e.kind === 'single' || e.kind === 'spread') && e.magazine <= 1 ? ONE_ROUND_FIGHT_MUL : 1;
}

/**
 * A shot that dies within SHORT_REACH_M ("short range") cannot reach what the range's ring (6-14 m) can,
 * but a fight has enemies further off: the dps aimed at rises by up to SHORT_REACH_REFUND as the reach
 * shrinks, so the drawback buys damage. Beams, streams and melee have their own reach and are left alone.
 */
export const SHORT_REACH_M = 36;
export const SHORT_REACH_REFUND = 0.35;
function shortReach(r: Recipe): number {
  const k = r.emitter.kind;
  if (k === 'beam' || k === 'stream' || k === 'melee' || r.emitter.trap) return 1;
  const reach = r.projectile.speed * r.projectile.lifeS;
  return 1 + SHORT_REACH_REFUND * Math.min(1, Math.max(0, 1 - reach / SHORT_REACH_M));
}

/**
 * A gun that hurts its holder ("hurts me too") pays for it in damage: the dps aimed at rises by this share
 * at a pip lost a second or more (cost() credits the same), so the drawback the player typed buys power.
 */
export const SELF_DAMAGE_REFUND = 0.25;

/**
 * Homing shots land about half as often on the range's ring (the bot swaps dummies every shot and the
 * shots chase whichever is nearest) as in a fight, where they find their enemy. Without this, calibration
 * doubled a homing gun's damage to make up the range's misses, so asking for homing made every shot hit
 * harder AND land: the dps aimed at for a homing gun is this share of the plain target.
 */
export const HOMING_SEEN = 0.5;

/**
 * Utility (movement, defence, crowd control: budget.utilityShare) is power the range cannot
 * see. Calibration would otherwise hand a gun full of it the same damage as a gun of pure
 * damage, so utility came free: the dps aimed at drops by UTILITY_DISCOUNT of the share of
 * the gun's cost spent on it, never below 1 − UTILITY_DISCOUNT_MAX.
 */
export const UTILITY_DISCOUNT = 0.5;
export const UTILITY_DISCOUNT_MAX = 0.3;
export function utilityDiscount(r: Recipe): number {
  return 1 - Math.min(UTILITY_DISCOUNT_MAX, UTILITY_DISCOUNT * utilityShare(r));
}

/** No clock: the balance code never reads one. Callers that want Measure.ms pass their own. */
const noClock = (): number => 0;

/**
 * Unit aim from `eye` to `to` for a shot of recipe `r`: straight at it, or for
 * a shot that falls, the low arc that lands on it (bisection on elevation).
 */
function aimAt(r: Recipe, eye: Vec3, to: Vec3, out: Vec3): void {
  const dx = to[0] - eye[0];
  const dy = to[1] - eye[1];
  const dz = to[2] - eye[2];
  const flat = Math.hypot(dx, dz);
  const thrown = r.emitter.kind === 'thrown';
  const g = GRAVITY * (thrown ? Math.max(THROWN_MIN_GRAVITY, r.projectile.gravity) : r.projectile.gravity);
  let elev = Math.atan2(dy, flat);
  if ((g > 0 || thrown) && flat > EPS) {
    const v = r.projectile.speed;
    const up = thrown ? THROW_UP_SPEED : 0;
    // Height of the shot when it has travelled `flat` horizontally, at elevation a.
    const heightAt = (a: number): number => {
      const vx = v * Math.cos(a);
      const t = flat / vx;
      return (v * Math.sin(a) + up) * t - 0.5 * g * t * t;
    };
    let lo = -Math.PI / 3;
    let hi = Math.PI / 4; // the low arc rises monotonically up to 45°
    if (heightAt(lo) <= dy && heightAt(hi) >= dy) {
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (heightAt(mid) < dy) lo = mid; else hi = mid;
      }
      elev = (lo + hi) / 2;
    } else if (heightAt(hi) < dy) {
      elev = hi; // out of reach: throw as far as it goes
    }
  }
  const c = Math.cos(elev);
  out[0] = flat > EPS ? (dx / flat) * c : 0;
  out[1] = Math.sin(elev);
  out[2] = flat > EPS ? (dz / flat) * c : -c;
}

/**
 * Fires recipe `r` for RANGE_S simulated seconds at the ring of DUMMIES. The
 * bot holds the trigger (releasing a charge gun each time it is fully
 * charged; the sim reloads by itself), aims at one dummy at a time and moves
 * to the next after each shot or DWELL_S seconds, leading lobbed shots.
 * dps counts all damage the dummies took (shots, explosions, burn and zone
 * ticks) / RANGE_S; coverage is the fraction of dummies damaged at all;
 * selfPips the pips the player lost; maxLive the peak of live shots.
 * Deterministic for a recipe and seed, apart from `ms` (time of the run as read
 * from `now`, which the caller supplies; 0 without one).
 */
export function measure(r: Recipe, seed = DEFAULT_SEED, now: () => number = noClock): Measure {
  const t0 = now();
  const sim = new Sim({ seed, bounds: BOUNDS, solids: [] });
  sim.setRecipe(r);
  for (const pos of DUMMIES) sim.addTarget({ kind: 'dummy', pos, hp: DUMMY_HP, radius: DUMMY_RADIUS });

  const charge = sim.recipe.emitter.kind === 'charge';
  const melee = sim.recipe.emitter.kind === 'melee';
  const input: FireInput = { held: true, pressed: true, reload: false };
  const eye: Vec3 = [0, 0, 0];
  let aimIndex = 0;
  let dwell = 0;
  let selfPips = 0;
  let maxLive = 0;
  let damage = 0;
  const damaged = DUMMIES.map(() => false);
  const steps = Math.round(RANGE_S / DT);

  for (let i = 0; i < steps; i++) {
    const p = sim.player;
    // A melee gun is swung from beside its dummy (MELEE_STAND_M away), as a player walks up to swing.
    if (melee) {
      const to = sim.targets[aimIndex]!.pos;
      const l = Math.hypot(to[0], to[2]);
      p.pos[0] = to[0] * (1 - MELEE_STAND_M / l); p.pos[1] = 0; p.pos[2] = to[2] * (1 - MELEE_STAND_M / l);
    }
    // Swap, teleport and friends move the player: aim from wherever it is now.
    eye[0] = p.pos[0]; eye[1] = p.pos[1] + EYE_HEIGHT; eye[2] = p.pos[2];
    aimAt(sim.recipe, eye, sim.targets[aimIndex]!.pos, p.aim);
    // A charge gun fires on release: let go for one step once fully charged.
    const release = charge && sim.chargeLeft <= EPS && input.held;
    input.held = !release;
    input.pressed = !release;

    const pipsBefore = p.pips;
    const events = sim.step(input);
    let fired = false;
    for (let j = 0; j < events.length && !fired; j++) if (events[j]!.t === 'fire') fired = true;
    // Pips lost this step (a heal in the same step can hide a loss; self damage and heals rarely coincide).
    if (sim.player.pips < pipsBefore) selfPips += pipsBefore - sim.player.pips;
    if (sim.liveShots > maxLive) maxLive = sim.liveShots;
    // Count this step's damage (shots, explosions, burn and zone ticks) and heal the dummies.
    for (let k = 0; k < sim.targets.length; k++) {
      const tg = sim.targets[k]!;
      const lost = tg.maxHp - tg.hp;
      if (lost > 0) {
        damage += lost;
        damaged[k] = true;
        tg.hp = tg.maxHp;
      }
    }

    dwell += DT;
    if (fired || dwell >= DWELL_S - EPS) {
      aimIndex = (aimIndex + 1) % DUMMIES.length;
      dwell = 0;
    }
  }

  const hit = damaged.filter(Boolean).length;
  return { dps: damage / RANGE_S, coverage: hit / DUMMIES.length, selfPips, maxLive, ms: Math.max(0, now() - t0) };
}

// ---------------------------------------------------------------- calibration

/** Effects whose power sets the damage they deal. */
const DAMAGE_EFFECTS: ReadonlySet<Effect['kind']> = new Set(['explode', 'burn', 'zone', 'critter', 'poison']);

const clamp = (x: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, x));

/**
 * Projectile damage times f, at every depth, and the power of every damaging
 * effect (explode, burn, zone) times f; everything else unchanged. Each shot's
 * damage stays within its own emitter kind's limits (damageLimits: a charge shot
 * up to CHARGE_DAMAGE_MAX). `exact` is false when a limit clipped any number, so
 * measured dps will not scale by f.
 */
function scaleDamage(r: Recipe, f: number): { recipe: Recipe; exact: boolean } {
  let exact = true;
  const scale = (x: number, lim: readonly [number, number]): number => {
    const y = clamp(x * f, lim);
    if (y !== x * f) exact = false;
    return y;
  };
  const walk = (x: Recipe): Recipe => ({
    ...x,
    projectile: { ...x.projectile, damage: scale(x.projectile.damage, damageLimits(x.emitter.kind, x.cls)) },
    rules: x.rules.map((rule) => {
      const e = rule.effect;
      const effect: Effect = { ...e };
      if (DAMAGE_EFFECTS.has(e.kind)) effect.power = scale(e.power, LIMITS.power);
      if (e.child) effect.child = walk(e.child);
      return { ...rule, effect };
    }),
  });
  const recipe = walk(r);
  return { recipe, exact };
}

const finishIn = (r: Recipe): Recipe => {
  const out = normalize(r);
  return { ...out, description: describe(out) };
};

/** Damage per shot that meets OWN_SHOT_SHARE of `target` dps, for `r`'s emitter. */
export function shotFloor(r: Recipe, target: number): number {
  const pulls = pullRate(r.emitter) * Math.max(1, r.emitter.count);
  return Math.min(damageLimits(r.emitter.kind, r.cls)[1], (OWN_SHOT_SHARE * target) / Math.max(1e-9, pulls));
}

/**
 * `r` with its own shot's damage raised to shotFloor and every other damage (rules and
 * children) scaled down by the share that adds, or `r` itself when the floor does not bind.
 */
function withShotFloor(r: Recipe, target: number): Recipe {
  const floor = shotFloor(r, target);
  const d = r.projectile.damage;
  if (d >= floor || r.rules.length === 0) return r;
  // The own shot's share of the dps grows from d/floor × OWN_SHOT_SHARE to OWN_SHOT_SHARE: the rest shrinks to keep the sum.
  const before = (d / floor) * OWN_SHOT_SHARE;
  const rest = Math.max(1e-9, 1 - before);
  const k = Math.max(0.1, (1 - OWN_SHOT_SHARE) / rest);
  const rules = scaleDamage({ ...r, projectile: { ...r.projectile, damage: 0 } }, k).recipe.rules;
  return { ...r, rules, projectile: { ...r.projectile, damage: floor } };
}

/** Bisection steps for price changes: far below anything a player could notice. */
const PRICE_STEPS = 40;

/**
 * Pays back prices so the gun pulls the trigger `factor` times as often, by
 * pullRate: reloadS toward its minimum, then a bigger magazine, then a faster
 * emitter.rate (no higher than `rateCap`), and only then chargeS (charge emitter
 * only) toward `chargeKeep`; each only as far as needed and within LIMITS.
 * Used when damage is at its cap and more dps is wanted.
 */
function cheaperPrices(r: Recipe, factor: number, rateCap: number, chargeKeep: number): Recipe {
  const want = pullRate(r.emitter) * factor;
  let e: Emitter = { ...r.emitter };
  const enough = (x: Emitter) => pullRate(x) >= want;
  /** Moves `field` from its value toward `to`, as little as reaches `want` (all the way if it cannot). */
  const toward = (field: 'chargeS' | 'reloadS' | 'rate', to: number): void => {
    const from = e[field];
    const up = to > from;
    if ((up ? from >= to : from <= to) || enough(e)) return;
    const at = (t: number): Emitter => ({ ...e, [field]: t >= 1 ? to : from + (to - from) * t });
    if (!enough(at(1))) {
      // Rate that buys nothing (a burst whose length sets the gap) is left alone.
      if (field !== 'rate' || pullRate(at(1)) > pullRate(e)) e = at(1);
      return;
    }
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < PRICE_STEPS; i++) {
      const mid = (lo + hi) / 2;
      if (enough(at(mid))) hi = mid; else lo = mid;
    }
    e = at(hi);
  };
  toward('reloadS', LIMITS.reloadS[0]);
  if (!enough(e) && e.magazine < LIMITS.magazine[1]) {
    // Smallest magazine that is enough, else the largest allowed.
    let lo = e.magazine;
    let hi: number = LIMITS.magazine[1];
    if (enough({ ...e, magazine: hi })) {
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (enough({ ...e, magazine: mid })) hi = mid; else lo = mid;
      }
    }
    e = { ...e, magazine: hi };
  }
  // Reload and magazine paid back and still short: a faster trigger.
  toward('rate', Math.min(LIMITS.rate[1], rateCap));
  // Last, a shorter wind-up: a charged gun stays a charged gun.
  if (e.kind === 'charge') toward('chargeS', chargeKeep);
  return { ...r, emitter: e };
}

/**
 * The gun the player gets for `budget`: fitToBudget, then up to 3 rounds of
 * measure-and-scale (projectile damage at every depth and damaging rule power
 * by target / measured) until measured dps is within ±25% of
 * rangeTargetDps(r, budget). Damage scales within its kind's limits (a charge
 * shot up to CHARGE_DAMAGE_MAX). When more dps is wanted than that allows, the
 * rest comes from cheaper prices (cheaperPrices: reload, then magazine, then a
 * higher emitter.rate, at most ×3 the recipe's rate, within LIMITS) and only
 * then a shorter charge, never below min(the recipe's charge, CHARGE_KEEP_S).
 * Dummies never die, so dps is exactly proportional to that scale: after a round
 * that no limit clipped, the new dps is known without firing again. Every other
 * round is measured; the range runs at most MAX_MEASURES (3) times, and a round
 * that would need a run beyond that is not applied. The result is the candidate
 * whose known dps is closest to target, so a round that came out worse (paying a
 * price can change when the bot fires) is never kept. A gun that measures 0 dps
 * gets projectile damage of at least 8 before the next round. Rules and kinds are
 * never removed or changed. Pure and deterministic; the output is normalized
 * with a fresh description. `now` is only passed on to measure (for its `ms`).
 */
/** Damage scaled down to within this share of the wanted factor counts as reached (see calibrate). */
const FLOOR_SLACK = 1.05;
/** A damage scale that left measured dps this far above what it should have marks rules that carry dps (see calibrate). */
const CARRY_SLACK = 1.1;

export function calibrate(r: Recipe, budget: number, now: () => number = noClock): Recipe {
  const bounds = boundsFor(normalize(r));
  const finish = (x: Recipe): Recipe => finishIn(withinBounds(x, bounds));
  // A trap set down at the player's feet never reaches the range's dummies: the budget alone prices it.
  if (normalize(r).emitter.trap && normalize(r).emitter.kind !== 'thrown') return finish(fitToBudget(r, budget));
  const target = rangeTargetDps(normalize(r), budget);
  const off = (x: number): number => Math.abs(x - target);
  const rateCap = MAX_RATE_GAIN * normalize(r).emitter.rate;
  const charge0 = normalize(r).emitter.chargeS;
  const chargeKeep = Math.max(CHARGE_MIN_S, Math.min(charge0, CHARGE_KEEP_S));
  let out = finish(withShotFloor(fitToBudget(r, budget), target));
  let dps = steady(out, measure(out, DEFAULT_SEED, now).dps);
  let runs = 1;
  let best = out;
  let bestDps = dps;
  let carry = false;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (off(dps) <= TOLERANCE * target) break;
    let next: Recipe;
    let exact = false;
    let f = 1;
    if (dps <= 0) {
      next = { ...out, projectile: { ...out.projectile, damage: Math.max(out.projectile.damage, MIN_DAMAGE) } };
    } else {
      f = Math.min(MAX_FACTOR, Math.max(1 / MAX_FACTOR, target / dps));
      const d0 = out.projectile.damage;
      let scaled = scaleDamage(out, f);
      // A heavy class (a sniper's shot may pass LIMITS.damage): its class's own prices (a fuller magazine,
      // a quicker reload, within its bounds) go first, and only then a shot past LIMITS.damage.
      const soft = LIMITS.damage[1];
      if (f > 1 && out.cls && out.emitter.kind !== 'charge' && d0 > 0 && scaled.recipe.projectile.damage > soft && d0 < soft + 1e-9) {
        const upTo = scaleDamage(out, Math.max(1, soft / d0));
        const reached = upTo.recipe.projectile.damage / d0;
        const priced = withinBounds(cheaperPrices(upTo.recipe, f / reached, rateCap, chargeKeep), bounds);
        if (JSON.stringify(priced.emitter) !== JSON.stringify(out.emitter)) scaled = { recipe: priced, exact: false };
      }
      next = scaled.recipe;
      exact = scaled.exact;
      // Damage hit its cap: buy the rest of the dps with cheaper prices, then rate.
      const reached = d0 > 0 ? next.projectile.damage / d0 : 1;
      // Damage hit its floor (a fast homing swarm): the rest comes off the fire rate.
      if (f < 1 && reached > f * FLOOR_SLACK) {
        const rate = Math.max(LIMITS.rate[0], next.emitter.rate * (f / reached));
        if (rate < next.emitter.rate) { next = { ...next, emitter: { ...next.emitter, rate } }; exact = false; }
      }
      if (f > 1 && reached < f) {
        next = cheaperPrices(next, f / reached, rateCap, chargeKeep);
        exact = false;
      }
      // The gun's rules carry dps a damage scale does not reach (a poison, a critter): the fire rate scales them all.
      if (carry && f < 1) {
        const slowed = withinBounds({ ...out, emitter: { ...out.emitter, rate: Math.max(LIMITS.rate[0], out.emitter.rate * f) } }, bounds);
        if (slowed.emitter.rate < out.emitter.rate - 1e-9) { next = slowed; exact = false; }
      }
    }
    // The own-shot floor: raised shots, the rules scaled down by what that adds (measured next).
    const floored = withShotFloor(next, target);
    if (floored !== next) { next = floored; exact = false; }
    if (!exact && runs >= MAX_MEASURES) break; // never keep a round nobody measured
    out = finish(next);
    // A damage scale is exact only for the gun's own shots (a poison or a critter it leaves is not scaled):
    // measured while runs remain.
    const before = dps;
    if (exact && runs >= MAX_MEASURES) dps *= f;
    else {
      dps = steady(out, measure(out, DEFAULT_SEED, now).dps);
      runs++;
      if (exact && f < 1 && dps > before * f * CARRY_SLACK) carry = true;
    }
    if (off(dps) < off(bestDps)) { best = out; bestDps = dps; }
  }
  return snap(best, bestDps, target, finish);
}

/**
 * Measured dps as it would be over a long fight: the range fires RANGE_S seconds from a full magazine,
 * which hides most of a big magazine's reload (a 150-round minigun never reloads there). Scaled by the
 * steady-state pull rate over the pulls the range's seconds allow, so a magazine and a reload are paid for
 * as they are in a fight ("slow reload" buys damage back, "big magazine" costs some).
 */
export function steady(r: Recipe, dps: number): number {
  const k = windowShare(normalize(r).emitter) / STARTER_WINDOW;
  return dps * Math.min(1 + STEADY_MAX, Math.max(1 - STEADY_MAX, k));
}

/** The steady-state correction moves a gun's dps by at most this share (the range's own band stays meaningful). */
export const STEADY_MAX = 0.15;

/** Steady-state pulls over the pulls the range's RANGE_S seconds see (1 for a gun that never reloads there). */
function windowShare(e: Emitter): number {
  return (pullRate(e) * RANGE_S) / pullsIn(e, RANGE_S);
}
/** The starter pistol's: the range's targets were set with it, so it is the unit (its own dps is unchanged). */
const STARTER_WINDOW = windowShare(STARTER.emitter);

/** Within this fraction of the target a gun is left as it is (no visible change from a snap). */
const SNAP_EPS = 0.02;

/**
 * The gun's damage scaled so its dps lands on the target exactly, when that needs no new run of the
 * range (no limit clips, the own-shot floor holds): the fit spends the whole budget, so a drawback the
 * player typed ("slow reload", "tiny magazine") is paid back in damage and a costly word is paid for
 * by it, never left to land anywhere inside the tolerance.
 */
function snap(r: Recipe, dps: number, target: number, finish: (x: Recipe) => Recipe): Recipe {
  if (!(dps > 0) || Math.abs(dps - target) <= SNAP_EPS * target) return r;
  const f = Math.min(MAX_FACTOR, Math.max(1 / MAX_FACTOR, target / dps));
  const scaled = scaleDamage(r, f);
  if (!scaled.exact || withShotFloor(scaled.recipe, target) !== scaled.recipe) return r;
  return finish(scaled.recipe);
}
