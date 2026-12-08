// Rooms: the arena layouts a run moves through, where enemies may spawn, what
// each room sends and which modifiers it carries. Pure: no three.js, no DOM, no clock.
//
// Every layout sits in the same 60 × 60 m open-air arena (ARENA_BOUNDS, low
// perimeter walls) and differs in its solids (all axis-aligned boxes: walls,
// containers, towers, stair runs, crates, bridges), floor hazards, barrels,
// spawn points and player start. Stairs are runs of boxes STEP_H apart, each
// jumpable; solids up to HOP_H (nav.ts) are hopped onto by enemies, taller ones
// are walked round; bridges start above the enemies and pass over them.
// A run's room n uses LAYOUTS[(seed + n) mod LAYOUTS.length], so two rooms in a
// row never share a layout.
//
// Waves: each room is a list of entries arriving at their atS (seconds since the
// fight started); when the room is empty the next entry comes early (the run
// does this). Counts are individual enemies; swarm counts are whole groups.

import { SPLIT_COUNT, SWARM_GROUP, type SpawnKind } from '../sim/enemies';
import type { Hazard } from '../sim/world';
import { ARENA_MODIFIERS, ARENA_MODIFIER_IDS, rollArenaModifiers, type ArenaModifier } from './progress/arena';
import type { AABB, Affix, EnemyRank, Vec3 } from '../sim/types';

export interface Layout {
  name: string; solids: AABB[]; spawns: Vec3[]; playerStart: Vec3;
  /** Floor tiles that hurt (lava always, spikes in a cycle); drawn by the renderer from here or worldOf(sim).hazards. */
  hazards?: Hazard[];
  /** Exploding barrels (floor points); they become `dummy` targets with variant 'barrel'. */
  barrels?: Vec3[];
  /** Practice dummies (the range): where each stands, and a strafing path for a moving one. */
  dummies?: RangeDummy[];
  /** Where a boss arrives in this room (boss arenas); otherwise a far spawn point. */
  bossSpawn?: Vec3;
  /** Dressing points the renderer builds on (render/arenadress.ts): purely visual, never solid unless also in `solids`. */
  dress?: Dress[];
  /** The layout's landmark (a tall, unique silhouette): its footprint is a solid; the renderer draws it by `kind`. */
  landmark?: { kind: LandmarkKind; at: [number, number]; size: [number, number]; h: number };
}

/** Landmark silhouettes the renderer knows (render/arenadress.ts). */
export type LandmarkKind = 'clocktower' | 'mast' | 'crane' | 'beacon' | 'obelisk' | 'watertower' | 'forge' | 'statue' | 'gate' | 'pylon' | 'chimney';
/** A dressing prop: braziers and lamp posts (light pools), banners, vents, cables, crates, rubble. */
export interface Dress { kind: 'brazier' | 'lamppost' | 'banner' | 'vent' | 'pipe' | 'statue' | 'seat'; at: [number, number]; y?: number; ry?: number; s?: number }

/**
 * A practice dummy: its hit centre `pos`; `strafe` moves it to and fro along x
 * (`amp` metres either side of `pos`, one full swing every `periodS` seconds).
 * `label` says what it is for (tests, docs).
 */
export interface RangeDummy { pos: Vec3; label: string; strafe?: { amp: number; periodS: number } }

/** 60 × 60 m. Shots may fly above the walls; the bounds stop them 20 m up. */
export const ARENA_BOUNDS: AABB = { min: [-30, 0, -30], max: [30, 20, 30] };
export const WALL_HEIGHT = 5;
/** Enemies never spawn closer to the player than this (xz, metres) while a spawn point that far exists. */
export const MIN_SPAWN_DIST = 14;
/** Number of rooms in a run before overtime; the last one is the boss. */
export const BOSS_ROOM = 8;
/**
 * At most this many enemies are alive at once (any room): wave entries that are
 * due wait and arrive as others die.
 */
export const LIVE_CAP = 40;
/** Kept for older callers: the cap in overtime (the same LIVE_CAP). */
export const OVERTIME_LIVE_CAP = LIVE_CAP;
/** Stair step height (the player's jump clears about 1 m). */
export const STEP_H = 0.7;

// ---------------------------------------------------------------- building blocks

const box = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0): AABB =>
  ({ min: [Math.min(x0, x1), y0, Math.min(z0, z1)], max: [Math.max(x0, x1), y0 + h, Math.max(z0, z1)] });
/** A box centred at (cx, cz), w wide (x) and d deep (z). */
const block = (cx: number, cz: number, w: number, d: number, h: number, y0 = 0): AABB => box(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, y0);
const crate = (cx: number, cz: number, h = STEP_H, s = 1.6) => block(cx, cz, s, s, h);
/** The junction's L-wall arms beside the start's lane: chest-high. */
const JUNCTION_LOW_H = 1.2;
/** A shipping container: 6 × 2.4, 2.6 tall, along x or z. */
const container = (cx: number, cz: number, alongX: boolean) => (alongX ? block(cx, cz, 6, 2.4, 2.6) : block(cx, cz, 2.4, 6, 2.6));
/**
 * A stair run of `n` steps starting at (x, z) and climbing along (dx, dz) (one
 * axis, ±1): step i is `len` long, `width` wide and (i + 1) × STEP_H tall.
 */
function stairs(x: number, z: number, dx: number, dz: number, n: number, width = 2.4, len = 1.4): AABB[] {
  const out: AABB[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * len;
    const b = (i + 1) * len;
    const h = (i + 1) * STEP_H;
    if (dx !== 0) out.push(box(x + dx * a, z - width / 2, x + dx * b, z + width / 2, h));
    else out.push(box(x - width / 2, z + dz * a, x + width / 2, z + dz * b, h));
  }
  return out;
}
/**
 * A raised deck from (x0, z0) to (x1, z1), `n` steps high (n × STEP_H), with a stair run of
 * n − 1 steps up to it, centred on side `side` ('n' = −z, 's' = +z, 'w' = −x, 'e' = +x).
 */
function deck(x0: number, z0: number, x1: number, z1: number, n: number, side: 'n' | 's' | 'e' | 'w', width = 2.4): AABB[] {
  const top = box(x0, z0, x1, z1, n * STEP_H);
  const len = 1.4;
  const k = n - 1;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const run = side === 'w' ? stairs(Math.min(x0, x1) - k * len, cz, 1, 0, k, width, len)
    : side === 'e' ? stairs(Math.max(x0, x1) + k * len, cz, -1, 0, k, width, len)
      : side === 'n' ? stairs(cx, Math.min(z0, z1) - k * len, 0, 1, k, width, len)
        : stairs(cx, Math.max(z0, z1) + k * len, 0, -1, k, width, len);
  return [top, ...run];
}

/** A floating slab (bridge, overpass) from y to y + 0.4. */
const slab = (x0: number, z0: number, x1: number, z1: number, y: number) => box(x0, z0, x1, z1, 0.4, y);

const mirrorX = (b: AABB): AABB => ({ min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] });
const mirrorZ = (b: AABB): AABB => ({ min: [b.min[0], b.min[1], -b.max[2]], max: [b.max[0], b.max[1], -b.min[2]] });
const rot90 = (b: AABB): AABB => ({ min: [-b.max[2], b.min[1], b.min[0]], max: [-b.min[2], b.max[1], b.max[0]] });
/** The boxes and their mirror across x = 0. */
const sym2 = (bs: AABB[]) => [...bs, ...bs.map(mirrorX)];
/** The boxes in all four quadrants (mirrored in x and z). */
const sym4 = (bs: AABB[]) => { const h = sym2(bs); return [...h, ...h.map(mirrorZ)]; };
/** The boxes rotated four times by 90° about the centre. */
const spin4 = (bs: AABB[]) => { const a = bs.map(rot90); const b = a.map(rot90); const c = b.map(rot90); return [...bs, ...a, ...b, ...c]; };
const lava = (x0: number, z0: number, x1: number, z1: number): Hazard => ({ kind: 'lava', min: [Math.min(x0, x1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(z0, z1)] });
const spikes = (x0: number, z0: number, x1: number, z1: number): Hazard => ({ kind: 'spikes', min: [Math.min(x0, x1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(z0, z1)] });

/** Horizontal distance from (x, z) to a box (0 inside). */
function toBox(x: number, z: number, b: AABB): number {
  return Math.hypot(Math.max(b.min[0] - x, 0, x - b.max[0]), Math.max(b.min[2] - z, 0, z - b.max[2]));
}

/** Spawn clearance from every solid and hazard: a boss or a swarm ring fits. */
export const SPAWN_CLEARANCE = 2;

/**
 * Spawn points: a ring of candidates near the walls and a coarse inner grid, kept
 * where they are SPAWN_CLEARANCE clear of every solid and hazard and away from
 * the walls.
 */
function spawnsFor(solids: readonly AABB[], hazards: readonly Hazard[] = []): Vec3[] {
  const out: Vec3[] = [];
  const lim = ARENA_BOUNDS.max[0] - 3;
  const cands: [number, number][] = [];
  for (const a of [-lim, lim]) for (let t = -lim; t <= lim; t += 9) { cands.push([a, t]); cands.push([t, a]); }
  for (let x = -18; x <= 18; x += 9) for (let z = -18; z <= 18; z += 9) cands.push([x, z]);
  for (const [x, z] of cands) {
    if (solids.some((b) => toBox(x, z, b) < SPAWN_CLEARANCE)) continue;
    if (hazards.some((h) => x > h.min[0] - SPAWN_CLEARANCE && x < h.max[0] + SPAWN_CLEARANCE && z > h.min[1] - SPAWN_CLEARANCE && z < h.max[1] + SPAWN_CLEARANCE)) continue;
    if (out.some((p) => p[0] === x && p[2] === z)) continue;
    out.push([x, 0, z]);
  }
  return out;
}

type LayoutExtra = { hazards?: Hazard[]; barrels?: Vec3[]; bossSpawn?: Vec3; dress?: Dress[]; landmark?: Layout['landmark'] };
function layout(name: string, solids: AABB[], playerStart: Vec3, extra: LayoutExtra = {}): Layout {
  const all = extra.landmark ? [...solids, landmarkBox(extra.landmark)] : solids;
  return { name, solids: all, playerStart, spawns: spawnsFor(all, extra.hazards), ...extra };
}
/** A landmark's footprint as a solid. */
function landmarkBox(l: NonNullable<Layout['landmark']>): AABB {
  return block(l.at[0], l.at[1], l.size[0], l.size[1], l.h);
}

// ---------------------------------------------------------------- the layouts

/**
 * The practice range at the 60 m scale. The player starts at z = 24 looking down
 * -z along a lane of dummies at 5, 10, 20, 35 and 50 m (staggered so none hides
 * another). Left: a long wall to bank ricochets and bouncing shots off, with two
 * dummies hidden behind it. Right: a tight cluster of five for explosions and
 * chains, and a dummy on a tower for lobbed and homing shots. Mid-field: a dummy
 * strafing side to side. Two crates by the start to jump from, two pillars for cover.
 */
const RANGE_Y = 1.3;
const RANGE_START: Vec3 = [0, 0, 24];
const RANGE_SOLIDS: AABB[] = [
  // The bounce wall, along z, 4 m high; the hidden dummies stand behind it.
  box(-15, -6, -14, 16, 4),
  // The tower, with its dummy on top.
  block(17, -6, 3, 3, 3),
  // Cover pillars and jump crates.
  block(-6, 2, 1.5, 1.5, 6),
  block(7, 12, 1.5, 1.5, 6),
  crate(-3.5, 20),
  crate(3.5, 20),
];
const at = (x: number, distance: number, y = RANGE_Y): Vec3 => [x, y, RANGE_START[2] - distance];
export const RANGE_DUMMIES: readonly RangeDummy[] = [
  { pos: at(-1.5, 5), label: '5 m' },
  { pos: at(1.5, 10), label: '10 m' },
  { pos: at(-2.5, 20), label: '20 m' },
  { pos: at(2.5, 35), label: '35 m' },
  { pos: at(0, 50), label: '50 m' },
  { pos: [-4, RANGE_Y, 8], label: 'strafing', strafe: { amp: 5, periodS: 4 } },
  { pos: [-20, RANGE_Y, 2], label: 'behind the wall' },
  { pos: [-20, RANGE_Y, 10], label: 'behind the wall' },
  // The cluster: five within 1.4 m of the middle one.
  { pos: [12, RANGE_Y, 6], label: 'cluster' },
  { pos: [13.3, RANGE_Y, 6], label: 'cluster' },
  { pos: [10.7, RANGE_Y, 6], label: 'cluster' },
  { pos: [12, RANGE_Y, 7.3], label: 'cluster' },
  { pos: [12, RANGE_Y, 4.7], label: 'cluster' },
  { pos: [17, 3 + RANGE_Y, -6], label: 'tower' },
];

export const LAYOUTS: readonly Layout[] = [
  // An open square: a stepped dais in the middle, crate clusters, raised east and west galleries
  // (2.1 m, stairs) that look over it, and a clock tower closing the north end. Long sightlines.
  layout('plaza', [
    block(0, 0, 8, 8, STEP_H), block(0, 0, 4, 4, 2 * STEP_H),
    ...sym4([crate(14, 14), crate(15.6, 14, 2 * STEP_H), crate(14, 15.6)]),
    ...sym2([...deck(20, -9, 25, 9, 3, 'w', 3), box(24.4, -9, 25, -3, 3 * STEP_H + 0.9), box(24.4, 3, 25, 9, 3 * STEP_H + 0.9)]),
  ], [0, 0, 24], { landmark: { kind: 'clocktower', at: [0, -23], size: [4, 4], h: 6 } }),

  // Four L-walls round a cross of lanes that loop; containers in the corners to climb onto by
  // stairs, a signal mast in the middle. The two arms that flank the start's lane are chest-high
  // (JUNCTION_LOW_H: cover to crouch behind with a sight line over it); at 3 m they walled off the
  // view 11 m ahead of the start.
  layout('junction', [
    ...spin4([box(5, 5, 14, 6.2, 3), box(5, 6.2, 6.2, 14, 3)]).map((b) => (b.min[2] >= 6.2 && b.max[0] - b.min[0] < 2 ? { min: b.min, max: [b.max[0], JUNCTION_LOW_H, b.max[2]] as Vec3 } : b)),
    ...spin4([container(20, 20, true)]),
    ...spin4([...stairs(14.3, 20, 1, 0, 3, 2.4, 0.9)]),
  ], [0, 0, 24], { landmark: { kind: 'mast', at: [0, 0], size: [2, 2], h: 4.5 } }),

  // Two towers (2.8 m, stairs) joined by a bridge the enemies pass under; cover crates below;
  // ledges along the east and west walls; a pylon at the north end.
  layout('twin spires', [
    block(-14, 0, 5, 5, 4 * STEP_H), block(14, 0, 5, 5, 4 * STEP_H),
    ...stairs(-14, 6.7, 0, -1, 3), ...stairs(14, -6.7, 0, 1, 3),
    slab(-11.5, -1.2, 11.5, 1.2, 4 * STEP_H - 0.4),
    ...sym4([crate(6, 9), crate(7.6, 9, 2 * STEP_H)]),
    ...sym2([...deck(25, -14, 30, 14, 2, 'w', 3)]),
  ], [0, 0, 24], { landmark: { kind: 'pylon', at: [0, -26], size: [3, 2], h: 5 } }),

  // Container yard: rows of containers make lanes; crate steps lead onto them; gangways join
  // the inner and outer rows over the lanes; a crane over the north end.
  layout('dockyard', [
    ...sym2([container(8, -14, false), container(8, 0, false), container(8, 14, false), container(20, -7, false), container(20, 7, false)]),
    ...sym2([...stairs(13.4, 0, -1, 0, 3, 2), ...stairs(25.4, -7, -1, 0, 3, 2), crate(14, 9), crate(14, -9, 2 * STEP_H)]),
    ...sym2([slab(9.2, -13, 18.8, -11, 2.2)]),
    block(0, 22, 2.4, 2.4, 2.6),
  ], [0, 0, 19], { landmark: { kind: 'crane', at: [0, -25], size: [3, 3], h: 4 } }), // in front of the cover block at z 22, not behind it

  // A big central keep with a lane looping round it, stairs up its east and west faces to a
  // roof with a water tower; corner posts and low walls.
  layout('ring road', [
    block(0, 0, 14, 14, 3.5),
    ...stairs(12.6, 0, -1, 0, 4, 2.4), ...stairs(-12.6, 0, 1, 0, 4, 2.4),
    ...sym4([block(18, 18, 2, 2, 5), box(11, 18, 15, 19, 1.2), crate(18, 10)]),
  ], [0, 0, 25], { landmark: { kind: 'watertower', at: [-5.5, -5.5], size: [3, 3], h: 7 } }),

  // Terraces climbing toward the north wall in three tiers, an obelisk on the top one; east and
  // west balconies (2.1 m) look back down the room; crates on the floor below.
  layout('terraces', [
    box(-24, -30, 24, -24, 3 * STEP_H), box(-18, -24, 18, -20, 2 * STEP_H), box(-12, -20, 12, -16, STEP_H),
    ...sym2([crate(10, 4), crate(18, 10, 2 * STEP_H), block(24, -6, 2, 2, 4), ...deck(21, 13, 27, 19, 3, 'w')]),
    crate(0, 8),
  ], [0, 0, 24], { landmark: { kind: 'obelisk', at: [0, -27], size: [2.4, 2.4], h: 5 } }),

  // A forest of tall pillars in a grid: close fights, peeks round corners; a raised dais at the
  // crossing with a statue on it.
  layout('colonnade', [
    ...[-18, -6, 6, 18].flatMap((x) => [-18, -6, 6, 18].map((z) => block(x, z, 2, 2, 5))),
    ...deck(-3, -3, 3, 3, 2, 's', 3), ...stairs(0, -4.4, 0, 1, 1, 3),
    ...sym2([crate(12, 0), crate(0, 12)]),
  ], [0, 0, 25], { landmark: { kind: 'statue', at: [-1.9, -1.9], size: [1.4, 1.4], h: 4 } }),

  // An island dais ringed by a lava moat, with crate bridges across it; corner perches (2.1 m,
  // stairs) to shoot down from; a forge's chimneys at the north end.
  layout('caldera', [
    block(0, 0, 10, 10, STEP_H), block(0, 0, 4, 4, 2 * STEP_H),
    ...spin4([crate(0, 7.5, STEP_H, 1.6)]),
    ...sym4([...deck(19, 19, 23, 23, 3, 'w', 2.4)]),
  ], [0, 0, 24], {
    hazards: [lava(-9, -9, 9, -5), lava(-9, 5, 9, 9), lava(-9, -5, -5, 5), lava(5, -5, 9, 5)].flatMap((h) => splitAround(h, 7.5)),
    landmark: { kind: 'forge', at: [0, -26], size: [6, 3], h: 4 },
  }),

  // Lanes of spike strips between low walls; barrels to set off in the middle; raised boardwalks
  // along the east and west walls; a pylon beyond the north wall.
  layout('thornfield', [
    ...sym2([box(6, -20, 7, 20, 0.9), box(18, -12, 19, 12, 0.9)]),
    block(0, -22, 4, 1, 3), block(0, 22, 4, 1, 3),
    ...sym2([...deck(25, -10, 30, 10, 2, 'w', 3)]),
  ], [3, 0, 25], { // to the side of the wall at z 22, so the view down -z is open
    hazards: [spikes(-5, -14, 5, -10), spikes(-5, 10, 5, 14), spikes(9, -3, 16, 3), spikes(-16, -3, -9, 3)],
    barrels: [[0, 0, -4], [0, 0, 4], [12, 0, -16], [-12, 0, 16]],
    landmark: { kind: 'pylon', at: [0, -27], size: [3, 2], h: 5 },
  }),

  // A canyon: two long walls split the map into three lanes with crossings; side ledges to climb;
  // stairs up the east canyon wall's south end make its top a catwalk; a mast in the north.
  layout('gorge', [
    ...sym2([box(7, -24, 8.5, -6, 4), box(7, -2, 8.5, 2, 4)]),
    box(-8.5, 6, -7, 24, 4), box(7, 6, 9, 24, 4), ...stairs(8, 29.6, 0, -1, 4, 2, 1.4),
    ...sym2([box(24, -20, 30, 20, 2 * STEP_H), ...stairs(24, 0, -1, 0, 1, 3)]),
    crate(0, -10), crate(0, 10, 2 * STEP_H),
  ], [0, 0, 25], { barrels: [[0, 0, 0], [-16, 0, -12], [16, 0, 12]], landmark: { kind: 'mast', at: [0, -27], size: [2, 2], h: 5 } }),

  // A fort with gated walls and four corner towers reached by stairs; a beacon pillar on the
  // north-west tower.
  layout('bastion', [
    ...spin4([box(-10, -10.8, -2.5, -10, 2.5), box(2.5, -10.8, 10, -10, 2.5)]),
    ...sym4([block(20, 20, 4, 4, 4 * STEP_H), ...stairs(13.8, 20, 1, 0, 3)]),
    crate(0, 0, 2 * STEP_H, 2.4),
  ], [0, 0, 25], { barrels: [[5, 0, 5], [-5, 0, -5]], landmark: { kind: 'beacon', at: [-21.4, -21.4], size: [1.2, 1.2], h: 5 } }),

  // Scattered blocks of every height and barrels: improvised cover everywhere; the two tallest
  // blocks have stairs, a broken chimney stands in the north-west corner.
  layout('rubble', [
    block(-16, -14, 4, 3, 2.6), block(-4, -18, 3, 3, STEP_H), block(9, -15, 5, 2, 1.2), block(19, -6, 3, 6, 3),
    block(-20, 2, 3, 5, 3), block(-8, 0, 2, 2, 2 * STEP_H), block(6, 3, 4, 4, STEP_H), block(6, 3, 2, 2, 2 * STEP_H),
    block(-12, 14, 6, 2, 1.2), block(2, 16, 3, 3, 3), block(16, 13, 2, 2, STEP_H), block(22, 20, 3, 3, 2.6),
    ...stairs(11.9, -6, 1, 0, 4, 2.4), ...stairs(-12.9, 2, -1, 0, 4, 2.4),
  ], [0, 0, 25], { barrels: [[-10, 0, -8], [12, 0, -2], [-2, 0, 8], [14, 0, 20]], landmark: { kind: 'chimney', at: [-25, -25], size: [3, 3], h: 5 } }),

  // An overpass on pillars crosses the whole map; stairs at both ends, the lane below loops; a
  // pylon on the west side.
  layout('overpass', [
    slab(-3, -22, 3, 22, 4 * STEP_H - 0.4),
    ...stairs(0, -26.2, 0, 1, 3, 4), ...stairs(0, 26.2, 0, -1, 3, 4),
    ...sym2([block(2.5, -10, 1, 1, 4 * STEP_H - 0.4), block(2.5, 10, 1, 1, 4 * STEP_H - 0.4)]),
    ...sym4([block(14, 12, 6, 2, 3), crate(14, 4)]),
  ], [10, 0, 25], { landmark: { kind: 'pylon', at: [-26, 0], size: [2, 3], h: 5 } }),

  // A low-walled ring arena: walls the enemies hop, the player vaults; spike strips at the four
  // gates; a statue on the centre pillar.
  layout('coliseum', [
    ...spin4([box(-9, 12, 9, 13, 0.9), box(13, 9, 14, 12, 0.9)]),
    ...spin4([block(0, 22, 4, 4, 3)]),
  ], [4, 0, 8], { // beside the centre pillar's line, so the view down -z is open
    hazards: [spikes(-3, 16, 3, 18), spikes(-3, -18, 3, -16), spikes(16, -3, 18, 3), spikes(-18, -3, -16, 3)],
    landmark: { kind: 'statue', at: [0, 0], size: [3, 3], h: 4 },
  }),
];

// ---------------------------------------------------------------- boss arenas

/** The Warden's two front pillars (between the player's start and the boss): low cover, not a wall in the way. */
export const WARDEN_LOW_PILLAR_M = 1.8;
/** Points round a circle of radius r (n of them, starting at angle a0). */
const around = (n: number, r: number, a0 = 0): [number, number][] =>
  Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * Math.PI * 2; return [Math.round(Math.cos(a) * r * 100) / 100, Math.round(Math.sin(a) * r * 100) / 100]; });

/**
 * Each act boss fights in its own arena (BossSpec.arena names one), never in the act's
 * ordinary rooms:
 *   warden-coliseum      a sand floor ringed by eight tall pillars (cover from rings and
 *                        fans), tiered stands along every wall to fight from, a royal box.
 *   lamplighter-bastion  a walled courtyard with gates and four corner towers; braziers on
 *                        pedestals in each quadrant and lamp posts along the walls are the
 *                        room's light pools when its phase 3 puts the lights out.
 *   foundry-caldera      the Mind on an island in a lava moat (four bridges), lava channels
 *                        running east, west and north split the floor; raised slag shelves.
 */
export const BOSS_ARENAS: readonly Layout[] = [
  layout('warden-coliseum', [
    // Eight pillars round the sand (6 m, 2 m square); the two between the gate and the Warden are low (1.8 m) so
    // the boss is in plain view as the fight starts.
    ...around(8, 13, Math.PI / 8).map(([x, z]) => block(x, z, 2, 2, z > 8 ? WARDEN_LOW_PILLAR_M : 6)),
    // Stands: two tiers along each wall, gaps at the middles for the gates.
    ...spin4([box(-25, 25.5, -6, 30, STEP_H), box(-25, 27.6, -6, 30, 2 * STEP_H), box(6, 25.5, 25, 30, STEP_H), box(6, 27.6, 25, 30, 2 * STEP_H)]),
    // The royal box over the north gate: a 2.1 m balcony with steps either side.
    box(-4, -30, 4, -26.5, 3 * STEP_H), ...stairs(-5.4, -28, 1, 0, 1, 3, 1.4), ...stairs(5.4, -28, -1, 0, 1, 3, 1.4),
  ], [0, 0, 22], {
    bossSpawn: [0, 0, -6],
    landmark: { kind: 'gate', at: [0, -28.25], size: [8, 3.5], h: 3 * STEP_H },
    dress: [
      ...around(8, 13, Math.PI / 8).filter(([, z]) => z <= 8).map(([x, z]): Dress => ({ kind: 'banner', at: [x, z], y: 6 })),
      ...[-18, -12, 12, 18].flatMap((x): Dress[] => [{ kind: 'seat', at: [x, 27.5] }, { kind: 'seat', at: [x, -27.5] }]),
    ],
  }),

  layout('lamplighter-bastion', [
    // The courtyard parapet (1.1 m: shot over, vaulted) with a gate in the middle of each side.
    ...spin4([box(-16, -16.8, -3, -16, 1.1), box(3, -16.8, 16, -16, 1.1)]),
    // Corner towers (2.8 m) with stairs up the outside.
    ...sym4([block(23, 23, 5, 5, 4 * STEP_H), ...stairs(16.6, 23, 1, 0, 3, 2.4, 1.4)]),
    // Brazier pedestals in the courtyard's four quadrants (low: hopped over, shot over).
    ...sym4([block(8, 8, 1.2, 1.2, 0.9)]),
    // Low walls outside the courtyard to duck behind.
    ...spin4([box(-6, 22, 6, 23, 1)]),
  ], [0, 0, 26], {
    bossSpawn: [0, 0, 0],
    landmark: { kind: 'beacon', at: [-23, -23], size: [5, 5], h: 4 * STEP_H },
    dress: [
      ...sym4Points([8, 8]).map(([x, z]): Dress => ({ kind: 'brazier', at: [x, z], y: 0.9 })),
      ...[-10, 10].flatMap((t): Dress[] => [
        { kind: 'lamppost', at: [t, -17.6] }, { kind: 'lamppost', at: [t, 17.6] }, { kind: 'lamppost', at: [-17.6, t] }, { kind: 'lamppost', at: [17.6, t] },
      ]),
    ],
  }),

  layout('foundry-caldera', [
    // Slag shelves in the four quadrants (1.4 m, steps up), cover from the lattice's beams.
    ...sym4([box(14, 14, 22, 20, 2 * STEP_H), ...stairs(12.6, 17, 1, 0, 1, 2.4, 1.4)]),
    // Ingot stacks to duck behind.
    ...sym4([block(16, 6, 3, 1.2, 1.2)]),
  ], [0, 0, 24], {
    bossSpawn: [0, 0, 0],
    hazards: [
      // The moat round the Mind's island, a bridge (gap) in the middle of each side.
      lava(-8, -8, -1.2, -5.6), lava(1.2, -8, 8, -5.6), lava(-8, 5.6, -1.2, 8), lava(1.2, 5.6, 8, 8),
      lava(-8, -5.6, -5.6, -1.2), lava(-8, 1.2, -5.6, 5.6), lava(5.6, -5.6, 8, -1.2), lava(5.6, 1.2, 8, 5.6),
      // Channels east, west and north, each with a crossing.
      lava(8, -1, 15, 1), lava(18, -1, 27, 1), lava(-15, -1, -8, 1), lava(-27, -1, -18, 1), lava(-1, -15, 1, -8), lava(-1, -27, 1, -18),
    ],
    landmark: { kind: 'chimney', at: [0, -27], size: [6, 2.5], h: 7 },
    dress: [
      ...sym4Points([18, 17]).map(([x, z]): Dress => ({ kind: 'vent', at: [x, z], y: 2 * STEP_H })),
      ...around(4, 10, Math.PI / 4).map(([x, z]): Dress => ({ kind: 'pipe', at: [x, z] })),
    ],
  }),
];

/** (x, z) in all four quadrants. */
function sym4Points([x, z]: [number, number]): [number, number][] {
  return [[x, z], [-x, z], [x, -z], [-x, -z]];
}

/** A hazard rectangle with a gap of `gap` metres cut out of its middle (where crate bridges sit). */
function splitAround(h: Hazard, gap: number): Hazard[] {
  // Moat strips are cut at their middle so the crate bridges stay dry.
  const w = h.max[0] - h.min[0];
  const d = h.max[1] - h.min[1];
  const half = 1;
  void gap;
  if (w >= d) {
    const mx = (h.min[0] + h.max[0]) / 2;
    return [{ ...h, max: [mx - half, h.max[1]] }, { ...h, min: [mx + half, h.min[1]] }];
  }
  const mz = (h.min[1] + h.max[1]) / 2;
  return [{ ...h, max: [h.max[0], mz - half] }, { ...h, min: [h.min[0], mz + half] }];
}

/** The practice range (RANGE_SOLIDS, RANGE_DUMMIES): no spawns, the player at the near end of the lane. */
export const RANGE_LAYOUT: Layout = { name: 'range', solids: RANGE_SOLIDS, spawns: [], playerStart: RANGE_START, dummies: [...RANGE_DUMMIES] };

/** Index into LAYOUTS for `room` of a run with `seed`: (seed + room) mod LAYOUTS.length, never negative. */
export function layoutIndex(seed: number, room: number): number {
  const n = LAYOUTS.length;
  return (((Math.trunc(seed) + Math.trunc(room)) % n) + n) % n;
}

export function layoutFor(seed: number, room: number): Layout {
  return LAYOUTS[layoutIndex(seed, room)]!;
}

/**
 * The nearest point to (x, z) where a body of radius `r` with feet at `y` stands clear of
 * every solid (searched in rings 0.25 m apart), inside the arena. debug.teleport uses it so
 * a teleport never lands inside a pillar.
 */
export function freeSpot(solids: readonly AABB[], x: number, y: number, z: number, r = 0.5): [number, number] {
  const lim = ARENA_BOUNDS.max[0] - r - 0.05;
  const clamp = (v: number) => Math.max(-lim, Math.min(lim, v));
  const free = (px: number, pz: number) => !solids.some((b) => b.max[1] > y + 0.05 && b.min[1] < y + 1.8
    && px > b.min[0] - r && px < b.max[0] + r && pz > b.min[2] - r && pz < b.max[2] + r);
  if (free(clamp(x), clamp(z))) return [clamp(x), clamp(z)];
  for (let d = 0.25; d < 30; d += 0.25) {
    const n = Math.max(8, Math.ceil(d * 8));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = clamp(x + Math.cos(a) * d), pz = clamp(z + Math.sin(a) * d);
      if (free(px, pz)) return [px, pz];
    }
  }
  return [clamp(x), clamp(z)];
}

/** Room 8, then every fourth room of overtime (12, 16, …). */
export function isBossRoom(room: number): boolean {
  return room >= BOSS_ROOM && room % 4 === 0;
}

/** The HUD's room label. */
export function roomLabel(room: number): string {
  return isBossRoom(room) ? 'BOSS' : `ROOM ${room}`;
}

// ---------------------------------------------------------------- waves

export interface WaveEntry { kind: SpawnKind; count: number; atS: number; rank?: EnemyRank; affix?: Affix }

type Row = readonly [SpawnKind, number, number] | readonly [SpawnKind, number, number, EnemyRank];

/**
 * Rooms 1–7: [kind, count, atS, rank?]. The curve: room 1 teaches chasers and a
 * shooter; each later room adds a new kind and more pressure; rooms 4 and 6 end
 * with a mini-boss; room 7 is a mixed rush before the boss.
 */
const WAVES: readonly (readonly Row[])[] = [
  [['chaser', 4, 0], ['chaser', 3, 7], ['shooter', 2, 13]],
  [['chaser', 4, 0], ['shooter', 2, 5], ['swarm', 8, 11], ['charger', 1, 17]],
  [['swarm', 8, 0], ['shooter', 2, 5], ['splitter', 2, 10], ['swarm', 8, 15], ['bomber', 1, 20]],
  [['chaser', 4, 0], ['shield', 2, 5], ['sniper', 1, 10], ['charger', 2, 15], ['shield', 1, 22, 'miniboss']],
  [['swarm', 8, 0], ['bomber', 2, 6], ['shield', 2, 12], ['healer', 1, 12], ['splitter', 3, 18], ['sniper', 2, 24], ['swarm', 8, 28]],
  [['charger', 3, 0], ['shooter', 4, 6], ['splitter', 4, 12], ['shield', 3, 18], ['healer', 1, 18], ['charger', 1, 24, 'miniboss'], ['sniper', 2, 28]],
  [['swarm', 16, 0], ['sniper', 2, 5], ['bomber', 3, 10], ['shield', 4, 15], ['healer', 2, 15], ['chaser', 6, 20], ['swarm', 8, 24], ['charger', 3, 26]],
];

/** Overtime rooms cycle through these rooms' waves (scaled). */
const OVERTIME_FROM = [5, 6, 7] as const;

const entry = ([kind, count, atS, rank]: Row): WaveEntry => (rank ? { kind, count, atS, rank } : { kind, count, atS });

/** A count scaled by `f`, rounded; swarm to whole groups, and never below one group or one enemy. */
function scaled(kind: SpawnKind, count: number, f: number): number {
  const unit = unitsPerSpawn(kind);
  return Math.max(1, Math.round((count * f) / unit)) * unit;
}

/**
 * The enemies room `room` sends, in arrival order; `count` is individual enemies.
 * Rooms 1–7 from the table; room 8 the boss with chasers at 25 s and a sniper
 * pair at 40 s; overtime (n > 8) cycles rooms 5–7 with counts × (1 + 0.2 × (n − 8)),
 * mini-bosses kept at one, plus a boss at 0 s every fourth room.
 */
export function wavesFor(room: number): WaveEntry[] {
  const n = Math.max(1, Math.trunc(room));
  if (n < BOSS_ROOM) return WAVES[n - 1]!.map(entry);
  if (n === BOSS_ROOM) return [{ kind: 'boss', count: 1, atS: 0 }, { kind: 'chaser', count: 4, atS: 25 }, { kind: 'sniper', count: 2, atS: 40 }];
  const f = 1 + 0.2 * (n - BOSS_ROOM);
  const base = WAVES[OVERTIME_FROM[(n - BOSS_ROOM - 1) % OVERTIME_FROM.length]! - 1]!.map(entry);
  const wave = base.map((e) => (e.rank ? e : { ...e, count: scaled(e.kind, e.count, f) }));
  return isBossRoom(n) ? [{ kind: 'boss', count: 1, atS: 0 }, ...wave] : wave;
}

/** Enemies one spawnEnemy call makes: SWARM_GROUP for swarm, else 1. */
export function unitsPerSpawn(kind: SpawnKind): number {
  return kind === 'swarm' ? SWARM_GROUP : 1;
}

/** spawnEnemy calls for an entry: its count in whole groups for swarm, else the count. */
export function spawnCalls(e: WaveEntry): number {
  return Math.ceil(e.count / unitsPerSpawn(e.kind));
}

/**
 * Spawns within this many metres (xz) of the player are preferred by pickSpawn's `near`: an
 * enemy telegraphed there is in the fight within a couple of seconds (a chaser covers 20 m in
 * under 4 s), where one from the far wall (50+ m) took 8–9 s to arrive and left the room empty.
 */
export const SPAWN_NEAR_M = 26;
/** pickSpawn's `facing`: spawns within this angle of the facing direction (radians, 70°). */
export const SPAWN_FRONT_RAD = (70 * Math.PI) / 180;

export interface SpawnPick {
  /** Prefer spawns no farther than SPAWN_NEAR_M (still at least MIN_SPAWN_DIST). */
  near?: boolean;
  /** Prefer spawns within SPAWN_FRONT_RAD of this direction (xz) from the player: an opening wave the player sees. */
  facing?: Vec3;
}

/**
 * The k-th spawn point (cycling) among the layout's spawns at least MIN_SPAWN_DIST
 * from `from` in xz; if none is that far, the farthest one. With `near` and `facing` the
 * candidates are narrowed to the near band and the front cone when any are left there.
 */
export function pickSpawn(layout: Layout, from: Vec3, k: number, opts: SpawnPick = {}): Vec3 {
  const d = (p: Vec3) => Math.hypot(p[0] - from[0], p[2] - from[2]);
  let far = layout.spawns.filter((p) => d(p) >= MIN_SPAWN_DIST);
  if (opts.near) {
    const band = far.filter((p) => d(p) <= SPAWN_NEAR_M);
    if (band.length > 0) far = band;
  }
  const f = opts.facing;
  const fl = f ? Math.hypot(f[0], f[2]) : 0;
  if (f && fl > 1e-9) {
    const cos = Math.cos(SPAWN_FRONT_RAD);
    const front = far.filter((p) => ((p[0] - from[0]) * f[0] + (p[2] - from[2]) * f[2]) / (d(p) * fl) >= cos - 1e-9);
    if (front.length > 0) far = front;
  }
  if (far.length > 0) return far[((k % far.length) + far.length) % far.length]!;
  let best = layout.spawns[0] ?? layout.playerStart;
  for (const p of layout.spawns) if (d(p) > d(best)) best = p;
  return best;
}

// ---------------------------------------------------------------- modifiers and elites

/** A room's modifiers: the progression layer's arena modifiers (progress/arena.ts). Never low gravity or new movement. */
export type RoomModifier = ArenaModifier;
export const MODIFIERS: readonly RoomModifier[] = ARENA_MODIFIER_IDS;
/** HUD names and one-line descriptions. */
export const MODIFIER_INFO: Record<RoomModifier, { label: string; blurb: string }> = Object.fromEntries(
  ARENA_MODIFIER_IDS.map((id) => [id, { label: ARENA_MODIFIERS[id].label, blurb: ARENA_MODIFIERS[id].blurb }]),
) as Record<RoomModifier, { label: string; blurb: string }>;

/** A deterministic hash of integers to [0, 1). */
export function hash01(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h = Math.imul(h ^ (Math.trunc(x) | 0), 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}

/**
 * The modifiers of `room` in a run with `seed`. Rooms 1–2 and boss rooms have
 * none; rooms 3–7 have one about half the time; overtime room n has
 * 1 + ⌊(n − 9) / 2⌋ (cumulative: a seed's order of all six, so each room keeps
 * the last one's and adds).
 */
export function modifiersFor(seed: number, room: number): RoomModifier[] {
  const n = Math.trunc(room);
  if (n <= 2 || n === BOSS_ROOM) return [];
  if (n < BOSS_ROOM) return hash01(seed, n, 1) < 0.5 ? [MODIFIERS[Math.floor(hash01(seed, n, 2) * MODIFIERS.length)]!] : [];
  // A seed's shuffle of all six.
  const order = [...MODIFIERS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(hash01(seed, 99, i) * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order.slice(0, Math.min(order.length, 1 + Math.floor((n - BOSS_ROOM - 1) / 2)));
}

/** Chance that a spawn (not swarm, not boss, not already ranked) is elite in `room`. */
export function eliteChance(room: number, mods: readonly RoomModifier[] = []): number {
  const base = room < 3 ? 0 : Math.min(0.4, 0.05 + 0.025 * (room - 3));
  return Math.min(0.6, base + (mods.includes('elites') ? 0.25 : 0));
}

// ---------------------------------------------------------------- acts (progression)

/** The layout called `name` (a map node's or a boss arena's), or null. */
export function layoutNamed(name: string | null | undefined): Layout | null {
  return LAYOUTS.find((l) => l.name === name) ?? BOSS_ARENAS.find((l) => l.name === name) ?? null;
}

/**
 * The modifiers of a combat room on the act map (progress/arena.ts rollArenaModifiers): none in
 * act 1's first three steps or a boss room; else usually one, more often in later acts. The act's
 * biome `bias` modifier is twice as likely as any other. Hashed from the seed, act, step and lane.
 */
export function actModifiers(seed: number, act: number, step: number, lane: number, boss: boolean, bias?: string, elite = false): RoomModifier[] {
  return rollArenaModifiers(seed, Math.min(3, Math.max(1, Math.trunc(act))) as 1 | 2 | 3, step, lane, boss, bias, elite);
}

/** Units one wave entry brings (a splitter counts with its two splitlings). */
export function entryUnits(e: Pick<WaveEntry, 'kind' | 'count' | 'affix'>): number {
  // A splitter counts its splitlings, and so does a splitting elite (progress/acts.ts affixUnits).
  return e.count * ((e.kind === 'splitter' ? 1 + SPLIT_COUNT : 1) + (e.affix === 'splitting' ? SPLIT_COUNT : 0));
}

/**
 * DOUBLE TROUBLE under the caps: each plain (unranked, not swarm, not boss) entry gets up to
 * its count again, as long as the room stays within `maxUnits` and each arrival time within `maxWave`.
 */
export function doubled(entries: readonly WaveEntry[], maxUnits: number, maxWave: number): WaveEntry[] {
  let units = entries.reduce((n, e) => n + entryUnits(e), 0);
  const byWave = new Map<number, number>();
  for (const e of entries) byWave.set(e.atS, (byWave.get(e.atS) ?? 0) + entryUnits(e));
  return entries.map((e) => {
    if (e.rank || e.kind === 'swarm' || e.kind === 'boss') return { ...e };
    const per = entryUnits({ kind: e.kind, count: 1 });
    const room = Math.min(maxUnits - units, maxWave - (byWave.get(e.atS) ?? 0));
    const extra = Math.max(0, Math.min(e.count, Math.floor(room / per)));
    units += extra * per;
    byWave.set(e.atS, (byWave.get(e.atS) ?? 0) + extra * per);
    return { ...e, count: e.count + extra };
  });
}
