// The practice range (Task 14 moved it out of main.ts): RANGE_LAYOUT's lane of
// dummies at 5–50 m, a bounce wall with dummies behind it, a cluster for
// explosions, a dummy on a tower and one strafing side to side (rooms.ts,
// RANGE_DUMMIES). Dummies come back 3 s after dying, pips refill at 0, and guns
// typed freely. Entering takes a copy of the run's gun and prompts; nothing
// typed here reaches the run. A prompt starting "new " or "new:" starts a
// fresh gun; any other prompt changes the current one. Builds run one at a
// time in the order typed. Pure: no three.js, no DOM, no clock.

import { interpret as interpretText, type InterpretDeps, type InterpretResult } from '../interpret/index';
import type { Recipe } from '../recipe/schema';
import { DT, type Sim } from '../sim/sim';
import type { SimEvent, Vec3 } from '../sim/types';
import { RANGE_ROOM, armFor } from './arm';
import { BUDGET_TOTAL, type Budget } from '../balance/ledger';
import { budgetForRoom } from '../balance/budget';
import { calibrate } from '../balance/range';
import { GunHistory, applyPins, ledgerAt, nextLedger, pinsAfter, tuningMul, typedChargeS, wasUndo, type Pins } from './gunbudget';
import { budgetPanel } from './hudmodel';
import type { Hud } from './hud';
import { PLAYER } from './player';
import { RANGE_LAYOUT, type Layout, type RangeDummy } from './rooms';
import { clipPrompts, gunDescription, promptLines, type Calibrator, type GunListener, type Interpreter } from './run';

/** Dummies: hp 100, back 3 s after dying. Centres at chest height so a level shot hits. */
export const DUMMY_HP = 100;
export const DUMMY_RADIUS = 0.6;
export const DUMMY_RESPAWN_S = 3;
/** Every dummy's home (hit centre), in RANGE_LAYOUT order. */
export const DUMMY_SPOTS: readonly Vec3[] = (RANGE_LAYOUT.dummies ?? []).map((d) => d.pos);

/** Where a strafing dummy is at sim time `t`: a smooth swing along x about its home. */
export function strafeX(d: RangeDummy, t: number): number {
  const s = d.strafe;
  return s ? d.pos[0] + s.amp * Math.sin((2 * Math.PI * t) / s.periodS) : d.pos[0];
}
const RANGE_SEED = 1;
const EPS = 1e-9;

/** The gun text of a prompt that asks for a fresh gun ("new laser", "new: laser"), else null. */
export function newGunText(text: string): string | null {
  const m = /^\s*new(?:\s*:\s*|\s+|$)(.*)$/i.exec(text);
  return m ? m[1]!.trim() : null;
}

export interface RangeDeps {
  hud: Hud;
  interpretDeps: InterpretDeps;
  makeSim(layout: Layout, seed: number): Sim;
  interpret?: Interpreter;
  calibrate?: Calibrator;
  on?: GunListener;
}

export class Range {
  readonly layout: Layout = RANGE_LAYOUT;
  readonly sim: Sim;
  /** Prompts whose builds finished, in order (a "new" prompt starts the list again). */
  prompts: string[] = [];
  /** Prompts typed but still building, in order. */
  private readonly pending: string[] = [];
  /** The gun's POWER ledger and its last panel (gunbudget.ts), its edits (tuning) and pins; a "new" gun starts them again. */
  private ledger: Budget | null = null;
  private shown: { result: InterpretResult; text: string; before: Recipe | null; after: Recipe; tuning: number } | null = null;
  private edits = 0;
  private pins: Pins = {};
  /** The gun as it was armed and priced before each edit: what "undo" restores. */
  private readonly history = new GunHistory<{ armed: Recipe; typed: Recipe; ledger: Budget | null; edits: number; pins: Pins }>();
  /**
   * The gun as interpreted, before calibration: what an edit is read onto (as the run does), so the run and the
   * range read the same edit the same way.
   */
  private typed: Recipe | null = null;
  private readonly deps: RangeDeps;
  /** Home spot (and path) by dummy id, and the sim time each dead one was first seen dead. */
  private readonly homes = new Map<number, RangeDummy>();
  private readonly diedAt = new Map<number, number>();
  private queue: Promise<unknown> = Promise.resolve();
  /** False while the run has the HUD (main.ts switches it): the range then writes nothing to it. */
  private active = true;

  constructor(deps: RangeDeps) {
    this.deps = deps;
    this.sim = deps.makeSim(this.layout, RANGE_SEED);
    this.sim.player.pos = [...this.layout.playerStart];
    this.sim.player.pips = PLAYER.pips;
    for (const d of this.layout.dummies ?? []) {
      this.homes.set(this.sim.addTarget({ kind: 'dummy', pos: d.pos, hp: DUMMY_HP, radius: DUMMY_RADIUS }), d);
    }
  }

  get building(): boolean {
    return this.pending.length > 0;
  }

  /** The range gets (true) or gives up (false) the HUD; becoming active repaints all of it. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (on) this.showHud();
  }

  /**
   * Arrives from the run: holds a copy of its gun (as armed, and `typed`: as interpreted before calibration, which
   * edits here are read onto) with its prompts, standing at the start.
   */
  enter(recipe: Recipe, prompts: readonly string[], typed: Recipe = recipe): void {
    this.sim.setRecipe(recipe);
    this.typed = typed;
    this.prompts = [...prompts];
    this.ledger = null;
    this.shown = null;
    this.edits = 0;
    this.pins = {};
    this.history.clear();
    const p = this.sim.player;
    p.pos = [...this.layout.playerStart];
    p.vel = [0, 0, 0];
    this.showHud();
  }

  /** Builds a typed gun (or change) and equips it; blank text (or "new" with nothing after it) changes nothing. */
  type(text: string): Promise<InterpretResult> {
    const t = text.trim();
    if (t === '' || newGunText(t) === '') return Promise.resolve({ recipe: this.sim.recipe, via: 'matcher', ms: 0, coverage: 1, modelMs: null, unreadWords: [], readNotes: [] });
    this.pending.push(t);
    this.showPrompts();
    const run = this.queue.then(() => this.build(t));
    this.queue = run.catch(() => {});
    return run;
  }

  onSimEvents(events: SimEvent[]): void {
    for (const e of events) {
      // Practice: running out of pips refills them.
      if (e.t === 'playerHurt' && e.pips <= 0) this.sim.player.pips = PLAYER.pips;
    }
  }

  /** After each sim step: strafing dummies move; dummies dead for DUMMY_RESPAWN_S come back at their spots. */
  update(): void {
    const sim = this.sim;
    for (const tg of sim.targets) {
      const home = this.homes.get(tg.id);
      if (!home) continue;
      if (tg.alive) {
        this.diedAt.delete(tg.id);
        if (home.strafe) {
          // Moved here, not by the sim: velocity is what homing and leading read.
          const x = strafeX(home, sim.time);
          tg.vel[0] = (x - tg.pos[0]) / DT;
          tg.pos[0] = x;
          tg.pos[2] = home.pos[2];
        }
        continue;
      }
      const t = this.diedAt.get(tg.id);
      if (t === undefined) { this.diedAt.set(tg.id, sim.time); continue; }
      if (sim.time - t < DUMMY_RESPAWN_S - EPS) continue;
      this.diedAt.delete(tg.id);
      sim.reviveTarget(tg.id, home.pos);
    }
  }

  /** Puts the range's room, banner and prompts on the HUD (only while active). */
  showHud(): void {
    if (!this.active) return;
    const { hud } = this.deps;
    hud.setRoom('RANGE');
    hud.setEnemies(null);
    hud.setBanner(null);
    this.showPrompts();
    this.showBudget('quiet');
  }

  private async build(text: string): Promise<InterpretResult> {
    let built = false;
    try {
      const fresh = newGunText(text);
      const gunText = fresh ?? text;
      // The first prompt, or a "new" one, makes a new gun; any other changes the current gun.
      // An edit is read onto the gun as typed, not as calibrated (the run does the same).
      const previous = fresh === null && this.prompts.length > 0 ? this.typed ?? this.sim.recipe : undefined;
      this.deps.on?.onBuild?.(gunText);
      const result = await (this.deps.interpret ?? interpretText)(gunText, previous, this.deps.interpretDeps);
      // Priced as room 1, with the gun's tuning; the asked numbers kept (gunbudget.ts).
      const edit = previous !== undefined;
      const before = edit ? this.sim.recipe : null;
      // "undo": the gun exactly as it was armed and priced before the last change.
      const undo = edit && wasUndo(result) ? this.history.pop() : undefined;
      if (undo) {
        this.sim.setRecipe(undo.armed);
        this.typed = undo.typed;
        built = true;
        this.ledger = undo.ledger;
        this.edits = undo.edits;
        this.pins = undo.pins;
        this.shown = { result, text: gunText, before, after: this.sim.recipe, tuning: 0 };
        this.prompts.push(gunText);
        this.deps.on?.onGun?.(this.sim.recipe);
        return { ...result, recipe: this.sim.recipe };
      }
      const prior = { armed: this.sim.recipe, typed: this.typed ?? this.sim.recipe, ledger: this.ledger, edits: this.edits, pins: this.pins };
      const edits = edit ? this.edits + 1 : 0;
      const oldPins = edit ? this.pins : {};
      const charge = typedChargeS(gunText);
      const asked = [...(result.asked ?? []), ...(charge !== undefined ? [{ stat: 'charge' as const, factor: 1, set: charge }] : [])];
      const armAt = (p: Pins) => applyPins(armFor(result.recipe, budgetForRoom(RANGE_ROOM) * tuningMul(edits), this.deps.calibrate ?? calibrate), p);
      const pins = pinsAfter(oldPins, before, armAt(oldPins), asked);
      this.sim.setRecipe(armAt(pins));
      this.typed = result.recipe;
      built = true;
      if (edit) this.history.push(prior);
      else this.history.clear();
      this.ledger = nextLedger(edit ? this.ledger : null, result.budget, edit && this.ledger !== null, BUDGET_TOTAL * tuningMul(edits), result.replaced ?? []);
      this.edits = edits;
      this.pins = pins;
      this.shown = { result, text: gunText, before, after: this.sim.recipe, tuning: edit ? tuningMul(edits) - tuningMul(edits - 1) : 0 };
      if (fresh !== null) this.prompts = [];
      this.prompts.push(gunText);
      this.deps.on?.onGun?.(this.sim.recipe);
      return { ...result, recipe: this.sim.recipe };
    } finally {
      // A failed build puts the current gun back together.
      if (!built) this.deps.on?.onGun?.(this.sim.recipe);
      this.pending.splice(this.pending.indexOf(text), 1);
      this.showPrompts();
      if (built) this.showBudget('fresh');
    }
  }

  /** The gun's POWER panel on the HUD (the range prices guns as room 1); see Run.showBudget. */
  showBudget(mode: 'fresh' | 'hold' | 'quiet' = 'quiet'): void {
    if (!this.active) return;
    const s = this.shown;
    if (!s) { this.deps.hud.setBudget(null); return; }
    const room = budgetForRoom(RANGE_ROOM);
    this.deps.hud.setBudget(budgetPanel({ readback: s.result.readback, budget: ledgerAt(this.ledger, room * tuningMul(this.edits)) ?? undefined }, s.text, s.before, s.after,
      { tuning: Math.round(s.tuning * room) }), mode);
  }

  private showPrompts(): void {
    if (!this.active) return;
    const { hud } = this.deps;
    hud.setPrompts(clipPrompts(promptLines(this.prompts, this.pending)));
    hud.setDescription(gunDescription(this.sim.recipe, this.building));
  }
}
