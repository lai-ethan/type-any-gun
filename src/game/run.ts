// The run (Task 14): type a gun, clear a room, type one change, next room;
// eight rooms with the boss last, then overtime until the player dies. Pure
// game logic: no three.js, no DOM, no clock. The caller (main.ts) steps
// `run.sim`, hands each step's events to `onSimEvents`, calls `update` after
// every step, and draws whatever `sim` and `layout` are now.
//
// Phases: typing (asking for the first gun) → building → fighting → cleared
// (asking for one change) → building → fighting in the next room …, and dead
// once the player has no pips left. While the first gun builds the player
// holds the starter in room 1; a change builds in the cleared room, then the
// next room loads: a new Sim from makeSim with that room's layout, the player
// at its start, pips carried over (+1 after a boss room, at most 5), no shots.
//
// Room time runs from the start of the fight in sim seconds, so time spent
// typing, building or paused never skips a wave. Each wave entry arrives at its
// atS, at spawn points at least 8 m from where the player is then. In overtime
// at most OVERTIME_LIVE_CAP enemies are alive at once: what is due waits and
// arrives as others die.

import { interpret as interpretText, type InterpretDeps, type InterpretResult } from '../interpret/index';
import { STARTER, normalize, type Recipe } from '../recipe/schema';
import { spawnEnemy, type EnemyKind } from '../sim/enemies';
import type { Sim } from '../sim/sim';
import type { SimEvent } from '../sim/types';
import { arm, type Calibrator } from './arm';
import type { Hud } from './hud';
import { PLAYER } from './player';
import { BOSS_ROOM, OVERTIME_LIVE_CAP, isBossRoom, layoutFor, pickSpawn, roomLabel, spawnCalls, unitsPerSpawn, wavesFor, type Layout, type WaveEntry } from './rooms';

export type Phase = 'typing' | 'building' | 'fighting' | 'cleared' | 'dead';
/** `fightS`: sim seconds spent fighting, summed over the run's rooms (the death card's time). */
export interface RunState { phase: Phase; room: number; prompts: string[]; recipe: Recipe; kills: number; startedAt: number; fightS: number; seed: number }

export type Interpreter = (text: string, previous: Recipe | undefined, deps: InterpretDeps) => Promise<InterpretResult>;
export type { Calibrator } from './arm';

/** What the presentation hears about the gun: a build started (the gun comes apart), a gun is in hand. */
export interface GunListener {
  onBuild?(text: string): void;
  /** The gun now held (also after a failed build, to put it back together). */
  onGun?(recipe: Recipe): void;
}
export interface RunListener extends GunListener {
  /** A room's sim was made (run start, next room): rebuild the arena, move the camera to the start. */
  onRoom?(sim: Sim, layout: Layout): void;
  /** The player's last pip went: the run is over (state.phase is 'dead'). */
  onDead?(state: RunState): void;
}

export interface RunDeps {
  hud: Hud;
  /** Passed to every interpret call; the caller may set `model` on it once loaded. */
  interpretDeps: InterpretDeps;
  makeSim(layout: Layout, seed: number): Sim;
  /** Defaults to interpret(). */
  interpret?: Interpreter;
  /** What arm() calibrates with; defaults to calibrate() from balance/range. */
  calibrate?: Calibrator;
  /** The run wants an answer to `label` (first gun or change): open the text box. */
  ask?(label: string): void;
  on?: RunListener;
}

export const FIRST_GUN_LABEL = 'Describe your gun';
export const clearedLabel = (room: number) => `Room ${room} cleared — type one change`;
export const deathNotice = (room: number) => `You died in room ${room} · press Enter to type a new gun`;

/** The corner lines: the original prompt in quotes, then each change; prompts still building end in an ellipsis. */
export function promptLines(prompts: readonly string[], pending: readonly string[]): string[] {
  const line = (p: string, i: number) => (i === 0 ? `“${p}”` : `+ ${p}`);
  const n = prompts.length;
  return [...prompts.map(line), ...pending.map((p, i) => `${line(p, n + i)}…`)];
}

/** Corner lines past this many changes are cut (the HUD corner and the death card). */
export const KEEP_LAST_PROMPTS = 4;

/**
 * A long prompt list cut to the first line, a "+N more" line and the last `keep`.
 * Cut only when at least two would be hidden: a "+1 more" line would take the room of
 * the one it hides.
 */
export function clipPrompts(lines: readonly string[], keep: number = KEEP_LAST_PROMPTS): string[] {
  const hidden = lines.length - 1 - keep;
  return hidden >= 2 ? [lines[0]!, `+${hidden} more`, ...lines.slice(-keep)] : [...lines];
}

/** The description line under the prompts. */
export function gunDescription(r: Recipe, building: boolean): string {
  const d = `${r.look.name}: ${r.description}`;
  return building ? `Building… (${d})` : d;
}

const EPS = 1e-9;

export class Run {
  state: RunState;
  sim!: Sim;
  layout!: Layout;
  private readonly deps: RunDeps;
  /** The prompt being built, if any. */
  private pending: string | null = null;
  private waves: WaveEntry[] = [];
  /** Wave entries due so far (spawned, or queued behind the overtime cap). */
  private nextWave = 0;
  /** Spawn calls that are due but held back by OVERTIME_LIVE_CAP, oldest first. */
  private queued: EnemyKind[] = [];
  /** Sim time the fight started. */
  private fightStartS = 0;
  /** Spawn picks so far this room (pickSpawn cycles through the far spawns). */
  private spawnCount = 0;
  /** Bumped by start(): a build begun in an earlier run is dropped. */
  private generation = 0;
  /** What the enemies counter shows; undefined forces the next update. */
  private shownEnemies: number | null | undefined = undefined;
  /** What the build in progress answers. */
  private buildingFrom: 'typing' | 'cleared' = 'typing';
  /**
   * False while the range has the HUD (main.ts switches it): the run then writes nothing
   * to the HUD and asks nothing; setActive(true) repaints and asks what is owed.
   */
  private active = true;

  constructor(deps: RunDeps) {
    this.deps = deps;
    this.state = this.fresh(0, 0);
    this.loadRoom(1, false);
  }

  /** A fresh run in room 1 with the starter gun and 5 pips, asking for the first gun. */
  start(seed: number, startedAt: number): Promise<void> {
    this.generation++;
    this.pending = null;
    this.state = this.fresh(seed, startedAt);
    this.loadRoom(1);
    this.showHud();
    this.ask(FIRST_GUN_LABEL);
    return Promise.resolve();
  }

  /**
   * The run gets (true) or gives up (false) the HUD and the text box. Becoming active
   * repaints the whole HUD and asks the question still owed, if any (the first gun, the
   * change after a clear, or either again after a build failed while inactive).
   */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (!on) return;
    this.showHud();
    const label = this.prompt();
    if (label) this.ask(label);
  }

  /** The question the run is waiting on (the text box label), or null when it is not asking. */
  prompt(): string | null {
    const { phase, room } = this.state;
    return phase === 'typing' ? FIRST_GUN_LABEL : phase === 'cleared' ? clearedLabel(room) : null;
  }

  /**
   * The player's answer to the current question: the first gun (typing) or one
   * change (cleared; blank keeps the gun as it is, calibrated for the next
   * room). Rejects when the run is not asking. A blank first gun builds nothing
   * and asks again.
   */
  async answer(text: string): Promise<InterpretResult> {
    const from = this.state.phase;
    if (from !== 'typing' && from !== 'cleared') throw new Error(`the run is not asking for a gun (phase ${from})`);
    const t = text.trim();
    const current = this.state.recipe;
    if (from === 'typing' && t === '') {
      this.ask(FIRST_GUN_LABEL);
      return { recipe: current, via: 'matcher', ms: 0, coverage: 1, modelMs: null };
    }
    const gen = this.generation;
    const room = from === 'typing' ? this.state.room : this.state.room + 1;
    this.buildingFrom = from;
    this.setPhase('building');
    this.pending = t === '' ? null : t;
    this.showPrompts();
    this.deps.on?.onBuild?.(t);

    let result: InterpretResult;
    let recipe: Recipe;
    try {
      result = await (this.deps.interpret ?? interpretText)(t, from === 'typing' ? undefined : current, this.deps.interpretDeps);
      recipe = arm(result.recipe, room, this.deps.calibrate);
    } catch (err) {
      if (gen === this.generation && this.state.phase === 'building') {
        this.pending = null;
        this.setPhase(from);
        this.showPrompts();
        this.deps.on?.onGun?.(this.sim.recipe);
        this.ask(this.prompt()!);
      }
      throw err;
    }
    // Died, or a new run started, while it built: the gun is never held.
    if (gen !== this.generation || this.state.phase !== 'building') return { ...result, recipe };

    this.pending = null;
    if (t !== '') this.state.prompts.push(t);
    if (from === 'cleared') this.loadRoom(room);
    this.sim.setRecipe(recipe);
    this.state.recipe = this.sim.recipe;
    this.deps.on?.onGun?.(this.sim.recipe);
    this.startFight();
    this.showHud();
    return { ...result, recipe: this.sim.recipe };
  }

  /** Events of one sim step: kills are counted; the player's last pip ends the run. */
  onSimEvents(events: SimEvent[]): void {
    if (this.state.phase === 'dead') return;
    for (const e of events) {
      if (e.t === 'kill') this.state.kills++;
      else if (e.t === 'playerHurt' && e.pips <= 0 && !e.absorbed) { this.die(); return; }
    }
  }

  /** After each sim step: waves that are due arrive, the counter updates, the room clears. */
  update(): void {
    if (this.state.phase === 'dead') return;
    if (this.sim.player.pips <= 0) { this.die(); return; }
    if (this.state.phase !== 'fighting') return;
    const clock = this.fightClock();
    while (this.nextWave < this.waves.length && this.waves[this.nextWave]!.atS <= clock + EPS) {
      const e = this.waves[this.nextWave]!;
      for (let i = spawnCalls(e); i > 0; i--) this.queued.push(e.kind);
      this.nextWave++;
    }
    this.spawnQueued();
    this.showEnemies();
    if (this.nextWave >= this.waves.length && this.queued.length === 0 && this.living() === 0) this.clear();
  }

  /** Seconds of sim time since the fight in this room started (0 before it has). */
  fightClock(): number {
    return this.state.phase === 'fighting' ? this.sim.time - this.fightStartS : 0;
  }

  /** Enemies alive plus those still to arrive this room. */
  enemiesLeft(): number {
    let n = this.living();
    for (const k of this.queued) n += unitsPerSpawn(k);
    for (let i = this.nextWave; i < this.waves.length; i++) n += this.waves[i]!.count;
    return n;
  }

  /** Puts the run's room, enemies, banner and prompts on the HUD (only while active). */
  showHud(): void {
    if (!this.active) return;
    const { hud } = this.deps;
    hud.setRoom(roomLabel(this.state.room));
    hud.setBanner(this.banner());
    this.shownEnemies = undefined;
    this.showEnemies();
    this.showPrompts();
  }

  // ---------------------------------------------------------------- inside

  private fresh(seed: number, startedAt: number): RunState {
    return { phase: 'typing', room: 1, prompts: [], recipe: normalize(STARTER), kills: 0, startedAt, fightS: 0, seed };
  }

  /** A new sim for `room`: its layout, the player at the start, pips and gun carried over from the last sim. */
  private loadRoom(room: number, notify = true): void {
    const pips = this.sim ? this.sim.player.pips : PLAYER.pips;
    this.state.room = room;
    this.layout = layoutFor(this.state.seed, room);
    this.sim = this.deps.makeSim(this.layout, this.state.seed + room);
    this.sim.setRecipe(this.state.recipe);
    const p = this.sim.player;
    p.pos = [...this.layout.playerStart];
    p.vel = [0, 0, 0];
    p.pips = room === 1 ? PLAYER.pips : pips;
    this.waves = [];
    this.nextWave = 0;
    this.queued = [];
    this.spawnCount = 0;
    this.fightStartS = 0;
    if (notify) this.deps.on?.onRoom?.(this.sim, this.layout);
  }

  private startFight(): void {
    this.waves = wavesFor(this.state.room);
    this.nextWave = 0;
    this.queued = [];
    this.fightStartS = this.sim.time;
    this.setPhase('fighting');
  }

  /**
   * Spawns what is due, oldest first, each at the next far spawn point (swarm in
   * groups). In overtime a spawn waits while it would take the living count over
   * OVERTIME_LIVE_CAP (a swarm group always fits an empty room).
   */
  private spawnQueued(): void {
    const capped = this.state.room > BOSS_ROOM;
    let alive = capped ? this.living() : 0;
    while (this.queued.length > 0) {
      const kind = this.queued[0]!;
      const units = unitsPerSpawn(kind);
      if (capped && alive > 0 && alive + units > OVERTIME_LIVE_CAP) break;
      this.queued.shift();
      const at = pickSpawn(this.layout, this.sim.player.pos, this.spawnCount++);
      spawnEnemy(this.sim, kind, [at[0], 0, at[2]], this.state.room);
      alive += units;
    }
  }

  private clear(): void {
    if (isBossRoom(this.state.room)) {
      const p = this.sim.player;
      p.pips = Math.min(PLAYER.pips, p.pips + 1);
    }
    this.state.fightS += this.fightClock();
    this.setPhase('cleared');
    this.showBanner();
    this.ask(clearedLabel(this.state.room));
  }

  private die(): void {
    this.pending = null;
    this.state.fightS += this.fightClock();
    this.setPhase('dead');
    this.showBanner();
    this.showPrompts();
    this.deps.on?.onDead?.(this.state);
  }

  private banner(): string | null {
    const { phase, room } = this.state;
    if (phase === 'dead') return deathNotice(room);
    if (phase === 'cleared') return clearedLabel(room);
    // While a change builds the cleared banner stays up until the next room loads.
    if (phase === 'building' && this.buildingFrom === 'cleared') return clearedLabel(room);
    return null;
  }

  private setPhase(p: Phase): void {
    this.state.phase = p;
  }

  private living(): number {
    let n = 0;
    for (const t of this.sim.targets) if (t.alive && t.kind !== 'dummy') n++;
    return n;
  }

  /** Opens the text box, unless the range has it (setActive asks again later). */
  private ask(label: string): void {
    if (this.active) this.deps.ask?.(label);
  }

  private showBanner(): void {
    if (this.active) this.deps.hud.setBanner(this.banner());
  }

  private showEnemies(): void {
    if (!this.active) return;
    const phase = this.state.phase;
    const n = phase === 'fighting' || phase === 'cleared' ? this.enemiesLeft() : null;
    if (n === this.shownEnemies) return;
    this.shownEnemies = n;
    this.deps.hud.setEnemies(n);
  }

  private showPrompts(): void {
    if (!this.active) return;
    const { hud } = this.deps;
    hud.setPrompts(clipPrompts(promptLines(this.state.prompts, this.pending === null ? [] : [this.pending])));
    hud.setDescription(gunDescription(this.sim.recipe, this.state.phase === 'building'));
  }
}
