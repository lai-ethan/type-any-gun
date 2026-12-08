// window.__tag: the game's surface for automated checks (main.ts fills it in),
// and the debug input override it applies each step.

import type { FrameMeasure } from './render/measure';
import type { InterpretResult } from '../interpret/index';
import { ENEMY_KINDS, spawnEnemy, type SpawnKind } from '../sim/enemies';
import type { Sim } from '../sim/sim';
import type { EnemyRank, FireInput } from '../sim/types';
import type { MoveInput } from './player';
import { DUMMY_HP, DUMMY_RADIUS } from './range';
import type { RunState } from './run';
import { CHIP_BY_ID, UNLOCK_TRACK, freshSave, legalLoadout, profileOf, xpForLevel, type NodeType, type SaveData } from './progress/index';

/** debug.grant: what to give. xp/level/chip go to the save; scrap/perk to the run in progress. */
export interface Grant { xp?: number; scrap?: number; perk?: string; chip?: string; level?: number }

/**
 * The save after a grant: `xp` added, at least `level`'s XP, and `chip` unlocked (the
 * level that unlocks it) and equipped if it fits. Pure (main.ts writes it).
 */
export function grantSave(save: SaveData, g: Grant): SaveData {
  let xp = save.xp + Math.max(0, Math.round(g.xp ?? 0));
  if (g.level !== undefined) xp = Math.max(xp, xpForLevel(Math.max(1, Math.round(g.level))));
  let out: SaveData = { ...save, xp };
  if (g.chip !== undefined) {
    if (!CHIP_BY_ID.has(g.chip)) throw new Error(`unknown chip: ${g.chip}`);
    let lv = 0;
    for (const [l, us] of Object.entries(UNLOCK_TRACK)) if (us.some((u) => u.kind === 'chip' && u.id === g.chip)) lv = Number(l);
    if (lv > 0) out = { ...out, xp: Math.max(out.xp, xpForLevel(lv)) };
    if (profileOf(out).chips.has(g.chip) && !out.loadout.chips.includes(g.chip)) out = { ...out, loadout: { ...out.loadout, chips: [...out.loadout.chips, g.chip] } };
    out = { ...out, loadout: legalLoadout(out) };
  }
  return out;
}

/** debug.resetSave: a fresh save. */
export const resetSaveData = (): SaveData => freshSave();

export type Mode = 'run' | 'range';
export interface DebugInput {
  fwd: number; right: number; jump: boolean; dash: boolean; crouch: boolean; /** Same as crouch. */ slide: boolean; fire: boolean; reload: boolean; yaw: number; pitch: number;
  /** Aim down sights (right mouse): a scoped gun's tighter spread (FireInput.ads). */
  ads: boolean;
}

export interface Tag {
  /** The active sim: the run's current room, or the range. */
  readonly sim: Sim;
  /**
   * Answers whatever is being asked: the run's start gun (a dead run restarts first; the only typing in a run:
   * after each clear the run offers PICK A CHANGE, see state().offers and debug.pick), or a range prompt.
   */
  typeGun(text: string): Promise<InterpretResult>;
  /**
   * room 0 and mode 'range' in the range; enemies = left in the run's room (alive + still to arrive).
   * score, combo, bestCombo and modifiers are the run's (also while in the range).
   */
  state(): {
    /** Combat rooms entered this run (a shop or a rest is not one); mapRoom is the HUD's and the game-over's "ROOM n OF 5". */
    room: number; mapRoom: number; pips: number; live: number; phase: string; mode: Mode; enemies: number;
    score: number; combo: number; bestCombo: number; modifiers: string[];
    /** The progression: act 1–3, step 0–4 (5 = the boss), the node being played (null on a screen), scrap, perks (id → stacks), pilot level. */
    act: number; step: number; node: string | null; scrap: number; perks: Record<string, number>; level: number;
    /** The screen up ('hangar', 'pick', 'map', 'draft', 'workshop', 'rest', 'cache', 'event', 'pause', 'end', or ''). */
    screen: string;
    /**
     * The open PICK A CHANGE's cards (title, small tag, before → after rows), null while they are drawn or when
     * no pick is open. `held`: ideas typed at the start and held back (said "LATER · …"), in typed order.
     */
    offers: { title: string; tag: string; say: string; cost?: string; rows: string[] }[] | null;
    held: string[];
    /** The build panel (what each typed word became): 'open' after a build until it folds, 'folded', or 'none'. */
    panel: 'open' | 'folded' | 'none';
  };
  /** For automated checks; no effect unless called. */
  debug: {
    /** true: the sim runs without pointer lock or window focus (an open text box still pauses). */
    play(on: boolean): void;
    /** Overrides these input fields every step until input(null); fire holds the trigger; ads aims down sights; crouch holds crouch (slides when fast); yaw/pitch set the aim. */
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
    /** Lets due waves arrive, then kills every living enemy and range dummy through the sim's damage path (kill events fire; main.ts passes dummies=true to Sim.killEnemies). */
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
    /** Parks the rendered camera at [x, y, z, yaw, pitch] (the gun hides) until view(null); the sim is untouched. */
    view(v: readonly [number, number, number, number, number] | null): void;
    /** The glare guard's last reading (render/glare.ts): strong cover summed and the worst single effect, 0..1 of the screen; cuts so far. */
    glare(): { strong: number; worst: number; cuts: number };
    /**
     * Pixel measurement (render/measure.ts): renders the current frame off screen and reads it back. With
     * `frames`, steps that many frames (debug.frames(1, dt) each) and measures every one: the peak effect and
     * gun cover, and the longest run (ms) of effect cover over `cap` (default 0.15). Costs nothing unless called.
     */
    measure(opts?: { frames?: number; dt?: number; alpha?: number; width?: number; cap?: number; snap?: boolean | 'view'; blame?: boolean }): {
      last: FrameMeasure; series: { fx: number; view: number }[]; peakFx: number; overFxMs: number; peakView: number;
      /** With `snap`: a JPEG data URL of the frame with the most effect cover (or gun cover, 'view'). */
      snap?: string;
      /** With `blame` and `frames`: the peak effect frame, its effects blamed. */
      peak?: FrameMeasure;
    };
    /** Gives XP / a pilot level / a chip (to the save, written) and scrap / a perk (to the run in progress). */
    grant(g: Grant): void;
    /** Takes card `i` (0-based) of the open PICK A CHANGE; resolves once its cards are drawn and it is taken. */
    pick(i: number): Promise<void>;
    /** Takes the pool's card `id` (picks.ts PICK_POOL) onto the gun as a pick would; false when it changes nothing. */
    card(id: string): Promise<boolean>;
    /** Jumps the run to a node of `type` in the current act (a combat room starts; a cache, workshop or rest opens its screen); a challenge takes `objective`. */
    node(type: NodeType, step?: number, objective?: string): void;
    /** Starts act `act`'s boss now (keeps the gun and pips). */
    boss(act: 1 | 2 | 3): void;
    /**
     * Opens the pause panel now, as Esc does in a fight (pointer lock or not, debug play or not); false when no fight
     * is running (a screen, the text box, the hangar or the death card is up). Resume (Enter, a click) closes it.
     */
    pause(): boolean;
    /** Replaces the save with a fresh one (written) and goes back to the hangar. */
    resetSave(): void;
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
  if (d.ads !== undefined) fire.ads = d.ads;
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
