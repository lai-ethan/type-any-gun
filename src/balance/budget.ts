// The power budget: the matcher or model decides what a gun does, this decides
// how strong it is. cost() puts a number on a recipe; fitToBudget() moves a
// recipe into [60%, 100%] of a room's budget by changing numbers only, never
// removing a rule or changing a kind.
// Pure and deterministic: no three.js, no DOM, no randomness, no clock.

import { describe } from '../recipe/describe';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../recipe/parts';
import { LIMITS, normalize, type Emitter, type Recipe, type Rule } from '../recipe/schema';

/** Fraction of the budget below which a gun is raised. */
const FLOOR = 0.6;
/** Damage is never lowered below this fraction of its starting value. */
const DAMAGE_FLOOR = 0.4;
/** Self-damage credit per point of selfDamage per effective shot. */
const SELF_DAMAGE_CREDIT = 15;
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

/** Expected firings relative to onFire. onTimer's table entry is 1 and is divided by the rule's everyS. */
function freqOf(rule: Rule): number {
  const f = TRIGGERS[rule.trigger]?.freq ?? 0;
  return rule.trigger === 'onTimer' ? f / atLeast(rule.everyS, LIMITS.everyS[0]) : f;
}

function effRateOf(e: Emitter): number {
  return 1 / (1 / atLeast(e.rate, RATE_MIN) + atLeast(e.chargeS, 0));
}

/** `depth` is 1 for the top-level recipe; at LIMITS.maxDepth the sim ignores spawn and split, so they cost nothing. */
function costAt(r: Recipe, depth: number): number {
  const e = r.emitter;
  const p = r.projectile;
  const rate = atLeast(e.rate, RATE_MIN);
  const effRate = effRateOf(e);
  const firing = atLeast(e.magazine, 1) / rate;
  const duty = firing / (firing + atLeast(e.reloadS, 0));
  let flightMult = 1;
  for (const f of new Set(p.flight)) flightMult *= FLIGHTS[f]?.mult ?? 1;
  let total = effRate * atLeast(e.count, 0) * atLeast(p.damage, 0) * duty * 0.5 * (1 + atLeast(p.size, 0)) * flightMult;

  for (const rule of r.rules) {
    const fx = rule.effect;
    if ((fx.kind === 'spawn' || fx.kind === 'split') && depth >= LIMITS.maxDepth) continue;
    const freq = freqOf(rule);
    total += (EFFECTS[fx.kind]?.cost ?? 0) * atLeast(fx.power, 0) * freq * effRate;
    if (fx.kind === 'spawn') {
      const child = fx.child ?? halfCopy(r);
      total += 0.5 * costAt(child, depth + 1) * atLeast(fx.count, 0) * freq;
    }
  }

  total -= SELF_DAMAGE_CREDIT * atLeast(e.selfDamage, 0) * effRate;
  return Math.max(0, total);
}

/**
 * Power points of a recipe. effRate = 1 / (1/rate + chargeS),
 * duty = (magazine/rate) / (magazine/rate + reloadS),
 * base = effRate × count × damage × duty × 0.5 × (1 + size) × Π flight mult;
 * each rule adds EFFECTS cost × power × freq × effRate, a spawn also
 * 0.5 × cost(child) × count × freq; minus 15 × selfDamage × effRate. Never negative.
 */
export function cost(r: Recipe): number {
  return costAt(r, 1);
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

/** Every rule's power, at every depth, times f. */
function scalePower(r: Recipe, f: number): Recipe {
  return {
    ...r,
    rules: r.rules.map((rule) => {
      const effect = { ...rule.effect, power: rule.effect.power * f };
      if (rule.effect.child) effect.child = scalePower(rule.effect.child, f);
      return { ...rule, effect };
    }),
  };
}

/** Damage of every spawned child recipe, at every depth below the top, times f. */
function scaleChildDamage(r: Recipe, f: number): Recipe {
  return {
    ...r,
    rules: r.rules.map((rule) => {
      const child = rule.effect.child;
      if (!child) return rule;
      const scaled = scaleChildDamage(withDamage(child, child.projectile.damage * f), f);
      return { ...rule, effect: { ...rule.effect, child: scaled } };
    }),
  };
}

/** Over budget: damage, then prices, then rule power, then rule power with child damage. */
function lower(start: Recipe, budget: number): Recipe {
  const fits = (x: Recipe) => cost(x) <= budget;
  let r = start;

  const d0 = r.projectile.damage;
  r = smallestStep((s) => withDamage(start, lerp(d0, d0 * DAMAGE_FLOOR, s)), fits);
  if (fits(r)) return r;

  // Magazine is an integer: the largest magazine that fits, else 1.
  const m0 = r.emitter.magazine;
  if (m0 > 1) {
    const base = r;
    let lo = 1;
    let hi = m0;
    if (fits(withEmitter(base, { magazine: 1 }))) {
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (fits(withEmitter(base, { magazine: mid }))) lo = mid; else hi = mid;
      }
    }
    r = withEmitter(base, { magazine: lo });
    if (fits(r)) return r;
  }

  // kick does not enter cost(): it is paid only if the gun is still over after the charge.
  const prices = [
    ['reloadS', LIMITS.reloadS[1]], ['chargeS', LIMITS.chargeS[1]], ['kick', LIMITS.kick[1]], ['selfDamage', LIMITS.selfDamage[1]],
  ] as const;
  for (const [field, target] of prices) {
    const base = r;
    const from = base.emitter[field];
    if (from >= target) continue;
    r = smallestStep((s) => withEmitter(base, { [field]: lerp(from, target, s) }), fits);
    if (fits(r)) return r;
  }

  // Rule power alone: the largest common factor that fits (smallest step down from 1).
  const priced = r;
  r = smallestStep((s) => scalePower(priced, 1 - s), fits);
  if (fits(r)) return r;

  // Not enough: lower rule power and child damage together, from the priced recipe.
  return smallestStep((s) => scaleChildDamage(scalePower(priced, 1 - s), 1 - s), fits);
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
 * lower damage (to no less than 40%), then pay prices in order (magazine toward 1,
 * reloadS toward 8, chargeS toward 6, kick to 1, selfDamage toward 2), then scale
 * every rule's power, then rule power and child damage together. Each step goes only
 * as far as needed. Under 60%: raise damage, capped at 100. Rules and kinds are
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
