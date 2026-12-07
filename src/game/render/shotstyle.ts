// What a live shot should look like, read from its recipe. Pure: no three.js.
//
//   glyph   the recipe's characters on a card (projectile.shape glyph)
//   beam    a beam gun's shot: a hot core inside a long glowing tracer
//   mine    sticky flight (mines, C4): a flat puck with a blinking light once it lands
//   nuke    a big blast (radius ≥ 8 or size ≥ 0.7) that falls: a fat bomb with a glowing band
//   meteor  explodes and burns, falling but not thrown: a burning rock
//   bomb    explodes and falls or is thrown (or is slow): a dark ball with a lit fuse
//   rocket  explodes and flies fast and straight (rockets, missiles): a finned body with an exhaust flame
//   vortex  pulls (tornado): a spinning funnel
//   bubble  lifts (gravity flip) as a ball: a see-through bubble
//   drone   homes and shocks: a little quad drone
//   blade   a disc: a spinning saw blade with a glowing rim
//   crystal a shard: a glowing crystal along its flight
//   block   a cube: a tumbling block
//   plasma  everything else: a bright ball in a glow shell
//
// The trail adds particles behind the shot by what it does on hit: fire (burn,
// meteors), frost (freeze), spark (shock), smoke (rocket exhaust), fuse (bombs,
// nukes), dust (vortex), or none.

import type { EffectKind, Recipe } from '../../recipe/schema';
import { parseModel } from '../../recipe/model';

export type ShotStyle = 'glyph' | 'beam' | 'mine' | 'nuke' | 'meteor' | 'bomb' | 'rocket' | 'vortex' | 'bubble' | 'drone'
  | 'blade' | 'crystal' | 'block' | 'plasma' | 'wave';
export type ShotTrail = 'none' | 'fire' | 'frost' | 'spark' | 'smoke' | 'fuse' | 'dust';

export interface ShotLook { style: ShotStyle; trail: ShotTrail }

/** Effects this recipe's own rules apply (not its children's). */
function effects(r: Recipe): Set<EffectKind> {
  const s = new Set<EffectKind>();
  for (const rule of r.rules) s.add(rule.effect.kind);
  return s;
}

/** The widest explosion this recipe's own rules make (0 for none). */
export function blastRadius(r: Recipe): number {
  let m = 0;
  for (const rule of r.rules) if (rule.effect.kind === 'explode') m = Math.max(m, rule.effect.radius);
  return m;
}

/** A blast at least this wide (or a payload this big) is drawn as a nuke. */
const NUKE_RADIUS = 8;
const NUKE_SIZE = 0.7;

/** A thrown, falling or slow exploding shot is a bomb; a fast one a rocket. */
const ROCKET_MIN_SPEED = 25;

export function shotLook(r: Recipe): ShotLook {
  const fx = effects(r);
  const p = r.projectile;
  const explodes = fx.has('explode');
  const thrown = r.emitter.kind === 'thrown';
  const falls = p.gravity > 0 || thrown || p.speed < ROCKET_MIN_SPEED;
  let style: ShotStyle;
  if (p.shape === 'glyph') style = 'glyph';
  // A wave (a shout, a sound blast) is a widening ring, whatever it carries.
  else if (p.shape === 'wave') style = 'wave';
  else if (r.emitter.kind === 'beam') style = 'beam';
  // A payload the concept engine described (recipe/model.ts) flies as its own model.
  else if (parseModel(p.model)) style = 'glyph';
  else if (p.flight.includes('sticky')) style = 'mine';
  else if (explodes && falls && (blastRadius(r) >= NUKE_RADIUS || p.size >= NUKE_SIZE)) style = 'nuke';
  else if (explodes && fx.has('burn') && p.gravity > 0 && !thrown) style = 'meteor';
  else if (explodes && falls) style = 'bomb';
  else if (explodes) style = 'rocket';
  else if (fx.has('pull') && p.shape === 'sphere') style = 'vortex';
  else if (fx.has('gravityFlip') && p.shape === 'sphere') style = 'bubble';
  else if (fx.has('shock') && p.flight.includes('homing') && p.shape === 'sphere') style = 'drone';
  else if (p.shape === 'disc') style = 'blade';
  else if (p.shape === 'shard') style = 'crystal';
  else if (p.shape === 'cube') style = 'block';
  else style = 'plasma';
  let trail: ShotTrail = 'none';
  if (style === 'rocket') trail = 'smoke';
  else if (style === 'meteor') trail = 'fire';
  else if (style === 'bomb' || style === 'nuke') trail = 'fuse';
  else if (style === 'vortex') trail = 'dust';
  else {
    // The newest effect leads (a freeze picked onto a burning gun trails frost now).
    const TRAIL: Partial<Record<string, ShotTrail>> = { burn: 'fire', zone: 'fire', freeze: 'frost', freezeTime: 'frost', slowEnemies: 'frost', shock: 'spark', ricochet: 'spark' };
    for (let i = r.rules.length - 1; i >= 0 && trail === 'none'; i--) trail = TRAIL[r.rules[i]!.effect.kind] ?? 'none';
  }
  return { style, trail };
}

const cache = new WeakMap<Recipe, ShotLook>();

/** shotLook, cached per recipe object (recipes are not mutated once built). */
export function shotLookOf(r: Recipe): ShotLook {
  let l = cache.get(r);
  if (!l) { l = shotLook(r); cache.set(r, l); }
  return l;
}
