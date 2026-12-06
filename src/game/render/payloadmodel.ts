// Procedural payload models: any noun the concept engine describes by its
// PROPERTIES (shape, material, surface, colours, alive...) becomes a small blocky
// model in the same part-table format as the hand-made shots (shotmodels.ts), so
// "a shell launcher", "a poop launcher" or "a fart spray" each fly as their own
// thing. The hand-made noun table stays as overrides: a registered glyph or noun
// wins; a descriptor fills in for everything else.
//
// buildPayloadModel(desc) is pure and deterministic from desc.seed: the same
// descriptor always gives the same model (cached by its key). Every model fits the
// unit sphere and has at most MAX_PARTS parts. The model carries its matter
// (`matter`) so trails and impacts can read material and surface (matterfx.ts).

import { MAX_PARTS, MODEL_RADIUS, findShotModel, modelExtent, modelKey, registerShotModel, type ModelMotion, type ModelPart, type ShotModel } from './shotmodels';

export type PayloadShape = 'ball' | 'disc' | 'shell' | 'blob' | 'cloud' | 'stick' | 'blade' | 'slab' | 'creature' | 'ring' | 'cone' | 'shard'
  | 'drop' | 'box';
/** The 15 core materials (each has its own look and landing) ... */
export type CoreMaterial = 'metal' | 'stone' | 'wood' | 'flesh' | 'goo' | 'gas' | 'liquid' | 'fire' | 'ice' | 'energy' | 'food'
  | 'paper' | 'glass' | 'cloth' | 'bone';
/** ... and the concept engine's extra ones, each drawn and landing like a core material (MATERIAL_BASE). */
export type PayloadMaterial = CoreMaterial | 'plastic' | 'rubber' | 'plant' | 'dirt' | 'crystal' | 'sand' | 'smoke' | 'light' | 'sound' | 'shadow';
export type PayloadSurface = 'slippery' | 'sticky' | 'spiky' | 'bouncy' | 'brittle' | 'soft' | 'sharp' | 'hard' | 'fluffy' | 'rough';

export const PAYLOAD_SHAPES: readonly PayloadShape[] = ['ball', 'disc', 'shell', 'blob', 'cloud', 'stick', 'blade', 'slab', 'creature', 'ring', 'cone', 'shard',
  'drop', 'box'];
export const CORE_MATERIALS: readonly CoreMaterial[] = ['metal', 'stone', 'wood', 'flesh', 'goo', 'gas', 'liquid', 'fire', 'ice', 'energy', 'food',
  'paper', 'glass', 'cloth', 'bone'];
export const PAYLOAD_MATERIALS: readonly PayloadMaterial[] = [...CORE_MATERIALS, 'plastic', 'rubber', 'plant', 'dirt', 'crystal', 'sand', 'smoke', 'light',
  'sound', 'shadow'];
export const PAYLOAD_SURFACES: readonly PayloadSurface[] = ['slippery', 'sticky', 'spiky', 'bouncy', 'brittle', 'soft', 'sharp', 'hard', 'fluffy', 'rough'];

/** The core material an extra one looks and lands like. */
export const MATERIAL_BASE: Record<PayloadMaterial, CoreMaterial> = {
  metal: 'metal', stone: 'stone', wood: 'wood', flesh: 'flesh', goo: 'goo', gas: 'gas', liquid: 'liquid', fire: 'fire', ice: 'ice',
  energy: 'energy', food: 'food', paper: 'paper', glass: 'glass', cloth: 'cloth', bone: 'bone',
  plastic: 'stone', rubber: 'flesh', plant: 'wood', dirt: 'stone', crystal: 'glass', sand: 'stone', smoke: 'gas', light: 'energy',
  sound: 'energy', shadow: 'gas',
};
/** The core surface an extra one behaves like (null: no detail of its own). */
const SURFACE_BASE: Record<PayloadSurface, PayloadSurface | null> = {
  slippery: 'slippery', sticky: 'sticky', spiky: 'spiky', bouncy: 'bouncy', brittle: 'brittle', soft: 'soft',
  sharp: 'slippery', hard: null, fluffy: 'soft', rough: 'brittle',
};

/** What a payload is, by its properties (the concept engine's output). */
export interface PayloadDesc {
  shape: PayloadShape;
  /** Hit size hint, m (the draw size still follows the shot's radius; this only nudges detail). */
  size?: number;
  /** Stretch [x, y, z] (z along the flight), each ~0.4..2.5; [1,1,1] when absent. */
  proportions?: readonly [number, number, number];
  /** 1 to 3 '#rrggbb' colours: main, accent, detail. Missing ones come from the material. */
  colours?: readonly string[];
  material: PayloadMaterial;
  surface?: PayloadSurface;
  /** Adds eyes, a mouth and little legs. */
  alive?: boolean;
  seed?: number;
}

/** What trails and impacts need of a payload (stored on the model as `matter`). */
export interface Matter {
  material: PayloadMaterial;
  surface: PayloadSurface | null;
  /** Main, accent and detail colours as '#rrggbb'. */
  colours: [string, string, string];
  alive: boolean;
}

/** Default colours per material: main, accent, detail. */
const MATERIAL_COLOURS: Record<PayloadMaterial, [string, string, string]> = {
  metal: ['#9aa4b2', '#5c6470', '#e8eef6'],
  stone: ['#8a8378', '#5e584f', '#b8b0a2'],
  wood: ['#a0703c', '#6a4520', '#d8a868'],
  flesh: ['#e88a78', '#b05048', '#ffd0c0'],
  goo: ['#6ad83a', '#3a9a20', '#d8ff9a'],
  gas: ['#b8d860', '#8aa040', '#eaffb0'],
  liquid: ['#3aa0ff', '#1a60c0', '#c8ecff'],
  fire: ['#ff7a1a', '#ffd23a', '#ff3a1a'],
  ice: ['#bfeaff', '#7ac8f0', '#ffffff'],
  energy: ['#7a5cff', '#c0b0ff', '#ffffff'],
  food: ['#e8b060', '#c06030', '#ff6a9a'],
  paper: ['#f4f0e4', '#c8c0a8', '#3a3a48'],
  glass: ['#a8f0e8', '#60b8b0', '#ffffff'],
  cloth: ['#c04a6a', '#7a2a44', '#f0d8a0'],
  bone: ['#ece4cc', '#b8ac8c', '#5a5040'],
  plastic: ['#ff4a8a', '#3ac8ff', '#ffe04a'],
  rubber: ['#ff5a3a', '#c03a20', '#ffd0a0'],
  plant: ['#4aa83a', '#2a6a20', '#c8e870'],
  dirt: ['#7a5432', '#4a3020', '#a8845a'],
  crystal: ['#c87aff', '#7a3ad8', '#ffffff'],
  sand: ['#e8cc8a', '#c0a060', '#fff0c8'],
  smoke: ['#7a7a80', '#4a4a50', '#b0b0b8'],
  light: ['#fff4a0', '#ffd84a', '#ffffff'],
  sound: ['#7affe0', '#3ac8b0', '#ffffff'],
  shadow: ['#2a2038', '#140e1e', '#8a5cff'],
};

/** Materials drawn unlit (they make their own light). */
const GLOWS: ReadonlySet<PayloadMaterial> = new Set(['fire', 'energy', 'light', 'sound']);

function rng(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function isHex(c: string | undefined): c is string {
  return !!c && /^#[0-9a-f]{6}$/i.test(c);
}

/** The descriptor's colours, filled from its material, as main / accent / detail. */
export function payloadColours(d: Pick<PayloadDesc, 'colours' | 'material'>): [string, string, string] {
  const def = MATERIAL_COLOURS[d.material] ?? MATERIAL_COLOURS.stone;
  const c = d.colours ?? [];
  return [isHex(c[0]) ? c[0] : def[0], isHex(c[1]) ? c[1] : def[1], isHex(c[2]) ? c[2] : def[2]];
}

/** The stable key of a descriptor (two equal descriptors share one model). */
export function payloadKey(d: PayloadDesc): string {
  const p = d.proportions ?? [1, 1, 1];
  return [d.shape, d.material, d.surface ?? '', d.alive ? 1 : 0, (d.seed ?? 0) >>> 0, p.map((x) => x.toFixed(2)).join(','),
    payloadColours(d).join(''), (d.size ?? 0).toFixed(2)].join('|');
}

/** The motion a payload flies with. */
export function payloadMotion(d: PayloadDesc): ModelMotion {
  const m = MATERIAL_BASE[d.material] ?? 'stone';
  if (m === 'gas' || d.shape === 'cloud') return 'puff';
  if (m === 'liquid' || d.shape === 'drop') return 'stream';
  if (d.shape === 'creature' || d.alive) return 'scurry';
  if (m === 'goo' || d.shape === 'blob') return 'drip';
  if (d.surface === 'bouncy') return 'roll';
  switch (d.shape) {
    case 'shell': case 'disc': case 'ring': return 'spin';
    case 'ball': return 'roll';
    case 'cone': return 'face';
    case 'blade': return 'spin';
    default: return 'tumble';
  }
}

type Out = ModelPart[];

/** The core body for a shape, in rough model units (fitted to the unit sphere afterwards). */
function body(d: PayloadDesc, out: Out, r: () => number, M: string, A: string, D: string, glow: boolean): void {
  const g = glow || undefined;
  const soft = d.surface === 'soft';
  switch (d.shape) {
    case 'ball':
      out.push({ s: 'ball', w: 1.5, h: 1.5, d: 1.5, c: M, glow: g });
      out.push({ s: 'ring', w: 1.56, h: 0.5, d: 1.56, rx: 0.3 + r() * 0.6, c: A, glow: g });
      break;
    case 'disc':
      out.push({ s: 'cyl', w: 1.8, h: 0.3, d: 1.8, c: M, glow: g });
      out.push({ s: 'cyl', w: 1.1, h: 0.36, d: 1.1, c: A, glow: g });
      out.push({ s: 'ring', w: 1.84, h: 0.8, d: 1.84, c: D, glow: g });
      break;
    case 'shell': {
      // A domed shell: a squat dome on a rim, scutes in a ring and one on top.
      out.push({ s: 'ball', w: 1.7, h: 0.9, d: 1.7, y: 0.1, c: M, glow: g });
      out.push({ s: 'cyl', w: 1.85, h: 0.22, d: 1.85, y: -0.2, c: D, glow: g });
      const n = 5 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        out.push({ s: 'box', w: 0.36, h: 0.12, d: 0.36, x: Math.sin(a) * 0.55, y: 0.42, z: Math.cos(a) * 0.55, ry: a, rx: 0.4, c: A, glow: g });
      }
      out.push({ s: 'gem', w: 0.5, h: 0.2, d: 0.5, y: 0.58, c: A, glow: g });
      break;
    }
    case 'blob': {
      const n = 3 + Math.floor(r() * 2);
      out.push({ s: 'ball', w: 1.2, h: 1.0, d: 1.2, c: M, glow: g });
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        out.push({ s: 'ball', w: 0.6 + r() * 0.3, h: 0.5 + r() * 0.3, d: 0.6 + r() * 0.3, x: Math.sin(a) * 0.5, y: (r() - 0.5) * 0.4, z: Math.cos(a) * 0.5, c: i % 2 ? A : M, glow: g });
      }
      // A soft-serve curl on top.
      out.push({ s: 'cone', w: 0.5, h: 0.45, d: 0.5, y: 0.62, c: M, glow: g });
      break;
    }
    case 'cloud': {
      const n = 5 + Math.floor(r() * 3);
      out.push({ s: 'ball', w: 1.0, h: 0.85, d: 1.0, c: M, glow: g });
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.5;
        const k = 0.5 + r() * 0.25;
        out.push({ s: 'ball', w: k, h: k * 0.85, d: k, x: Math.sin(a) * 0.6, y: (r() - 0.4) * 0.45, z: Math.cos(a) * 0.6, c: i % 3 === 0 ? A : M, glow: g });
      }
      break;
    }
    case 'stick':
      out.push(soft ? { s: 'cyl', w: 0.32, h: 2.0, d: 0.32, rx: Math.PI / 2, c: M, glow: g } : { s: 'box', w: 0.3, h: 0.3, d: 2.0, c: M, glow: g });
      out.push({ s: 'box', w: 0.34, h: 0.34, d: 0.14, z: 0.55, c: A, glow: g });
      out.push({ s: 'box', w: 0.34, h: 0.34, d: 0.14, z: -0.4, c: A, glow: g });
      out.push({ s: 'box', w: 0.16, h: 0.4, d: 0.16, x: 0.12, y: 0.22, z: 0.1, rz: -0.6, c: D, glow: g }); // a twig or knob
      break;
    case 'blade':
      out.push({ s: 'wedge', w: 0.16, h: 0.42, d: 1.5, z: 0.25, c: M, glow: g });
      out.push({ s: 'box', w: 0.5, h: 0.12, d: 0.12, z: -0.5, c: D, glow: g });
      out.push({ s: 'box', w: 0.16, h: 0.16, d: 0.5, z: -0.8, c: A, glow: g });
      out.push({ s: 'box', w: 0.04, h: 0.06, d: 1.3, y: -0.2, z: 0.3, c: '#ffffff', glow: true }); // edge glint
      break;
    case 'slab':
      out.push({ s: 'box', w: 1.5, h: 0.55, d: 1.1, c: M, glow: g });
      out.push({ s: 'box', w: 1.56, h: 0.12, d: 1.16, y: 0.16, c: A, glow: g });
      out.push({ s: 'box', w: 0.4, h: 0.6, d: 0.4, x: -0.35, c: D, glow: g });
      break;
    case 'creature': {
      // Body, head forward, ears or horns, a tail.
      out.push({ s: soft ? 'ball' : 'box', w: 1.0, h: 0.75, d: 1.2, c: M, glow: g });
      out.push({ s: soft ? 'ball' : 'box', w: 0.75, h: 0.65, d: 0.6, y: 0.22, z: 0.72, c: M, glow: g });
      const horns = r() < 0.5;
      out.push({ s: horns ? 'cone' : 'box', w: 0.18, h: 0.3, d: 0.14, x: -0.24, y: 0.65, z: 0.66, c: A, glow: g });
      out.push({ s: horns ? 'cone' : 'box', w: 0.18, h: 0.3, d: 0.14, x: 0.24, y: 0.65, z: 0.66, c: A, glow: g });
      out.push({ s: 'box', w: 0.14, h: 0.14, d: 0.5, y: 0.2, z: -0.78, rx: -0.5, c: A, glow: g });
      out.push({ s: 'box', w: 0.8, h: 0.1, d: 0.9, y: 0.4, c: A, glow: g }); // back stripe
      break;
    }
    case 'ring':
      out.push({ s: 'ring', w: 1.8, h: 2.2, d: 1.8, rx: Math.PI / 2, c: M, glow: g });
      out.push({ s: 'ring', w: 1.3, h: 0.8, d: 1.3, rx: Math.PI / 2, c: A, glow: g });
      out.push({ s: 'gem', w: 0.3, h: 0.3, d: 0.3, y: 0.85, c: D, glow: true });
      break;
    case 'cone':
      out.push({ s: 'cone', w: 1.1, h: 1.6, d: 1.1, rx: Math.PI / 2, c: M, glow: g });
      out.push({ s: 'ring', w: 1.12, h: 0.7, d: 1.12, z: -0.72, c: A, glow: g });
      out.push({ s: 'cyl', w: 0.6, h: 0.3, d: 0.6, rx: Math.PI / 2, z: -0.9, c: D, glow: g });
      break;
    case 'drop':
      // A teardrop pointing back along the flight.
      out.push({ s: 'ball', w: 1.2, h: 1.2, d: 1.2, z: 0.3, c: M, glow: g });
      out.push({ s: 'cone', w: 0.9, h: 1.0, d: 0.9, z: -0.55, rx: -Math.PI / 2, c: M, glow: g });
      out.push({ s: 'ball', w: 0.3, h: 0.3, d: 0.3, x: 0.25, y: 0.3, z: 0.7, c: '#ffffff', glow: true });
      break;
    case 'box':
      out.push({ s: 'box', w: 1.2, h: 1.2, d: 1.2, c: M, glow: g });
      for (const y of [-0.45, 0.45]) out.push({ s: 'box', w: 1.26, h: 0.14, d: 1.26, y, c: A, glow: g });
      out.push({ s: 'box', w: 0.14, h: 1.26, d: 1.26, c: D, glow: g });
      break;
    case 'shard':
      out.push({ s: 'gem', w: 0.7, h: 0.7, d: 2.0, c: M, glow: g });
      out.push({ s: 'gem', w: 0.36, h: 0.36, d: 0.9, x: 0.42, y: 0.2, z: -0.3, ry: 0.5, c: A, glow: g });
      out.push({ s: 'gem', w: 0.3, h: 0.3, d: 0.7, x: -0.36, y: -0.24, z: -0.1, ry: -0.6, c: A, glow: g });
      break;
  }
}

/** Material detail: grain, rivets, flames, frost, sprinkles, drips, stitches. */
function material(d: PayloadDesc, out: Out, r: () => number, A: string, D: string): void {
  const top = d.shape === 'disc' || d.shape === 'shell' ? 0.35 : 0.55;
  switch (d.material) {
    case 'metal':
      for (const x of [-0.4, 0.4]) out.push({ s: 'box', w: 0.12, h: 0.12, d: 0.12, x, y: top, z: 0.2, c: D });
      out.push({ s: 'box', w: 0.5, h: 0.05, d: 0.08, y: top, z: -0.25, c: '#ffffff', glow: true }); // a glint
      break;
    case 'wood':
      out.push({ s: 'box', w: 0.06, h: 0.06, d: 1.0, x: 0.2, y: top, c: A });
      out.push({ s: 'box', w: 0.06, h: 0.06, d: 0.8, x: -0.2, y: top, c: A });
      break;
    case 'stone':
      out.push({ s: 'gem', w: 0.5, h: 0.4, d: 0.5, x: 0.45, y: 0.3, z: 0.2, c: A });
      out.push({ s: 'gem', w: 0.4, h: 0.3, d: 0.4, x: -0.4, y: -0.3, z: -0.2, c: D });
      break;
    case 'fire':
      for (let i = 0; i < 3; i++) out.push({ s: 'cone', w: 0.35, h: 0.7 - i * 0.12, d: 0.35, x: (i - 1) * 0.3, y: 0.55, z: -0.35 - i * 0.1, rx: -0.9, c: i === 1 ? D : A, glow: true });
      break;
    case 'ice':
      out.push({ s: 'gem', w: 0.25, h: 0.6, d: 0.25, x: 0.35, y: 0.5, c: '#ffffff', glow: true });
      out.push({ s: 'gem', w: 0.2, h: 0.45, d: 0.2, x: -0.3, y: 0.45, z: 0.2, c: A });
      break;
    case 'energy':
      out.push({ s: 'gem', w: 0.6, h: 0.6, d: 0.6, c: '#ffffff', glow: true });
      out.push({ s: 'ring', w: 1.6, h: 0.4, d: 1.6, rx: 1.1, c: A, glow: true });
      break;
    case 'food': {
      // Sprinkles or seeds, scattered over the top.
      for (let i = 0; i < 4; i++) {
        const a = r() * Math.PI * 2;
        out.push({ s: 'box', w: 0.16, h: 0.06, d: 0.06, x: Math.sin(a) * 0.35, y: top, z: Math.cos(a) * 0.35, ry: r() * 3, c: i % 2 ? D : '#ffffff' });
      }
      break;
    }
    case 'goo':
      for (let i = 0; i < 2; i++) out.push({ s: 'cone', w: 0.22, h: 0.4, d: 0.22, x: (i ? 0.3 : -0.25), y: -0.62, z: (i ? -0.2 : 0.15), rx: Math.PI, c: A });
      out.push({ s: 'ball', w: 0.25, h: 0.25, d: 0.25, x: 0.3, y: 0.4, z: 0.3, c: '#ffffff', glow: true }); // a wet highlight
      break;
    case 'liquid':
      break; // the stream is the shape (liquidStream)
    case 'gas':
      break;
    case 'paper':
      out.push({ s: 'box', w: 0.8, h: 0.05, d: 0.06, y: top, z: 0.15, c: D });
      out.push({ s: 'box', w: 0.6, h: 0.05, d: 0.06, y: top, z: -0.1, c: D });
      break;
    case 'glass':
      out.push({ s: 'box', w: 0.12, h: 0.5, d: 0.06, x: -0.3, y: 0.15, z: 0.5, rz: 0.4, c: '#ffffff', glow: true });
      break;
    case 'cloth':
      for (let i = 0; i < 3; i++) out.push({ s: 'box', w: 0.04, h: 0.04, d: 0.2, x: -0.3 + i * 0.3, y: top, rx: 0.3, c: D });
      break;
    case 'bone':
      out.push({ s: 'ball', w: 0.45, h: 0.45, d: 0.45, x: 0.3, z: 0.8, c: D === '#5a5040' ? '#ece4cc' : D });
      out.push({ s: 'ball', w: 0.45, h: 0.45, d: 0.45, x: -0.3, z: 0.8, c: D === '#5a5040' ? '#ece4cc' : D });
      break;
    case 'flesh':
      out.push({ s: 'ball', w: 0.3, h: 0.2, d: 0.3, x: 0.35, y: top - 0.05, c: A });
      break;
  }
}

/** Surface detail: spikes, a bouncy band, cracks, drips, a slick glint. */
function surface(d: PayloadDesc, out: Out, r: () => number, A: string): void {
  switch (d.surface) {
    case 'spiky': {
      const n = 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.3;
        const up = i % 2 ? 0.35 : -0.1;
        out.push({ s: 'cone', w: 0.22, h: 0.5, d: 0.22, x: Math.sin(a) * 0.75, y: up, z: Math.cos(a) * 0.75, rx: Math.cos(a) * 1.4, rz: -Math.sin(a) * 1.4, c: A });
      }
      break;
    }
    case 'bouncy':
      out.push({ s: 'ring', w: 1.62, h: 1.2, d: 1.62, c: '#ffffff' });
      break;
    case 'brittle':
      out.push({ s: 'box', w: 0.04, h: 0.6, d: 0.04, x: 0.3, y: 0.1, z: 0.7, rz: 0.5, c: '#1a1a1a' });
      out.push({ s: 'box', w: 0.04, h: 0.4, d: 0.04, x: -0.2, y: 0.3, z: 0.7, rz: -0.7, c: '#1a1a1a' });
      break;
    case 'sticky':
      out.push({ s: 'cone', w: 0.18, h: 0.4, d: 0.18, x: -0.35, y: -0.6, rx: Math.PI, c: A });
      out.push({ s: 'ball', w: 0.2, h: 0.2, d: 0.2, x: -0.35, y: -0.85, c: A });
      break;
    case 'slippery':
      out.push({ s: 'box', w: 0.5, h: 0.08, d: 0.08, x: 0.2, y: 0.58, z: 0.3, ry: 0.6, c: '#ffffff', glow: true });
      break;
    case 'soft':
    default:
      break;
  }
}

/** A face (eyes with pupils, a mouth) on the front, and four stubby legs below (not for gas or liquid). */
function alive(d: PayloadDesc, out: Out, D: string): void {
  const creature = d.shape === 'creature';
  const fz = creature ? 1.02 : 0.74, fy = creature ? 0.34 : 0.2;
  for (const x of [-0.2, 0.2]) {
    out.push({ s: 'box', w: 0.22, h: 0.24, d: 0.06, x, y: fy, z: fz, c: '#ffffff' });
    out.push({ s: 'box', w: 0.1, h: 0.12, d: 0.04, x: x + 0.02, y: fy - 0.02, z: fz + 0.04, c: '#111118' });
  }
  out.push({ s: 'box', w: 0.3, h: 0.07, d: 0.04, y: fy - 0.24, z: fz, c: '#3a1a1a' });
  if (d.material === 'gas' || d.material === 'liquid' || d.shape === 'cloud') return;
  const ly = creature ? -0.5 : -0.7;
  for (const [x, z] of [[-0.32, 0.35], [0.32, 0.35], [-0.32, -0.35], [0.32, -0.35]] as const) {
    out.push({ s: 'box', w: 0.16, h: 0.3, d: 0.16, x, y: ly, z, c: D });
  }
}

/** Liquid: a stream of droplets along the flight, fat at the head, thinning behind. */
function liquidStream(out: Out, M: string, A: string, glow: boolean): void {
  const g = glow || undefined;
  // The beads overlap, so stretched along a hose's flight they stay one body of liquid.
  out.push({ s: 'ball', w: 0.9, h: 0.9, d: 1.3, z: 0.75, c: M, glow: g });
  out.push({ s: 'ball', w: 0.72, h: 0.72, d: 1.1, z: 0.1, c: A, glow: g });
  out.push({ s: 'ball', w: 0.55, h: 0.55, d: 0.95, z: -0.45, c: M, glow: g });
  out.push({ s: 'ball', w: 0.4, h: 0.4, d: 0.8, z: -0.9, c: A, glow: g });
  out.push({ s: 'ball', w: 0.25, h: 0.25, d: 0.25, x: 0.2, y: 0.25, z: 1.0, c: '#ffffff', glow: true });
}

/** Scales and stretches parts so the model fits the unit sphere (at 0.96 of it). */
function fit(parts: Out, prop: readonly [number, number, number]): Out {
  const [px, py, pz] = prop.map((v) => Math.max(0.4, Math.min(2.5, Number.isFinite(v) ? v : 1))) as [number, number, number];
  let ps = parts.map((p) => ({ ...p, w: p.w * px, h: p.h * py, d: p.d * pz, x: (p.x ?? 0) * px, y: (p.y ?? 0) * py, z: (p.z ?? 0) * pz }));
  const e = modelExtent({ motion: 'face', parts: ps });
  const k = e > 0 ? (MODEL_RADIUS * 0.96) / e : 1;
  ps = ps.map((p) => ({ ...p, w: p.w * k, h: p.h * k, d: p.d * k, x: p.x * k, y: p.y * k, z: p.z * k }));
  return ps;
}

const cache = new Map<string, ShotModel>();

/**
 * The model for a payload descriptor: its shape's body, its material's detail, its
 * surface's detail, a face and legs when alive; fitted to the unit sphere, at most
 * MAX_PARTS parts. Deterministic from the descriptor (seed included) and cached.
 */
export function buildPayloadModel(desc: PayloadDesc): ShotModel {
  const key = payloadKey(desc);
  const hit = cache.get(key);
  if (hit) return hit;
  const given: PayloadDesc = {
    ...desc,
    shape: PAYLOAD_SHAPES.includes(desc.shape) ? desc.shape : 'ball',
    material: PAYLOAD_MATERIALS.includes(desc.material) ? desc.material : 'stone',
    surface: desc.surface && PAYLOAD_SURFACES.includes(desc.surface) ? desc.surface : undefined,
  };
  // Colours from the material as given (rubber is red, crystal violet); shape detail and behaviour from its core material.
  const d: PayloadDesc = { ...given, material: MATERIAL_BASE[given.material], surface: given.surface ? SURFACE_BASE[given.surface] ?? undefined : undefined };
  const r = rng(((d.seed ?? 0) >>> 0) ^ hashStr(key));
  const [M, A, D] = payloadColours(given);
  const glow = GLOWS.has(given.material);
  const parts: Out = [];
  if (d.material === 'liquid' && d.shape !== 'creature') liquidStream(parts, M, A, glow);
  else body(d.material === 'gas' && d.shape !== 'creature' ? { ...d, shape: 'cloud' } : d, parts, r, M, A, D, glow);
  material(d, parts, r, A, D);
  surface(d, parts, r, A);
  if (d.alive || d.shape === 'creature') alive(d, parts, D);
  const motion = payloadMotion(given);
  const rate = motion === 'spin' ? 9 + r() * 4 : motion === 'tumble' ? 6 + r() * 4 : motion === 'puff' ? 2 : motion === 'scurry' ? 9 : 5;
  const model: ShotModel = {
    motion, rate, trail: A,
    parts: fit(parts.slice(0, MAX_PARTS), d.proportions ?? [1, 1, 1]),
    matter: { material: d.material, surface: d.surface ?? (given.material === 'rubber' ? 'bouncy' : null), colours: [M, A, D], alive: !!(d.alive || d.shape === 'creature') },
  };
  cache.set(key, model);
  return model;
}

/** Descriptors registered by key (a glyph or noun), for lookups by what a shot is. */
const payloads = new Map<string, PayloadDesc>();

/**
 * Registers a payload under `key` (a glyph, a noun or a concept id): builds its model
 * and registers it with the shot renderer, unless a hand-made model already owns the
 * key and `override` is false. Returns the model drawn for the key.
 */
export function registerPayload(key: string, desc: PayloadDesc, override = false): ShotModel {
  const k = modelKey(key);
  payloads.set(k, desc);
  const m = buildPayloadModel(desc);
  if (override || !handMade(k)) registerShotModel(k, m);
  return m;
}

/** The descriptor registered for a key, if any. */
export function payloadFor(key: string): PayloadDesc | undefined {
  return payloads.get(modelKey(key));
}

/** A hand-made model (shotmodeltable or registerShotModel) owns the key: it has no matter of its own. */
function handMade(k: string): boolean {
  const m = findShotModel(k);
  return !!m && !m.matter;
}

/** The concept engine's payload properties, structurally (interpret/concepts/ontology.ts Props). */
export interface PropsLike {
  shape?: string; size?: number; material?: string; element?: string;
  surface: readonly string[]; colors: readonly string[]; traits: readonly string[];
}

const ALIVE_TRAITS = new Set(['alive', 'pet', 'biting', 'stinging', 'crawling', 'hopping', 'swimming', 'flying', 'swarm', 'cute', 'angry']);
const ELEMENT_MATERIAL: Record<string, PayloadMaterial> = {
  fire: 'fire', ice: 'ice', shock: 'energy', magic: 'energy', holy: 'light', radiation: 'energy', water: 'liquid', acid: 'goo', poison: 'goo',
  stink: 'gas', wind: 'gas', dark: 'shadow', sound: 'sound',
};

/**
 * A descriptor from the concept engine's properties: its shape, material (or the
 * element's, or stone), first surface, up to three colours, alive from its traits.
 * `seed` should be stable per concept (a hash of its name) so a noun keeps its model.
 */
export function payloadFromProps(p: PropsLike, seed = 0): PayloadDesc {
  const shape = (PAYLOAD_SHAPES as readonly string[]).includes(p.shape ?? '') ? p.shape as PayloadShape : 'ball';
  const material = (PAYLOAD_MATERIALS as readonly string[]).includes(p.material ?? '') ? p.material as PayloadMaterial
    : ELEMENT_MATERIAL[p.element ?? ''] ?? 'stone';
  const surface = p.surface.find((x) => (PAYLOAD_SURFACES as readonly string[]).includes(x)) as PayloadSurface | undefined;
  const colours = p.colors.filter(isHex).slice(0, 3);
  const alive = shape === 'creature' || p.traits.some((t) => ALIVE_TRAITS.has(t));
  return { shape, material, surface, colours, alive, seed, size: p.size };
}
