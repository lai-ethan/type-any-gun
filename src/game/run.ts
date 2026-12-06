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
// atS (or early, EARLY_GAP_S after the room is emptied), telegraphed for
// SPAWN_TELL_S at spawn points at least MIN_SPAWN_DIST from where the player is
// then. At most LIVE_CAP enemies are alive at once: what is due waits and arrives
// as others die. Some spawns are elites (eliteChance); rooms carry modifiers
// (modifiersFor). The run keeps a score and a kill combo for the HUD.

import { interpret as interpretText, type InterpretDeps, type InterpretResult } from '../interpret/index';
import { STARTER, normalize, type Recipe } from '../recipe/schema';
import { deathsPending, endFight, kindOf, pendingUnits, queueSpawn, setupRoom, type SpawnKind } from '../sim/enemies';
import { maxPips, perksOf, power } from '../sim/buffs';
import { clearCompanions } from '../sim/companions';
import type { Sim } from '../sim/sim';
import type { EnemyRank, SimEvent } from '../sim/types';
import { PICKUP_KINDS, addDrop, worldOf, type DropKind } from '../sim/world';
import { arm, type Calibrator } from './arm';
import type { Hud } from './hud';
import { PLAYER } from './player';
import {
  LIVE_CAP, eliteChance, hash01, isBossRoom, layoutFor, modifiersFor, pickSpawn, roomLabel, spawnCalls, unitsPerSpawn, wavesFor,
  type Layout, type RoomModifier, type WaveEntry,
} from './rooms';

export type Phase = 'typing' | 'building' | 'fighting' | 'cleared' | 'dead';
/**
 * `fightS`: sim seconds spent fighting, summed over the run's rooms (the death card's time).
 * For the HUD: `score`; `combo` kills chained (each within COMBO_WINDOW_S of the last; 0 when
 * the chain broke) and `comboS` seconds left to extend it; `bestCombo`; `modifiers` of the
 * current room (MODIFIER_INFO in rooms.ts names them); `boss` while a boss is alive.
 */
export interface RunState {
  phase: Phase; room: number; prompts: string[]; recipe: Recipe; kills: number; startedAt: number; fightS: number; seed: number;
  score: number; combo: number; comboS: number; bestCombo: number;
  modifiers: RoomModifier[];
  boss: { hp: number; maxHp: number; phase: number } | null;
}

/** Kills within this many seconds of the last chain the combo. */
export const COMBO_WINDOW_S = 3;
/** Score multiplier for a combo of `n` kills: +10% a kill after the first, at most ×3. */
export const comboMultiplier = (n: number) => 1 + 0.1 * Math.min(20, Math.max(0, n - 1));
/** Points per kill by kind, before rank and combo. */
export const KILL_POINTS: Record<SpawnKind, number> = {
  chaser: 100, shooter: 120, shield: 150, swarm: 25, boss: 5000, bomber: 150, sniper: 175, splitter: 120, splitling: 20, charger: 200, healer: 200,
};
export const RANK_POINTS: Record<EnemyRank, number> = { elite: 3, miniboss: 10 };
/** Points per room cleared × the room, and the same again for clearing it without losing a pip. */
export const CLEAR_POINTS = 250;
export const PICKUP_POINTS = 50;
/** Pickups a room places on its ledges: 1 to this many, hashed from the seed and room. */
export const PLACED_PICKUPS_MAX = 3;
/** Banked pickups come back this far from the player's start. */
export const BANKED_RING_M = 3;
/** When the room is empty, the next wave entry comes this long after (if it was due later). */
export const EARLY_GAP_S = 1.5;
/** Seconds a spawn is telegraphed before it arrives. */
export const SPAWN_TELL_S = 1;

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
  /** How the last gun's words outside the lexicon were read (InterpretResult.readNotes), for the HUD. */
  private readNotes: readonly string[] = [];
  private waves: WaveEntry[] = [];
  /** Wave entries due so far (spawned, or queued behind the overtime cap). */
  private nextWave = 0;
  /** Spawn calls that are due but held back by OVERTIME_LIVE_CAP, oldest first. */
  private queued: { kind: SpawnKind; rank?: EnemyRank }[] = [];
  /** Seconds the room clock was moved forward (waves brought early when the room was emptied). */
  private skipS = 0;
  /** Sim time of the last kill (combo), and pips when the fight started (clear bonus). */
  private lastKillAt = -Infinity;
  private pipsAtFight = 0;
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
    this.readNotes = [];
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
      return { recipe: current, via: 'matcher', ms: 0, coverage: 1, modelMs: null, unreadWords: [], readNotes: [] };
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
    this.readNotes = result.readNotes ?? [];
    if (t !== '') this.state.prompts.push(t);
    if (from === 'cleared') this.loadRoom(room);
    this.sim.setRecipe(recipe);
    this.state.recipe = this.sim.recipe;
    this.deps.on?.onGun?.(this.sim.recipe);
    this.startFight();
    this.showHud();
    return { ...result, recipe: this.sim.recipe };
  }

  /** Events of one sim step: kills are counted and scored; a hurt breaks the combo; the player's last pip ends the run. */
  onSimEvents(events: SimEvent[]): void {
    if (this.state.phase === 'dead') return;
    for (const e of events) {
      if (e.t === 'kill') this.onKill(e.target);
      else if (e.t === 'playerHurt' && !e.absorbed) {
        this.state.combo = 0;
        if (e.pips <= 0) { this.die(); return; }
      }
    }
  }

  private onKill(id: number): void {
    const t = this.sim.targets.find((x) => x.id === id);
    if (t && t.kind === 'dummy') return; // barrels and range dummies are not kills
    const st = this.state;
    st.kills++;
    const now = this.sim.time;
    st.combo = now - this.lastKillAt <= COMBO_WINDOW_S && st.combo > 0 ? st.combo + 1 : 1;
    this.lastKillAt = now;
    st.bestCombo = Math.max(st.bestCombo, st.combo);
    const base = t ? KILL_POINTS[kindOf(t)] * (t.rank ? RANK_POINTS[t.rank] : 1) : 100;
    // A score boost (the score pickup, a scoreMult effect) multiplies kills by 1 + its strength.
    st.score += Math.round(base * comboMultiplier(st.combo) * (1 + power(this.sim, 'score')));
  }

  /** After each sim step: waves that are due arrive, the counter updates, the room clears. */
  update(): void {
    if (this.state.phase === 'dead') return;
    if (this.sim.player.pips <= 0) { this.die(); return; }
    if (this.state.phase !== 'fighting') return;
    const st = this.state;
    const w = worldOf(this.sim);
    // A bounty pays its own points (the feed item's value); other pickups PICKUP_POINTS.
    for (const f of w.feed) if (f.t === 'pickup') st.score += f.kind === 'bounty' ? f.value ?? 0 : PICKUP_POINTS;
    st.comboS = st.combo > 0 ? Math.max(0, COMBO_WINDOW_S - (this.sim.time - this.lastKillAt)) : 0;
    if (st.comboS <= 0) st.combo = 0;
    let boss: RunState['boss'] = null;
    for (const t of this.sim.targets) if (t.alive && t.kind === 'boss') { boss = { hp: t.hp, maxHp: t.maxHp, phase: t.ai?.phase ?? 1 }; break; }
    st.boss = boss;

    // The room is empty: the next entry comes soon instead of at its time.
    const empty = this.queued.length === 0 && this.living() === 0 && pendingUnits(this.sim) === 0;
    if (empty && this.nextWave < this.waves.length) {
      const due = this.waves[this.nextWave]!.atS - EARLY_GAP_S;
      const clock = this.fightClock();
      if (due > clock) this.skipS += due - clock;
    }
    const clock = this.fightClock();
    while (this.nextWave < this.waves.length && this.waves[this.nextWave]!.atS <= clock + EPS) {
      const e = this.waves[this.nextWave]!;
      for (let i = spawnCalls(e); i > 0; i--) this.queued.push(e.rank ? { kind: e.kind, rank: e.rank } : { kind: e.kind });
      this.nextWave++;
    }
    this.spawnQueued();
    this.showEnemies();
    // Cleared once nothing is left to come and the last kill has been dealt with (its drops,
    // splits and blast come on the step after it dies).
    if (this.nextWave >= this.waves.length && this.queued.length === 0 && this.living() === 0 && pendingUnits(this.sim) === 0
      && !deathsPending(this.sim)) this.clear();
  }

  /** Seconds of room time since the fight in this room started (0 before it has); jumps ahead when a wave is brought early. */
  fightClock(): number {
    return this.state.phase === 'fighting' ? this.sim.time - this.fightStartS + this.skipS : 0;
  }

  /** Sim seconds since the fight in this room started (0 before it has): the room clock without the skips. */
  private fightSeconds(): number {
    return this.state.phase === 'fighting' ? this.sim.time - this.fightStartS : 0;
  }

  /** Enemies alive plus those still to arrive this room. */
  enemiesLeft(): number {
    let n = this.living() + pendingUnits(this.sim);
    for (const q of this.queued) n += unitsPerSpawn(q.kind);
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
    return {
      phase: 'typing', room: 1, prompts: [], recipe: normalize(STARTER), kills: 0, startedAt, fightS: 0, seed,
      score: 0, combo: 0, comboS: 0, bestCombo: 0, modifiers: [], boss: null,
    };
  }

  /**
   * For automated checks (window.__tag.debug.room): drops whatever is building and
   * starts the fight in `room` now, on `layout` (default: the run's own for that
   * room) with `mods` (default: the run's own), keeping the gun and pips.
   */
  debugRoom(room: number, layout?: Layout, mods?: RoomModifier[]): void {
    if (this.state.phase === 'dead') return;
    this.generation++;
    this.pending = null;
    this.loadRoom(Math.max(1, Math.trunc(room)), true, layout, mods);
    this.startFight();
    this.showHud();
  }

  /** A new sim for `room`: its layout, the player at the start, pips and gun carried over from the last sim. */
  private loadRoom(room: number, notify = true, forceLayout?: Layout, forceMods?: RoomModifier[]): void {
    const pips = this.sim ? this.sim.player.pips : PLAYER.pips;
    // Run-long perks (bonus pips, spare lives, ramp, banked pickups) go with the player; a new run starts without.
    const perks = this.sim && room > 1 ? perksOf(this.sim) : undefined;
    this.state.room = room;
    this.layout = forceLayout ?? layoutFor(this.state.seed, room);
    this.sim = this.deps.makeSim(this.layout, this.state.seed + room);
    this.sim.setRecipe(this.state.recipe);
    const p = this.sim.player;
    p.pos = [...this.layout.playerStart];
    p.vel = [0, 0, 0];
    if (perks) p.perks = { ...perks, banked: [...perks.banked] };
    p.pips = room === 1 ? PLAYER.pips : pips;
    const mods = forceMods ? [...forceMods] : modifiersFor(this.state.seed, room);
    this.state.modifiers = mods;
    this.state.boss = null;
    this.state.combo = 0;
    this.state.comboS = 0;
    setupRoom(this.sim, {
      hazards: this.layout.hazards, barrels: this.layout.barrels,
      mods: {
        enemySpeed: mods.includes('swift') ? 1.25 : 1,
        explosive: mods.includes('explosive'),
        lift: mods.includes('lowGravity') ? PLAYER.gravity * 0.55 : 0,
        harmless: this.state.phase !== 'fighting',
      },
      pickups: 1 + Math.floor(hash01(this.state.seed, room, 0, 11) * PLACED_PICKUPS_MAX),
    });
    this.waves = [];
    this.nextWave = 0;
    this.queued = [];
    this.spawnCount = 0;
    this.fightStartS = 0;
    this.skipS = 0;
    this.lastKillAt = -Infinity;
    if (notify) this.deps.on?.onRoom?.(this.sim, this.layout);
  }

  private startFight(): void {
    const double = this.state.modifiers.includes('double');
    this.waves = wavesFor(this.state.room).map((e) => (double && e.kind !== 'boss' && !e.rank ? { ...e, count: e.count * 2 } : e));
    this.nextWave = 0;
    this.queued = [];
    this.skipS = 0;
    this.fightStartS = this.sim.time;
    this.pipsAtFight = this.sim.player.pips;
    // Timed pickups banked at the last clear wait on the floor in a ring a few metres from the start, for the
    // player to take when they choose (they do not age away). Started at once, they would be spent on an empty room.
    const perks = perksOf(this.sim);
    const kinds = perks.banked.filter((k): k is DropKind => (PICKUP_KINDS as readonly string[]).includes(k));
    const at = this.layout.playerStart;
    kinds.forEach((k, i) => {
      const a = (i / kinds.length) * Math.PI * 2;
      addDrop(worldOf(this.sim), k, [at[0] + Math.cos(a) * BANKED_RING_M, 0.5, at[2] + Math.sin(a) * BANKED_RING_M], true);
    });
    perks.banked = [];
    this.setPhase('fighting');
  }

  /**
   * Telegraphs what is due, oldest first, each at the next far spawn point (swarm
   * in groups); it arrives SPAWN_TELL_S later. A spawn waits while it would take
   * the living (and arriving) count over LIVE_CAP (a swarm group always fits an
   * empty room). Unranked spawns may be made elite (eliteChance, hashed from the
   * seed, room and spawn number).
   */
  private spawnQueued(): void {
    let alive = this.living() + pendingUnits(this.sim);
    const { seed, room, modifiers } = this.state;
    const chance = eliteChance(room, modifiers);
    while (this.queued.length > 0) {
      const q = this.queued[0]!;
      const units = unitsPerSpawn(q.kind);
      if (alive > 0 && alive + units > LIVE_CAP) break;
      this.queued.shift();
      const k = this.spawnCount++;
      const at = pickSpawn(this.layout, this.sim.player.pos, k);
      const elite = !q.rank && q.kind !== 'swarm' && q.kind !== 'boss' && hash01(seed, room, k, 7) < chance;
      queueSpawn(this.sim, q.kind, [at[0], 0, at[2]], room, SPAWN_TELL_S, q.rank ?? (elite ? 'elite' : undefined));
      alive += units;
    }
  }

  private clear(): void {
    const room = this.state.room;
    // Leftover orbs and shells go, drops still on the floor are taken (the next room is a new sim).
    this.state.score += PICKUP_POINTS * endFight(this.sim);
    clearCompanions(this.sim);
    this.state.score += CLEAR_POINTS * room * (this.sim.player.pips >= this.pipsAtFight ? 2 : 1);
    this.state.combo = 0;
    this.state.comboS = 0;
    this.state.boss = null;
    if (isBossRoom(this.state.room)) {
      const p = this.sim.player;
      p.pips = Math.min(maxPips(this.sim), p.pips + 1);
    }
    this.state.fightS += this.fightSeconds();
    this.setPhase('cleared');
    this.showBanner();
    this.ask(clearedLabel(this.state.room));
  }

  private die(): void {
    this.pending = null;
    this.state.fightS += this.fightSeconds();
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

  /** Also makes the room harmless (SimMods.harmless) whenever the run is not fighting: the sim steps on while a gun builds. */
  private setPhase(p: Phase): void {
    this.state.phase = p;
    worldOf(this.sim).mods.harmless = p !== 'fighting';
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
    hud.setReadNotes(this.state.phase === 'building' ? [] : this.readNotes);
  }
}
