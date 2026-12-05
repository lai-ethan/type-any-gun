// Rooms (Task 14): the arena layouts a run moves through, where enemies may
// spawn, and what each room sends. Pure: no three.js, no DOM, no clock.
//
// Every layout sits in the same 30 × 30 m arena (ARENA_BOUNDS, 6 m walls) and
// differs only in its solids, spawn points and player start. A run's room n uses
// LAYOUTS[(seed + n) mod 6], so two rooms in a row never share a layout.
//
// Wave counts are individual enemies. spawnEnemy makes a swarm as a group of
// SWARM_GROUP per call, so swarm counts are always whole groups and the run
// spawns count / SWARM_GROUP groups (spawnCalls).

import { SWARM_GROUP, type EnemyKind } from '../sim/enemies';
import type { AABB, Vec3 } from '../sim/types';

export interface Layout { name: string; solids: AABB[]; spawns: Vec3[]; playerStart: Vec3 }

/** 30 × 30 m. Shots may fly above the 6 m walls; the bounds stop them 20 m up. */
export const ARENA_BOUNDS: AABB = { min: [-15, 0, -15], max: [15, 20, 15] };
export const WALL_HEIGHT = 6;
/** Enemies never spawn closer to the player than this (xz, metres) while a spawn point that far exists. */
export const MIN_SPAWN_DIST = 8;
/** Number of rooms in a run before overtime; the last one is the boss. */
export const BOSS_ROOM = 8;
/**
 * In overtime (rooms after BOSS_ROOM) at most this many enemies are alive at
 * once; wave entries that are due wait and arrive as others die. 32 is just
 * above the busiest scripted room (27 in room 5), so overtime stays harder
 * than the run without putting ~100 robots on screen by room 20.
 */
export const OVERTIME_LIVE_CAP = 32;

const box = (x0: number, z0: number, x1: number, z1: number, h: number): AABB => ({ min: [x0, 0, z0], max: [x1, h, z1] });

/** The range's arena (and the first layout): two pillars and two jumpable crates (jump apex ≈ 0.84 m). */
const PILLARS: AABB[] = [
  box(-9.75, -0.75, -8.25, 0.75, 6),
  box(8.25, -0.75, 9.75, 0.75, 6),
  box(-5, 3, -3.5, 4.5, 0.7),
  box(3.5, 3, 5, 4.5, 0.7),
];

export const LAYOUTS: readonly Layout[] = [
  {
    name: 'pillars',
    solids: PILLARS,
    spawns: [[-12, 0, -12], [0, 0, -12], [12, 0, -12], [-12, 0, -4], [12, 0, -4], [-6, 0, -8], [6, 0, -8]],
    playerStart: [0, 0, 12],
  },
  {
    name: 'cross',
    solids: [box(-6, -1, 6, 1, 3), box(-1, -6, 1, 6, 3)],
    spawns: [[-11, 0, -11], [11, 0, -11], [-11, 0, -3], [11, 0, -3], [-4, 0, -11], [4, 0, -11], [-11, 0, 6], [11, 0, 6]],
    playerStart: [0, 0, 12],
  },
  {
    name: 'corridors',
    solids: [box(-10, -4.5, -8.5, 8, 4), box(8.5, -4.5, 10, 8, 4), box(-1.5, -2, 1.5, 0, 1)],
    spawns: [[-12.5, 0, -12], [12.5, 0, -12], [-12.5, 0, 4], [12.5, 0, 4], [-5, 0, -11], [5, 0, -11], [0, 0, -8]],
    playerStart: [0, 0, 12],
  },
  {
    name: 'ring',
    solids: [box(3.5, 3.5, 6.5, 6.5, 2.5), box(-6.5, 3.5, -3.5, 6.5, 2.5), box(3.5, -6.5, 6.5, -3.5, 2.5), box(-6.5, -6.5, -3.5, -3.5, 2.5)],
    spawns: [[-12, 0, -12], [12, 0, -12], [-12, 0, 12], [12, 0, 12], [0, 0, -12], [0, 0, 12], [-12, 0, 0], [12, 0, 0]],
    playerStart: [0, 0, 0],
  },
  {
    name: 'bunkers',
    solids: [
      box(-7, -7, -4, -4, 4), box(4, -7, 7, -4, 4),
      box(-6, 3, -4, 5, 0.7), box(4, 3, 6, 5, 0.7), box(-1, -1, 1, 1, 0.7),
    ],
    spawns: [[-12, 0, -12], [0, 0, -12], [12, 0, -12], [-12, 0, -1], [12, 0, -1], [0, 0, -6]],
    playerStart: [0, 0, 12],
  },
  {
    name: 'split',
    solids: [box(-15, -1, -4, 1, 3), box(4, -1, 15, 1, 3)],
    spawns: [[-11, 0, -11], [-4, 0, -8], [4, 0, -8], [11, 0, -11], [-11, 0, 6], [11, 0, 6]],
    playerStart: [0, 0, 12],
  },
];

/** The practice range: the pillars arena, no spawns, the player a little further in. */
export const RANGE_LAYOUT: Layout = { name: 'range', solids: PILLARS, spawns: [], playerStart: [0, 0, 10] };

/** Index into LAYOUTS for `room` of a run with `seed`: (seed + room) mod 6, never negative. */
export function layoutIndex(seed: number, room: number): number {
  const n = LAYOUTS.length;
  return (((Math.trunc(seed) + Math.trunc(room)) % n) + n) % n;
}

export function layoutFor(seed: number, room: number): Layout {
  return LAYOUTS[layoutIndex(seed, room)]!;
}

/** Room 8, then every fourth room of overtime (12, 16, …). */
export function isBossRoom(room: number): boolean {
  return room >= BOSS_ROOM && room % 4 === 0;
}

/** The HUD's room label. */
export function roomLabel(room: number): string {
  return isBossRoom(room) ? 'BOSS' : `ROOM ${room}`;
}

export interface WaveEntry { kind: EnemyKind; count: number; atS: number }

/** Later entries of a wave arrive at these times (seconds since the room started). */
const ENTRY_TIMES = [0, 8, 16];

/** Each room's wave, rooms 1–7: [kind, count] in arrival order. */
const WAVES: readonly (readonly [EnemyKind, number][])[] = [
  [['chaser', 5]],
  [['chaser', 6], ['shooter', 2]],
  [['swarm', 16], ['shooter', 2]],
  [['chaser', 4], ['shield', 2], ['shooter', 2]],
  [['swarm', 24], ['shield', 3]],
  [['chaser', 6], ['shooter', 4], ['shield', 2]],
  [['swarm', 16], ['shield', 4], ['shooter', 4]],
];

const timed = (entries: readonly (readonly [EnemyKind, number])[]): WaveEntry[] =>
  entries.map(([kind, count], i) => ({ kind, count, atS: ENTRY_TIMES[Math.min(i, ENTRY_TIMES.length - 1)]! }));

/** A count scaled by `f`, rounded; swarm to whole groups, and never below one group or one enemy. */
function scaled(kind: EnemyKind, count: number, f: number): number {
  const unit = unitsPerSpawn(kind);
  return Math.max(1, Math.round((count * f) / unit)) * unit;
}

/**
 * The enemies room `room` sends, in arrival order; `count` is individual enemies.
 * Rooms 1–7 from the table, room 8 the boss with 4 chasers at 20 s. Overtime
 * (room n > 8): room 7's wave with counts × (1 + 0.25 × (n − 8)), plus a boss
 * at 0 s every fourth room.
 */
export function wavesFor(room: number): WaveEntry[] {
  const n = Math.max(1, Math.trunc(room));
  if (n < BOSS_ROOM) return timed(WAVES[n - 1]!);
  if (n === BOSS_ROOM) return [{ kind: 'boss', count: 1, atS: 0 }, { kind: 'chaser', count: 4, atS: 20 }];
  const f = 1 + 0.25 * (n - BOSS_ROOM);
  const wave = timed(WAVES[BOSS_ROOM - 2]!.map(([kind, count]) => [kind, scaled(kind, count, f)] as const));
  return isBossRoom(n) ? [{ kind: 'boss', count: 1, atS: 0 }, ...wave] : wave;
}

/** Enemies one spawnEnemy call makes: SWARM_GROUP for swarm, else 1. */
export function unitsPerSpawn(kind: EnemyKind): number {
  return kind === 'swarm' ? SWARM_GROUP : 1;
}

/** spawnEnemy calls for an entry: its count in whole groups for swarm, else the count. */
export function spawnCalls(e: WaveEntry): number {
  return Math.ceil(e.count / unitsPerSpawn(e.kind));
}

/**
 * The k-th spawn point (cycling) among the layout's spawns at least MIN_SPAWN_DIST
 * from `from` in xz; if none is that far, the farthest one.
 */
export function pickSpawn(layout: Layout, from: Vec3, k: number): Vec3 {
  const d = (p: Vec3) => Math.hypot(p[0] - from[0], p[2] - from[2]);
  const far = layout.spawns.filter((p) => d(p) >= MIN_SPAWN_DIST);
  if (far.length > 0) return far[((k % far.length) + far.length) % far.length]!;
  let best = layout.spawns[0] ?? layout.playerStart;
  for (const p of layout.spawns) if (d(p) > d(best)) best = p;
  return best;
}
