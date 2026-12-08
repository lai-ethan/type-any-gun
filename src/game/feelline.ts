// The gun's FEEL LINE: how it plays, in terse caps fragments, built by rule from the recipe's own numbers and
// effects ("HEAVY · SLOW · 5 SHOTS · LOBBED · HITS HARD", "SWARM · FAST · 30 SHOTS · GLUE", "PISTOL · STEADY · 12 SHOTS",
// "MELEE · WIDE SWING · REACH 3.2 M"). It says what kind of gun it is, how often it fires, how many shots a magazine
// holds (seconds of fire for a beam or a stream), how the shot flies and how hard it lands, then what it does.
// Concrete counts and metres only: never a budget or "power" number. Shown under the gun's name on the build panel,
// briefly in the fight corner (room 1 and after a card changes it), on the pause screen and the end card. Pure.

import type { Recipe } from '../recipe/schema';
import { statParts } from '../recipe/statline';
import { meleeArcDeg } from '../sim/melee';
import { MELEE_REACH_M } from '../sim/sim';

/** The line's longest length; effect fragments past it are counted ("+2"). */
export const FEEL_MAX = 64;

/** A number with at most one decimal and no trailing ".0". */
const n1 = (x: number): string => String(Math.round(x * 10) / 10);

/**
 * How hard one shot lands is told by how much of the gun's damage it carries, not by its number (a room's budget
 * raises every gun's damage alike): at HARD_SHOTS_S shots a second or fewer each shot "HITS HARD"; at LIGHT_SHOTS_S
 * or more they are "LIGHT HITS".
 */
export const HARD_SHOTS_S = 2;
export const LIGHT_SHOTS_S = 7;

/** Pulls a second as played: a charge gun's draw counts. */
export function pullsPerS(r: Recipe): number {
  const e = r.emitter;
  const rate = Math.max(0.05, e.rate);
  return e.kind === 'charge' && e.chargeS > 0 ? 1 / (e.chargeS + 1 / rate) : rate;
}
/** Shots a second (each pull's count). */
export function shotsPerS(r: Recipe): number {
  return pullsPerS(r) * Math.max(1, r.emitter.count);
}
const hard = (r: Recipe) => shotsPerS(r) <= HARD_SHOTS_S;
const light = (r: Recipe) => shotsPerS(r) >= LIGHT_SHOTS_S;

/** How often it fires, in one or two words (pulls a second). */
export function paceWord(rate: number): string {
  if (rate < 1) return 'VERY SLOW';
  if (rate < 2) return 'SLOW';
  if (rate < 3.2) return 'PACED';
  if (rate < 5.5) return 'STEADY';
  if (rate < 10) return 'FAST';
  return 'VERY FAST';
}

/** What kind of gun it is, in a word or two, from how it fires and how its shot hits. */
export function kindWord(r: Recipe): string {
  const e = r.emitter, p = r.projectile;
  if (e.trap) return e.count > 1 ? `TRAPS ×${e.count}` : 'TRAP';
  switch (e.kind) {
    case 'melee': return (e.reach ?? MELEE_REACH_M) >= 4.5 ? 'LONG MELEE' : 'MELEE';
    case 'beam': return 'BEAM';
    case 'stream': return 'SPRAY';
    case 'charge': return e.count > 1 ? `CHARGE ×${e.count}` : 'CHARGE';
    case 'spread': return `SPREAD ×${e.count}`;
    case 'burst': return `BURST ×${e.count}`;
    case 'thrown': return e.count > 1 ? `THROWN ×${e.count}` : 'THROWN';
    case 'single': break;
  }
  if (e.count > 1) return `${e.count} AT ONCE`;
  if (hard(r) && p.size >= 0.3) return 'HEAVY';
  if (hard(r) && p.speed >= 80) return 'PRECISE';
  if (e.rate >= 10) return 'RAPID';
  if (e.rate >= 6) return p.size <= 0.12 ? 'SWARM' : 'QUICK';
  if (p.size >= 0.4) return 'BIG SHOT';
  if (r.rules.some((x) => x.effect.kind === 'explode' && (x.trigger === 'onHit' || x.trigger === 'onExpire'))) return 'LAUNCHER';
  return e.rate < 2.5 ? 'SINGLE' : 'PISTOL';
}

/** The handling fragments (always shown): kind, pace, magazine, flight, hit. */
export function handlingParts(r: Recipe): string[] {
  const e = r.emitter, p = r.projectile;
  const kind = kindWord(r);
  const out: string[] = [kind];
  if ((e.hands ?? 1) > 1) out.push('TWIN');
  if (e.kind === 'melee') {
    const reach = e.reach ?? MELEE_REACH_M;
    const arc = meleeArcDeg(e.spreadDeg, reach);
    out.push(arc >= 90 ? 'WIDE SWING' : arc <= 30 ? 'THRUST' : 'SWING');
    if (e.rate < 1.2) out.push('SLOW');
    else if (e.rate >= 2.5) out.push('QUICK');
    out.push(`REACH ${n1(reach)} M`);
    if (e.rate <= HARD_SHOTS_S) out.push('HITS HARD');
    return out;
  }
  if (e.kind === 'beam' || e.kind === 'stream') {
    out.push(`${n1(e.magazine / Math.max(0.1, e.rate))} S OF FIRE`);
    if (e.kind === 'stream' && p.speed <= 25) out.push('SHORT RANGE');
    return out;
  }
  if (e.trap) {
    out.push(paceWord(e.rate), `${e.magazine} TRAPS`);
    if (hard(r)) out.push('HITS HARD');
    return out;
  }
  if (e.kind === 'charge') out.push(e.chargeS > 0 ? `${n1(e.chargeS)} S DRAW` : 'DRAW');
  else if (kind !== 'RAPID') out.push(paceWord(e.rate));
  out.push(e.magazine <= 1 ? 'ONE AT A TIME' : `${e.magazine} SHOTS`);
  if (e.reloadS >= 2.5) out.push('SLOW RELOAD');
  if (p.gravity >= 0.5 && e.kind !== 'thrown') out.push('LOBBED');
  else if (p.gravity >= 0.2 && e.kind !== 'thrown') out.push('ARCS');
  else if (p.speed >= 100) out.push('FLIES FAST');
  else if (p.speed <= 30 && p.gravity < 0.2) out.push('FLIES SLOW');
  if (hard(r)) out.push('HITS HARD');
  else if (light(r) && e.kind !== 'spread') out.push('LIGHT HITS');
  if (p.size >= 0.45 && kind !== 'BIG SHOT' && kind !== 'HEAVY') out.push('BIG SHOT');
  return out;
}

/** Statline fragments the handling already says, or says better. */
const SAID = /^(?:AKIMBO)$/;

/** Everything else the gun does: flights, extras, effects (statline.ts), then its prices. */
export function extraParts(r: Recipe): { extras: string[]; prices: string[] } {
  const { body, prices } = statParts(r);
  return {
    extras: body.slice(1).filter((f) => !SAID.test(f)),
    prices: prices.filter((f) => f === 'HURTS YOU'),
  };
}

/** Handling fragments a line too long gives up first (the rest always stay). */
const SPARE = /^(?:SLOW RELOAD|FLIES FAST|FLIES SLOW|SHORT RANGE)$/;

/**
 * The whole feel line, about `max` characters at most: the handling always (a spare fragment goes when it is too long),
 * then what it does, at least the first of it ("+N" for what does not fit).
 */
export function feelLine(r: Recipe, max = FEEL_MAX): string {
  let hand = handlingParts(r);
  const { extras, prices } = extraParts(r);
  const join = (xs: readonly string[]) => xs.join(' · ');
  const line = (k: number) => join([...hand, ...extras.slice(0, k), ...(k < extras.length ? [`+${extras.length - k}`] : []), ...prices]);
  let k = extras.length;
  while (k > 1 && line(k).length > max) k--;
  while (line(k).length > max && hand.some((f) => SPARE.test(f))) {
    const i = hand.findIndex((f) => SPARE.test(f));
    hand = hand.filter((_, j) => j !== i);
  }
  while (k > 0 && line(k).length > max) k--;
  return line(k);
}
