// The gun's power budget as the run and the range keep it between prompts: the tuning grant every edit
// earns, the stats the player asked for and keeps ("pins"), and the composed ledger the POWER panel shows.
//
//   tuning   every edit (between rooms, or in the range) adds TUNING_STEP of the budget, up to TUNING_MAX
//            over a run: an edit is paid from it first, so typing changes never feel like a tax.
//   pins     what the player typed outright (a 3 s charge, double the damage, a bigger magazine) survives
//            calibration: calibrate() fits the gun's dps by moving its damage; a pin then puts the asked
//            number back and pays for it from the other stat (rate for damage, damage for rate). Pins are
//            absolute values, so applying them twice changes nothing.
//   ledger   composeBudget of each edit onto the gun before it, so every costly word keeps its row.
// Pure: no DOM, no clock.

import { composeBudget, rescale, withoutReplaced, type Budget } from '../balance/ledger';
import { boundsFor } from '../balance/classes';
import { CHARGE_DAMAGE_MAX, LIMITS, UNDO_DEPTH, normalize, type Recipe } from '../recipe/schema';
import type { StatKey } from '../interpret/stats';

/**
 * Budget each of the first TUNING_EARLY edits (a PICK A CHANGE card, a range edit) grants, a share of the gun's budget:
 * one card a clear is all a run gains now the perk draft is gone, so each lands as a step a player feels (+25%).
 */
export const TUNING_STEP = 0.25;
export const TUNING_EARLY = 4;
/** Each later edit grants this much. */
export const TUNING_LATE_STEP = 0.12;
/** The most tuning a run (or a range gun) can bank. */
export const TUNING_MAX = 1.6;
/** The longest charge a typed time is honoured to, s. */
export const TYPED_CHARGE_MAX_S = 5;

/** Budget multiplier after `edits` edits. */
export function tuningMul(edits: number): number {
  const n = Math.max(0, edits);
  return 1 + Math.min(TUNING_MAX, TUNING_STEP * Math.min(n, TUNING_EARLY) + TUNING_LATE_STEP * Math.max(0, n - TUNING_EARLY));
}

/** A stat the player asked for: interpret()'s `asked` (stats.ts StatOp's stat, factor and set). */
export interface Asked { stat: StatKey; factor: number; set?: number }

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };

/** A charge time typed in so many words ("a 3 second charge", "charges for 4 seconds"), else undefined. */
export function typedChargeS(text: string): number | undefined {
  const t = text.toLowerCase();
  if (!/charg/.test(t)) return undefined;
  const m = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|half)[\s-]*(?:a\s+)?(?:seconds?|secs?|s)\b/.exec(t);
  if (!m) return undefined;
  const n = WORD_NUM[m[1]!] ?? Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Asked numbers kept through calibration (absolute values). */
export interface Pins { rate?: number; chargeS?: number; magazine?: number; reloadS?: number }

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** The most a shot of `r` may deal: a charged shot CHARGE_DAMAGE_MAX, any other LIMITS.damage (or what it already has). */
export function damageCap(r: Recipe): number {
  return Math.max(r.emitter.kind === 'charge' ? CHARGE_DAMAGE_MAX : LIMITS.damage[1], r.projectile.damage);
}

/** The lowest and highest fire rate `r` may have (its class's bounds, within LIMITS). */
function rateRange(r: Recipe): [number, number] {
  const b = boundsFor(r).rate;
  return [Math.max(LIMITS.rate[0], b?.[0] ?? LIMITS.rate[0]), Math.min(LIMITS.rate[1], b?.[1] ?? LIMITS.rate[1])];
}

/**
 * `armed` (calibrate()'s output) with the pins put back: a pinned rate keeps the dps of the gun's own shots
 * (damage × rate) by moving damage the other way, capped at LIMITS.damage (then the rate gives the rest back);
 * a pinned charge, magazine or reload is set as it is. Idempotent.
 */
export function applyPins(armed: Recipe, pins: Pins | null | undefined): Recipe {
  if (!pins) return armed;
  const r = normalize(armed);
  const e = { ...r.emitter };
  const p = { ...r.projectile };
  if (pins.rate !== undefined && e.kind !== 'melee' && e.rate > 0) {
    const [lo, hi] = rateRange(r);
    let rate = clamp(pins.rate, lo, hi);
    let dmg = (p.damage * e.rate) / rate;
    const cap = damageCap(r);
    if (dmg > cap) { rate = clamp((p.damage * e.rate) / cap, lo, hi); dmg = (p.damage * e.rate) / rate; }
    e.rate = rate;
    p.damage = Math.min(dmg, cap);
  }
  if (pins.chargeS !== undefined && e.kind === 'charge') e.chargeS = clamp(pins.chargeS, LIMITS.chargeS[0], TYPED_CHARGE_MAX_S);
  if (pins.magazine !== undefined && e.kind !== 'melee') e.magazine = Math.round(clamp(pins.magazine, LIMITS.magazine[0], LIMITS.magazine[1]));
  if (pins.reloadS !== undefined && e.kind !== 'melee') e.reloadS = clamp(pins.reloadS, LIMITS.reloadS[0], LIMITS.reloadS[1]);
  return { ...r, emitter: e, projectile: p };
}

/**
 * The pins after an edit: `before` is the armed gun before it (null for a new gun), `after` the armed edit
 * (calibrated, with the old pins), `asked` what the words asked. A damage ask pins the rate that gives the asked
 * damage; a rate ask pins the asked rate; a typed charge, magazine or reload pins it. A new gun, or a gun whose
 * firing changed kind, starts with no pins.
 */
export function pinsAfter(old: Pins | null | undefined, before: Recipe | null | undefined, after: Recipe, asked: readonly Asked[]): Pins {
  const a = normalize(after);
  const b = before ? normalize(before) : null;
  const pins: Pins = b && b.emitter.kind === a.emitter.kind && (b.cls ?? '') === (a.cls ?? '') ? { ...(old ?? {}) } : {};
  for (const q of asked) {
    switch (q.stat) {
      case 'charge':
        if (a.emitter.kind !== 'charge') break;
        if (q.set !== undefined) pins.chargeS = clamp(q.set, LIMITS.chargeS[0], TYPED_CHARGE_MAX_S);
        else if (b && b.emitter.kind === 'charge' && q.factor > 0) pins.chargeS = clamp(b.emitter.chargeS * q.factor, LIMITS.chargeS[0], TYPED_CHARGE_MAX_S);
        break;
      case 'damage': {
        if (!b || a.emitter.kind === 'melee' || q.factor <= 0) break;
        const want = Math.min(damageCap(b), b.projectile.damage * q.factor);
        if (a.projectile.damage > 0 && Math.abs(a.projectile.damage - want) > 0.02 * want) pins.rate = (a.emitter.rate * a.projectile.damage) / want;
        break;
      }
      case 'rate': {
        if (!b || a.emitter.kind === 'melee' || q.factor <= 0) break;
        pins.rate = b.emitter.rate * q.factor;
        break;
      }
      case 'magazine':
        if (a.emitter.kind === 'melee') break;
        if (q.set !== undefined) pins.magazine = q.set;
        else if (b && q.factor > 0) pins.magazine = Math.max(1, Math.round(b.emitter.magazine * q.factor));
        break;
      case 'reload':
        if (a.emitter.kind === 'melee') break;
        if (q.set !== undefined) pins.reloadS = q.set;
        else if (b && q.factor > 0) pins.reloadS = b.emitter.reloadS * q.factor;
        break;
      default:
        break;
    }
  }
  return pins;
}

/**
 * The ledger of the gun after a prompt: a new gun's own budget at `total`, or an edit composed onto the gun
 * before it. The edit was priced as shares of the gun after it; at `total` (the budget before plus this edit's
 * tuning) its words take their share and the gun before keeps the rest, so an edit that costs no more than its
 * tuning leaves every earlier row where it was. Budgets are kept at BUDGET_TOTAL × tuningMul; the panel rescales.
 */
export function nextLedger(prev: Budget | null, result: Budget | undefined, edit: boolean, total: number, replaced: readonly string[] = []): Budget | null {
  if (!result) return edit && prev ? rescale(withoutReplaced(prev, replaced), Math.round(total)) : null;
  const at = rescale(result, Math.round(total));
  return edit ? composeBudget(prev, at, replaced) : at;
}

/** interpret() read the text as "undo" and went back to the gun before the last change (edits.ts). */
export function wasUndo(result: { readNotes: readonly string[] }): boolean {
  return result.readNotes.includes('undid the last change');
}

/**
 * The gun states an "undo" can go back to, newest last (at most UNDO_DEPTH, as Recipe.undo keeps): each one
 * is the gun exactly as it was armed and priced before an edit, so undo restores it rather than re-deriving it.
 */
export class GunHistory<T> {
  private states: T[] = [];
  push(s: T): void {
    this.states.push(s);
    if (this.states.length > UNDO_DEPTH) this.states.shift();
  }
  pop(): T | undefined { return this.states.pop(); }
  /** The newest state, left in place. */
  peek(): T | undefined { return this.states[this.states.length - 1]; }
  clear(): void { this.states = []; }
  get size(): number { return this.states.length; }
}

/** A ledger shown at `total` (the room's budget × tuning, in display points). */
export function ledgerAt(b: Budget | null, total: number): Budget | null {
  return b ? rescale(b, Math.max(1, Math.round(total))) : null;
}
