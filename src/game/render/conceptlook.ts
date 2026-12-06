// What the concept engine put on a recipe, drawn: the payload's model descriptor
// (recipe/model.ts, projectile.model) becomes a procedural payload model
// (payloadmodel.ts), and the look's trail and impact flavours ride on that model's
// matter so matterfx.ts can draw them (stink wisps, drips, confetti, hearts...).
//
// A hand-made glyph model still wins over a descriptor (a 🐱 keeps its cat), but
// takes the descriptor's matter when it has none of its own. Models are cached by
// what they are made from, so the same gun always gets the same model object
// (ModelLayer keys its meshes by model).

import { encodeModel, parseModel, type ModelSpec } from '../../recipe/model';
import { gunTheme, letterGlyph, typedOf } from './guntheme';
import type { ImpactKind, Recipe, TrailKind } from '../../recipe/schema';
import type { Landing } from './matterfx';
import { registerPayload, type PayloadDesc } from './payloadmodel';
import { findShotModel, shotModelFor, type ModelMatter, type ShotModel } from './shotmodels';
import { typedObject } from './objectmodels';

/** How each impact flavour lands (matterfx.ts landings). */
export const IMPACT_LANDING: Record<ImpactKind, Landing> = {
  splat: 'puddle', splash: 'puddle', shatter: 'shatter', puff: 'cloud', bonk: 'bonk', slice: 'sparks', scorch: 'embers',
  zap: 'flare', blast: 'flare', crunch: 'crumbs', poof: 'poof', pop: 'confetti', ring: 'bonk', squish: 'stick',
};

/** Trail flavours matterfx draws on its own (the rest come from the shot's style trail). */
export const FLAVOUR_TRAILS: readonly TrailKind[] = ['drips', 'stink', 'sparkle', 'bubbles', 'confetti', 'leaves', 'feathers', 'dust', 'hearts', 'notes'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The payload description for a model spec. */
export function payloadDescOf(spec: ModelSpec, seedKey = ''): PayloadDesc {
  return {
    shape: spec.shape, material: spec.material, ...(spec.surface ? { surface: spec.surface } : {}),
    colours: [...spec.colours], alive: spec.alive, seed: hash(seedKey),
  };
}

const byDescriptor = new Map<string, ShotModel | null>();

/** The model for a descriptor string (registered under it), or null when it is not one. */
export function descriptorModel(s: string | undefined): ShotModel | null {
  if (!s) return null;
  let m = byDescriptor.get(s);
  if (m === undefined) {
    const spec = parseModel(s);
    m = spec ? registerPayload(`model:${s}`, payloadDescOf(spec, s)) : null;
    byDescriptor.set(s, m);
  }
  return m;
}

/** True when the recipe's shot is drawn as a model (a glyph or a model descriptor). */
export function drawsModel(r: Pick<Recipe, 'projectile'>): boolean {
  return r.projectile.shape === 'glyph' || parseModel(r.projectile.model) !== null;
}

const derived = new Map<string, ShotModel>();

/** Materials with no shape of their own: drawn from the descriptor, whatever glyph the matcher picked. */
const POURS = new Set(['liquid', 'goo', 'gas', 'fire']);

/**
 * The model a recipe's shots are drawn as: a hand-made glyph model (unless the descriptor is a pour),
 * else its descriptor's, else the glyph fallback; null when the recipe draws no model. The look's trail
 * and impact flavours ride on the model's matter (`flavour`, `landing`).
 */

export function recipeModel(r: Pick<Recipe, 'projectile'> & { look?: Partial<Pick<Recipe['look'], 'trail' | 'impact' | 'primary' | 'secondary'>> }): ShotModel | null {
  const p = r.projectile;
  const desc = descriptorModel(p.model);
  const glyph = p.shape === 'glyph' && p.glyph ? p.glyph : '';
  // A pour is drawn as what pours (chicken soup as soup, not as a chicken); a solid thing keeps its glyph's own model.
  const pour = !!desc?.matter && POURS.has(desc.matter.material);
  const own = glyph && !pour ? findShotModel(glyph) : undefined;
  const base = own ?? desc ?? (glyph ? shotModelFor(glyph) : null);
  if (!base) return null;
  const trail = r.look?.trail && FLAVOUR_TRAILS.includes(r.look.trail) ? r.look.trail : undefined;
  const landing = r.look?.impact ? IMPACT_LANDING[r.look.impact] : undefined;
  const matter = base.matter ?? desc?.matter;
  if (!trail && !landing && matter === base.matter) return base;
  const key = `${glyph}|${p.model ?? ''}|${trail ?? ''}|${landing ?? ''}|${matter ? '' : `${r.look?.primary}${r.look?.secondary}`}`;
  let m = derived.get(key);
  if (!m) {
    const own: ModelMatter = matter ?? { material: 'stone', surface: null, colours: [r.look?.primary ?? '#cccccc', r.look?.secondary ?? '#888888', '#ffffff'], alive: false };
    m = { ...base, matter: { ...own, ...(trail ? { flavour: trail } : {}), ...(landing ? { landing } : {}) } };
    derived.set(key, m);
  }
  return m;
}

const themedShot = new WeakMap<object, { typed: string; m: ShotModel }>();
const objectShot = new Map<string, ShotModel>();

/** A typed thing's model (objectmodels.ts) with the look's trail and impact flavours on its matter. */
export function objectShotModel(base: ShotModel, look: Partial<Pick<Recipe['look'], 'trail' | 'impact'>> | undefined, id: string): ShotModel {
  const trail = look?.trail && FLAVOUR_TRAILS.includes(look.trail) ? look.trail : undefined;
  const landing = look?.impact ? IMPACT_LANDING[look.impact] : undefined;
  if (!base.matter || (!trail && !landing)) return base;
  const key = `${id}|${trail ?? ''}|${landing ?? ''}`;
  let m = objectShot.get(key);
  if (!m) {
    m = { ...base, matter: { ...base.matter, ...(trail ? { flavour: trail } : {}), ...(landing ? { landing } : {}) } };
    objectShot.set(key, m);
  }
  return m;
}

/**
 * The typed thing's own model when the shot flies as a thing typed by name (projectile.thing or a typed
 * object: a wooden boomerang, an anvil), else null. Such a shot keeps its own colours unless one was typed.
 */
export function thingShotModel(r: Pick<Recipe, 'projectile' | 'look' | 'emitter'>): ShotModel | null {
  const obj = typedObject(typedOf(r) ?? '', r.look.name, r.projectile.thing);
  if (obj) return obj.shot;
  return r.projectile.thing ? findShotModel(r.projectile.thing) ?? null : null;
}

const HEX = /^#[0-9a-f]{6}$/i;
/**
 * A model's own colour, when it has one: its trail colour (a boomerang's pale wood, a bee's yellow). A model
 * whose trail is the shot's own colour ('p') is made to be painted, and has none.
 */
export function ownColour(m: ShotModel): string | null {
  return m.trail && HEX.test(m.trail) ? m.trail : null;
}

/**
 * The model a player's shot always flies as (never a letter, never a bare sphere): the recipe's
 * own model (a hand-made glyph model or its descriptor's), else the payload the gun is themed
 * from (guntheme.ts: a noun hint, an invented thing, or a slug / pellet / bolt / drop derived from
 * what the gun does), with the look's trail and impact flavours. Cached per recipe object.
 */
export function shotPayloadModel(r: Pick<Recipe, 'projectile' | 'look' | 'emitter' | 'rules'>): ShotModel {
  const typed = typedOf(r) ?? '';
  const hit = themedShot.get(r);
  if (hit && hit.typed === typed) return hit.m;
  let m: ShotModel;
  const p = r.projectile;
  // A thing typed by name (an anvil, a sock, a stapler's staples) flies as itself, whatever glyph or descriptor the matcher picked.
  const obj = typedObject(typed, r.look.name, p.thing);
  // projectile.thing names what the shot is: a hand-made model by that noun beats the glyph and the descriptor.
  const named = obj ? null : p.thing ? findShotModel(p.thing) : undefined;
  if (obj || named) {
    m = obj ? objectShotModel(obj.shot, r.look, `${obj.id}:${obj.body ? 'ammo' : 'self'}`) : objectShotModel(named!, r.look, `thing:${p.thing}`);
    themedShot.set(r, { typed, m });
    return m;
  }
  const glyph = p.shape === 'glyph' && p.glyph && !letterGlyph(p.glyph) ? p.glyph : '';
  const own = parseModel(p.model) || (glyph && findShotModel(glyph)) ? recipeModel(r) : null;
  if (own) m = own;
  else {
    const d = gunTheme(r).desc;
    const model = encodeModel({ shape: d.shape, material: d.material, surface: d.surface, alive: d.alive, colours: d.colours });
    m = recipeModel({ projectile: { ...p, shape: 'sphere', glyph: '', model }, look: r.look }) ?? shotModelFor(glyph);
  }
  themedShot.set(r, { typed, m });
  return m;
}
