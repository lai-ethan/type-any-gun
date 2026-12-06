// window.__tag: the game's surface for automated checks (main.ts fills it in),
// and the debug input override it applies each step.

import type { InterpretResult } from '../interpret/index';
import { ENEMY_KINDS, spawnEnemy, type SpawnKind } from '../sim/enemies';
import type { Sim } from '../sim/sim';
import type { EnemyRank, FireInput } from '../sim/types';
import type { MoveInput } from './player';
import { DUMMY_HP, DUMMY_RADIUS } from './range';
import type { RunState } from './run';

export type Mode = 'run' | 'range';
export interface DebugInput { fwd: number; right: number; jump: boolean; dash: boolean; crouch: boolean; /** Same as crouch. */ slide: boolean; fire: boolean; reload: boolean; yaw: number; pitch: number }

export interface Tag {
  /** The active sim: the run's current room, or the range. */
  readonly sim: Sim;
  /** Answers whatever is being asked: the run's first gun or change (a dead run restarts first), or a range prompt. */
  typeGun(text: string): Promise<InterpretResult>;
  /**
   * room 0 and mode 'range' in the range; enemies = left in the run's room (alive + still to arrive).
   * score, combo, bestCombo and modifiers are the run's (also while in the range).
   */
  state(): {
    room: number; pips: number; live: number; phase: string; mode: Mode; enemies: number;
    score: number; combo: number; bestCombo: number; modifiers: string[];
  };
  /** For automated checks; no effect unless called. */
  debug: {
    /** true: the sim runs without pointer lock or window focus (an open text box still pauses). */
    play(on: boolean): void;
    /** Overrides these input fields every step until input(null); fire holds the trigger; crouch holds crouch (slides when fast); yaw/pitch set the aim. */
    input(i: Partial<DebugInput> | null): void;
    /**
     * Runs `n` whole game frames now at a fixed `dt` (default 1/60), paused or not (an open
     * text box still stops the sim), then renders once. Returns mean CPU ms per frame in the
     * sim, and in presentation (update + sync, plus the one render call).
     */
    frames(n: number, dt?: number): { simMs: number; drawMs: number };
    /**
     * Spawns an enemy (chaser, shooter, shield, swarm = a group of 8, boss) standing at
     * (x, z) in the active sim, hp scaled for `room` (default 1), `rank` 'elite' or 'miniboss' if given;
     * "dummy" stands a range dummy there. Returns its id (a swarm's first).
     */
    spawn(kind: string, x: number, z: number, room?: number, rank?: string): number;
    /** Lets due waves arrive, then kills every living enemy through the sim's damage path (kill events fire). */
    killAll(): void;
    /** A copy of the run's state. */
    run(): RunState;
    /**
     * Starts the run's fight in `room` now (not in the range: switches to the run), on
     * layout `layout` (an index into LAYOUTS or a layout name; default the run's own)
     * with `modifiers` (default the run's own; [] for none). Keeps the gun and pips.
     */
    room(room: number, opts?: { layout?: number | string; modifiers?: string[] }): void;
    /** Puts the player's feet at (x, y, z), standing still (movement timers reset). */
    teleport(x: number, y: number, z: number): void;
    /** Takes every pip through the sim's hurt path, so the run goes to 'dead' and the death card shows. Switches to the run first. */
    die(): void;
    /** Draws every living enemy's weak point (the sim's head zone) as a wire sphere, to check against the robots' heads. */
    headZones(on: boolean): void;
  };
}

declare global {
  interface Window { __tag: Tag }
}

/**
 * Writes the overridden fields of `d` into one step's move and fire input. The
 * trigger's press edge needs last step's state: pass it in, store what is returned.
 */
export function overrideInput(d: Partial<DebugInput>, move: MoveInput, fire: FireInput, fireWasDown: boolean): boolean {
  if (d.fwd !== undefined) move.fwd = d.fwd;
  if (d.right !== undefined) move.right = d.right;
  if (d.jump !== undefined) move.jump = d.jump;
  if (d.dash !== undefined) move.dash = d.dash;
  if (d.crouch !== undefined) move.crouch = d.crouch;
  if (d.slide !== undefined) move.crouch = d.slide;
  if (d.reload !== undefined) fire.reload = d.reload;
  if (d.fire === undefined) return fireWasDown;
  fire.held = d.fire;
  fire.pressed = d.fire && !fireWasDown;
  return d.fire;
}

const RANKS: readonly EnemyRank[] = ['elite', 'miniboss'];

/** debug.spawn: an enemy of `kind` (ranked by `rank`) or, for "dummy", a range dummy, at (x, z). Returns its id. */
export function debugSpawn(sim: Sim, kind: string, x: number, z: number, room = 1, rank?: string): number {
  if (rank !== undefined && !RANKS.includes(rank as EnemyRank)) throw new Error(`unknown rank: ${rank}`);
  if (kind === 'dummy') return sim.addTarget({ kind: 'dummy', pos: [x, 0, z], hp: DUMMY_HP, radius: DUMMY_RADIUS });
  if (!ENEMY_KINDS.includes(kind as SpawnKind)) throw new Error(`unknown enemy kind: ${kind}`);
  return spawnEnemy(sim, kind as SpawnKind, [x, 0, z], room, rank as EnemyRank | undefined);
}
