// A payload's look as a compact string a recipe can carry (projectile.model): what the shot
// is shaped like, what it is made of, its surface, whether it is alive, and two colours.
//   shape.material.surface.flags.main.accent      e.g. "disc.plastic.sl.-.2fbf3a.f4f4f4"
// surface is a two-letter code or '-', flags is 'a' (alive) or '-', colours are hex without '#'.
// At most MODEL_MAX characters of [a-z0-9.-]; the renderer turns it into a model (payloadmodel.ts).
// Pure: no DOM, no three.js.

import { MODEL_MAX } from './schema';

export const MODEL_SHAPES = ['ball', 'disc', 'blob', 'cloud', 'stick', 'blade', 'slab', 'creature', 'ring', 'cone', 'shard', 'drop', 'box'] as const;
export const MODEL_MATERIALS = ['metal', 'stone', 'wood', 'flesh', 'goo', 'gas', 'liquid', 'fire', 'ice', 'energy', 'food', 'paper', 'glass',
  'cloth', 'bone', 'plastic', 'rubber', 'plant', 'dirt', 'crystal', 'sand', 'smoke', 'light', 'sound', 'shadow'] as const;
export const MODEL_SURFACES = ['slippery', 'sticky', 'spiky', 'bouncy', 'brittle', 'soft', 'sharp', 'hard', 'fluffy', 'rough'] as const;

export type ModelShape = typeof MODEL_SHAPES[number];
export type ModelMaterial = typeof MODEL_MATERIALS[number];
export type ModelSurface = typeof MODEL_SURFACES[number];

export interface ModelSpec {
  shape: ModelShape;
  material: ModelMaterial;
  surface?: ModelSurface;
  alive: boolean;
  /** Main and accent colour, '#rrggbb'. */
  colours: [string, string];
}

const SURFACE_CODE: Record<ModelSurface, string> = {
  slippery: 'sl', sticky: 'st', spiky: 'sp', bouncy: 'bo', brittle: 'br', soft: 'so', sharp: 'sh', hard: 'ha', fluffy: 'fl', rough: 'ro',
};
const CODE_SURFACE = new Map(Object.entries(SURFACE_CODE).map(([k, v]) => [v, k as ModelSurface]));
const HEX = /^#?([0-9a-f]{6})$/i;

const hex6 = (c: string | undefined, fallback: string): string => (HEX.exec(c ?? '')?.[1] ?? fallback).toLowerCase();

/** The descriptor string for a spec; unknown shapes or materials fall back to a stone ball. */
export function encodeModel(spec: { shape?: string; material?: string; surface?: string; alive?: boolean; colours?: readonly string[] }): string {
  const shape = (MODEL_SHAPES as readonly string[]).includes(spec.shape ?? '') ? spec.shape! : 'ball';
  const material = (MODEL_MATERIALS as readonly string[]).includes(spec.material ?? '') ? spec.material! : 'stone';
  const surface = SURFACE_CODE[spec.surface as ModelSurface] ?? '-';
  const c = spec.colours ?? [];
  const out = [shape, material, surface, spec.alive ? 'a' : '-', hex6(c[0], '8a8378'), hex6(c[1], '5e584f')].join('.');
  return out.slice(0, MODEL_MAX);
}

/** The spec of a descriptor, or null when it is not one (a hand-made model key, stray text). */
export function parseModel(s: string | undefined): ModelSpec | null {
  if (typeof s !== 'string' || s.length > MODEL_MAX) return null;
  const parts = s.split('.');
  if (parts.length !== 6) return null;
  const [shape, material, surface, flags, c1, c2] = parts as [string, string, string, string, string, string];
  if (!(MODEL_SHAPES as readonly string[]).includes(shape) || !(MODEL_MATERIALS as readonly string[]).includes(material)) return null;
  if (surface !== '-' && !CODE_SURFACE.has(surface)) return null;
  if (flags !== '-' && flags !== 'a') return null;
  if (!HEX.test(c1) || !HEX.test(c2)) return null;
  return {
    shape: shape as ModelShape, material: material as ModelMaterial,
    ...(surface !== '-' ? { surface: CODE_SURFACE.get(surface)! } : {}),
    alive: flags === 'a', colours: [`#${c1}`, `#${c2}`],
  };
}
