// The power budget: the matcher or model decides what a gun does, this decides
// how strong it is. cost() puts a number on a recipe; fitToBudget() moves a
// recipe into [60%, 100%] of a room's budget by changing numbers only, never
// removing a rule or changing a kind.
// Pure and deterministic: no three.js, no DOM, no randomness, no clock.

import { describe } from '../recipe/describe';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../recipe/parts';
import { AKIMBO_RATE, LIMITS, normalize, type EffectKind, type Emitter, type Recipe, type Rule } from '../recipe/schema';
import { BURST_GAP_S } from '../sim/sim';
import { SHOCK_CHAINS, SHOCK_CHAINS_MAX } from '../sim/effect-handlers';

/** Fraction of the budget below which a gun is raised. */
const FLOOR = 0.6;
/** Damage is never lowered below this fraction of its starting value. */
const DAMAGE_FLOOR = 0.4;
/** Points per point of damage a shot deals (before the size and flight factors). */
export const SHOT_POINTS = 0.94;
/** Spawned child shots are worth this fraction of a gun's shots (they start mid-flight, past the target hit). */
export const SPAWN_SHARE = 0.2;
/** Angular radius, in degrees, of a typical target at range (a 0.5 m dummy 6-14 m away), for spreadHits. */
export const SPREAD_REF_DEG = 4.2;
/** Extra targets an area effect reaches per m² of radius² (the test range's ring: about 1 + 0.045 r²). */
const AREA_PER_M2 = 0.045;
/** Zone cost is for a zone of this many seconds. */
const ZONE_REF_S = 2;
/** Self-damage credit per pip lost per second. */
const SELF_DAMAGE_CREDIT = 15;
/** Self damage beyond this many pips a second earns no more credit. */
const SELF_DAMAGE_MAX_PIPS_PER_S = 1;
/**
 * Desperation multiplies fire rate and the gun's own shot damage by up to (1 + d) at one
 * pip; over a fight the player is that far down this share of the time on average.
 */
export const DESPERATION_SHARE = 0.3;
/** Bisection steps: 2^-60 of the range is far below anything a player could notice. */
const STEPS = 60;
/** Stand-in for a zero or missing rate in a raw recipe, so cost stays finite. */
const RATE_MIN = 1e-3;

/** 100 + 25 × (room − 1). */
export function budgetForRoom(room: number): number {
  return 100 + 25 * (room - 1);
}

/** A finite number no lower than `lo`. */
function atLeast(x: number, lo: number): number {
  return Number.isFinite(x) ? Math.max(x, lo) : lo;
}

/** What the sim fires for a spawn with no child: the parent's projectile at half size and half damage, no rules. */
function halfCopy(r: Recipe): Recipe {
  return { ...r, projectile: { ...r.projectile, size: r.projectile.size / 2, damage: r.projectile.damage / 2 }, rules: [] };
}

/**
 * Trigger pulls per second over a whole magazine and reload, as the sim fires:
 * pulls are gap + charge apart (gap = 1/rate, or a burst's length if longer),
 * the last one starts the reload, and the next pull needs the reload and the
 * cooldown done, then a fresh charge.
 * cycle = (magazine − 1) × (gap + charge) + charge + max(reloadS, gap),
 * where charge is chargeS for the charge emitter and 0 for the others (the sim
 * ignores chargeS on them).
 */
export function pullRate(e: Emitter): number {
  // A burst blocks the next pull until its last shot is out.
  const burst = e.kind === 'burst' ? (atLeast(e.count, 1) - 1) * BURST_GAP_S : 0;
  const akimbo = (e.hands ?? 1) > 1 ? AKIMBO_RATE : 1;
  const gap = Math.max(1 / (atLeast(e.rate, RATE_MIN) * akimbo), burst);
  const charge = e.kind === 'charge' ? atLeast(e.chargeS, 0) : 0;
  // A melee swing spends no rounds (sim.ts pull): it never reloads.
  if (e.kind === 'melee') return 1 / gap;
  const mag = atLeast(e.magazine, 1);
  return mag / ((mag - 1) * (gap + charge) + charge + Math.max(atLeast(e.reloadS, 0), gap));
}

/**
 * Trigger pulls a gun makes in its first `seconds` from a full magazine, as pullRate's cycle runs:
 * a charge, a pull, a gap; the last round starts the reload. The test range fires for a few seconds
 * from a full magazine, so a big magazine hides its reload there: pullRate(e) × seconds / pullsIn(e, seconds)
 * is how much of the steady-state rate the range over-sees (range.ts steady).
 */
export function pullsIn(e: Emitter, seconds: number): number {
  const burst = e.kind === 'burst' ? (atLeast(e.count, 1) - 1) * BURST_GAP_S : 0;
  const akimbo = (e.hands ?? 1) > 1 ? AKIMBO_RATE : 1;
  const gap = Math.max(1 / (atLeast(e.rate, RATE_MIN) * akimbo), burst);
  const charge = e.kind === 'charge' ? atLeast(e.chargeS, 0) : 0;
  if (e.kind === 'melee') return Math.max(1, Math.ceil(seconds / gap));
  const mag = Math.max(1, Math.round(atLeast(e.magazine, 1)));
  const reload = Math.max(atLeast(e.reloadS, 0), gap);
  let t = charge;
  let n = 0;
  let left = mag;
  while (t < seconds && n < 100000) {
    n++;
    left--;
    if (left === 0) { t += reload + charge; left = mag; } else t += gap + charge;
  }
  return Math.max(1, n);
}

/**
 * Fraction of a spread's shots that land: min(1, (SPREAD_REF_DEG / half-angle)²),
 * the share of the cone (uniform by solid angle) a target SPREAD_REF_DEG wide
 * covers. A narrow spread lands everything; a wide cone mostly misses at range.
 */
export function spreadHits(spreadDeg: number): number {
  const half = atLeast(spreadDeg, 0) / 2;
  return half <= SPREAD_REF_DEG ? 1 : (SPREAD_REF_DEG / half) ** 2;
}

/**
 * Points per second for shots of recipe `r` at `depth` fired at `shotsPerS`
 * with spread `spreadDeg`: each shot's damagePoints × Π flight mult ×
 * spreadHits, plus each per-shot rule (ruleCost) at freq × shotsPerS firings
 * per second, × spreadHits for onHit and onKill (a miss sets neither off).
 * Rules that are not per shot never fire for spawned children.
 */
function shotsCost(r: Recipe, depth: number, shotsPerS: number, spreadDeg: number): number {
  const p = r.projectile;
  let flightMult = 1;
  for (const f of new Set(p.flight)) flightMult *= FLIGHTS[f]?.mult ?? 1;
  const hits = spreadHits(spreadDeg);
  const shot = damagePoints(r);
  let total = shotsPerS * shot * flightMult * hits;
  const each = r.rules.map((rule) => {
    const t = TRIGGERS[rule.trigger];
    if (t?.per !== 'shot') return 0;
    // A hit or kill needs the shot to land.
    const lands = rule.trigger === 'onHit' || rule.trigger === 'onKill' ? hits : 1;
    return ruleCost(r, rule, depth, (t.freq * shotsPerS * lands) / everyNth(rule));
  });
  // A shot that does not pierce either hits or expires, never both: an onHit rule and an
  // onExpire rule with the same effect (an explosive's pair) go off once a shot, priced
  // at the larger of the two.
  const paired = p.flight.includes('piercing') ? [] : pairs(r.rules);
  for (const [h, x] of paired) { total += Math.max(each[h]!, each[x]!); each[h] = 0; each[x] = 0; }
  for (const c of each) total += c;
  return total;
}

/** A rule that fires on every n-th event fires 1/n as often (everyNthShot defaults to every 3rd). */
function everyNth(rule: Rule): number {
  return Math.max(1, rule.n ?? (rule.trigger === 'everyNthShot' ? 3 : 1));
}

/** Index pairs [onHit, onExpire] of rules with the same effect (kind and every parameter), each rule in one pair at most. */
function pairs(rules: readonly Rule[]): [number, number][] {
  const out: [number, number][] = [];
  const used = new Set<number>();
  for (let h = 0; h < rules.length; h++) {
    if (rules[h]!.trigger !== 'onHit') continue;
    for (let x = 0; x < rules.length; x++) {
      if (used.has(x) || rules[x]!.trigger !== 'onExpire' || !sameEffect(rules[h]!.effect, rules[x]!.effect)) continue;
      used.add(x);
      out.push([h, x]);
      break;
    }
  }
  return out;
}

function sameEffect(a: Rule['effect'], b: Rule['effect']): boolean {
  return a.kind === b.kind && a.power === b.power && a.radius === b.radius && a.durationS === b.durationS && a.count === b.count
    && (a.child === b.child || JSON.stringify(a.child) === JSON.stringify(b.child));
}

/** Damage points of one shot of `r`: damage × SHOT_POINTS × (1 + size). */
function damagePoints(r: Recipe): number {
  return atLeast(r.projectile.damage, 0) * SHOT_POINTS * (1 + atLeast(r.projectile.size, 0));
}

/**
 * Targets an area of `radius` reaches, relative to the 3 m default:
 * (1 + AREA_PER_M2 × radius²) / (1 + AREA_PER_M2 × 9).
 */
export function areaFactor(radius: number): number {
  const r = atLeast(radius, 0);
  return (1 + AREA_PER_M2 * r * r) / (1 + AREA_PER_M2 * 9);
}

/**
 * Points per second for `rule` of `r` (at `depth`) firing `perS` times a second:
 * (EFFECTS cost + shotShare × damagePoints(r)) × power × min(perS, maxPerS),
 * × areaFactor(radius) for area effects and × durationS / 2 for zone. A spawn
 * adds its child's shots (shotsCost at depth + 1) at
 * perS × SPAWN_SHARE × count × child count shots per second; with no child it
 * fires a half-size, half-damage copy of `r` with no rules.
 */
function ruleCost(r: Recipe, rule: Rule, depth: number, perS: number): number {
  const fx = rule.effect;
  if ((fx.kind === 'spawn' || fx.kind === 'split' || fx.kind === 'shatter') && depth >= LIMITS.maxDepth) return 0;
  const part = EFFECTS[fx.kind];
  let perFiring = (part?.cost ?? 0) + (part?.shotShare ?? 0) * damagePoints(r);
  if (part?.area) perFiring *= areaFactor(fx.radius);
  // What lingers is priced by how long it lingers (a puddle, a cloud or a repel patch like a zone).
  if (fx.kind === 'zone' || fx.kind === 'puddle' || fx.kind === 'gasCloud' || fx.kind === 'repelAura') perFiring *= atLeast(fx.durationS, 0) / ZONE_REF_S;
  // A flammable patch is a bomb waiting for fire.
  if (fx.fuel) perFiring *= FUEL_PRICE;
  // Shards are more hits.
  if (fx.kind === 'shatter') perFiring *= Math.min(8, Math.max(2, atLeast(fx.count, 1))) / 4;
  // Chain lightning past the usual three hops hits more enemies.
  if (fx.kind === 'shock') perFiring *= Math.min(SHOCK_CHAINS_MAX, Math.max(SHOCK_CHAINS, Math.round(atLeast(fx.count, 1)))) / SHOCK_CHAINS;
  let total = perFiring * atLeast(fx.power, 0) * Math.min(perS, part?.maxPerS ?? Infinity);
  if (fx.kind === 'spawn') {
    const child = fx.child ?? halfCopy(r);
    const childShots = perS * SPAWN_SHARE * atLeast(fx.count, 0) * atLeast(child.emitter.count, 0);
    total += shotsCost(child, depth + 1, childShots, child.emitter.spreadDeg);
  }
  return total;
}

/**
 * Power points of a recipe: what it does per second while firing.
 * pulls = pullRate(emitter); shots/s = pulls × count (see shotsCost);
 * gun-level rules add EFFECTS cost × power × firings per second (capped at
 * maxPerS): per reload, freq × pulls / magazine; per second, freq (÷ everyS
 * for onTimer); minus 15 × min(selfDamage × pulls, 1) (pips lost per second:
 * past one a second the player is dead, so more is no further price). Desperation
 * (emitter.desperation, 0-1) scales the shots' and rules' points by
 * (1 + DESPERATION_SHARE × desperation)², for faster fire and harder shots. Never negative.
 * At LIMITS.maxDepth the sim ignores spawn and split, so there they cost nothing.
 */
export function cost(r: Recipe): number {
  return Math.max(0, signedCost(r));
}

/**
 * cost() before it is floored at 0: a gun whose self damage credit outweighs its shots goes below
 * zero here, so what each of its parts adds can still be told apart (balance/ledger.ts).
 */
export function signedCost(r: Recipe): number {
  const e = r.emitter;
  const pulls = pullRate(e);
  // A swing lands every blade it sweeps on what is in reach, however wide its arc: priced as all landing,
  // times MELEE_PRICE for having to walk up to swing.
  const melee = e.kind === 'melee';
  // A ring lands about one of its shots on what is aimed at: priced as a spread whose cone holds 1/count of them.
  const ring = (e.ring ?? 0) > 0 && e.count > 1 ? 2 * SPREAD_REF_DEG * Math.sqrt(e.count) : 0;
  let total = shotsCost(r, 1, pulls * atLeast(e.count, 0), melee ? 0 : ring > 0 ? ring : e.spreadDeg) * (melee ? MELEE_PRICE : 1);
  for (const rule of r.rules) {
    const t = TRIGGERS[rule.trigger];
    if (!t || t.per === 'shot') continue;
    const perS = t.per === 'reload'
      ? (t.freq * pulls) / atLeast(e.magazine, 1)
      : rule.trigger === 'onTimer' ? t.freq / atLeast(rule.everyS, LIMITS.everyS[0]) : t.freq;
    total += ruleCost(r, rule, 1, perS / everyNth(rule));
  }
  const hurt = 1 + DESPERATION_SHARE * Math.min(1, atLeast(e.desperation ?? 0, 0));
  total *= hurt * hurt * passiveFactor(e);
  total -= SELF_DAMAGE_CREDIT * Math.min(atLeast(e.selfDamage, 0) * pulls, SELF_DAMAGE_MAX_PIPS_PER_S);
  return total;
}

/** A melee gun's price share: it has to be up close (MELEE_REACH_M) to hit at all. */
export const MELEE_PRICE = 0.7;

/** Handling passives price: aim assist lands more shots, a crit bonus hits harder, a scope is mostly comfort. */
export const AIM_ASSIST_PRICE = 0.3;
export const CRIT_BONUS_PRICE = 0.15;
export const ZOOM_PRICE = 0.02;
/** A backwards twin per shot: rarely where the enemies are, so a quarter more, not double. */
export const REAR_PRICE = 0.25;
/** A melee lunge: reaches enemies up to `lunge` m further, worth this share per metre. */
export const LUNGE_PRICE = 0.04;
/** A flammable puddle or cloud costs this many times a plain one. */
export const FUEL_PRICE = 1.3;
function passiveFactor(e: Emitter): number {
  return (1 + AIM_ASSIST_PRICE * Math.min(1, atLeast(e.aimAssist ?? 0, 0)))
    * (1 + CRIT_BONUS_PRICE * Math.min(2, atLeast(e.critBonus ?? 0, 0)))
    * (1 + ZOOM_PRICE * Math.max(0, (e.zoom ?? 1) - 1))
    * (1 + REAR_PRICE * Math.min(1, atLeast(e.rear ?? 0, 0)))
    * (1 + LUNGE_PRICE * Math.min(6, atLeast(e.lunge ?? 0, 0)));
}

/**
 * The share (0-1) of cost(r) spent on utility effects (EffectPart.utility: movement, defence,
 * economy, crowd control): power the test range cannot see. Counts the gun's own rules (per shot
 * and gun level); children's utility rules are rare and left to the damage they do.
 */
export function utilityShare(r: Recipe): number {
  const total = cost(r);
  if (total <= 0) return 0;
  const bare = cost({ ...r, rules: r.rules.filter((x) => !EFFECTS[x.effect.kind]?.utility) });
  return Math.min(1, Math.max(0, (total - bare) / total));
}

// ---------------------------------------------------------------- fitting

const withEmitter = (r: Recipe, e: Partial<Emitter>): Recipe => ({ ...r, emitter: { ...r.emitter, ...e } });
const withDamage = (r: Recipe, damage: number): Recipe => ({ ...r, projectile: { ...r.projectile, damage } });

/** `from` moved fraction `s` of the way to `to`, landing exactly on `to` at s = 1. */
function lerp(from: number, to: number, s: number): number {
  return s >= 1 ? to : from + (to - from) * s;
}

/**
 * Smallest s in [0, 1] for which `ok(make(s))`, assuming ok is monotone in s and
 * false at 0. Returns 1 when even s = 1 fails, so the caller takes the full step.
 */
function smallestStep(make: (s: number) => Recipe, ok: (r: Recipe) => boolean): Recipe {
  const full = make(1);
  if (!ok(full)) return full;
  let lo = 0;
  let hi = 1;
  let best = full;
  for (let i = 0; i < STEPS; i++) {
    const mid = (lo + hi) / 2;
    const r = make(mid);
    if (ok(r)) { hi = mid; best = r; } else { lo = mid; }
  }
  return best;
}

/**
 * The least power fitting leaves a rule of each kind (C12), or the rule's own if lower: a named effect is
 * always felt (no 0.06 burn), and an all-or-nothing gift (an extra life, a jetpack, endless ammo) is never
 * priced away while the sim still grants it whole. The rest of the gun pays instead.
 */
export const POWER_FLOOR: Partial<Record<EffectKind, number>> = {
  burn: 0.3, poison: 0.3, freeze: 0.3, shock: 0.3, slowEnemies: 0.3, blind: 0.3, glue: 0.3, fear: 0.3, charm: 0.3, mark: 0.25,
  extraLife: 1, maxPipUp: 1, jetpack: 0.6, ammoRefill: 0.6, heal: 0.5, invulnerable: 0.5, armor: 0.5, shield: 0.5,
};

/** Every rule's power, at every depth, times f (not below POWER_FLOOR unless `floored` is false: the last resort). */
function scalePower(r: Recipe, f: number, floored = true): Recipe {
  return {
    ...r,
    rules: r.rules.map((rule) => {
      const floor = floored ? Math.min(rule.effect.power, POWER_FLOOR[rule.effect.kind] ?? 0) : 0;
      const effect = { ...rule.effect, power: Math.max(floor, rule.effect.power * f) };
      if (rule.effect.child) effect.child = scalePower(rule.effect.child, f, floored);
      return { ...rule, effect };
    }),
  };
}

/**
 * Damage of every spawned child recipe, at every depth below the top, times f.
 * A spawn with no child fires a half-size copy of its parent; it gets that copy
 * written out so its damage can be lowered on its own (the sim fires the same shots).
 */
function scaleChildDamage(r: Recipe, f: number): Recipe {
  return {
    ...r,
    rules: r.rules.map((rule) => {
      const child = rule.effect.child ?? (rule.effect.kind === 'spawn' ? halfCopy(r) : undefined);
      if (!child) return rule;
      const scaled = scaleChildDamage(withDamage(child, child.projectile.damage * f), f);
      return { ...rule, effect: { ...rule.effect, child: scaled } };
    }),
  };
}

/** Emitter rate is never lowered below this fraction of its starting value. */
const RATE_FLOOR = 0.4;
/** Soft prices: reload is first raised no further than this, and a charge no longer than this. */
const SOFT_RELOAD_S = 3;
const SOFT_CHARGE_S = 2.5;
/** Rule power is first lowered to this fraction; the rest goes only after the hard prices. */
const SOFT_POWER = 0.5;

/** Magazine the soft prices keep: a quarter of it, but at least 4 (or all of it, if smaller). */
export function softMagazine(m0: number): number {
  return Math.max(Math.min(m0, 4), Math.ceil(m0 / 4));
}

/**
 * The largest magazine in [floor, current] that fits, else `floor` (integer
 * bisection; cost rises with magazine).
 */
function lowerMagazine(r: Recipe, floor: number, fits: (x: Recipe) => boolean): Recipe {
  const m0 = r.emitter.magazine;
  if (m0 <= floor) return r;
  let lo = floor;
  let hi = m0;
  if (!fits(withEmitter(r, { magazine: lo }))) return withEmitter(r, { magazine: lo });
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(withEmitter(r, { magazine: mid }))) lo = mid; else hi = mid;
  }
  return withEmitter(r, { magazine: fits(withEmitter(r, { magazine: hi })) ? hi : lo });
}

/** An emitter price moved toward `target`, only as far as needed (no change if it is already there). */
function payPrice(r: Recipe, field: 'reloadS' | 'chargeS' | 'kick' | 'selfDamage', target: number, fits: (x: Recipe) => boolean): Recipe {
  // The sim only charges the charge emitter: a charge on any other is no price.
  if (field === 'chargeS' && r.emitter.kind !== 'charge') return r;
  const from = r.emitter[field];
  if (from >= target) return r;
  return smallestStep((s) => withEmitter(r, { [field]: lerp(from, target, s) }), fits);
}

/**
 * Over budget, each step only as far as needed, stopping as soon as the gun fits:
 *   1. damage, to 40%;
 *   2. emitter rate, to 40%;
 *   3. soft prices: magazine to softMagazine, reload to 3 s, charge to 2.5 s;
 *   4. rule power, to half;
 *   5. hard prices: reload to 8 s, charge to 6 s, magazine to 1, kick, self damage (a melee swing: its rate);
 *   6. the rest of rule power, then rule power with child damage.
 * Damage and rate go before any price so that a strong gun stays a usable one
 * (a magazine of one or a six-second charge is the last resort, not the first).
 */
function lower(start: Recipe, budget: number): Recipe {
  const fits = (x: Recipe) => cost(x) <= budget;
  let r = start;

  const d0 = r.projectile.damage;
  r = smallestStep((s) => withDamage(start, lerp(d0, d0 * DAMAGE_FLOOR, s)), fits);
  if (fits(r)) return r;

  const damaged = r;
  const rate0 = r.emitter.rate;
  const rateTo = Math.max(LIMITS.rate[0], rate0 * RATE_FLOOR);
  if (rateTo < rate0) {
    r = smallestStep((s) => withEmitter(damaged, { rate: lerp(rate0, rateTo, s) }), fits);
    if (fits(r)) return r;
  }

  r = lowerMagazine(r, softMagazine(r.emitter.magazine), fits);
  if (fits(r)) return r;
  for (const [field, target] of [['reloadS', SOFT_RELOAD_S], ['chargeS', SOFT_CHARGE_S]] as const) {
    r = payPrice(r, field, target, fits);
    if (fits(r)) return r;
  }

  const soft = r;
  r = smallestStep((s) => scalePower(soft, 1 - (1 - SOFT_POWER) * s), fits);
  if (fits(r)) return r;

  // kick does not enter cost(): it is paid only if the gun is still over after the charge and magazine.
  r = payPrice(r, 'reloadS', LIMITS.reloadS[1], fits);
  if (fits(r)) return r;
  r = payPrice(r, 'chargeS', LIMITS.chargeS[1], fits);
  if (fits(r)) return r;
  r = lowerMagazine(r, 1, fits);
  if (fits(r)) return r;
  for (const [field, target] of [['kick', LIMITS.kick[1]], ['selfDamage', LIMITS.selfDamage[1]]] as const) {
    r = payPrice(r, field, target, fits);
    if (fits(r)) return r;
  }

  // A swing never reloads (pullRate), so its hard price is its swing rate, down to LIMITS.rate[0].
  if (r.emitter.kind === 'melee' && r.emitter.rate > LIMITS.rate[0]) {
    const swung = r;
    const sr = swung.emitter.rate;
    r = smallestStep((s) => withEmitter(swung, { rate: lerp(sr, LIMITS.rate[0], s) }), fits);
    if (fits(r)) return r;
  }

  // The rest of rule power: the largest common factor that fits.
  const priced = r;
  r = smallestStep((s) => scalePower(priced, 1 - s), fits);
  if (fits(r)) return r;

  // Not enough: lower rule power and child damage together, from the priced recipe.
  // The power floors give way only here, where nothing else is left to pay with.
  return smallestStep((s) => scaleChildDamage(scalePower(priced, 1 - s, false), 1 - s), fits);
}

/** Under the floor: raise damage, capped at LIMITS.damage[1], to the smallest value that reaches the floor. */
function raise(start: Recipe, budget: number): Recipe {
  const d0 = start.projectile.damage;
  const cap = LIMITS.damage[1];
  if (d0 >= cap) return start;
  return smallestStep((s) => withDamage(start, lerp(d0, cap, s)), (x) => cost(x) >= FLOOR * budget);
}

/**
 * The recipe moved into [60%, 100%] of `budget` where it can be. Over budget:
 * lower damage (to no less than 40%), then rate (to no less than 40%), then soft
 * prices (magazine to a quarter but at least 4, reload to 3 s, charge to 2.5 s),
 * then rule power to half, then hard prices (reloadS toward 8, chargeS toward 6
 * on the charge emitter, magazine toward 1, kick to 1, selfDamage toward 2), then
 * the rest of rule power, then rule power and child damage together (see lower).
 * Each step goes only as far as needed. Under 60%: raise damage, capped at 100. Rules and kinds are
 * never removed or changed. Pure; the output passes normalize unchanged and has a
 * fresh description. A recipe already in range comes back the same apart from that.
 */
export function fitToBudget(r: Recipe, budget: number): Recipe {
  let out = normalize(r);
  if (cost(out) > budget) out = lower(out, budget);
  if (cost(out) < FLOOR * budget) out = raise(out, budget);
  out = normalize(out);
  return { ...out, description: describe(out) };
}

/** Seconds of the burst an edit must not lower: what the gun deals in its first second from a full magazine. */
export const BURST_S = 1;
/** Sustained damage a second of the gun's own shots on one target: damage × shots × pulls a second (magazine and reload counted). */
export function sustainedDps(r: Recipe): number {
  return r.projectile.damage * Math.max(1, r.emitter.count) * spreadHits(r.emitter.spreadDeg) * pullRate(r.emitter);
}
/**
 * The damage of the gun's own shots in its first BURST_S seconds from a full magazine: the first pull, then
 * as many more as the gap (and wind-up) allow, counted fractionally so a quicker gun always counts for more,
 * never more than the magazine holds (a melee swing has no magazine).
 */
export function burstDamage(r: Recipe): number {
  const e = r.emitter;
  const gap = 1 / Math.max(1e-6, pullRate({ ...e, magazine: 1e6, reloadS: 0 }));
  const more = Math.max(0, BURST_S / gap);
  const pulls = 1 + (e.kind === 'melee' ? more : Math.min(Math.max(0, e.magazine - 1), more));
  return r.projectile.damage * Math.max(1, e.count) * spreadHits(e.spreadDeg) * pulls;
}
