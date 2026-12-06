// Small blocky 3D models for themed shots ("a gun that shoots chickens"), so a
// typed noun flies as the thing itself instead of a flat emoji card. Pure data
// and lookup: no three.js (shotmesh.ts builds and draws them).
//
// A model is a compact part table: boxes, balls, cones, cylinders, wedges, gems
// and rings in model units. Every model fits a sphere of radius MODEL_RADIUS
// centred on the origin, faces +z (its flight) with +y up, and has at most
// MAX_PARTS parts. A part's colour is a hex string, or 'p' / 's' for the shot's
// primary colour (and a darker shade of it); `glow` parts are drawn unlit and
// pulse. `motion` is the model's secondary motion in flight.
//
// Models are keyed by the recipe's glyph (projectile.glyph: an emoji from the
// matcher's GLYPHS table or the tagger) and also by plain nouns. Lookup ignores
// emoji variation selectors and case. Anything unknown (a last-resort letter, an
// emoji nobody modelled) gets FALLBACK_MODEL, a faceted gem in the shot's colours.
// Other systems add their own with registerShotModel(key, model).

export type PartShape = 'box' | 'ball' | 'cone' | 'cyl' | 'wedge' | 'gem' | 'ring' | 'tet';

export interface ModelPart {
  /** box: w×h×d cuboid. ball: low-poly ellipsoid w×h×d. cone: base w×d (ellipse) at -h/2, point +y. cyl: w×d ellipse, h tall (y).
   *  wedge: a box whose top edge is pinched to the back (a ramp). gem: an octahedron w×h×d. ring: a torus w×d across, h thick (in xz). tet: tetrahedron. */
  s: PartShape;
  w: number; h: number; d: number;
  x?: number; y?: number; z?: number;
  /** Euler rotation, radians, XYZ order (applied before the offset). */
  rx?: number; ry?: number; rz?: number;
  /** '#rrggbb', or 'p' (the shot's primary colour) or 's' (a darker shade of it). */
  c: string;
  /** Unlit and pulsing (eyes, flames, fuses, glints). */
  glow?: boolean;
}

/**
 * Secondary motion in flight:
 *   face     points along its flight (arrow, rocket, sword), rolling slowly at `rate`;
 *   tumble   end over end about its side axis at `rate` (banana, bone, axe, bottle);
 *   spin     flat, spinning about its up axis at `rate` (shuriken, disc, gear, coin, pizza);
 *   flap     faces its flight, bobbing and rocking as if flapping (chicken, bee, bird);
 *   wobble   faces its flight with a soft squash-and-wobble (frog, fish, ghost, heart, bubble);
 *   roll     rolls forward about its side axis at `rate` like a ball (snowball, rock, egg);
 *   puff     a gas cloud: drifts, breathes in and out and turns slowly (fart, smoke, spores);
 *   drip     goo: faces its flight, sagging and wobbling as it goes (slime, poop, jelly);
 *   stream   liquid: a run of droplets along its flight, stretched with speed (water, juice);
 *   scurry   a live thing: faces its flight, bobbing fast and wagging side to side (bugs, critters).
 */
export type ModelMotion = 'face' | 'tumble' | 'spin' | 'flap' | 'wobble' | 'roll' | 'puff' | 'drip' | 'stream' | 'scurry';

/** What a procedural payload is made of (payloadmodel.ts), for trails and impacts by material. */
export interface ModelMatter {
  material: string;
  surface: string | null;
  colours: readonly [string, string, string];
  alive: boolean;
  /** A trail flavour the look asked for (conceptlook.ts FLAVOUR_TRAILS), drawn besides the material's own. */
  flavour?: string;
  /** How it lands when the look names an impact (matterfx.ts Landing), instead of by its material. */
  landing?: string;
}

export interface ShotModel {
  parts: readonly ModelPart[];
  motion: ModelMotion;
  /** rad/s for spin, tumble, roll and face's roll. */
  rate?: number;
  /** Colour of its trail particles ('p' = the shot colour). */
  trail?: string;
  /** Keeps its own motion whatever the flight (a yo-yo on a boomerang flight still faces its way, string behind). */
  keep?: boolean;
  /** Set on procedural payload models (payloadmodel.ts): material, surface and colours. */
  matter?: ModelMatter;
}

/** Every model fits inside this radius (model units) round the origin. */
export const MODEL_RADIUS = 1;
/** Most parts a model may have (each part is a few dozen triangles at most). */
export const MAX_PARTS = 24;

const P = 'p';
const S = 's';

/** The fallback: a faceted gem with a glowing core and a thin orbit ring, in the shot's colours. */
export const FALLBACK_MODEL: ShotModel = {
  motion: 'tumble', rate: 5, trail: 'p',
  parts: [
    { s: 'gem', w: 0.95, h: 1.3, d: 0.95, c: P },
    { s: 'gem', w: 0.55, h: 0.8, d: 0.55, c: '#ffffff', glow: true },
    { s: 'ring', w: 1.36, h: 0.1, d: 1.36, rx: 0.5, c: S },
  ],
};

const table = new Map<string, ShotModel>();

/** The lookup key for a glyph or noun: no variation selectors, no spaces, lower case. */
export function modelKey(glyph: string): string {
  return glyph.replace(/[︎️\s]/g, '').toLowerCase();
}

/** Adds or replaces the model for `key` (a glyph such as '🐔', or a noun such as 'chicken'). */
export function registerShotModel(key: string, model: ShotModel): void {
  const k = modelKey(key);
  if (k) table.set(k, model);
}

/** Registers `model` under every key in `keys`. */
export function registerShotModelKeys(keys: readonly string[], model: ShotModel): void {
  for (const k of keys) registerShotModel(k, model);
}

/** The registered model for a glyph or noun, or undefined. */
export function findShotModel(glyph: string): ShotModel | undefined {
  return table.get(modelKey(glyph));
}

/** The model to draw for a glyph: its own, else FALLBACK_MODEL (never a letter on a card). */
export function shotModelFor(glyph: string): ShotModel {
  return findShotModel(glyph) ?? FALLBACK_MODEL;
}

/** Keys registered so far (for checks). */
export function shotModelKeys(): string[] {
  return [...table.keys()];
}

/** Half-extent of a part's own box (before rotation), for the bounding check. */
function partReach(p: ModelPart): number {
  const x = p.x ?? 0, y = p.y ?? 0, z = p.z ?? 0;
  // A rotated part stays inside its own bounding sphere: centre offset plus half its diagonal.
  return Math.hypot(x, y, z) + 0.5 * Math.hypot(p.w, p.h, p.d);
}

/** The furthest a model's parts reach from the origin (a conservative bound: rotation-proof). */
export function modelReach(m: ShotModel): number {
  let r = 0;
  for (const p of m.parts) r = Math.max(r, partReach(p));
  return r;
}

/**
 * A model's reach measured tightly: each part's eight box corners after its rotation
 * (balls, cones and gems sit inside their boxes). Used to check MODEL_RADIUS.
 */
export function modelExtent(m: ShotModel): number {
  let r = 0;
  for (const p of m.parts) {
    const cx = Math.cos(p.rx ?? 0), sx = Math.sin(p.rx ?? 0);
    const cy = Math.cos(p.ry ?? 0), sy = Math.sin(p.ry ?? 0);
    const cz = Math.cos(p.rz ?? 0), sz = Math.sin(p.rz ?? 0);
    for (let i = 0; i < 8; i++) {
      let x = (i & 1 ? 0.5 : -0.5) * p.w, y = (i & 2 ? 0.5 : -0.5) * p.h, z = (i & 4 ? 0.5 : -0.5) * p.d;
      // Euler XYZ (three.js): R = Rx · Ry · Rz, applied to the point (z first).
      let t = x * cz - y * sz; y = x * sz + y * cz; x = t;
      t = x * cy + z * sy; z = -x * sy + z * cy; x = t;
      t = y * cx - z * sx; z = y * sx + z * cx; y = t;
      r = Math.max(r, Math.hypot(x + (p.x ?? 0), y + (p.y ?? 0), z + (p.z ?? 0)));
    }
  }
  return r;
}

// ---------------------------------------------------------------- draw size and motion

/** A themed shot is drawn at least this big (m of model radius)... */
export const MODEL_MIN_M = 0.38;
/** ... this many times its hit radius... */
export const MODEL_PER_RADIUS = 2.6;
/** ... and never smaller on screen than this (radians of radius) out to MODEL_BOOST_MAX × its size. */
export const MODEL_MIN_ANGLE = 0.03;
export const MODEL_BOOST_MAX = 4;
/** Never drawn bigger than this, m (a huge shot is still its hit size). */
export const MODEL_MAX_M = 2.4;

/**
 * World radius (m) to draw a model for a shot of hit radius `radius` seen from `dist` m:
 * a little bigger than the hit sphere so the shape reads, and boosted far away so a
 * chicken at 30 m is still a chicken (never toy-sized up close: the boost is 1 within ~20 m).
 */
export function modelDrawRadius(radius: number, dist: number): number {
  const base = Math.min(MODEL_MAX_M, Math.max(MODEL_MIN_M, (radius > 0 ? radius : 0) * MODEL_PER_RADIUS));
  const want = Number.isFinite(dist) && dist > 0 ? (MODEL_MIN_ANGLE * dist) / base : 1;
  return base * Math.max(1, Math.min(MODEL_BOOST_MAX, want));
}
