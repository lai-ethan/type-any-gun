// Room look data: the palette a room is painted in, chosen by room number, and the
// small seeded helpers the world builder uses for props and textures. Pure: no
// three.js, no DOM, no clock.
//
// Colours are hex numbers. Textures are drawn near-white with darker detail and
// tinted by these colours, so one set of textures serves every room.

export interface RoomTheme {
  name: string;
  skyTop: number;
  skyHorizon: number;
  /** Fog and far backdrop colour (close to the horizon). */
  fog: number;
  floor: number;
  floorAlt: number;
  wall: number;
  wallTrim: number;
  block: number;
  /** Bright accent: trim strips, lamps, signs. */
  accent: number;
  sun: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  /** Colour of the four corner lamps' light. */
  lamp: number;
  /** Molten lava's hot colour (the cracks between crust plates), tuned to sit in this palette. */
  lava: number;
}

/** Bright, readable palettes: open skies, one strong accent each. Index 0 is the practice range. */
export const THEMES: readonly RoomTheme[] = [
  {
    name: 'range', skyTop: 0x3f8ee8, skyHorizon: 0xbfe3ff, fog: 0xbfe3ff,
    floor: 0xc9ccd2, floorAlt: 0xaeb3bd, wall: 0x8d96a8, wallTrim: 0x4a5266, block: 0xe0a040,
    accent: 0x36d1ff, sun: 0xfff4e0, sunIntensity: 2.4, hemiSky: 0xd8ecff, hemiGround: 0x6a6258, lamp: 0x9fe8ff, lava: 0xff6a1e,
  },
  {
    name: 'dust', skyTop: 0x4b9cf0, skyHorizon: 0xffe2b8, fog: 0xffe2b8,
    floor: 0xe2c08c, floorAlt: 0xcfa874, wall: 0xc98d5a, wallTrim: 0x7a4a2e, block: 0x8fb4d8,
    accent: 0xff7a2a, sun: 0xfff0d0, sunIntensity: 2.6, hemiSky: 0xffe8c8, hemiGround: 0x8a6040, lamp: 0xffb060, lava: 0xff7424,
  },
  {
    name: 'mint', skyTop: 0x2f9fd8, skyHorizon: 0xc8fff0, fog: 0xc8fff0,
    floor: 0xb8e0c8, floorAlt: 0x98c8b0, wall: 0x5aa890, wallTrim: 0x24584c, block: 0xf06a8a,
    accent: 0x3affb0, sun: 0xf8fff0, sunIntensity: 2.3, hemiSky: 0xd8fff0, hemiGround: 0x406858, lamp: 0x8affd0, lava: 0xff6a2a,
  },
  {
    name: 'dusk', skyTop: 0x4a3fa8, skyHorizon: 0xff9a7a, fog: 0xf0907a,
    floor: 0xb8a8c8, floorAlt: 0x9a8aae, wall: 0x6a5a9a, wallTrim: 0x2e2650, block: 0xffc040,
    accent: 0xff4fa8, sun: 0xffc8a0, sunIntensity: 2.1, hemiSky: 0xffc0c0, hemiGround: 0x4a3a60, lamp: 0xff80c0, lava: 0xff4a3a,
  },
  {
    name: 'snow', skyTop: 0x5aa8f0, skyHorizon: 0xeaf6ff, fog: 0xeaf6ff,
    floor: 0xf0f4f8, floorAlt: 0xd8e0ea, wall: 0x9ab0c8, wallTrim: 0x3a4a62, block: 0xe84a3a,
    accent: 0x4ab8ff, sun: 0xffffff, sunIntensity: 2.2, hemiSky: 0xeaf4ff, hemiGround: 0x8090a8, lamp: 0xa0d8ff, lava: 0xff6420,
  },
  {
    name: 'toxic', skyTop: 0x3a8a6a, skyHorizon: 0xd8f0a0, fog: 0xc8e090,
    floor: 0x9aa088, floorAlt: 0x80876e, wall: 0x5a6a50, wallTrim: 0x262e20, block: 0xffd23f,
    accent: 0xb6ff2a, sun: 0xf8ffd8, sunIntensity: 2.2, hemiSky: 0xe8ffc0, hemiGround: 0x404a30, lamp: 0xd0ff60, lava: 0xffa01a,
  },
  {
    name: 'lava', skyTop: 0x6a2a3a, skyHorizon: 0xffa060, fog: 0xe88050,
    floor: 0x8a7a78, floorAlt: 0x6e605e, wall: 0x5a4442, wallTrim: 0x24181a, block: 0x60c0ff,
    accent: 0xff5a1a, sun: 0xffd0a0, sunIntensity: 2.0, hemiSky: 0xffb080, hemiGround: 0x502820, lamp: 0xff8040, lava: 0xff5a12,
  },
  {
    name: 'neon', skyTop: 0x22205a, skyHorizon: 0x8a6ae0, fog: 0x7a62c8,
    floor: 0x8a90b0, floorAlt: 0x6e7496, wall: 0x46507a, wallTrim: 0x1a1e38, block: 0x2ae8d0,
    accent: 0xff3af0, sun: 0xe0d8ff, sunIntensity: 1.8, hemiSky: 0xc0b0ff, hemiGround: 0x30284a, lamp: 0xff70f0, lava: 0xff3a6a,
  },
];

/** The boss room's palette: hot red sky, dark floor. */
export const BOSS_THEME: RoomTheme = {
  name: 'boss', skyTop: 0x3a0a1a, skyHorizon: 0xff5a3a, fog: 0xd04a3a,
  floor: 0x7a6a70, floorAlt: 0x5e5058, wall: 0x4a3038, wallTrim: 0x1a0a10, block: 0xffb020,
  accent: 0xff2a4a, sun: 0xffb090, sunIntensity: 2.0, hemiSky: 0xff9080, hemiGround: 0x401820, lamp: 0xff4060, lava: 0xff3a1e,
};

/**
 * Each act boss's own arena palette (rooms.ts BOSS_ARENAS, by layout name):
 *   warden-coliseum      sun-baked sand and terracotta under a hot gold sky, crimson banners.
 *   lamplighter-bastion  soot stone at blue dusk, the braziers' amber the only warm light.
 *   foundry-caldera      black basalt and slag under an ash-red sky, lava in the channels.
 */
export const BOSS_THEMES: Readonly<Record<string, RoomTheme>> = {
  'warden-coliseum': {
    name: 'coliseum', skyTop: 0x3c6ab8, skyHorizon: 0xffd08a, fog: 0xf2c48a,
    floor: 0xd9b07a, floorAlt: 0xc49862, wall: 0xb8714a, wallTrim: 0x5a2e22, block: 0xe8d2a8,
    accent: 0xffc23a, sun: 0xfff0c8, sunIntensity: 2.5, hemiSky: 0xffe2b0, hemiGround: 0x7a4a30, lamp: 0xffc070, lava: 0xff6a1e,
  },
  'lamplighter-bastion': {
    name: 'bastion', skyTop: 0x141c3a, skyHorizon: 0x5a6aa0, fog: 0x3e4a74,
    floor: 0x6e7282, floorAlt: 0x5a5e6e, wall: 0x4a4c58, wallTrim: 0x1c1c24, block: 0x8a7a64,
    accent: 0xffa84a, sun: 0xb8c8ff, sunIntensity: 1.2, hemiSky: 0x8a9ad0, hemiGround: 0x2a2630, lamp: 0xffa040, lava: 0xff7a24,
  },
  'foundry-caldera': {
    name: 'caldera', skyTop: 0x2a0e10, skyHorizon: 0xc8502a, fog: 0x8a3a24,
    floor: 0x4e4a4c, floorAlt: 0x3e3a3c, wall: 0x34302e, wallTrim: 0x141010, block: 0x6a6460,
    accent: 0xff6a1a, sun: 0xffb080, sunIntensity: 1.7, hemiSky: 0xff9070, hemiGround: 0x301818, lamp: 0xff6a2a, lava: 0xff5a12,
  },
};

/** Palettes per act biome (progress/acts.ts BIOMES ids): the act's rooms cycle through their own set. */
export const BIOME_THEMES: Readonly<Record<string, readonly string[]>> = {
  yards: ['dust', 'mint', 'snow'], glasshouse: ['mint', 'snow', 'dust'],
  works: ['dusk', 'neon', 'toxic'], undercroft: ['neon', 'dusk', 'toxic'],
  core: ['lava', 'toxic', 'dusk'], skyworks: ['snow', 'dusk', 'lava'],
};

/**
 * The palette for a room: a boss arena's own (by layout name), else the biome's set cycled
 * by room (neighbours differ), else roomTheme.
 */
export function themeFor(room: number, opts: { name?: string; biome?: string; boss?: boolean } = {}): RoomTheme {
  const own = opts.name ? BOSS_THEMES[opts.name] : undefined;
  if (own) return own;
  const set = opts.biome ? BIOME_THEMES[opts.biome] : undefined;
  const r = Math.max(0, Math.trunc(room) || 0);
  if (set && r > 0 && !opts.boss) return THEMES.find((t) => t.name === set[(r - 1) % set.length])!;
  return roomTheme(room, opts.boss);
}

/**
 * The palette for `room` (0 = the practice range). Rooms 1.. cycle through the
 * run palettes so neighbouring rooms always differ; boss rooms get BOSS_THEME.
 */
export function roomTheme(room: number, boss = false): RoomTheme {
  if (boss) return BOSS_THEME;
  const r = Math.max(0, Math.trunc(room) || 0);
  if (r === 0) return THEMES[0]!;
  const n = THEMES.length - 1;
  return THEMES[1 + ((r - 1) % n)]!;
}

/** mulberry32: a small seeded generator in [0, 1). Same seed, same sequence. */
export function seeded(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable seed from a layout's name and room number. */
export function layoutSeed(name: string, room: number): number {
  let h = 2166136261 ^ Math.trunc(room);
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

type V3 = [number, number, number];
interface Box { min: V3; max: V3 }

/**
 * World-space UVs for one vertex of an axis-aligned box face with normal `n`:
 * x faces use (z, y), y faces use (x, z), z faces use (x, y), divided by `tile`
 * metres per texture repeat. Keeps texel size the same on every block.
 */
export function boxFaceUV(n: V3, p: V3, tile: number): [number, number] {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]);
  if (ax > 0.5) return [p[2] / tile, p[1] / tile];
  if (ay > 0.5) return [p[0] / tile, p[2] / tile];
  return [p[0] / tile, p[1] / tile];
}

/**
 * Prop spots along the inside of the arena walls: points (x, z) set `inset`
 * metres in from the bounds, every `spacing` metres, skipping any within
 * `clear` metres of a solid's footprint. Read from the bounds, never fixed.
 */
export function wallSpots(bounds: Box, solids: readonly Box[], spacing: number, inset: number, clear: number): [number, number][] {
  const out: [number, number][] = [];
  const x0 = bounds.min[0] + inset, x1 = bounds.max[0] - inset;
  const z0 = bounds.min[2] + inset, z1 = bounds.max[2] - inset;
  const blocked = (x: number, z: number) => solids.some((s) =>
    x > s.min[0] - clear && x < s.max[0] + clear && z > s.min[2] - clear && z < s.max[2] + clear);
  const push = (x: number, z: number) => { if (!blocked(x, z)) out.push([x, z]); };
  const nx = Math.max(1, Math.floor((x1 - x0) / spacing));
  const nz = Math.max(1, Math.floor((z1 - z0) / spacing));
  for (let i = 0; i <= nx; i++) { const x = x0 + ((x1 - x0) * i) / nx; push(x, z0); push(x, z1); }
  for (let i = 1; i < nz; i++) { const z = z0 + ((z1 - z0) * i) / nz; push(x0, z); push(x1, z); }
  return out;
}

/** WCAG contrast ratio of two colours (1..21). */
export function contrastRatio(a: number, b: number): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = (h: number) => 0.2126 * lin((h >> 16) & 255) + 0.7152 * lin((h >> 8) & 255) + 0.0722 * lin(h & 255);
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The two enemy outline colours: near-black for bright rooms, a pale glow for dark ones. */
export const OUTLINE_DARK = 0x0c0a10;
export const OUTLINE_LIGHT = 0xfff4e0;

/**
 * The outline enemies wear in a room painted with `t`: whichever of the two
 * outline colours stands out more against the room's big backdrops (floor, fog
 * and horizon), so a robot's silhouette reads whatever colour its body is.
 */
export function enemyOutline(t: RoomTheme): number {
  const worst = (c: number) => Math.min(contrastRatio(c, t.floor), contrastRatio(c, t.fog), contrastRatio(c, t.skyHorizon));
  return worst(OUTLINE_DARK) >= worst(OUTLINE_LIGHT) ? OUTLINE_DARK : OUTLINE_LIGHT;
}
